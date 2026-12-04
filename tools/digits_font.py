"""Шрифт цифр: вырезает из JetBrains Mono одни цифры и пишет assets/fonts/.

Сайту нужны только десять знаков, поэтому вместо целого шрифта (270 КБ на
начертание) лежат четыре файла по паре килобайт. Исходник — TTF из поставки
IDE JetBrains; лицензия шрифта — SIL OFL 1.1, вкладывать его в сайт можно.
Нужны fonttools и brotli (есть в manim/.venv хранилища).
Запуск: python tools/digits_font.py <папка с JetBrainsMono-*.ttf>
"""
import pathlib
import sys

from fontTools import subset

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parent.parent / "assets" / "fonts"
WEIGHTS = {"Regular": 400, "Medium": 500, "SemiBold": 600, "Bold": 700}

for name, weight in WEIGHTS.items():
    out = OUT / f"jbmono-digits-{weight}.woff2"
    subset.main([
        str(SRC / f"JetBrainsMono-{name}.ttf"),
        "--unicodes=U+0030-0039",
        "--flavor=woff2",
        "--layout-features=",
        "--no-hinting",
        f"--output-file={out}",
    ])
    print(out.name, out.stat().st_size)
