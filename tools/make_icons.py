#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成同频 SameWave 的扩展图标。

设计：纸色（#FAF8F3）圆角底 + 深青（#0F6B5F）波纹 + 暖黄（#FFD194 / #C48A28）小点。
输出 extension/icons/icon16.png、icon48.png、icon128.png。

只依赖系统 python3 的 Pillow（已在 11.x 上验证）；不访问网络。
"""

import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw

PAPER = (250, 248, 243, 255)
PAPER_EDGE = (231, 226, 216, 255)
TEAL = (15, 107, 95, 255)
TEAL_MID = (15, 107, 95, 175)
TEAL_LIGHT = (15, 107, 95, 105)
WARM = (255, 209, 148, 255)
WARM_DEEP = (196, 138, 40, 255)

SIZES = (16, 48, 128)
SUPERSAMPLE = 8


def draw_wave(draw, canvas, y_ratio, amplitude_ratio, color, thickness_ratio, phase=0.0):
    """在圆角底上画一条正弦波纹。所有尺寸都相对画布，保证三档图标比例一致。"""
    y0 = canvas * y_ratio
    amplitude = canvas * amplitude_ratio
    thickness = max(1, int(round(canvas * thickness_ratio)))
    points = []
    steps = 160
    for index in range(steps + 1):
        progress = index / steps
        x = progress * canvas
        y = y0 + amplitude * math.sin(progress * math.pi * 2 + phase)
        points.append((x, y))
    draw.line(points, fill=color, width=thickness, joint="curve")


def render(size):
    canvas = size * SUPERSAMPLE
    image = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    # 1) 纸色圆角底，边缘用细线收一下，缩到 16px 时不糊
    radius = int(canvas * 0.22)
    edge = max(1, int(round(canvas * 0.012)))
    draw.rounded_rectangle(
        [0, 0, canvas - 1, canvas - 1],
        radius=radius,
        fill=PAPER,
        outline=PAPER_EDGE,
        width=edge,
    )

    # 2) 三条深浅不一的深青波纹：像一行被读过的句子
    draw_wave(draw, canvas, 0.42, 0.045, TEAL, 0.058, phase=0.0)
    draw_wave(draw, canvas, 0.56, 0.040, TEAL_MID, 0.050, phase=0.9)
    draw_wave(draw, canvas, 0.70, 0.034, TEAL_LIGHT, 0.044, phase=1.8)

    # 3) 右上角暖黄小点：一点点温度，不刺眼
    dot_x = canvas * 0.735
    dot_y = canvas * 0.285
    dot_r = canvas * 0.085
    draw.ellipse(
        [dot_x - dot_r, dot_y - dot_r, dot_x + dot_r, dot_y + dot_r],
        fill=WARM,
        outline=WARM_DEEP,
        width=max(1, int(round(canvas * 0.012))),
    )

    return image.resize((size, size), Image.LANCZOS)


def main():
    root = Path(__file__).resolve().parent.parent
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "extension" / "icons"
    out_dir.mkdir(parents=True, exist_ok=True)

    for size in SIZES:
        icon = render(size)
        target = out_dir / ("icon%d.png" % size)
        icon.save(target, "PNG")
        print("已生成 %s（%dx%d，%d bytes）" % (target, size, size, target.stat().st_size))

    return 0


if __name__ == "__main__":
    sys.exit(main())
