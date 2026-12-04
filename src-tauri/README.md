# KBD Studio — Tauri 重构

极简 WebHID 键盘调试客户端，使用 Tauri + Rust 构建，无登录、无更新、无联网。

## 构建

```bash
cargo tauri build
```

## 前端开发

```bash
cargo tauri dev
```

## 协议层

Rust 后端使用 `rusb` 库直接对 HID 设备通信，前端通过 Tauri `invoke` 调用。
