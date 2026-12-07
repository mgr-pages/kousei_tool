#!/usr/bin/env python3
# 一式のログ、または他の版の集計ログと別に求めた見込みを突き合わせる。
import argparse
import json
import math
from pathlib import Path
import re
import sys

LOWER = 1.5
UPPER = 1.8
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
    parser = argparse.ArgumentParser(description='表示した見込みを実測の1.5〜1.8倍と比べる')
    parser.add_argument('log', type=Path, help='一式の出力ファイル、または個別ログのフォルダ')
    parser.add_argument('--estimates', type=Path, help='旧形式ログ用の見込み（表示名 → 秒のJSON）')
    args = parser.parse_args()
    estimates = json.loads(args.estimates.read_text()) if args.estimates else None
    cases = list(read_cases(args.log, estimates))
    if not cases:
        print('照合時間の検証: 比べられる記録がない', file=sys.stderr)
        return 1
    low = high = 0
    ratios = []
    for name, estimate, measured in cases:
        if not math.isfinite(measured) or measured <= 0 or estimate is None or not math.isfinite(estimate):
            print(f'{name}: 見込みまたは実測の秒数が不明')
            low += 1
            continue
        ratio = estimate / measured
        ratios.append(ratio)
        print(f'{name}: 見込み {estimate:.2f}秒 / 実測 {measured:.2f}秒 / {ratio:.3f}倍', end='')
        if ratio < LOWER:
            low += 1
            print(f'（{LOWER}倍未満）', end='')
        elif ratio > UPPER:
            high += 1
            print(f'（{UPPER}倍超）', end='')
        print()
    if ratios:
        print(f'最小 {min(ratios):.3f}倍 / 最大 {max(ratios):.3f}倍')
    print(f'照合時間の検証: {len(cases) - low - high}/{len(cases)}件が範囲内 / 下限未達・不明 {low}件 / 上限超 {high}件')
    return int(bool(low))


if __name__ == '__main__':
    sys.exit(main())
