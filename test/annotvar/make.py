# 架空の観察会の案内に、PDFの注釈で直しを入れる。
import json
import sys
from pathlib import Path

import pymupdf as pdf
from PIL import Image
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

pdfmetrics.registerFont(TTFont('G', '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'))
W, H = 510, 590
lines = [
    ('観察会は、春に開きます。', '観察会は、夏に開きます。', '春', '「春」→「夏」に訂正', 'square', 'ok', 16),
    ('朝組　昼組', '星組　雲組', '朝組', '「朝組」→「星組」に訂正', 'thin', 'ok', 16),
    ('朝組　昼組', '星組　雲組', '昼組', '「昼組」→「雲組」に訂正', 'square', 'ok', 16),
    ('木陰、で集まる', '木陰で集まる', '、', '「、」トル', 'strikeout', 'ok', 32),
    ('持ち物は手帳です。', '持ち物は画板です。', '手帳', '「手帳」→「画板」に訂正', 'highlight', 'ok', 16),
    ('記録を残す。', '記録をあとで読み返し残す。', 'を', '（「を」のあとに）「あとで、読み返し」入レ（続けて）', 'caret', 'ng', 16),
    ('目印は青色です。', '目印は銀色です。', '青色', '「青色」→「銀色」に訂正', 'freetext', 'ok', 16),
    ('入口は坂の上。', '入口は橋の先。', '坂の上', '「坂の上」→「橋の先」に訂正', 'text', 'ok', 16),
]


def baseline(i):
    return 80 + (i - (i >= 2)) * 46


def draw(path, product, bleed, tiled):
    x, top = bleed
    y = 18 if top else 0
    c = canvas.Canvas(str(path), pagesize=(W + x + y, H + top + y))
    if product and x:
        c.setTrimBox((x, y, x + W, y + H))
        c.setBleedBox((x - 3, y - 3, x + W + 3, y + H + 3))
        c.setFont('G', 11)
        c.drawString(x, H + y + 20, '仕上り寸法　観察会　試刷り')
        for xx in (x, x + W):
            for yy in (y, y + H):
                c.line(xx - 14, yy, xx - 3, yy)
                c.line(xx, yy - 14, xx, yy - 3)
    c.translate(x, y)
    c.setFont('G', 24)
    c.drawString(32, H - 38, '月あかり観察会の案内')
    for i, (old, new, _, _, _, _, size) in enumerate(lines):
        if i == 2:
            continue
        c.setFont('G', size)
        c.drawString(32, H - baseline(i), new if product else old)
    pic = Image.new('RGB', (240, 120))
    pic.putdata([(90 + (x * 3 + y) % 130, 100 + (x + 2*y) % 110, 145 + y % 75)
                 for y in range(120) for x in range(240)])
    if tiled:
        for start in (0, 120):
            tile = pic.crop((start, 0, start + 120, 120)).point(lambda v: min(255, v + 5))
            c.drawImage(ImageReader(tile), 32 + start, 26, 120, 120)
    else:
        c.drawImage(ImageReader(pic), 32, 26, 240, 120)
    for i in range(9):
        for j in range(9):
            if (i * 3 + j * (5 if product else 2)) % 7 < 3:
                c.rect(330 + i * 5, 45 + j * 5, 5, 5, fill=1, stroke=0)
    c.showPage()
    c.save()


def annotate(source, dest):
    truth = []
    with pdf.open(source) as doc:
        page = doc[0]
        for i, (old, _, word, note, kind, status, size) in enumerate(lines):
            prefix = old[:old.index(word)]
            x = 32 + pdfmetrics.stringWidth(prefix, 'G', size)
            y = baseline(i)
            w = pdfmetrics.stringWidth(word, 'G', size)
            box = pdf.Rect(x, y - size, x + w, y + size * .2)
            if kind == 'thin':
                a = page.add_rect_annot(pdf.Rect(x, y - size * .55, x + w, y - size * .45))
            elif kind == 'square':
                a = page.add_rect_annot(box)
            elif kind == 'strikeout':
                a = page.add_strikeout_annot(box)
            elif kind == 'highlight':
                a = page.add_highlight_annot(box)
            elif kind == 'freetext':
                a = page.add_freetext_annot(box, '')
            elif kind == 'text':
                a = page.add_text_annot(box.tl, note)
            else:
                a = page.add_caret_annot(pdf.Point(box.x1, box.y1))
            if kind in ('thin', 'square', 'strikeout'):
                a.set_colors(stroke=(1, 0, 0))
            a.set_info(content=note)
            a.update()
            item = dict(note=note, status=status, box=list(box))
            if status == 'ng':
                item.update(want='あとで、読み返し', found='あとで読み返し')
            truth.append(item)
        box = pdf.Rect(325, H - 96, 380, H - 39)
        note = 'QRコードを「https://example.invalid/moon」に差し替え'
        a = page.add_circle_annot(box)
        a.set_colors(stroke=(1, 0, 0))
        a.set_info(content=note)
        a.update()
        truth.append(dict(note=note, status='human', box=list(box)))
        doc.save(dest)
    return truth


def main(out):
    for name, bleed, tiled in [('same', (0, 0), False), ('trim', (61, 74), False),
                               ('tiles', (61, 74), True)]:
        d = out / name
        d.mkdir(parents=True, exist_ok=True)
        draw(d / 'base.pdf', False, (0, 0), tiled)
        draw(d / 'seika.pdf', True, bleed, False)
        notes = annotate(d / 'base.pdf', d / 'genko.pdf')
        (d / 'truth.json').write_text(json.dumps(dict(notes=notes, offset=bleed, size=(W, H)), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main(Path(sys.argv[1]))
