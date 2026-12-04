fn main() {
    // 本地 sysroot（无 root 环境下的 GTK/WebKit 开发库）
    if let Ok(home) = std::env::var("HOME") {
        let sysroot = format!("{home}/opt/tauri-sysroot/usr/lib64");
        if std::path::Path::new(&sysroot).exists() {
            println!("cargo:rustc-link-search=native={sysroot}");
        }
    }
    tauri_build::build()
}
