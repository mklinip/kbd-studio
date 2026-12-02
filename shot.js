/**
 * 无头截图验证脚本
 * 用法: ./node_modules/electron/dist/electron shot.js --no-sandbox --disable-gpu
 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.disableHardwareAcceleration();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1080,
    height: 720,
    show: false,
    frame: false,
    backgroundColor: '#0b0d12',
    webPreferences: {
      preload: path.join(__dirname, 'src/main/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.webContents.on('console-message', (e, lvl, msg) => {
    if (lvl >= 2) console.log('[renderer]', msg);
  });

  await win.loadFile(path.join(__dirname, 'src/renderer/index.html'));
  await sleep(1500);

  const shot = async (name) => {
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, `shot-${name}.png`), img.toPNG());
    console.log('saved shot-' + name + '.png');
  };

  // 1. 初始（未连接）
  await shot('overview');

  // 2. 模拟已连接 + 有电量
  await win.webContents.executeJavaScript(`
    (() => {
      document.getElementById('dev-dot').classList.add('on');
      document.getElementById('dev-name').textContent = 'IROK MG63';
      document.getElementById('dev-sub').textContent = 'VID 0x2f81 · PID 0x3004';
      const f = document.getElementById('battery-fill');
      f.style.width = '86%';
      document.getElementById('battery-text').textContent = '86%';
      document.getElementById('conn-mode').textContent = '2.4G 无线';
      document.getElementById('conn-state').textContent = '2.4G 无线';
      document.getElementById('charge-state').textContent = '充电中';
      document.getElementById('i-board').textContent = '0x2F810004';
      document.getElementById('i-app').textContent = '1.0.2.6';
      document.getElementById('i-pcb').textContent = 'V2-3';
      document.getElementById('i-sn').textContent = 'MG6300000001';
      document.getElementById('i-axis').textContent = 'magnetic';
      document.getElementById('i-feat').textContent = 'smallScreen / haptic';
      document.getElementById('ver-proto').textContent = 'v3.7';
      document.getElementById('ver-fw').textContent = '1.0.2.6';
      document.getElementById('btn-connect').disabled = true;
      return true;
    })()
  `);
  await sleep(800);
  await shot('connected');

  // 3. 触发与 RT
  const goto = async (view) => {
    await win.webContents.executeJavaScript(
      `(()=>{const el=document.querySelector('[data-view="${view}"]'); if(el){el.click(); return true;} return false;})()`,
    );
    // 等待目标视图 active 且透明度动画完成（约 240ms）
    for (let i = 0; i < 60; i++) {
      const st = await win.webContents.executeJavaScript(`
        (() => {
          const a = document.querySelector('.view.active');
          const nav = document.querySelector('.nav li.active');
          if (!a) return { id: null };
          const cs = getComputedStyle(a);
          return { id: a.id, nav: nav ? nav.dataset.view : null, op: cs.opacity };
        })()`);
      if (st.id === 'view-' + view && st.nav === view && parseFloat(st.op) > 0.99) break;
      await sleep(60);
    }
    await sleep(260);
  };

  await goto('performance');
  await win.webContents.executeJavaScript(`
    (() => {
      const s = document.getElementById('s-act'); s.value = '1.6'; s.dispatchEvent(new Event('input'));
      const r = document.getElementById('s-rt'); r.value = '0.15'; r.dispatchEvent(new Event('input'));
      return true;
    })()
  `);
  await sleep(500);
  await shot('performance');

  // 4. 高阶键
  await goto('higher');
  await win.webContents.executeJavaScript(`(()=>{const b=document.getElementById('btn-preview-hk'); if(b) b.click(); return true;})()`);
  await sleep(500);
  await shot('higher');

  // 5. 设备设置
  await goto('device');
  await shot('device');

  // 6. 控制台
  await goto('console');
  await win.webContents.executeJavaScript(`
    (() => {
      const box = document.getElementById('log');
      const push = (k, t) => {
        const d = document.createElement('div');
        d.className = 'log-line ' + k;
        d.innerHTML = '<span class="t">22:12:0' + Math.floor(Math.random()*9) + '</span><span class="m"></span>';
        d.querySelector('.m').textContent = t;
        box.appendChild(d);
      };
      push('tx', '→ 01 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00');
      push('rx', '← 01 01 03 07 02 09 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00');
      push('tx', '→ 0d 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00');
      push('rx', '← 0d 01 01 01 56 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00');
      push('info', '三模: mode=1(2.4G 无线) charge=1(充电中) battery=86%');
      return box.childElementCount;
    })()
  `);
  await sleep(400);
  await shot('console');

  app.quit();
});
