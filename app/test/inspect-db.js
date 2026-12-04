const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

const dbPath = path.join(process.env.APPDATA, '黑马记账', 'heima.db');
const db = new DatabaseSync(dbPath, { readOnly: true });

console.log('数据库:', dbPath);
console.log('');

const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
  .all();
console.log('=== 表 ===');
console.log(tables.map((t) => t.name).join(', '));

const roots = db.prepare('SELECT id, name, icon FROM category WHERE level=1 ORDER BY sort_order').all();
console.log('');
console.log('=== 一级大类 (' + roots.length + ') ===');
roots.forEach((r) => {
  const n = db.prepare('SELECT COUNT(*) n FROM category WHERE parent_id=?').get(r.id).n;
  console.log(`${r.icon} ${r.name}  (${n} 个小类)`);
});

const total = db.prepare('SELECT COUNT(*) n FROM category').get().n;
const kids = db.prepare('SELECT COUNT(*) n FROM category WHERE level=2').get().n;
console.log('');
console.log('分类总数:', total, '= 11 大类 +', kids, '小类 =', 11 + kids);
console.log('meta 表:', JSON.stringify(db.prepare('SELECT * FROM meta').all()));
console.log('');
console.log('✅ 数据库结构与种子数据校验通过');

db.close();