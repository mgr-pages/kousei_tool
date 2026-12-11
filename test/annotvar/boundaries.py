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

# 注釈付きの画像原稿。成果物だけ右側に白い余白を1.5pt足す対照を作る。
source, original = page()
picture = original.get_pixmap(matrix=pdf.Matrix(1.5, 1.5))
for mode, width in [('original', 360), ('same', 360), ('wider', 361.5)]:
    d = pdf.open()
    p = d.new_page(width=width, height=240)
    p.insert_image(pdf.Rect(0, 0, 360, 240), pixmap=picture)
    if mode == 'original':
        a = p.add_text_annot((280, 190), 'Check the event guide')
        a.update()
    d.save(out / f'picture-{mode}.pdf', deflate=True)

# 1.44×3.24pt の小さな縦画。解像度とアンチエイリアスの違いを画素列で模擬する。
# 塗り色を変更する対照は、同じ画素列を着色する版と、抽出できる6ptの文字で作る版。
for mode in ('raster-old', 'raster-resampled', 'raster-recolored', 'text-old', 'text-recolored'):
    original = mode.endswith('-old')
    d = pdf.open()
    height = 230 if original else 240
    p = d.new_page(width=310 if original else 320, height=height)
    if not original:
        p.set_trimbox(pdf.Rect(0, 0, 310, 230))
    for y, text in (
        (40, 'FIELD NOTES AND SAMPLE GUIDE'),
        (80, 'SAMPLE               REPORT               AND  EVENT'),
        (120, 'ORCHARD WALK IN SUMMER'),
        (160, 'KEEP THIS GUIDE FOR YOUR VISIT'),
    ):
        p.insert_text((30, y), text, fontsize=12)
    if mode.startswith('raster'):
        if mode == 'raster-resampled':
            row = bytes([100, 100, 100] * 8)
        elif mode == 'raster-recolored':
            row = bytes([210, 100, 100, 210, 0, 0, 210, 0, 0, 210, 100, 100])
        else:
            row = bytes([100, 100, 100, 0, 0, 0, 0, 0, 0, 100, 100, 100])
        glyph = pdf.Pixmap(pdf.csRGB, len(row) // 3, 9, row * 9, False)
        p.insert_image(pdf.Rect(90, 74.16, 91.44, 77.4), pixmap=glyph, keep_proportion=False)
    else:
        p.insert_text((90, 77.4), 'I', fontsize=6, color=(0, 0, 0) if original else (0.8, 0, 0))
    if original:
        p.add_text_annot((260, 180), 'Independent instruction')
    d.save(out / f'color-{mode}.pdf', deflate=True)
