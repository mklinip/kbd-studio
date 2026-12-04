#!/usr/bin/env bash
# ---------------------------------------------------------------
# KBD Studio 签名工具
#   - Windows EXE：osslsigncode 自签名
#   - Linux RPM：GPG 分离签名
#
# 用法：
#   bash scripts/sign.sh init          # 生成签名密钥对（只需一次）
#   bash scripts/sign.sh win  <exe>    # 签名 Windows 可执行文件
#   bash scripts/sign.sh rpm  <rpm>    # 签名 RPM
#   bash scripts/sign.sh all           # 签名 dist-release 下所有产物
# ---------------------------------------------------------------
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

KEYDIR="$ROOT/.signing"
CN_NAME="KBD Studio"
GPG_UID="KBD Studio Signing <sign@kbd.studio>"
GNUPGHOME_WRAP="$KEYDIR/gpg-wrap.sh"

# 本地工具链（无 root 环境）
export LD_LIBRARY_PATH="$HOME/opt/openssl3/usr/lib64:$HOME/opt/sign-sysroot/usr/lib64:${LD_LIBRARY_PATH:-}"
OSSLSIGN="$HOME/opt/sign-sysroot/usr/bin/osslsigncode"
RPMSIGN="$HOME/opt/sign-sysroot/usr/bin/rpmsign"

# ---------------------------------------------------------------
cmd_init() {
  mkdir -p "$KEYDIR"
  chmod 700 "$KEYDIR"

  if [ -f "$KEYDIR/windows.pfx" ]; then
    echo "[win] 证书已存在：$KEYDIR/windows.pfx"
  else
    echo "[win] 生成自签名证书..."
    openssl req -x509 -newkey rsa:3072 -nodes \
      -keyout "$KEYDIR/windows.key" \
      -out "$KEYDIR/windows.crt" \
      -days 3650 \
      -subj "/CN=$CN_NAME/O=$CN_NAME/C=CN" \
      -addext "extendedKeyUsage=codeSigning" 2>/dev/null

    # 合并为 PFX（osslsigncode 需要 p12/pfx）
    openssl pkcs12 -export \
      -out "$KEYDIR/windows.pfx" \
      -inkey "$KEYDIR/windows.key" \
      -in "$KEYDIR/windows.crt" \
      -name "$CN_NAME" \
      -passout pass:kbd-studio 2>/dev/null
    chmod 600 "$KEYDIR"/windows.*
    echo "[win] 完成：$KEYDIR/windows.pfx"
  fi

  if gpg --list-secret-keys "$GPG_UID" >/dev/null 2>&1; then
    echo "[rpm] GPG 密钥已存在"
  else
    echo "[rpm] 生成 GPG 密钥..."
    mkdir -p "$KEYDIR/gnupg"
    chmod 700 "$KEYDIR/gnupg"
    cat > "$KEYDIR/gpg-batch" <<EOF
Key-Type: RSA
Key-Length: 3072
Name-Real: KBD Studio Signing
Name-Email: sign@kbd.studio
Expire-Date: 0
%no-protection
%commit
EOF
    GNUPGHOME="$KEYDIR/gnupg" gpg --batch --gen-key "$KEYDIR/gpg-batch" 2>/dev/null
    rm -f "$KEYDIR/gpg-batch"
    echo "[rpm] 完成"
  fi

  echo
  echo "密钥目录：$KEYDIR"
  echo "导出公钥：GNUPGHOME=$KEYDIR/gnupg gpg --armor --export '$GPG_UID' > $KEYDIR/RPM-GPG-KEY-kbd-studio"
  echo "Windows 证书口令：kbd-studio"
}

# ---------------------------------------------------------------
cmd_win() {
  local f="${1:?用法: sign.sh win <exe>}"
  [ -f "$f" ] || { echo "文件不存在: $f" >&2; exit 1; }
  [ -x "$OSSLSIGN" ] || { echo "缺少 osslsigncode" >&2; exit 1; }
  [ -f "$KEYDIR/windows.pfx" ] || { echo "请先执行: sign.sh init" >&2; exit 1; }

  local out="${f%.exe}-signed.exe"
  "$OSSLSIGN" sign \
    -pkcs12 "$KEYDIR/windows.pfx" \
    -pass kbd-studio \
    -n "$CN_NAME" \
    -i https://github.com/mklinip/kbd-studio \
    -d "KBD Studio - 键盘调试工具" \
    -h sha256 \
    -t http://timestamp.digicert.com \
    -in "$f" \
    -out "$out" 2>&1 | grep -vE '^$' || true

  if [ -f "$out" ]; then
    echo "[win] 已签名：$out"
    "$OSSLSIGN" verify -in "$out" 2>&1 | grep -E 'Verified|Signature|Message digest' | head -3
  else
    echo "[win] 签名失败（可能缺时间戳服务网络），尝试不带时间戳重试..." >&2
    "$OSSLSIGN" sign \
      -pkcs12 "$KEYDIR/windows.pfx" -pass kbd-studio \
      -n "$CN_NAME" -h sha256 \
      -in "$f" -out "$out" 2>&1 | tail -3
    [ -f "$out" ] && echo "[win] 已签名（无时间戳）：$out"
  fi
}

# ---------------------------------------------------------------
cmd_rpm() {
  local f="${1:?用法: sign.sh rpm <rpm>}"
  [ -f "$f" ] || { echo "文件不存在: $f" >&2; exit 1; }

  export GNUPGHOME="$KEYDIR/gnupg"
  if ! gpg --list-secret-keys "$GPG_UID" >/dev/null 2>&1; then
    echo "请先执行: sign.sh init" >&2; exit 1
  fi

  # 方案一：优先尝试 rpmsign（需 rpm-sign 包完整）
  # 方案二：回退到 rpm --addsign
  # 方案三：外包 —— 直接生成 .asc 分离签名并附带公钥
  local signed=0

  local macro_backup=""
  [ -f "$HOME/.rpmmacros" ] && macro_backup="$(cat "$HOME/.rpmmacros")"
  cat > "$HOME/.rpmmacros" <<EOF
%_gpg_name $GPG_UID
%__gpg $GNUPGHOME_WRAP
EOF

  echo "[rpm] 尝试 rpmsign --addsign $f"
  if GNUPGHOME="$KEYDIR/gnupg" "$RPMSIGN" --addsign --define "_gpg_name $GPG_UID" "$f" >/tmp/rpmsign.log 2>&1; then
    signed=1
  else
    tail -3 /tmp/rpmsign.log 2>/dev/null || true
  fi

  [ -n "$macro_backup" ] && printf '%s\n' "$macro_backup" > "$HOME/.rpmmacros" || rm -f "$HOME/.rpmmacros"

  if [ "$signed" = "1" ]; then
    echo "[rpm] 已内嵌签名"
  else
    echo "[rpm] rpmsign 不可用，改用分离签名（.asc）"
    GNUPGHOME="$KEYDIR/gnupg" gpg --batch --yes --armor --detach-sign \
      -o "$f.asc" "$f" 2>/dev/null
    GNUPGHOME="$KEYDIR/gnupg" gpg --armor --export "$GPG_UID" > "$KEYDIR/RPM-GPG-KEY-kbd-studio.asc" 2>/dev/null
    if [ -f "$f.asc" ]; then
      echo "[rpm] 分离签名：$f.asc"
      echo "[rpm] 公钥：$KEYDIR/RPM-GPG-KEY-kbd-studio.asc"
      echo "[rpm] 验证：gpg --verify $f.asc $f"
      signed=1
    fi
  fi

  rpm -qip "$f" 2>/dev/null | grep -E 'Signature|Signature Key ID' || true
}

# ---------------------------------------------------------------
cmd_all() {
  local dir="${1:-dist-release}"
  [ -d "$dir" ] || { echo "目录不存在: $dir" >&2; exit 1; }

  echo "=== 签名 Windows 产物 ==="
  for f in "$dir"/*.exe; do
    [ -f "$f" ] || continue
    case "$f" in *-signed.exe) continue;; esac
    cmd_win "$f" || true
  done

  echo
  echo "=== 签名 RPM 产物 ==="
  for f in "$dir"/*.rpm; do
    [ -f "$f" ] || continue
    cmd_rpm "$f" || true
  done

  echo
  echo "=== 生成校验和 ==="
  (cd "$dir" && sha256sum *.rpm *.exe 2>/dev/null > SHA256SUMS.txt && cat SHA256SUMS.txt)
}

# ---------------------------------------------------------------
case "${1:-}" in
  init) cmd_init ;;
  win)  shift; cmd_win "$@" ;;
  rpm)  shift; cmd_rpm "$@" ;;
  all)  shift; cmd_all "$@" ;;
  *)
    cat <<'USAGE'
KBD Studio 签名工具

  bash scripts/sign.sh init          生成签名密钥（只需一次）
  bash scripts/sign.sh win  <exe>    签名 Windows 可执行文件
  bash scripts/sign.sh rpm  <rpm>    签名 RPM
  bash scripts/sign.sh all [dir]     签名目录下所有产物（默认 dist-release）

说明：
  - Windows 使用自签名证书，首次运行时 SmartScreen 仍会提示，
    但可证明文件未被篡改。要消除警告需购买代码签名证书。
  - RPM 使用 GPG 签名，接收方可导入公钥后 `rpm --checksig` 验证。
USAGE
    ;;
esac
