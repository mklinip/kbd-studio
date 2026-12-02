Name:           mg63-studio
Version:        1.0.0
Release:        1%{?dist}
Summary:        MG63 磁轴键盘离线调试工具
License:        MIT
URL:            https://github.com/aryunm/mg63-studio
Vendor:         MG63 Studio
Packager:       MG63 Studio <mg63.studio@example.com>

AutoReqProv:    no
BuildArch:      x86_64

Requires:       gtk3
Requires:       nss
Requires:       libnotify
Requires:       libXtst
Requires:       at-spi2-core
Requires:       xdg-utils
Requires:       libuuid

%description
MG63 Studio 是一个纯本地的艾石头 MG63 磁轴键盘调试客户端。

基于 WebHID 直接与键盘通信，不依赖任何本地驱动、后台服务或账号体系。

功能：
  * 电量与三模状态（USB / 2.4G / 蓝牙 1-3、充电状态、电量百分比）
  * 触发点、RT 精度、上下死区调节
  * 高阶键：DKS / MPT / MT / TGL / END / SOCD
  * 回报率、系统平台、配置档切换
  * 完整收发日志与原始帧发送

完全离线：无登录、无更新检查、无任何网络请求。


%prep
# 无源码处理，直接打包已构建产物
if [ ! -d "%{_sourcedir}/linux-unpacked" ]; then
    echo "错误: 缺少 linux-unpacked 目录，请先执行 npx electron-builder --linux dir" >&2
    exit 1
fi


%build
# 产物已预构建


%install
rm -rf %{buildroot}
mkdir -p %{buildroot}/opt/%{name}
cp -a "%{_sourcedir}/linux-unpacked/." %{buildroot}/opt/%{name}/

# 修正可执行文件权限
chmod 4755 %{buildroot}/opt/%{name}/chrome-sandbox 2>/dev/null || true
chmod 755  %{buildroot}/opt/%{name}/mg63-studio 2>/dev/null || \
chmod 755  %{buildroot}/opt/%{name}/"MG63 Studio" 2>/dev/null || true

# 启动脚本
mkdir -p %{buildroot}/usr/bin
cat > %{buildroot}/usr/bin/%{name} <<'LAUNCHER'
#!/bin/sh
exec "/opt/mg63-studio/mg63-studio" "$@"
LAUNCHER
chmod 755 %{buildroot}/usr/bin/%{name}

# 桌面入口
mkdir -p %{buildroot}/usr/share/applications
cat > %{buildroot}/usr/share/applications/%{name}.desktop <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=MG63 Studio
GenericName=Keyboard Configurator
Comment=MG63 磁轴键盘离线调试工具
Exec=mg63-studio %U
Icon=mg63-studio
Terminal=false
Categories=Utility;Settings;HardwareSettings;
Keywords=MG63;keyboard;IRoK;艾石头;磁轴;
StartupWMClass=mg63-studio
DESKTOP
chmod 644 %{buildroot}/usr/share/applications/%{name}.desktop

# 图标
mkdir -p %{buildroot}/usr/share/icons/hicolor/512x512/apps
cp -f "%{_sourcedir}/icon.png" %{buildroot}/usr/share/icons/hicolor/512x512/apps/%{name}.png 2>/dev/null || true

# udev 规则：允许普通用户访问 MG63 HID 设备
mkdir -p %{buildroot}/usr/lib/udev/rules.d
cat > %{buildroot}/usr/lib/udev/rules.d/70-%{name}.rules <<'UDEVRULE'
# MG63 (VID 2F81 / PID 3004) — 允许非 root 用户通过 WebHID 访问
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="2f81", ATTRS{idProduct}=="3004", MODE="0666", TAG+="uaccess"
SUBSYSTEM=="usb", ATTR{idVendor}=="2f81", ATTR{idProduct}=="3004", MODE="0666", TAG+="uaccess"
KERNEL=="hidraw*", SUBSYSTEM=="hidraw", MODE="0666", TAG+="uaccess"
UDEVRULE
chmod 644 %{buildroot}/usr/lib/udev/rules.d/70-%{name}.rules


%post
# 刷新桌面与图标缓存
if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database /usr/share/applications &>/dev/null || :
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor &>/dev/null || :
fi
# 重新加载 udev 规则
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
/opt/%{name}
/usr/bin/%{name}
/usr/share/applications/%{name}.desktop
/usr/share/icons/hicolor/512x512/apps/%{name}.png
/usr/lib/udev/rules.d/70-%{name}.rules


%changelog
* Tue Dec 02 2025 MG63 Studio <mg63.studio@example.com> - 1.0.0-1
- 首个版本：MG63 离线调试客户端
- 支持三模状态与电量读取
- 支持触发点/RT/死区调节
- 支持 DKS/MPT/MT/TGL/END/SOCD 高阶键
- 完全离线的磨砂玻璃界面
