#!/usr/bin/env python3
"""
يولّد أيقونات التطبيق PNG (192 و 512 و 180) بنفس تصميم assets/icon.svg
بدون أي مكتبات خارجية (مكتبة بايثون القياسية فقط).

التشغيل من جذر المشروع:
    python tools/generate-icons.py
"""
import os
import struct
import zlib

# (x1, y1, x2, y2, اللون) — بإحداثيات مساحة 512x512 — مطابقة تماماً لملف icon.svg
SHAPES = [
    (0, 0, 512, 512, "#FFDE00"),      # الخلفية
    (168, 128, 368, 408, "#000000"),  # الظل الصلب
    (144, 104, 344, 384, "#000000"),  # حدود الورقة
    (160, 120, 328, 368, "#FFFFFF"),  # الورقة
    (176, 136, 280, 184, "#000000"),  # حدود الترويسة
    (184, 144, 272, 176, "#FF5E5B"),  # الترويسة
    (176, 208, 312, 224, "#000000"),  # سطر 1
    (176, 244, 272, 260, "#000000"),  # سطر 2
    (176, 280, 296, 296, "#000000"),  # سطر 3
    (176, 312, 248, 352, "#000000"),  # حدود المربع النعناعي
    (184, 320, 240, 344, "#00F5D4"),  # المربع النعناعي
    (296, 88, 360, 152, "#000000"),   # حدود الملصق
    (304, 96, 352, 144, "#A855F7"),   # الملصق
]

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
SIZES = {"icon-192.png": 192, "icon-512.png": 512, "apple-touch-icon.png": 180}


def hex_to_rgb(h):
    h = h.lstrip("#")
    return bytes(int(h[i:i + 2], 16) for i in (0, 2, 4))


def render(size):
    """يرسم الأيقونة بدقة size×size ويعيد بايتات البكسلات (RGB)."""
    k = size / 512.0
    rows = [bytearray(hex_to_rgb(SHAPES[0][4]) * size) for _ in range(size)]
    for x1, y1, x2, y2, color in SHAPES[1:]:
        c = hex_to_rgb(color)
        px1, py1 = int(round(x1 * k)), int(round(y1 * k))
        px2, py2 = int(round(x2 * k)), int(round(y2 * k))
        span = c * max(0, px2 - px1)
        for y in range(py1, py2):
            rows[y][px1 * 3:px2 * 3] = span
    return rows


def write_png(path, size, rows):
    raw = b"".join(b"\x00" + bytes(r) for r in rows)  # فلتر 0 لكل سطر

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

