"""通信先や発行元を持たない架空の価格表を作る。"""
from io import BytesIO
from pathlib import Path

import numpy as np
import pymupdf as pdf
from PIL import Image, ImageFilter

OUT = Path(__file__).resolve().parents[2] / 'testdata/table-scan'
FONT = '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'
NAVY = (.10, .17, .31)
RED = (.80, .07, .11)
XS = (52, 124, 183, 256, 311, 355, 423, 490)


def write(page, x, y, value, size=7, color=(0, 0, 0)):
    page.insert_text((x, y), value, fontname='IPA', fontsize=size, color=color)


def proof(revised):
    doc = pdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname='IPA', fontfile=FONT)
    write(page, 39, 75, '架空器具の価格一覧', 24)
    write(page, 40, 108, '試験用の標本。価格・番号は架空です。', 10)
    page.draw_rect((38, 134, 560, 153), fill=NAVY, color=None)
    for x, label in zip(XS, '品番 仕上げ 規格 入数 単位 定価 税込 コード'.split()):
        write(page, x, 147, label, 7, (1, 1, 1))
    for row in range(32):
        if row == 21 and not revised:
            continue
        y = 153 + row * 18
        if row % 8 == 0:
            page.draw_rect((38, y, 560, y + 17), fill=(.88, .89, .90), color=None)
            write(page, 45, y + 12, f'区分 {row // 8 + 1} 標本金具')
            continue
        shade = row % 3
        if shade:
            page.draw_rect((39, y + 4, 48, y + 13), fill=[NAVY, (.16, .42, .39)][shade - 1], color=None)
            write(page, 40, y + 11, ['仮', '例'][shade - 1], 6, (1, 1, 1))
        price = 4_000 + 13 * row + int(revised and row == 12)
        values = (f'QZ虚-{row:03}', ['真鍮色', '淡銀色', '砂灰色'][shade], f'{12 + row}×{row + 3} mm',
                  str(8 if revised and row == 25 else row % 4 + 1), '本', str(price),
                  str(price * 11 // 10), f'00000000{71931 + row:05}')
        for x, value in zip(XS, values):
            write(page, x, y + 12, value)
        page.draw_line((38, y + 17), (560, y + 17), width=.24, color=(.55, .56, .58))
    doc.subset_fonts()
    return doc


def scan(name, width, height, source):
    doc = pdf.open()
    page = doc.new_page(width=width, height=height)
    x, y = (width - 595) / 2, (height - 842) / 2
    page.draw_rect(page.rect, fill=(.98, .97, .93), color=None)
    page.show_pdf_page(pdf.Rect(x, y, x + 595, y + 842), source, 0)
    page.insert_font(fontname='IPA', fontfile=FONT)
    def note(row, x0, x1, label, tx):
        yy = y + 162 + 18 * row
        page.draw_line((x + x0, yy), (x + x1, yy), width=1.3, color=RED)
        write(page, x + tx, yy - 5, label, 8, RED)
    note(5, 51, 552, '廃番・行トル', 52)
    yy = y + 153 + 21 * 18
    # 追加する行の下に引く。成果物の追加文字に赤を重ねない。
    nx = x - 100 if width > 595 else x + 42
    write(page, nx, yy + 2, '下に1行追加 QZ虚-021 33×24 定価4288', 8, RED)
    page.draw_polyline([(nx, yy + 4), (x + 41, yy + 15), (x + 408, yy + 15)],
                       color=RED, width=.95)
    # 囲みは修正前の数字に赤を重ねず、数字の差を検証できる。
    yy = y + 153 + 25 * 18
    page.draw_oval((x + 251, yy + 1, x + 266, yy + 15), color=RED, width=1.1)
    write(page, x + 270, yy + 12, '8', 8, RED)
    jpeg_scan(doc, name, width, height)


def jpeg_scan(doc, name, width, height):
    page = doc[0]
    px = page.get_pixmap(matrix=pdf.Matrix(150 / 72, 150 / 72))
    im = Image.frombytes('RGB', (px.width, px.height), px.samples)
    im = im.rotate(.24, Image.Resampling.BICUBIC, fillcolor=(250, 247, 237))
    im = im.filter(ImageFilter.GaussianBlur(.35))
    rng = np.random.default_rng(214)
    a = np.asarray(im).astype(float)
    a *= np.array([1, .988, .96])
    a += rng.normal(0, 2.0, (*a.shape[:2], 1))
    jpeg = BytesIO()
    Image.fromarray(a.clip(0, 255).astype('uint8')).save(jpeg, 'JPEG', quality=80)
    result = pdf.open()
    pg = result.new_page(width=width, height=height)
    pg.insert_image(pg.rect, stream=jpeg.getvalue(), keep_proportion=False)
    result.save(OUT / f'{name}.pdf', deflate=True)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    initial = proof(False)
    initial.save(OUT / 'initial.pdf', deflate=True)
    proof(True).save(OUT / 'revised.pdf', deflate=True)
    scan('a4', 595, 842, initial)
    scan('a3', 841.89, 1190.55, initial)

    wide = pdf.open(OUT.parent / 'wide-scan' / 'initial.pdf')
    width, height = 1190.55, 841.89
    sheet = pdf.open()
    page = sheet.new_page(width=width, height=height)
    for x, item in [(80, initial), (610, wide)]:
        page.show_pdf_page(pdf.Rect(x, 103, x + 476, 103 + 673.6), item, 0)
    jpeg_scan(sheet, 'imposed', width, height)
    revised = proof(True)
    revised.insert_pdf(wide)
    revised.save(OUT / 'imposed-revised.pdf', deflate=True)
