/**
 * KBD Studio — 渲染进程 (Tauri 版)
 * 通过 Tauri invoke 调用 Rust 后端进行 HID 通信
 */
import {
  invoke, listen
} from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

import {
  EVT,
  HIGHER, SOCD_MODE, CONN_MODE, CHARGE_STATE, REPORT_RATE, PROFILE, OS_MODE,
  DEFAULT_DEVICE, frame, u16, higherDKS, higherMPT, higherMT, higherTGL, higherEND, higherSOCD, higherNONE,
  parsers,
} from '../shared/devices/mg63.js';
import { listProfiles, MG63 } from '../shared/profiles.js';

const $ = (id) => document.getElementById(id);
const DEVICE = DEFAULT_DEVICE;

// ---------------------------------------------------------------------------
// 设备控制器（基于 Tauri invoke）
// ---------------------------------------------------------------------------
class TauriDevice {
  constructor() {
    this.listeners = new Map();
    this.pending = [];
    this.waiter = null;
    this.timer = null;
    this.connected = false;
  }

  on(evt, fn) {
    if (!this.listeners.has(evt)) this.listeners.set(evt, new Set());
    this.listeners.get(evt).add(fn);
    return () => this.off(evt, fn);
  }

  off(evt, fn) {
    this.listeners.get(evt)?.delete(fn);
  }

  emit(evt, payload) {
    this.listeners.get(evt)?.forEach((fn) => {
      try { fn(payload); } catch (e) { console.error('[kbd] listener error', e); }
    });
  }

  get isConnected() { return this.connected; }

  async connect() {
    const info = await invoke('hid_connect');
    this.connected = true;
    this.emit(EVT.CONNECTED, info);
    return info;
  }

  async disconnect() {
    await invoke('hid_disconnect');
    this.connected = false;
    this.emit(EVT.DISCONNECTED);
  }

  async send(bytes, { expectReply = true, timeout = 1200 } = {}) {
    if (!this.connected) throw new Error('设备未连接');
    const buf = bytes instanceof Uint8Array ? bytes : frame(bytes);

    if (!expectReply) {
      await invoke('hid_send', { data: Array.from(buf) });
      this.emit(EVT.TX, buf);
      return null;
    }

    const resp = await invoke('hid_send', { data: Array.from(buf) });
    this.emit(EVT.TX, buf);
    const data = new Uint8Array(resp);
    this.emit(EVT.RX, data);
    return data;
  }

  /** 发送并解析 */
  async request(bytes, parser, opts) {
    const r = await this.send(bytes, opts);
    if (!r) return null;
    return parser ? parser(r) : r;
  }

  // 高层 API（同原 MGDevice，基于 request/send）
  protocol() { return this.request([GROUP.Device, DEV.Protocol], parsers.protocol); }
  info() { return this.request([GROUP.Device, DEV.DeviceInfo], parsers.info); }
  feature() { return this.request([GROUP.Device, DEV.DeviceFeature], parsers.feature); }
  threeMode() { return this.request([GROUP.ThreeMode, THREE.GetBasicInfo], parsers.threeMode); }
  getSleepTime() { return this.request([GROUP.ThreeMode, THREE.GetSleepTime], parsers.sleepTime); }
  setSleepTime(shallow, deep) {
    return this.send([GROUP.ThreeMode, THREE.SetSleepTime, ...u32(shallow), ...u32(deep)], { expectReply: false });
  }
  rtPrecision() { return this.request([GROUP.Global, GLOBAL.RtPrecisionQuery, OP.Read]); }
  macroSpace() { return this.request([GROUP.Global, GLOBAL.MacroSpaceInfoQuery, OP.Read]); }
  setReportRate(level) { return this.send([GROUP.Global, GLOBAL.ReportRateSetting, OP.Write, level], { expectReply: false }); }
  setOsMode(mode) { return this.send([GROUP.Global, GLOBAL.SystemSetting, OP.Write, mode], { expectReply: false }); }
  switchProfile(idx) { return this.send([GROUP.Global, GLOBAL.ConfigSwitch, OP.Write, idx], { expectReply: false }); }
  save() { return this.send([GROUP.Global, GLOBAL.SaveParam], { expectReply: false }); }
  resetFactory() { return this.send([GROUP.Global, GLOBAL.ResetFactory], { expectReply: true, timeout: 3000 }); }
  bootloader() { return this.send([GROUP.FirmwareUpgrade, 1], { expectReply: false }); }
  getKeyLayout() { return this.request([GROUP.LayoutAndKey, LAYOUT.GetKeyLayout]); }
  setHigherKey(buf) { return this.send(buf, { expectReply: false }); }
  getPerformance(row, col) { return this.request([GROUP.Performance, PERF.Get, row, col]); }
}

// 监听 Rust 后端推送的 HID 数据
listen('hid-data', (event) => {
  const payload = event.payload;
  const data = new Uint8Array(payload);
  if (dev && dev.waiter) {
    const w = dev.waiter;
    dev.waiter = null;
    clearTimeout(dev.timer);
    dev.timer = null;
    w.resolve(data);
  } else if (dev) {
    dev.pending.push(data);
    if (dev.pending.length > 32) dev.pending.shift();
  }
  dev && dev.emit(EVT.RX, data);
});

const dev = new TauriDevice();

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------
function toast(msg, type = 'info', ms = 2600) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('toasts').appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 240);
  }, ms);
}

// ---------------------------------------------------------------------------
// 日志
// ---------------------------------------------------------------------------
const hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(' ');

function logLine(kind, text) {
  const box = $('log');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const t = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const row = document.createElement('div');
  row.className = `log-line ${kind}`;
  row.innerHTML = `<span class="t">${t}</span><span class="m"></span>`;
  row.querySelector('.m').textContent = text;
  box.appendChild(row);
  while (box.childElementCount > 400) box.firstElementChild.remove();
  if (atBottom) box.scrollTop = box.scrollHeight;
}

// ---------------------------------------------------------------------------
// 窗口控制（Tauri 原生）
// ---------------------------------------------------------------------------
const win = getCurrentWindow();

async function winMin() { await win.minimize(); }
async function winMax() { await win.maximize(); }
async function winClose() { await win.close(); }

$('btn-min').onclick = winMin;
$('btn-max').onclick = winMax;
$('btn-close').onclick = winClose;

// ---------------------------------------------------------------------------
// 导航
// ---------------------------------------------------------------------------
document.querySelectorAll('.nav li').forEach((li) => {
  li.onclick = () => {
    document.querySelectorAll('.nav li').forEach((x) => x.classList.remove('active'));
    document.querySelectorAll('.view').forEach((x) => x.classList.remove('active'));
    li.classList.add('active');
    $(`view-${li.dataset.view}`).classList.add('active');
  };
});

// ---------------------------------------------------------------------------
// 连接状态
// ---------------------------------------------------------------------------
function setConnected(on, info) {
  $('dev-dot').classList.toggle('on', on);
  $('dev-name').textContent = on ? (info?.productName || DEVICE.NAME) : '未连接';
  $('dev-sub').textContent = on
    ? `VID 0x${(info?.vendorId ?? DEVICE.VID).toString(16)} · PID 0x${(info?.productId ?? DEVICE.PID).toString(16)}`
    : '点击下方按钮连接键盘';
  $('btn-connect').disabled = on;
  $('btn-connect').innerHTML = on ? '<span class="ic">✓</span> 已连接' : '<span class="ic">＋</span> 连接设备';
  if (on) {
    $('i-name').textContent = info?.productName || DEVICE.NAME;
    $('i-vid').textContent = `0x${(info?.vendorId ?? 0).toString(16).padStart(4, '0')} : 0x${(info?.productId ?? 0).toString(16).padStart(4, '0')}`;
  } else {
    ['i-board', 'i-app', 'i-pcb', 'i-sn', 'i-axis', 'i-feat', 'ver-proto', 'ver-fw', 'battery-text', 'charge-state', 'conn-state', 'conn-mode'].forEach((k) => {
      const el = $(k);
      if (el) el.textContent = '—';
    });
    $('battery-fill').style.width = '0%';
  }
}

// ---------------------------------------------------------------------------
// 设备信息刷新
// ---------------------------------------------------------------------------
async function refreshAll() {
  if (!dev.isConnected) return;
  await Promise.allSettled([
    loadProtocol(), loadInfo(), loadFeature(), loadThreeMode(),
  ]);
}

async function loadProtocol() {
  try {
    const p = await dev.protocol();
    if (!p) return;
    $('ver-proto').textContent = `v${p.mainVersion}.${p.subVersion}`;
    logLine('info', `协议版本 ${p.mainVersion}.${p.subVersion} · 硬件 ${p.hardwareVersion} · 软件 ${p.softwareVersion}`);
  } catch (e) { logLine('err', `读协议失败: ${e.message}`); }
}

async function loadInfo() {
  try {
    const i = await dev.info();
    if (!i) return;
    $('i-board').textContent = `0x${i.boardId.toString(16).toUpperCase().padStart(8, '0')}`;
    $('i-app').textContent = i.appVersion || '—';
    $('i-pcb').textContent = i.pcbVersion || '—';
    $('i-sn').textContent = i.sn || '—';
    $('ver-fw').textContent = i.appVersion || '—';
    logLine('info', `设备信息 board=0x${i.boardId.toString(16)} app=${i.appVersion} pcb=${i.pcbVersion} sn=${i.sn}`);
  } catch (e) { logLine('err', `读设备信息失败: ${e.message}`); }
}

async function loadFeature() {
  try {
    const f = await dev.feature();
    if (!f) return;
    const axes = Object.entries(f.axis).filter(([, v]) => v).map(([k]) => k);
    const feat = Object.entries(f.extended).filter(([, v]) => v).map(([k]) => k);
    $('i-axis').textContent = axes.join(' / ') || '—';
    $('i-feat').textContent = feat.join(' / ') || '—';
    logLine('info', `特性 axis=[${axes}] conn=${JSON.stringify(f.connection)} ext=[${feat}]`);
  } catch (e) { logLine('err', `读特性失败: ${e.message}`); }
}

async function loadThreeMode() {
  try {
    const t = await dev.threeMode();
    if (!t) { toast('读取三模信息超时', 'warn'); return; }
    const pct = Math.max(0, Math.min(100, t.battery));
    const fill = $('battery-fill');
    fill.style.width = pct + '%';
    fill.className = 'battery-fill' + (pct <= 20 ? ' low' : pct <= 50 ? ' mid' : '');
    $('battery-text').textContent = pct + '%';
    $('conn-mode').textContent = t.modeName;
    $('conn-state').textContent = t.modeName;
    $('charge-state').textContent = t.chargeName;
    logLine('info', `三模: mode=${t.mode}(${t.modeName}) charge=${t.charge}(${t.chargeName}) battery=${t.battery}%`);
  } catch (e) { logLine('err', `读三模失败: ${e.message}`); }
}

// ---------------------------------------------------------------------------
// 连接 / 重连
// ---------------------------------------------------------------------------
$('btn-connect').onclick = async () => {
  try {
    const info = await dev.connect();
    setConnected(true, info);
    toast('设备已连接', 'ok');
    logLine('info', `已连接 ${info.productName} 0x${info.vendorId.toString(16)}:0x${info.productId.toString(16)}`);
    await refreshAll();
  } catch (e) {
    toast(`连接失败: ${e.message}`, 'err');
    logLine('err', `连接失败: ${e.message}`);
  }
};

$('btn-reconnect').onclick = async () => {
  try {
    const info = await dev.connect();
    setConnected(true, info);
    toast('已重新连接', 'ok');
    await refreshAll();
  } catch (e) {
    toast(`重新扫描失败: ${e.message}`, 'err');
  }
};

$('btn-refresh-battery').onclick = loadThreeMode;

dev.on(EVT.CONNECTED, () => setConnected(true, { vendorId: DEVICE.VID, productId: DEVICE.PID }));
dev.on(EVT.DISCONNECTED, () => setConnected(false));
dev.on(EVT.TX, (b) => logLine('tx', `→ ${hex(b)}`));
dev.on(EVT.RX, (b) => logLine('rx', `← ${hex(b)}`));

// ---------------------------------------------------------------------------
// 触发 / RT
// ---------------------------------------------------------------------------
const rngs = {
  act: ['s-act', 'v-act', 'mm'],
  rt: ['s-rt', 'v-rt', 'mm'],
  db: ['s-db', 'v-db', 'mm'],
  dt: ['s-dt', 'v-dt', 'mm'],
};
Object.entries(rngs).forEach(([k, [sid, vid, unit]]) => {
  const s = $(sid);
  const v = $(vid);
  const fmt = (x) => Number(x).toFixed(k === 'rt' ? 3 : 2) + ' ' + unit;
  s.oninput = () => { v.textContent = fmt(s.value); };
  v.textContent = fmt(s.value);
});

$('btn-read-perf').onclick = async () => {
  if (!dev.isConnected) { toast('请先连接设备', 'warn'); return; }
  try {
    const r = await dev.getPerformance(Number($('h-row').value) || 0, Number($('h-col').value) || 0);
    if (!r) { toast('读取超时，设备未返回性能数据', 'warn'); return; }
    logLine('info', `Performance 原始: ${hex(r)}`);
    toast('已获取原始数据，见控制台', 'ok');
  } catch (e) { toast(`读取失败: ${e.message}`, 'err'); }
};

$('btn-save-perf').onclick = async () => {
  if (!dev.isConnected) { toast('请先连接设备', 'warn'); return; }
  try {
    const row = Number($('h-row').value) || 0;
    const col = Number($('h-col').value) || 0;
    const act = parseFloat($('s-act').value);
    const rt = parseFloat($('s-rt').value);
    const trp = Math.round((act / 4.0) * 255);
    const buf = higherDKS(row, col, [0, 0, 0, 0], [trp, trp, trp, trp], [rt, rt]);
    await dev.send(buf);
    await dev.save();
    toast('已写入并保存', 'ok');
    logLine('info', `写入触发点 ${act}mm (trp=${trp}) RT ${rt}ms 并保存`);
  } catch (e) { toast(`写入失败: ${e.message}`, 'err'); }
};

// ---------------------------------------------------------------------------
// 高阶键
// ---------------------------------------------------------------------------
const modeSel = $('h-mode');
modeSel.onchange = () => {
  document.querySelector('.socd-only')?.classList.toggle('show', modeSel.value === 'SOCD');
};

function buildHigherFrame() {
  const row = Number($('h-row').value) || 0;
  const col = Number($('h-col').value) || 0;
  const kc1 = Number($('h-kc1').value) || 0;
  const kc2 = Number($('h-kc2').value) || 0;
  const delay = Number($('h-delay').value) || 0;
  const mode = modeSel.value;
  switch (mode) {
    case 'DKS': return higherDKS(row, col, [kc1, kc2, kc1, kc2], [30, 90, 160, 230], [delay / 1000, delay / 1000]);
    case 'MPT': return higherMPT(row, col, [kc1, kc2, kc1], [delay, delay, delay]);
    case 'MT': return higherMT(row, col, [kc1, kc2], delay);
    case 'TGL': return higherTGL(row, col, kc1, delay);
    case 'END': return higherEND(row, col, [kc1, kc2], delay);
    case 'SOCD': return higherSOCD(row, col, kc1, kc2, [kc1, kc2], delay, Number($('h-socd').value));
    default: return higherNONE(row, col);
  }
}

$('btn-preview-hk').onclick = () => {
  const buf = buildHigherFrame();
  $('hk-preview').textContent = hex(buf);
};

$('btn-write-hk').onclick = async () => {
  if (!dev.isConnected) { toast('请先连接设备', 'warn'); return; }
  try {
    const buf = buildHigherFrame();
    await dev.send(buf);
    await dev.save();
    $('hk-preview').textContent = hex(buf);
    toast(`已写入 ${modeSel.value} 并保存`, 'ok');
    logLine('info', `高阶键写入 ${modeSel.value}: ${hex(buf)}`);
  } catch (e) { toast(`写入失败: ${e.message}`, 'err'); }
};

// ---------------------------------------------------------------------------
// 设备设置
// ---------------------------------------------------------------------------
$('btn-apply-device').onclick = async () => {
  if (!dev.isConnected) { toast('请先连接设备', 'warn'); return; }
  try {
    const rate = Number($('s-rate').value);
    const os = Number($('s-os').value);
    const prof = Number($('s-profile').value);
    await dev.setReportRate(rate);
    await dev.setOsMode(os);
    await dev.switchProfile(prof);
    await dev.save();
    toast(`已应用：${REPORT_RATE[rate]} · ${OS_MODE[os]} · ${PROFILE[prof]}`, 'ok');
    logLine('info', `设置回报率=${REPORT_RATE[rate]} 平台=${OS_MODE[os]} 配置档=${PROFILE[prof]}`);
  } catch (e) { toast(`应用失败: ${e.message}`, 'err'); }
};

$('btn-reset').onclick = async () => {
  if (!dev.isConnected) { toast('请先连接设备', 'warn'); return; }
  if (!confirm('确认恢复出厂设置？所有按键、灯效、磁轴配置都会被清除。')) return;
  try {
    await dev.resetFactory();
    toast('已恢复出厂设置', 'ok');
    logLine('warn', '执行恢复出厂设置');
    await refreshAll();
  } catch (e) { toast(`操作失败: ${e.message}`, 'err'); }
};

$('btn-boot').onclick = async () => {
  if (!dev.isConnected) { toast('请先连接设备', 'warn'); return; }
  if (!confirm('确认进入 Bootloader？设备将断开，需要重新上电恢复。')) return;
  try {
    await dev.bootloader();
    toast('已请求进入 Bootloader', 'warn');
    logLine('warn', '请求进入 Bootloader');
  } catch (e) { toast(`操作失败: ${e.message}`, 'err'); }
};

// ---------------------------------------------------------------------------
// 控制台
// ---------------------------------------------------------------------------
$('btn-clear-log').onclick = () => { $('log').innerHTML = ''; };

$('btn-send-raw').onclick = async () => {
  if (!dev.isConnected) { toast('请先连接设备', 'warn'); return; }
  const txt = $('raw-input').value.trim();
  if (!txt) return;
  const bytes = txt.split(/[\s,]+/).filter(Boolean).map((s) =>
    /^0x/i.test(s) ? parseInt(s, 16) : parseInt(s, 10));
  if (bytes.some(Number.isNaN)) { toast('存在无法解析的字节', 'err'); return; }
  try {
    await dev.send(bytes);
  } catch (e) { toast(`发送失败: ${e.message}`, 'err'); }
};

$('raw-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('btn-send-raw').click();
});

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------
setConnected(false);
logLine('info', `${MG63.name} 协议已就绪 · 完全离线运行`);
logLine('info', `目标设备 ${MG63.vendor} ${MG63.name} · VID=0x${MG63.vid.toString(16)} PID=0x${MG63.pid.toString(16)} usagePage=0x${MG63.usagePage.toString(16)}`);
logLine('info', `已注册设备 profile: ${listProfiles().map((p) => p.name).join(', ')}`);

// ---------------------------------------------------------------------------
// 驱动管理
// ---------------------------------------------------------------------------
const DEFAULT_DRIVER_INDEX = 'https://raw.githubusercontent.com/mklinip/kbd-studio-drivers/main/index.json';
const REPO_RAW = 'https://raw.githubusercontent.com/mklinip/kbd-studio-drivers/main/';

let allDrivers = [];
let installedIds = [];

const driverStatus = (t) => { const el = $('driver-status'); if (el) el.textContent = t; };
const installedStatus = (t) => { const el = $('installed-status'); if (el) el.textContent = t; };

function fmtSize(n) {
  if (!n) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}

function baseDir() {
  const el = $('driver-base-dir');
  return el ? el.value.trim() : '';
}

async function loadDriverIndex() {
  driverStatus('正在获取驱动索引…');
  try {
    const raw = await invoke('driver_fetch_index', { url: DEFAULT_DRIVER_INDEX });
    const idx = JSON.parse(raw);
    allDrivers = Array.isArray(idx.drivers) ? idx.drivers : [];
    driverStatus(`已加载 ${allDrivers.length} 个驱动 · 索引更新于 ${idx.updated || '未知'}`);
    renderDrivers();
  } catch (e) {
    driverStatus('获取索引失败：' + (e?.message || e));
    allDrivers = [];
    renderDrivers();
  }
}

function matchesQuery(d, q, type) {
  if (type && type !== 'all' && d.type !== type) return false;
  if (!q) return true;
  const hay = [d.name, d.vendor, d.version, d.description, d.type, ...(d.models || []), ...(d.tags || [])]
    .join(' ').toLowerCase();
  return hay.includes(q.toLowerCase());
}

function renderDrivers() {
  const list = $('driver-list');
  if (!list) return;
  const q = ($('driver-search')?.value || '').trim();
  const type = $('driver-filter')?.value || 'all';
  const rows = allDrivers.filter((d) => matchesQuery(d, q, type));
  if (!rows.length) {
    list.innerHTML = '<div class="empty-hint">没有匹配的驱动</div>';
    return;
  }
  list.innerHTML = '';
  rows.forEach((d) => {
    const el = document.createElement('div');
    el.className = 'driver-item';
    const isInstalled = installedIds.includes(d.id);
    el.innerHTML = `
      <div class="driver-item-head">
        <div>
          <div class="driver-item-title"></div>
          <div class="driver-item-meta"></div>
        </div>
        <div class="driver-item-actions"></div>
      </div>
      <div class="driver-item-desc"></div>
      <div class="driver-tags"></div>`;
    el.querySelector('.driver-item-title').textContent = d.name;
    el.querySelector('.driver-item-meta').textContent =
      `${d.vendor} · v${d.version} · ${d.type} · ${d.platform} · ${fmtSize(d.size)}`;
    el.querySelector('.driver-item-desc').textContent = d.description || '';
    const tags = el.querySelector('.driver-tags');
    (d.tags || []).forEach((t) => {
      const s = document.createElement('span');
      s.className = 'driver-tag';
      s.textContent = t;
      tags.appendChild(s);
    });
    (d.models || []).forEach((m) => {
      const s = document.createElement('span');
      s.className = 'driver-tag';
      s.textContent = m;
      tags.appendChild(s);
    });

    const actions = el.querySelector('.driver-item-actions');
    const installBtn = document.createElement('button');
    installBtn.className = 'btn primary sm';
    installBtn.textContent = isInstalled ? '重新安装' : '安装';
    installBtn.onclick = () => installDriver(d);
    actions.appendChild(installBtn);

    if (isInstalled) {
      const rmBtn = document.createElement('button');
      rmBtn.className = 'btn danger sm';
      rmBtn.textContent = '卸载';
      rmBtn.onclick = () => uninstallDriver(d.id);
      actions.appendChild(rmBtn);
    }
    list.appendChild(el);
  });
}

async function pickBaseDir() {
  const dir = await invoke('pick_directory', { title: '选择驱动安装根目录' });
  if (dir) {
    $('driver-base-dir').value = dir;
    await refreshInstalled();
  }
}

async function refreshInstalled() {
  const base = baseDir();
  if (!base) { installedStatus('请先选择安装根目录'); installedIds = []; renderDrivers(); renderInstalled(); return; }
  try {
    installedIds = await invoke('driver_list_installed', { baseDir: base });
    installedStatus(`已安装 ${installedIds.length} 个驱动`);
    renderDrivers();
    renderInstalled();
  } catch (e) {
    installedStatus('读取失败：' + (e?.message || e));
  }
}

function renderInstalled() {
  const list = $('installed-list');
  if (!list) return;
  if (!installedIds.length) {
    list.innerHTML = '<div class="empty-hint">尚未安装驱动</div>';
    return;
  }
  list.innerHTML = '';
  installedIds.forEach((id) => {
    const meta = allDrivers.find((d) => d.id === id);
    const el = document.createElement('div');
    el.className = 'driver-item';
    el.innerHTML = `
      <div class="driver-item-head">
        <div>
          <div class="driver-item-title"></div>
          <div class="driver-item-meta"></div>
        </div>
        <div class="driver-item-actions"></div>
      </div>`;
    el.querySelector('.driver-item-title').textContent = meta?.name || id;
    el.querySelector('.driver-item-meta').textContent = `${baseDir()}/${id}`;
    const rm = document.createElement('button');
    rm.className = 'btn danger sm';
    rm.textContent = '卸载';
    rm.onclick = () => uninstallDriver(id);
    el.querySelector('.driver-item-actions').appendChild(rm);
    list.appendChild(el);
  });
}

async function installDriver(d) {
  const base = baseDir();
  if (!base) { toast('请先选择安装根目录', 'warn'); return; }
  try {
    toast(`正在下载 ${d.name}…`, 'info');
    const url = d.path.startsWith('http') ? d.path : REPO_RAW + d.path;
    const fileName = d.path.split('/').pop();
    const zipPath = await invoke('driver_download', {
      url, filename: fileName, sha256: d.sha256 || null,
    });
    toast('校验通过，正在解压…', 'info');
    const target = `${base}/${d.id}`;
    const msg = await invoke('driver_install', { zipPath, installDir: target });
    toast(msg, 'ok');
    await refreshInstalled();
  } catch (e) {
    toast('安装失败：' + (e?.message || e), 'err', 4200);
  }
}

async function uninstallDriver(id) {
  const base = baseDir();
  if (!base) return;
  if (!confirm(`确认卸载驱动 ${id}？将删除目录 ${base}/${id}`)) return;
  try {
    await invoke('driver_uninstall', { installDir: `${base}/${id}` });
    toast('已卸载', 'ok');
    await refreshInstalled();
  } catch (e) {
    toast('卸载失败：' + (e?.message || e), 'err');
  }
}

async function importLocalDriver() {
  const base = baseDir();
  if (!base) { toast('请先选择安装根目录', 'warn'); return; }
  try {
    const zipPath = await invoke('pick_zip_file');
    if (!zipPath) return;
    const name = zipPath.split(/[\\/]/).pop().replace(/\.zip$/i, '');
    const target = `${base}/${name}`;
    const msg = await invoke('driver_import', { zipPath, installDir: target });
    toast(msg, 'ok');
    await refreshInstalled();
  } catch (e) {
    toast('导入失败：' + (e?.message || e), 'err');
  }
}

// 事件绑定
if ($('btn-driver-refresh')) $('btn-driver-refresh').onclick = loadDriverIndex;
if ($('btn-driver-import')) $('btn-driver-import').onclick = importLocalDriver;
if ($('btn-driver-pick-base')) $('btn-driver-pick-base').onclick = pickBaseDir;
if ($('btn-driver-scan')) $('btn-driver-scan').onclick = refreshInstalled;
if ($('driver-search')) $('driver-search').oninput = renderDrivers;
if ($('driver-filter')) $('driver-filter').onchange = renderDrivers;

// 首次进入驱动页时加载
document.querySelector('[data-view="drivers"]')?.addEventListener('click', () => {
  if (!allDrivers.length) loadDriverIndex();
});
