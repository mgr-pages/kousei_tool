#!/bin/bash
# 架空の注釈PDFを作り、照合して採点する。
#   bash test/annotvar/run.sh 出力フォルダ
set -eu
OUT=$(realpath -m "$1")
cd "$(dirname "$0")/../.."
python3 test/annotvar/make.py "$OUT/data"
for D in "$OUT/data"/*; do
  name=$(basename "$D")
  rm -f "$OUT/$name.json"
  node test/annotvar/run.js "$D" "$OUT/$name.json" >"$OUT/$name.log" 2>&1 || true
done
python3 test/annotvar/evaluate.py "$OUT/data" "$OUT"
