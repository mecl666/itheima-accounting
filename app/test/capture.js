/**
 * M1 可视验证脚本
 *
 * 不是正式功能，只是一次性验证：
 * 启动真实的黑马记账窗口 -> 等渲染完成 -> 截图存盘 -> 退出
 *
 * 用法：electron test/capture.js
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

// 复用真实主进程，保证测的就是真应用
require('../src/main/main.js');

app.whenReady().then(() => {
  setTimeout(async () => {
    const wins = BrowserWindow.getAllWindows();
    if (wins.length === 0) {
      console.error('CAPTURE_FAIL: 没有窗口');
      app.quit();
      return;
    }
    const win = wins[0];
    try {
      const img = await win.webContents.capturePage();
      const out = path.join(__dirname, 'm1-screenshot.png');
      fs.writeFileSync(out, img.toPNG());
      const size = fs.statSync(out).size;

      // 顺带把页面上的关键文本抓出来，证明渲染逻辑真的跑过了
      const text = await win.webContents.executeJavaScript(`
        JSON.stringify({
          roots:  document.getElementById('stat-roots')?.textContent,
          cats:   document.getElementById('stat-cats')?.textContent,
          total:  document.getElementById('stat-total')?.textContent,
          chips:  document.querySelectorAll('.cat-chip').length,
          groups: document.querySelectorAll('.cat-group').length,
          error:  document.getElementById('error-box')?.classList.contains('hidden') ? null
                  : document.getElementById('error-box')?.textContent,
          title:  document.getElementById('page-title')?.textContent
        })
      `);
      console.log('CAPTURE_OK ' + out + ' (' + size + ' bytes)');
      console.log('PAGE_STATE ' + text);
    } catch (err) {
      console.error('CAPTURE_FAIL: ' + err.message);
    }
    app.quit();
  }, 3000);
});