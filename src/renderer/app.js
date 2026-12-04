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
const DRIVER_SOURCE_KEY = 'driver-index-source';

/** 内置索引源预设 */
const SOURCE_PRESETS = [
  { id: 'official', label: '官方仓库', url: DEFAULT_DRIVER_INDEX },
  {
    id: 'jsdelivr',
    label: 'jsDelivr CDN（国内加速）',
    url: 'https://cdn.jsdelivr.net/gh/mklinip/kbd-studio-drivers@main/index.json',
  },
  {
    id: 'ghproxy',
    label: 'ghproxy 镜像',
    url: 'https://ghproxy.net/https://raw.githubusercontent.com/mklinip/kbd-studio-drivers/main/index.json',
  },
];

/** 当前索引源地址 */
function currentIndexUrl() {
  const saved = localStorage.getItem(DRIVER_SOURCE_KEY);
  return saved || DEFAULT_DRIVER_INDEX;
}

/** 由索引地址推导仓库根（用于拼接驱动包相对路径） */
function repoRawBase(url) {
  // .../main/index.json  → .../main/
  return url.replace(/index\.json\s*$/, '');
}

let allDrivers = [];
let deviceMap = [];
let installedIds = [];
let installedVersions = {};
const selectedIds = new Set();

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

/** 版本比较：返回 1 表示 a>b，0 相等，-1 表示 a<b */
function cmpVersion(a, b) {
  const pa = String(a || '0').split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').split(/[.\-]/).map((x) => parseInt(x, 10) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/** 根据 VID/PID 查找匹配的型号与推荐驱动 */
function matchDevice(vid, pid) {
  if (vid == null || pid == null) return null;
  for (const group of deviceMap) {
    if (group.vid !== vid) continue;
    const model = (group.models || []).find((m) => m.pid === pid);
    if (model) return { vendor: group.vendor, ...model };
  }
  return null;
}

/** 当前连接设备的匹配信息（由 setConnected 更新） */
let currentMatch = null;

function updateDeviceMatch() {
  const box = $('driver-match');
  if (!box) return;
  const info = dev.deviceInfo;
  if (!info) {
    box.style.display = 'none';
    currentMatch = null;
    return;
  }
  currentMatch = matchDevice(info.vendorId, info.productId);
  if (!currentMatch) {
    box.style.display = 'block';
    box.innerHTML = '<b>未识别的设备</b>：当前 VID/PID 不在驱动仓库的型号表中。';
    return;
  }
  const drv = allDrivers.find((d) => d.id === currentMatch.driver);
  box.style.display = 'block';
  box.innerHTML = '';
  const title = document.createElement('div');
  title.innerHTML = `<b>已识别：${currentMatch.vendor} ${currentMatch.name}</b>`
    + ` <span class="mono" style="color:var(--fg-faint)">`
    + `VID ${currentMatch.vidHex} · PID ${currentMatch.pidHex} · 协议族 ${currentMatch.family}</span>`;
  box.appendChild(title);
  if (drv) {
    const tip = document.createElement('div');
    tip.style.marginTop = '6px';
    tip.textContent = `推荐驱动：${drv.name} v${drv.version}`;
    const btn = document.createElement('button');
    btn.className = 'btn primary sm';
    btn.style.marginTop = '8px';
    btn.textContent = '安装推荐驱动';
    btn.onclick = () => installDriver(drv);
    box.appendChild(tip);
    box.appendChild(btn);
  } else {
    const tip = document.createElement('div');
    tip.style.marginTop = '6px';
    tip.textContent = '该型号暂无关联驱动包（通常使用内置 HID 协议即可调试）。';
    box.appendChild(tip);
  }
}

async function loadDriverIndex() {
  driverStatus('正在获取驱动索引…');
  try {
    const raw = await invoke('driver_fetch_index', {
      url: currentIndexUrl(),
      fallbacks: SOURCE_PRESETS.map((p) => p.url),
    });
    const idx = JSON.parse(raw);
    allDrivers = Array.isArray(idx.drivers) ? idx.drivers : [];
    deviceMap = Array.isArray(idx.deviceMap) ? idx.deviceMap : [];
    const modelCount = deviceMap.reduce((n, g) => n + (g.models || []).length, 0);
    driverStatus(`已加载 ${allDrivers.length} 个驱动 · ${modelCount} 个型号 · 索引更新于 ${idx.updated || '未知'}`);
    renderDrivers();
    updateDeviceMatch();
  } catch (e) {
    driverStatus('获取索引失败：' + (e?.message || e));
    allDrivers = [];
    deviceMap = [];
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
    const localVer = installedVersions[d.id];

    // 型号匹配高亮
    const isMatched = currentMatch && currentMatch.driver === d.id;

    if (selectedIds.has(d.id)) el.classList.add('selected');

    el.innerHTML = `
      <div class="driver-item-head">
        <div class="driver-item-head-left">
          <input type="checkbox" class="driver-select" />
          <div>
            <div class="driver-item-title"></div>
            <div class="driver-item-meta"></div>
          </div>
        </div>
        <div class="driver-item-actions"></div>
      </div>
      <div class="driver-item-desc"></div>
      <div class="driver-tags"></div>
      <div class="driver-progress" style="display:none">
        <div class="driver-progress-bar"></div>
        <span class="driver-progress-text"></span>
      </div>
      <pre class="driver-log" style="display:none"></pre>`;

    const cb = el.querySelector('.driver-select');
    cb.checked = selectedIds.has(d.id);
    cb.onchange = () => {
      if (cb.checked) selectedIds.add(d.id);
      else selectedIds.delete(d.id);
      el.classList.toggle('selected', cb.checked);
      updateBatchBar();
    };

    const title = el.querySelector('.driver-item-title');
    title.textContent = d.name;
    if (isMatched) {
      const b = document.createElement('span');
      b.className = 'driver-tag';
      b.style.marginLeft = '8px';
      b.style.background = 'rgba(70,224,138,.16)';
      b.style.color = 'var(--ok)';
      b.style.borderColor = 'rgba(70,224,138,.4)';
      b.textContent = '适用于当前设备';
      title.appendChild(b);
    }

    // 版本状态
    let verText = `${d.vendor} · v${d.version} · ${d.type} · ${d.platform} · ${fmtSize(d.size)}`;
    if (isInstalled && localVer) {
      const c = cmpVersion(d.version, localVer);
      if (c > 0) verText += `　→ 已装 v${localVer}（可升级）`;
      else if (c === 0) verText += `　→ 已装同版本`;
      else verText += `　→ 已装 v${localVer}（更新）`;
    }
    el.querySelector('.driver-item-meta').textContent = verText;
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
    let label = '安装';
    if (isInstalled) {
      label = localVer && cmpVersion(d.version, localVer) > 0 ? '升级' : '重新安装';
    }
    const installBtn = document.createElement('button');
    installBtn.className = 'btn primary sm';
    installBtn.textContent = label;
    installBtn.onclick = () => installDriver(d, el);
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
  updateBatchBar();
}

function setProgress(el, pct, text) {
  const box = el.querySelector('.driver-progress');
  const bar = el.querySelector('.driver-progress-bar');
  const t = el.querySelector('.driver-progress-text');
  if (!box) return;
  box.style.display = 'flex';
  bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
  t.textContent = text || '';
}

function appendLog(el, msg) {
  const pre = el.querySelector('.driver-log');
  if (!pre) return;
  pre.style.display = 'block';
  const ts = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  pre.textContent += `[${ts}] ${msg}\n`;
  pre.scrollTop = pre.scrollHeight;
}

async function pickBaseDir() {
  const dir = await invoke('pick_directory', { title: '选择驱动安装根目录' });
  if (dir) {
    $('driver-base-dir').value = dir;
    localStorage.setItem('driver-base-dir', dir);
    await refreshInstalled();
  }
}

async function refreshInstalled() {
  const base = baseDir();
  if (!base) {
    installedStatus('请先选择安装根目录');
    installedIds = [];
    installedVersions = {};
    renderDrivers();
    renderInstalled();
    return;
  }
  try {
    installedIds = await invoke('driver_list_installed', { baseDir: base });
    installedVersions = {};
    try {
      const meta = await invoke('driver_installed_meta', { baseDir: base });
      installedVersions = meta || {};
    } catch { /* 旧后端可能没有该命令 */ }
    const upgradable = installedIds.filter((id) => {
      const d = allDrivers.find((x) => x.id === id);
      const v = installedVersions[id];
      return d && v && cmpVersion(d.version, v) > 0;
    });
    installedStatus(
      `已安装 ${installedIds.length} 个驱动`
      + (upgradable.length ? ` · ${upgradable.length} 个可升级` : '')
    );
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
    const localVer = installedVersions[id];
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
    let metaText = `${baseDir()}/${id}`;
    if (localVer) metaText += `　本地版本 v${localVer}`;
    if (meta && localVer && cmpVersion(meta.version, localVer) > 0) {
      metaText += `　远端 v${meta.version}`;
    }
    el.querySelector('.driver-item-meta').textContent = metaText;
    const actions = el.querySelector('.driver-item-actions');
    if (meta && localVer && cmpVersion(meta.version, localVer) > 0) {
      const up = document.createElement('button');
      up.className = 'btn primary sm';
      up.textContent = `升级到 v${meta.version}`;
      up.onclick = () => installDriver(meta, el);
      actions.appendChild(up);
    }
    const rm = document.createElement('button');
    rm.className = 'btn danger sm';
    rm.textContent = '卸载';
    rm.onclick = () => uninstallDriver(id);
    actions.appendChild(rm);
    list.appendChild(el);
  });
}

async function installDriver(d, el) {
  const base = baseDir();
  if (!base) { toast('请先选择安装根目录', 'warn'); return; }
  try {
    if (el) {
      setProgress(el, 0, '准备中…');
      appendLog(el, `开始安装 ${d.name} v${d.version}`);
    }
    toast(`正在下载 ${d.name}…`, 'info');

    const url = d.path.startsWith('http') ? d.path : repoRawBase(currentIndexUrl()) + d.path;
    const fileName = d.path.split('/').pop();

    if (el) setProgress(el, 30, '下载中…');
    const zipPath = await invoke('driver_download', {
      url, filename: fileName, sha256: d.sha256 || null,
    });
    if (el) appendLog(el, 'SHA-256 校验通过');

    if (el) setProgress(el, 70, '解压中…');
    const target = `${base}/${d.id}`;
    const msg = await invoke('driver_install_versioned', {
      zipPath, installDir: target, version: d.version,
    });
    if (el) appendLog(el, msg);

    if (el) setProgress(el, 100, '完成');
    appendLogSafe(el, `已安装到 ${target}`);
    toast(msg, 'ok');
    await refreshInstalled();
  } catch (e) {
    const m = e?.message || String(e);
    if (el) { appendLog(el, `失败：${m}`); setProgress(el, 100, '失败'); }
    toast('安装失败：' + m, 'err', 4200);
  }
}

function appendLogSafe(el, msg) { if (el) appendLog(el, msg); }

async function uninstallDriver(id) {
  const base = baseDir();
  if (!base) return;
  if (!confirm(`确认卸载驱动 ${id}？\n将删除目录：${base}/${id}`)) return;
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

// ---------------------------------------------------------------------------
// 批量操作
// ---------------------------------------------------------------------------

function visibleDriverRows() {
  const q = ($('driver-search')?.value || '').trim();
  const type = ($('driver-filter')?.value || 'all');
  return allDrivers.filter((d) => matchesQuery(d, q, type));
}

function updateBatchBar() {
  const info = $('batch-info');
  const bi = $('btn-batch-install');
  const bu = $('btn-batch-uninstall');
  const all = $('batch-all');
  if (!info) return;

  const rows = visibleDriverRows();
  const n = selectedIds.size;
  info.textContent = n ? `已选择 ${n} 项` : '未选择';

  // 同步全选框状态
  if (all) {
    const visibleSelected = rows.filter((d) => selectedIds.has(d.id)).length;
    all.checked = rows.length > 0 && visibleSelected === rows.length;
    all.indeterminate = visibleSelected > 0 && visibleSelected < rows.length;
  }

  const selectedArr = [...selectedIds];
  const canInstall = selectedArr.some((id) => {
    const d = allDrivers.find((x) => x.id === id);
    if (!d) return false;
    if (!installedIds.includes(id)) return true;
    const v = installedVersions[id];
    return v && cmpVersion(d.version, v) > 0;
  });
  const canUninstall = selectedArr.some((id) => installedIds.includes(id));

  if (bi) bi.disabled = !canInstall;
  if (bu) bu.disabled = !canUninstall;
}

async function batchInstall() {
  const base = baseDir();
  if (!base) { toast('请先选择安装根目录', 'warn'); return; }

  const targets = [...selectedIds].filter((id) => {
    const d = allDrivers.find((x) => x.id === id);
    if (!d) return false;
    if (!installedIds.includes(id)) return true;
    const v = installedVersions[id];
    return v && cmpVersion(d.version, v) > 0;
  }).map((id) => allDrivers.find((x) => x.id === id)).filter(Boolean);

  if (!targets.length) { toast('所选项目无需安装或升级', 'warn'); return; }
  if (!confirm(`将安装/升级 ${targets.length} 个驱动，是否继续？`)) return;

  let ok = 0;
  let fail = 0;
  const errors = [];

  toast(`开始批量安装 ${targets.length} 个驱动…`, 'info');

  for (let i = 0; i < targets.length; i++) {
    const d = targets[i];
    // 找到对应 DOM 节点显示进度
    const el = [...document.querySelectorAll('.driver-item')]
      .find((x) => x.querySelector('.driver-item-title')?.textContent?.startsWith(d.name));

    try {
      if (el) {
        setProgress(el, 0, `(${i + 1}/${targets.length}) 准备中…`);
        appendLog(el, `批量安装 ${i + 1}/${targets.length}: ${d.name} v${d.version}`);
      }
      const url = d.path.startsWith('http') ? d.path : repoRawBase(currentIndexUrl()) + d.path;
      const fileName = d.path.split('/').pop();

      if (el) setProgress(el, 30, '下载中…');
      const zipPath = await invoke('driver_download', {
        url, filename: fileName, sha256: d.sha256 || null,
      });

      if (el) setProgress(el, 70, '解压中…');
      const target = `${base}/${d.id}`;
      await invoke('driver_install_versioned', {
        zipPath, installDir: target, version: d.version,
      });

      if (el) { setProgress(el, 100, '完成'); appendLog(el, '安装成功'); }
      ok++;
    } catch (e) {
      const m = e?.message || String(e);
      if (el) { setProgress(el, 100, '失败'); appendLog(el, `失败: ${m}`); }
      errors.push(`${d.name}: ${m}`);
      fail++;
    }
  }

  await refreshInstalled();

  if (fail === 0) {
    toast(`批量安装完成：成功 ${ok} 个`, 'ok', 3200);
  } else {
    toast(`批量安装结束：成功 ${ok} 个 / 失败 ${fail} 个`, 'err', 4200);
    console.warn('[batch-install] 失败详情:', errors);
    errors.slice(0, 3).forEach((e) => logLine('err', e));
  }
}

async function batchUninstall() {
  const base = baseDir();
  if (!base) { toast('请先选择安装根目录', 'warn'); return; }

  const targets = [...selectedIds].filter((id) => installedIds.includes(id));
  if (!targets.length) { toast('所选项目均未安装', 'warn'); return; }
  if (!confirm(`将卸载 ${targets.length} 个驱动，此操作不可撤销，是否继续？\n\n`
      + targets.map((id) => `· ${id}`).join('\n'))) return;

  let ok = 0;
  let fail = 0;
  for (const id of targets) {
    try {
      await invoke('driver_uninstall', { installDir: `${base}/${id}` });
      selectedIds.delete(id);
      ok++;
    } catch (e) {
      fail++;
      logLine('err', `卸载 ${id} 失败: ${e?.message || e}`);
    }
  }

  await refreshInstalled();
  if (fail === 0) toast(`已卸载 ${ok} 个驱动`, 'ok');
  else toast(`卸载结束：成功 ${ok} / 失败 ${fail}`, 'err', 4200);
}

/** 检查全部更新：标记出有新版可升级的驱动 */
async function checkAllUpdates() {
  if (!allDrivers.length) {
    await loadDriverIndex();
    return;
  }
  if (!baseDir()) { toast('请先选择安装根目录', 'warn'); return; }
  await refreshInstalled();

  const updates = installedIds.filter((id) => {
    const d = allDrivers.find((x) => x.id === id);
    const v = installedVersions[id];
    return d && v && cmpVersion(d.version, v) > 0;
  });

  if (!updates.length) {
    toast('全部驱动均为最新版本', 'ok');
    driverStatus(`已检查：${installedIds.length} 个已安装驱动均为最新`);
    return;
  }

  // 自动选中可升级项
  selectedIds.clear();
  updates.forEach((id) => selectedIds.add(id));
  renderDrivers();

  driverStatus(`发现 ${updates.length} 个可更新的驱动，已自动勾选`);
  toast(`发现 ${updates.length} 个可更新驱动，已勾选，可点「批量安装」升级`, 'warn', 4200);
}

// ---------------------------------------------------------------------------
// 索引源设置
// ---------------------------------------------------------------------------

function renderSourcePresets() {
  const box = $('source-presets');
  if (!box) return;
  box.innerHTML = '';
  const cur = currentIndexUrl();

  SOURCE_PRESETS.forEach((p) => {
    const btn = document.createElement('button');
    btn.className = 'btn ghost sm' + (p.url === cur ? ' active' : '');
    btn.textContent = p.label;
    btn.title = p.url;
    btn.onclick = () => applySource(p.url, p.label);
    box.appendChild(btn);
  });

  // 当前自定义源也显示为一个按钮，便于识别
  const presetUrls = SOURCE_PRESETS.map((x) => x.url);
  if (!presetUrls.includes(cur)) {
    const btn = document.createElement('button');
    btn.className = 'btn ghost sm active';
    btn.textContent = '自定义源';
    btn.title = cur;
    box.appendChild(btn);
  }
}

function updateSourceLabel() {
  const el = $('source-current');
  const input = $('source-url');
  const cur = currentIndexUrl();
  if (input && document.activeElement !== input) input.value = cur;

  if (el) {
    const preset = SOURCE_PRESETS.find((p) => p.url === cur);
    if (preset) {
      el.textContent = preset.label;
      el.title = cur;
    } else {
      try {
        const u = new URL(cur);
        el.textContent = '自定义：' + u.host;
      } catch {
        el.textContent = '自定义源';
      }
      el.title = cur;
    }
  }
}

/** 应用索引源：先校验连通性，通过后持久化并重新加载 */
async function applySource(url, label) {
  const target = (url || '').trim();
  if (!target) { toast('请输入索引地址', 'warn'); return; }

  if (!/^https?:\/\//i.test(target)) {
    toast('地址必须以 http:// 或 https:// 开头', 'warn');
    return;
  }

  toast('正在校验索引源…', 'info');
  driverStatus(`正在校验：${target}`);

  try {
    const raw = await invoke('driver_fetch_index', {
      url: target,
      fallbacks: [],
    });
    let idx;
    try {
      idx = JSON.parse(raw);
    } catch {
      toast('索引不是合法 JSON', 'err');
      driverStatus('校验失败：不是合法 JSON');
      return;
    }
    if (!Array.isArray(idx.drivers)) {
      toast('索引缺少 drivers 字段，格式不符', 'err');
      driverStatus('校验失败：缺少 drivers 字段');
      return;
    }

    // 校验通过 → 持久化
    if (target === DEFAULT_DRIVER_INDEX) localStorage.removeItem(DRIVER_SOURCE_KEY);
    else localStorage.setItem(DRIVER_SOURCE_KEY, target);

    allDrivers = idx.drivers;
    deviceMap = Array.isArray(idx.deviceMap) ? idx.deviceMap : [];
    const modelCount = deviceMap.reduce((n, g) => n + (g.models || []).length, 0);

    updateSourceLabel();
    renderSourcePresets();
    renderDrivers();
    updateDeviceMatch();

    driverStatus(
      `已切换索引源${label ? `（${label}）` : ''} · ${allDrivers.length} 个驱动`
      + (modelCount ? ` · ${modelCount} 个型号` : '')
    );
    toast(`索引源已切换到 ${label || '自定义地址'}`, 'ok');

    // 切换后刷新已安装状态
    if (baseDir()) await refreshInstalled();
  } catch (e) {
    const m = e?.message || String(e);
    toast('索引源校验失败：' + m, 'err', 4200);
    driverStatus('校验失败：' + m);
  }
}

/** 恢复为官方默认源 */
async function resetSource() {
  localStorage.removeItem(DRIVER_SOURCE_KEY);
  updateSourceLabel();
  renderSourcePresets();
  await loadDriverIndex();
  toast('已恢复官方索引源', 'ok');
}

// 事件绑定
if ($('btn-driver-refresh')) $('btn-driver-refresh').onclick = loadDriverIndex;
if ($('btn-driver-import')) $('btn-driver-import').onclick = importLocalDriver;
if ($('btn-driver-pick-base')) $('btn-driver-pick-base').onclick = pickBaseDir;
if ($('btn-driver-scan')) $('btn-driver-scan').onclick = refreshInstalled;
if ($('driver-search')) $('driver-search').oninput = renderDrivers;
if ($('driver-filter')) $('driver-filter').onchange = renderDrivers;

if ($('batch-all')) {
  $('batch-all').onchange = (e) => {
    const rows = visibleDriverRows();
    if (e.target.checked) rows.forEach((d) => selectedIds.add(d.id));
    else rows.forEach((d) => selectedIds.delete(d.id));
    renderDrivers();
  };
}
if ($('btn-batch-install')) $('btn-batch-install').onclick = batchInstall;
if ($('btn-batch-uninstall')) $('btn-batch-uninstall').onclick = batchUninstall;
if ($('btn-batch-check-update')) $('btn-batch-check-update').onclick = checkAllUpdates;

// 索引源
if ($('btn-source-apply')) {
  $('btn-source-apply').onclick = () => applySource($('source-url')?.value);
}
if ($('source-url')) {
  $('source-url').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-source-apply')?.click();
  });
}

// 初始化索引源显示
updateSourceLabel();
renderSourcePresets();

// 恢复上次选择的安装目录
const savedBase = localStorage.getItem('driver-base-dir');
if (savedBase && $('driver-base-dir')) {
  $('driver-base-dir').value = savedBase;
}

// 首次进入驱动页时加载
document.querySelector('[data-view="drivers"]')?.addEventListener('click', () => {
  if (!allDrivers.length) loadDriverIndex();
  else refreshInstalled();
});
