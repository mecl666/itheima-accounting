/**
 * 交互流程测试：模拟真人操作
 * 打开弹窗 -> 输金额 -> 点大类 -> 点小类 -> 回车保存 -> 校验结果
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
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}

app.whenReady().then(async () => {
  await sleep(1800);
  const win = BrowserWindow.getAllWindows()[0];
  const js = (code) => win.webContents.executeJavaScript(code, true);

  // 清空
  await js(`(async()=>{const r=await window.heima.listExpenses({});for(const x of r)await window.heima.deleteExpense({id:x.id});})()`);

  // 切到首页并打开弹窗
  await js(`document.querySelector('[data-page="home"]').click(); document.getElementById('btn-add').click()`);
  await sleep(500);

  console.log('=== 1. 打开弹窗 ===');
  let st = JSON.parse(await js(`JSON.stringify({
    visible: !document.getElementById('modal-mask').classList.contains('hidden'),
    hasDefault: document.querySelectorAll('#child-grid .child-btn').length,
    focused: document.activeElement.id
  })`));
  check('弹窗已打开', st.visible);
  check('默认预选「餐饮」并列出小类', st.hasDefault === 8, st.hasDefault);
  check('光标自动在金额框', st.focused === 'input-amount', st.focused);

  console.log('\n=== 2. 输金额 + 选小类 + 回车保存 ===');
  await js(`
    const amt = document.getElementById('input-amount');
    amt.value = '45.80';
    amt.dispatchEvent(new Event('input'));
    document.getElementById('input-note').value = '交互测试';
    const btn = [...document.querySelectorAll('#child-grid .child-btn')].find(b => b.textContent === '午餐');
    btn.click();
  `);
  await sleep(200);
  // 模拟真人按一次回车（只派发一次，真实用户不会同时触发两个元素）
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
  await sleep(1500);

  st = JSON.parse(await js(`(async()=>{
    const list = await window.heima.listExpenses({});
    const b = await window.heima.bootstrap();
    return JSON.stringify({
      count: list.length,
      amt: list[0] && list[0].amount_cents,
      cat: list[0] && list[0].child_name,
      note: list[0] && list[0].note,
      hero: document.getElementById('hero-amount').textContent,
      modalOpen: !document.getElementById('modal-mask').classList.contains('hidden'),
      inputVal: document.getElementById('input-amount').value,
      picked: document.querySelectorAll('#child-grid .child-btn.active').length
    });
  })()`));
  check('已存入 1 笔', st.count === 1, st.count);
  check('金额 4580 分（¥45.80）', st.amt === 4580, st.amt);
  check('分类是「午餐」', st.cat === '午餐', st.cat);
  check('备注保存成功', st.note === '交互测试', st.note);
  check('首页金额已刷新 ¥45.80', st.hero === '¥45.80', st.hero);
  check('保存后弹窗重新打开（方便连续记）', st.modalOpen);
  check('表单已清空', st.inputVal === '', st.inputVal);
  check('上次的分类被自动预选', st.picked === 1, st.picked);

  await win.webContents.capturePage().then((img) =>
    fs.writeFileSync(path.join(OUT, '6-after-save.png'), img.toPNG())
  );

  console.log('\n=== 3. 编辑已有记录 ===');
  await js(`document.getElementById('modal-close').click()`);
  await sleep(300);
  await js(`document.querySelector('[data-page="records"]').click()`);
  await sleep(600);
  await js(`document.querySelector('.rec-item').click()`);
  await sleep(400);
  st = JSON.parse(await js(`JSON.stringify({
    title: document.getElementById('modal-title').textContent,
    amount: document.getElementById('input-amount').value,
    hasDelete: !document.getElementById('btn-delete').classList.contains('hidden')
  })`));
  check('标题变成「修改这笔」', st.title === '修改这笔', st.title);
  check('金额回填 45.80', st.amount === '45.80', st.amount);
  check('删除按钮可见', st.hasDelete);

  await js(`document.getElementById('input-amount').value='99.99';
           document.getElementById('btn-save').click()`);
  await sleep(1000);
  st = JSON.parse(await js(`(async()=>{const l=await window.heima.listExpenses({});return JSON.stringify({amt:l[0].amount_cents});})()`));
  check('改成 9999 分', st.amt === 9999, st.amt);

  console.log('\n=== 4. 删除 ===');
  await js(`document.querySelector('[data-page="records"]').click()`);
  await sleep(500);
  await js(`document.querySelector('.rec-item').click()`);
  await sleep(400);
  await js(`document.getElementById('btn-delete').click()`);
  await sleep(1000);
  st = JSON.parse(await js(`(async()=>{
    const l = await window.heima.listExpenses({});
    return JSON.stringify({count:l.length, empty: !!document.querySelector('#record-list .empty')});
  })()`));
  check('列表已空', st.count === 0, st.count);
  check('显示空状态', st.empty);

  console.log('\n=== 5. 金额格式校验 ===');
  await js(`document.getElementById('btn-add').click()`);
  await sleep(400);
  await js(`(() => {
    const a = document.getElementById('input-amount');
    a.value = 'abc';
    a.dispatchEvent(new Event('input'));
    return true;
  })()`);
  await sleep(200);
  st = JSON.parse(await js(`JSON.stringify({hint: document.getElementById('amount-hint').textContent})`));
  check('非法金额有提示', st.hint.length > 0, st.hint);

  // 注意：executeJavaScript 按"表达式"求值，不能直接以 const 开头（那是语句，会报 Script failed to execute）
  // 所以用 IIFE 包裹并 return，保证整体是一个表达式
  await js(`(() => {
    const a = document.getElementById('input-amount');
    a.value = '12.345';
    a.dispatchEvent(new Event('input'));
    return true;
  })()`);
  await sleep(200);
  st = JSON.parse(await js(`JSON.stringify({hint: document.getElementById('amount-hint').textContent})`));
  check('三位小数被拦', st.hint.includes('两位'), st.hint);

  await js(`document.getElementById('modal-close').click()`);
  await sleep(200);

  console.log('\n' + '='.repeat(40));
  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  console.log('INTERACT_DONE');
  setTimeout(() => app.quit(), 200);
});