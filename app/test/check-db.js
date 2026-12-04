const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const dir = path.join(process.env.APPDATA, 'heima-accounting');
console.log('数据目录:', dir);
if (!fs.existsSync(dir)) {
  console.log('目录不存在');
  process.exit(0);
}

console.log('\n=== 目录内容 ===');
for (const f of fs.readdirSync(dir)) {
  const st = fs.statSync(path.join(dir, f));
  if (st.isFile()) console.log('  ' + f + '  ' + st.size + ' 字节  ' + st.mtime.toLocaleString());
}

const dbFile = path.join(dir, 'heima.db');
if (!fs.existsSync(dbFile)) {
  console.log('\n没有 heima.db');
  process.exit(0);
}

const db = new DatabaseSync(dbFile, { readOnly: true });
console.log('\n=== 数据统计 ===');
console.log('分类数:', db.prepare('SELECT COUNT(*) n FROM category').get().n);
const exp = db.prepare('SELECT COUNT(*) n FROM expense').get().n;
console.log('流水数:', exp);
if (exp > 0) {
  const rows = db.prepare('SELECT id, amount_cents, note, deleted_at FROM expense ORDER BY id DESC LIMIT 5').all();
  rows.forEach((r) => console.log('   #' + r.id + ' ' + r.amount_cents + '分  ' + (r.note || '(无备注)') + (r.deleted_at ? ' [已删]' : '')));
}
console.log('meta:', JSON.stringify(db.prepare('SELECT * FROM meta').all()));
db.close();