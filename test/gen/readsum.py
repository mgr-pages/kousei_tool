# 読みの集計（読めた・正しい・読み違い・読めない理由）: python3 test/gen/readsum.py out/lines.jsonl
import json,sys,collections
def apply(s,x):
    k,i=x['kind'],x.get('at')
    if k=='置き換え': return s[:i]+x['to']+s[i+1:]
    if k=='削除': return s[:i]+s[i+1:]
    if k=='追加': return s[:i]+x['to']+s[i:]
    if k=='入れ替え': return s[:i]+s[i+1]+s[i]+s[i+2:]
def correct(before,after,x):
    # 読んだ編集を当てはめた行と原稿の行を並べ、編集した所が原稿と一致しているか（同じ行の別の範囲の違いは問わない）
    import difflib
    full=apply(after,x); i=x['at']; k=x['kind']
    locus={'置き換え':[i],'追加':[i],'削除':[max(0,i-1),i] if i<len(full) else [i-1],'入れ替え':[i,i+1]}[k]
    sm=difflib.SequenceMatcher(None,full,before,autojunk=False)
    for tag,a0,a1,b0,b1 in sm.get_opcodes():
        if tag=='equal': continue
        if k=='削除' and a0==a1:   # 原稿側にだけある字：削除した所に挿入が残るなら誤り
            if a0 in (i,): return False
            continue
        if any(a0<=j<a1 for j in locus): return False
    return True
C=collections.Counter(); bad=[]
for line in open(sys.argv[1]):
    d=json.loads(line)
    for r in d['rows']:
        for x in r.get('readings') or []:
            tag='chg' if r['changed'] else 'same'
            if not x['ok']: C[(tag,'読めない',x.get('why'))]+=1; continue
            ok=r['changed'] and correct(r['before'],r['after'],x)
            C[(tag,'正しい' if ok else '読み違い')]+=1
            if not ok: bad.append((d['seed'],d['scan']['dpi'],r['before'],r['after'],x['kind'],x.get('at'),x.get('to'),round(x['score'],3),round(x['second'] or 0,3)))
for k,v in sorted(C.items()): print(k,v)
print('読み違い:'); [print(b) for b in bad]
