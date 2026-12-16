# 行の照合の集計: python3 test/gen/linesum.py out/lines.jsonl
import json,sys,collections
S=collections.Counter(); ms=[]
miss=[]
for line in open(sys.argv[1]):
    d=json.loads(line); ms.append(d['ms']/1000)
    for r in d['rows']:
        ch=r['changed']; st=r['status']
        if r.get('moved'): S['moved']+=1; S['moved_hit']+=r['hit']
        if not ch:
            S['same_total']+=1; S['same_'+st]+=1
        else:
            S['chg_total']+=1; S['chg_'+st]+=1
            if st=='same': miss.append((d['seed'],r['before'],r['after'],r['type'],round(r.get('score',0),3),d['scan']['dpi']))
            if st=='different' and r.get('ranges'):
                a,b=r['target']; ok=any(x<=max(a,b-1) and y>=min(b,a+1) for x,y in r['ranges']) if b>a else True
                S['chg_range_overlap']+=ok
for k in sorted(S): print(k,S[k])
print('sec/page',round(sum(ms)/len(ms),2))
print('missed (changed but same):',len(miss))
for m in miss[:40]: print(m)
