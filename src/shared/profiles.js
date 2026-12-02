/**
 * 设备注册表
 * ==========
 * 每个键盘型号一个 profile，统一 DeviceProfile 结构。
 * 新增键盘只需在此 register()，UI 与连接逻辑自动适配。
 *
 * DeviceProfile:
 *   id          唯一标识（用于 localStorage / 日志）
 *   name        显示名
 *   vendor      品牌
 *   vid, pid    USB 标识
 *   usagePage, usage  HID 用途
 *   reportLen   报文长度（默认 64）
 *   protocol    协议模块（含 GROUP/DEV/... 与 parsers）
 *   caps        能力开关，UI 据此显示/隐藏功能
 *   limits      容量限制（宏字节、磁轴参数区等）
 *   rates       可选回报率档位
 */

import * as Mg63 from './devices/mg63.js';

/** @type {Array<Object>} */
const PROFILES = [];

export function register(profile) {
  if (PROFILES.some((p) => p.id === profile.id)) {
    throw new Error(`设备 profile 重复: ${profile.id}`);
  }
  PROFILES.push(profile);
  return profile;
}

export function listProfiles() {
  return PROFILES.slice();
}

export function getProfile(id) {
  return PROFILES.find((p) => p.id === id) || null;
}

/** 按 VID/PID 匹配 profile */
export function matchProfile(vendorId, productId) {
  return PROFILES.find((p) => p.vid === vendorId && p.pid === productId) || null;
}

/** 生成 navigator.hid.requestDevice 的 filters */
export function hidFilters() {
  return PROFILES.map((p) => ({
    vendorId: p.vid,
    productId: p.pid,
    usagePage: p.usagePage,
    usage: p.usage,
  }));
}

// ---------------------------------------------------------------------------
// 内置设备：MG63
// ---------------------------------------------------------------------------

export const MG63 = register({
  id: 'irok-mg63',
  name: 'MG63',
  vendor: 'IROK 艾石头',
  vid: 0x2f81,
  pid: 0x3004,
  usagePage: 0xff01,
  usage: 1,
  reportLen: 64,
  protocol: Mg63,
  caps: {
    magnetic: true,       // 磁轴（触发点 / RT / 死区）
    threeMode: true,      // 三模信息（模式 / 充电 / 电量）
    higherKey: true,      // DKS/MPT/MT/TGL/END/SOCD
    lighting: false,      // 灯效编辑（本客户端暂未实现）
    display: false,       // 屏幕
    voice: false,         // 语音
    haptic: false,        // 触感马达
  },
  limits: {
    macroBytes: 256,
    macroIndex: 15,
    magnetBytes: 87,
  },
  rates: [8, 4, 2, 1, 0.5, 0.25, 0.125],
});

export default { register, listProfiles, getProfile, matchProfile, hidFilters, MG63 };
