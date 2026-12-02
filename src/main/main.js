/**
 * Electron 主进程
 * 原则：完全离线 —— 阻断一切网络请求，只保留 WebHID 本地设备访问。
 */
const { app, BrowserWindow, session, ipcMain, Menu } = require('electron');
const path = require('path');

// 单实例锁
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

/** 创建主窗口 */
function createWindow() {
  const win = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 900,
    minHeight: 620,
    frame: false,               // 自绘标题栏，配合磨砂玻璃
    transparent: false,
    backgroundColor: '#0b0d12',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '../renderer/index.html'));

  win.once('ready-to-show', () => win.show());

  // 窗口控制事件
  ipcMain.on('win:minimize', () => win.minimize());
  ipcMain.on('win:maximize', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
  ipcMain.on('win:close', () => win.close());

  return win;
}

/** 阻断所有外部网络请求（离线强制） */
function enforceOffline() {
  const filter = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };

  session.defaultSession.webRequest.onBeforeRequest(filter, (details, callback) => {
    // 仅允许本地 file:// 之外的一切拦截
    const isLocal = details.url.startsWith('file://') || details.url.startsWith('devtools://');
    callback({ cancel: !isLocal });
  });
}

/**
 * WebHID 设备权限：只放行已知 profile 中的设备。
 * 与 src/shared/profiles.js 保持同步；新增设备时两处一起改。
 */
const ALLOWED_DEVICES = [
  { vendorId: 0x2f81, productId: 0x3004 }, // IROK MG63
];

function isAllowed(d) {
  return ALLOWED_DEVICES.some(
    (x) => x.vendorId === d.vendorId && x.productId === d.productId,
  );
}

function setupHidPermissions() {
  session.defaultSession.setDevicePermissionHandler((details) => {
    if (details.deviceType !== 'hid') return false;
    return isAllowed(details.device || details);
  });

  session.defaultSession.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    const match = (details.deviceList || []).find(isAllowed);
    if (match) callback(match.deviceId);
  });
}

app.whenReady().then(() => {
  enforceOffline();
  setupHidPermissions();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('second-instance', () => {
  const [win] = BrowserWindow.getAllWindows();
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
