"""架空の初校・再校と、初校に朱を入れてスキャンしたPDFを作る。"""
from io import BytesIO
from pathlib import Path
import random

import pymupdf as pdf
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'testdata/wide-scan'
RED = (0.77, 0.07, 0.10)
rng = random.Random(10)
FONT = '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'
words = '結晶 石英 琥珀 針葉 樹皮 砂粒 雲片 霜柱 葉脈 地層 岩肌 砂丘'.split()
rows = ['・'.join(rng.sample(words, 8)) + '。' for _ in range(27)]


def proof(revised=False):
    doc = pdf.open()
    p = doc.new_page(width=595, height=842)
    p.insert_font(fontname='IPA', fontfile=FONT)
    p.insert_text((64, 62), '架空標本の観察記録', fontname='IPA', fontsize=24)
    for i, row in enumerate(rows):
        y = 100 + 24 * i
        if any(abs(y - target) < 19 for target in (190, 430)):
            continue
        p.insert_text((64, y), row, fontname='IPA', fontsize=14)
    for (x, y), label, before, after in [
        ((64, 190), '出発の時刻', '14:30', '14:50'),
        ((64, 430), '帰着の時刻', '18:45', '18:25'),
        ((64, 766), '石英の標本数', '424', '425'),
        ((64, 794), '標本の合計', '629', '630'),
    ]:
        p.insert_text((x, y), label, fontname='IPA', fontsize=15)
        p.insert_text((210, y), after if revised else before, fontname='IPA', fontsize=17)
    doc.subset_fonts()
    return doc


def sheet(name, dims, scale, angle, shear=0):
    w, h = dims
    x, y = (w - 595 * scale) / 2, (h - 842 * scale) / 2
    doc = pdf.open()
    p = doc.new_page(width=w, height=h)
    p.draw_rect(p.rect, fill=(0.98, 0.97, 0.94), color=None)
    p.show_pdf_page(pdf.Rect(x, y, w - x, h - y), initial, 0)
    for xx, dx in [(x, -1), (w - x, 1)]:
        for yy, dy in [(y, -1), (h - y, 1)]:
            p.draw_line((xx + dx * 4, yy), (xx + dx * 19, yy), width=.55)
            p.draw_line((xx, yy + dy * 4), (xx, yy + dy * 18), width=.55)
    for yy, dy in [(y, -1), (h - y, 1)]:
        p.draw_line((w / 2, yy + dy * 4), (w / 2, yy + dy * 18), width=.55)
        p.draw_line((w / 2 - 8, yy + dy * 11), (w / 2 + 8, yy + dy * 11), width=.55)
    p.insert_text((x + 15, y - 10), 'Specimen / Proof C / Dispatch pending / Leaf 1', fontsize=10)
    def line(pts):
        p.draw_polyline(pts, color=RED, width=1.65, lineCap=1, lineJoin=1)
    # The leader runs above the baseline of the label and ends on the struck digit.
    yy = y + 185 * scale
    line([(x - 14, yy - 20), (x + 188 * scale, yy - 20), (x + 236 * scale, yy)])
    line([(x + 229 * scale, yy), (x + 252 * scale, yy)])
    p.insert_text((max(3, x - 55), yy - 19), '14:50', fontsize=12, color=RED, rotate=0)
    yy = y + 425 * scale
    line([(x + 230 * scale, yy), (x + 251 * scale, yy)])
    # Independent circled count. The marks do not enter the finished page.
    cx, cy = w - 27, max(17, y - 28)
    p.draw_oval(pdf.Rect(cx - 10, cy - 10, cx + 10, cy + 10), color=RED, width=1.6)
    line([(cx - 3, cy - 2), (cx + 3, cy - 5), (cx + 4, cy), (cx - 3, cy + 5), (cx + 5, cy + 5)])
    rasterize(doc, name, angle, shear)


def rasterize(doc, name, angle=0, shear=0):
    page = doc[0]
    pix = page.get_pixmap(matrix=pdf.Matrix(2.5, 2.5))
    im = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    paper = (250, 247, 240)
    if shear:
        im = im.transform(im.size, Image.Transform.AFFINE, (1, shear, -shear * im.height / 2, 0, 1, 0),
                          resample=Image.Resampling.BICUBIC, fillcolor=paper)
    im = im.rotate(angle, resample=Image.Resampling.BICUBIC, fillcolor=paper)
    channel = np.asarray(im).astype(np.int16)
    noise = np.random.default_rng(37).integers(-3, 4, (*channel.shape[:2], 1), dtype=np.int16)
    im = Image.fromarray(np.clip(channel + noise, 0, 255).astype(np.uint8))
    data = BytesIO()
    im.save(data, format='JPEG', quality=87)
    out = pdf.open()
    target = out.new_page(width=page.rect.width, height=page.rect.height)
    target.insert_image(target.rect, stream=data.getvalue(), keep_proportion=False)
    out.save(OUT / (name + '.pdf'))


OUT.mkdir(parents=True, exist_ok=True)
initial = proof()
initial.save(OUT / 'initial.pdf', deflate=True)
proof(True).save(OUT / 'revised.pdf', deflate=True)
sheet('a3', (842, 1191), 1, 0.25)
sheet('b4', (729, 1032), 1, 0)
sheet('a4-90', (595, 842), .9, 0)
sheet('a3-rotated', (842, 1191), 1, 1.15, .003)
sheet('a3-enlarged', (842, 1191), 1.10, 0)
unmatched = pdf.open()
unmatched.new_page(width=842, height=1191).insert_text((240, 275), 'Unmatched specimen')
rasterize(unmatched, 'unmatched')

partial = pdf.open()
partial.new_page(width=842, height=1191).show_pdf_page(pdf.Rect(420, 160, 1015, 1002), initial, 0)
rasterize(partial, 'partial')

trimmed = pdf.open()
sheet_page = trimmed.new_page(width=675, height=942)
finish = pdf.Rect(40, 50, 635, 892)
sheet_page.show_pdf_page(finish, proof(True), 0)
sheet_page.set_trimbox(finish)
sheet_page.insert_text((55, 33), 'Revised production slug', fontsize=10)
trimmed.save(OUT / 'revised-trim.pdf', deflate=True)
