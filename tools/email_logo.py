"""Genera site/email-logo.png: el logotipo de Planika (icono + «Planika» con el degradado de la web) para la firma de
los correos. Los programas de correo no muestran SVG, por eso es PNG (a doble resolución: se muestra a 220×56).
Uso: pip install cairosvg pillow && python3 tools/email_logo.py"""
import io
import os

import cairosvg
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 2                      # doble resolución
W, H = 220 * S, 56 * S
INK = (26, 16, 51, 255)
RAINBOW = [(255, 61, 129), (255, 159, 28), (46, 196, 182), (123, 92, 255)]  # --rainbow de styles.css
FONT = "/usr/share/fonts/opentype/inter/Inter-Black.otf"


def gradient(w, h):
    g = Image.new("RGBA", (w, h))
    px = g.load()
    for x in range(w):
        t = x / max(1, w - 1) * (len(RAINBOW) - 1)
        i = min(int(t), len(RAINBOW) - 2)
        f = t - i
        c = tuple(round(RAINBOW[i][k] + (RAINBOW[i + 1][k] - RAINBOW[i][k]) * f) for k in range(3)) + (255,)
        for y in range(h):
            px[x, y] = c
    return g


def main():
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    size = 48 * S
    icon = Image.open(io.BytesIO(cairosvg.svg2png(url=os.path.join(ROOT, "site", "icon.svg"), output_width=size, output_height=size))).convert("RGBA")
    shadow = Image.new("RGBA", icon.size, INK)
    shadow.putalpha(icon.getchannel("A"))
    y0 = (H - size) // 2 - S
    out.alpha_composite(shadow, (3 * S, y0 + 3 * S))   # sombra como .logo de la web
    out.alpha_composite(icon, (0, y0))
    font = ImageFont.truetype(FONT, 38 * S)
    text = "Planika"
    l, t, r, b = font.getbbox(text)
    mask = Image.new("L", (r - l, b - t), 0)
    ImageDraw.Draw(mask).text((-l, -t), text, font=font, fill=255)
    word = gradient(r - l, b - t)
    word.putalpha(mask)
    out.alpha_composite(word, (size + 12 * S, (H - (b - t)) // 2))
    out.save(os.path.join(ROOT, "site", "email-logo.png"), optimize=True)
    print("site/email-logo.png", out.size)


if __name__ == "__main__":
    main()
