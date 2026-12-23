# -*- coding: utf-8 -*-
"""Generate the AtkkPing HeroUI app icon (gradient squircle + signal pulse)."""
from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
ASSETS.mkdir(exist_ok=True)
S = 1024


def make_base():
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    # Diagonal blue -> azure -> cyan gradient
    t = np.clip((xx * 0.55 + yy * 0.75) / (S * 1.20), 0, 1)
    t = t * t * (3 - 2 * t)
    c0 = np.array([18, 74, 224], dtype=np.float32)   # royal blue
    c1 = np.array([14, 165, 255], dtype=np.float32)  # azure
    c2 = np.array([0, 214, 234], dtype=np.float32)   # cyan
    mid = np.clip(t * 2, 0, 1)[..., None]
    end = np.clip(t * 2 - 1, 0, 1)[..., None]
    col = (c0 * (1 - mid) + c1 * mid) * (1 - end) + (c1 * (1 - end) + c2 * end) * end
    # Soft top-left highlight (glossy depth)
    d1 = ((xx - 250) ** 2 + (yy - 170) ** 2) / (2 * 420.0 ** 2)
    col += np.exp(-d1)[..., None] * np.array([150, 190, 255], dtype=np.float32) * 0.30
    # Teal glow bottom-right
    d2 = ((xx - 850) ** 2 + (yy - 860) ** 2) / (2 * 380.0 ** 2)
    col += np.exp(-d2)[..., None] * np.array([0, 255, 240], dtype=np.float32) * 0.20
    # Subtle bottom vignette
    col -= (np.clip((yy - 620) / 420.0, 0, 1) ** 1.5)[..., None] * np.array([0, 25, 70], dtype=np.float32) * 0.25
    col = np.clip(col, 0, 255).astype(np.uint8)
    rgba = np.dstack([col, np.full((S, S), 255, dtype=np.uint8)])
    img = Image.fromarray(rgba, "RGBA")

    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((22, 22, S - 22, S - 22), radius=232, fill=255)
    img.putalpha(mask)
    return img


def rounded_line(layer, pts, width, fill):
    d = ImageDraw.Draw(layer)
    d.line(pts, fill=fill, width=width, joint="curve")
    r = width / 2.0
    for (x, y) in pts:
        d.ellipse((x - r, y - r, x + r, y + r), fill=fill)


base = make_base()

# ---- Decorative radar rings (faint, upper-right) ----
deco = Image.new("RGBA", (S, S), (0, 0, 0, 0))
dd = ImageDraw.Draw(deco)
cx, cy = 790, 290
for radius, alpha, w in ((150, 46, 14), (238, 34, 12), (326, 24, 10)):
    dd.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=(255, 255, 255, alpha), width=w)
# Sweep highlight wedge
wedge = Image.new("RGBA", (S, S), (0, 0, 0, 0))
wd = ImageDraw.Draw(wedge)
wd.pieslice((cx - 326, cy - 326, cx + 326, cy + 326), start=-62, end=-22, fill=(255, 255, 255, 30))
wedge = wedge.filter(ImageFilter.GaussianBlur(2))
deco = Image.alpha_composite(deco, wedge)
# Mask deco inside squircle
deco.putalpha(Image.composite(deco.getchannel("A"), Image.new("L", (S, S), 0), base.getchannel("A")))
base = Image.alpha_composite(base, deco)

# ---- Signal pulse ----
pulse = [(158, 548), (332, 548), (418, 368), (522, 704), (614, 404), (692, 548), (842, 548)]

shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
rounded_line(shadow, [(x, y + 20) for x, y in pulse], 84, (0, 26, 84, 120))
shadow = shadow.filter(ImageFilter.GaussianBlur(18))
# keep shadow inside icon
shadow.putalpha(Image.composite(shadow.getchannel("A"), Image.new("L", (S, S), 0), base.getchannel("A")))
base = Image.alpha_composite(base, shadow)

glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
rounded_line(glow, pulse, 108, (173, 244, 255, 70))
glow = glow.filter(ImageFilter.GaussianBlur(16))
base = Image.alpha_composite(base, glow)

front = Image.new("RGBA", (S, S), (0, 0, 0, 0))
rounded_line(front, pulse, 76, (255, 255, 255, 255))
# destination packet: bright core + translucent halo
d = ImageDraw.Draw(front)
d.ellipse((842 - 112, 548 - 112, 842 + 112, 548 + 112), outline=(255, 255, 255, 125), width=16)
d.ellipse((842 - 62, 548 - 62, 842 + 62, 548 + 62), fill=(255, 255, 255, 255))
# source dot accent
d.ellipse((158 - 82, 548 - 82, 158 + 82, 548 + 82), outline=(255, 255, 255, 120), width=16)
base = Image.alpha_composite(base, front)

# ---- Inner glass rim ----
rim = Image.new("RGBA", (S, S), (0, 0, 0, 0))
rd = ImageDraw.Draw(rim)
rd.rounded_rectangle((34, 34, S - 34, S - 34), radius=222, outline=(255, 255, 255, 70), width=7)
rd.arc((62, 62, S - 62, S - 62), start=200, end=300, fill=(255, 255, 255, 120), width=10)
base = Image.alpha_composite(base, rim)

# ---- Export ----
master = base.resize((512, 512), Image.LANCZOS)
master.save(ASSETS / "icon.png")
base.resize((256, 256), Image.LANCZOS).save(ASSETS / "icon-256.png")
sizes = [(256, 256), (128, 128), (96, 96), (64, 64), (48, 48), (40, 40), (32, 32), (24, 24), (20, 20), (16, 16)]
base.save(ASSETS / "icon.ico", format="ICO", sizes=sizes)
# Preview on light/dark rounded tiles for quick visual inspection
prev = Image.new("RGBA", (880, 360), (244, 247, 252, 255))
for i, sz in enumerate((256, 128, 64, 48, 32, 16)):
    ic = base.resize((sz, sz), Image.LANCZOS)
    x = 40 + sum((256, 128, 64, 48, 32, 16)[:i]) + i * 24
    prev.alpha_composite(ic, (x, 52 + (256 - sz) // 2))
prev.save(ROOT / "docs" / "icon-preview.png")
print("icon generated", (ASSETS / "icon.ico").stat().st_size)
