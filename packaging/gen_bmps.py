#!/usr/bin/env python3
"""生成 NSIS 欢迎页 / 标题栏 BMP（纯 Python，无依赖）"""
import struct, sys, os

def gen_bmp(w, h, mode='welcome'):
    rows = []
    for y in range(h):
        row = bytearray()
        for x in range(w):
            t = (x / w * 0.6 + y / h * 0.4)
            if mode == 'welcome':
                r, g, b = int(18 + 42*t), int(30 + 40*t), int(70 + 90*t)
            else:
                r, g, b = int(24 + 30*t), int(32 + 35*t), int(60 + 70*t)
            dx, dy = (x - w*0.78)/(w*0.5), (y - h*0.62)/(h*0.5)
            d = (dx*dx + dy*dy) ** 0.5
            if d < 1:
                k = (1 - d)**2
                r = min(255, int(r + 110*k))
                g = min(255, int(g + 70*k))
                b = min(255, int(b + 150*k))
            row += bytes((b, g, r))
        pad = (4 - (w*3) % 4) % 4
        rows.append(bytes(row) + b'\0' * pad)
    pixel = b''.join(reversed(rows))
    hdr = struct.pack('<2sIHHI', b'BM', 14+40+len(pixel), 0, 0, 14+40)
    dib = struct.pack('<IiiHHIIiiII', 40, w, h, 1, 24, 0, len(pixel), 2835, 2835, 0, 0)
    return hdr + dib + pixel

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    open(os.path.join(out, 'welcome.bmp'), 'wb').write(gen_bmp(164, 314, 'welcome'))
    open(os.path.join(out, 'header.bmp'), 'wb').write(gen_bmp(150, 57, 'header'))
    print('BMP 已生成')
