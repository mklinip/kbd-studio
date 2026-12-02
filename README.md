# MG63 Studio

> 极简 MG63 磁轴键盘调试客户端 —— **完全离线**，无登录、无更新、无联网。

基于对 `hid.irok.cn` 官方网页驱动的逆向，直接在 Electron 内用 **WebHID** 与键盘通信，
不依赖任何本地驱动、后台服务或账号体系。

![icon](assets/icon.png)

---

## 特性

| 功能 | 说明 |
|---|---|
| 🔌 **WebHID 直连** | VID `0x2F81` / PID `0x3004`，reportId=0，64 字节帧 |
| 🔋 **电量与三模** | 实时读取 USB / 2.4G / 蓝牙 1-3、充电状态、电量百分比 |
| ⚡ **触发与 RT** | 触发点、RT 精度、上下死区滑块调节（0.001mm 精度） |
| ⌨️ **高阶键** | DKS / MPT / MT / TGL / END / SOCD（4 种冲突策略）/ 清除 |
| ⚙️ **设备设置** | 回报率 8K~125Hz、Windows/macOS 切换、4 个配置档 |
| 🧪 **控制台** | 完整收发日志 + 原始帧十六进制发送 |
| 🌫️ **磨砂玻璃 UI** | backdrop-filter 毛玻璃、极光背景、自绘无边框标题栏 |
| 🚫 **零联网** | 主进程拦截所有 http/https/ws 请求 |

## 架构

```
mg63-studio/
├── src/
│   ├── main/
│   │   ├── main.js       # 主进程：离线拦截、WebHID 权限、无边框窗口
│   │   └── preload.js    # 仅暴露窗口控制 API
│   ├── renderer/
│   │   ├── index.html    # 界面结构
│   │   ├── styles.css    # 磨砂玻璃主题
│   │   └── app.js        # UI 逻辑
│   └── shared/
│       └── mg63.js       # 协议层（帧构造、解析器、设备控制器）
├── assets/               # 图标
└── package.json
```

## 协议摘要

```
帧： [组ID][子命令][载荷...]  固定 64 字节，reportId=0，未用字节补 0

组 ID:
  1  Device        协议版本 / 设备信息 / 特性
  2  Global        保存、恢复出厂、回报率、RT 精度、config 切换
  3  LayoutAndKey  键位 / 键码
  4  Performance   磁轴性能
  5  Lighting      灯效
  6  HigherKey     DKS/MPT/MT/TGL/END/SOCD/RS
  7  Macro         宏
  8  Firmware      跳转 Bootloader
 13  ThreeMode     三模基础信息（模式/充电/电量）
 16  Handle        句柄模式

关键帧:
  [1,1]                读协议版本
  [1,2]                读设备信息
  [1,3]                读设备特性
  [13,1]               读三模 → resp[2]=mode [3]=charge [4]=battery
  [2,2]                保存参数
  [2,1]                恢复出厂
  [2,5,2,level]        设回报率 (0=8K … 6=125Hz)
  [8,1]                进入 Bootloader

高阶键（组 6，子命令 2）:
  [6,2,row,col,Mode,...payload]
  DKS(1):  kcs[4] + trps[4] + dbs[2]（÷1000 ms）
  MPT(2):  kcs[3] + dbs[3]
  MT(3):   kcs[2] + time
  TGL(4):  kc + time
  END(5):  kcs[2] + delay
  SOCD(6): row2,col2,kcs[2],delay,socdMode
  所有 kcs/dbs 均为小端 16 位
```

## 开发

```bash
npm install
npm start
```

## 构建

### Linux RPM

RPM 使用独立的 spec（含 udev 规则），不依赖 electron-builder 的 fpm：

```bash
# 1) 打未打包目录
npx electron-builder --linux dir

# 2) 用 spec 构建 RPM
rpmbuild -bb \
  --define "_topdir /tmp/rpmbuild-mg63" \
  --define "_tmppath /tmp" \
  --define "__os_install_post %{nil}" \
  --define "_build_id_links none" \
  /tmp/rpmbuild-mg63/SPECS/mg63-studio.spec
```

或直接：

```bash
bash scripts/build-rpm.sh
```

### Windows EXE

```bash
# 1) 生成 win-unpacked（signAndEditExecutable=false，避免依赖 Wine）
npx electron-builder --win dir

# 2) 注入图标（纯 Python，无需 Wine/rcedit）
python3 packaging/set_exe_icon.py \
  "dist/win-unpacked/MG63 Studio.exe" \
  "dist/win-unpacked/MG63 Studio.exe" assets/icon.ico

# 3) 编译 NSIS 安装包
cd /tmp/nsisbuild && makensis installer.nsi
```

或直接：

```bash
bash scripts/build-win.sh
```

### 产物清单

| 文件 | 大小 | 说明 |
|---|---|---|
| `mg63-studio-1.0.0-1.fc45.x86_64.rpm` | 101 MB | Fedora/RHEL 系安装包，含 udev 规则 |
| `mg63-studio-setup-1.0.0.exe` | 78 MB | Windows NSIS 安装包（按用户安装，无需管理员） |
| `mg63-studio-1.0.0-win-x64.zip` | 110 MB | Windows 免安装版，解压即用 |

## 使用说明

1. 用 **USB 或 2.4G 接收器**连接 MG63（蓝牙模式下 WebHID 不可用）。
2. 启动应用 → 点击「连接设备」→ 在系统弹窗中授权 MG63。
3. 授权后应用会自动重连，无需每次选择。

> 蓝牙（BT1/BT2/BT3）模式下系统不会暴露 WebHID 接口，因此**调试必须走 USB 或 2.4G**；
> 三模状态读取（含蓝牙电量）在 USB/2.4G 连接下均可正常工作。

## 免责声明

本工具为个人自用，协议来自对公开网页驱动的静态分析，与艾石头 (IROK) 官方无关联。
刷写固件、恢复出厂等操作有风险，请自行评估。

## License

MIT
