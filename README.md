# KBD Studio

> 极简 WebHID 键盘调试客户端 —— **完全离线**，无登录、无更新、无联网。

通过浏览器原生 WebHID 直接与键盘通信，不依赖本地驱动、后台服务或账号体系。
当前内置 IROK 艾石头 MG63 支持，架构上按设备 profile 组织，便于后续扩展更多键盘。

![icon](assets/icon.png)

---

## 特性

| 功能 | 说明 |
|---|---|
| 🔌 **WebHID 直连** | reportId=0，64 字节定长帧，无需安装任何驱动 |
| 🔋 **电量与三模** | 实时读取 USB / 2.4G / 蓝牙 1-3、充电状态、电量百分比 |
| ⚡ **触发与 RT** | 触发点、RT 精度、上下死区滑块调节（0.001mm 精度） |
| ⌨️ **高阶键** | DKS / MPT / MT / TGL / END / SOCD（4 种冲突策略）/ 清除 |
| ⚙️ **设备设置** | 回报率 8K~125Hz、Windows/macOS 切换、4 个配置档 |
| 🧪 **控制台** | 完整收发日志 + 原始帧十六进制发送 |
| 📦 **驱动管理** | 从官方驱动仓库在线获取，支持搜索、安装、卸载、自定义安装目录、本地导入 |
| 🌫️ **磨砂玻璃 UI** | backdrop-filter 毛玻璃、极光背景、自绘无边框标题栏 |
| 🚫 **零联网** | 主进程拦截所有 http/https/ws 请求 |

## 已支持设备（HID 直连）

| 品牌 | 型号 | VID | PID | 协议族 |
|---|---|---|---|---|
| IROK 艾石头 | MG63 | `0x2F81` | `0x3004` | HuoChaiRen |

## 驱动支持清单

驱动全部存放于独立仓库 [kbd-studio-drivers](https://github.com/mklinip/kbd-studio-drivers)，
客户端不内置任何驱动，可在线获取或本地导入。

| 驱动 | 版本 | 类型 | 适用型号 | 大小 |
|---|---|---|---|---|
| 艾石头 IROK 实用软件驱动包 | 1.5.13.2 | 原生 DLL | AL87 / AL87 Pro / FE98 Pro / HE2 / MG87 | 9.4 MB |
| IYX 实用软件前端脚本包 | 1.3.4.9 | WebUI | AL87 / AL87 Pro / FE75 / FE87 / FE98 / MG87 / HE2 | 1.8 MB |
| 键盘热力图插件 | 2.0.7 | WebUI | 通用 | 331 KB |

> 每个驱动均带 SHA-256 校验值，客户端安装前自动校验。新增驱动只需在驱动仓库
> `index.json` 中追加条目，客户端即可检索到。

## 架构

```
kbd-studio/
├── src/
│   ├── main/
│   │   ├── main.js           # 主进程：离线拦截、WebHID 权限、无边框窗口
│   │   └── preload.js        # 仅暴露窗口控制 API
│   ├── renderer/
│   │   ├── index.html        # 界面结构
│   │   ├── styles.css        # 磨砂玻璃主题
│   │   └── app.js            # UI 逻辑
│   └── shared/
│       ├── profiles.js       # 设备注册表（新增键盘在此 register）
│       └── devices/
│           └── mg63.js       # HuoChaiRen 协议族实现
├── packaging/                # RPM spec / NSIS 脚本 / 图标注入
├── scripts/                  # 一键构建脚本
├── test/                     # 协议层单测
└── assets/                   # 图标
```

### 驱动管理

客户端**不内置任何驱动**。驱动包统一存放于独立仓库
[`mklinip/kbd-studio-drivers`](https://github.com/mklinip/kbd-studio-drivers)，
客户端在「驱动管理」页面读取其 `index.json`：

- **在线获取**：拉取索引 → 搜索/筛选 → 下载（校验 SHA-256）→ 解压到自选目录
- **本地导入**：选择本地 `.zip`，解压到自选目录
- **卸载**：删除对应安装目录
- **安装位置**：由用户选择根目录，每个驱动安装到 `<根目录>/<驱动 id>/`
- **批量操作**：多选安装/卸载、一键检查全部更新
- **自定义索引源**：可切换为 jsDelivr CDN、ghproxy 镜像或自建内网仓库，主源失败自动回退

索引字段格式见驱动仓库 README。

### 新增键盘支持

1. 在 `src/shared/devices/` 下新增协议模块（参考 `mg63.js`）。
2. 在 `src/shared/profiles.js` 中 `register()` 一个 profile，填好 VID/PID 与 `caps` 能力开关。
3. 在 `src/main/main.js` 的 `ALLOWED_DEVICES` 中加入同一组 VID/PID。
4. UI 会自动按 `caps` 显示/隐藏功能，无需改界面代码。

## 协议摘要（HuoChaiRen 族）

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
  [1,1]                读协议版本 → resp[2..5] = main/sub/hw/sw
  [1,2]                读设备信息 → boardId / appVer / pcbVer / sn
  [1,3]                读设备特性 → 轴体 / 连接 / 扩展位域
  [13,1]               读三模 → resp[2]=mode [3]=charge [4]=battery
  [2,2]                保存参数（改完配置必须调用）
  [2,1]                恢复出厂
  [2,5,2,level]        设回报率 (0=8K … 6=125Hz)
  [8,1]                进入 Bootloader

高阶键（组 6，子命令 2）: [6,2,row,col,Mode,...payload]
  DKS(1)  kcs[4] + trps[4] + dbs[2]（÷1000 得 ms）
  MPT(2)  kcs[3] + dbs[3]
  MT(3)   kcs[2] + time
  TGL(4)  kc + time
  END(5)  kcs[2] + delay
  SOCD(6) row2,col2,kcs[2],delay,socdMode
  所有 kcs/dbs 均为小端 16 位
```

## 开发

```bash
npm install
npm start        # 需要显示环境
npm test         # 协议层单测（24 项）
```

无显示环境下截图验证：

```bash
./node_modules/electron/dist/electron shot.js --no-sandbox --disable-gpu
```

## 构建

### 依赖（Linux）

```bash
sudo dnf install gtk3-devel webkit2gtk4.1-devel libsoup3-devel openssl-devel
```

### 编译

```bash
cd src-tauri
cargo build --release          # 产物：src-tauri/target/release/kbd-studio（约 9.2 MB）
```

### 打包 RPM

```bash
bash scripts/build-rpm-tauri.sh
# → dist-release/kbd-studio-1.1.0-1.fc45.x86_64.rpm（约 3.4 MB）
```

### Windows 交叉编译（Linux/macOS 上构建）

```bash
# 依赖：rustup target + LLVM/LLD + cargo-xwin
rustup target add x86_64-pc-windows-msvc
cargo install --locked cargo-xwin

export PATH="$HOME/opt/llvm-sysroot/usr/bin:$PATH"
export CC_x86_64_pc_windows_msvc=clang-cl
export AR_x86_64_pc_windows_msvc=llvm-lib

cd src-tauri
cargo xwin build --release --target x86_64-pc-windows-msvc
# → target/x86_64-pc-windows-msvc/release/kbd-studio.exe
```

再用 NSIS（`packaging/installer-tauri.nsi`）打包为 `setup.exe`。

> 注意：`.msi` 只能由 WiX 在 Windows 上生成；Linux 可产出 NSIS `setup.exe`。

### 体积对比

| 架构 | 可执行文件 | 安装包 |
|---|---|---|
| Electron（旧） | 189 MB | 101 MB (RPM) / 78 MB (EXE) |
| **Tauri（当前）** | **9.2 MB (Linux) / 6.1 MB (Windows)** | **3.4 MB (RPM) / 2.1 MB (EXE)** |

## 使用说明

1. 用 **USB 或 2.4G 接收器**连接键盘（蓝牙模式下 WebHID 不可用）。
2. 启动应用 → 点击「连接设备」→ 在系统弹窗中授权设备。
3. 授权后应用会自动重连，无需每次选择。

> 蓝牙（BT1/BT2/BT3）模式下系统不会暴露 WebHID 接口，因此调试必须走 USB 或 2.4G；
> 三模状态读取（含蓝牙连接状态与电量）在 USB/2.4G 下均可正常工作。

## 免责声明

协议来自对公开网页驱动的静态分析，与艾石头 (IROK) 官方无关联。
刷写固件、恢复出厂等操作有风险，请自行评估。

## License

MIT
