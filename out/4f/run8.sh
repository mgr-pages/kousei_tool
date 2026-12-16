# 紙8通りを4並列で: bash out/4f/run8.sh 出力 [SOURCE_ROOT]
d=$1; mkdir -p $d; export SOURCE_ROOT=${2:-}
[ -z "$SOURCE_ROOT" ] && unset SOURCE_ROOT
for b in "1 2 3 4" "5 6 7 8"; do
  for i in $b; do CDBG=1 node out/4d/papersd.cjs testdata/s$i/T1_scan.pdf testdata/new.pdf $d/paper_s$i.json > $d/s$i.log 2>&1 & done; wait
done
for i in 1 2 3 4 5 6 7 8; do python3 test-kit/tool/evaluate.py test-kit/tool/gt.json $d/paper_s$i.json 2>/dev/null > $d/$i.txt; echo "s$i $(head -1 $d/$i.txt)"; done
