#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use rusb::{DeviceHandle, UsbContext};
use sha2::{Digest, Sha256};
use tauri::{command, State};

const VID: u16 = 0x2F81;
const PID: u16 = 0x3004;
const REPORT_LEN: usize = 64;
const REPORT_ID: u8 = 0x00;

/// 驱动仓库默认索引地址（可在前端覆盖）
const DEFAULT_DRIVER_INDEX: &str =
    "https://raw.githubusercontent.com/mklinip/kbd-studio-drivers/main/index.json";

struct DeviceState {
    handle: Option<DeviceHandle<rusb::Context>>,
}

impl Default for DeviceState {
    fn default() -> Self {
        Self { handle: None }
    }
}

struct AppState {
    device: Mutex<DeviceState>,
}

fn dev_guard<'a>(state: &'a State<'_, AppState>) -> std::sync::MutexGuard<'a, DeviceState> {
    state.device.lock().expect("device lock poisoned")
}

// ---------------------------------------------------------------------------
// HID
// ---------------------------------------------------------------------------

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
fn hid_connect(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = dev_guard(&state);
    if guard.handle.is_some() {
        return Ok(());
    }

    let ctx = rusb::Context::new().map_err(|e| format!("rusb context: {e}"))?;
    let devices = ctx.devices().map_err(|e| format!("device list: {e}"))?;
    let dev = devices
        .iter()
        .find(|d| {
            d.device_descriptor()
                .map(|desc| desc.vendor_id() == VID && desc.product_id() == PID)
                .unwrap_or(false)
        })
        .ok_or_else(|| "device not found".to_string())?;

    let handle = dev.open().map_err(|e| format!("open device: {e}"))?;

    // 尝试 detach kernel driver 并 claim 所有接口（Linux）
    if let Ok(cfg) = dev.active_config_descriptor() {
        for i in 0..cfg.num_interfaces() {
            if handle.kernel_driver_active(i).unwrap_or(false) {
                let _ = handle.detach_kernel_driver(i);
            }
            let _ = handle.claim_interface(i);
        }
    }

    guard.handle = Some(handle);
    Ok(())
}

#[command]
fn hid_disconnect(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = dev_guard(&state);
    if let Some(h) = guard.handle.take() {
        let _ = h.release_interface(0);
        let _ = h.reset();
    }
    Ok(())
}

#[command]
fn hid_is_connected(state: State<'_, AppState>) -> bool {
    dev_guard(&state).handle.is_some()
}

#[command]
fn hid_send(state: State<'_, AppState>, data: Vec<u8>) -> Result<Vec<u8>, String> {
    let guard = dev_guard(&state);
    let handle = guard.handle.as_ref().ok_or_else(|| "device not connected".to_string())?;

    let mut buf = vec![REPORT_ID; REPORT_LEN];
    let len = data.len().min(REPORT_LEN - 1);
    buf[1..=len].copy_from_slice(&data[..len]);

    handle
        .write_bulk(0x01, &buf, Duration::from_millis(500))
        .map_err(|e| format!("write: {e}"))?;

    let mut resp = [0u8; REPORT_LEN];
    let n = handle
        .read_bulk(0x81, &mut resp, Duration::from_millis(1000))
        .map_err(|e| format!("read: {e}"))?;

    Ok(resp[..n].to_vec())
}

// ---------------------------------------------------------------------------
// 驱动管理
// ---------------------------------------------------------------------------

/// 获取驱动索引 JSON
///
/// - `url` 指定源地址；为空则使用内置默认源
/// - `fallbacks` 可选备用源，主源失败时依次尝试
#[command]
fn driver_fetch_index(
    url: Option<String>,
    fallbacks: Option<Vec<String>>,
) -> Result<String, String> {
    let primary = url.unwrap_or_else(|| DEFAULT_DRIVER_INDEX.to_string());
    let mut candidates = vec![primary];
    if let Some(fb) = fallbacks {
        for u in fb {
            let t = u.trim().to_string();
            if !t.is_empty() && !candidates.contains(&t) {
                candidates.push(t);
            }
        }
    }

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("KBD-Studio/1.0")
        .build()
        .map_err(|e| format!("http client: {e}"))?;

    let mut errors: Vec<String> = Vec::new();
    for u in candidates.iter() {
        match client.get(u).send() {
            Ok(resp) if resp.status().is_success() => {
                match resp.text() {
                    Ok(txt) if !txt.trim().is_empty() => return Ok(txt),
                    Ok(_) => errors.push(format!("{u}: 内容为空")),
                    Err(e) => errors.push(format!("{u}: 读取失败 {e}")),
                }
            }
            Ok(resp) => errors.push(format!("{u}: HTTP {}", resp.status())),
            Err(e) => errors.push(format!("{u}: 请求失败 {e}")),
        }
    }

    Err(format!("所有索引源均不可用\n{}", errors.join("\n")))
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut f = fs::File::open(path).map_err(|e| format!("open {path:?}: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = f.read(&mut buf).map_err(|e| format!("read {path:?}: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// 下载驱动包到临时文件，返回路径（可选校验 sha256）
#[command]
fn driver_download(url: String, filename: String, sha256: Option<String>) -> Result<String, String> {
    let tmp_dir = std::env::temp_dir().join("kbd-studio-drivers");
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("mkdir tmp: {e}"))?;
    let safe_name = filename
        .chars()
        .map(|c| if c.is_alphanumeric() || ".-_".contains(c) { c } else { '_' })
        .collect::<String>();
    let dest = tmp_dir.join(safe_name);

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| format!("http client: {e}"))?;
    let mut resp = client
        .get(&url)
        .header("User-Agent", "KBD-Studio/1.0")
        .send()
        .map_err(|e| format!("download: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("download http {}", resp.status()));
    }
    let mut out = fs::File::create(&dest).map_err(|e| format!("create {dest:?}: {e}"))?;
    std::io::copy(&mut resp, &mut out).map_err(|e| format!("write {dest:?}: {e}"))?;
    drop(out);

    if let Some(want) = sha256 {
        let got = sha256_file(&dest)?;
        if !want.eq_ignore_ascii_case(&got) {
            let _ = fs::remove_file(&dest);
            return Err(format!("sha256 不匹配\n期望: {want}\n实际: {got}"));
        }
    }
    Ok(dest.to_string_lossy().to_string())
}

/// 解压 zip 到目标目录
fn extract_zip(zip_path: &Path, dest_dir: &Path) -> Result<usize, String> {
    let file = fs::File::open(zip_path).map_err(|e| format!("open zip: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("read zip: {e}"))?;
    fs::create_dir_all(dest_dir).map_err(|e| format!("mkdir {dest_dir:?}: {e}"))?;

    let mut count = 0usize;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("entry {i}: {e}"))?;
        // 防目录穿越
        let Some(rel) = entry.enclosed_name() else { continue };
        let out_path = dest_dir.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| format!("mkdir {out_path:?}: {e}"))?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("mkdir {parent:?}: {e}"))?;
            }
            let mut f = fs::File::create(&out_path).map_err(|e| format!("create {out_path:?}: {e}"))?;
            std::io::copy(&mut entry, &mut f).map_err(|e| format!("extract {out_path:?}: {e}"))?;
            count += 1;
        }
    }
    Ok(count)
}

/// 安装驱动：从已下载的 zip 解压到安装目录
#[command]
fn driver_install(zip_path: String, install_dir: String) -> Result<String, String> {
    let zip = PathBuf::from(&zip_path);
    if !zip.exists() {
        return Err(format!("驱动包不存在: {zip_path}"));
    }
    let dir = PathBuf::from(&install_dir);
    let n = extract_zip(&zip, &dir)?;
    Ok(format!("已解压 {n} 个文件到 {}", dir.display()))
}

/// 安装驱动并记录版本（供升级检测）
#[command]
fn driver_install_versioned(
    zip_path: String,
    install_dir: String,
    version: String,
) -> Result<String, String> {
    let msg = driver_install(zip_path, install_dir.clone())?;
    let vf = PathBuf::from(&install_dir).join(".kbd-version");
    fs::write(&vf, version.trim()).map_err(|e| format!("write {vf:?}: {e}"))?;
    Ok(msg)
}

/// 导入本地 zip 并安装
#[command]
fn driver_import(zip_path: String, install_dir: String) -> Result<String, String> {
    driver_install(zip_path, install_dir)
}

/// 卸载：删除安装目录
#[command]
fn driver_uninstall(install_dir: String) -> Result<(), String> {
    let dir = PathBuf::from(&install_dir);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("remove {install_dir}: {e}"))?;
    }
    Ok(())
}

/// 列出某目录下已安装的驱动（含 id 子目录）
#[command]
fn driver_list_installed(base_dir: String) -> Result<Vec<String>, String> {
    let base = PathBuf::from(&base_dir);
    let mut out = Vec::new();
    if !base.exists() {
        return Ok(out);
    }
    let rd = fs::read_dir(&base).map_err(|e| format!("read {base_dir}: {e}"))?;
    for e in rd.flatten() {
        if e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            out.push(e.file_name().to_string_lossy().to_string());
        }
    }
    out.sort();
    Ok(out)
}

/// 读取已安装驱动的本地版本（目录内 .kbd-version 文件）
#[command]
fn driver_installed_meta(base_dir: String) -> Result<std::collections::HashMap<String, String>, String> {
    use std::collections::HashMap;
    let base = PathBuf::from(&base_dir);
    let mut out = HashMap::new();
    if !base.exists() {
        return Ok(out);
    }
    let rd = fs::read_dir(&base).map_err(|e| format!("read {base_dir}: {e}"))?;
    for e in rd.flatten() {
        if !e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let id = e.file_name().to_string_lossy().to_string();
        let vf = e.path().join(".kbd-version");
        if let Ok(txt) = fs::read_to_string(&vf) {
            let v = txt.trim().to_string();
            if !v.is_empty() {
                out.insert(id, v);
            }
        }
    }
    Ok(out)
}

/// 选择目录（原生对话框）
#[command]
fn pick_directory(title: Option<String>) -> Result<Option<String>, String> {
    let mut dlg = rfd::FileDialog::new();
    if let Some(t) = title {
        dlg = dlg.set_title(&t);
    }
    Ok(dlg.pick_folder().map(|p| p.to_string_lossy().to_string()))
}

/// 选择 zip 文件（手动导入）
#[command]
fn pick_zip_file() -> Result<Option<String>, String> {
    Ok(rfd::FileDialog::new()
        .add_filter("驱动包", &["zip"])
        .set_title("选择驱动包")
        .pick_file()
        .map(|p| p.to_string_lossy().to_string()))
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
            driver_fetch_index,
            driver_download,
            driver_install,
            driver_import,
            driver_uninstall,
            driver_list_installed,
            driver_installed_meta,
            driver_install_versioned,
            pick_directory,
            pick_zip_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
