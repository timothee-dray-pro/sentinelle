"""Assemble docs/demo/frames/*.png (written by `npm run screenshots`) into docs/demo/brute-force.gif."""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frames", type=Path, default=ROOT / "docs/demo/frames")
    parser.add_argument("--output", type=Path, default=ROOT / "docs/demo/brute-force.gif")
    parser.add_argument("--width", type=int, default=960)
    parser.add_argument("--delay", type=int, default=450, help="milliseconds per frame")
    args = parser.parse_args()

    paths = sorted(args.frames.glob("*.png"))
    if not paths:
        parser.error(f"no frame in {args.frames}")
    frames: list[Image.Image] = []
    for path in paths:
        with Image.open(path) as image:
            rgb = image.convert("RGB")
            height = round(rgb.height * args.width / rgb.width)
            resized = rgb.resize((args.width, height), Image.Resampling.LANCZOS)
            frames.append(resized.quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE))
    durations = [args.delay] * len(frames)
    durations[-1] = 2500
    args.output.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(args.output, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True, disposal=1)
    print(f"{args.output.relative_to(ROOT)}: {len(frames)} frames, {args.output.stat().st_size / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
