/**
 * 黑马记账 —— 数据库层
 *
 * 技术选型：node:sqlite（Node 22+ 内置，零编译依赖）
 * 设计依据：产品文档第 4 章
 *
 * 核心约定：
 * 1. 金额一律存「分」（整数），显示时除以 100
 * 2. 流水只挂二级小类，大类靠 parent_id 现查现推
 * 3. 删除为软删除（deleted_at 非空即已删）
 */

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { CATEGORIES } = require('./seed-data');

const SCHEMA_VERSION = 1;

/**
 * 建表语句
 * 用 IF NOT EXISTS 保证重复启动不会报错
 */
const DDL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 分类表：parent_id 为空 = 一级大类，有值 = 二级小类
CREATE TABLE IF NOT EXISTS category (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  parent_id   INTEGER REFERENCES category(id),
  level       INTEGER NOT NULL CHECK (level IN (1, 2)),
  icon        TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1,
  is_builtin  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_category_parent ON category(parent_id);

-- 支出流水表
CREATE TABLE IF NOT EXISTS expense (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id   INTEGER NOT NULL REFERENCES category(id),
  occurred_at   TEXT    NOT NULL,             -- ISO 字符串，按此归属月份
  note          TEXT,
  kind          INTEGER NOT NULL DEFAULT 1,   -- 1=支出 2=收入（预留）
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL,
  deleted_at    TEXT
);

CREATE INDEX IF NOT EXISTS idx_expense_occurred  ON expense(occurred_at);
CREATE INDEX IF NOT EXISTS idx_expense_category  ON expense(category_id);
CREATE INDEX IF NOT EXISTS idx_expense_deleted   ON expense(deleted_at);

-- 元信息表：记录 schema 版本，将来升级用
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

/**
 * 打开（或创建）数据库，并确保结构就绪
 * @param {string} dbPath - 数据库文件绝对路径
 * @returns {DatabaseSync}
 */
function openDatabase(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(DDL);
  seedIfEmpty(db);
  db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run('schema_version', String(SCHEMA_VERSION));
  return db;
}

/**
 * 首次启动时写入内置分类；已有数据则跳过
 * 用 meta 表的 seeded 标记判断，而不是判断分类是否为空
 * —— 因为用户可能把所有分类都停用，但仍然不该重新灌入
 */
function seedIfEmpty(db) {
  const seeded = db.prepare("SELECT value FROM meta WHERE key = 'seeded'").get();
  if (seeded) return;

  const insert = db.prepare(
    'INSERT INTO category (name, parent_id, level, icon, sort_order, is_active, is_builtin) VALUES (?, ?, ?, ?, ?, 1, 1)'
  );

  db.exec('BEGIN');
  try {
    CATEGORIES.forEach((cat, i) => {
      const parent = insert.run(cat.name, null, 1, cat.icon, i);
      const parentId = Number(parent.lastInsertRowid);
      cat.children.forEach((child, j) => {
        insert.run(child, parentId, 2, null, j);
      });
    });
    db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', ?)").run(
      new Date().toISOString()
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * 读取全部启用中的分类，组装成两级树
 * @returns {Array<{id:number,name:string,icon:string,children:Array}>}
 */
function getCategoryTree(db) {
  const rows = db
    .prepare(
      `SELECT id, name, parent_id, level, icon, sort_order
         FROM category
        WHERE is_active = 1
        ORDER BY level, sort_order, id`
    )
    .all();

  const roots = [];
  const byId = new Map();

  for (const row of rows) {
    if (row.level === 1) {
      const node = { id: row.id, name: row.name, icon: row.icon || '', children: [] };
      roots.push(node);
      byId.set(row.id, node);
    }
  }
  for (const row of rows) {
    if (row.level === 2) {
      const parent = byId.get(row.parent_id);
      if (parent) parent.children.push({ id: row.id, name: row.name });
    }
  }
  return roots;
}

/* ============================================================
 *  流水（M2）
 * ============================================================ */

/**
 * 新增一笔支出
 * @param {object} db
 * @param {{amountCents:number, categoryId:number, occurredAt:string, note:string}} input
 */
function addExpense(db, input) {
  const { amountCents, categoryId, occurredAt, note } = input;
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error('金额必须是大于 0 的整数（分）');
  }
  const cat = db
    .prepare('SELECT id, level FROM category WHERE id = ?')
    .get(categoryId);
  if (!cat) throw new Error('分类不存在');
  if (cat.level !== 2) throw new Error('只能记在二级分类上');

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO expense (amount_cents, category_id, occurred_at, note, kind, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`
    )
    .run(amountCents, categoryId, occurredAt, note || null, now, now);
  return Number(info.lastInsertRowid);
}

/**
 * 查询流水（默认当月）
 * 返回时带上大类/小类名称，前端直接可用
 */
function listExpenses(db, { start, end, limit = 500 } = {}) {
  const rows = db
    .prepare(
      `SELECT e.id, e.amount_cents, e.category_id, e.occurred_at, e.note,
              e.created_at, e.updated_at,
              c2.name AS child_name,
              c1.name AS root_name,
              c1.icon AS root_icon
         FROM expense e
         JOIN category c2 ON c2.id = e.category_id
         LEFT JOIN category c1 ON c1.id = c2.parent_id
        WHERE e.deleted_at IS NULL
          AND (? IS NULL OR e.occurred_at >= ?)
          AND (? IS NULL OR e.occurred_at < ?)
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT ?`
    )
    .all(start || null, start || null, end || null, end || null, limit);
  return rows;
}

/** 改一笔 */
function updateExpense(db, id, input) {
  const { amountCents, categoryId, occurredAt, note } = input;
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error('金额必须是大于 0 的整数（分）');
  }
  db.prepare(
    `UPDATE expense
        SET amount_cents = ?, category_id = ?, occurred_at = ?, note = ?, updated_at = ?
      WHERE id = ? AND deleted_at IS NULL`
  ).run(amountCents, categoryId, occurredAt, note || null, new Date().toISOString(), id);
  return true;
}

/** 软删除一笔（可恢复） */
function deleteExpense(db, id) {
  db.prepare('UPDATE expense SET deleted_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    id
  );
  return true;
}

/** 恢复一笔 */
function restoreExpense(db, id) {
  db.prepare('UPDATE expense SET deleted_at = NULL WHERE id = ?').run(id);
  return true;
}

/* ============================================================
 *  统计（M3）
 * ============================================================ */

/** 某时间段的总额与笔数 */
function sumRange(db, start, end) {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total, COUNT(*) AS cnt
         FROM expense
        WHERE deleted_at IS NULL
          AND (? IS NULL OR occurred_at >= ?)
          AND (? IS NULL OR occurred_at < ?)`
    )
    .get(start || null, start || null, end || null, end || null);
  return { totalCents: r.total, count: r.cnt };
}

/** 按一级大类汇总某时间段 */
function sumByRoot(db, start, end) {
  return db
    .prepare(
      `SELECT c1.id, c1.name, c1.icon, COALESCE(SUM(e.amount_cents), 0) AS total_cents,
              COUNT(e.id) AS cnt
         FROM category c1
         JOIN category c2 ON c2.parent_id = c1.id
         LEFT JOIN expense e ON e.category_id = c2.id
              AND e.deleted_at IS NULL
              AND (? IS NULL OR e.occurred_at >= ?)
              AND (? IS NULL OR e.occurred_at < ?)
        WHERE c1.level = 1
        GROUP BY c1.id
       HAVING total_cents > 0
        ORDER BY total_cents DESC`
    )
    .all(start || null, start || null, end || null, end || null);
}

/** 按二级小类汇总某大类 */
function sumByChild(db, rootId, start, end) {
  return db
    .prepare(
      `SELECT c2.id, c2.name, COALESCE(SUM(e.amount_cents), 0) AS total_cents,
              COUNT(e.id) AS cnt
         FROM category c2
         LEFT JOIN expense e ON e.category_id = c2.id
              AND e.deleted_at IS NULL
              AND (? IS NULL OR e.occurred_at >= ?)
              AND (? IS NULL OR e.occurred_at < ?)
        WHERE c2.parent_id = ?
        GROUP BY c2.id
       HAVING total_cents > 0
        ORDER BY total_cents DESC`
    )
    .all(start || null, start || null, end || null, end || null, rootId);
}

/** 统计用：分类、流水的数量 */
function getStats(db) {
  const catCount = db
    .prepare('SELECT COUNT(*) AS n FROM category WHERE is_active = 1')
    .get().n;
  const rootCount = db
    .prepare('SELECT COUNT(*) AS n FROM category WHERE level = 1 AND is_active = 1')
    .get().n;
  const expenseCount = db
    .prepare('SELECT COUNT(*) AS n FROM expense WHERE deleted_at IS NULL')
    .get().n;
  return { catCount, rootCount, expenseCount };
}

module.exports = {
  openDatabase,
  getCategoryTree,
  getStats,
  addExpense,
  listExpenses,
  updateExpense,
  deleteExpense,
  restoreExpense,
  sumRange,
  sumByRoot,
  sumByChild,
  SCHEMA_VERSION,
};