# 架空の本文で、断裁線と独立した付箋を比べる。
import sys
from pathlib import Path

import pymupdf as pdf

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)


def page():
    d = pdf.open()
    p = d.new_page(width=360, height=240)
    for j, text in enumerate((
        'Fictional Coral Archive', 'Inventory reference for sample production',
        'Northern shelf has a printed guide', 'Eastern shelf holds a bright lantern',
        'Each sample is reserved for this trial',
    )):
        p.insert_text((24, 36 + j * 20), text, fontsize=11)
    return d, p


for mode, x in [('trim', 274), ('outside', 301)]:
    for revision, word in [('old', 'SAFE'), ('new', 'WRNG')]:
        d, p = page()
        p.set_trimbox(pdf.Rect(12, 12, 280, 220))
        p.insert_text((x, 155), word, fontsize=12)
        d.save(out / f'{mode}-{revision}.pdf')

for mode in ('overlap', 'apart', 'plain'):
    d, p = page()
    if mode != 'plain':
        a = p.add_highlight_annot(p.search_for('Northern'))
        a.set_info(content='Review north heading')
        a.update()
        a = p.add_text_annot((29, 72) if mode == 'overlap' else (315, 165), 'Independent instruction: add one footer')
        a.update()
    d.save(out / f'sticky-{mode}.pdf')

for mode in ('original', 'same', 'color', 'size'):
    d, p = page()
    box = pdf.Rect(18, 130, 110, 168) if mode == 'size' else pdf.Rect(28, 140, 100, 158)
    a = p.add_rect_annot(box)
    a.set_colors(stroke=(0, 0, 1) if mode == 'color' else (1, 0, 0))
    a.update()
    d.save(out / f'square-{mode}.pdf')
