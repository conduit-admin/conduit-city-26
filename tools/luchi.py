"""Фон сайта: лучи из правого верхнего угла. Пишет assets/luchi.svg.

Лучи сходятся в точку чуть за углом листа: у источника золотые, дальше
платиновые и к краю гаснут. Толстый и тонкий чередуются, как на обоях,
с которых рисунок взят. Запуск: python tools/luchi.py
"""
import math
import pathlib

SIZE = 1600
OX, OY = SIZE + 24, -24          # точка схода — за углом, сам узел не виден
RAYS = 25
LENGTH = 1900

lines = []
for i in range(RAYS):
    a = math.radians(-4 + i * 98 / (RAYS - 1))      # от «влево» до «вниз»
    x2 = OX - math.cos(a) * LENGTH
    y2 = OY + math.sin(a) * LENGTH
    w = 1.7 if i % 2 == 0 else 0.9
    lines.append(
        f'<line x1="{OX}" y1="{OY}" x2="{x2:.1f}" y2="{y2:.1f}" stroke-width="{w}"/>'
    )

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}" width="{SIZE}" height="{SIZE}">
<defs>
<radialGradient id="ray" gradientUnits="userSpaceOnUse" cx="{OX}" cy="{OY}" r="1500">
<stop offset="0" stop-color="#EDAE23"/>
<stop offset=".16" stop-color="#F6C552"/>
<stop offset=".34" stop-color="#E3D3AE"/>
<stop offset=".55" stop-color="#D5D8DE"/>
<stop offset="1" stop-color="#D5D8DE" stop-opacity="0"/>
</radialGradient>
<radialGradient id="halo" gradientUnits="userSpaceOnUse" cx="{OX}" cy="{OY}" r="560">
<stop offset="0" stop-color="#FDD17A" stop-opacity=".62"/>
<stop offset=".45" stop-color="#FDD17A" stop-opacity=".2"/>
<stop offset="1" stop-color="#FDD17A" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="{SIZE}" height="{SIZE}" fill="url(#halo)"/>
<g stroke="url(#ray)" fill="none">
{chr(10).join(lines)}
</g>
</svg>
'''

out = pathlib.Path(__file__).resolve().parent.parent / "assets" / "luchi.svg"
out.write_text(svg, encoding="utf-8")
print(out, len(svg))
