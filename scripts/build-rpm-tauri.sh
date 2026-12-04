#!/usr/bin/env bash
# 构建 Tauri 版 RPM
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION=$(node -p "require('./package.json').version" 2>/dev/null || echo "1.1.0")
TOPDIR="/tmp/rpmbuild-tauri"
BIN="$ROOT/src-tauri/target/release/kbd-studio"

echo "==> [1/4] 检查二进制"
if [ ! -x "$BIN" ]; then
  echo "缺少 $BIN，请先执行："
  echo "  cd src-tauri && cargo build --release"
  exit 1
fi

echo "==> [2/4] 准备 rpmbuild 工作区"
rm -rf "$TOPDIR"
mkdir -p "$TOPDIR"/{SPECS,BUILD,RPMS,SOURCES,SRPMS}
cp packaging/kbd-studio-tauri.spec "$TOPDIR/SPECS/kbd-studio.spec"
cp "$BIN" "$TOPDIR/SOURCES/kbd-studio"
cp assets/icon.png "$TOPDIR/SOURCES/icon.png"

echo "==> [3/4] 执行 rpmbuild"
RPMBUILD="rpmbuild"
EXTRA_DEFINES=()
if ! command -v rpmbuild >/dev/null 2>&1; then
  RPMBUILD="$HOME/opt/rpmroot/usr/bin/rpmbuild"
  EXTRA_DEFINES+=("--define" "__check_files $HOME/opt/rpmroot/usr/lib/rpm/check-files")
  EXTRA_DEFINES+=("--define" "__check_rpaths $HOME/opt/rpmroot/usr/lib/rpm/check-rpaths")
  export LD_LIBRARY_PATH="$HOME/opt/fpmlib/usr/lib64:${LD_LIBRARY_PATH:-}"
fi

"$RPMBUILD" -bb \
  --define "_topdir $TOPDIR" \
  --define "_tmppath /tmp" \
  --define "__os_install_post %{nil}" \
  --define "_build_id_links none" \
  "${EXTRA_DEFINES[@]}" \
  "$TOPDIR/SPECS/kbd-studio.spec"

echo "==> [4/4] 收集产物"
mkdir -p dist-release
cp "$TOPDIR"/RPMS/x86_64/kbd-studio-*.rpm dist-release/
ls -lh dist-release/*.rpm
echo "完成"
