"""Фон сайта: лучи из знака владельца. Пишет assets/luchi.svg.

Серые платиновые линии — того же цвета, что муар на остальных сайтах.
Расходятся во все стороны из центра рисунка; у самого знака проступают
постепенно, иначе там узел из полусотни линий, к краю гаснут; толстый
и тонкий чередуются. Центр рисунка страница ставит в центр знака.
Запуск: python tools/luchi.py
"""
import math
import pathlib

SIZE = 4400
C = SIZE / 2
RAYS = 48
R0 = 30            # под знаком линий нет: он их всё равно закрывает
R1 = SIZE / 2

lines = []
for i in range(RAYS):
    a = math.radians(3.75 + i * 360 / RAYS)
    w = 2.1 if i % 2 == 0 else 1.3
    lines.append(
        f'<line x1="{C + math.cos(a) * R0:.1f}" y1="{C + math.sin(a) * R0:.1f}" '
        f'x2="{C + math.cos(a) * R1:.1f}" y2="{C + math.sin(a) * R1:.1f}" stroke-width="{w}"/>'
    )

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}" width="{SIZE}" height="{SIZE}">
<defs>
<radialGradient id="ray" gradientUnits="userSpaceOnUse" cx="{C}" cy="{C}" r="{R1}">
<stop offset=".016" stop-color="#D5D8DE" stop-opacity="0"/>
<stop offset=".085" stop-color="#D5D8DE"/>
<stop offset=".7" stop-color="#D5D8DE" stop-opacity=".7"/>
<stop offset="1" stop-color="#D5D8DE" stop-opacity="0"/>
</radialGradient>
</defs>
<g stroke="url(#ray)" fill="none">
{chr(10).join(lines)}
</g>
</svg>
'''

out = pathlib.Path(__file__).resolve().parent.parent / "assets" / "luchi.svg"
out.write_text(svg, encoding="utf-8")
print(out, len(svg))
