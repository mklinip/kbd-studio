#!/usr/bin/env bash
# 包装 rpmbuild：补齐用户目录下的 rpm-build 脚本，并禁用依赖系统脚本的 os_install_post
RB="$HOME/opt/rpmroot"
exec "$RB/usr/bin/rpmbuild" --define "__os_install_post %{nil}" "$@"
