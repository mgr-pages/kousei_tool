// 横組みの試作。registerScan の W を cleanScan した画像と成果物を同じ画素座標で受け取る。
(function (PC) {
  'use strict';
  // 判断の幅はどれもページで測った散らばり（mad）の倍数。9倍＝ふつうの揺れでは起きない、の意味でそろえる。
  const KEEP=9, DRIFT=.5;
  // 赤にかかった字を成果物の字と言い切る基準：見える所での合い方の、見本帳の似た字との差（lead）と、ふだんからの外れ（far）。
  // 架空の種（301〜340 と a・c・検証用）の赤にかかった字 1714字（同じ 1544・違う 170）で、同じ字の 1142字（74%）が満たす。違う字で
  // 満たしたのは、行の対応を取り違えた所の「1」1字だけ（字そのものは同じ）。.4 では「9→5」を同じとした例が1字あった（差 .44）。
  const LEAD=.5, SURE=5, WEIGHT=.4;
  const median = a => a.sort((x,y)=>x-y)[a.length>>1];
  const shift = (box,x,y) => box.map((v,i)=>v+(i%2?y:x));

  // PDF の埋め込みサブセット識別子は書体名に含めない。
  const face=it=>(it.font||'').replace(/^[A-Z]{6}\+/,'');

  // 横書きフォントを一字ずつ下に送った列も、PDFの文字順でまとめる。
  function directions(page) {
    const {chars,items}=page, horizontal=[], vertical=[];
    for(let a=0;a<chars.length;) {
      const it=items[chars[a].it], em=it.size;
      let b=a+1;
      for(;b<chars.length;b++) {
        const next=items[chars[b].it];
        if(it.vert && chars[b].it===chars[a].it) continue;
        if(face(next)!==face(it) || next.size!==em) break;
        const [x,y]=PC.center(chars[b-1].box), [u,v]=PC.center(chars[b].box);
        if(Math.abs(u-x)>.25*em || v-y<.5*em || v-y>1.6*em) break;
      }
      if(it.vert || b>a+1) {
        const column=chars.slice(a,b).map(c=>({...c,box:c.box.map(v=>Math.round(v*PC.S))}));
        const box=PC.union(column.map(c=>c.box));
        vertical.push({status:'vertical',chars:column,box,causes:[],extra:[],ranges:[],reads:[]});
      } else if(it.bl!=null) horizontal.push(chars[a]);
      a=b;
    }
    return {horizontal,vertical};
  }

  function group({page,w,render}) {
    const rows = new Map(), lines=[];
    for (const ch of page.chars) {
      const {size,bl}=page.items[ch.it], key=Math.round((bl??ch.box[3])*PC.S);
      if (!rows.has(key)) rows.set(key,[]);
      rows.get(key).push({c:ch.c,font:face(page.items[ch.it]),size,it:ch.it,adv:+(ch.box[2]-ch.box[0]).toFixed(2),box:ch.box.map(v=>Math.round(v*PC.S))});
    }
    function rule(x,z,y,b) {
      for (;x<=z;x++) {
        let n=0;
        for(let j=y;j<b;j++) if(render[j*w+x]<200) n++;
        if(n>.85*(b-y)) return true;
      }
      return false;
    }
    for(const row of rows.values()) {
      let l;
      for(const ch of row.sort((a,b)=>a.box[0]-b.box[0])) {
        const [x,y,z,b]=ch.box, prev=l?.chars.at(-1);
        if(!prev || x-l.box[2]>.5*(b-y) || (prev.it!==ch.it &&
          (x-l.box[2]>=2 || rule(l.box[2],x,y,b)))) {
          l={box:[...ch.box],chars:[]};
          lines.push(l);
        }
        l.chars.push(ch);
        l.box=PC.union([l.box,ch.box]);
      }
    }
    return lines;
  }

  // 赤を除いた標本上で平均を引き、濃度の倍率を正規化する。
  function correlation({w,h,render,scan,zone},[x,y,z,b],dx,dy,step=1,patch=null) {
    if(x+dx<0 || y+dy<0 || z+dx>w || b+dy>h) return -1;
    let n=0,a=0,c=0,aa=0,cc=0,ac=0;
    const off=dy*w+dx;
    for(let j=y;j<b;j+=step) for(let i=j*w+x;i<j*w+z;i+=step) {
      if(zone[i+off]) continue;
      const u=patch ? patch[(j-y)*(z-x)+i-j*w-x] : render[i],v=scan[i+off];
      n++; a+=u; c+=v; aa+=u*u; cc+=v*v; ac+=u*v;
    }
    if(n*step*step<(b-y)*(z-x)*.5) return -1;
    return (n*ac-a*c)/(Math.sqrt((n*aa-a*a)*(n*cc-c*c))||1);
  }

  // 横に伸び縮みさせた相関：成果物の x は、紙の x + dx + k·(x − xc) に当たる。
  function stretched({w,h,render,scan,zone},[x,y,z,b],dx,dy,k,xc,step=1) {
    if(y+dy<0 || b+dy>h) return -1;
    let n=0,a=0,c=0,aa=0,cc=0,ac=0,total=0;
    for(let j=y;j<b;j+=step) for(let i=x;i<z;i+=step) {
      total++;
      const X=Math.round(i+dx+k*(i-xc));
      if(X<0 || X>=w) continue;
      const q=(j+dy)*w+X;
      if(zone[q]) continue;
      const u=render[j*w+i],v=scan[q];
      n++; a+=u; c+=v; aa+=u*u; cc+=v*v; ac+=u*v;
    }
    if(n<total*.5) return -1;
    return (n*ac-a*c)/(Math.sqrt((n*aa-a*a)*(n*cc-c*c))||1);
  }

  // 対応する成果物の字形の中心を、その字を含む行に割り当てる。
  // 紙の行が変わる最初の対応字で切り、未対応の字は前後の部分に残す。
  function sections(lines,{pairs,ot,nt}) {
    if(!pairs?.length) return lines;
    const points=pairs.map(([i,j])=>{
      const [x,y]=PC.center(nt[j].box), [u,v]=PC.center(ot[i].box);
      return {x,y,line:ot[i].line,dx:u-x,dy:v-y};
    });
    // 紙の同じ行の中でも、字が増えた・減った所の前後ではずれが違う。字ごとのずれが今のかけらから半字以上離れ、
    // 次の対応のある字も同じだけずれているときは、そこで区切る（1字だけの対応の誤りでは区切らない）。
    const offsetOf=qs=>qs.length?[median(qs.map(q=>q.dx)),median(qs.map(q=>q.dy))]:null;
    return lines.flatMap(l=>{
      const parts=[];
      const hitsOf=l.chars.map(c=>{
        const [x,y,z,b]=c.box;
        const hits=points.filter(q=>x<=q.x && q.x<z && y<=q.y && q.y<b);
        return hits.filter(q=>q.line===hits[0]?.line);
      });
      const far=(o,p,c)=>o && p && Math.hypot(o[0]-p[0],o[1]-p[1])>.5*(c.box[3]-c.box[1]);
      for(const [k,c] of l.chars.entries()) {
        const hits=hitsOf[k];
        let part=parts.at(-1);
        const line=hits[0]?.line, here=offsetOf(hits);
        const next=hitsOf.slice(k+1).find(v=>v.length);
        const moved=part && part.line===line && far(here,offsetOf(part.offsets),c) && next && next[0].line===line && !far(offsetOf(next),here,c);
        if(!part || (line!=null && part.line!=null && line!==part.line) || moved) {
          part={chars:[],offsets:[],hit:[]};
          parts.push(part);
        }
        part.line??=line;
        part.chars.push(c);
        part.hit.push(hits.length>0);
        part.offsets.push(...hits);
      }
      // 区切るのは位置を合わせるためだけ。読むときは区切る前の行全体で描く（字が増えた・減った分だけ後ろの字が送られる）。
      const whole=parts.length>1?{chars:l.chars}:null;
      return parts.map(({chars,offsets,hit})=>{
        const box=PC.union(chars.map(c=>c.box));
        const hint=offsets.length ? ['dx','dy'].map(k=>Math.round(median(offsets.map(q=>q[k])))) : null;
        //   手がかりを裏づける対応字の数（手がかりから半字以内のずれを示すもの）
        const support=hint ? offsets.filter(q=>Math.hypot(q.dx-hint[0],q.dy-hint[1])<=.5*(box[3]-box[1])).length : 0;
        return whole?{box,chars,hint,support,hit,whole,start:l.chars.indexOf(chars[0])}:{box,chars,hint,support};
      });
    });
  }

  // 縦の列は回して元ページの下（split より下）に置く。ずれの向きが違うので、近さは同じ面の中だけで見る。
  const sameFace=(p,q,split)=>(p[1]>=split)===(q[1]>=split);
  function measureDrift(lines,split=Infinity) {
    // 隣の行・セルと同じだけずれているか。どの隣とも合わない行は、離れた似た所に合っただけかもしれない。
    // ただし紙の位置合わせのままの所（ずれ 0,0）は離れた所ではないので、隣のずれと並べて比べる相手にする
    // （組み直しの段落の頭の部分や、表の入れ替わった行のすぐ下の行は、隣がみな動いても自分は動いていない）。
    for(const l of lines) {
      const [x,y,z,b]=l.box, e=b-y;
      const near=lines.filter(q=>q!==l && sameFace(q.box,l.box,split) && (
        (Math.min(z,q.box[2])>Math.max(x,q.box[0]) && Math.abs(q.box[1]-y)<3*e) ||
        (Math.min(b,q.box[3])-Math.max(y,q.box[1])>.5*e && Math.max(q.box[0]-z,x-q.box[2])<3*e)));
      l.drift=near.length?Math.min(Math.hypot(l.dx,l.dy),...near.map(q=>Math.hypot(q.dx-l.dx,q.dy-l.dy)))/e:null;
    }
    // 紙の上で、読む順のすぐ前の行（周りとずれがそろう行）の直後に続けて見つかった行も、離れた所ではない
    // （組み直しで成果物の行の頭が紙の前の行の末尾へ送られた部分は、成果物の上の隣とはずれがそろわないが、紙の上では
    // 前の行の続きの所にある）。
    for(let n=1;n<lines.length;n++) {
      const l=lines[n], p=lines[n-1];
      if(!(l.drift>DRIFT) || !(p.drift===null || p.drift<=DRIFT) || !l.found || !p.found || !sameFace(p.box,l.box,split)) continue;
      const e=l.box[3]-l.box[1], a=l.found, b=p.found;
      const level=Math.min(a[3],b[3])-Math.max(a[1],b[1])>.5*Math.min(e,b[3]-b[1]), gap=a[0]-b[2];
      if(level && gap>=-.25*e && gap<=1.5*e) l.drift=Math.abs(a[1]-b[1])/e;
    }
  }

  function neighbourhood(sure,split=Infinity,none=[0,0]) {
    return function local(px,py) {
      const near=sure.filter(l=>sameFace(l.box,[px,py],split)).map(l=>{const [cx,cy]=PC.center(l.box); return {l,r:Math.hypot(cx-px,cy-py)};})
        .sort((a,b)=>a.r-b.r).slice(0,5).map(v=>v.l);
      if(!near.length) return none;
      return [median(near.map(l=>l.dx)),median(near.map(l=>l.dy))];
    };
  }

  function locate(d) {
    // 赤の芯とそのすぐ脇（PC.RED_EDGE）は紙の字が見えないので比べない。near は、読み（紙の字は何か）を言い切ってよいかを決める
    // ときに使う広めの幅（PC.RED_NEAR）。同じかどうかより、どの字かを当てるほうが赤の影響を受けやすい（「161」を「131」と読んだ）。
    d.zone=PC.morph(d.core,d.w,d.h,'dilate',PC.RED_EDGE||3,PC.RED_EDGE||3);
    d.near=PC.morph(d.core,d.w,d.h,'dilate',PC.RED_NEAR||7,PC.RED_NEAR||7);
    const lines=sections(group(d),d);
    // 区切った部分の境目の字の割り振り：対応のない字（紙の字の認識で対応が取れなかった字）は、上の sections では
    // 前の部分に付けている。組み直しで成果物の1行が紙の2行にまたがると、紙では次の行の頭にある字が前の部分に入り、
    // 前の部分のずれでは紙に合わず「違う」になり、次の部分は行の頭が欠ける。境目の前後の、対応のない字だけを、
    // 前後どちらの部分のずれで紙によく合うかで割り振り直す（字の並びの順は保ち、対応のある字は動かさない）。
    for(let n=0;n+1<lines.length;n++) {
      const A=lines[n], B=lines[n+1];
      //   紙の別の行へ続く境目（前後の縦のずれが半字より違う）で、どちらの部分のずれの見当も2字以上の対応で裏づけられている
      //   ときだけ。同じ行の中の境目では、前後のずれの所に同じ字の並びがあると（「藍雲藍雲」など）、字の認識の対応自体が
      //   隣の同じ字に付いていることがあり、割り振りの証拠にならない。
      if(!A.whole || A.whole!==B.whole || !A.hint || !B.hint || !A.hit || !B.hit || A.support<2 || B.support<2 ||
        Math.abs(A.hint[1]-B.hint[1])<=.5*(A.box[3]-A.box[1])) continue;
      const S=[...A.chars,...B.chars], lo=A.hit.lastIndexOf(true), hi=A.chars.length+B.hit.indexOf(true);
      if(lo<0 || hi<A.chars.length || hi-lo<2) continue;
      const fits=(c,[dx,dy])=>{
        let best=-1;
        for(let j=-2;j<=2;j++) for(let i=-2;i<=2;i++) best=Math.max(best,correlation(d,c.box,dx+i,dy+j));
        return best;
      };
      const a=S.map((c,i)=>i>lo && i<hi?fits(c,A.hint):0), b=S.map((c,i)=>i>lo && i<hi?fits(c,B.hint):0);
      const total=k=>{let v=0; for(let i=lo+1;i<hi;i++) v+=i<k?a[i]:b[i]; return v;};
      let cut=A.chars.length, top=total(cut);
      for(let k=lo+1;k<=hi;k++) { const v=total(k); if(v>top) {top=v; cut=k;} }
      if(cut===A.chars.length) continue;
      const hit=[...A.hit,...B.hit];
      A.chars=S.slice(0,cut); A.hit=hit.slice(0,cut); A.box=PC.union(A.chars.map(c=>c.box));
      B.chars=S.slice(cut); B.hit=hit.slice(cut); B.box=PC.union(B.chars.map(c=>c.box));
      B.start=A.whole.chars.indexOf(B.chars[0]);
    }
    function place(l) {
      const [x,y,z,b]=l.box, em=b-y;
      const gaps=lines.filter(q=>q.box[0]<z && q.box[2]>x)
        .map(q=>Math.abs(q.box[1]-y)).filter(v=>v>.7*em && v<3*em);
      const pitch=gaps.length?Math.min(...gaps):1.5*em;
      const step=Math.max(2,Math.round(em/10)), sample=Math.max(1,Math.floor(Math.sqrt(em*(z-x)/150)));
      const peaks=[];
      for(let j=-Math.ceil(3*pitch/step);j<=3*pitch/step;j++) {
        let best={score:-2};
        for(let i=-Math.ceil(2*em/step);i<=2*em/step;i++) {
          const dx=i*step,dy=j*step,score=correlation(d,l.box,dx,dy,sample);
          if(score>best.score) best={dx,dy,score};
        }
        peaks.push(best);
      }
      const fine=[];
      function refine({dx:x0,dy:y0}) {
        let best={dx:x0,dy:y0,score:-2};
        for(let dy=y0-step;dy<=y0+step;dy++) for(let dx=x0-step;dx<=x0+step;dx++) {
          const score=correlation(d,l.box,dx,dy,Math.max(1,sample>>1));
          if(score>best.score) best={dx,dy,score};
        }
        best.score=correlation(d,l.box,best.dx,best.dy);
        fine.push(best);
      }
      refine({dx:0,dy:0});
      peaks.sort((a,b)=>b.score-a.score).slice(0,6).forEach(refine);
      if(l.hint) { refine({dx:l.hint[0],dy:l.hint[1]}); l.atHint=fine.at(-1); }
      function choose() {
        fine.sort((a,b)=>b.score-a.score);
        const top=fine[0];
        Object.assign(l,top,{found:shift(l.box,top.dx,top.dy),
          alternatives:fine.filter((p,i)=>top.score-p.score<.025 &&
            fine.slice(0,i).every(q=>Math.hypot(q.dx-p.dx,q.dy-p.dy)>.5*em)) .slice(1)});
      }
      choose();
      l.fine=fine; l.refine=refine;
      l.retry=([dx,dy])=>{ refine({dx,dy}); choose(); if(globalThis.window?.__pcDebugLines) l.dbgFine={hint:[dx,dy],fine:fine.slice(0,6).map(f=>[f.dx,f.dy,+f.score.toFixed(3)])}; };
    }
    lines.forEach(place);
    // 段落の組み直し：字が増えた・減った段落の後ろの行は、成果物の1行が紙では2行にまたがる（前半が紙の行の末尾、
    // 後半が次の行の頭）。紙の字の認識（OCR）の対応があれば上の sections で分けるが、対応は紙の画像の描き方で
    // 揺れる（ブラウザとそれ以外で結果が変わる）。うまく見つからない行は、行の照合の証拠だけで分け直す：
    // 切れ目ごとに、前半を段の右端、後半を段落の左端にそろえ、縦の位置だけを探す。両方がふつうの行と同じくらい
    // よく見つかり、後半が前半のちょうど1行下にあるときだけ分ける（それぞれ2字以上）。
    {
      const level=distribution(lines.map(l=>l.score)), good=level.mid-2*level.mad;
      for(let n=0;n<lines.length;n++) {
        const l=lines[n];
        if(l.whole || l.chars.length<4 || l.score>=good) continue;
        const [x,y,z,b]=l.box, em=b-y;
        //   同じ段の行（横に重なり、字の大きさが同じ）から、段の右端と行の送りを測る
        const column=lines.filter(q=>q!==l && q.box[0]<z && q.box[2]>x && Math.abs((q.box[3]-q.box[1])-em)<=.15*em);
        if(column.length<2) continue;
        const right=Math.max(z,...column.map(q=>q.box[2]));
        const gaps=column.map(q=>Math.abs(q.box[1]-y)).filter(v=>v>.7*em && v<3*em);
        const pitch=gaps.length?Math.min(...gaps):1.5*em, step=Math.max(2,Math.round(em/10));
        //   紙と成果物で行の両端の空きが少し違う（両端揃え）ので、横は半字まで探す
        //   粗く（step おき）探した上位3か所を、1画素ずつ詰めてから採点する（細い画は数画素のずれで合い方が大きく下がる）
        const best=(box,dx0)=>{
          const sample=Math.max(1,Math.floor(Math.sqrt(em*(box[2]-box[0])/150))), rows=[];
          for(let j=-Math.ceil(3*pitch/step);j<=3*pitch/step;j++) {
            let row={score:-2};
            for(let i=-Math.ceil(em/2/step);i<=em/2/step;i++) {
              const dx=dx0+i*step, dy=j*step, score=correlation(d,box,dx,dy,sample);
              if(score>row.score) row={dx,dy,score};
            }
            rows.push(row);
          }
          let top={score:-2};
          for(const {dx:x0,dy:y0} of rows.sort((u,v)=>v.score-u.score).slice(0,3)) {
            let f={score:-2};
            for(let dy=y0-step;dy<=y0+step;dy++) for(let dx=x0-step;dx<=x0+step;dx++) {
              const score=correlation(d,box,dx,dy,Math.max(1,sample>>1));
              if(score>f.score) f={dx,dy,score};
            }
            f.score=correlation(d,box,f.dx,f.dy);
            if(f.score>top.score) top=f;
          }
          return top;
        };
        let pick=null;
        for(let k=2;k<=l.chars.length-2;k++) {
          const A=l.chars.slice(0,k), B=l.chars.slice(k);
          const boxA=PC.union(A.map(c=>c.box)), boxB=PC.union(B.map(c=>c.box));
          const p=best(boxA,Math.round(right-boxA[2])), q=best(boxB,Math.round(x-boxB[0]));
          if(p.score<good || q.score<good) continue;
          if(q.dy-p.dy<.6*pitch || q.dy-p.dy>1.6*pitch) continue;
          const score=(p.score*A.length+q.score*B.length)/l.chars.length;
          if(!pick || score>pick.score) pick={k,score,p,q,boxA,boxB,A,B};
        }
        if(!pick || pick.score<=l.score) continue;
        const whole={chars:l.chars};
        const parts=[[pick.A,pick.boxA,pick.p],[pick.B,pick.boxB,pick.q]].map(([chars,box,o])=>
          ({box,chars,hint:[o.dx,o.dy],paired:true,whole,start:l.chars.indexOf(chars[0])}));
        parts.forEach(place);
        lines.splice(n,1,...parts);
        n++;
      }
    }
    // 一巡目の相関で確かな行を選び、同じ近傍のずれも候補にする。
    // 更新順に依存しないよう、先に全行の候補を求める。
    if(d.pairs?.length) {
      measureDrift(lines,d.split);
      const level=distribution(lines.map(l=>l.score));
      const sure=lines.filter(l=>l.score>=level.mid-2*level.mad && !l.alternatives.length &&
        (l.drift===null || l.drift<=DRIFT) && !l.chars.some(c=>{
          const [x,y,z,b]=shift(c.box,l.dx,l.dy);
          for(let j=y;j<b;j++) if(d.zone.subarray(j*d.w+x,j*d.w+z).some(Boolean)) return true;
          return false;
        }));
      const local=neighbourhood(sure,d.split);
      const hints=lines.map(l=>local(...PC.center(l.box)));
      lines.forEach((l,i)=>l.retry(hints[i]));
    }
    // 内容だけでは位置が決まらない行（離れた候補がほぼ同点。表の「1年」のように短い行・同じ字の並ぶ行）は、
    // 同じ段に並ぶ隣の行・セルも含めた範囲で候補を比べ直す（同じ段の隣は同じだけずれるので、隣の字が位置を決める）。
    for(const l of lines) {
      if(!l.alternatives.length) continue;
      const [x,y,z,b]=l.box, em=b-y;
      //   隣は、同じ段(縦に半分以上重なる)で左右それぞれいちばん近い行(表のセルは離れているので10字分まで)
      //   同じ行を分けた部分で、字の認識の対応が紙の別の行を指すもの（組み直しで紙の次の行へ続く所。前後のずれの見当の
      //   縦の差が半字より大きい）は、紙の上で違う行にあるので隣にしない。同じ紙の行の中で分けた部分は隣にする（表の
      //   セルが同じ字の取り違えで分かれたときは、分けた部分どうしも同じだけずれている）。
      const apart=q=>l.whole && q.whole===l.whole && l.hint && q.hint && Math.abs(l.hint[1]-q.hint[1])>.5*em;
      const level=lines.filter(q=>q!==l && sameFace(q.box,l.box,d.split) && !apart(q) &&
        Math.min(q.box[3],b)-Math.max(q.box[1],y)>.5*Math.min(em,q.box[3]-q.box[1]));
      const side=(gap)=>level.map(q=>[gap(q),q]).filter(([g])=>g>=0 && g<10*em).sort((p,q)=>p[0]-q[0])[0]?.[1];
      const row=[side(q=>x-q.box[2]),side(q=>q.box[0]-z)].filter(Boolean);
      if(!row.length) continue;
      const all=[l,...row], box=[Math.min(...all.map(q=>q.box[0])),Math.min(...all.map(q=>q.box[1])),Math.max(...all.map(q=>q.box[2])),Math.max(...all.map(q=>q.box[3]))];
      const cands=[];
      for(const f of [...l.fine].sort((p,q)=>q.score-p.score))
        if(cands.every(c=>Math.hypot(c.dx-f.dx,c.dy-f.dy)>.5*em)) cands.push({...f,wide:correlation(d,box,f.dx,f.dy)});
      cands.sort((p,q)=>q.wide-p.wide);
      const top=cands[0];
      Object.assign(l,{dx:top.dx,dy:top.dy,score:top.score,found:shift(l.box,top.dx,top.dy),
        alternatives:cands.slice(1).filter(p=>top.wide-p.wide<.025)});
    }
    // 内容でも隣のセルでも位置が決まらない行（同じ並びの行・セルが表に繰り返し出る）は、周りの確かな行と同じだけ
    // ずれた所を選ぶ。紙は成果物をほぼそのまま写したもので、表のセルは組み直しでも動かないので、紙の上でも周りと
    // 同じだけずれているはず。点数がほぼ同じ候補のうち、周りのずれ（近い確かな5行の中央値）から半字以内のものが
    // 1つだけなら、その所で確かめる（その所の紙にも同じ字が同じくらいよく見えているので、そこで比べてよい）。
    {
      measureDrift(lines,d.split);
      const level=distribution(lines.map(l=>l.score));
      const sure=lines.filter(l=>l.score>=level.mid-2*level.mad && !l.alternatives.length &&
        (l.drift===null || l.drift<=DRIFT) && !l.chars.some(c=>{
          const [x,y,z,b]=shift(c.box,l.dx,l.dy);
          for(let j=Math.max(0,y);j<Math.min(d.h,b);j++) if(d.zone.subarray(j*d.w+Math.max(0,x),j*d.w+Math.min(d.w,z)).some(Boolean)) return true;
          return false;
        }));
      const local=neighbourhood(sure,d.split,null), good=level.mid-2*level.mad;
      // 組み直しで分けた行の部分（紙の字の認識の対応が2字以上そろうもの、または「前半は段の右端・後半はその1行下の
      // 左端」という並びで分けたもの）は、分けたときの位置が内容とは別の証拠になる。頁に何度も出る短い並び（「並べま」
      // など）は、内容の点数だけでは別の行の同じ字にわずかに勝つので、分けたときの位置でもふつうの行と同じ物差しで
      // よく合っていれば、その位置で確かめる。ただし組み直しは字を隣の行へ送るだけなので、縦のずれが周りの確かな行の
      // ずれから2字分を超えて離れる位置は採らない（表には同じ数字の並びが何度も出て、対応字ごと別のセルを指すことがある）。
      // 内容で選んだ位置が周りのずれとそろっているときは、そちらが正しい（同じ字の並びでは対応字が1字ずれて付く）ので動かさない。
      // 周りの行と違うずれ方をするのが組み直しの行なので、採った行は下の「周りのずれ」でも動かさない。
      for(const l of lines) {
        const h=l.atHint, em=l.box[3]-l.box[1];
        if(!(l.paired || l.support>=2) || !h || h.score<good || Math.hypot(l.dx-h.dx,l.dy-h.dy)<=.5*em) continue;
        const at=local(...PC.center(l.box));
        if(!at || Math.hypot(l.dx-at[0],l.dy-at[1])<=DRIFT*em || Math.abs(h.dy-at[1])>2*em) continue;
        Object.assign(l,{dx:h.dx,dy:h.dy,score:h.score,found:shift(l.box,h.dx,h.dy),alternatives:[],byHint:true});
      }
      // 字の形によって、紙と成果物の合い方の高さは違う（表の多い紙で、同じ頁の同じ字のセルの中央値が字ごとに .77〜.85 と分かれた）。頁に同じ並びの行が3行以上
      // あり、周りとそろった所で合っているときは、その並びの合い方（中央値−2×散らばり）も物差しにする。
      const textOf=l=>l.chars.map(c=>c.c).join(''), same=new Map();
      for(const q of lines) if((q.drift===null || q.drift<=DRIFT) && !q.alternatives.length && !q.byHint) {
        const t=textOf(q); if(!same.has(t)) same.set(t,[]); same.get(t).push(q);
      }
      const goodFor=l=>{
        const ref=(same.get(textOf(l))||[]).filter(q=>q!==l).map(q=>q.score);
        if(ref.length<3) return good;
        const own=distribution(ref);
        return Math.min(good,own.mid-2*own.mad);
      };
      for(const l of lines) {
        if(l.byHint) continue;
        const at=local(...PC.center(l.box));
        if(!at) continue;
        const em=l.box[3]-l.box[1], home=p=>Math.hypot(p.dx-at[0],p.dy-at[1])<=DRIFT*em;
        let p=null;
        if(l.alternatives.length) {
          const near=[{dx:l.dx,dy:l.dy,score:l.score},...l.alternatives].filter(home);
          if(near.length===1) p=near[0];
        }
        // 点数がいちばんの所が周りのずれと合わないときも同じ。表の同じ字のセル（「●」「-」など）は、
        // 小さな枠の相関が紙の汚れや罫線の写り込みで数分（.02〜.09）揺れるので、隣の同じ字のセルが
        // わずかに上回ることがある。周りと同じだけずれた所の紙にも、ふつうの行と同じ物差し（ページの点数の
        // 中央値−2×散らばり、同じ並びの行が頁に3行以上あればその並びの物差しのうち緩い方）でよく合う字が見えて
        // いれば、そこで確かめる（そこの字が違えば、後の読みで違いとして出る）。見えていなければ動かさない
        // （その行は後で「周りとずれている」として画像で確かめる）。
        if(!p && !home(l)) {
          l.refine({dx:Math.round(at[0]),dy:Math.round(at[1])});
          const ok=goodFor(l);
          p=l.fine.filter(f=>home(f) && f.score>=ok).sort((u,v)=>v.score-u.score)[0]||null;
        }
        if(!p) continue;
        Object.assign(l,{dx:p.dx,dy:p.dy,score:p.score,found:shift(l.box,p.dx,p.dy),alternatives:[],byNeighbours:true});
      }
      // それでも離れた候補がほぼ同点で残る行（頁に何度も出る並び「並べます。」など）は、紙の同じ場所に対応できる
      // 成果物の行は1つだけ、という原則で絞る：候補の所の紙の字が、すでに位置の決まった行（候補が1つで、周りと
      // そろう行）の字で、その行がそこの紙にこの行と同じくらい（点数の差 .05 まで）よく合っていれば、そこは同じ並びが
      // 別の行にも出ているだけで、この行の場所ではない（その行の方がそこによく合わなければ、そこの字はこの行のもので
      // その行の方が違うのかもしれないので除かない）。残る候補が1つだけならそこで確かめる。同じ行を分けた部分どうしは、
      // 境目で字を足した・消した分だけ重なりうるので除かない。
      measureDrift(lines,d.split);
      const owned=lines.filter(q=>!q.alternatives.length && (q.drift===null || q.drift<=DRIFT));
      const area2=q=>(q[2]-q[0])*(q[3]-q[1]);
      const cross=(p,q)=>Math.max(0,Math.min(p[2],q[2])-Math.max(p[0],q[0]))*Math.max(0,Math.min(p[3],q[3])-Math.max(p[1],q[1]));
      for(const l of lines) {
        if(!l.alternatives.length) continue;
        const free=[{dx:l.dx,dy:l.dy,score:l.score},...l.alternatives].filter(p=>{
          const f=shift(l.box,p.dx,p.dy);
          return !owned.some(q=>q!==l && !(l.whole && q.whole===l.whole) && q.score>=p.score-.05 &&
            cross(q.found,f)>=.5*Math.min(area2(q.found),area2(f)));
        });
        if(free.length!==1) continue;
        const p=free[0];
        Object.assign(l,{dx:p.dx,dy:p.dy,score:p.score,found:shift(l.box,p.dx,p.dy),alternatives:[],byOwners:true});
      }
    }
    for(const l of lines) {delete l.retry; delete l.fine; delete l.refine; delete l.atHint;}
    return lines;
  }
  function distribution(values) {
    const mid=median(values);
    return {mid,mad:median(values.map(v=>Math.abs(v-mid)))};
  }

  // 成果物の同じ書体・大きさ・字幅の字を見本帳にし、期待した字が他の字より合うかを見る。
  function descriptor(img,w,[x,y,z,b],dx=0,dy=0,n=6,mask=null) {
    const v=new Float64Array(n*n), cw=(z-x)/n, ch=(b-y)/n;
    for(let j=y;j<b;j++) for(let i=x;i<z;i++) {
      if(mask?.[(j-y)*(z-x)+i-x]) continue;
      v[Math.min(n-1,Math.floor((j-y)/ch))*n+Math.min(n-1,Math.floor((i-x)/cw))]+=255-img[(j+dy)*w+i+dx];
    }
    let m=0; for(const t of v) m+=t; m/=v.length;
    let q=0; for(let i=0;i<v.length;i++) {v[i]-=m; q+=v[i]*v[i];}
    q=Math.sqrt(q)||1; for(let i=0;i<v.length;i++) v[i]/=q;
    return v;
  }
  function discriminate(d,lines) {
    const {w,h,render,scan,zone}=d, books=new Map(), faces=new Map();
    // 同じ大きさ・字幅の見本を優先し、足りない字だけ別サイズから補う。
    const key=ch=>[ch.font,ch.size,ch.adv].join('|');
    for(const l of lines) for(const ch of l.chars) {
      if(!books.has(key(ch))) books.set(key(ch),new Map());
      const book=books.get(key(ch));
      if(book.has(ch.c)) continue;
      const g={c:ch.c,size:ch.size,box:ch.box,vec:descriptor(render,w,ch.box)};
      book.set(ch.c,g);
      if(!faces.has(ch.font)) faces.set(ch.font,[]);
      faces.get(ch.font).push(g);
    }
    // 画素中心を対応させて双線形補間する。比較時は同じ相関とずれ幅を使う。
    const expanded=new Map();
    function candidates(ch) {
      const [x,y,z,b]=ch.box, width=z-x,height=b-y;
      const k=key(ch)+'|'+width+'|'+height;
      if(expanded.has(k)) return expanded.get(k);
      const book=new Map(books.get(key(ch)));
      for(const g of faces.get(ch.font)) {
        if(g.size===ch.size || book.has(g.c)) continue;
        const [u,v,r,t]=g.box, patch=new Float32Array(width*height);
        for(let j=0;j<height;j++) {
          const sy=Math.max(v,Math.min(t-1,v+(j+.5)*(t-v)/height-.5));
          const j0=Math.floor(sy), j1=Math.min(t-1,j0+1), fy=sy-j0;
          for(let i=0;i<width;i++) {
            const sx=Math.max(u,Math.min(r-1,u+(i+.5)*(r-u)/width-.5));
            const i0=Math.floor(sx), i1=Math.min(r-1,i0+1), fx=sx-i0;
            const top=render[j0*w+i0]*(1-fx)+render[j0*w+i1]*fx;
            const bottom=render[j1*w+i0]*(1-fx)+render[j1*w+i1]*fx;
            patch[j*width+i]=top*(1-fy)+bottom*fy;
          }
        }
        book.set(g.c,{c:g.c,patch,vec:descriptor(patch,width,[0,0,width,height])});
      }
      expanded.set(k,book);
      return book;
    }
    const same=new Map();
    const plain={w,h,render,scan:render,zone:new Uint8Array(0)};
    const likeness=(a,b)=>{
      if(!same.has(a)) same.set(a,new Map());
      const cache=same.get(a), k=b;
      if(!cache.has(k)) {
        let v=-1;
        for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++)
          v=Math.max(v,b.patch ? correlation(plain,a.box,i,j,1,b.patch)
            : correlation(plain,a.box,b.box[0]-a.box[0]+i,b.box[1]-a.box[1]+j));
        cache.set(k,v);
      }
      return cache.get(k);
    };
    // 同じ字幅の字がほかにない字（「，」「／」「m」など）の比べ相手：同じ書体・大きさの、字幅の違う字を、字の中心をそろえて置く。
    const spares=new Map();
    function spare(ch) {
      const [x,y,z,b]=ch.box, W=z-x, H=b-y, k=key(ch)+'|'+W+'|'+H;
      if(!spares.has(k)) {
        const list=[];
        for(const g of faces.get(ch.font)) {
          if(g.size!==ch.size || g.c===ch.c || list.some(v=>v.c===g.c)) continue;
          const [u,v,r,t]=g.box, off=Math.round((r-u-W)/2);
          let ground=0;
          for(let j=v;j<t;j++) for(let i=u;i<r;i++) ground=Math.max(ground,render[j*w+i]);
          const patch=new Float32Array(W*H).fill(ground);
          for(let j=0;j<Math.min(H,t-v);j++) for(let i=0;i<W;i++) if(i+off>=0 && i+off<r-u) patch[j*W+i]=render[(v+j)*w+u+i+off];
          list.push({c:g.c,patch});
        }
        spares.set(k,list);
      }
      return spares.get(k);
    }
    // 赤にかかった字が、見える所だけで成果物の字と言い切れる度合い。見本帳の似た字それぞれについて、紙との合い方の差を、
    // 見える所での2つの字形の違い（1−似かた）で割り、いちばん小さいものを返す。見える所では区別がつかない字（似かたが1に近い）が
    // あれば差はほぼ0になり、言い切れない。1に近いほど、どの字と比べても成果物の字だと言える。
    function lead(ch,rivals,mask) {
      const [x,y,z,b]=ch.box, W=z-x, H=b-y, seen=[];
      for(let k=0;k<W*H;k++) if(!mask[k]) seen.push(k);
      const n=seen.length, paper=new Float64Array(n), own=new Float64Array(n), pic=new Float64Array(n);
      const cut=(out,img,w0,x0,y0,h0,patch)=>{
        for(let k=0;k<n;k++) {
          const X=x0+seen[k]%W, Y=y0+Math.floor(seen[k]/W);
          out[k]=X<0 || Y<0 || X>=w0 || Y>=h0 ? (patch?255:0) : img[Y*w0+X];
        }
        return out;
      };
      const match=(p,q)=>{
        let a=0,c=0,aa=0,cc=0,ac=0;
        for(let k=0;k<n;k++) {a+=p[k]; c+=q[k]; aa+=p[k]*p[k]; cc+=q[k]*q[k]; ac+=p[k]*q[k];}
        return (n*ac-a*c)/(Math.sqrt((n*aa-a*a)*(n*cc-c*c))||1);
      };
      cut(paper,scan,w,x+ch.at[0],y+ch.at[1],h); cut(own,render,w,x,y,h);
      const best=(g,targets)=>{
        const top=targets.map(()=>-1);
        for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++) {
          if(g.patch) cut(pic,g.patch,W,i,j,H,true); else cut(pic,render,w,g.box[0]+i,g.box[1]+j,h);
          targets.forEach((t,k)=>{top[k]=Math.max(top[k],match(pic,t));});
        }
        return top;
      };
      const [self]=best(ch,[paper]);
      let least=null;
      for(const g of rivals) {
        const [score,like]=best(g,[paper,own]), v=(self-score)/Math.max(.05,1-like);
        if(least===null || v<least) least=v;
      }
      return least;
    }
    for(const l of lines) for(const ch of l.chars) {
      ch.rival=null; ch.lead=null; ch.seen=0;
      // 赤で一部が隠れた字も、見える所が半分以上あれば見分ける（相関は隠れた画素を数えない）。
      // 候補の絞り込みの特徴も、紙で隠れた所を見本の側でも除いて比べる。
      if(!ch.at || ch.visible<.5) continue;
      const book=candidates(ch), own=book.get(ch.c), [x,y,z,b]=ch.box;
      if(x+ch.at[0]<0 || y+ch.at[1]<0 || z+ch.at[0]>w || b+ch.at[1]>h) continue;
      let mask=null;
      if(ch.hidden) {
        mask=new Uint8Array((z-x)*(b-y));
        for(let j=y;j<b;j++) for(let i=x;i<z;i++) mask[(j-y)*(z-x)+i-x]=zone[(j+ch.at[1])*w+i+ch.at[0]];
      }
      const vec=descriptor(scan,w,ch.box,ch.at[0],ch.at[1],6,mask);
      const vecOf=g=>!mask?g.vec:g.patch?descriptor(g.patch,z-x,[0,0,z-x,b-y],0,0,6,mask)
        :descriptor(render,w,[g.box[0],g.box[1],g.box[0]+z-x,g.box[1]+b-y],0,0,6,mask);
      const near=[...book.values()].filter(g=>g.c!==ch.c)
        .map(g=>({g,s:vecOf(g).reduce((t,v,i)=>t+v*vec[i],0)})).sort((a,b)=>b.s-a.s).slice(0,mask?12:4);
      //   見える割合は、比べた位置（ch.at）で数え直す（行の位置から数えた visible とは少し違うことがある）
      if(mask) {
        ch.seen=1-mask.reduce((s,v)=>s+v,0)/mask.length;
        ch.lead=lead(ch,near.length?near.map(v=>v.g):spare(ch),mask);
      }
      near.length=Math.min(near.length,4);
      for(const {g} of near) {
        const like=likeness(g.patch ? ch : own,g);
        if(like>.97) continue;
        let best=-1;
        for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++)
          best=Math.max(best,g.patch ? correlation(d,ch.box,ch.at[0]+i,ch.at[1]+j,1,g.patch)
            : correlation(d,g.box,x-g.box[0]+ch.at[0]+i,y-g.box[1]+ch.at[1]+j));
        if(!ch.rival || best>ch.rival.score) ch.rival={c:g.c,score:best,like};
      }
    }
  }

  function blur(img,w,h,sigma) {
    if(sigma<=0) return img;
    const r=Math.ceil(3*sigma), k=[];
    for(let i=-r;i<=r;i++) k.push(Math.exp(-i*i/(2*sigma*sigma)));
    const sum=k.reduce((a,b)=>a+b,0), tmp=new Float32Array(w*h), out=new Uint8Array(w*h);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      let v=0;
      for(let i=-r;i<=r;i++) v+=k[i+r]*img[y*w+Math.min(w-1,Math.max(0,x+i))];
      tmp[y*w+x]=v/sum;
    }
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      let v=0;
      for(let i=-r;i<=r;i++) v+=k[i+r]*tmp[Math.min(h-1,Math.max(0,y+i))*w+x];
      out[y*w+x]=Math.round(v/sum);
    }
    return out;
  }
  // 紙はぼけている。成果物の字をくっきりのまま比べると、画数の多い字や似た字ほど不利になる。
  // 確かに見つかった行で、成果物をどれだけぼかすと紙にいちばん似るかを測り、そのぼかしで比べる。
  function soften(d,lines) {
    const {w,h}=d, level=distribution(lines.map(l=>l.score));
    const sample=lines.filter(l=>l.score>=level.mid && !l.alternatives.length).slice(0,60);
    let best={sigma:0,score:-2,render:d.render};
    for(const sigma of [0,.6,1,1.4,1.8,2.4,3]) {
      const render=blur(d.render,w,h,sigma), e={...d,render};
      let t=0;
      for(const l of sample) t+=correlation(e,l.box,l.dx,l.dy);
      t/=sample.length||1;
      if(t>best.score) best={sigma,score:t,render};
      else break;
    }
    return best;
  }

  // 地（白）からの濃さ。参考行ごとの総量比で紙を絵の濃さに合わせる。
  function inkMetric({scan,render,w,h,zone},reference) {
    const ratios=[];
    let total=0,count=0;
    for(const {box:[x,y,z,b],dx,dy,chars} of reference) {
      let paper=0,picture=0;
      for(let j=y;j<b;j++) for(let i=x;i<z;i++) {
        const k=(j+dy)*w+i+dx;
        if(i<0 || i>=w || j<0 || j>=h || i+dx<0 || i+dx>=w || j+dy<0 || j+dy>=h || zone[k]) continue;
        paper+=255-scan[k];
        picture+=255-render[j*w+i];
      }
      if(picture>0) ratios.push(paper/picture);
      total+=picture;
      count+=chars.length;
    }
    const ratio=median(ratios), average=total/count;
    // 小窓の境界をまたいだずれも許す。膨張は窓で切る前の画像上で行う。
    function peak(img,width,height,x,y,mask) {
      let max=0;
      for(let j=Math.max(0,y-1);j<=Math.min(height-1,y+1);j++)
        for(let i=Math.max(0,x-1);i<=Math.min(width-1,x+1);i++) {
          const k=j*width+i;
          if(!mask?.[k]) max=Math.max(max,255-img[k]);
        }
      return max;
    }
    return function unexplained([x,y,z,b],dx,dy,img=render,width=w) {
      const height=img.length/width;
      if(!(ratio>0 && average>0) || x<0 || y<0 || z>width || b>height ||
         x+dx<0 || y+dy<0 || z+dx>w || b+dy>h) return Infinity;
      let sum=0;
      for(let j=y;j<b;j++) for(let i=x;i<z;i++) {
        const u=i+dx,v=j+dy,k=v*w+u;
        if(zone[k]) continue;
        const paper=(255-scan[k])/ratio,picture=255-img[j*width+i];
        if(paper>picture) sum+=Math.max(0,paper-peak(img,width,height,i,j));
        if(picture>paper) sum+=Math.max(0,picture-peak(scan,w,h,u,v,zone)/ratio);
      }
      return sum/average;
    };
  }

  // 行の高さを一辺とする正方形を、半辺ずつずらして窓内に取る。
  function squareErrors(width,side,score) {
    const values=[];
    for(let i=0;Math.round(i*side/2)+side<=width;i++)
      values.push(score(Math.round(i*side/2)));
    return values;
  }

  // 違う所を読む：成果物の同じ書体・大きさの字（紙と同じだけぼかしたもの）を並べて候補を描き、紙と比べる。
  // 候補は、違う範囲の字の1字置き換え・1字削除・1字追加・隣り合う2字の入れ替え。
  // 読み違いは読めないより悪いので、1位が2位にも「そのまま」にも、ページで測った見分けの幅以上に勝つときだけ読めたとする。
  // 赤にかかる所の読み text（範囲 [lo,hi) の紙の字の並び）を言い切ってよいか。読みの候補は1字の変化だけなので、正しい候補がない
  // （2字以上違う）ことがある。ふつうはどの候補も小窓で合わずに落ちるが、赤にかかる所は小窓で見ないので、似た候補が残る
  // （「161」が「31」になった所で、取り消し線の下を「131」と読んだ）。読んだ字を1字ずつほかの字に替えた並びとも比べ、どれにも
  // need 以上の差で勝つときだけよいとする（替えても差が出ない字は、比べる窓の外にあって確かめられていない）。
  // 読みの物差しを測ってあるのは6字まで（MAXM）なので、それより長い並びは言い切らない。
  function decided(read,l,lo,hi,text,need) {
    if(!text.length) return true;
    if(text.length>6) return false;
    const c0=l.chars[Math.min(lo,l.chars.length-1)], book=[...(read.atlas.get(c0.font+'|'+c0.size)?.keys()||[])], mine=text.join('');
    const others=text.flatMap((t,i)=>book.filter(g=>g!==t).map(g=>[...text.slice(0,i),g,...text.slice(i+1)].join('')));
    const found=read.hypotheses(l,lo,hi,[mine,...others],true).filter(v=>v.kind==='外の仮説'), own=found.find(v=>v.to===mine);
    return !!own && !found.some(v=>v!==own && own.score-v.score<need);
  }

  function reader(e,lines,measure=inkMetric(e,[])) {
    const {w,h,render,scan,zone}=e, atlas=new Map(), images=new Map();
    // 字の枠に入らない描画のインク（表の罫線・囲み・図）。候補は字だけを描くので、比べる所から外す
    // （外さないと、表の中や囲みの近くでは、正しい候補も罫線の分だけ低く出る）。紙との位置の揺れの分だけ広げる。
    const furniture=(()=>{
      const inChar=new Uint8Array(w*h), out=new Uint8Array(w*h);
      for(const l of lines) for(const c of l.chars) {
        const [x,y,z,b]=c.box.map(Math.round);
        for(let j=Math.max(0,y-1);j<Math.min(h,b+1);j++) inChar.fill(1,j*w+Math.max(0,x-1),j*w+Math.min(w,z+1));
      }
      for(let i=0;i<w*h;i++) out[i]=render[i]<190 && !inChar[i]?1:0;
      //   7×7 に広げる（横・縦の順に3画素ずつ）
      const R=3, tmp=new Uint8Array(w*h), grown=new Uint8Array(w*h);
      for(let j=0;j<h;j++) for(let i=0;i<w;i++) if(out[j*w+i]) tmp.fill(1,j*w+Math.max(0,i-R),j*w+Math.min(w,i+R+1));
      for(let j=0;j<h;j++) for(let i=0;i<w;i++) if(tmp[j*w+i]) for(let y=Math.max(0,j-R);y<=Math.min(h-1,j+R);y++) grown[y*w+i]=1;
      return grown;
    })();
    for(const l of lines) for(const c of l.chars) {
      if(c.hidden) continue;
      const k=c.font+'|'+c.size;
      if(!atlas.has(k)) atlas.set(k,new Map());
      const prev=atlas.get(k).get(c.c);
      if(!prev || c.adv>prev.adv) atlas.get(k).set(c.c,c);
    }
    // 字の画像を width 画素の幅に引き伸ばす（表の中で横に縮めた字にも合わせるため）。
    function image(c,width) {
      const key=c.font+'|'+c.size+'|'+c.c+'|'+width+'|'+c.box.join(',')+'|'+c.height;
      if(images.has(key)) return images.get(key);
      const [x,y,z,b]=c.box, gw=z-x, gh=c.height||b-y, out=new Float32Array(width*gh);
      // 字の画像は地の色ごと切り出される（網掛けのセルなど）。地の濃さを引いてインクだけにし、白地に置く。
      let paper=0;
      for(let j=y;j<b;j++) for(let i=x;i<z;i++) paper=Math.max(paper,render[j*w+i]);
      for(let j=0;j<gh;j++) for(let i=0;i<width;i++) {
        const sx=Math.min(gw-1,Math.max(0,(i+.5)*gw/width-.5)), i0=Math.floor(sx), f=sx-i0, i1=Math.min(gw-1,i0+1);
        const sy=c.height?Math.max(y,Math.min(b-1,y+(j+.5)*(b-y)/gh-.5)):y+j;
        const row=k=>(1-f)*render[k*w+x+i0]+f*render[k*w+x+i1];
        const v=Number.isInteger(sy)?row(sy):row(Math.floor(sy))*(Math.ceil(sy)-sy)+row(Math.ceil(sy))*(sy-Math.floor(sy));
        out[j*width+i]=255-Math.max(0,paper-v);
      }
      const v={w:width,h:gh,d:out};
      images.set(key,v);
      return v;
    }
    function natural(c) {return atlas.get(c.font+'|'+c.size)?.get(c.c)?.adv||c.adv;}
    // 段落の途中で行末まで詰まった行の、次の行の頭の字（成果物の側）。行の中で字数が変わると、紙と成果物で
    // 行末の字が次の行へ送られたり戻ったりする（組み直し）。行が短くなる候補では、空いた行末に次の行の頭の字が来る。
    const nextOf=(()=>{
      const rows=[...new Set(lines.filter(l=>!l.vertical && l.status!=='vertical').map(l=>l.whole?.chars||l.chars))].filter(C=>C.length);
      const out=new Map();
      for(const C of rows) {
        const [x0,y0,,y1]=C[0].box, em=y1-y0, end=C.at(-1).box[2], key=C.at(-1).font+'|'+C.at(-1).size;
        let best=null;
        for(const D of rows) {
          if(D===C) continue;
          const dy=D[0].box[1]-y0;
          if(dy<.9*em || dy>2.5*em) continue;
          if(D[0].font+'|'+D[0].size!==key) continue;
          if(D[0].box[0]<x0-.5*em || D[0].box[0]>x0+1.5*em) continue;
          if(!best || dy<best[0]) best=[dy,D];
        }
        //   行末まで詰まっている（次の行より行末が手前で終わっていない）ときだけ、段落の続きとみなす。
        //   同じ高さで右に別の行があり、その頭まで字3つ分より空いているときは、行末の先に字が入る余地がある（表の
        //   次のセルなど）。折り返しは起きないので続きとみなさない（続きとみなすと読みの窓を行末で切り、字を足す候補が
        //   行末の字を窓の外へ押し出して、比べられないまま得をする）。段の間のふつうの空き（字1〜2つ分）はこれより狭い。
        const right=rows.filter(D=>D!==C && D[0].box[0]>=end && Math.min(D[0].box[3],y1)-Math.max(D[0].box[1],y0)>.5*em)
          .reduce((v,D)=>Math.min(v,D[0].box[0]),Infinity);
        if(best && end>=best[1].at(-1).box[2]-em && (right===Infinity || right-end<=3*em)) out.set(C,best[1].slice(0,3));
      }
      return out;
    })();
    // 字の並びを描く。items: {c, width(画素), gap(次の字までの空き)}
    function draw(items,W,H) {
      const canvas=new Float32Array(W*H).fill(255);
      let x=0;
      for(const it of items) {
        if(x>=W) break;
        const g=image(it.c,Math.max(1,Math.round(it.width)));
        const X=Math.round(x);
        for(let j=0;j<Math.min(H,g.h);j++) for(let i=0;i<g.w && X+i<W;i++)
          if(X+i>=0) canvas[j*W+X+i]=Math.min(canvas[j*W+X+i],g.d[j*g.w+i]);
        x+=it.width+it.gap;
      }
      return canvas;
    }
    // 位置の当たりをつけるときは、両方をさらにぼかして1画素のずれに鈍くする（細い線は1画素で大きく外れるため）。
    let rough=null;
    function soft(canvas,W,H) {
      const out=new Float32Array(W*H), tmp=new Float32Array(W*H), k=[.25,.5,.25];
      for(let j=0;j<H;j++) for(let i=0;i<W;i++) tmp[j*W+i]=k[0]*canvas[j*W+Math.max(0,i-1)]+k[1]*canvas[j*W+i]+k[2]*canvas[j*W+Math.min(W-1,i+1)];
      for(let j=0;j<H;j++) for(let i=0;i<W;i++) out[j*W+i]=k[0]*tmp[Math.max(0,j-1)*W+i]+k[1]*tmp[j*W+i]+k[2]*tmp[Math.min(H-1,j+1)*W+i];
      return out;
    }
    function match(canvas,W,H,x0,y0,page=scan,stride=W,start=0) {
      if(x0<0 || y0<0 || x0+W>w || y0+H>h) return -1;
      let n=0,a=0,c=0,aa=0,cc=0,ac=0;
      for(let j=0;j<H;j++) for(let i=0;i<W;i++) {
        const k=(y0+j)*w+x0+i;
        if(zone[k] || furniture[k]) continue;
        const u=canvas[j*stride+start+i],v=page[k];
        n++; a+=u; c+=v; aa+=u*u; cc+=v*v; ac+=u*v;
      }
      if(n<W*H*.5) return -1;
      return (n*ac-a*c)/(Math.sqrt((n*aa-a*a)*(n*cc-c*c))||1);
    }
    // 1つの範囲 [a,b) について、候補ごとの合い方を求める。
    function hypotheses(l,a,b,external=[],onlyExternal=false) {
      const ch=l.chars, n=ch.length, p=Math.max(0,a-2), q=Math.min(n,b+3);
      const em=ch[0].box[3]-ch[0].box[1], reach=Math.round(1.1*em);
      const anchor=ch[p].at||[l.dx,l.dy];
      // 紙の上で比べる窓は、どの候補でも同じ所に固定する（候補ごとに窓を動かすと、違う字を窓の外へ
      // 追い出した候補が有利になる）。候補は行の頭から描き、行全体の横位置だけを探す。
      //   段落の途中の行では、窓を行末で切る（行末より先は、紙でも成果物でも組み直しで字が出入りする所）。
      const cont=nextOf.get(ch)||[], X1text=ch[q-1].box[2]+anchor[0]+em+reach;
      const X0=ch[p].box[0]+anchor[0]-reach, X1=cont.length?Math.min(X1text,ch[n-1].box[2]+anchor[0]+2):X1text, Ww=X1-X0, H=em;
      const y0=ch[p].box[1]+anchor[1], lineStart=ch[0].box[0]+anchor[0];
      const gaps=[...Array(Math.max(0,n-1)).keys()].map(i=>ch[i+1].box[0]-ch[i].box[2]).sort((u,v)=>u-v);
      const gap=i=>i+1<n?ch[i+1].box[0]-ch[i].box[2]:cont.length && gaps.length?gaps[Math.floor(gaps.length/2)]:0;
      const own=i=>({c:ch[i],width:ch[i].box[2]-ch[i].box[0],gap:gap(i),t:ch[i].c});
      const ratio=i=>ch[Math.min(n-1,Math.max(0,i))].adv/natural(ch[Math.min(n-1,Math.max(0,i))]);
      const put=(g,i)=>({c:g,width:natural(g)*PC.S*ratio(i),gap:0,t:g.c,atlas:true});
      const target=ch[Math.min(a,n-1)];
      const local=atlas.get(target.font+'|'+target.size);
      const book=[...(local?.values()||[])];
      const base=[...Array(n).keys()].map(own);
      //   次の行の頭の字を行末の先に並べる（窓は行末で切るので、行が短くなる候補でだけ窓に入る）。別の行の字なので位置は1字ごとに合わせる。
      for(const [k,c] of cont.entries())
        base.push({c,width:c.box[2]-c.box[0],gap:k+1<cont.length?cont[k+1].box[0]-c.box[2]:0,t:c.c,atlas:true});
      const list=[{kind:'same',items:base}];
      if(b-a<=3 && !onlyExternal) {
        for(let i=a;i<b;i++) {
          for(const g of book) if(g.c!==ch[i].c) {
            const it=base.slice(); it[i]={...put(g,i),gap:gap(i)}; list.push({kind:'置き換え',at:i,to:g.c,items:it});
          }
          const it=base.slice(); it.splice(i,1); list.push({kind:'削除',at:i,items:it});
        }
        for(let i=a;i<=b;i++) for(const g of book) {
          const it=base.slice(); it.splice(i,0,put(g,i)); list.push({kind:'追加',at:i,to:g.c,items:it});
        }
        //   同じ字どうしの入れ替えは読みが変わらないので候補にしない（「00」の2字を入れ替えても「00」）。
        for(let i=Math.max(0,a-1);i<Math.min(n-1,b);i++) {
          if(base[i].t===base[i+1].t) continue;
          const it=base.slice(); [it[i],it[i+1]]=[it[i+1],it[i]]; list.push({kind:'入れ替え',at:i,items:it});
        }
      }
      // 外の仮説だけは3字を超えても描く。同じ書体の別サイズは字幅と高さを合わせる。
      for(const str of new Set(external)) {
        if(/[□〓]/.test(str)) continue;
        const replacement=[];
        for(const t of str) {
          const i=Math.min(a+replacement.length,Math.max(a,b-1),n-1), ref=ch[i];
          let g=atlas.get(ref.font+'|'+ref.size)?.get(t);
          if(!g) for(const samples of atlas.values()) {
            const other=samples.get(t);
            if(other && other.font===ref.font) {
              g={...other,size:ref.size,adv:other.adv*ref.size/other.size,height:ref.box[3]-ref.box[1]};
              break;
            }
          }
          if(!g) break;
          replacement.push(put(g,i));
        }
        if(replacement.length!==[...str].length) continue;
        if(replacement.length && b>a) replacement.at(-1).gap=gap(b-1);
        const items=base.slice();
        items.splice(a,b-a,...replacement);
        const length=xs=>xs.reduce((v,it)=>v+it.width+it.gap,0);
        list.push({kind:'外の仮説',at:a,to:str,items,delta:length(items)-length(base)});
      }
      if(!rough) rough=blur(scan,w,h,.8);
      // 描くのは窓に入りうる範囲だけ（行の頭からの位置 LX0 から Wl 画素）。
      const LX0=X0-lineStart-reach-2, Wl=Ww+2*reach+4;
      const view=(line,shift)=>{
        const out=new Float32Array(Ww*H).fill(255), off=X0-lineStart-shift-LX0;
        for(let j=0;j<H;j++) for(let i=0;i<Ww;i++) {const k=off+i; if(k>=0 && k<Wl) out[j*Ww+i]=line[j*Wl+k];}
        return out;
      };
      let bestScore=-Infinity, bestPic;
      // 字の追加・削除・字数の変わる外の仮説は、変えた所より後ろの字の位置を、描いた字の幅で決め打ちせず少しだけ探す
      // （紙の行は紙の字数で組まれているので、字送り・約物の詰め・両端揃えの空きが成果物の行と違い、後ろの字が数画素ずれる。
      //   決め打ちのままでは、正しい読みほど後ろの字のずれの分だけ低く出て「どの候補も合わない」になる）。
      //   探すのは、まず決め打ちで採点した上位の候補だけ（全部の候補で探すと重い）。
      const cutOf=v=>v.kind==='追加'?v.at+1:v.kind==='削除'?v.at:v.kind==='外の仮説' && Math.abs(v.delta)>=1?v.at+[...v.to].length:Infinity;
      const placed=(v,tail)=>{
        const cut=cutOf(v), out=[];
        let x=0;
        for(const [k,it] of v.items.entries()) {
          if(k===cut) x+=tail;
          out.push(x);
          x+=it.width+it.gap;
        }
        return out;
      };
      function score(v,tail,fit=null) {
        const line=new Float32Array(Wl*H).fill(255), xs=placed(v,tail);
        for(const [k,it] of v.items.entries()) {
          const [ox,oy]=fit?.get(k)||[0,0], X=Math.round(xs[k]-LX0)+ox;
          if(X>Wl) break;
          if(X+it.width>=0) {
            const g=image(it.c,Math.max(1,Math.round(it.width)));
            for(let j=0;j<Math.min(H,g.h);j++) {
              const J=j+oy;
              if(J<0 || J>=H) continue;
              for(let i=0;i<g.w && X+i<Wl;i++)
                if(X+i>=0) line[J*Wl+X+i]=Math.min(line[J*Wl+X+i],g.d[j*g.w+i]);
            }
          }
        }
        // 行全体の横位置は、そのままの候補で広く探す。ほかの候補が違ってよいのは、字の追加・削除で
        // 長さが変わった分だけなので、その位置だけを試す。
        let best=-2, shift=0;
        const width=v.kind==='追加'?v.items[v.at].width:v.kind==='削除'?ch[v.at].box[2]-ch[v.at].box[0]:v.delta||0;
        const tries=v===list[0]?[...Array(Math.floor(reach)+1).keys()].map(k=>2*k-2*Math.floor(reach/2)):
          [...new Set([list[0].shift,list[0].shift-Math.round(width),list[0].shift+Math.round(width)])];
        for(const sft of tries) {
          const t=match(soft(view(line,sft),Ww,H),Ww,H,X0,y0,rough);
          if(t>best) {best=t; shift=sft;}
        }
        // どの位置も紙の外などで比べられないときも、絵は持っておく（後で小窓の比べに使う）。
        const r={score:-1,shift,tail,dx:shift,dy:0,pic:view(line,shift)};
        for(let i=-1;i<=1;i++) {
          const pic=view(line,shift+i);
          for(let j=-1;j<=1;j++) {
            const t=match(pic,Ww,H,X0,y0+j);
            if(t>r.score) {r.score=t; r.dx=shift+i; r.dy=j; r.pic=pic;}
          }
        }
        return r;
      }
      const keep=(v,r,fit=null)=>{
        if(v.score!==undefined && r.score<=v.score) return;
        Object.assign(v,{score:r.score,dx:r.dx,dy:r.dy,shift:r.shift,tail:r.tail,fit,pic:r.pic});
        if(r.score>bestScore) {bestScore=r.score; bestPic=r.pic;}
      };
      // 見本帳の字（候補で描き足す字）は、ほかの行から切り出した絵なので、切り出した行の縦横の位置の端数
      // （画素より細かい位置）の分だけ、字の絵が枠の中で最大1画素ずれる。窓全体の位置は1つしか選べないので、
      // 出どころの違う字が混ざると全部は合わない（正しい読みほど、描き足した字の分だけ低く出る）。
      // 描き足した字だけ、1字ごとに上下左右1画素まで紙に合わせる。
      function fitGlyphs(v) {
        const xs=placed(v,v.tail), fit=new Map();
        for(const [k,it] of v.items.entries()) {
          if(!it.atlas) continue;
          const X=Math.round(xs[k]-LX0);
          if(X>Wl || X+it.width<0) continue;
          const g=image(it.c,Math.max(1,Math.round(it.width)));
          let best=-2, pick=[0,0];
          for(const [ox,oy] of [[0,0],[0,-1],[0,1],[-1,0],[1,0],[-1,-1],[1,-1],[-1,1],[1,1]]) {
            let n=0,a=0,c=0,aa=0,cc=0,ac=0;
            for(let j=0;j<Math.min(H,g.h);j++) {
              const J=j+oy, py=y0+v.dy+J;
              if(J<0 || J>=H || py<0 || py>=h) continue;
              for(let i=0;i<g.w;i++) {
                const xl=X+i+ox, px=xl+lineStart+v.dx+LX0;
                if(xl<0 || xl>=Wl || px<0 || px>=w) continue;
                const q=py*w+px;
                if(zone[q] || furniture[q]) continue;
                const u=g.d[j*g.w+i], t=scan[q];
                n++; a+=u; c+=t; aa+=u*u; cc+=t*t; ac+=u*t;
              }
            }
            if(n<g.w*g.h*.5) continue;
            const r=(n*ac-a*c)/(Math.sqrt((n*aa-a*a)*(n*cc-c*c))||1);
            if(r>best+1e-9) {best=r; pick=[ox,oy];}
          }
          if(pick[0] || pick[1]) fit.set(k,pick);
        }
        return fit;
      }
      for(const v of list) keep(v,score(v,0));
      const TOP=8;
      for(const v of list.filter(v=>cutOf(v)<Infinity).sort((u,v)=>v.score-u.score).slice(0,TOP))
        for(const tail of [-2,-1,1,2]) keep(v,score(v,tail));
      for(const v of list.filter(v=>v.items.some(it=>it.atlas)).sort((u,v)=>v.score-u.score).slice(0,TOP)) {
        const fit=fitGlyphs(v);
        if(fit.size) keep(v,score(v,v.tail,fit),fit);
      }
      for(const v of list) {
        // 窓の中に入る字だけを文字列にする。段落の途中の行で窓を行末で切ったときは、切った所より先（中心が窓の外）の字は
        // 紙と比べていないので入れない（入れると、行末の先に字を足しただけの、見た目が「そのまま」と同じ候補が別の読みになる）。
        const xs=placed(v,v.tail);
        v.text=''; v.lead=''; v.inside=new Set();
        for(const [k,it] of v.items.entries()) {
          const at=lineStart+v.dx+xs[k]+(v.fit?.get(k)?.[0]||0);
          if(at+it.width>X0+reach && at<X1text-reach && at+it.width/2<X1) {v.text+=it.t; v.inside.add(k);} else if(at<=X0+reach) v.lead+=it.t;
        }
      }
      list.sort((u,v)=>v.score-u.score);
      // 読みは行に候補の変更を当てた変化の範囲の字で作る（assess）が、紙と比べたのは窓の中の字だけ。窓を行末で切ったとき、
      // 字を足す候補は行末の字を窓の外へ押し出し、窓の中では正しい候補（入れ替え・置き換え）と同じ字の並びに見える。
      // 読みには比べていない字が入る（紙「43」が「434」と読まれる）。窓の中で同じ字の並びになり、窓の中の字だけで読みが
      // 作れる候補があれば、そちらを1位にする（窓の中の証拠は同じで、比べていない字を言わずに済む）。そういう候補がない
      // ときは、窓の外の字も含めて読む（長い字の並びが消えた所の後ろの字など。窓は候補どうしで同じ所に固定するので、
      // 長く足す候補ほど後ろの字が窓の外に出る）。2位との差は、これまでどおり窓の中の字の並びが違う候補と比べる。
      const span=v=>{
        const at=v.at??a, d=v.kind==='追加'?1:v.kind==='削除'?-1:v.kind==='外の仮説'?[...v.to].length-(b-a):0;
        return [Math.min(a,at),Math.max(b,at+(v.kind==='入れ替え'?2:v.kind==='追加'?0:1))+d];
      };
      const seen=v=>{const [lo,hi]=span(v); for(let k=lo;k<hi;k++) if(!v.inside.has(k)) return false; return true;};
      //   1位が窓の中で「そのまま」と同じ字の並びなら、これまでどおり「そのまま」として扱う（assess）。入れ替えない。
      if(!seen(list[0]) && list[0].text!==list.find(v=>v.kind==='same').text) {
        const alt=list.findIndex(v=>v.text===list[0].text && seen(v));
        if(alt>0) {list.unshift(...list.splice(alt,1)); bestPic=list[0].pic;}
      }
      // 1位の絵を採点した位置のまま比較する。小窓ごとの位置探索はしない。
      list[0].squares=squareErrors(Ww,H,x=>1-match(bestPic,H,H,X0+x,y0+list[0].dy,scan,Ww,x));
      list[0].inkSquares=squareErrors(Ww,H,x=>measure([x,0,x+H,H],X0,y0+list[0].dy,bestPic,Ww));
      list.win=[X0,y0+list[0].dy,X1,y0+list[0].dy+H];
      return list;
    }
    return {hypotheses,atlas,draw};
  }

  // 縦の列は、紙と成果物を同じだけ左へ90°回すと横の行になる。回した帯を元ページの下に継ぎ足した1枚の画像にして、
  // 横の行と同じ照合を通す（ぼけ・濃さ・見分けの幅などの物差しはページで1つに測る）。字の見本帳は書体名を分けて、回した字だけで作る。
  // 字を下へ送った列では、字の枠（上下に字面より広い）が前後の字と重なる。重なった段のうち、成果物の絵でインクの
  // いちばん少ない段で切り分ける（見本帳の字の切り抜きに前後の字のかけらを入れないため）。列の両端の字は、ほかの字と同じだけ削る。
  function trimColumn(l,{w,render}) {
    const cs=l.chars, n=cs.length;
    if(n<2) return;
    const x0=Math.min(...cs.map(c=>c.box[0])), x1=Math.max(...cs.map(c=>c.box[2]));
    const ink=j=>{let t=0; for(let i=x0;i<x1;i++) t+=255-render[j*w+i]; return t;};
    const top=[], bottom=[];
    for(let k=0;k+1<n;k++) {
      const a=cs[k].box, b=cs[k+1].box;
      if(a[3]<=b[1]) continue;
      let cut=Math.round((a[3]+b[1])/2), least=Infinity;
      for(let j=b[1];j<=a[3];j++) {
        const v=ink(j);
        if(v<least || (v===least && Math.abs(j-(a[3]+b[1])/2)<Math.abs(cut-(a[3]+b[1])/2))) {least=v; cut=j;}
      }
      bottom.push(a[3]-cut); top.push(cut-b[1]);
      a[3]=cut; b[1]=cut;
    }
    if(top.length) cs[0].box[1]+=median(top.slice());
    if(bottom.length) cs[n-1].box[3]-=median(bottom.slice());
    l.box=PC.union(cs.map(c=>c.box));
  }

  function turnColumns(d,vertical) {
    for(const l of vertical) trimColumn(l,d);
    const {w,h}=d, em=median(vertical.map(l=>l.box[2]-l.box[0]))||1, m=Math.ceil(5*em);
    const u=PC.union(vertical.map(l=>l.box));
    const R=[Math.max(0,u[0]-m),Math.max(0,u[1]-m),Math.min(w,u[2]+m),Math.min(h,u[3]+m)];
    const T=h+m, SW=R[3]-R[1], SH=R[2]-R[0], W=Math.max(w,SW), H=T+SH;
    const to=([x0,y0,x1,y1])=>[y0-R[1],T+R[2]-x1,y1-R[1],T+R[2]-x0];
    const back=([X0,Y0,X1,Y1])=>[R[2]-(Y1-T),R[1]+X0,R[2]-(Y0-T),R[1]+X1];
    const backShift=([dx,dy])=>[-dy,dx];
    // 成果物は列の字の所だけを帯に写す（周りの横の行は元ページで照合する。回した帯で二重に数えない）。
    const inColumn=new Uint8Array(w*h);
    for(const l of vertical) for(const c of l.chars) {
      const [x,y,z,b]=c.box;
      for(let j=Math.max(0,y-1);j<Math.min(h,b+1);j++) inColumn.fill(1,j*w+Math.max(0,x-1),j*w+Math.min(w,z+1));
    }
    const make=(src,fill,only)=>{
      const out=new src.constructor(W*H).fill(fill);
      for(let j=0;j<h;j++) out.set(src.subarray(j*w,(j+1)*w),j*W);
      for(let Y=0;Y<SH;Y++) for(let X=0;X<SW;X++) {
        const k=(R[1]+X)*w+(R[2]-1-Y);
        if(!only || only[k]) out[(T+Y)*W+X]=src[k];
      }
      return out;
    };
    const items=d.page.items.slice(), chars=[];
    for(const l of vertical) {
      const it=items.length, first=d.page.items[l.chars[0].it];
      const box=to(l.box);
      items.push({...first,font:face(first)+'（回転）',vert:false,bl:box[3]/PC.S,box:box.map(v=>v/PC.S)});
      for(const c of l.chars) chars.push({...c,it,box:to(c.box).map(v=>v/PC.S)});
    }
    const handwriting=(d.handwriting||[]).slice();
    for(const b of d.handwriting||[]) {
      const c=[Math.max(b[0],R[0]),Math.max(b[1],R[1]),Math.min(b[2],R[2]),Math.min(b[3],R[3])];
      if(c[0]<c[2] && c[1]<c[3]) handwriting.push(to(c));
    }
    // 紙の字形と成果物の字形の対応も同じだけ回して帯に写す（紙の列が変わる所で成果物の列を区切るため。sections）。
    let {pairs,ot,nt}=d;
    if(pairs?.length) {
      const inside=([x0,y0,x1,y1])=>{const x=(x0+x1)/2,y=(y0+y1)/2,k=Math.floor(y)*w+Math.floor(x); return x>=0 && y>=0 && x<w && y<h && inColumn[k];};
      const turnedPairs=pairs.filter(([,j])=>inside(nt[j].box));
      const no=ot.length, nn=nt.length;
      ot=ot.concat(turnedPairs.map(([i])=>({...ot[i],box:to(ot[i].box)})));
      nt=nt.concat(turnedPairs.map(([,j])=>({...nt[j],box:to(nt[j].box)})));
      pairs=pairs.concat(turnedPairs.map(([,],k)=>[no+k,nn+k]));
    }
    return {
      d:{...d,pairs,ot,nt,w:W,h:H,split:T,scan:make(d.scan,255),render:make(d.render,255,inColumn),core:make(d.core,0),handwriting,
        page:{...d.page,items,chars:d.page.chars.concat(chars)}},
      split:T,to,back,backShift
    };
  }

  function verify(d) {
    const {horizontal,vertical}=directions(d.page);
    const verticalBoxes=vertical.map(l=>l.box);
    if(!horizontal.length && !vertical.length) return {lines:[],verticalBoxes,residual:[]};
    let turn=null;
    d={...d,page:{...d.page,chars:horizontal}};
    if(vertical.length) {turn=turnColumns(d,vertical); d=turn.d;}
    const split=d.split??Infinity, turned=l=>l.box[1]>=split;
    if(globalThis.window?.__pcDebugImg) (PC._lvImgs=PC._lvImgs||[]).push({w:d.w,h:d.h,scan:d.scan,render:d.render,core:d.core,split});
    const lines=locate(d), {w,h,scan,render,zone}=d;
    const soft=soften(d,lines), e={...d,render:soft.render};
    // 行の一致度も、紙と同じだけぼかした成果物で測り直す（くっきりのままだと画数の多い行ほど低く出る）。
    for(const l of lines) l.fit=correlation(e,l.box,l.dx,l.dy);
    // 両端揃えの行は、字の数が変わると字の間隔が行全体で変わり、字が1つ進むごとに少しずつずれる
    // （1つのずれでは行の端の字が合わず、変わっていない字まで違って見える）。行の中心を基準にした横の伸び縮み k も探し、
    // 行の合い方が、ページの行の合い方のばらつき（2×MAD）より大きくよくなるときだけ、字ごとの位置の見当に使う。
    {
      const base=distribution(lines.map(l=>l.fit));
      for(const l of lines) {
        l.k=0; l.kdx=l.dx;
        if(l.chars.length<4) continue;
        const xc=(l.box[0]+l.box[2])/2;
        //   伸び縮みがあると、行の一部(変わっていない字)に合わせる位置は中心のずれも動く(最大で k×行の半分)。
        //   粗く広く探してから、そのまわりを細かく探す。
        const reach=Math.ceil(.08*(l.box[2]-l.box[0])/2);
        let best={v:stretched(e,l.box,l.dx,l.dy,0,xc,3),k:0,dx:l.dx};
        for(let k=-.08;k<=.0801;k+=.008) for(let ddx=-reach;ddx<=reach;ddx+=2) {
          const v=stretched(e,l.box,l.dx+ddx,l.dy,k,xc,3);
          if(v>best.v) best={v,k,dx:l.dx+ddx};
        }
        const coarse=best;
        best={v:stretched(e,l.box,l.dx,l.dy,0,xc,2),k:0,dx:l.dx};
        for(let k=coarse.k-.006;k<=coarse.k+.0061;k+=.002) for(let ddx=-2;ddx<=2;ddx++) {
          const v=stretched(e,l.box,coarse.dx+ddx,l.dy,k,xc,2);
          if(v>best.v) best={v,k,dx:coarse.dx+ddx};
        }
        if(Math.abs(best.k)<1e-9) best.k=0;
        if(!best.k) continue;
        const fit=stretched(e,l.box,best.dx,l.dy,best.k,xc,1);
        if(fit-l.fit>2*base.mad) {l.k=best.k; l.kdx=best.dx; l.fit=fit;}
      }
    }
    //   字ごとの位置の見当（伸び縮みがあれば、字の中心の位置に応じたずれ）
    const charShift=(l,ch)=>l.k?Math.round(l.kdx+l.k*((ch.box[0]+ch.box[2])/2-(l.box[0]+l.box[2])/2)):l.dx;
    const level=distribution(lines.map(l=>l.fit));
    for(const l of lines) {
      const radius=Math.max(0,Math.min(2,Math.round(2*l.score)));
      for(const ch of l.chars) {
        const cdx=charShift(l,ch);
        const [x,y,z,b]=shift(ch.box,cdx,l.dy);
        let masked=0, close=0;
        for(let j=y;j<b;j++) for(let i=x;i<z;i++) {masked+=!!zone[j*w+i]; close+=!!d.near[j*w+i];}
        ch.open=1-close/Math.max(1,(z-x)*(b-y));
        ch.hidden=masked>0;
        ch.visible=1-masked/Math.max(1,(z-x)*(b-y));
        let best=-1;
        for(let j=-radius;j<=radius;j++) for(let i=-radius;i<=radius;i++) {
          const v=correlation(e,ch.box,cdx+i,l.dy+j);
          if(v>best) {best=v; ch.at=[cdx+i,l.dy+j];}
        }
        ch.error=1-best;
        let paper=0, picture=0;
        if(ch.at) for(let j=ch.box[1];j<ch.box[3];j++) for(let i=ch.box[0];i<ch.box[2];i++) {   // 位置の決まらない字（紙の端など）は測らない
          const k=(j+ch.at[1])*w+i+ch.at[0];
          if(i+ch.at[0]<0 || i+ch.at[0]>=w || k<0 || k>=w*h || zone[k]) continue;
          paper+=255-scan[k]; picture+=255-render[j*w+i];
        }
        ch.mass=picture>0?paper/picture:null;
      }
    }
    discriminate(e,lines);
    const reference=lines.filter(l=>l.fit>=level.mid-2*level.mad && !l.alternatives.length && !l.chars.some(c=>c.hidden));
    // 線の太さ：字のインクの量の、紙と成果物の比（ページのふだんの比で割り、2を底とする対数で表す）。形が同じでも、太字にした字は
    // 比が下がる（太字の見出しで −.46〜−.72。赤にかからない字の99%は ±.35 に収まる）。
    const masses=reference.flatMap(l=>l.chars).map(c=>c.mass).filter(v=>v>0), usualMass=masses.length?median(masses):null;
    const weight=c=>usualMass && c.mass>0?Math.log2(c.mass/usualMass):0;
    const measure=inkMetric(e,reference);
    const squares=reference.flatMap(l=>{
      const [x,y,z,b]=l.box, side=b-y;
      return squareErrors(z-x,side,i=>measure([x+i,y,x+i+side,b],l.dx,l.dy));
    });
    const squareLevel=distribution(squares);
    const squareFar=v=>(v-squareLevel.mid)/Math.max(.001,squareLevel.mad);
    const errors=reference.flatMap(l=>l.chars.map(c=>c.error));
    const {mid,mad}=distribution(errors);
    const limit=mid+9*mad;
    // 画数の多い字ほど、ぼけで一致度が下がる。同じ字（同じ書体・大きさ）がページにほかに3つ以上あれば、
    // その字のふだんの値（自分を除いた中央値。自分を含めるとばらつきを小さく見誤る）を基準にする。
    const glyph=c=>[c.font,c.size,c.adv,c.c].join('|');
    const usual=new Map();
    for(const l of lines) for(const c of l.chars) {
      if(c.hidden) continue;
      if(!usual.has(glyph(c))) usual.set(glyph(c),[]);
      usual.get(glyph(c)).push(c.error);
    }
    for(const v of usual.values()) v.sort((p,q)=>p-q);
    const others=c=>{
      const v=usual.get(glyph(c)), k=v?v.indexOf(c.error):-1;
      return !v?[]:k<0?v:[...v.slice(0,k),...v.slice(k+1)];
    };
    // ページに少ない字は、輪郭の多さ（ぼけで失われやすい量）から、ふだんの値を見積もる。
    const edges=new Map();
    const edge=c=>{
      const k=glyph(c);
      if(!edges.has(k)) {
        const [x,y,z,b]=c.box; let n=0,e=0;
        for(let j=y;j<b;j++) for(let i=x;i<z;i++) {
          const on=render[j*w+i]<190; n++;
          if(on && (render[j*w+i-1]>=190 || render[j*w+i+1]>=190 || render[(j-1)*w+i]>=190 || render[(j+1)*w+i]>=190)) e++;
        }
        edges.set(k,e/(n||1));
      }
      return edges.get(k);
    };
    const fit=[...usual.entries()].filter(([,v])=>v.length>=4).map(([k,v])=>{
      const c=lines.flatMap(l=>l.chars).find(c=>glyph(c)===k); return [edge(c),v[v.length>>1]];
    });
    let slope=0, cut=mid;
    if(fit.length>=3) {
      const mx=fit.reduce((t,p)=>t+p[0],0)/fit.length, my=fit.reduce((t,p)=>t+p[1],0)/fit.length;
      const sxx=fit.reduce((t,p)=>t+(p[0]-mx)**2,0);
      slope=sxx?fit.reduce((t,p)=>t+(p[0]-mx)*(p[1]-my),0)/sxx:0; cut=my-slope*mx;
    }
    // 基準からの離れ方を、その字自身のばらつき（多ければ）とページ全体のばらつきの大きい方で割る。
    for(const l of lines) for(const c of l.chars) {
      const v=others(c);
      if(v.length>=3) {
        const u=v[v.length>>1], spread=v.length>=8?median(v.map(t=>Math.abs(t-u))):0;
        Object.assign(c,{excess:c.error-u,spread,model:false});
      } else Object.assign(c,{excess:c.error-(cut+slope*edge(c)),spread:0,model:true});
    }
    const pick=model=>reference.flatMap(l=>l.chars).filter(c=>c.model===model && !c.hidden).map(c=>c.excess);
    const oddOwn=distribution(pick(false).concat([0])), oddModel=distribution(pick(true).length>=20?pick(true):pick(false).concat([0]));
    const odd=oddOwn;
    const farness=c=>{
      const o=c.model?oddModel:oddOwn;
      return (c.excess-o.mid)/Math.max(o.mad,c.spread,1e-3);
    };
    // 見本帳での勝ち負け。字形の似かたで割り、似た字どうしの小さな差も同じ物差しにする。
    const margin=c=>c.rival?(1-c.error-c.rival.score)/Math.max(.05,1-c.rival.like):null;
    const margins=reference.flatMap(l=>l.chars.map(margin)).filter(v=>v!==null);
    const rank=margins.length?distribution(margins):{mid:1,mad:1};
    measureDrift(lines,split);
    const em=median(lines.map(l=>l.box[3]-l.box[1]))||1;
    // その場所のずれ。確かに見つかった近くの行のずれの中央値（字以外の図形・罫線もこれだけずれているとみる）。
    // 組み直しで別の行・列へ送られた字のかたまりも、隣どうし同じだけ動くので確かに見える。その場所の紙の歪みを見積もるときは、
    // 面ごとのずれの中央値から1字（行の高さ）以上離れた行（字が動いた所）を使わない。
    const steady=reference.filter(l=>l.drift===null || l.drift<=DRIFT);
    const centre=new Map();
    for(const face of [0,1]) {
      const own=steady.filter(l=>(l.box[1]>=split)===!!face);
      if(own.length) centre.set(face,[median(own.map(l=>l.dx)),median(own.map(l=>l.dy))]);
    }
    const sure=steady.filter(l=>{
      const [mx,my]=centre.get(+(l.box[1]>=split));
      return Math.hypot(l.dx-mx,l.dy-my)<l.box[3]-l.box[1];
    });
    const local=neighbourhood(sure,split);
    // 成果物から予想される紙のインク：行は見つかった所、字以外はその場所のずれだけ動かす。
    const expect=new Uint8Array(w*h);
    const other=render.map(v=>v<190?1:0);
    for(const {box:[x,y,z,b]} of lines)
      for(let j=y;j<b;j++) other.fill(0,j*w+x,j*w+z);
    const parts=PC.cc(other,w,h);
    const moves=parts.st.map((p,k)=>k?local((p.x0+p.x1)/2,(p.y0+p.y1)/2):[0,0]);
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
      const k=parts.lab[j*w+i];
      if(!k) continue;
      const [mx,my]=moves[k], x=i+mx, y=j+my;
      if(x>=0 && y>=0 && x<w && y<h) expect[y*w+x]=1;
    }
    // 長い行は1つのずれでは端まで合わないことがある（拡大縮小・傾きの残り）。字ごとに合った所へ置く。
    for(const l of lines) for(const c of l.chars) {
      const [dx,dy]=c.at||[l.dx,l.dy], [x,y,z,b]=c.box;
      for(let j=y;j<b;j++) for(let i=x;i<z;i++) {
        const X=i+dx,Y=j+dy;
        if(X>=0 && Y>=0 && X<w && Y<h && render[j*w+i]<190) expect[Y*w+X]=1;
      }
    }
    //   説明できないインクは「違う」と言う側の証拠なので、赤のすぐ脇（赤い書き込みに重なった鉛筆書きの切れ端など）は数えない。
    const ink=new Uint8Array(w*h);
    for(let i=0;i<ink.length;i++) ink[i]=!d.near[i] && scan[i]<165?1:0;
    // 紙のにじみ・ぼけの幅は解像度などで変わる。確かに見つかった行で、予想のインクから何画素広げれば
    // 紙のインクのほとんどを覆えるかを測り、その幅を使う。
    let spread=2, grown=expect;
    {
      const inside=new Uint8Array(w*h);
      for(const l of sure) {
        const [x,y,z,b]=l.found;
        for(let j=Math.max(0,y);j<Math.min(h,b);j++) inside.fill(1,j*w+Math.max(0,x),j*w+Math.min(w,z));
      }
      let total=0;
      for(let i=0;i<ink.length;i++) total+=ink[i]&inside[i];
      for(let k=1;k<=Math.ceil(em/4);k++) {
        grown=PC.morph(expect,w,h,'dilate',2*k+1,2*k+1);
        let out=0;
        for(let i=0;i<ink.length;i++) if(ink[i] && inside[i] && !grown[i]) out++;
        spread=k;
        if(!total || out<=.01*total) break;
      }
    }
    // 罫線は字ではない。紙の上で字より長くまっすぐ続くインク（薄い線も含める）を除く。
    const faint=new Uint8Array(w*h);
    for(let i=0;i<faint.length;i++) faint[i]=!zone[i] && scan[i]<215?1:0;
    const long=Math.ceil(2*em), across=PC.morph(faint,w,h,'open',long,1), down=PC.morph(faint,w,h,'open',1,long);
    for(let i=0;i<ink.length;i++) across[i]|=down[i];
    const rule=PC.morph(across,w,h,'dilate',2*spread+1,2*spread+1);
    for(let i=0;i<ink.length;i++) if(grown[i] || rule[i]) ink[i]=0;
    // 書き込みを連結する前に除き、隣の本文の差分は残す。
    for(const [x,y,z,b] of d.handwriting||[])
      for(let j=y;j<b;j++) ink.fill(0,j*w+x,j*w+z);
    // 行の外の紙の字形の中に、成果物で説明できないインクが何画素あるか。下の残りのインク（residual）は小さなかたまりを
    // 捨てるが、句点1つの削除のような小さな違いも落とさないよう、ここでは大きさで捨てずに数える（罫線・成果物の図形・
    // 赤・書き込みで説明できるインクは、上で ink から除いてある）。
    const unexplained=box=>{
      const [x0,y0,x1,y1]=box.map(Math.round);
      let n=0;
      for(let j=Math.max(0,y0);j<Math.min(h,split,y1);j++) for(let i=Math.max(0,x0);i<Math.min(w,x1);i++) n+=ink[j*w+i];
      return n;
    };
    const joined=PC.morph(ink,w,h,'close',Math.ceil(em*.65),Math.ceil(em*.2));
    let residual=PC.cc(joined,w,h).st.slice(1).filter(s=>s.area>em*em*.08)
      .map(s=>[s.x0,s.y0,s.x1+1,s.y1+1]);
    // 説明できないインクは、まずその場所にあるはずの行（別の所に見つかった行）のものとみる。
    // そういう行がなければ、インクが行の中か端に接している行を「同じとは言えない」とする。
    const overlap=(p,q)=>Math.max(0,Math.min(p[2],q[2])-Math.max(p[0],q[0]))*Math.max(0,Math.min(p[3],q[3])-Math.max(p[1],q[1]));
    const area=q=>(q[2]-q[0])*(q[3]-q[1]);
    // 元ページの上の縦の列のインクは、回した帯の方で確かめる（列が見つかった所に重なるものは元ページでは数えない）。
    if(turn) {
      const columns=lines.filter(turned).map(l=>turn.back(l.found));
      residual=residual.filter(r=>r[1]>=split || !columns.some(f=>overlap(f,r)>0));
    }
    for(const l of lines) l.extra=[];
    for(const r of residual) {
      // まず、そのインクの上に見つかった行（見つかった枠がインクの半分以上を含む行）の違いとみる。
      const on=lines.find(l=>sameFace(l.box,r,split) && overlap(l.found,r)>=.5*area(r));
      if(on) {on.extra.push(r); continue;}
      //   次に、周りのずれで戻した場所にインクがあり、その行自身は別の所に見つかった行（すぐ隣の行ともずれが合わない行に限る。
      //   段落の境目では「周りのずれ」が上下どちらの群れのものにもなるので、隣と同じだけずれた行は動いていないとみる）。
      const owner=lines.find(l=>sameFace(l.box,r,split) && (l.drift===null || l.drift>DRIFT) && (()=>{
        const [mx,my]=local(...PC.center(l.box)), home=shift(l.box,mx,my);
        return Math.hypot(l.dx-mx,l.dy-my)>.5*(l.box[3]-l.box[1]) && overlap(home,r)>=.5*Math.min(area(home),area(r));
      })());
      if(owner) {owner.extra.push(r); continue;}
      // 接している行のうち、いちばん重なる1行だけに付ける（上下の行に二重に付けない）。
      let best=null, most=0;
      for(const l of lines) {
        if(!sameFace(l.box,r,split)) continue;
        const [x,y,z,b]=l.found, h0=b-y;
        if(!(Math.min(b,r[3])-Math.max(y,r[1])>=.5*Math.min(h0,r[3]-r[1]) && r[0]<=z+.5*h0 && r[2]>=x-.5*h0)) continue;
        const v=overlap([x-.5*h0,y,z+.5*h0,b],r);
        if(v>most) {most=v; best=l;}
      }
      if(best) best.extra.push(r);
    }
    // 紙の同じ場所に対応できる成果物の行は1つだけ。2行が同じ場所に見つかったら、周りの行と同じだけずれている行に、
    // どちらもそうならよく合う方の行に譲り、もう一方は「その行は紙のその場所にはない（追加・移動の可能性）」として
    // 確かめられないにする（表の同じ字のセルどうしは合い方がほぼ同じで、合い方だけで譲ると、周りとずれた所に置かれた
    // セルが、正しい位置にいる隣のセルから場所を取ってしまう）。
    const area2=q=>(q[2]-q[0])*(q[3]-q[1]);
    const cross=(p,q)=>Math.max(0,Math.min(p[2],q[2])-Math.max(p[0],q[0]))*Math.max(0,Math.min(p[3],q[3])-Math.max(p[1],q[1]));
    const owners=[], still=l=>l.drift===null || l.drift<=DRIFT;
    for(const l of [...lines].sort((u,v)=>still(v)-still(u) || v.fit-u.fit)) {
      // 同じ行を分けた隣どうしは、境目で字を足した・消した分（2字まで）だけ紙の上で重なりうる。それは奪い合いにしない。
      const border=q=>q.whole && q.whole.chars===l.whole?.chars &&
        Math.min(q.found[2],l.found[2])-Math.max(q.found[0],l.found[0])<=2*(l.box[3]-l.box[1]);
      l.taken=owners.some(q=>!border(q) && cross(q.found,l.found)>=.5*Math.min(area2(q.found),area2(l.found)));
      if(!l.taken) owners.push(l);
    }
    // 並びの順の入れ替わり：同じ高さに続く行・セルを1つのまとまり（表の1行、1行を分けた部分）とし、上下に重なる
    // まとまりどうしで、成果物の上下の順と紙の上下の順が逆になっていれば、どちらかが動いている（行の入れ替え・移動）。
    // 隣とずれがそろうかだけでは、行ごと動いたまとまりは中で互いにそろうので見えない。削除・追加で詰まった・下がった
    // 行は順が保たれるので、ここでは動いたとしない。逆になる相手のいちばん多いまとまりから順に動いたとし、逆が
    // なくなるまで続ける（入れ替えでは片方だけが残る）。どちらが動いたかは、広い範囲（上下10行・横に重なるもの）の
    // まとまりのずれの中央値から離れている方とする（遠くの似た所に2行そろって置き違えられると、その2行は互いに
    // そろい、逆になる相手の数では正しい行の方が多くなる）。離れ方が同じなら、逆になる相手の多い方、上下の隣と
    // ずれがそろう数の少ない方。置き場所の当てにならない行（周りとずれが合わない・紙の場所を取り合った・候補が
    // 並ぶ）は、比べに入れない（その行の位置で、ほかの行を動いたとはいえない）。
    // 行を探すふつうの範囲（位置合わせから上下に行送り3つ分・左右に字2つ分、place と同じ）の外で見つかった行も比べない。
    // その行は紙の字の読みの対応を手がかりに、紙の別の所（貼り込んだ差し替えの段落など）で見つかったもので、近くの行との
    // 上下の順は意味を持たない（並びの順で見つけるのは、ふつうの範囲の中で入れ替わった行）。
    {
      const near=l=>{
        const [x,,z]=l.box, e=l.box[3]-l.box[1], step=Math.max(2,Math.round(e/10));
        const gaps=lines.filter(q=>q.box[0]<z && q.box[2]>x).map(q=>Math.abs(q.box[1]-l.box[1])).filter(v=>v>.7*e && v<3*e);
        const pitch=gaps.length?Math.min(...gaps):1.5*e;
        return Math.abs(l.dx)<=2*e+step && Math.abs(l.dy)<=3*pitch+step;
      };
      const placed=lines.filter(l=>l.found && !l.alternatives.length && !l.taken && (l.drift===null || l.drift<=DRIFT) && near(l));
      const unit=new Map(), units=[];
      for(const l of placed) {
        if(unit.has(l)) continue;
        const u={lines:[l]}; unit.set(l,u); units.push(u);
        for(let k=0;k<u.lines.length;k++) {
          const a=u.lines[k], e=a.box[3]-a.box[1];
          for(const q of placed) if(!unit.has(q) && sameFace(q.box,a.box,split) &&
            Math.min(a.box[3],q.box[3])-Math.max(a.box[1],q.box[1])>.5*Math.min(e,q.box[3]-q.box[1]) &&
            Math.max(q.box[0]-a.box[2],a.box[0]-q.box[2])<3*e) {unit.set(q,u); u.lines.push(q);}
        }
      }
      for(const u of units) {
        u.box=[Math.min(...u.lines.map(l=>l.box[0])),Math.min(...u.lines.map(l=>l.box[1])),Math.max(...u.lines.map(l=>l.box[2])),Math.max(...u.lines.map(l=>l.box[3]))];
        u.e=median(u.lines.map(l=>l.box[3]-l.box[1]));
        u.paper=median(u.lines.map(l=>l.box[1]+l.dy));
        u.dx=median(u.lines.map(l=>l.dx)); u.dy=median(u.lines.map(l=>l.dy));
      }
      //   そろう数は、上下の隣（横に重なり3行以内）と、同じ高さに並ぶまとまり（表の同じ行のほかの列）で数える。
      const beside=(u,v)=>u!==v && sameFace(u.box,v.box,split) && (
        Math.min(u.box[3],v.box[3])-Math.max(u.box[1],v.box[1])>.5*Math.min(u.e,v.e) ||
        (Math.min(u.box[2],v.box[2])>Math.max(u.box[0],v.box[0]) && Math.max(v.box[1]-u.box[3],u.box[1]-v.box[3])<3*Math.max(u.e,v.e)));
      for(const u of units) u.support=units.filter(v=>beside(u,v) && Math.hypot(u.dx-v.dx,u.dy-v.dy)<.5*Math.max(u.e,v.e)).length;
      for(const u of units) {
        const wide=units.filter(v=>v!==u && sameFace(u.box,v.box,split) && Math.min(u.box[2],v.box[2])>Math.max(u.box[0],v.box[0]) &&
          Math.abs(v.box[1]-u.box[1])<10*Math.max(u.e,v.e));
        u.away=wide.length?Math.hypot(u.dx-median(wide.map(v=>v.dx)),u.dy-median(wide.map(v=>v.dy)))/u.e:0;
      }
      const against=new Map(units.map(u=>[u,new Set()]));
      for(const u of units) for(const v of units) {
        if(u===v || !sameFace(u.box,v.box,split) || Math.min(u.box[2],v.box[2])<=Math.max(u.box[0],v.box[0])) continue;
        const e=Math.max(u.e,v.e);
        if(v.box[1]-u.box[3]<3*e && u.box[1]<v.box[1]-.5*e && u.paper>v.paper+.5*e) {against.get(u).add(v); against.get(v).add(u);}
      }
      for(;;) {
        let worst=null;
        const rank=u=>[Math.round(u.away*2)/2,against.get(u).size,-u.support];
        const before=(u,v)=>{const a=rank(u), b=rank(v); for(let i=0;i<a.length;i++) if(a[i]!==b[i]) return a[i]>b[i]; return false;};
        for(const [u,s] of against) if(s.size && (!worst || before(u,worst))) worst=u;
        if(!worst) break;
        for(const l of worst.lines) {l.outOfOrder=true; l.moveUnit=worst;}
        for(const v of against.get(worst)) against.get(v).delete(worst);
        against.delete(worst);
      }
    }
    for(const l of lines) {
      l.ranges=[];
      const mark=i=>{
        if(l.ranges.at(-1)?.[1]===i) l.ranges.at(-1)[1]++;
        else if(!l.ranges.some(([p,q])=>p<=i && i<q)) l.ranges.push([i,i+1]);
      };
      const causes=new Set();
      if(l.alternatives.length) causes.add('alternatives');
      if(!errors.length || l.fit<level.mid-9*level.mad) causes.add('fit');
      for(const [i,c] of l.chars.entries()) {
        const m=margin(c);
        if(globalThis.window?.__pcDebugLines) c.dm=m;
        c.read=!c.hidden && m!==null && m<0?c.rival.c:null;
        if(c.hidden && globalThis.window?.__pcDebugLines) {c.hf=c.error<1?farness(c):null; c.hm=m; c.hr=c.rival?.c;}
        // 赤にかかる字：見える所（半分以上）が別の字に合うなら「違う」の証拠になる（相関も候補の特徴も隠れた画素を除いて比べる）。
        // 「同じ」の証拠にはしない（隠れた所に濁点や画の違いがあるかもしれない）。丸で囲んだ字は、囲みの縁が字の枠にかかる。
        if(c.hidden) {
          //   見える所が半分以上あり、合い方がふだんどおりで、見本帳のどの字と比べても成果物の字だと言え、線の太さも変わらないときは、
          //   「同じ」と確かめられた字とする（字が同じでも、太字にする指示は反映されていることがある）。
          c.sure=c.visible>=.5 && c.seen>=.5 && c.error<1 && c.lead!==null && c.lead>=LEAD && farness(c)<=SURE && Math.abs(weight(c))<=WEIGHT;
          if(c.sure) {c.far=farness(c); continue;}
          causes.add('hidden');
          // 見分けの幅（rank）は全部見える字で測ったものなので、見える所だけの比べでは、合い方自体がふだんから外れていること（far）も要る。
          if(c.visible>=.5 && c.error<1 && m!==null && m<0 && farness(c)>9) mark(i);
          continue;
        }
        const far=c.far=farness(c);
        if(m!==null && m<0 && (far>9 || m<rank.mid-KEEP*rank.mad)) mark(i);
        else if((m!==null && m<0) || far>9) causes.add('margin');
      }
      //   行の外の紙の字形は、いちばん近い字を範囲にする。どの字形から付けた範囲かを残す（同じ字形を別の変化が
      //   すでに示しているときに、同じ変化として重ねられるように）。
      l.inkMarks=[];
      for(const e of l.extra) {
        const [p,,r]=e, centre=(p+r)/2;
        let k=0;
        for(const [i,c] of l.chars.entries())
          if(Math.abs((c.box[0]+c.box[2])/2+(c.at?.[0]??l.dx)-centre)<Math.abs((l.chars[k].box[0]+l.chars[k].box[2])/2+(l.chars[k].at?.[0]??l.dx)-centre)) k=i;
        mark(k);
        l.inkMarks.push([k,e]);
      }
      if((l.drift!==null && l.drift>DRIFT) || l.outOfOrder) causes.add('drift');
      // 違う範囲に続く赤で隠れた字は、同じとも確かめられていないので範囲に含める（隠れた字の所で字が足された・消えたことがある）。
      for(const r of l.ranges) {
        while(r[0]>0 && l.chars[r[0]-1].hidden && !l.chars[r[0]-1].sure) r[0]--;
        while(r[1]<l.chars.length && l.chars[r[1]].hidden && !l.chars[r[1]].sure) r[1]++;
      }
      l.ranges.sort((a,b)=>a[0]-b[0]);
      l.ranges=l.ranges.reduce((t,r)=>{const q=t.at(-1); if(q && r[0]<=q[1]) q[1]=Math.max(q[1],r[1]); else t.push(r); return t;},[]);
      const doubt=l.doubt=causes.size>0;
      if(l.taken) causes.add('taken');
      l.causes=[...causes];
      l.status=l.alternatives.length || l.taken?'unknown':l.ranges.length?'different':doubt?'unknown':'same';
    }
    // 読みの物差し：確かに同じ行で、1字の範囲を「違う」と仮定して読ませ、そのままの合い方と、
    // 2位（正しくない候補のうち最もよいもの）との差を測る。
    const read=reader(e,lines,measure); verify.read=read; const sameLines=lines.filter(l=>l.status==='same' && l.chars.length>=2 && !l.chars.some(c=>c.hidden));
    const idScores=[], gaps=[];
    for(let k=0;k<sameLines.length && idScores.length<40;k+=Math.max(1,Math.floor(sameLines.length/40))) {
      // 差は、正しい読みを見本帳の字で描いたもの（外の仮説で同じ字）と、正しくない候補のうち最もよいものとの差で測る
      // （読みの候補も見本帳の字で描くので、その場の字をそのまま描いた「そのまま」との差では広く見積もってしまう）。
      const l=sameLines[k], i=Math.floor(l.chars.length/2), list=read.hypotheses(l,i,i+1,[l.chars[i].c]);
      const id=list.find(v=>v.kind==='same'), own=list.find(v=>v.kind==='外の仮説')||id;
      const other=list.find(v=>v.kind!=='same' && v.kind!=='外の仮説' && v.text!==id.text);
      if(id.score<0 || !other) continue;
      idScores.push(id.score); gaps.push(own.score-other.score);
    }
    const idLevel=idScores.length?distribution(idScores):null, gapLevel=gaps.length?distribution(gaps):null;
    // 正しい読みの合い方：確かに同じ行の1〜6字を、見本帳の同じ字（ほかの所の字）で描き直したときの合い方。
    // 読みの候補は見本帳の字で描くので、その場の字をそのまま描いた「そのまま」より低く出る。比べる相手をそろえる。
    // 描き直す字が多いほど、字の幅の誤差が積み重なって低く出るので、字数ごとに測り、候補の字数に合わせて使う。
    const MAXM=6, selfBy=[...Array(MAXM+1)].map(()=>[]);
    for(let k=0;k<sameLines.length;k+=Math.max(1,Math.floor(sameLines.length/40))) {
      const l=sameLines[k];
      for(let m=1;m<=MAXM;m++) {
        if(m>l.chars.length || selfBy[m].length>=40) continue;
        const i=Math.min(Math.max(0,Math.floor(l.chars.length/2)-1),l.chars.length-m);
        const text=l.chars.slice(i,i+m).map(c=>c.c).join('');
        const ex=read.hypotheses(l,i,i+m,[text],true).find(v=>v.kind==='外の仮説');
        if(ex && ex.score>=0) selfBy[m].push(ex.score);
      }
    }
    const selfScores=selfBy.slice(1,4).flat();
    const readLevel=selfScores.length?distribution(selfScores):idLevel;
    //   m字の候補の物差し（その字数の見本が少なければ、見本の足りる一番近い少ない字数のもの）
    const readLevelFor=m=>{
      for(let k=Math.min(MAXM,Math.max(1,m));k>=1;k--) if(selfBy[k].length>=5) return distribution(selfBy[k]);
      return readLevel;
    };
    // 正しい読みの合い方の下限。ページの物差し（readLevelFor）は、ページの確かに同じ行で測るので、読む行の字が
    // ページの多くの行より小さい（注記など）と、その行で正しい候補が出す合い方より高い（小さい字ほど、画素より細かい
    // 位置のずれやぼけで低く出る）。読む行そのものに、変化の窓にかからない所があれば、そこの m 字を見本帳の字で
    // 描き直した合い方（近い所から3か所の中央値）を行の物差しにする。行の物差しがページのものより低いときだけ使う
    // （高いときにページのものより厳しくはしない）。幅（mad）はページのもの。
    function localSamples(l,a,b,m) {
      const ch=l.chars, n=ch.length, out=[];
      if(n<m+2) return out;
      const em=ch[0].box[3]-ch[0].box[1], reach=Math.round(1.1*em);
      const span=(i,j)=>{const p=Math.max(0,i-2), q=Math.min(n,j+3); return [ch[p].box[0]-reach, ch[q-1].box[2]+em+reach];};
      const [t0,t1]=span(a,Math.max(b,a+1)), spots=[];
      for(let i=0;i+m<=n;i++) {
        const [s0,s1]=span(i,i+m);
        if(s1>t0 && s0<t1) continue;
        if(ch.slice(Math.max(0,i-2),Math.min(n,i+m+3)).some(c=>c.hidden)) continue;
        spots.push([Math.min(Math.abs(i-a),Math.abs(i-b)),i]);
      }
      spots.sort((u,v)=>u[0]-v[0]);
      for(const [,i] of spots.slice(0,3)) {
        const text=ch.slice(i,i+m).map(c=>c.c).join('');
        const ex=read.hypotheses(l,i,i+m,[text],true).find(v=>v.kind==='外の仮説');
        if(ex && ex.score>=0) out.push(ex.score);
      }
      return out;
    }
    //   許す幅は、描き直しどうしのばらつき（2·mad）に、正しい候補が2位にふつう勝つ差（gapLevel.mid）を足したもの。
    //   読みの候補は描き直しと違って、字数が変わる・別の行の字を描き足すので、描き直しのばらつきより広くずれる
    //   （試験一式の記録では、正しい読みの不足は描き直しの中央値から最大 .04 ほど。2·mad はページによって .012 まで狭い）。
    //   これより広く外れるものは、どの候補も合っていない（試験一式の記録では .28 以上。間にある誤った読みは小窓で落ちる）。
    function floor(l,a,b,m) {
      const page=readLevelFor(m), local=localSamples(l,a,b,m).sort((u,v)=>u-v);
      const mid=local.length?Math.min(page.mid,local[Math.floor((local.length-1)/2)]):page.mid;
      floor.last={page:[+page.mid.toFixed(3),+page.mad.toFixed(3)],local:local.map(v=>+v.toFixed(3))};
      return mid-2*page.mad-gapLevel.mid;
    }
    // 似た字の組（0 と O、ー と 一 など）の見分け。形がほとんど同じ組では、正しい読みでも2位との差が、ふつうの字で
    // 測った物差し（need）に届かない。そこで組ごとに、同じページの確かに同じ行の同じ字（例：「0」）で、その字と相手の字を
    // どちらも見本帳の字で描いて比べた差 g を測り（本当にその字のときの差の分布）、物差しにする。両方を見本帳の字で描くのは、
    // その場の字をそのまま描いた「そのまま」は位置の端数まで合うぶん有利で、本当は相手の字のときにも勝ちうるから。
    const pairCache=new Map();
    function pairGap(l,i,x,y) {
      const ex=read.hypotheses(l,i,i+1,[x,y],true).filter(v=>v.kind==='外の仮説');
      const sx=ex.find(v=>v.to===x)?.score, sy=ex.find(v=>v.to===y)?.score;
      return sx==null || sy==null || sx<0 || sy<0 ? null : sx-sy;
    }
    function pairLevel(x,y,font,size) {
      const key=[x,y,font,size].join('|');
      if(pairCache.has(key)) return pairCache.get(key);
      const spots=[];
      for(const l of sameLines) for(const [i,c] of l.chars.entries())
        if(c.c===x && c.font===font && c.size===size && !l.chars.slice(Math.max(0,i-2),i+3).some(q=>q.hidden)) spots.push([l,i]);
      const gaps=[];
      for(let k=0;k<spots.length && gaps.length<20;k+=Math.max(1,Math.floor(spots.length/20))) {
        const g=pairGap(spots[k][0],spots[k][1],x,y);
        if(g!==null) gaps.push(g);
      }
      const level=gaps.length>=8?distribution(gaps):null;
      pairCache.set(key,level);
      return level;
    }
    function assess(part,a0,b0,external=[]) {
      if(!idLevel) return null;
      // 区切った行は区切る前の行全体で読む。窓の始まりは変化の前の字のずれに合わせる（hypotheses）。
      const l=part.whole?{chars:part.whole.chars,dx:part.dx,dy:part.dy}:part, a=a0+(part.start||0), b=b0+(part.start||0);
      const list=read.hypotheses(l,a,b,external);
      if(b-a>3 && list.length===1) return {range:[a,b],ok:false,why:'範囲が長い'};
      const top=list[0], id=list.find(v=>v.kind==='same');
      const second=list.find(v=>v!==top && v.text!==top.text);
      // 正しい候補は、確かに同じ行で測ると、他の候補にふつう gapLevel.mid 以上の差で勝つ。それ未満の差では読まない。
      const need=gapLevel.mid;
      const lead=top.lead;
      // 読みの文字列は、行の字に読んだ変更を当てて、変化の範囲 [a,b) の字で作る（描いた窓に入った字で作ると、
      // 行をずらして当てた候補では窓に入る字がずれ、そのままの文字列と範囲が合わなくなる）。
      const cs=l.chars.map(c=>c.c), edited=cs.slice();
      if(top.kind==='外の仮説') edited.splice(a,b-a,...top.to);
      else if(top.kind==='置き換え') edited[top.at]=top.to;
      else if(top.kind==='削除') edited.splice(top.at,1);
      else if(top.kind==='追加') edited.splice(top.at,0,top.to);
      else if(top.kind==='入れ替え') [edited[top.at],edited[top.at+1]]=[edited[top.at+1],edited[top.at]];
      const lo=Math.min(a,top.at??a), hi=Math.max(b,(top.at??b)+(top.kind==='入れ替え'?2:top.kind==='追加'?0:1));
      const r={range:[a0,b0],kind:top.kind,at:top.at==null?top.at:top.at-(part.start||0),to:top.to,
        text:edited.slice(lo,hi+edited.length-cs.length).join(''),same:cs.slice(lo,hi).join(''),window:top.text,
        lead,score:top.score,second:second?.score,idScore:id.score,win:list.win};
      if(globalThis.window?.__pcDebugLines) Object.assign(r,{secText:second?second.kind+':'+second.text:null,need});
      // 赤の書き込みで大半が隠れた字は読まない（隠れた字の代わりに「何もない」が合ってしまう）。取り消し線のように
      // 字の一部にかかるだけなら、候補の違いは見える所に出る（見えない所でしか違わなければ「2位と差がない」で落ちる）。
      if(l.chars.slice(Math.max(0,a-1),Math.min(l.chars.length,b+1)).some(c=>c.open<.5)) r.why='赤で隠れている';
      // 1位が、窓の中では「そのまま」と同じ字の並びになる候補（窓の外だけを変える候補）なら、「そのまま」として扱う。
      else if(top.kind==='same' || top.text===id.text) {
        r.why='そのままが最もよい';
        // 「そのまま」も、読めたときと同じ物差しで確かめる：合い方が下限以上、2位に need 以上の差で勝ち、小窓でも合う。
        // そのときは範囲を「同じ」とする。字ごとの見分けは、よく似た字の組（数字どうしなど）では元の差が揺れより小さく、
        // 1字の相関の揺れで相手の字が勝つことがある。行の窓全体を両方の字で描き比べたこの結果の方が確かで、
        // 読みを受け入れるのと同じ強さの裏づけがあるときだけ使う（赤にかかる字を含む範囲は使わない）。
        //   2位との差が need に届かなくても、need 未満の候補がどれも似た字への1字の置き換えで、その組の物差しで
        //   見分けられるとき（組が見分けられる：mid≥4·mad、この所の差 g≥mid−2·mad。本当に相手の字なら g は −mid の
        //   あたりに出るので、そこから 6·mad 以上離れている）は、差が足りたとみる。
        const rivals=list.filter(v=>v!==top && v.text!==top.text && top.score-v.score<need);
        const dbg=globalThis.window?.__pcDebugLines?(r.pairDbg=[]):null;
        const pairs=()=>rivals.length>0 && rivals.every(v=>{
          if(v.kind!=='置き換え') {dbg?.push(v.kind); return false;}
          const c=l.chars[v.at], lv=pairLevel(c.c,v.to,c.font,c.size);
          const g=lv && lv.mid>0 && lv.mid>=4*lv.mad?pairGap(l,v.at,c.c,v.to):null;
          dbg?.push([c.c+'>'+v.to,lv&&+lv.mid.toFixed(3),lv&&+lv.mad.toFixed(3),g==null?null:+g.toFixed(3)]);
          return g!==null && g>=lv.mid-2*lv.mad;
        });
        if(!l.chars.slice(a,b).some(c=>c.open<1) && top.score>=floor(l,a,b,b-a) &&
          (top.score-(second?.score??-1)>=need || (r.byPair=pairs())) && top.inkSquares.every(v=>squareFar(v)<=13.139815230550873)) r.confirmed=true;
        if(globalThis.window?.__pcDebugLines) r.fail=[l.chars.slice(a,b).some(c=>c.open<1)?'hid':'',top.score<floor(l,a,b,b-a)?'floor':'',
          top.score-(second?.score??-1)<need?'gap':'',top.inkSquares.every(v=>squareFar(v)<=13.139815230550873)?'':'sq'].filter(Boolean).join('+');
      }
      else if(top.score<floor(l,a,b,Math.max(b-a,[...(top.to||'')].length))) r.why='どの候補も合わない';
      else if(top.score-(second?.score??-1)<need) r.why='2位と差がない';
      else if(top.score-id.score<need) r.why='そのままと差がない';
      // 3e-3 の参考行の小窓の99.9%点。候補間の差が十分でも局所的な不一致を残さない。
      else if(!top.inkSquares.every(v=>squareFar(v)<=13.139815230550873))
        r.why='小窓で合わない';
      const text=edited.slice(lo,hi+edited.length-cs.length);
      if(!r.why && l.chars.slice(Math.max(0,lo-1),Math.min(l.chars.length,hi+1)).some(c=>c.open<1) && !decided(read,l,lo,hi,text,need))
        r.why='赤の下の字を決められない';
      r.ok=!r.why;
      if(globalThis.window?.__pcDebug) r.top=list.slice(0,6).map(v=>[v.kind,v.to,v.text,+v.score.toFixed(3),v.dx,v.dy]).concat([['id',id.dx,id.dy,+id.score.toFixed(3)],['level',+idLevel.mid.toFixed(3),+idLevel.mad.toFixed(3),+gapLevel.mid.toFixed(3),+readLevel.mid.toFixed(3),+readLevel.mad.toFixed(3)],['levelFor',...(lv=>[+lv.mid.toFixed(3),+lv.mad.toFixed(3)])(readLevelFor(Math.max(b-a,[...(top.to||'')].length)))],['floor',floor.last||null],['by',...selfBy.map(v=>v.length?+distribution(v).mid.toFixed(3)+'/'+(+distribution(v).mad.toFixed(3)):null)]]);
      return r;
    }
    for(const l of lines) {
      l.reads=[];
      if(l.status==='different' && idLevel)
        l.reads=l.ranges.map(([a,b])=>assess(l,a,b));
    }
    // 「そのまま」が読みと同じ強さで確かめられた範囲は、違いではなかった（字ごとの見分けの揺れ）。範囲から外し、字の読みも消す。
    for(const l of lines) {
      if(!l.reads.some(r=>r?.confirmed)) continue;
      const keep=l.reads.map(r=>!r?.confirmed);
      for(const [i,[a,b]] of l.ranges.entries()) if(!keep[i]) for(const c of l.chars.slice(a,b)) c.read=null;
      l.ranges=l.ranges.filter((_,i)=>keep[i]); l.reads=l.reads.filter((_,i)=>keep[i]);
      if(!l.ranges.length) l.status=l.doubt?'unknown':'same';
    }
    // 段落の組み直し：行の端で字が出入りしたように読めても、隣の行の端の字が移っただけなら変化ではない
    // （段落の前の方で字が増減すると、後ろの行の折り返しが1字ずつずれる。実際の直しは別の所で見つかる）。
    //   末尾に足された字が次の行の頭の字、頭に足された字が前の行の末尾の字なら組み直し。
    //   端の字が消えたように読めるときは、隣の行に、その字が足された読みがあるときだけ組み直しとする。
    {
      const em=l=>l.box[3]-l.box[1];
      //   行の範囲は、区切った行なら同じ行の部分をまとめた範囲。隣の行は、その範囲と横に重なる次(前)の段の行の、いちばん左(右)の部分
      const row=l=>{const ps=l.whole?lines.filter(q=>q.whole?.chars===l.whole.chars):[l]; return [Math.min(...ps.map(q=>q.box[0])),Math.max(...ps.map(q=>q.box[2]))];};
      const across=(q,[x0,x1])=>Math.min(q.box[2],x1)>Math.max(q.box[0],x0);
      const next=l=>{const r=row(l); return lines.filter(q=>q!==l && sameFace(q.box,l.box,split) && across(q,r) && q.box[1]>=l.box[3]-.2*em(l) && q.box[1]<=l.box[3]+em(l))
        .sort((p,q)=>p.box[1]-q.box[1] || p.box[0]-q.box[0])[0];};
      const prev=l=>{const r=row(l); return lines.filter(q=>q!==l && sameFace(q.box,l.box,split) && across(q,r) && q.box[3]<=l.box[1]+.2*em(l) && q.box[3]>=l.box[1]-em(l))
        .sort((p,q)=>q.box[3]-p.box[3] || q.box[2]-p.box[2])[0];};
      const first=l=>l&&(l.whole?.chars||l.chars)[0]?.c, last=l=>l&&(l.whole?.chars||l.chars).at(-1)?.c;
      const isStart=(l,at)=>at===0 && !((l.start||0)>0);
      const isEnd=(l,at,n)=>at===n && (!l.whole || (l.start||0)+l.chars.length===l.whole.chars.length);
      const read=(l,kind,where,c)=>l?.reads.find(r=>r?.ok && r.kind===kind && (where==='start'?isStart(l,r.at):isEnd(l,r.at,kind==='削除'?l.chars.length-1:l.chars.length)) && (kind==='追加'?r.to:l.chars[r.at]?.c)===c);
      for(const l of lines) for(const r of l.reads) {
        if(!r?.ok) continue;
        if(r.kind==='追加' && isEnd(l,r.at,l.chars.length) && r.to===first(next(l))) r.reflow=true;
        else if(r.kind==='追加' && isStart(l,r.at) && r.to===last(prev(l))) r.reflow=true;
        else if(r.kind==='削除' && isEnd(l,r.at,l.chars.length-1) && read(next(l),'追加','start',l.chars[r.at].c)) r.reflow=true;
        else if(r.kind==='削除' && isStart(l,r.at) && read(prev(l),'追加','end',l.chars[r.at].c)) r.reflow=true;
      }
      const nearest=(l,centre)=>{
        let k=0;
        for(const [i,c] of l.chars.entries())
          if(Math.abs((c.box[0]+c.box[2])/2+(c.at?.[0]??l.dx)-centre)<Math.abs((l.chars[k].box[0]+l.chars[k].box[2])/2+(l.chars[k].at?.[0]??l.dx)-centre)) k=i;
        return k;
      };
      const moved=new Set();
      for(const l of lines) {
        if(!l.reads.some(r=>r?.reflow)) continue;
        //   組み直しで移った字のインク(行の端の外の残り)は、説明できないインクから除く
        const gone=l.ranges.filter((_,i)=>l.reads[i]?.reflow);
        l.extra=l.extra.filter(r=>{const k=nearest(l,(r[0]+r[2])/2); if(gone.some(([a,b])=>k>=a-1 && k<=b)) {moved.add(r); return false;} return true;});
        const keep=l.ranges.map((_,i)=>!l.reads[i]?.reflow);
        l.ranges=l.ranges.filter((_,i)=>keep[i]); l.reads=l.reads.filter((_,i)=>keep[i]);
        l.reflow=true;
        if(!l.ranges.length && l.status==='different') l.status=l.doubt?'unknown':'same';
      }
      if(moved.size) residual=residual.filter(r=>!moved.has(r));
    }
    const calibration={mid,mad,limit,count:errors.length,rank,spread,odd,sigma:soft.sigma,idLevel,gapLevel,readLevel};
    if(globalThis.window?.__pcDebugText) for(const l of lines) if(window.__pcDebugText==='*' || l.chars.map(c=>c.c).join('').includes(window.__pcDebugText))
      (PC._lvText=PC._lvText||[]).push({t:l.chars.map(c=>c.c).join(''),st:l.status,reads:l.reads.map(r=>r&&{ok:r.ok,kind:r.kind,at:r.at,to:r.to,text:r.text,why:r.why,reflow:r.reflow}),box:l.box,start:l.start,whole:l.whole&&l.whole.chars.length,dx:l.dx,dy:l.dy,fit:l.fit,causes:l.causes,ranges:l.ranges,extra:l.extra,found:l.found,far:l.chars.map(c=>c.far),read:l.chars.map(c=>c.read),residualNear:residual.filter(r=>overlap([l.found[0]-40,l.found[1]-40,l.found[2]+40,l.found[3]+40],r)>0)});
    if(globalThis.window?.__pcDebugLines) (PC._lvLines=PC._lvLines||[]).push(lines.map(l=>({t:l.chars.map(c=>c.c).join(''),vis:l.chars.map(c=>+(c.visible??1).toFixed(2)),hid:l.chars.map(c=>c.hidden?[+(c.visible).toFixed(2),c.hf==null?null:+c.hf.toFixed(1),c.hm==null?null:+c.hm.toFixed(2),c.hr||null]:null),k:l.k,far:l.chars.map(c=>c.far==null?null:+c.far.toFixed(1)),fit:+(l.fit||0).toFixed(3),box:l.box,dx:l.dx,dy:l.dy,score:+(l.score||0).toFixed(3),st:l.status,causes:l.causes,alt:l.alternatives.map(a=>[a.dx,a.dy,+a.score.toFixed(3)]),drift:l.drift,f:l.dbgFine,rv:l.chars.map(c=>c.rival?[c.rival.c,+c.rival.score.toFixed(3),+c.rival.like.toFixed(3),c.dm==null?null:+c.dm.toFixed(3)]:null),reads:(l.reads||[]).map(r=>r&&{range:r.range,kind:r.kind,to:r.to,text:r.text,same:r.same,ok:r.ok,why:r.why||null,fail:r.fail||null,byPair:r.byPair??null,pd:r.pairDbg||null,conf:!!r.confirmed,sec:r.secText??null,need:r.need==null?null:+r.need.toFixed(3),gap:r.second==null?null:+(r.score-r.second).toFixed(3),score:r.score==null?null:+r.score.toFixed(3)})})));
    if(!turn) return {assess,lines,verticalBoxes,residual,calibration,unexplained};
    // 回した帯の結果を元ページの座標に戻す。読み（assess）は回したままの行で行う。
    // 帯の中のインクで、どの列にも付かなかったものは捨てる（その場所は元ページの照合が受け持つ）。
    const moved=new Map(), kept=[];
    for(const r of residual) {
      if(r[1]<split) {kept.push(r); continue;}
      if(!lines.some(l=>turned(l) && l.extra.includes(r))) continue;
      const b=turn.back(r); moved.set(r,b); kept.push(b);
    }
    if(globalThis.window?.__pcDebug) (PC._lvDbg=PC._lvDbg||[]).push({turn:{split},lines:lines.filter(turned).map(l=>({t:l.chars.map(c=>c.c).join(''),box:turn.back(l.box),dx:l.dx,dy:l.dy,fit:+(l.fit||0).toFixed(3),score:+(l.score||0).toFixed(3),st:l.status,causes:l.causes,ranges:l.ranges,alt:l.alternatives.length,drift:l.drift,far:l.chars.map(c=>c.far==null?null:+c.far.toFixed(1)),boxes:l.chars.map(c=>c.box),rival:l.chars.map(c=>c.rival&&[c.rival.c,+c.rival.score.toFixed(3),+c.rival.like.toFixed(3),+(1-c.error).toFixed(3)]),extra:l.extra,at:l.chars.map(c=>c.at),font:l.chars[0].font,size:l.chars[0].size,adv:l.chars.map(c=>c.adv),read:l.chars.map(c=>c.read)})),level,cal:{mid,mad}});
    const out=lines.map(l=>{
      if(!turned(l)) return l;
      const [dx,dy]=turn.backShift([l.dx,l.dy]);
      return {...l,inner:l,vertical:true,box:turn.back(l.box),found:turn.back(l.found),dx,dy,
        extra:l.extra.map(r=>moved.get(r)),inkMarks:(l.inkMarks||[]).map(([k,r])=>[k,moved.get(r)]),
        chars:l.chars.map(c=>({...c,box:turn.back(c.box),at:c.at&&turn.backShift(c.at)}))};
    });
    return {assess:(l,a,b,external)=>assess(l.inner||l,a,b,external),lines:out,verticalBoxes,residual:kept,calibration,unexplained};
  }
  // pageText は切り抜き前の座標（pt）。it は元の items の添字を保つ。
  function cropPage(page, crop) {
    if (!crop) return page;
    const [x, y, right, bottom] = crop;
    const shift = ([a,b,c,d]) => [a-x,b-y,c-x,d-y];
    const chars = page.chars.filter(({box:[a,b,c,d]}) =>
      x <= (a+c)/2 && (a+c)/2 < right && y <= (b+d)/2 && (b+d)/2 < bottom
    ).map(c => ({...c, box:shift(c.box)}));
    const items = page.items.map(i => ({...i, box:shift(i.box), bl:i.bl == null ? i.bl : i.bl-y}));
    return {...page, chars, items};
  }
  // ---- 見本帳にない字への書き換えの疑いを、文字の読み取り（OCR）で確かめる ----
  //   字形の比べは、成果物のページにある同じ書体の字（見本帳）としか比べられない。成果物にない字（指示のない書き換えで消えた字。
  //   細字にはあるが太字にはない字も同じ）が紙にあると、どの見本にも負けず（m≥0）、合い方の外れ（far）が少し大きいだけになり、
  //   ふつうの字のばらつきと見分けられない。その字だけ、前後1字ずつを含めて紙を OCR で読む。
  //   読む字：外れが、ページの基準（0）と行の中央値の低いほうより OCR_LO 以上大きい字。far はページ全体でならした値なので、
  //   きれいに刷れた行（太字・大きな字。中央値が負）では、行の中の目立つ外れがページの基準に届かない。同じ行は書体も刷り具合も
  //   同じなので、行の中央値からの外れで比べる（行の中央値が正の行は、これまでどおりページの基準で比べる）。
  //   読み方：そのままの大きさと2倍に拡大した紙の2通りで読む（OCR の確からしさは拡大の倍率で上下し、どちらか1つに決めると
  //   読める紙と読めない紙が出る。どちらか1つで別の字と読めただけでは、もう一方で前後の字も読めない所の読み違いを拾う）。
  //   2通りとも、前後の字が成果物どおりで真ん中が成果物と別の字（読み違えやすい組でない）と読め、少なくとも一方の確からしさが
  //   OCR_CONF 以上のときだけ、その字を違う範囲にする（読んだ字は示さない。項目は「画像で確認」になる）。
  //   v: verify の結果、scan: 位置合わせした紙（灰色、幅 w・高さ h）、read: PC.ocrReadGray
  const OCR_LO=2.5, OCR_HI=9, OCR_CONF=85, OCR_SCALES=[1,2];
  async function ocrSuspects(v,scan,w,h,read=PC.ocrReadGray) {
    let n=0;
    const kanaKanji=t=>/^[\u3041-\u30ff\u3400-\u9fff\uf900-\ufaff]$/.test(t);
    const median=a=>{const s=[...a].sort((x,y)=>x-y), k=s.length>>1; return s.length%2?s[k]:(s[k-1]+s[k])/2;};
    for(const l of v.lines) {
      if(l.vertical || l.status==='vertical' || l.inner) continue;
      const fars=l.chars.filter(q=>!q.hidden && q.far!=null).map(q=>q.far);
      const base=fars.length>=3 ? Math.min(0,median(fars)) : 0;
      for(const [i,c] of l.chars.entries()) {
        if(i===0 || i===l.chars.length-1 || c.hidden || c.read || c.far==null || c.far-base<OCR_LO || c.far>OCR_HI) continue;
        if(!kanaKanji(c.c) || l.ranges.some(([a,b])=>a<=i && i<b)) continue;
        const win=l.chars.slice(i-1,i+2);
        if(win.some(q=>q.hidden)) continue;
        const bs=win.map(q=>{const [dx,dy]=q.at||[l.dx,l.dy]; return [q.box[0]+dx,q.box[1]+dy,q.box[2]+dx,q.box[3]+dy];});
        const H=Math.max(...bs.map(b=>b[3]-b[1])), p=Math.round(.3*H);
        const box=[Math.min(...bs.map(b=>b[0]))-p,Math.min(...bs.map(b=>b[1]))-p,Math.max(...bs.map(b=>b[2]))+p,Math.max(...bs.map(b=>b[3]))+p];
        // 読みごとに：前後の字が成果物どおりの所で、真ん中が成果物どおり（same）・別の字（diff）・前後が読めない（none）
        let hit=null, verdict='diff';
        for(const f of OCR_SCALES) {
          const syms=await read(scan,w,h,box,f);
          if(!syms) return n;   // 読めない環境
          n++;
          let got='none';
          for(let j=1;j+1<syms.length;j++) {
            if(syms[j-1].c!==win[0].c || syms[j+1].c!==win[2].c) continue;
            const x=syms[j];
            if(PC.ocrAlike(x.c,c.c)) { got='same'; break; }
            got='diff';
            if([...x.c].length===1 && kanaKanji(x.c) && x.conf>=OCR_CONF && (!hit || x.conf>hit.conf)) hit=x;
          }
          if(got!=='diff') { verdict=got; break; }   // 成果物どおりに読めた・読めない所は、ほかの倍率で読まない
        }
        if(globalThis.window?.__pcDebugOcr) (PC._ocrDbg=PC._ocrDbg||[]).push({t:l.chars.map(q=>q.c).join(''),i,c:c.c,far:+c.far.toFixed(2),base:+base.toFixed(2),verdict,hit:hit&&hit.c+':'+Math.round(hit.conf)});
        if(verdict!=='diff' || !hit) continue;
        c.ocrSuspect=true;
        const k=l.ranges.filter(([a])=>a<i).length;
        l.ranges.splice(k,0,[i,i+1]);
        l.reads=l.reads||[];
        l.reads.splice(k,0,{range:[i,i+1],ok:false,why:'文字の読み取りでは別の字',ocr:true});
        if(!l.causes.includes('ocr')) l.causes.push('ocr');
        if(l.status==='same' || l.status==='unknown') l.status=(l.alternatives.length || l.taken)?'unknown':'different';
      }
    }
    return n;
  }
  PC.lineVerify={locate,verify,cropPage,directions,turnColumns,ocrSuspects};
})(globalThis.PC);
