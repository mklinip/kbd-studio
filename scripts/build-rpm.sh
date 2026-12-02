#!/usr/bin/env bash
# 构建 RPM 包
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION=$(node -p "require('./package.json').version")
TOPDIR="/tmp/rpmbuild-mg63"

echo "==> [1/4] 打包 linux 未安装目录"
npx electron-builder --linux dir

echo "==> [2/4] 准备 rpmbuild 工作区"
rm -rf "$TOPDIR"
mkdir -p "$TOPDIR"/{SPECS,BUILD,RPMS,SOURCES,SRPMS}
cp packaging/mg63-studio.spec "$TOPDIR/SPECS/"
cp assets/icon.png "$TOPDIR/SOURCES/"
cp -a dist/linux-unpacked "$TOPDIR/SOURCES/"

echo "==> [3/4] 执行 rpmbuild"
RPMBUILD="rpmbuild"
EXTRA_DEFINES=()
if ! command -v rpmbuild >/dev/null 2>&1; then
  echo "    未找到 rpmbuild，尝试使用用户目录下的 rpm-build"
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
  "$TOPDIR/SPECS/mg63-studio.spec"

echo "==> [4/4] 收集产物"
mkdir -p dist-release
cp "$TOPDIR"/RPMS/x86_64/mg63-studio-*.rpm dist-release/
ls -lh dist-release/*.rpm
echo "完成：dist-release/mg63-studio-${VERSION}-*.rpm"
