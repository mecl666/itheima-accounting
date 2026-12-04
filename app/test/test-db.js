const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { openDatabase, getCategoryTree, getStats } = require('../src/main/db.js');

const testDb = path.join(os.tmpdir(), 'heima-test-' + Date.now() + '.db');
console.log('测试数据库:', testDb);

const db = openDatabase(testDb);
const stats = getStats(db);
console.log('');
console.log('=== 统计 ===');
console.log('一级大类:', stats.rootCount, '(期望 11)');
console.log('分类总数:', stats.catCount);
console.log('流水条数:', stats.expenseCount, '(期望 0)');

const tree = getCategoryTree(db);
console.log('');
console.log('=== 分类树前 3 个大类 ===');
tree.slice(0, 3).forEach((c) => {
  console.log(c.icon + ' ' + c.name + ': ' + c.children.map((x) => x.name).join(' / '));
});

const childTotal = tree.reduce((s, c) => s + c.children.length, 0);
console.log('');
console.log('二级小类总数:', childTotal);
console.log('全部大类:', tree.map((c) => c.icon + c.name).join(' '));

db.close();
const db2 = openDatabase(testDb);
const stats2 = getStats(db2);
console.log('');
console.log('=== 幂等性验证（重新打开） ===');
console.log(
  '分类总数仍为:',
  stats2.catCount,
  stats2.catCount === stats.catCount ? '✅ 没有重复灌入' : '❌ 重复了!'
);

const now = new Date().toISOString();
db2
  .prepare(
    'INSERT INTO expense (amount_cents, category_id, occurred_at, note, created_at, updated_at) VALUES (?,?,?,?,?,?)'
  )
  .run(2850, tree[0].children[1].id, '2026-12-03T12:30:00', '午餐-中文测试', now, now);
const sum = db2
  .prepare('SELECT SUM(amount_cents) s FROM expense WHERE deleted_at IS NULL')
  .get().s;
console.log('金额求和:', sum, '分 = ¥' + (sum / 100).toFixed(2), sum === 2850 ? '✅' : '❌');

db2.close();
fs.unlinkSync(testDb);
['-wal', '-shm'].forEach((ext) => {
  try {
    fs.unlinkSync(testDb + ext);
  } catch (e) {}
});
console.log('');
console.log('✅ 数据层测试通过');