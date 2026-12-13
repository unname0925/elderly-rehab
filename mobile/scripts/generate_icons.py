"""Generate the PWA icons used by manifest.webmanifest.

Run from mobile/:
    py scripts/generate_icons.py

Pillow is already available in the course environment. The icons are simple
shapes, so no design tool or network access is required.
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "assets" / "icons"
SCALE = 4

GREEN = (15, 107, 92, 255)
CREAM = (245, 240, 230, 255)
CHAIR = (222, 212, 194, 255)
ORANGE = (184, 86, 30, 255)


def s(v: float) -> int:
    return int(round(v * SCALE))


def draw_icon(size: int, maskable: bool = False) -> Image.Image:
    # Always draw on a 512-unit canvas, then downsample. Coordinates below are
    # expressed in that 512-unit space so one design works at every size.
    img = Image.new("RGBA", (512 * SCALE, 512 * SCALE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    if maskable:
        d.rectangle([0, 0, 512 * SCALE, 512 * SCALE], fill=GREEN)
    else:
        d.rounded_rectangle([0, 0, 512 * SCALE, 512 * SCALE], radius=s(112), fill=GREEN)

    # Chair: seat, back, two legs.
    d.rounded_rectangle([s(128), s(326), s(336), s(350)], radius=s(10), fill=CHAIR)
    d.rounded_rectangle([s(128), s(206), s(152), s(340)], radius=s(10), fill=CHAIR)
    d.rounded_rectangle([s(150), s(346), s(168), s(430)], radius=s(8), fill=CHAIR)
    d.rounded_rectangle([s(300), s(346), s(318), s(430)], radius=s(8), fill=CHAIR)

    # Person: head, torso, thigh, shin, arm.
    d.ellipse([s(238), s(112), s(306), s(180)], fill=CREAM)
    d.line([(s(272), s(182)), (s(272), s(300))], fill=CREAM, width=s(34))
    d.line([(s(272), s(300)), (s(208), s(330))], fill=CREAM, width=s(30))
    d.line([(s(208), s(330)), (s(208), s(430))], fill=CREAM, width=s(30))
    d.line([(s(272), s(230)), (s(330), s(286))], fill=CREAM, width=s(22))

    # Up arrow: the direction of a successful stand.
    d.line([(s(382), s(372)), (s(382), s(258))], fill=ORANGE, width=s(24))
    d.polygon([(s(382), s(224)), (s(352), s(268)), (s(412), s(268))], fill=ORANGE)

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (192, 512):
        draw_icon(size).save(OUT / f"icon-{size}.png")
        draw_icon(size, maskable=True).save(OUT / f"icon-maskable-{size}.png")
    print(f"wrote icons to {OUT}")


if __name__ == "__main__":
    main()
