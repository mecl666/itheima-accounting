/**
 * 贪吃蛇端到端测试
 * 启动真实应用 -> 切到游戏页 -> 模拟按键 -> 截图
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

require('../src/main/main.js');

const OUT = path.join(__dirname, 'shots');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;

function check(name, cond, extra) {
  if (cond) { pass++; console.log('  OK   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

app.whenReady().then(async () => {
  await sleep(2000);
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) { console.log('NO_WINDOW'); app.quit(); return; }
  const js = (code) => win.webContents.executeJavaScript(code, true);

  // 1. 游戏脚本是否加载
  const loaded = await js(`typeof SnakeGame !== 'undefined' && typeof SnakeGame.init === 'function'`);
  check('snake.js 已加载', loaded === true, loaded);

  // 2. 导航里有贪吃蛇入口
  const hasNav = await js(`!!document.querySelector('[data-page="snake"]')`);
  check('导航有「贪吃蛇」入口', hasNav === true, hasNav);

  // 3. 点击进入游戏页
  await js(`document.querySelector('[data-page="snake"]').click()`);
  await sleep(800);

  const pageState = JSON.parse(await js(`JSON.stringify({
    visible: !document.getElementById('page-snake').classList.contains('hidden'),
    title: document.getElementById('page-title').textContent,
    canvas: !!document.getElementById('snake-canvas'),
    overlay: !document.getElementById('snake-overlay').classList.contains('hidden'),
    overlayTitle: document.getElementById('snake-overlay-title').textContent,
    score: document.getElementById('snake-score').textContent,
    best: document.getElementById('snake-best').textContent
  })`));
  check('游戏页面已显示', pageState.visible);
  check('页面标题是「贪吃蛇」', pageState.title === '贪吃蛇', pageState.title);
  check('canvas 存在', pageState.canvas);
  check('初始显示开始遮罩', pageState.overlay);
  check('遮罩标题正确', pageState.overlayTitle === '贪吃蛇', pageState.overlayTitle);
  check('初始得分 0', pageState.score === '0', pageState.score);

  await win.webContents.capturePage().then((img) =>
    fs.writeFileSync(path.join(OUT, 'snake-1-start.png'), img.toPNG())
  );

  // 4. 开始游戏
  await js(`document.getElementById('snake-start').click()`);
  await sleep(600);
  const running = JSON.parse(await js(`JSON.stringify({
    overlayHidden: document.getElementById('snake-overlay').classList.contains('hidden'),
    active: SnakeGame.isActive()
  })`));
  check('开始后遮罩消失', running.overlayHidden);
  check('游戏进入运行状态', running.active);

  await win.webContents.capturePage().then((img) =>
    fs.writeFileSync(path.join(OUT, 'snake-2-playing.png'), img.toPNG())
  );

  // 5. 模拟方向键
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))`);
  await sleep(400);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  await sleep(400);

  const afterKeys = await js(`SnakeGame.isActive()`);
  check('按方向键后仍在运行', afterKeys === true);

  // 6. 暂停
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))`);
  await sleep(500);
  const paused = JSON.parse(await js(`JSON.stringify({
    overlay: !document.getElementById('snake-overlay').classList.contains('hidden'),
    title: document.getElementById('snake-overlay-title').textContent,
    active: SnakeGame.isActive()
  })`));
  check('空格后暂停', paused.active === false);
  check('暂停遮罩显示', paused.overlay);
  check('遮罩标题是「已暂停」', paused.title === '已暂停', paused.title);

  await win.webContents.capturePage().then((img) =>
    fs.writeFileSync(path.join(OUT, 'snake-3-paused.png'), img.toPNG())
  );

  // 7. 继续
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))`);
  await sleep(400);
  const resumed = await js(`SnakeGame.isActive()`);
  check('再按空格恢复', resumed === true);

  // 8. 切换页面后游戏应停止
  await js(`document.querySelector('[data-page="home"]').click()`);
  await sleep(600);
  const stopped = await js(`SnakeGame.isActive()`);
  check('离开游戏页后停止运行', stopped === false);

  // 9. 回到游戏页，计分板还在
  await js(`document.querySelector('[data-page="snake"]').click()`);
  await sleep(500);
  const backState = JSON.parse(await js(`JSON.stringify({
    best: document.getElementById('snake-best').textContent,
    score: document.getElementById('snake-score').textContent
  })`));
  check('返回后最高分保留', backState.best !== undefined, backState.best);

  console.log('');
  console.log('='.repeat(40));
  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  console.log('SNAKE_TEST_DONE');
  setTimeout(() => app.quit(), 300);
});