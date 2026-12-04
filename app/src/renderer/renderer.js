/**
 * 黑马记账 —— 渲染进程逻辑
 *
 * 结构：
 *   状态 -> 渲染函数 -> 事件绑定
 * 所有数据都经 window.heima（IPC）拿，页面本身不碰数据库
 */

const $ = (id) => document.getElementById(id);

const PAGE_TITLES = { home: '首页', records: '流水', stats: '统计', category: '分类管理', snake: '贪吃蛇' };

const state = {
  categories: [],       // 两级分类树
  catIndex: new Map(),  // id -> 分类节点（含 parent 引用）
  month: todayMonth(),  // 'YYYY-MM'
  expenses: [],
  editingId: null,      // null = 新增；有值 = 编辑
  pickedRootId: null,
  pickedChildId: null,
};

/* ============ 工具 ============ */

function todayMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 'YYYY-MM' -> {start, end}，end 是下月 1 号（左闭右开） */
function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return { start: `${month}-01T00:00:00`, end: `${ny}-${String(nm).padStart(2, '0')}-01T00:00:00` };
}

function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** 分 -> ¥ 文本 */
function yuan(cents) {
  return '¥' + (cents / 100).toFixed(2);
}

/** 输入框里的一串字符 -> 分（整数），非法返回 null */
function parseAmount(text) {
  const s = String(text).trim().replace(/[，,]/g, '');
  if (!s) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100);
  if (!Number.isFinite(n) || n <= 0 || n > 9999999999) return null;
  return n;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}

let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 1800);
}

function showError(msg) {
  const box = $('error-box');
  box.textContent = msg;
  box.classList.remove('hidden');
  setTimeout(() => box.classList.add('hidden'), 6000);
}

/* ============ 启动 ============ */

async function boot() {
  let data;
  try {
    data = await window.heima.bootstrap();
  } catch (err) {
    showError('启动失败：' + err.message);
    return;
  }

  state.categories = data.categories;
  buildCatIndex();
  $('version').textContent = `${data.appName} v${data.version}`;
  $('db-path').textContent = data.dbPath;
  $('stat-roots').textContent = state.categories.length;
  $('stat-cats').textContent = state.categories.reduce((s, c) => s + c.children.length, 0);

  bindGlobalEvents();
  renderAll();
}

/** 建 id -> 节点 索引，方便反查名称 */
function buildCatIndex() {
  state.catIndex.clear();
  for (const root of state.categories) {
    state.catIndex.set(root.id, { ...root, __root: root });
    for (const child of root.children) {
      state.catIndex.set(child.id, { ...child, __root: root });
    }
  }
}

/* ============ 渲染 ============ */

async function renderAll() {
  await Promise.all([renderHome(), renderRecords(), renderStats()]);
  renderCategoryPage();
}

const range = () => monthRange(state.month);

async function renderHome() {
  const { start, end } = range();
  $('current-month').textContent = state.month.replace('-', ' 年 ') + ' 月';

  try {
    const [sum, byRoot] = await Promise.all([
      window.heima.statsRange({ start, end }),
      window.heima.statsByRoot({ start, end }),
    ]);

    $('hero-amount').textContent = yuan(sum.totalCents);
    $('stat-count').textContent = sum.count;

    const days = new Date(
      Number(state.month.split('-')[0]),
      Number(state.month.split('-')[1]),
      0
    ).getDate();
    $('stat-avg').textContent = '日均 ' + yuan(Math.round(sum.totalCents / days));

    $('hero-sub').textContent =
      sum.count === 0 ? '这个月还没有记账' : `本月共 ${sum.count} 笔，平均每笔 ${yuan(Math.round(sum.totalCents / sum.count))}`;

    renderBars($('home-bars'), byRoot, sum.totalCents, false);
  } catch (err) {
    showError('读取统计失败：' + err.message);
  }
}

/** 渲染条形图；drillable=true 时点击可展开小类 */
function renderBars(container, rows, totalCents, drillable) {
  if (!rows || rows.length === 0) {
    container.innerHTML =
      '<div class="empty" style="height:180px"><div class="empty-ico">📊</div><div class="empty-title">本期还没有支出</div><div class="empty-note">点右上角「记一笔」开始记账</div></div>';
    return;
  }

  container.innerHTML = '';
  for (const row of rows) {
    const pct = totalCents > 0 ? (row.total_cents / totalCents) * 100 : 0;

    const wrap = document.createElement('div');
    wrap.className = 'bar-row' + (drillable ? ' clickable' : '');
    wrap.innerHTML = `
      <div class="bar-head">
        <span class="bar-name">${row.icon || ''} ${escapeHtml(row.name)}</span>
        <span class="bar-meta">${row.cnt} 笔 · ${pct.toFixed(1)}%</span>
        <span class="bar-amt">${yuan(row.total_cents)}</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
    `;

    if (drillable) {
      wrap.addEventListener('click', () => toggleDrill(wrap, row));
    }
    container.appendChild(wrap);
  }
}

/** 展开/收起某大类的小类明细 */
async function toggleDrill(wrap, rootRow) {
  const existing = wrap.querySelector('.bar-children');
  if (existing) {
    existing.remove();
    return;
  }
  const { start, end } = range();
  try {
    const children = await window.heima.statsByChild({ rootId: rootRow.id, start, end });
    const box = document.createElement('div');
    box.className = 'bar-children';
    box.innerHTML = children
      .map(
        (c) =>
          `<div class="bar-child"><span class="n">${escapeHtml(c.name)}</span><span class="v">${yuan(
            c.total_cents
          )}</span></div>`
      )
      .join('');
    wrap.appendChild(box);
  } catch (err) {
    showError('读取明细失败：' + err.message);
  }
}

async function renderRecords() {
  const { start, end } = range();
  const list = $('record-list');

  try {
    const rows = await window.heima.listExpenses({ start, end });
    state.expenses = rows;

    if (rows.length === 0) {
      list.innerHTML =
        '<div class="empty"><div class="empty-ico">📋</div><div class="empty-title">本月还没有流水</div><div class="empty-note">点右上角「记一笔」记下第一笔开销</div></div>';
      return;
    }

    list.innerHTML = '';
    let lastDay = null;
    for (const r of rows) {
      const day = r.occurred_at.slice(0, 10);
      if (day !== lastDay) {
        lastDay = day;
        const head = document.createElement('div');
        head.className = 'rec-day-head';
        head.textContent = day;
        list.appendChild(head);
      }

      const item = document.createElement('div');
      item.className = 'rec-item';
      item.innerHTML = `
        <div class="rec-ico">${r.root_icon || '📦'}</div>
        <div class="rec-main">
          <div class="rec-cat">${escapeHtml(r.root_name || '')} / ${escapeHtml(r.child_name)}</div>
          ${r.note ? `<div class="rec-note">${escapeHtml(r.note)}</div>` : ''}
        </div>
        <div class="rec-amt">${yuan(r.amount_cents)}</div>
      `;
      item.addEventListener('click', () => openEditModal(r));
      list.appendChild(item);
    }
  } catch (err) {
    showError('读取流水失败：' + err.message);
  }
}

async function renderStats() {
  const { start, end } = range();
  try {
    const [sum, byRoot] = await Promise.all([
      window.heima.statsRange({ start, end }),
      window.heima.statsByRoot({ start, end }),
    ]);
    $('stats-total').textContent = yuan(sum.totalCents);
    $('stats-count').textContent = `共 ${sum.count} 笔`;
    renderBars($('stats-bars'), byRoot, sum.totalCents, true);
  } catch (err) {
    showError('读取统计失败：' + err.message);
  }
}

function renderCategoryPage() {
  const box = $('cat-list');
  box.innerHTML = '';
  for (const cat of state.categories) {
    const group = document.createElement('div');
    group.className = 'cat-group';
    group.innerHTML = `
      <div class="cat-group-head">
        <span>${cat.icon || ''}</span><span>${escapeHtml(cat.name)}</span>
        <span class="n">${cat.children.length} 个小类</span>
      </div>
      <div class="cat-children">
        ${cat.children.map((c) => `<span class="cat-child">${escapeHtml(c.name)}</span>`).join('')}
      </div>
    `;
    box.appendChild(group);
  }
}

/* ============ 弹窗 ============ */

function openAddModal() {
  state.editingId = null;
  // 优先恢复上次用的分类，没有就默认选中「餐饮」
  const last = loadLastPick();
  if (last) {
    state.pickedRootId = last.rootId;
    state.pickedChildId = last.childId;
  } else {
    const first = state.categories[0];
    state.pickedRootId = first ? first.id : null;
    state.pickedChildId = null;
  }

  $('modal-title').textContent = '记一笔';
  $('input-amount').value = '';
  $('input-note').value = '';
  $('input-date').value = todayStr();
  $('amount-hint').textContent = '';
  $('btn-delete').classList.add('hidden');

  renderRootTabs();
  renderChildGrid();
  showModal();
  setTimeout(() => $('input-amount').focus(), 30);
}

function openEditModal(row) {
  state.editingId = row.id;
  const node = state.catIndex.get(row.category_id);
  state.pickedRootId = node ? node.__root.id : null;
  state.pickedChildId = row.category_id;

  $('modal-title').textContent = '修改这笔';
  $('input-amount').value = (row.amount_cents / 100).toFixed(2);
  $('input-note').value = row.note || '';
  $('input-date').value = row.occurred_at.slice(0, 10);
  $('amount-hint').textContent = '';
  $('btn-delete').classList.remove('hidden');

  renderRootTabs();
  renderChildGrid();
  showModal();
  setTimeout(() => $('input-amount').focus(), 30);
}

function showModal() {
  $('modal-mask').classList.remove('hidden');
}

function closeModal() {
  $('modal-mask').classList.add('hidden');
}

function renderRootTabs() {
  const box = $('root-tabs');
  box.innerHTML = '';
  for (const cat of state.categories) {
    const btn = document.createElement('button');
    btn.className = 'root-tab' + (cat.id === state.pickedRootId ? ' active' : '');
    btn.textContent = `${cat.icon || ''} ${cat.name}`.trim();
    btn.addEventListener('click', () => {
      state.pickedRootId = cat.id;
      state.pickedChildId = null;
      renderRootTabs();
      renderChildGrid();
    });
    box.appendChild(btn);
  }
}

function renderChildGrid() {
  const box = $('child-grid');
  box.innerHTML = '';
  const root = state.categories.find((c) => c.id === state.pickedRootId);
  if (!root) {
    box.innerHTML = '<span class="grid-hint">请先选一个大类</span>';
    return;
  }
  for (const child of root.children) {
    const btn = document.createElement('button');
    btn.className = 'child-btn' + (child.id === state.pickedChildId ? ' active' : '');
    btn.textContent = child.name;
    btn.addEventListener('click', () => {
      state.pickedChildId = child.id;
      renderChildGrid();
    });
    box.appendChild(btn);
  }
}

/**
 * 记住上次用的分类，下次打开弹窗时预先选中
 * 目的：连续记账同一类开销时，少点两下
 */
function loadLastPick() {
  try {
    const raw = localStorage.getItem('heima:lastPick');
    if (!raw) return null;
    const pick = JSON.parse(raw);
    const node = state.catIndex.get(pick.childId);
    if (!node) return null;
    return { rootId: node.__root.id, childId: pick.childId };
  } catch (e) {
    return null;
  }
}

function saveLastPick(rootId, childId) {
  try {
    localStorage.setItem('heima:lastPick', JSON.stringify({ rootId, childId }));
  } catch (e) {}
}

/* ============ 保存 ============ */

/**
 * 防重复提交锁
 * 为什么需要：保存是异步的，如果用户在 300ms 内连按两次回车
 * （手快、或键盘重复触发），会记成两笔。这是记账软件最不能出的错。
 */
let saving = false;

async function saveExpense() {
  if (saving) return; // 上一次还没存完，直接忽略这次

  const hint = $('amount-hint');
  hint.textContent = '';

  const cents = parseAmount($('input-amount').value);
  if (cents === null) {
    hint.textContent = '请填一个有效金额，例如 28 或 28.50';
    $('input-amount').focus();
    return;
  }
  if (!state.pickedChildId) {
    hint.textContent = '请选择一个小类';
    return;
  }

  const date = $('input-date').value || todayStr();
  const payload = {
    amountCents: cents,
    categoryId: state.pickedChildId,
    occurredAt: `${date}T12:00:00`,
    note: $('input-note').value.trim(),
  };

  try {
    saving = true;
    if (state.editingId) {
      await window.heima.updateExpense({ id: state.editingId, ...payload });
      toast('已修改');
    } else {
      await window.heima.addExpense(payload);
      toast(`已记 ${yuan(cents)}`);
    }
    // 记住这次选的分类，下次直接预选
    saveLastPick(state.pickedRootId, payload.categoryId);

    // 记到别的月份时自动跳过去，免得"记完了看不见"
    const targetMonth = date.slice(0, 7);
    if (targetMonth !== state.month) {
      state.month = targetMonth;
    }

    closeModal();
    await renderAll();

    // 连续记账：清空表单，光标回金额框
    if (!state.editingId) {
      openAddModal();
      $('input-amount').focus();
    }
  } catch (err) {
    showError('保存失败：' + err.message);
  } finally {
    saving = false;
  }
}

async function deleteCurrent() {
  if (!state.editingId) return;
  try {
    await window.heima.deleteExpense({ id: state.editingId });
    toast('已删除');
    closeModal();
    await renderAll();
  } catch (err) {
    showError('删除失败：' + err.message);
  }
}

/* ============ 事件绑定 ============ */

/**
 * 贪吃蛇是否已经初始化过
 * 为什么放在模块级而不是挂在 page 字符串上：
 * page 是 dataset 取出的原始字符串，往上写属性会被静默丢弃，
 * 标记永远为假，导致每次点导航都重新 init() → 当前局分数被清零。
 */
let snakeInitialized = false;

function bindGlobalEvents() {
  // 左侧导航
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const page = btn.dataset.page;
      document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.page').forEach((p) => p.classList.toggle('hidden', p.id !== 'page-' + page));
      $('page-title').textContent = PAGE_TITLES[page] || '';

      // 贪吃蛇：首次进入时初始化（只做一次，不能重复 init，否则当前局进度被重置）
      // 离开页面时停表：游戏用 setInterval 驱动，不停表会一直空转浪费 CPU
      if (page === 'snake') {
        if (!snakeInitialized && typeof SnakeGame !== 'undefined') {
          SnakeGame.init();
          snakeInitialized = true;
        }
      } else if (typeof SnakeGame !== 'undefined') {
        SnakeGame.stop();
      }
    });
  });

  // 月份切换
  $('prev-month').addEventListener('click', () => {
    state.month = shiftMonth(state.month, -1);
    renderAll();
  });
  $('next-month').addEventListener('click', () => {
    state.month = shiftMonth(state.month, 1);
    renderAll();
  });

  // 记一笔
  $('btn-add').addEventListener('click', openAddModal);
  $('modal-close').addEventListener('click', closeModal);
  $('btn-cancel').addEventListener('click', closeModal);
  $('btn-save').addEventListener('click', saveExpense);
  $('btn-delete').addEventListener('click', deleteCurrent);

  // 点遮罩关闭
  $('modal-mask').addEventListener('click', (e) => {
    if (e.target === $('modal-mask')) closeModal();
  });

  // 导出的 CSV / 打开文件夹
  $('btn-export').addEventListener('click', async () => {
    try {
      const { start, end } = range();
      const res = await window.heima.exportCsv({ start, end });
      toast(`已导出 ${res.count} 笔`);
    } catch (err) {
      if (!/已取消/.test(err.message)) showError('导出失败：' + err.message);
    }
  });

  $('link-folder').addEventListener('click', async (e) => {
    e.preventDefault();
    try {
      await window.heima.openFolder();
    } catch (err) {
      showError('打开失败：' + err.message);
    }
  });

  // 键盘快捷键
  document.addEventListener('keydown', (e) => {
    const modalOpen = !$('modal-mask').classList.contains('hidden');
    const onSnakePage = !$('page-snake').classList.contains('hidden');

    // 游戏优先，但两个前提下才让它接管键盘：
    // 1. 记一笔弹窗没开着 —— 否则空格会被游戏吞掉，备注框里打不出空格
    // 2. 焦点不在输入框里 —— 否则方向键无法在输入框内移动光标
    const typingInField =
      e.target instanceof HTMLElement &&
      (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');

    if (onSnakePage && !modalOpen && !typingInField && typeof SnakeGame !== 'undefined') {
      if (SnakeGame.handleKey(e)) {
        e.preventDefault();
        return;
      }
    }

    if (e.key === 'Escape' && modalOpen) {
      closeModal();
      return;
    }
    // 弹窗内回车 = 保存（在备注框里也生效）
    if (e.key === 'Enter' && modalOpen && !e.isComposing) {
      e.preventDefault();
      saveExpense();
      return;
    }
    // Ctrl+N 新增。不做页面判断：文档 §5.3 承诺快捷键全局可用，
    // 为了游戏屏蔽它会破坏已文档化的行为，这里保持原样。
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openAddModal();
    }
  });

  // 金额框校验提示
  $('input-amount').addEventListener('input', () => {
    const v = $('input-amount').value.trim();
    const cents = parseAmount(v);
    $('amount-hint').textContent =
      v && cents === null ? '金额格式不对，最多两位小数' : '';
  });
}

boot();