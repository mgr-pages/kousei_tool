# 架空の観察会の案内に、PDFの注釈で直しを入れる。
from io import BytesIO
import json
import sys
from pathlib import Path

import pymupdf as pdf
from PIL import Image, ImageDraw
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

pdfmetrics.registerFont(TTFont('G', '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'))
W, H = 510, 590
COMMA_BOX = (359, 397, 372, 413)
lines = [
    ('観察会は、春に開きます。', '観察会は、夏に開きます。', '春', '「春」→「夏」に訂正', 'square', 'ok', 16),
    ('朝組　昼組', '星組　雲組', '朝組', '「朝組」→「星組」に訂正', 'thin', 'ok', 16),
    ('朝組　昼組', '星組　雲組', '昼組', '「昼組」→「雲組」に訂正', 'square', 'ok', 16),
    ('木陰、で集まる', '木陰で集まる', '、', '「、」を取る', 'strikeout', 'ok', 32),
    ('持ち物は手帳です。', '持ち物は画板です。', '手帳', '「手帳」→「画板」に訂正', 'highlight', 'ok', 16),
    ('記録を残す。', '記録をあとで読み返し残す。', 'を', '（「を」のあとに）「あとで、読み返し」入レ（続けて）', 'caret', 'ng', 16),
    ('目印は青色です。', '目印は銀色です。', '青色', '「青色」→「銀色」に訂正', 'freetext', 'ok', 16),
    ('、星を見て、記録します。', '星を見て、記録します。', '、', '「、」を削除', 'square', 'ok', 16),
    ('入口は坂の上。', '入口は橋の先。', '坂の上', '「坂の上」→「橋の先」に訂正', 'text', 'ok', 16),
]


def baseline(i):
    return 80 + (i - (i >= 2)) * 46


def draw(path, product, bleed, tiled, control=False):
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
                dx = -1 if xx == x else 1
                dy = -1 if yy == y else 1
                c.line(xx + dx * 14, yy, xx + dx * 3, yy)
                c.line(xx, yy + dy * 14, xx, yy + dy * 3)
    c.translate(x, y)
    c.setFont('G', 24)
    c.drawString(32, H - 38, '月あかり観察会の案内')
    for i, (old, new, _, _, _, _, size) in enumerate(lines):
        if i == 2:
            continue
        c.setFont('G', size)
        c.drawString(32, H - baseline(i), new if product and not (control and old.startswith('、')) else old)
    # 行末と次の行の途中に枠を掛け、別に描いた読点だけを消す。
    c.setFont('G', 5.3)
    c.drawString(316, H - 392, '観察の前に' + ('、明かりを消します。' if product else '明かりを消します。'))
    c.drawString(328, H - 402, '照明を消したら、')
    c.drawString(329, H - 410, '小さな星を探して、目を慣らします。')
    if not product or control:
        c.drawString(360, H - 412, '、')
    pic = Image.new('RGB', (460, 160))
    pic.putdata([(25, 35, 50) if (x + y) % 31 < 5 else
                 (105 + (x * 3 + y) % 135, 115 + (x + 2*y) % 120, 125 + y % 125)
                 for y in range(pic.height) for x in range(pic.width)])
    if product and control:
        ImageDraw.Draw(pic).rectangle((255, 55, 320, 105), fill=(180, 25, 33))
    left, bottom, width, height = 32, 25, 253, 122
    if tiled and not product:
        # 同じ絵を細かく分け、タイルごとに再圧縮する。
        for row in range(16):
            for col in range(23):
                tile = pic.crop((col * 20, row * 10, (col + 1) * 20, (row + 1) * 10))
                tile = tile.resize((30, 15), Image.Resampling.BICUBIC)
                stream = BytesIO()
                tile.save(stream, format='JPEG', quality=42)
                c.drawImage(ImageReader(stream), left + col * width / 23,
                            bottom + (15 - row) * height / 16, width / 23, height / 16)
    else:
        c.drawImage(ImageReader(pic), left, bottom, width, height)
    # 写真に重なる小さい注と、改行位置が同じ本文。
    c.setFont('G', 6)
    c.drawString(left - 3, bottom + 25, '※星の位置は目安です。')
    c.setFont('G', 12)
    c.drawString(300, 143, '夜空を見上げます。')
    c.drawString(300, 126, '見えた星を記録します。')
    for i in range(9):
        for j in range(9):
            if (i * 3 + j * (5 if product else 2)) % 7 < 3:
                c.rect(330 + i * 5, 45 + j * 5, 5, 5, fill=1, stroke=0)
    c.showPage()
    c.save()


def annotate(source, dest, control=False):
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
            if control and old.startswith('、'):
                item.update(status='ng', want='', found='、')
            truth.append(item)
        box = pdf.Rect(316, 386, 401, 393)
        a = page.add_rect_annot(box)
        a.set_info(content='（「前に」のあとに）「、」入レ')
        a.update()
        truth.append(dict(note='（「前に」のあとに）「、」入レ', status='ok', box=list(box)))
        box = pdf.Rect(COMMA_BOX)
        note = '「、」トル'
        a = page.add_rect_annot(box)
        a.set_colors(stroke=(1, 0, 0))
        a.set_info(content=note)
        a.update()
        truth.append(dict(note=note, status='ng' if control else 'ok', box=list(box), want='', found='、'))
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
                               ('tiles', (61, 74), True), ('control', (61, 74), True)]:
        d = out / name
        d.mkdir(parents=True, exist_ok=True)
        draw(d / 'base.pdf', False, (0, 0), tiled)
        control = name == 'control'
        draw(d / 'seika.pdf', True, bleed, tiled, control)
        notes = annotate(d / 'base.pdf', d / 'genko.pdf', control)
        expected = dict(notes=notes, offset=bleed, size=(W, H))
        if control:
            # 変更した写真の範囲を原稿の座標で採点する。
            expected['extra_image'] = [32 + 255 * 253 / 460, H - 25 - 105 * 122 / 160,
                                       32 + 321 * 253 / 460, H - 25 - 55 * 122 / 160]
        (d / 'truth.json').write_text(json.dumps(expected, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main(Path(sys.argv[1]))
