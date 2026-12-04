"""Шрифт цифр: вырезает из Manrope одни цифры и пишет assets/fonts/.

Сайту нужны только десять знаков, поэтому вместо целого шрифта (165 КБ)
лежит один файл в пару килобайт. Шрифт вариативный: ось веса остаётся,
одного файла хватает на все начертания. Исходник — Manrope[wght].ttf из
github.com/google/fonts, папка ofl/manrope; лицензия SIL OFL 1.1,
вкладывать его в сайт можно. Нужны fonttools и brotli.
Запуск: python tools/digits_font.py <путь к Manrope[wght].ttf>
"""
import pathlib
import sys

from fontTools import subset

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parent.parent / "assets" / "fonts" / "manrope-digits.woff2"

subset.main([
    str(SRC),
    "--unicodes=U+0030-0039",
    "--flavor=woff2",
    "--layout-features=tnum",
    "--no-hinting",
    f"--output-file={OUT}",
])
print(OUT.name, OUT.stat().st_size)
