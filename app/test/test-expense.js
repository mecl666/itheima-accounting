/**
 * 数据层全功能测试（M2 + M3）
 * 覆盖：新增 / 查询 / 修改 / 软删除 / 恢复 / 区间统计 / 分类汇总
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const D = require('../src/main/db.js');

const dbFile = path.join(os.tmpdir(), 'heima-test-' + Date.now() + '.db');
const db = D.openDatabase(dbFile);

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✅ ' + name);
  } else {
    fail++;
    console.log('  ❌ ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : ''));
  }
}

const tree = D.getCategoryTree(db);
const food = tree.find((c) => c.name === '餐饮');
const traffic = tree.find((c) => c.name === '交通');
const lunch = food.children.find((c) => c.name === '午餐');
const dinner = food.children.find((c) => c.name === '晚餐');
const taxi = traffic.children.find((c) => c.name === '打车网约车');

console.log('=== 1. 新增支出 ===');
const id1 = D.addExpense(db, { amountCents: 2850, categoryId: lunch.id, occurredAt: '2026-12-03T12:00:00', note: '黄焖鸡' });
const id2 = D.addExpense(db, { amountCents: 12000, categoryId: dinner.id, occurredAt: '2026-12-03T19:00:00', note: '' });
const id3 = D.addExpense(db, { amountCents: 3650, categoryId: taxi.id, occurredAt: '2026-12-05T09:00:00', note: '上班打车' });
const id4 = D.addExpense(db, { amountCents: 1000, categoryId: lunch.id, occurredAt: '2026-11-20T12:00:00', note: '上个月' });
check('新增 4 笔成功', [id1, id2, id3, id4].every((x) => Number.isInteger(x) && x > 0));

console.log('\n=== 2. 金额校验 ===');
let threw = false;
try { D.addExpense(db, { amountCents: 0, categoryId: lunch.id, occurredAt: '2026-12-03T12:00:00' }); } catch (e) { threw = true; }
check('金额 0 被拒绝', threw);
threw = false;
try { D.addExpense(db, { amountCents: 28.5, categoryId: lunch.id, occurredAt: '2026-12-03T12:00:00' }); } catch (e) { threw = true; }
check('小数金额被拒绝（必须是整数分）', threw);
threw = false;
try { D.addExpense(db, { amountCents: 100, categoryId: food.id, occurredAt: '2026-12-03T12:00:00' }); } catch (e) { threw = true; }
check('记在一级大类上被拒绝', threw);

console.log('\n=== 3. 按月查询 ===');
const dec = D.listExpenses(db, { start: '2026-12-01T00:00:00', end: '2027-01-01T00:00:00' });
check('12 月 3 笔', dec.length === 3, dec.length);
check('按时间倒序', dec[0].occurred_at > dec[2].occurred_at);
check('带出大类名', dec[0].root_name === '餐饮' || dec[0].root_name === '交通', dec[0].root_name);
check('带出小类名', typeof dec[0].child_name === 'string' && dec[0].child_name.length > 0);

const nov = D.listExpenses(db, { start: '2026-11-01T00:00:00', end: '2026-12-01T00:00:00' });
check('11 月 1 笔（跨月隔离正确）', nov.length === 1, nov.length);

console.log('\n=== 4. 区间汇总 ===');
const sumDec = D.sumRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
check('12 月总额 2850+12000+3650=18500', sumDec.totalCents === 18500, sumDec.totalCents);
check('12 月笔数 3', sumDec.count === 3);

console.log('\n=== 5. 按大类汇总 ===');
const byRoot = D.sumByRoot(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
const foodRow = byRoot.find((r) => r.name === '餐饮');
const trafficRow = byRoot.find((r) => r.name === '交通');
check('餐饮 14850', foodRow && foodRow.total_cents === 14850, foodRow && foodRow.total_cents);
check('交通 3650', trafficRow && trafficRow.total_cents === 3650, trafficRow && trafficRow.total_cents);
check('按金额降序', byRoot[0].total_cents >= byRoot[byRoot.length - 1].total_cents);
check('无支出的分类不出现', byRoot.length === 2, byRoot.length);

console.log('\n=== 6. 按小类下钻 ===');
const byChild = D.sumByChild(db, food.id, '2026-12-01T00:00:00', '2027-01-01T00:00:00');
check('餐饮下 2 个小类有数据', byChild.length === 2, byChild.length);
check('晚餐 12000 排第一', byChild[0].total_cents === 12000, byChild[0]);
check('午餐 2850', byChild[1].total_cents === 2850, byChild[1]);

console.log('\n=== 7. 修改 ===');
D.updateExpense(db, id1, { amountCents: 3000, categoryId: lunch.id, occurredAt: '2026-12-03T12:00:00', note: '改价了' });
const after = D.listExpenses(db, { start: '2026-12-01T00:00:00', end: '2027-01-01T00:00:00' });
const edited = after.find((r) => r.id === id1);
check('金额已改 3000', edited.amount_cents === 3000, edited.amount_cents);
check('备注已改', edited.note === '改价了');

console.log('\n=== 8. 软删除 ===');
D.deleteExpense(db, id2);
const afterDel = D.listExpenses(db, { start: '2026-12-01T00:00:00', end: '2027-01-01T00:00:00' });
check('列表少了 1 条', afterDel.length === 2, afterDel.length);
check('总和不含已删', D.sumRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00').totalCents === 3000 + 3650);
const raw = db.prepare('SELECT deleted_at FROM expense WHERE id = ?').get(id2);
check('数据仍在（软删除）', raw && raw.deleted_at !== null);

console.log('\n=== 9. 恢复 ===');
D.restoreExpense(db, id2);
check('恢复后回到列表', D.listExpenses(db, { start: '2026-12-01T00:00:00', end: '2027-01-01T00:00:00' }).length === 3);

console.log('\n=== 10. 金额精度 ===');
db.prepare('DELETE FROM expense').run();
D.addExpense(db, { amountCents: 1, categoryId: lunch.id, occurredAt: '2026-12-01T00:00:00', note: '1分' });
for (let i = 0; i < 9; i++) {
  D.addExpense(db, { amountCents: 1, categoryId: lunch.id, occurredAt: '2026-12-01T00:00:00', note: '1分' });
}
const ones = D.sumRange(db, '2026-12-01T00:00:00', '2027-01-01T00:00:00').totalCents;
check('10 个 1 分 = 10 分（无浮点误差）', ones === 10, ones);

db.close();
fs.unlinkSync(dbFile);
['-wal', '-shm'].forEach((e) => { try { fs.unlinkSync(dbFile + e); } catch (x) {} });

console.log('\n' + '='.repeat(40));
console.log(`通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);