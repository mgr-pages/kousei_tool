# 指示ごとの判定、指示外の件数、表示の位置合わせを採点する。
import json
import math
import sys
from pathlib import Path

data, out = map(Path, sys.argv[1:3])
passed = 0
variants = sorted(data.glob('*/truth.json'))
for truth in variants:
    name = truth.parent.name
    expected = json.loads(truth.read_text())
    result = out / (name + '.json')
    if not result.exists():
        print(f'{name} 実行失敗')
        continue
    result = json.loads(result.read_text())
    findings = result['findings']
    good = 0
    for n in expected['notes']:
        hits = [f for f in findings if f.get('note') == n['note'] and f['cat'] in ('A', 'A_IMG', 'B', 'B2', 'K')]
        states = {f.get('auto', 'human') for f in hits}
        detail = n['status'] != 'ng' or any(
            f'指示「{n["want"]}」' in f.get('check', '') and f'成果物「{n["found"]}」' in f.get('check', '')
            for f in hits)
        if states == {n['status']} and detail:
            good += 1
        else:
            print(f'  {name} {n["note"]} 期待 {n["status"]} ／ 結果 {sorted(states)}')
    extras = [f for f in findings if f['cat'] in ('C2', 'C3') and not f.get('outTrim')]
    extra = len(extras)
    outside = sum(f['cat'] in ('C2', 'C3') and bool(f.get('outTrim')) for f in findings)
    newonly = sum(p['kind'] == 'newonly' for p in result['pages'])
    ink = sum(f['cat'] == 'F2' for f in findings)
    page = result['pages'][0]
    crop = page['crop'] or [0, 0]
    a, b, x, y, d = (page['flip'] or {}).get('M') or [1, 0, 0, 0, 1]
    scale = 200 / 72
    w, h = expected['size']
    offset = max(math.hypot((a - 1) * px - b * py + x / scale + crop[0] - expected['offset'][0],
                            b * px + (d - 1) * py + y / scale + crop[1] - expected['offset'][1])
                 for px, py in ((0, 0), (w, h), (w, 0), (0, h)))
    print(f'{name} 指示 {good}/{len(expected["notes"])}・指示外 {extra}・仕上がりの外 {outside}・成果物だけのページ {newonly}・引き出し線 {ink}・表示 {offset:.2f}pt')
    image = expected.get('extra_image')
    if image:
        box = [v * scale for v in image]
        image_ok = extra == 1 and extras[0]['cat'] == 'C3' and all(
            max(box[k], extras[0]['box'][k]) < min(box[k + 2], extras[0]['box'][k + 2])
            for k in (0, 1))
    else:
        image_ok = extra == 0
    passed += good == len(expected['notes']) and image_ok and ink == 0 and offset <= 1 and page['kind'] == 'annot' and bool(page['flip']) and newonly == 0
print(f'注釈PDFの組み方の一覧: 合格 {passed}/{len(variants)}')
sys.exit(not variants or passed != len(variants))
