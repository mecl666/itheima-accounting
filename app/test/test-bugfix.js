/**
 * 三个 bug 的回归测试
 *
 * 1. 切换页面后，当前局分数不能被清零
 * 2. 游戏页开记一笔弹窗时，备注框里能打出空格
 * 3. 游戏页 Ctrl+N 仍能呼出记一笔
 */
const { app, BrowserWindow } = require('electron');
require('../src/main/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(n, c, e) {
  if (c) { pass++; console.log('  OK   ' + n); }
  else { fail++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}

app.whenReady().then(async () => {
  await sleep(2000);
  const win = BrowserWindow.getAllWindows()[0];
  const js = (c) => win.webContents.executeJavaScript(c, true);

  // ============ BUG 1：切页面后分数清零 ============
  console.log('=== Bug 1: 切页面后当前局分数应保留 ===');
  await js(`localStorage.removeItem('heima:snakeBest')`);
  await js(`document.querySelector('[data-page="snake"]').click()`);
  await sleep(500);
  await js(`document.getElementById('snake-start').click()`);
  await sleep(200);

  // 吃两格食物，拿到 2 分
  await js(`(() => { const s = SnakeGame.__testState(); SnakeGame.__testPlaceFood(s.head.x+1, s.head.y); })()`);
  await sleep(350);
  await js(`(() => { const s = SnakeGame.__testState(); SnakeGame.__testPlaceFood(s.head.x+1, s.head.y); })()`);
  await sleep(350);

  const scoreBefore = await js(`document.getElementById('snake-score').textContent`);
  check('切走前已得 2 分', scoreBefore === '2', scoreBefore);

  // 切到流水页，再切回贪吃蛇
  await js(`document.querySelector('[data-page="records"]').click()`);
  await sleep(500);
  await js(`document.querySelector('[data-page="snake"]').click()`);
  await sleep(600);

  const scoreAfter = await js(`document.getElementById('snake-score').textContent`);
  const overlayShown = await js(`!document.getElementById('snake-overlay').classList.contains('hidden')`);

  check('切回后分数仍是 2（不再清零）', scoreAfter === '2', scoreAfter);
  check('切回后不弹回欢迎页', overlayShown === false, overlayShown);

  // ============ BUG 2：弹窗打开时游戏不抢键盘 ============
  console.log('');
  console.log('=== Bug 2: 游戏页开弹窗后，备注框能打空格 ===');

  // 先确保游戏在运行
  const running = await js(`SnakeGame.isActive()`);
  if (!running) {
    await js(`document.getElementById('snake-start').click()`);
    await sleep(400);
  }

  await js(`document.getElementById('btn-add').click()`);
  await sleep(500);
  const modalOpen = await js(`!document.getElementById('modal-mask').classList.contains('hidden')`);
  check('弹窗已打开', modalOpen === true);

  // 焦点放到备注框，按空格看是否被吞
  const spaceSwallowed = await js(`(() => {
    const note = document.getElementById('input-note');
    note.focus();
    note.value = '';
    const ev = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    note.dispatchEvent(ev);
    // 如果被 preventDefault，说明游戏抢走了这个键
    return ev.defaultPrevented;
  })()`);
  check('空格键不再被游戏吞掉', spaceSwallowed === false, { defaultPrevented: spaceSwallowed });

  // 输入框里方向键也应正常（不被游戏截走）
  const arrowSwallowed = await js(`(() => {
    const note = document.getElementById('input-note');
    const ev = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    note.dispatchEvent(ev);
    return ev.defaultPrevented;
  })()`);
  check('输入框里方向键不被游戏截走', arrowSwallowed === false, { defaultPrevented: arrowSwallowed });

  await js(`document.getElementById('modal-close').click()`);
  await sleep(300);

  // ============ BUG 3：游戏页 Ctrl+N 可用 ============
  console.log('');
  console.log('=== Bug 3: 游戏页 Ctrl+N 应能呼出记一笔 ===');

  const ctrlNWorks = await js(`(() => {
    const ev = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    return true;
  })()`);
  await sleep(600);
  const modalFromGame = await js(`!document.getElementById('modal-mask').classList.contains('hidden')`);
  check('游戏页 Ctrl+N 能打开记一笔', modalFromGame === true, { opened: modalFromGame });

  if (modalFromGame) {
    await js(`document.getElementById('modal-close').click()`);
    await sleep(200);
  }

  console.log('');
  console.log('='.repeat(40));
  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  console.log('BUGFIX_TEST_DONE');
  setTimeout(() => app.quit(), 300);
});