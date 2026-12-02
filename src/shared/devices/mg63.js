/**
 * IROK HuoChaiRen 协议族实现（MG63 / RA68 / MG75V2 / MG68V2 等共用）
 * ==================================================================
 * 设备: IROK MG63  VID=0x2F81 PID=0x3004  usagePage=0xFF01 usage=1
 * 传输: WebHID, reportId=0, 固定 64 字节帧
 * 帧结构: [0]=组ID  [1]=子命令  [2..]=载荷
 *
 * 本文件不依赖任何 DOM/Electron API，可在渲染进程直接使用。
 * 控制器接受 profile 参数，不再硬编码单一型号。
 */

export const DEFAULT_DEVICE = Object.freeze({
  VID: 0x2f81,
  PID: 0x3004,
  USAGE_PAGE: 0xff01,
  USAGE: 1,
  REPORT_LEN: 64,
  NAME: 'IROK MG63',
});

/** 命令组 */
export const GROUP = Object.freeze({
  Device: 1,
  Global: 2,
  LayoutAndKey: 3,
  Performance: 4,
  Lighting: 5,
  HigherKey: 6,
  Macro: 7,
  FirmwareUpgrade: 8,
  Displayer: 12,
  ThreeMode: 13,
  Voice: 14,
  Touch: 15,
  Handle: 16,
});

/** Device 组子命令 */
export const DEV = Object.freeze({ Protocol: 1, DeviceInfo: 2, DeviceFeature: 3 });

/** Global 组子命令 */
export const GLOBAL = Object.freeze({
  ResetFactory: 1,
  SaveParam: 2,
  ConfigSwitch: 3,
  SystemSetting: 4,
  ReportRateSetting: 5,
  CalibrationSetting: 6,
  AxisLibraryQuery: 7,
  EffectAreaQuery: 8,
  ModifyDefaultAxis: 9,
  DoubleLightingQuery: 10,
  SpecialLightingQuery: 11,
  RtPrecisionQuery: 12,
  SleepTimeQuery: 13,
  MacroSpaceInfoQuery: 14,
});

/** 读写操作码 */
export const OP = Object.freeze({ Read: 1, Write: 2, ReadList: 0 });

/** Performance 组子命令 */
export const PERF = Object.freeze({ Get: 1, Set: 2 });

/** Performance 帧内二级操作 */
export const AXIS = Object.freeze({ ADC: 0, Route: 1, Calibrate: 2, KeyStatus: 3 });

/** LayoutAndKey 组子命令 */
export const LAYOUT = Object.freeze({
  GetKeyLayout: 1,
  SetKeyLayout: 2,
  GetKeyCode: 3,
  SetKeyCode: 4,
  GetKeyLayoutStyle: 5,
  GetKeyLayoutDefault: 6,
});

/** HigherKey 组子命令 */
export const HIGHER = Object.freeze({
  Read: 1,
  Write: 2,
  Mode: Object.freeze({
    NONE: 0, DKS: 1, MPT: 2, MT: 3, TGL: 4, END: 5, SOCD: 6, RS: 7,
  }),
});

/** SOCD 冲突处理策略 */
export const SOCD_MODE = Object.freeze({
  Cover: 0, PriorityA: 1, PriorityB: 2, Neutral: 3,
});

/** 三模子命令 */
export const THREE = Object.freeze({ GetBasicInfo: 1, SetSleepTime: 2, GetSleepTime: 3 });

/** 连接模式 */
export const CONN_MODE = Object.freeze({
  0: 'USB 有线',
  1: '2.4G 无线',
  2: '蓝牙 1',
  3: '蓝牙 2',
  4: '蓝牙 3',
});

/** 充电状态 */
export const CHARGE_STATE = Object.freeze({ 0: '未充电', 1: '充电中' });

/** 回报率档位 */
export const REPORT_RATE = Object.freeze({
  0: '8 KHz', 1: '4 KHz', 2: '2 KHz', 3: '1 KHz',
  4: '500 Hz', 5: '250 Hz', 6: '125 Hz',
});

/** 配置档 */
export const PROFILE = Object.freeze({ 0: '配置 1', 1: '配置 2', 2: '配置 3', 3: '配置 4' });

/** 系统平台 */
export const OS_MODE = Object.freeze({ 0: 'Windows', 1: 'macOS' });

/** 状态码（来自驱动枚举 fe） */
export const STATUS = Object.freeze({
  0: '成功',
  1: '更新波形数据中',
  2: '实时播放中',
  3: '数据缓冲区快满',
  4: '数据缓冲区快空',
  5: '数据缓冲区已满',
  255: '外设故障',
  254: '找不到对应电机',
  253: '参数错误',
  252: '数据校验错误',
  251: '指令被拒绝',
  250: '空间不足',
  249: '空间需整理',
});

// ---------------------------------------------------------------------------
// 字节工具
// ---------------------------------------------------------------------------

export const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
export const u32 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff];
export const rd16 = (b, o) => b[o] | (b[o + 1] << 8);

/** 构造 64 字节帧，命令字节顺序填入，其余补 0 */
export function frame(bytes, reportLen = DEFAULT_DEVICE.REPORT_LEN) {
  const buf = new Uint8Array(reportLen);
  const arr = Array.isArray(bytes) ? bytes : Array.from(bytes);
  arr.flat(Infinity).forEach((v, i) => {
    if (i < buf.length) buf[i] = v & 0xff;
  });
  return buf;
}

/** 解析器集合 */
export const parsers = {
  protocol: (e) => ({
    mainVersion: e[2],
    subVersion: e[3],
    hardwareVersion: e[4],
    softwareVersion: e[5],
  }),

  info: (e) => {
    const boardId = ((e[4] << 24) | (e[5] << 16) | (e[6] << 8) | e[7]) >>> 0;
    const ts = Array.from(e.slice(29, 41)).filter((v) => v !== 0);
    return {
      type: e[2],
      subType: e[3],
      boardId,
      appVersion: Array.from(e.slice(8, 12)).join('.'),
      pcbVersion: Array.from(e.slice(12, 16)).join('-'),
      runModeVersion: e[16],
      sn: Array.from(e.slice(17, 29)).join(''),
      timestamp: new TextDecoder().decode(new Uint8Array(ts)),
    };
  },

  feature: (e) => ({
    axis: {
      mechanical: !!(e[2] & 1),
      magnetic: !!(e[2] & 2),
      optical: !!(e[2] & 4),
      inductive: !!(e[2] & 8),
      magnetic3D: !!(e[2] & 16),
    },
    connection: { usb: !!(e[3] & 1), mode24G: !!(e[3] & 2), ble: !!(e[3] & 4) },
    basic: { rgbLighting: !!(e[4] & 1), knob: !!(e[4] & 2) },
    extended: {
      smallScreen: !!(e[5] & 1),
      fullScreen: !!(e[5] & 2),
      haptic: !!(e[5] & 4),
      voicePlayback: !!(e[5] & 8),
      voiceRecognition: !!(e[5] & 16),
      gamepad: !!(e[5] & 32),
      dotMatrix: !!(e[5] & 64),
    },
  }),

  /** 三模基础信息：mode / charge / battery */
  threeMode: (e) => ({
    mode: e[2],
    modeName: CONN_MODE[e[2]] ?? `未知(${e[2]})`,
    charge: e[3],
    chargeName: CHARGE_STATE[e[3]] ?? `未知(${e[3]})`,
    battery: e[4],
  }),

  sleepTime: (e) => ({
    shallowSleepTime: (e[2] | (e[3] << 8) | (e[4] << 16) | (e[5] << 24)) >>> 0,
    deepSleepTime: (e[6] | (e[7] << 8) | (e[8] << 16) | (e[9] << 24)) >>> 0,
  }),
};

// ---------------------------------------------------------------------------
// 高阶键帧构造
// ---------------------------------------------------------------------------

/**
 * DKS：4 段键程 + 4 触发点 + 2 延迟
 * @param {number} row 行
 * @param {number} col 列
 * @param {number[]} kcs 4 个键码
 * @param {number[]} trps 4 个触发点（0-255）
 * @param {number[]} dbs 2 个延迟（ms）
 */
export function higherDKS(row, col, kcs, trps, dbs) {
  return frame([
    GROUP.HigherKey, HIGHER.Write, row, col, HIGHER.Mode.DKS,
    ...u16(kcs[0]), ...u16(kcs[1]), ...u16(kcs[2]), ...u16(kcs[3]),
    trps[0] & 0xff, trps[1] & 0xff, trps[2] & 0xff, trps[3] & 0xff,
    ...u16(Math.round(dbs[0] * 1000)), ...u16(Math.round(dbs[1] * 1000)),
  ]);
}

/** MPT：3 段键程 + 3 延迟 */
export function higherMPT(row, col, kcs, dbs) {
  return frame([
    GROUP.HigherKey, HIGHER.Write, row, col, HIGHER.Mode.MPT,
    ...u16(kcs[0]), ...u16(kcs[1]), ...u16(kcs[2]),
    ...u16(dbs[0]), ...u16(dbs[1]), ...u16(dbs[2]),
  ]);
}

/** MT：2 个键码 + 时间 */
export function higherMT(row, col, kcs, time) {
  return frame([
    GROUP.HigherKey, HIGHER.Write, row, col, HIGHER.Mode.MT,
    ...u16(kcs[0]), ...u16(kcs[1]), ...u16(time),
  ]);
}

/** TGL：1 个键码 + 时间 */
export function higherTGL(row, col, kc, time) {
  return frame([GROUP.HigherKey, HIGHER.Write, row, col, HIGHER.Mode.TGL, ...u16(kc), ...u16(time)]);
}

/** END：2 个键码 + 延迟 */
export function higherEND(row, col, kcs, delay) {
  return frame([
    GROUP.HigherKey, HIGHER.Write, row, col, HIGHER.Mode.END,
    ...u16(kcs[0]), ...u16(kcs[1]), ...u16(delay),
  ]);
}

/** SOCD：双键冲突（驱动会拆成 2 帧，本函数返回主帧） */
export function higherSOCD(row, col, row2, col2, kcs, delay, mode) {
  return frame([
    GROUP.HigherKey, HIGHER.Write, row, col, HIGHER.Mode.SOCD,
    row2, col2, ...u16(kcs[0]), ...u16(kcs[1]), ...u16(delay), mode,
  ]);
}

/** NONE：清除键位配置 */
export function higherNONE(row, col) {
  return frame([GROUP.HigherKey, HIGHER.Write, row, col, HIGHER.Mode.NONE]);
}

// ---------------------------------------------------------------------------
// 设备封装
// ---------------------------------------------------------------------------

/**
 * 事件类型
 */
export const EVT = Object.freeze({
  CONNECTED: 'connected',
  DISCONNECTED: 'disconnected',
  RX: 'rx',
  TX: 'tx',
  ERROR: 'error',
});

/**
 * MG63 设备控制器
 */
export class MgDevice {
  /**
   * @param {Object} [profile] 设备 profile，缺省使用 MG63 默认参数
   */
  constructor(profile) {
    this.profile = profile || {
      id: 'default',
      name: DEFAULT_DEVICE.NAME,
      vid: DEFAULT_DEVICE.VID,
      pid: DEFAULT_DEVICE.PID,
      usagePage: DEFAULT_DEVICE.USAGE_PAGE,
      usage: DEFAULT_DEVICE.USAGE,
      reportLen: DEFAULT_DEVICE.REPORT_LEN,
    };
    this.device = null;
    this.listeners = new Map();
    this.pending = [];
    this.waiter = null;
    this.timer = null;
    this.seq = 0;
  }

  // ---- 事件 ----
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
      try {
        fn(payload);
      } catch (e) {
        console.error('[kbd] listener error', e);
      }
    });
  }

  // ---- 连接 ----
  get isConnected() {
    return !!(this.device && this.device.opened);
  }

  get deviceInfo() {
    if (!this.device) return null;
    return {
      productName: this.device.productName,
      vendorId: this.device.vendorId,
      productId: this.device.productId,
    };
  }

  /** 请求用户授权并打开设备 */
  async connect() {
    if (!('hid' in navigator)) {
      throw new Error('当前环境不支持 WebHID');
    }
    const p = this.profile;
    const [dev] = await navigator.hid.requestDevice({
      filters: [
        { vendorId: p.vid, productId: p.pid, usagePage: p.usagePage, usage: p.usage },
      ],
    });
    if (!dev) throw new Error('未选择设备');
    return this._open(dev);
  }

  /** 静默重连已授权设备（用于刷新页面后恢复） */
  async reconnect() {
    if (!('hid' in navigator)) return false;
    const p = this.profile;
    const devs = await navigator.hid.getDevices();
    const dev = devs.find((d) => d.vendorId === p.vid && d.productId === p.pid);
    if (!dev) return false;
    await this._open(dev);
    return true;
  }

  async _open(dev) {
    if (!dev.opened) await dev.open();
    this.device = dev;
    this._onReport = this._onReport.bind(this);
    dev.addEventListener('inputreport', this._onReport);
    this.emit(EVT.CONNECTED, this.deviceInfo);
    return this.deviceInfo;
  }

  async disconnect() {
    if (!this.device) return;
    try {
      this.device.removeEventListener('inputreport', this._onReport);
      if (this.device.opened) await this.device.close();
    } catch (e) {
      /* ignore */
    }
    this.device = null;
    this.emit(EVT.DISCONNECTED);
  }

  _onReport(e) {
    const data = new Uint8Array(e.data.buffer);
    this.emit(EVT.RX, data);

    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      clearTimeout(this.timer);
      this.timer = null;
      w.resolve(data);
      return;
    }
    this.pending.push(data);
    if (this.pending.length > 32) this.pending.shift();
  }

  // ---- 收发 ----
  async send(bytes, { expectReply = true, timeout = 1200 } = {}) {
    if (!this.isConnected) throw new Error('设备未连接');
    const buf = bytes instanceof Uint8Array ? bytes : frame(bytes, this.profile.reportLen);

    const replyPromise = expectReply
      ? new Promise((resolve) => {
          if (this.pending.length) {
            resolve(this.pending.shift());
            return;
          }
          this.waiter = { resolve };
          this.timer = setTimeout(() => {
            if (this.waiter) {
              this.waiter = null;
              this.timer = null;
              resolve(null);
            }
          }, timeout);
        })
      : Promise.resolve(null);

    await this.device.sendReport(0, buf);
    this.emit(EVT.TX, buf);

    if (!expectReply) return null;
    const r = await replyPromise;
    return r;
  }

  /** 发送并解析 */
  async request(bytes, parser, opts) {
    const r = await this.send(bytes, opts);
    if (!r) return null;
    return parser ? parser(r) : r;
  }

  // ---- 高层 API ----
  /** 协议版本 */
  protocol() {
    return this.request([GROUP.Device, DEV.Protocol], parsers.protocol);
  }

  /** 设备信息 */
  info() {
    return this.request([GROUP.Device, DEV.DeviceInfo], parsers.info);
  }

  /** 设备特性 */
  feature() {
    return this.request([GROUP.Device, DEV.DeviceFeature], parsers.feature);
  }

  /** 三模信息：连接模式 / 充电 / 电量 */
  threeMode() {
    return this.request([GROUP.ThreeMode, THREE.GetBasicInfo], parsers.threeMode);
  }

  /** 读取睡眠时间 */
  getSleepTime() {
    return this.request([GROUP.ThreeMode, THREE.GetSleepTime], parsers.sleepTime);
  }

  /** 设置睡眠时间（单位秒） */
  setSleepTime(shallow, deep) {
    return this.send(
      [GROUP.ThreeMode, THREE.SetSleepTime, ...u32(shallow), ...u32(deep)],
      { expectReply: false },
    );
  }

  /** 读取 RT 精度 */
  rtPrecision() {
    return this.request([GROUP.Global, GLOBAL.RtPrecisionQuery, OP.Read]);
  }

  /** 读取宏空间 */
  macroSpace() {
    return this.request([GROUP.Global, GLOBAL.MacroSpaceInfoQuery, OP.Read]);
  }

  /** 设置回报率（0=8K … 6=125Hz） */
  setReportRate(level) {
    return this.send([GROUP.Global, GLOBAL.ReportRateSetting, OP.Write, level], {
      expectReply: false,
    });
  }

  /** 切换系统平台（0=Win 1=Mac） */
  setOsMode(mode) {
    return this.send([GROUP.Global, GLOBAL.SystemSetting, OP.Write, mode], { expectReply: false });
  }

  /** 切换配置档（0-3） */
  switchProfile(idx) {
    return this.send([GROUP.Global, GLOBAL.ConfigSwitch, OP.Write, idx], { expectReply: false });
  }

  /** 保存参数（所有配置改完后必须调用） */
  save() {
    return this.send([GROUP.Global, GLOBAL.SaveParam], { expectReply: false });
  }

  /** 恢复出厂（危险） */
  resetFactory() {
    return this.send([GROUP.Global, GLOBAL.ResetFactory], { expectReply: true, timeout: 3000 });
  }

  /** 进入 Bootloader（危险，设备会断开） */
  bootloader() {
    return this.send([GROUP.FirmwareUpgrade, 1], { expectReply: false });
  }

  /** 读键位布局 */
  getKeyLayout() {
    return this.request([GROUP.LayoutAndKey, LAYOUT.GetKeyLayout]);
  }

  /** 写高阶键 */
  setHigherKey(buf) {
    return this.send(buf, { expectReply: false });
  }

  /** 读单个键的性能参数 */
  getPerformance(row, col) {
    return this.request([GROUP.Performance, PERF.Get, row, col]);
  }
}

export default MgDevice;
