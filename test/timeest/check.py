#!/usr/bin/env python3
# 一式のログ、または他の版の集計ログと別に求めた見込みを突き合わせる。
import argparse
import json
import math
from pathlib import Path
import re
import sys

MARGIN = 1.5
MARKER = '時間の検証: '
TIMED = re.compile(r'^(.+?):\s+\d+件\s+(\d+(?:\.\d+)?)秒')


def read_cases(path, estimates):
    files = sorted(path.rglob('*.log')) if path.is_dir() else [path]
    for file in files:
        for line in file.read_text(encoding='utf-8', errors='replace').splitlines():
            if line.startswith(MARKER):
                row = json.loads(line[len(MARKER):])
                name = str(file.relative_to(path).with_suffix('')) if path.is_dir() else row['case']
                yield name, row['estimate'], row['measured']
            elif estimates is not None and (m := TIMED.match(line)):
                name, seconds = m.groups()
                yield name, estimates.get(name), float(seconds)


def main():
    parser = argparse.ArgumentParser(description='見込みが実測の1.5倍以上か確かめる')
    parser.add_argument('log', type=Path, help='一式の出力ファイル、または個別ログのフォルダ')
    parser.add_argument('--estimates', type=Path, help='旧形式ログ用の見込み（表示名 → 秒のJSON）')
    args = parser.parse_args()
    estimates = json.loads(args.estimates.read_text()) if args.estimates else None
    cases = list(read_cases(args.log, estimates))
    if not cases:
        print('照合時間の検証: 比べられる記録がない', file=sys.stderr)
        return 1
    bad = 0
    for name, estimate, measured in cases:
        if estimate is None or not math.isfinite(estimate) or estimate < measured * MARGIN:
            got = 'なし' if estimate is None else f'{estimate:.2f}秒'
            print(f'{name}: 見込み {got} / 実測 {measured:.2f}秒 / 必要 {measured * MARGIN:.2f}秒')
            bad += 1
    print(f'照合時間の検証: {len(cases) - bad}/{len(cases)}件が実測の{MARGIN}倍以上')
    return int(bool(bad))


if __name__ == '__main__':
    sys.exit(main())
