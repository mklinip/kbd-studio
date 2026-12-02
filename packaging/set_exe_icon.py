#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
set_exe_icon.py — 纯 Python 给 Windows PE 替换主图标
====================================================
不依赖 Wine / rcedit，直接遍历 .rsrc 中的 RT_GROUP_ICON 与 RT_ICON，
把第一个图标组的各个尺寸替换为指定 ICO 中的图像。

用法:
    python3 set_exe_icon.py INPUT.exe OUTPUT.exe assets/icon.ico
"""

from __future__ import annotations

import struct
import sys


def parse_ico(path):
    """返回 [(w,h,bitcount,data)]"""
    raw = open(path, 'rb').read()
    _, typ, count = struct.unpack_from('<HHH', raw, 0)
    if typ != 1:
        raise ValueError('不是 ICO 文件')
    entries = []
    off = 6
    for _ in range(count):
        w, h, ncolors, res, planes, bpp, size, offset = struct.unpack_from('<BBBBHHII', raw, off)
        off += 16
        data = raw[offset:offset + size]
        entries.append({
            'w': w or 256, 'h': h or 256, 'bpp': bpp,
            'size': size, 'data': data,
        })
    return entries


def find_section(d, name):
    pe = struct.unpack_from('<I', d, 0x3c)[0]
    nsec = struct.unpack_from('<H', d, pe + 6)[0]
    opt = struct.unpack_from('<H', d, pe + 20)[0]
    base = pe + 24 + opt
    for i in range(nsec):
        o = base + i * 40
        sname = d[o:o + 8].rstrip(b'\0').decode(errors='ignore')
        if sname == name:
            vsize, vaddr, rsize, raddr = struct.unpack_from('<IIII', d, o + 8)
            return {'hdr': o, 'vsize': vsize, 'vaddr': vaddr,
                    'rsize': rsize, 'raddr': raddr}
    return None


def rva_to_off(sec, rva):
    return rva - sec['vaddr'] + sec['raddr']


def walk_dir(blob, base, off, depth=0, path=()):
    """遍历资源目录，产出 (path, entry_offset, is_dir, name_or_id, data_entry_off)"""
    out = []
    count = struct.unpack_from('<HH', blob, base + off + 12)
    named, ids = count
    total = named + ids
    for i in range(total):
        eo = base + off + 16 + i * 8
        name, off2 = struct.unpack_from('<II', blob, eo)
        if name & 0x80000000:
            name = ('named', name & 0x7fffffff)
        if off2 & 0x80000000:
            out.extend(walk_dir(blob, base, off2 & 0x7fffffff, depth + 1,
                                path + (name,)))
        else:
            out.append((path + (name,), eo, False, name, off2))
    return out


def build_group_icon(entries, base_id=None):
    """构造 RT_GROUP_ICON 数据（ICONDIR + GRPICONDIRENTRY*）"""
    n = len(entries)
    out = struct.pack('<HHH', 0, 1, n)
    for idx, e in enumerate(entries):
        wid = e['w'] if e['w'] < 256 else 0
        hei = e['h'] if e['h'] < 256 else 0
        out += struct.pack('<BBBBHHIH', wid, hei, 0, 0, 1, e['bpp'],
                           e['size'], (base_id or 1) + idx)
    return out


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        return 1
    inp, outp, icopath = sys.argv[1], sys.argv[2], sys.argv[3]

    ico = parse_ico(icopath)
    # 只保留 <=256 的尺寸，并挑选常见的几个
    ico = [e for e in ico if e['w'] <= 256] or ico
    print(f'[ico] {len(ico)} 个尺寸: ' +
          ', '.join(f"{e['w']}x{e['h']}/{e['bpp']}bpp" for e in ico))

    d = bytearray(open(inp, 'rb').read())
    sec = find_section(d, '.rsrc')
    if not sec:
        print('[err] 找不到 .rsrc')
        return 2

    rs_off = sec['raddr']
    rs_size = sec['rsize']
    blob = bytes(d[rs_off:rs_off + rs_size])

    entries = walk_dir(blob, 0, 0)
    # 找 RT_GROUP_ICON (=14) 的第一组
    groups = [e for e in entries if e[0] and e[0][0] == 14]
    if not groups:
        print('[err] 找不到 RT_GROUP_ICON')
        return 3
    gp = groups[0]
    gpath = gp[0]
    print(f'[rsrc] icon group path={gpath}')

    # 该组下的所有 RT_ICON (=3) 项
    icons = [e for e in entries if e[0] and e[0][0] == 3
             and e[0][2] == gpath[2]]
    print(f'[rsrc] 关联 RT_ICON 数量: {len(icons)}')
    if not icons:
        return 4

    # 逐个替换 RT_ICON 的数据（就地覆盖，长度不够则截断/补零）
    replaced = 0
    for i, ic in enumerate(icons):
        if i >= len(ico):
            break
        _, eo, _, name, data_off = ic
        # data_off 指向 IMAGE_RESOURCE_DATA_ENTRY (相对 rs 目录起点)
        de = data_off
        rva, size, cp, res = struct.unpack_from('<IIII', blob, de)
        file_off = rs_off + (rva - sec['vaddr'])
        newdata = ico[i]['data']
        old_size = size
        if len(newdata) > old_size:
            print(f'  [warn] 尺寸 {i} 新数据更大 ({len(newdata)} > {old_size})，跳过')
            continue
        d[file_off:file_off + old_size] = newdata + b'\0' * (old_size - len(newdata))
        # 更新 data entry 的 size
        struct.pack_into('<I', d, rs_off + de + 4, len(newdata))
        replaced += 1

    # 重写 RT_GROUP_ICON
    _, geo, _, gname, gdata_off = gp
    rva, size, cp, res = struct.unpack_from('<IIII', blob, gdata_off)
    gfile_off = rs_off + (rva - sec['vaddr'])
    grp = build_group_icon(ico[:len(icons)], base_id=1)
    if len(grp) <= size:
        d[gfile_off:gfile_off + size] = grp + b'\0' * (size - len(grp))
        struct.pack_into('<I', d, rs_off + gdata_off + 4, len(grp))
        print(f'[group] 重写 group icon ({len(grp)} 字节)')
    else:
        print(f'  [warn] group 数据更大，跳过重写')

    open(outp, 'wb').write(bytes(d))
    print(f'[done] {replaced} 个图标已替换 → {outp}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
