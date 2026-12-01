#!/usr/bin/env python3
"""Draw simple PNG icons without third-party libraries."""

import math
import struct
import zlib
from pathlib import Path


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, size: int) -> None:
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            nx = x / (size - 1)
            ny = y / (size - 1)
            margin = 0.06
            if nx < margin or ny < margin or nx > 1 - margin or ny > 1 - margin:
                r, g, b = 28, 25, 21
            else:
                r, g, b = 28, 25, 21
            cx, cy = 0.50, 0.56
            dx = (nx - cx) / 0.34
            dy = (ny - cy) / 0.34
            dist = math.hypot(dx, dy)
            if 0.78 < dist < 0.98 and ny < 0.62:
                r, g, b = 228, 255, 106
            if abs(ny - 0.72) < 0.015 and abs(nx - 0.5) < 0.18:
                r, g, b = 247, 243, 234
            raw.extend((r, g, b, 255))
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)


def main() -> None:
    root = Path(__file__).resolve().parents[1] / "public" / "icons"
    root.mkdir(parents=True, exist_ok=True)
    write_png(root / "icon-192.png", 192)
    write_png(root / "icon-512.png", 512)


if __name__ == "__main__":
    main()
