/**
 * 黑马记账 —— 主进程入口
 *
 * 职责：建窗口、持数据库、通过 IPC 暴露接口
 * 设计原则：渲染进程不直接碰数据库，所有数据操作都在这里过一道
 */

const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const db1 = require('./db');
const { APP_NAME, APP_ID, APP_VERSION } = require('./app-info');

app.setName(APP_ID);

let db = null;
let mainWindow = null;

function dbPath() {
  return path.join(app.getPath('userData'), 'heima.db');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    title: APP_NAME,
    backgroundColor: '#f7f8fa',
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../../build/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/** 统一包装：把异常转成 {ok:false}，前端好处理 */
function handle(channel, fn) {
  ipcMain.handle(channel, (_e, ...args) => {
    try {
      return { ok: true, data: fn(...args) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
}

/* ---------------- IPC 接口 ---------------- */

handle('app:bootstrap', () => ({
  categories: db1.getCategoryTree(db),
  stats: db1.getStats(db),
  dbPath: dbPath(),
  appName: APP_NAME,
  version: APP_VERSION,
  electronVersion: process.versions.electron,
}));

handle('expense:add', (input) => ({ id: db1.addExpense(db, input) }));
handle('expense:list', (range) => db1.listExpenses(db, range));
handle('expense:update', ({ id, ...rest }) => db1.updateExpense(db, id, rest));
handle('expense:delete', ({ id }) => db1.deleteExpense(db, id));
handle('expense:restore', ({ id }) => db1.restoreExpense(db, id));

handle('stats:range', ({ start, end }) => db1.sumRange(db, start, end));
handle('stats:byRoot', ({ start, end }) => db1.sumByRoot(db, start, end));
handle('stats:byChild', ({ rootId, start, end }) => db1.sumByChild(db, rootId, start, end));

/** 导出 CSV：让用户选保存位置 */
handle('data:exportCsv', async ({ start, end }) => {
  const rows = db1.listExpenses(db, { start, end, limit: 100000 });
  if (rows.length === 0) throw new Error('这个时间段没有数据可导出');

  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  // UTF-8 BOM：Excel 打开中文不乱码的关键
  const lines = ['\ufeff日期,大类,小类,金额(元),备注'];
  for (const r of rows) {
    const d = r.occurred_at.slice(0, 10);
    lines.push(
      [d, r.root_name, r.child_name, (r.amount_cents / 100).toFixed(2), r.note || '']
        .map(esc)
        .join(',')
    );
  }

  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '导出流水',
    defaultPath: `黑马记账_${(start || '').slice(0, 7) || '全部'}.csv`,
    filters: [{ name: 'CSV 文件', extensions: ['csv'] }],
  });
  if (canceled || !filePath) throw new Error('已取消导出');

  fs.writeFileSync(filePath, lines.join('\r\n'), 'utf8');
  return { filePath, count: rows.length };
});

/** 打开数据所在文件夹 */
handle('data:openFolder', async () => {
  await shell.openPath(path.dirname(dbPath()));
  return true;
});

/** 备份数据库：复制一份到用户选的位置 */
handle('data:backup', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '备份数据库',
    defaultPath: `heima-backup-${new Date().toISOString().slice(0, 10)}.db`,
    filters: [{ name: '数据库文件', extensions: ['db'] }],
  });
  if (canceled || !filePath) throw new Error('已取消备份');
  // 用 VACUUM INTO 拿到一致的快照，避免复制到写入一半的 WAL
  db.exec(`VACUUM INTO '${filePath.replace(/'/g, "''")}'`);
  return { filePath };
});

/* ---------------- 生命周期 ---------------- */

app.whenReady().then(() => {
  db = db1.openDatabase(dbPath());
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (db) {
    try {
      db.close();
    } catch (e) {}
    db = null;
  }
  if (process.platform !== 'darwin') app.quit();
});