"""製品の verify の観測から、決まり1で消えた変化と same の字を集計する。
引数は観測先。a,b,c.trace は各組の verify が呼ばれた順の JSONL、
s1〜s8.obs は紙の頁順の JSONL。a,b,c.obs は各入力の行の有無の確認に使う。
"""
import json
import sys
from pathlib import Path


def rows(path):
    return map(json.loads, path.read_text().splitlines())


def overlap(a, b):
    return bool(a and b and a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3])


def pixels(rect):
    return [x / .36 for x in rect] if rect else None


def dropped(page):
    return (c for c in page['changes'] if c.get('n') and not c['kept'])


def main(folder):
    vals, changes = [], []
    for group in 'abc':
        pages = json.loads((folder / f'{group}.json').read_text())['pages']
        trace = rows(folder / f'{group}.trace')
        for page, obs in zip(pages, rows(folder / f'{group}.obs'), strict=True):
            if not obs['lines']:
                continue
            assert page['mode'] == 'scan'
            data = next(trace)
            seed = page['seed']
            truth = json.loads(Path(f'out/c3/{group}/s{seed}/truth.json').read_text())['changes']
            for line in data['lines']:
                if line['status'] != 'same':
                    continue
                for _, (x, y, z, b), _, part, *_ in line['chars']:
                    if not any(r and r[0] <= (x+z)*.18 < r[2] and r[1] <= (y+b)*.18 < r[3]
                               for r in (e['output'] for e in truth)):
                        vals.append(part)
            for c in dropped(data):
                hit = any(not e['cause'] and (overlap(c['n'], pixels(e['output'])) or
                          overlap(c.get('o'), pixels(e['pdf']))) for e in truth)
                changes.append((seed, hit, c['max']))
        assert next(trace, None) is None
    vals.sort()
    print(len(vals), len(changes))
    for q in [.5, .9, .95, .99, .995, .999]:
        p = (len(vals)-1)*q
        i = int(p)
        print(q, vals[i]+(p-i)*(vals[i+1]-vals[i]))
    gt = json.loads(Path('test-kit/tool/gt.json').read_text())
    for i in range(1, 9):
        for page, data in enumerate(rows(folder / f's{i}.obs'), 1):
            for c in dropped(data):
                ids = [g['id'] for g in gt if page == g['page'] and any(
                    overlap(b, r) for r in g['boxes'] for b in [c['n'], c.get('o')])]
                if not ids or 'U7' in ids:
                    changes.append((f's{i}', 'U7' in ids, c['max']))
    for t in [float('inf'), 10, 12, 14, 16, 20]:
        saved = [n for n, hit, v in changes if hit and v > t]
        missed = sum(hit and v <= t for n, hit, v in changes)
        extra = [n for n, hit, v in changes if not hit and v > t]
        print(t, saved, missed, len(extra), 10*missed+len(extra))


if __name__ == '__main__':
    main(Path(sys.argv[1]))
