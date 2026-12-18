# 指摘の読み（紙側=「=」+「-」、成果物側=「=」+「+」）が正解の文字列に含まれるかを数える。
# 使い方: python3 -I test/gen/readcheck.py 集計.json（check.cjs の --json） 種の親フォルダ [--list]
# near: 指摘枠に重なる行（上下1行の余裕）の中にない。page: そのページのどこにもない。
import json, sys, re
from pathlib import Path

def norm(s): return re.sub(r'\s', '', s)

def cells(block, side):
    rows, boxes = (block['rows'], block['rowsBoxes']) if side == 'pdf' else (block['new'], block['newBoxes'])
    for row, rb in zip(rows, boxes):
        for text, box in zip(row, rb):
            yield norm(text), box

def overlaps(a, b, pad):
    return a[0] - pad < b[2] and b[0] - pad < a[2] and a[1] - pad < b[3] and b[1] - pad < a[3]

def texts(truth, side, box):
    allc = [c for b in truth['blocks'] for c in cells(b, side)]
    page = '\n'.join(t for t, _ in allc)
    if box is None: return None, page
    h = max(4, box[3] - box[1])
    near = [t for t, bx in allc if overlaps(box, bx, h)]
    return '\n'.join(near) + '\n' + ''.join(near), page

def main():
    summary, root, show = sys.argv[1], Path(sys.argv[2]), '--list' in sys.argv
    x = json.load(open(summary))
    count = {'読みあり': 0, '紙near外': 0, '紙page外': 0, '成果物near外': 0, '成果物page外': 0}
    rows = []
    for p in x['pages']:
        if p['mode'] != 'scan': continue
        truth = json.load(open(root / f"s{p['seed']}" / 'truth.json'))
        for d in p['details']:
            segs = d.get('segments')
            if not segs: continue
            paper = norm(''.join(t for k, t in segs if k in '=-'))
            out = norm(''.join(t for k, t in segs if k in '=+'))
            count['読みあり'] += 1
            flags = []
            for name, side, s in (('紙', 'pdf', paper), ('成果物', 'output', out)):
                if not s: continue
                near, page = texts(truth, side, d['box'] if d.get('side') == side else None)
                if s not in page: flags.append(name + 'page外'); count[name + 'page外'] += 1
                if near is not None and s not in near: flags.append(name + 'near外'); count[name + 'near外'] += 1
            if flags:
                rows.append((p['seed'], d['finding'], d['cat'], d.get('truth'), d.get('文字'), d.get('一致'), ','.join(flags), segs))
    print(json.dumps(count, ensure_ascii=False))
    if show:
        for r in rows: print(*r[:7], json.dumps(r[7], ensure_ascii=False), sep='\t')

if __name__ == '__main__':
    main()
