/**
 * 黑马记账 —— 预加载脚本
 *
 * 安全桥：页面只能通过 window.heima 访问下面这些方法，
 * 拿不到 Node 的任何能力（fs、require 等都不可见）。
 */

const { contextBridge, ipcRenderer } = require('electron');

/** 把 {ok, data, error} 拆开，失败直接 throw，调用方用 try/catch */
async function call(channel, payload) {
  const res = await ipcRenderer.invoke(channel, payload);
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

contextBridge.exposeInMainWorld('heima', {
  bootstrap: () => call('app:bootstrap'),

  addExpense: (input) => call('expense:add', input),
  listExpenses: (range) => call('expense:list', range),
  updateExpense: (payload) => call('expense:update', payload),
  deleteExpense: (payload) => call('expense:delete', payload),
  restoreExpense: (payload) => call('expense:restore', payload),

  statsRange: (range) => call('stats:range', range),
  statsByRoot: (range) => call('stats:byRoot', range),
  statsByChild: (range) => call('stats:byChild', range),

  exportCsv: (range) => call('data:exportCsv', range),
  openFolder: () => call('data:openFolder'),
  backup: () => call('data:backup'),
});