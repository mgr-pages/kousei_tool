#!/bin/bash
# 索引・価格表の組み方の一覧(test/index/variants.py で作ったもの)を照合する: bash test/index/run_variants.sh データのフォルダ 出力フォルダ
#   変え方ごとに 出力フォルダ/変え方.json(と .log)を作る。4つずつ同時に動かす。採点は test/index/evaluate_variants.py
set -u
DATA=$1; OUT=$2
cd "$(dirname "$0")/../.." && mkdir -p "$OUT"
k=0
for d in "$DATA"/*/; do
  v=$(basename "$d"); [ -f "$d/gt_err.json" ] || continue
  node test/run.js "$d/index_err.xlsx" "$d/index.pdf" "$OUT/$v.json" > "$OUT/$v.log" 2>&1 &
  k=$((k + 1)); [ $((k % 4)) -eq 0 ] && wait
done
wait
