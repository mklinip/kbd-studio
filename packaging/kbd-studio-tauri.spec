Name:           kbd-studio
Version:        1.1.0
Release:        1%{?dist}
Summary:        极简 WebHID 键盘调试客户端（Tauri 版）
License:        MIT
URL:            https://github.com/mklinip/kbd-studio
Vendor:         KBD Studio
Packager:       KBD Studio <kbd.studio@example.com>

AutoReqProv:    no
BuildArch:      x86_64

Requires:       gtk3
Requires:       webkit2gtk4.1
Requires:       libsoup3
Requires:       glib2
Requires:       libnotify
Requires:       xdg-utils

%description
KBD Studio 是一个纯本地的键盘调试客户端，基于 Tauri + Rust 构建。

通过 HID 接口直接与键盘通信，不依赖任何本地驱动、后台服务或账号体系。
客户端不内置任何驱动，驱动可从独立仓库在线获取或本地导入。

功能：
  * 电量与三模状态（USB / 2.4G / 蓝牙）
  * 触发点、RT 精度、上下死区调节
  * 高阶键：DKS / MPT / MT / TGL / END / SOCD
  * 回报率、系统平台、配置档切换
  * 驱动管理：搜索、在线安装、卸载、自定义目录、本地导入
  * 完全离线的磨砂玻璃界面


%prep
if [ ! -x "%{_sourcedir}/kbd-studio" ]; then
    echo "错误: 缺少 kbd-studio 二进制，请先执行 cargo build --release" >&2
    exit 1
fi


%build
# 二进制已预构建


%install
rm -rf %{buildroot}
mkdir -p %{buildroot}/opt/%{name}
install -m 0755 "%{_sourcedir}/kbd-studio" %{buildroot}/opt/%{name}/kbd-studio

mkdir -p %{buildroot}/usr/bin
ln -sf /opt/%{name}/kbd-studio %{buildroot}/usr/bin/%{name}

mkdir -p %{buildroot}/usr/share/applications
cat > %{buildroot}/usr/share/applications/%{name}.desktop <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=KBD Studio
GenericName=Keyboard Configurator
Comment=键盘离线调试工具（Tauri）
Exec=kbd-studio %U
Icon=kbd-studio
Terminal=false
Categories=Utility;Settings;HardwareSettings;
Keywords=keyboard;HID;磁轴;驱动;
StartupWMClass=kbd-studio
DESKTOP
chmod 644 %{buildroot}/usr/share/applications/%{name}.desktop

mkdir -p %{buildroot}/usr/share/icons/hicolor/512x512/apps
install -m 0644 "%{_sourcedir}/icon.png" %{buildroot}/usr/share/icons/hicolor/512x512/apps/%{name}.png

mkdir -p %{buildroot}/usr/lib/udev/rules.d
cat > %{buildroot}/usr/lib/udev/rules.d/70-%{name}.rules <<'UDEVRULE'
# KBD Studio：允许普通用户访问支持的键盘 HID 设备
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="2f81", ATTRS{idProduct}=="3004", MODE="0666", TAG+="uaccess"
SUBSYSTEM=="usb", ATTR{idVendor}=="2f81", ATTR{idProduct}=="3004", MODE="0666", TAG+="uaccess"
KERNEL=="hidraw*", SUBSYSTEM=="hidraw", MODE="0666", TAG+="uaccess"
UDEVRULE
chmod 644 %{buildroot}/usr/lib/udev/rules.d/70-%{name}.rules


%post
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications &>/dev/null || :
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor &>/dev/null || :
fi
if command -v udevadm >/dev/null 2>&1; then
    udevadm control --reload-rules &>/dev/null || :
    udevadm trigger --subsystem-match=hidraw &>/dev/null || :
fi
exit 0


%postun
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications &>/dev/null || :
fi
exit 0


%files
/opt/%{name}/kbd-studio
/usr/bin/%{name}
/usr/share/applications/%{name}.desktop
/usr/share/icons/hicolor/512x512/apps/%{name}.png
/usr/lib/udev/rules.d/70-%{name}.rules


%changelog
* Thu Dec 04 2025 KBD Studio <kbd.studio@example.com> - 1.1.0-1
- Tauri 重构版
- 新增驱动管理：在线获取、搜索、安装、卸载、本地导入
- 客户端不内置任何驱动
