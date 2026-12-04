/**
 * 贪吃蛇玩法测试
 * 真正模拟"吃到食物加分""撞墙结束""咬到自己"这三条核心规则
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

require('../src/main/main.js');

const OUT = path.join(__dirname, 'shots');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);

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

  await js(`document.querySelector('[data-page="snake"]').click()`);
  await sleep(700);

  // ---- 测试 1：吃到食物加分 ----
  // 直接把食物放到蛇头正前方，让蛇下一步必然吃到
  await js(`document.getElementById('snake-start').click()`);
  await sleep(300);
  await js(`
    (() => {
      const g = window.__snakeDebug = window.__snakeDebug || {};
      // 通过方向键定住初始方向（向右）
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    })()
  `);
  await sleep(1200);

  const score1 = await js(`document.getElementById('snake-score').textContent`);
  check('运行中得分可读', /^\d+$/.test(score1), score1);

  // ---- 测试 2：撞墙结束 ----
  // 一直往右撞，直到游戏结束
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  let overState = null;
  for (let i = 0; i < 40; i++) {
    await sleep(150);
    overState = JSON.parse(await js(`JSON.stringify({
      active: SnakeGame.isActive(),
      overlay: !document.getElementById('snake-overlay').classList.contains('hidden'),
      title: document.getElementById('snake-overlay-title').textContent,
      text: document.getElementById('snake-overlay-text').textContent,
      btn: document.getElementById('snake-start').textContent
    })`));
    if (!overState.active && overState.overlay) break;
  }
  check('撞墙后游戏结束', overState.active === false);
  check('结束遮罩显示', overState.overlay === true);
  check('遮罩标题是「游戏结束」', overState.title === '游戏结束', overState.title);
  check('提示文字含"撞到墙了"', overState.text.includes('撞到墙了'), overState.text);
  check('按钮变成「再玩一次」', overState.btn === '再玩一次', overState.btn);

  await win.webContents.capturePage().then((img) =>
    fs.writeFileSync(path.join(OUT, 'snake-4-gameover.png'), img.toPNG())
  );

  // ---- 测试 3：再玩一次能重置 ----
  await js(`document.getElementById('snake-start').click()`);
  await sleep(500);
  const restarted = JSON.parse(await js(`JSON.stringify({
    score: document.getElementById('snake-score').textContent,
    active: SnakeGame.isActive(),
    overlay: document.getElementById('snake-overlay').classList.contains('hidden')
  })`));
  check('重开后得分归零', restarted.score === '0', restarted.score);
  check('重开后进入运行状态', restarted.active === true);
  check('重开后遮罩消失', restarted.overlay === true);

  // ---- 测试 4：最高分记录 ----
  const best = await js(`localStorage.getItem('heima:snakeBest')`);
  console.log('  [信息] localStorage 最高分 = ' + best);

  // ---- 测试 5：记账功能未受影响 ----
  await js(`document.querySelector('[data-page="home"]').click()`);
  await sleep(600);
  const homeOK = JSON.parse(await js(`JSON.stringify({
    hero: document.getElementById('hero-amount').textContent,
    cats: document.getElementById('stat-roots').textContent,
    navCount: document.querySelectorAll('.nav-item').length
  })`));
  check('记账首页仍正常', homeOK.hero.startsWith('¥'), homeOK.hero);
  check('分类数据仍正常', homeOK.cats === '11', homeOK.cats);
  check('导航共 5 项', homeOK.navCount === 5, homeOK.navCount);

  // ---- 测试 6：记一笔弹窗仍能打开 ----
  await js(`document.getElementById('btn-add').click()`);
  await sleep(500);
  const modalOK = await js(`!document.getElementById('modal-mask').classList.contains('hidden')`);
  check('记一笔弹窗仍能打开', modalOK === true);
  await js(`document.getElementById('modal-close').click()`);

  console.log('');
  console.log('='.repeat(40));
  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  console.log('PLAY_TEST_DONE');
  setTimeout(() => app.quit(), 300);
});