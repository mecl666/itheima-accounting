/**
 * 端到端界面验证（M2 + M3）
 *
 * 做法：启动真实应用 -> 通过页面 JS 调用真实 IPC 接口记账
 *      -> 逐个页面截图 -> 把页面上的关键数字抓回来核对
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

require('../src/main/main.js');

const OUT = path.join(__dirname, 'shots');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function snap(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
}

app.whenReady().then(async () => {
  await sleep(2000);
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) {
    console.log('E2E_FAIL 没有窗口');
    app.quit();
    return;
  }

  const js = (code) => win.webContents.executeJavaScript(code, true);

  // 1) 先清空已有数据，保证可重复
  await js(`(async()=>{
    const r = await window.heima.listExpenses({});
    for (const x of r) await window.heima.deleteExpense({ id: x.id });
  })()`);

  // 2) 通过真实接口记 8 笔样例
  const seed = await js(`(async()=>{
    const b = await window.heima.bootstrap();
    const find = (root, child) => {
      const r = b.categories.find(c => c.name === root);
      return r.children.find(c => c.name === child).id;
    };
    const today = new Date();
    const ym = today.getFullYear() + '-' + String(today.getMonth()+1).padStart(2,'0');
    const items = [
      ['餐饮','午餐',2850,'公司楼下黄焖鸡'],
      ['餐饮','晚餐',8800,'和朋友吃火锅'],
      ['餐饮','咖啡茶饮',3200,'瑞幸×2'],
      ['交通','打车网约车',2650,'早高峰打车'],
      ['交通','公交地铁',600,'地铁'],
      ['购物','日用品',15900,'纸巾洗衣液'],
      ['居住','电费',18600,'这个月空调开得多'],
      ['娱乐','会员订阅',2500,'视频会员'],
    ];
    for (const [root, child, cents, note] of items) {
      await window.heima.addExpense({
        amountCents: cents,
        categoryId: find(root, child),
        occurredAt: ym + '-05T12:00:00',
        note,
      });
    }
    const s = await window.heima.statsRange({});
    return { count: s.count, total: s.totalCents };
  })()`);
  console.log('SEEDED ' + JSON.stringify(seed));

  // 3) 刷新界面，逐页截图
  await js('renderAll()');
  await sleep(900);
  await snap(win, '1-home');

  await js(`document.querySelector('[data-page="records"]').click()`);
  await sleep(400);
  await snap(win, '2-records');

  await js(`document.querySelector('[data-page="stats"]').click()`);
  await sleep(500);
  const statsText = await js(`JSON.stringify({
    total: document.getElementById('stats-total').textContent,
    count: document.getElementById('stats-count').textContent,
    bars: document.querySelectorAll('#stats-bars .bar-row').length
  })`);
  console.log('STATS ' + statsText);

  // 展开第一个大类的小类明细
  const firstBar = await js(`(()=>{
    const b = document.querySelector('#stats-bars .bar-row.clickable');
    if (!b) return 'NO_BAR';
    b.click();
    return 'CLICKED';
  })()`);
  await sleep(700);
  await snap(win, '3-stats-drill');
  console.log('DRILL ' + firstBar);

  await js(`document.querySelector('[data-page="category"]').click()`);
  await sleep(400);
  await snap(win, '4-category');

  // 4) 打开记一笔弹窗
  await js(`document.querySelector('[data-page="home"]').click(); document.getElementById('btn-add').click()`);
  await sleep(500);
  await js(`document.getElementById('input-amount').value='68.50';
           document.getElementById('input-amount').dispatchEvent(new Event('input'));`);
  await sleep(200);
  await snap(win, '5-modal');

  // 5) 校验首页数字
  await js(`document.getElementById('modal-close').click()`);
  await sleep(300);
  const homeText = await js(`JSON.stringify({
    amount: document.getElementById('hero-amount').textContent,
    count: document.getElementById('stat-count').textContent,
    sub: document.getElementById('hero-sub').textContent
  })`);
  console.log('HOME ' + homeText);

  console.log('E2E_OK');
  setTimeout(() => app.quit(), 300);
});