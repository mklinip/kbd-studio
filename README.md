# KBD Studio

键盘调试客户端。基于 Tauri + Rust，通过 HID 与键盘直接通信。

不内置任何驱动，不联网，无登录。

---

## 支持设备

HID 直连：

| 品牌 | 型号 | VID | PID | 协议族 |
|---|---|---|---|---|
| IROK 艾石头 | MG63 | 0x2F81 | 0x3004 | HuoChaiRen |

驱动包（存于 [kbd-studio-drivers](https://github.com/mklinip/kbd-studio-drivers)）：

| 驱动 | 版本 | 类型 | 适用型号 | 大小 |
|---|---|---|---|---|
| MG63 官方网页驱动资源 | 2.0.0 | WebUI | MG63 | 551 KB |
| 艾石头实用软件驱动包 | 1.5.13.2 | 原生 DLL | AL87 / AL87 Pro / FE98 Pro / HE2 / MG87 | 9.4 MB |
| IYX 实用软件前端脚本包 | 1.3.4.9 | WebUI | AL87 / AL87 Pro / FE75 / FE87 / FE98 / MG87 / HE2 | 1.8 MB |
| 键盘热力图插件 | 2.0.7 | WebUI | 通用 | 331 KB |

---

## 安装

Linux（Fedora / RHEL）：

```bash
sudo dnf install kbd-studio-1.2.0-1.x86_64.rpm
```

安装后写入 udev 规则，普通用户可直接访问 HID 接口。

Windows：

| 方式 | 文件 |
|---|---|
| 安装包 | `kbd-studio-setup-1.2.0.exe` |
| 免安装 | `kbd-studio-1.2.0-win-x64.exe` |

需 WebView2 运行时。Windows 11 自带；Windows 10 需手动安装。

---

## 使用

1. 用 USB 线或 2.4G 接收器连接键盘
2. 启动应用，点击「连接设备」
3. 状态灯变绿即连接成功

蓝牙模式下系统不暴露 HID 原始接口，无法调试。三模状态与电量仍可读取。

### 概览

显示电量、连接方式、充电状态、设备信息（型号、VID/PID、主控板、固件、PCB、序列号、轴体、扩展特性）。

### 触发与 RT

| 参数 | 范围 | 精度 |
|---|---|---|
| 触发点 | 0.1 – 4.0 mm | 0.01 mm |
| RT 精度 | 0.001 – 2.0 mm | 0.001 mm |
| 底部死区 | 0 – 2.0 mm | 0.01 mm |
| 顶部死区 | 0 – 2.0 mm | 0.01 mm |

调整后点击「保存到设备」。

### 高阶键

| 模式 | 说明 |
|---|---|
| DKS | 双段触发，按压力度不同触发不同键 |
| MPT | 多点触发，多次按压依次响应 |
| MT | 长按触发第二个键 |
| TGL | 单击切换状态 |
| END | 到达终点位置触发 |
| SOCD | 双键冲突处理 |
| 清除 | 移除该键配置 |

SOCD 策略：Cover（后按覆盖）、PriorityA（A 优先）、PriorityB（B 优先）、Neutral（同时按下均释放）。

填写行/列与键码，生成帧预览确认后写入。

### 设备设置

回报率 8K / 4K / 2K / 1K / 500 / 250 / 125 Hz；系统平台 Windows / macOS；配置档 1–4。

### 控制台

显示收发帧（十六进制）。可手动发送原始帧，支持十进制或 `0x` 前缀，逗号或空格分隔。保留最近 400 条。

---

## 驱动管理

### 流程

1. 点击「选择目录」设置安装根目录，每个驱动装到 `<根目录>/<驱动 id>/`
2. 点击「刷新仓库」拉取索引
3. 搜索、筛选、安装

| 操作 | 说明 |
|---|---|
| 安装 | 下载 → SHA-256 校验 → 解压 |
| 卸载 | 删除对应目录 |
| 本地导入 | 选择本地 zip 解压安装 |
| 批量操作 | 多选后批量安装或卸载 |
| 检查全部更新 | 扫描已安装驱动，自动勾选可升级项 |

每条驱动显示安装进度与操作日志。已安装项标注本地版本，有新版本时按钮变为「升级」。

### 索引源

默认从官方仓库获取索引。展开「索引源」面板可切换：

| 预设 | 说明 |
|---|---|
| 官方仓库 | GitHub raw |
| jsDelivr CDN | 国内加速 |
| ghproxy 镜像 | 备用 |

支持填写任意 `index.json` 地址。应用前校验协议、连通性与格式，失败保留原配置。主源不可用时依次尝试其它预设。

自建仓库需提供同结构 `index.json`，驱动包路径相对索引所在目录解析。

### 型号匹配

连接设备后，客户端按 VID/PID 匹配仓库中的 `deviceMap`，显示型号、协议族与推荐驱动，可一键安装。

### 安全

- 每个驱动带 SHA-256，不匹配即中止并删除临时文件
- 解压防目录穿越
- 仅写入用户指定目录

---

## 构建

依赖：

```bash
sudo dnf install gtk3-devel webkit2gtk4.1-devel libsoup3-devel openssl-devel
rustup target add x86_64-pc-windows-msvc
cargo install --locked cargo-xwin
```

| 目标 | 命令 | 产物 |
|---|---|---|
| Linux | `cd src-tauri && cargo build --release` | `target/release/kbd-studio`（9.2 MB） |
| Linux RPM | `bash scripts/build-rpm-tauri.sh` | `dist-release/*.rpm`（3.4 MB） |
| Windows | `cargo xwin build --release --target x86_64-pc-windows-msvc` | `kbd-studio.exe`（6.1 MB） |
| Windows 安装包 | `makensis packaging/installer-tauri.nsi` | `setup.exe`（2.1 MB） |

Linux 交叉编译 Windows 需设置：

```bash
export PATH="$HOME/opt/llvm-sysroot/usr/bin:$PATH"
export CC_x86_64_pc_windows_msvc=clang-cl
export AR_x86_64_pc_windows_msvc=llvm-lib
```

`.msi` 只能由 WiX 在 Windows 上生成，Linux 仅可产出 NSIS `setup.exe`。

### 体积

| 架构 | 可执行文件 | 安装包 |
|---|---|---|
| Electron（已弃用） | 189 MB | 101 MB (RPM) / 78 MB (EXE) |
| Tauri | 9.2 MB (Linux) / 6.1 MB (Windows) | 3.4 MB (RPM) / 2.1 MB (setup) |

### 自动发布

推送 `v*` tag 触发 `.github/workflows/release.yml`，产出 RPM、EXE、setup 及 SHA256SUMS 并创建 Release。约 6 分钟完成。

版本号需同步 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`packaging/kbd-studio-tauri.spec`、`packaging/installer-tauri.nsi`，并执行 `cargo update --workspace` 更新锁文件。

---

## 签名

```bash
bash scripts/sign.sh init            # 生成密钥，仅一次
bash scripts/sign.sh win <exe>
bash scripts/sign.sh rpm <rpm>
bash scripts/sign.sh all
```

Windows 使用自签名证书（RSA 3072，SHA-256），首次运行仍有 SmartScreen 提示，但可证明文件未被篡改。RPM 使用 GPG 内嵌签名。

时间戳服务不可达时自动降级为无时间戳签名。

---

## 故障排查

| 现象 | 原因 | 处理 |
|---|---|---|
| 点击连接无反应 | 未装 udev 规则 | 重装 RPM，或 `udevadm control --reload-rules` |
| device not found | 蓝牙模式或线材问题 | 改用 USB 或 2.4G |
| 读取超时 | 端点不匹配 | 查看控制台日志确认 reportId 与端点 |
| Windows 白屏 | 缺 WebView2 | 安装 WebView2 Runtime |
| RPM 依赖缺失 | 缺 GTK/WebKit | `sudo dnf install gtk3 webkit2gtk4.1` |
| SHA-256 不匹配 | 包损坏或篡改 | 重新下载 |

---

## 协作约定

每次任务结束后以字母编号列表给出后续可选方案（a、b、c……），每项含标题、说明与预期产出，按优先级排序。

任务完成后删除不必要的中间产物。所有文档写入 README，不另建文档文件。

语言精简严肃，禁止使用表情符号与颜文字。

---

## 协议速查

```
帧： [组ID][子命令][载荷...]  固定 64 字节，reportId=0

组 ID:
  1  Device       协议版本 / 设备信息 / 特性
  2  Global       保存 / 恢复出厂 / 回报率 / RT 精度
  3  LayoutAndKey 键位 / 键码
  4  Performance  磁轴性能
  5  Lighting     灯效
  6  HigherKey    DKS / MPT / MT / TGL / END / SOCD / RS
  7  Macro        宏
  8  Firmware     跳转 Bootloader
 13  ThreeMode    三模（模式 / 充电 / 电量）
 16  Handle       句柄模式

关键帧:
  [1,1]          读协议版本
  [1,2]          读设备信息
  [1,3]          读设备特性
  [13,1]         读三模，响应 [2]=mode [3]=charge [4]=battery
  [2,1]          恢复出厂
  [2,2]          保存参数
  [2,5,2,level]  设回报率
  [8,1]          进入 Bootloader
```

---

## 许可

MIT
