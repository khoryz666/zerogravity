import struct
import sys
from pathlib import Path


def parse_png_dimensions(png_bytes: bytes) -> tuple[int, int]:
    if png_bytes[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Not a valid PNG file")
    width, height = struct.unpack(">II", png_bytes[16:24])
    return width, height


def pngs_to_ico(png_paths: list[Path], ico_path: Path) -> None:
    images: list[tuple[int, int, bytes]] = []
    for p in png_paths:
        raw = p.read_bytes()
        w, h = parse_png_dimensions(raw)
        images.append((w, h, raw))

    count = len(images)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    entries = []
    payloads = []

    for w, h, raw in images:
        bw = 0 if w >= 256 else w
        bh = 0 if h >= 256 else h
        entries.append(
            struct.pack("<BBBBHHII", bw, bh, 0, 0, 1, 32, len(raw), offset)
        )
        payloads.append(raw)
        offset += len(raw)

    ico_path.parent.mkdir(parents=True, exist_ok=True)
    ico_path.write_bytes(header + b"".join(entries) + b"".join(payloads))


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python png2ico.py <output.ico> <input1.png> [input2.png ...]", file=sys.stderr)
        sys.exit(1)
    out = Path(sys.argv[1])
    inputs = [Path(p) for p in sys.argv[2:]]
    pngs_to_ico(inputs, out)
    print(f"Created multi-res ICO ({len(inputs)} sizes): {out}")
