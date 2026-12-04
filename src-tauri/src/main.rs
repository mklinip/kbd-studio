use std::sync::Mutex;
use std::time::Duration;

use rusb::{Device, DeviceHandle, GlobalContext};
use tauri::{command, State, Window};

const VID: u16 = 0x2F81;
const PID: u16 = 0x3004;
const REPORT_LEN: usize = 64;
const REPORT_ID: u8 = 0x00;

struct DeviceState {
    handle: Option<DeviceHandle<GlobalContext>>,
}

impl Default for DeviceState {
    fn default() -> Self {
        Self { handle: None }
    }
}

struct AppState {
    device: Mutex<DeviceState>,
}

#[command]
fn hid_scan() -> Result<Vec<String>, String> {
    let mut list = Vec::new();
    let ctx = rusb::Context::new().map_err(|e| format!("rusb context: {e}"))?;
    for dev in ctx.devices().map_err(|e| format!("device list: {e}"))?.iter() {
        let desc = dev.device_descriptor().map_err(|e| format!("descriptor: {e}"))?;
        if desc.vendor_id() == VID && desc.product_id() == PID {
            list.push(format!(
                "VID {:04X} PID {:04X} Bus {} Addr {}",
                desc.vendor_id(),
                desc.product_id(),
                dev.bus_number(),
                dev.address()
            ));
        }
    }
    Ok(list)
}

#[command]
fn hid_connect(window: Window, state: State<'_, AppState>) -> Result<(), String> {
    let mut dev_guard = state.device.lock().map_err(|e| e.to_string())?;

    if dev_guard.handle.is_some() {
        return Ok(());
    }

    let ctx = rusb::Context::new().map_err(|e| format!("rusb context: {e}"))?;
    let dev = ctx
        .devices()
        .map_err(|e| format!("device list: {e}"))?
        .iter()
        .find(|d| {
            d.device_descriptor()
                .map(|desc| desc.vendor_id() == VID && desc.product_id() == PID)
                .unwrap_or(false)
        })
        .ok_or_else(|| "device not found".to_string())?;

    let mut handle = dev.open().map_err(|e| format!("open device: {e}"))?;

    // 尝试 detach kernel driver（Linux 上可能需要）
    for iface_idx in 0..handle.num_interfaces() {
        if handle.kernel_driver_active(iface_idx).unwrap_or(false) {
            let _ = handle.detach_kernel_driver(iface_idx);
        }
        let _ = handle.claim_interface(iface_idx);
    }

    // 启动读取线程
    let handle_clone = handle.clone();
    let window_clone = window.clone();
    std::thread::spawn(move || {
        let mut buf = [0u8; REPORT_LEN];
        loop {
            match handle_clone.read_bulk(0x81, &mut buf, Duration::from_millis(200)) {
                Ok((n, _)) if n > 0 => {
                    let data = buf[..n].to_vec();
                    let _ = window_clone.emit("hid-data", data);
                }
                _ => {}
            }
        }
    });

    dev_guard(handle).handle = Some(handle);

    Ok(())
}

fn dev_guard(state: State<'_, AppState>) -> std::sync::MutexGuard<'_, DeviceState> {
    state.device.lock().expect("device lock poisoned")
}

#[command]
fn hid_disconnect(state: State<'_, AppState>) -> Result<(), String> {
    let mut dev_guard = state.device.lock().map_err(|e| e.to_string())?;
    if let Some(mut h) = dev_guard.handle.take() {
        let _ = h.release_interface(0);
        let _ = h.reset();
    }
    Ok(())
}

#[command]
fn hid_is_connected(state: State<'_, AppState>) -> bool {
    dev_guard(state).handle.is_some()
}

#[command]
fn hid_send(state: State<'_, AppState>, data: Vec<u8>) -> Result<Vec<u8>, String> {
    let dev_guard = state.device.lock().map_err(|e| e.to_string())?;
    let handle = dev_guard.handle.as_ref().ok_or_else(|| "device not connected".to_string())?;

    // 构造完整报文：report_id + data，补齐到 64 字节
    let mut buf = vec![REPORT_ID; REPORT_LEN];
    let len = data.len().min(REPORT_LEN - 1);
    buf[1..=len].copy_from_slice(&data[..len]);

    // 写入
    handle
        .write_bulk(0x01, &buf, Duration::from_millis(500))
        .map_err(|e| format!("write: {e}"))?;

    // 读取响应
    let mut resp = [0u8; REPORT_LEN];
    let (n, _) = handle
        .read_bulk(0x81, &mut resp, Duration::from_millis(1000))
        .map_err(|e| format!("read: {e}"))?;

    Ok(resp[..n].to_vec())
}

fn main() {
    tauri::Builder::default()
        .manage(AppState {
            device: Mutex::new(DeviceState::default()),
        })
        .invoke_handler(tauri::generate_handler![
            hid_scan,
            hid_connect,
            hid_disconnect,
            hid_is_connected,
            hid_send,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
