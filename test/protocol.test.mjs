import * as M from '../src/shared/devices/mg63.js';
const hex = b => Array.from(b, v=>v.toString(16).padStart(2,'0')).join(' ');
let fail = 0;
const eq = (name, got, want) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(ok ? ' PASS' : ' FAIL', name, ok ? '' : `\n   got:  ${got}\n   want: ${want}`);
};

// 帧长度恒为 64
eq('frame len', M.frame([1,1]).length, 64);
eq('protocol frame', hex(M.frame([M.GROUP.Device, M.DEV.Protocol]).slice(0,4)), '01 01 00 00');

// 三模帧
eq('threeMode frame', hex(M.frame([M.GROUP.ThreeMode, M.THREE.GetBasicInfo]).slice(0,3)), '0d 01 00');

// 解析器：三模响应
const resp = new Uint8Array(64); resp[0]=13; resp[1]=1; resp[2]=1; resp[3]=1; resp[4]=86;
const tm = M.parsers.threeMode(resp);
eq('threeMode.mode', tm.mode, 1);
eq('threeMode.modeName', tm.modeName, '2.4G 无线');
eq('threeMode.charge', tm.chargeName, '充电中');
eq('threeMode.battery', tm.battery, 86);

// 解析器：协议
const pr = new Uint8Array(64); [1,1,3,7,2,9].forEach((v,i)=>pr[i]=v);
const p = M.parsers.protocol(pr);
eq('protocol.main', p.mainVersion, 3);
eq('protocol.sub', p.subVersion, 7);

// 解析器：feature（磁轴+USB+RGB+触感）
const ft = new Uint8Array(64); ft[2]=0x02; ft[3]=0x01; ft[4]=0x01; ft[5]=0x04;
const f = M.parsers.feature(ft);
eq('feature.magnetic', f.axis.magnetic, true);
eq('feature.mechanical', f.axis.mechanical, false);
eq('feature.usb', f.connection.usb, true);
eq('feature.haptic', f.extended.haptic, true);

// 小端工具
eq('u16(0x1234)', hex(Uint8Array.from(M.u16(0x1234))), '34 12');
eq('rd16', M.rd16([0x34,0x12],0), 0x1234);

// 高阶键 DKS 帧头
const dks = M.higherDKS(1,2,[4,5,6,7],[30,90,160,230],[0.05,0.1]);
eq('DKS header', hex(dks.slice(0,5)), '06 02 01 02 01');
eq('DKS kcs', hex(dks.slice(5,13)), '04 00 05 00 06 00 07 00');
eq('DKS trps', hex(dks.slice(13,17)), '1e 5a a0 e6');
eq('DKS dbs(ms)', M.rd16(dks,17), 50);

// SOCD
const sc = M.higherSOCD(1,2,3,4,[9,10],100,1);
eq('SOCD header', hex(sc.slice(0,7)), '06 02 01 02 06 03 04');
eq('SOCD mode', sc[13], 1);

// 枚举完整性
eq('GROUP count', Object.keys(M.GROUP).length, 13);
eq('HIGHER modes', Object.keys(M.HIGHER.Mode).length, 8);
eq('CONN_MODE[4]', M.CONN_MODE[4], '蓝牙 3');

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
process.exit(fail ? 1 : 0);
