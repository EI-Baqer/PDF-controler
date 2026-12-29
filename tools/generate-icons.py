#!/usr/bin/env python3
"""
يولّد أيقونات التطبيق PNG (192 و 512 و 180) مطابقة تماماً لتصميم assets/icon.svg
(النموذج B: الدفتر الحلقي الصناعي V5 — البوب العصري)
بدون أي مكتبات خارجية (مكتبة بايثون القياسية فقط مع تنعيم Anti-Aliasing 2x2).

التشغيل من جذر المشروع:
    python tools/generate-icons.py
"""
import math
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
SIZES = {"icon-192.png": 192, "icon-512.png": 512, "apple-touch-icon.png": 180}


def hex_rgb(h):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


BG = hex_rgb("#3870FF")
INK = hex_rgb("#141414")
WHITE = hex_rgb("#FFFFFF")
LIME = hex_rgb("#D4FF33")
PINK = hex_rgb("#FF90E8")
PLUM = hex_rgb("#262130")
MINT = hex_rgb("#34E8C0")

SPARK = [
    (254, 158), (260, 174), (276, 180), (260, 186),
    (254, 202), (248, 186), (232, 180), (248, 174),
]


def in_rrect(x, y, x0, y0, w, h, r):
    if x < x0 or x > x0 + w or y < y0 or y > y0 + h:
        return False
    rx = max(x0 + r - x, 0.0, x - (x0 + w - r))
    ry = max(y0 + r - y, 0.0, y - (y0 + h - r))
    return (rx * rx + ry * ry) <= r * r


def in_poly(x, y, pts):
    inside = False
    n = len(pts)
    j = n - 1
    for i in range(n):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def sample(x, y):
    """يحسب لون البكسل عند الإحداثي (x, y) ضمن مساحة 512x512."""
    c = BG
    # ظل صلب
    if in_rrect(x, y, 150, 126, 246, 286, 22):
        c = INK
    # جسم الدفتر (حدود + أبيض)
    if in_rrect(x, y, 121, 97, 264, 304, 31):
        c = INK
    if in_rrect(x, y, 139, 115, 228, 268, 13):
        c = WHITE
    # العمود الجانبي الليموني
    if x <= 205 and in_rrect(x, y, 121, 97, 264, 304, 31):
        c = INK
    if x <= 187 and in_rrect(x, y, 139, 115, 228, 268, 13):
        c = LIME
    # الحلقات الميكانيكية الثلاث
    for ry in (152, 236, 320):
        if in_rrect(x, y, 91, ry - 7, 80, 42, 21):
            c = INK
        if in_rrect(x, y, 105, ry + 7, 52, 14, 7):
            c = PINK
    # شاشة العنوان الصناعية
    if in_rrect(x, y, 214, 134, 140, 96, 18):
        c = INK
    if in_rrect(x, y, 226, 146, 116, 72, 6):
        c = PLUM
        if in_poly(x, y, SPARK):
            c = LIME
        elif in_rrect(x, y, 288, 164, 42, 12, 4):
            c = MINT
        elif in_rrect(x, y, 288, 186, 32, 12, 4):
            c = PINK
    # سطور الدراسة
    if in_rrect(x, y, 222, 254, 124, 18, 6) or in_rrect(x, y, 222, 290, 88, 18, 6):
        c = INK
    # شارة الحالة النعناعية
    if in_rrect(x, y, 217, 323, 78, 40, 13):
        c = INK
    if in_rrect(x, y, 227, 333, 58, 20, 3):
        c = MINT
    return c


def render(size):
    """يرسم الأيقونة بدقة size×size مع تنعيم 2×2 ويعيد بايتات RGB."""
    step = 512.0 / size
    offsets = (0.25, 0.75)
    rows = []
    for py in range(size):
        row = bytearray(size * 3)
        y0 = py * step
        for px in range(size):
            x0 = px * step
            r = g = b = 0
            for oy in offsets:
                sy = y0 + oy * step
                for ox in offsets:
                    sr, sg, sb = sample(x0 + ox * step, sy)
                    r += sr
                    g += sg
                    b += sb
            idx = px * 3
            row[idx] = r >> 2
            row[idx + 1] = g >> 2
            row[idx + 2] = b >> 2
        rows.append(row)
    return rows


def write_png(path, size, rows):
    raw = b"".join(b"\x00" + bytes(r) for r in rows)

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for name, size in SIZES.items():
        path = os.path.join(OUT_DIR, name)
        write_png(path, size, render(size))
        print("تم إنشاء", os.path.relpath(path), f"({size}x{size})")


if __name__ == "__main__":
    main()
