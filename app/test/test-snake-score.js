/**
 * 核心规则验证：吃到食物 -> 加分 -> 变长 -> 加速
 *
 * 做法：用测试钩子把食物精确摆到蛇头正前方，
 * 再用真实的方向键控制，观察下一步是否必然吃到。
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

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

  await js(`localStorage.removeItem('heima:snakeBest')`);
  await js(`document.querySelector('[data-page="snake"]').click()`);
  await sleep(700);

  // 开始游戏
  await js(`document.getElementById('snake-start').click()`);
  await sleep(200);

  // 读初始状态
  const s0 = JSON.parse(await js(`JSON.stringify(SnakeGame.__testState())`));
  console.log('  [初始] 长度=' + s0.length + ' 得分=' + s0.score + ' 速度=' + s0.speed + 'ms');

  // 把食物摆到蛇头正右方一格（蛇初始朝右）
  const placed = await js(`(() => {
    const s = SnakeGame.__testState();
    const h = s.head;
    if (!h) return null;
    SnakeGame.__testPlaceFood(h.x + 1, h.y);
    return SnakeGame.__testState();
  })()`);
  check('食物已摆到蛇头正前方', placed && placed.food.x === s0.head.x + 1, placed && placed.food);

  // 等一步（初始 150ms/步）
  await sleep(400);

  const s1 = JSON.parse(await js(`JSON.stringify(SnakeGame.__testState())`));
  console.log('  [吃后] 长度=' + s1.length + ' 得分=' + s1.score + ' 速度=' + s1.speed + 'ms');

  check('得分 +1', s1.score === s0.score + 1, { before: s0.score, after: s1.score });
  check('蛇身变长 1 格', s1.length === s0.length + 1, { before: s0.length, after: s1.length });
  check('速度加快', s1.speed < s0.speed, { before: s0.speed, after: s1.speed });

  const uiScore = await js(`document.getElementById('snake-score').textContent`);
  check('界面得分同步', uiScore === String(s1.score), uiScore);

  const storedBest = await js(`localStorage.getItem('heima:snakeBest')`);
  check('最高分已写入 localStorage', Number(storedBest) === s1.score, storedBest);

  // 再吃一个，验证连续得分
  await js(`(() => {
    const s = SnakeGame.__testState();
    SnakeGame.__testPlaceFood(s.head.x + 1, s.head.y);
  })()`);
  await sleep(400);
  const s2 = JSON.parse(await js(`JSON.stringify(SnakeGame.__testState())`));
  check('连吃两个得分 2', s2.score === 2, s2.score);
  check('连吃两个变长 5 格', s2.length === 5, s2.length);

  await win.webContents.capturePage().then((img) =>
    fs.writeFileSync(path.join(__dirname, 'shots', 'snake-5-eaten.png'), img.toPNG())
  );

  // 验证咬到自己：把食物挪走，让蛇绕圈咬自己
  // 简化版：验证 180 度掉头的防护（按反方向不应该立刻死）
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`);
  await sleep(300);
  const s3 = JSON.parse(await js(`JSON.stringify(SnakeGame.__testState())`));
  check('按反方向不会立刻撞死（掉头保护）', s3.over === false, { over: s3.over });

  console.log('');
  console.log('='.repeat(40));
  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  setTimeout(() => app.quit(), 300);
});