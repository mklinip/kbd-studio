#!/usr/bin/env bash
# 构建 Windows 安装包与免安装版（无需 Wine）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION=$(node -p "require('./package.json').version")
BUILD_DIR="/tmp/nsisbuild"

echo "==> [1/5] 打包 win-unpacked"
export ELECTRON_MIRROR="${ELECTRON_MIRROR:-https://registry.npmmirror.com/-/binary/electron/}"
npx electron-builder --win dir

echo "==> [2/5] 注入应用图标"
python3 packaging/set_exe_icon.py \
  "dist/win-unpacked/MG63 Studio.exe" \
  "dist/win-unpacked/MG63 Studio.exe" \
  assets/icon.ico

echo "==> [3/5] 准备 NSIS 构建目录"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"
cp -a dist/win-unpacked "$BUILD_DIR/"
cp assets/icon.ico "$BUILD_DIR/"
cp packaging/installer.nsi "$BUILD_DIR/"
cp packaging/LICENSE.txt "$BUILD_DIR/" 2>/dev/null || \
  printf 'MG63 Studio\nMIT License\n' > "$BUILD_DIR/LICENSE.txt"

echo "==> [4/5] 生成欢迎页与标题栏图片"
python3 packaging/gen_bmps.py "$BUILD_DIR"

echo "==> [5/5] 编译 NSIS 安装包"
MK="$HOME/.cache/electron-builder/nsis/nsis-3.0.4.1/linux/makensis"
if [ ! -x "$MK" ]; then
  echo "    未找到 Linux 版 makensis，请先执行一次 npx electron-builder --win nsis" >&2
  exit 1
fi
(cd "$BUILD_DIR" && "$MK" -V2 installer.nsi)

mkdir -p dist-release
cp "$BUILD_DIR/mg63-studio-setup-${VERSION}.exe" dist-release/
(cd dist && zip -qr "../dist-release/mg63-studio-${VERSION}-win-x64.zip" win-unpacked)

echo "==> 完成"
ls -lh dist-release/*.exe dist-release/*.zip
