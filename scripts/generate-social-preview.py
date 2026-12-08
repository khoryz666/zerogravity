"""Generate the 1280x640 GitHub Social Preview banner for Zerogravity."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "social-preview.png"
MARK_PATH = ROOT / "logos" / "png" / "mark" / "mark-512.png"

W, H = 1280, 640
BG = (10, 11, 18)           # #0a0b12 (matches logos/logo.svg)
CARD_BG = (17, 20, 31)      # #11141f
BORDER = (34, 42, 62)       # #222a3e
ACCENT = (46, 229, 157)     # #2ee59d
ACCENT_DIM = (22, 128, 92)
TEXT_PRIMARY = (244, 247, 252)
TEXT_MUTED = (152, 164, 186)


def load_font(candidates, size):
    for p in candidates:
        path = Path(p)
        if path.exists():
            return ImageFont.truetype(str(path), size)
    return ImageFont.load_default()


SANS_BOLD = [
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
]
SANS_REG = [
    r"C:\Windows\Fonts\segoeui.ttf",
    r"C:\Windows\Fonts\arial.ttf",
]
MONO_BOLD = [
    r"C:\Windows\Fonts\consolab.ttf",
    r"C:\Windows\Fonts\lucon.ttf",
]


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGBA", (W, H), BG + (255,))
    draw = ImageDraw.Draw(img)

    # Subtle dot/grid backdrop
    grid_color = (24, 28, 44, 140)
    for x in range(40, W, 48):
        draw.line([(x, 0), (x, H)], fill=grid_color, width=1)
    for y in range(40, H, 48):
        draw.line([(0, y), (W, y)], fill=grid_color, width=1)

    # Ambient emerald glow behind logo mark (top-left) and bottom-right
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse((-80, -80, 440, 440), fill=(32, 210, 145, 42))
    gdraw.ellipse((860, 260, 1420, 760), fill=(26, 175, 195, 36))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=90))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    # Subtle outer frame
    draw.rounded_rectangle(
        (28, 28, W - 28, H - 28),
        radius=28,
        outline=(42, 52, 76, 190),
        width=2,
    )

    # Top pill badge (auto-sized to text)
    f_badge = load_font(MONO_BOLD, 18)
    badge_text = "OPEN SOURCE  •  VSCODIUM  •  CLAUDE CODE & ANTIGRAVITY CLI"
    tb = draw.textbbox((0, 0), badge_text, font=f_badge)
    bx1, by1 = 84, 72
    bx2, by2 = bx1 + (tb[2] - tb[0]) + 40, by1 + 38
    draw.rounded_rectangle((bx1, by1, bx2, by2), radius=19, fill=(18, 34, 34, 230), outline=(46, 229, 157, 130), width=1)
    draw.text((bx1 + 20, by1 + 9), badge_text, font=f_badge, fill=ACCENT)

    # Official ZeroGravity mark
    if MARK_PATH.exists():
        mark = Image.open(MARK_PATH).convert("RGBA")
        mark.thumbnail((128, 128), Image.Resampling.LANCZOS)
        img.alpha_composite(mark, (82, 148))

    # Wordmark & tagline
    f_title = load_font(SANS_BOLD, 78)
    f_sub = load_font(SANS_REG, 27)
    draw.text((232, 154), "ZeroGravity", font=f_title, fill=TEXT_PRIMARY)
    draw.text(
        (234, 250),
        "Token-Minimal AI IDE with Zero-Token Local Pre-Processing",
        font=f_sub,
        fill=TEXT_MUTED,
    )

    # Divider line
    draw.line([(84, 326), (W - 84, 326)], fill=(38, 46, 68, 220), width=1)

    # 3 Benchmark KPI cards (real measured values from scripts/benchmark.mjs)
    cards = [
        ("-85.9%", "Composite 5-Turn Session", "27,740 → 3,902 tokens"),
        ("-98.7%", "Workspace Discovery", "62,483 → 800 tokens (61.7 ms)"),
        ("-94.2%", "Noisy Log Condensing", "9,920 → 573 tokens (3.1 ms)"),
    ]
    f_kpi = load_font(SANS_BOLD, 54)
    f_label = load_font(SANS_BOLD, 21)
    f_detail = load_font(MONO_BOLD, 16)

    card_w = 350
    card_h = 186
    gap = 31
    start_x = 84
    card_y = 362

    for idx, (metric, label, detail) in enumerate(cards):
        cx = start_x + idx * (card_w + gap)
        draw.rounded_rectangle(
            (cx, card_y, cx + card_w, card_y + card_h),
            radius=20,
            fill=CARD_BG + (245,),
            outline=BORDER + (255,),
            width=2,
        )
        # Top emerald accent bar
        draw.rounded_rectangle(
            (cx + 22, card_y + 18, cx + 78, card_y + 24),
            radius=3,
            fill=ACCENT + (255,),
        )
        draw.text((cx + 22, card_y + 34), metric, font=f_kpi, fill=ACCENT)
        draw.text((cx + 22, card_y + 108), label, font=f_label, fill=TEXT_PRIMARY)
        draw.text((cx + 22, card_y + 142), detail, font=f_detail, fill=TEXT_MUTED)

    # Footer URL
    f_footer = load_font(MONO_BOLD, 18)
    draw.text(
        (84, H - 64),
        "github.com/zishaan1911/zerogravity",
        font=f_footer,
        fill=(120, 134, 160),
    )
    right_footer = "v0.1.0  •  MIT License"
    rf_box = draw.textbbox((0, 0), right_footer, font=f_footer)
    draw.text(
        (W - 84 - (rf_box[2] - rf_box[0]), H - 64),
        right_footer,
        font=f_footer,
        fill=(120, 134, 160),
    )

    img.convert("RGB").save(OUT, "PNG", optimize=True)
    print(f"Generated {OUT} ({W}x{H})")


if __name__ == "__main__":
    main()
