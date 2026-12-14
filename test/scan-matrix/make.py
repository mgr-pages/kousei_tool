"""Generate independent scan conditions using synthetic text and prices."""
from io import BytesIO
import json
from pathlib import Path
import sys

import numpy as np
import pymupdf as pdf
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'table-scan'))
from make import FONT, RED, write

OUT = Path(sys.argv[1])
CASES = {
    'control': {}, 'dpi300': {'dpi': 300}, 'dpi200': {'dpi': 200},
    'dpi100': {'dpi': 100}, 'jpeg45': {'quality': 45}, 'cream': {'cream': True},
    'noise': {'noise': 5}, 'tilt': {'angle': .35}, 'larger-print': {'scale': 1.025},
    'smaller-print': {'scale': .975}, 'wide': {'wide': True},
    'size6': {'size': 6}, 'size8': {'size': 8}, 'size9': {'size': 9}, 'size10': {'size': 10},
    'prose': {'prose': True}, 'insert': {'edit': 'insert'}, 'delete': {'edit': 'delete'},
    'swap': {'edit': 'swap'}, 'paragraph': {'prose': True, 'edit': 'insert'},
    'wrap': {'prose': True, 'edit': 'wrap'}, 'number': {'edit': 'number'},
    'word': {'edit': 'word'}, 'icons': {'icons': True}, 'rules': {'rules': True},
    'bands': {'bands': True},
}

def render(config, revised):
    doc = pdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname='IPA', fontfile=FONT)
    prose = config.get('prose')
    size = config.get('size', 7)
    write(page, 45, 67, '架空標本の試験票', 24)
    write(page, 45, 92, '紙スキャン条件比較', 13)
    rows = list(range(18))
    edit = config.get('edit')
    if revised:
        if edit == 'insert':
            rows.insert(6, 18)
        elif edit == 'delete':
            rows.pop(6)
        elif edit == 'swap':
            rows[6:8] = reversed(rows[6:8])
    for i, row in enumerate(rows):
        y = 133 + i * 30
        if config.get('bands') and i % 4 == 0:
            page.draw_rect((40, y - 13, 555, y + 5), fill=(.87, .88, .90), color=None)
        word = '淡銀色' if revised and row == 6 and edit == 'word' else '砂灰色'
        price = 4786 if revised and row == 6 and edit == 'number' else 4000 + row * 13
        if prose:
            sentence = f'標本{row + 1:02d}は{word}です。規格は共通で、試験番号は{8390 + row}です。'
            width = 26 if revised and edit == 'wrap' and row == 6 else 35
            for line, start in enumerate(range(0, len(sentence), width)):
                write(page, 48, y + 9 * line, sentence[start:start + width], size)
        else:
            for x, value in zip((52, 125, 198, 260, 345, 430),
                                (f'QZ虚-{row:03}', word, '24×12 mm', '2 本', str(price), f'00000000{71931+row:05}')):
                write(page, x, y, value, size)
            if config.get('icons'):
                page.draw_rect((39, y-7, 48, y+2), color=None, fill=(.10, .17, .31))
                write(page, 40, y, '仮', 6, (1, 1, 1))
        if config.get('rules'):
            page.draw_line((40, y+6), (555, y+6), width=.24, color=(.55,.55,.55))
    if not revised and edit in ('insert', 'delete', 'wrap'):
        y = 133 + 6 * 30
        write(page, 45, y-10, {'insert':'１行追加', 'delete':'行トル', 'wrap':'行送り'}[edit], 8, RED)
        if edit == 'delete':
            page.draw_line((48,y-2), (525,y-2), color=RED, width=1)
    doc.subset_fonts()
    return doc

def rasterize(doc, config):
    sheet = pdf.open()
    w, h = (842, 1191) if config.get('wide') else (595, 842)
    page = sheet.new_page(width=w, height=h)
    scale = config.get('scale', 1)
    x, y = (w-595*scale)/2, (h-842*scale)/2
    page.show_pdf_page(pdf.Rect(x,y,x+595*scale,y+842*scale), doc, 0)
    dpi = config.get('dpi', 150)
    px = page.get_pixmap(dpi=dpi)
    image = Image.frombytes('RGB', (px.width, px.height), px.samples)
    if 'angle' in config:
        image = image.rotate(config['angle'], Image.Resampling.BICUBIC, fillcolor='white')
    a = np.asarray(image).astype(float)
    if config.get('cream'):
        a *= [1,.975,.93]
    if 'noise' in config:
        a += np.random.default_rng(214).normal(0, config['noise'], (*a.shape[:2], 1))
    jpeg = BytesIO()
    Image.fromarray(a.clip(0,255).astype('uint8')).save(jpeg, 'JPEG', quality=config.get('quality', 80))
    result = pdf.open()
    pg = result.new_page(width=w, height=h)
    pg.insert_image(pg.rect, stream=jpeg.getvalue(), keep_proportion=False)
    return result

OUT.mkdir(parents=True, exist_ok=True)
for name, config in CASES.items():
    rasterize(render(config, False), config).save(OUT / f'{name}-scan.pdf')
    render(config, True).save(OUT / f'{name}-revised.pdf')
(OUT / 'cases.json').write_text(json.dumps(CASES), encoding='utf-8')
