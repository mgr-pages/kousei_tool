"""架空原稿。内部座標は左上原点の pt。"""
import argparse
from functools import lru_cache
import json
import math
import random
import re
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

fonts = {}
for family in ('gothic', 'mincho'):
    for file in sorted(Path('/usr/share/fonts/opentype/ipafont-' + family).glob('ipa*.ttf')):
        fonts[file.stem] = TTFont(file.stem, str(file))
        pdfmetrics.registerFont(fonts[file.stem])


def word(r):
    return ''.join(r.choices(r.choice(['雲森月葉星岬藍凪灯紋', 'ゆのみほりさねるた', 'ルネシモナトミレ']), k=r.randint(2, 4)))


def price(n, style):
    return ('¥' if style == 1 else '') + format(n, ',' if style < 3 else '') + ('円' if style in (2, 4) else '')


def row(r, b):
    n = r.randint(100, 99999)
    num = r.randint
    values = [word(r), f'Q{r.choice("JKZ")}{r.choice("-/#")}{num(10,99999)}',
              f'{num(1,99)}×{num(1,99)}mm', str(num(1,999))+r.choice('枚個箱'),
              price(n, b['style']), price((11*n+5)//10, b['style']),
              f'{num(25,39)}/{num(1,12):02}/{num(1,28):02}', str(num(10**9,10**13))]
    return [values[j] for j in b['cols']]


def layout(r):
    paper, w, h = r.choice([('A4縦',595,842), ('B5縦',516,729), ('A4横',842,595)])
    margin, columns = r.randint(34,54), r.randint(1,2)
    width = (w-2*margin-24*(columns-1))/columns
    kinds = ['表','文章'] + r.choices(['見出し','図','文章','表'],k=r.randint(0,3))
    r.shuffle(kinds)
    blocks = []
    for col in range(columns):
        group = kinds[col::columns]
        weights = [dict(表=5,文章=3,見出し=1,図=2)[k] for k in group]
        y = margin
        for kind, weight in zip(group,weights):
            height = (h-2*margin-14*(len(group)-1))*weight/sum(weights)
            x = margin+col*(width+24)
            size = r.randint(6,12)
            b = dict(kind=kind, box=[x,y,x+width,y+height], font=r.choice(list(fonts)),
                     size=size, lead=size*r.uniform(1.25,1.8), rows=[])
            if kind == '表':
                cols = r.sample(range(8),r.randint(3,8))
                if 5 in cols and 4 not in cols:
                    cols[cols.index(5)] = 4
                b.update(cols=cols, style=r.randrange(5), grid=r.choice([True,False]),
                         band=r.choice([None,(.88,.94,.98),(.97,.93,.83)]),
                         header=r.choice([True,False]))
                b['lead'] = min(b['lead'], height/7)
                count = r.randint(5,min(25,int(height/b['lead']+.001)-1-int(b['header'])))
                b['rows'] = [row(r,b) for _ in range(count)]
            elif kind == '文章':
                b['width'] = width*r.uniform(.72,1)
                lines = max(1,int(height/b['lead']))
                count = r.randint(1,min(4,max(1,lines//2)))
                b['slot'] = height/count
                limit = max(1, int(b['width']/size)*int(b['slot']/b['lead'])-5)
                for _ in range(count):
                    s = ''.join(f'{word(r)}の{word(r)}を{r.choice(["重ねます","並べます","包みます"])}。' for _ in range(r.randint(2,8)))
                    b['rows'].append([s[:limit]])
            else:
                b['rows'] = [[word(r)+'の'+word(r) if kind == '見出し' or r.randrange(2) else '']]
            blocks.append(b)
            y += height+14
    return dict(paper=paper,w=w,h=h,columns=columns,margin=margin,blocks=blocks)


def reflow_page(r):
    size = r.randint(9,12)
    font = r.choice(list(fonts))
    lead = size*r.uniform(1.35,1.58)
    blocks, changes = [], []
    page = dict(paper='A5縦',w=420,h=595,columns=1,margin=35,blocks=blocks,changes=changes)

    def block(kind,y,old,new,shift=0):
        blocks.append(dict(kind=kind,box=[35,y,320,y+6*lead],font=font,size=size,
                           lead=lead,slot=6*lead,width=285,rows=[[old]],new=[[new]],shift=shift))

    def change(kind,before,after,cause=None,**extra):
        changes.append(dict(id=len(changes)+1,kind=kind,block=len(blocks)-1,type=blocks[-1]['kind'],
                            red=False,instruction=None,followed=None,expected=None,cause=cause,
                            before=before,after=after,oldIndex=0,newIndex=0,col=None,**extra))

    def paragraph():
        return ''.join(f'{word(r)}の{word(r)}を並べます。' for _ in range(r.randint(5,7)))

    text = paragraph()
    pos = r.randint(3,12)
    a,b = '',word(r)
    if r.randrange(2):
        a,b = b,a
    block('文章',60,text[:pos]+a+text[pos:],text[:pos]+b+text[pos:])
    change('insert' if b else 'delete',a,b,offset=pos)
    changes[-1]['col'] = 0

    heading = word(r)+'の'+word(r)
    add = bool(r.randrange(2))
    block('見出し',200,'' if add else heading,heading if add else '')
    change('headingAdd' if add else 'headingDelete',*(['',heading] if add else [heading,'']))
    gap = lead*r.randint(2,4)
    for y in (200,350):
        s = paragraph()
        block('文章',y+(0 if add else gap),s,s,gap if add else -gap)
        change('move',s,s,cause=2)
    s = ''.join(word(r) for _ in range(8))
    block('縦組み',65,s,s)
    blocks[-1]['box'] = [355,65,375,510]
    return page


def render(page, path, side):
    h = page['h']
    c = Canvas(str(path), pagesize=(page['w'],h), invariant=1)
    lines = []
    for b in page['blocks']:
        x,y,right,bottom = b['box']
        font,size,dy = b['font'],b['size'],b['lead']
        if side=='new':
            y += b.get('shift',0)
        rows = b[side]
        boxes = b[side+'Boxes'] = []
        def measure(s):
            return pdfmetrics.stringWidth(s,font,size)

        def put(s,a,t,width):
            scale = min(1,width/max(.01,measure(s)))
            c.saveState()
            c.translate(a,h-t-size*.88)
            c.scale(scale,1)
            c.setFont(font,size)
            c.drawString(0,0,s)
            c.restoreState()
            return [a,t,a+max(1,measure(s)*scale),t+size]

        if b['kind']=='縦組み':
            column = [put(ch,x,y+i*size*1.1,size) for i,ch in enumerate(rows[0][0])]
            boxes.append(column)
            lines.append(union(column))
        elif b['kind'] == '表':
            cw = (right-x)/len(b['cols'])
            labels = '品名 品番 寸法 数量 金額 税込 日付 コード'.split()
            for i in range(-int(b['header']),len(rows)):
                t = y+(i+int(b['header']))*dy
                if i<0 or (i%2 and b['band']):
                    c.setFillColorRGB(*(b['band'] if i>=0 else (.8,.85,.87)))
                    c.rect(x,h-t-dy,right-x,dy,fill=1,stroke=0)
                    c.setFillColorRGB(0,0,0)
                cells = []
                for j,k in enumerate(b['cols']):
                    a = x+j*cw
                    if b['grid']:
                        c.setLineWidth(.35)
                        c.rect(a,h-t-dy,cw,dy)
                    cells.append(put(labels[k] if i<0 else rows[i][j],a+1,t+(dy-size)/2,cw-2))
                if i>=0:
                    boxes.append(cells)
                lines.append([x,cells[0][1],right,cells[0][3]])
        elif b['kind'] == '文章':
            for i,(s,) in enumerate(rows):
                t = y+i*b['slot']
                para = []
                while s:
                    n = 1
                    while n<len(s) and measure(s[:n+1])<=b['width']:
                        n += 1
                    para.append(put(s[:n],x,t,b['width']))
                    s,t = s[n:],t+dy
                boxes.append(para)
                lines.extend(para)
        else:
            if b['kind']=='図':
                c.setFillColorRGB(.64,.79,.83)
                c.roundRect(x,h-bottom,right-x,bottom-y,5,fill=1,stroke=0)
                c.setFillColorRGB(0,0,0)
            a = put(rows[0][0],x+5,y+3,right-x-10)
            boxes.append([a])
            if rows[0][0]:
                lines.append(a)
    if 141 <= page['seed'] <= 180:
        c.rect(341,h-40,43,23)
    page[side+'Lines'] = lines
    return c


def union(boxes):
    return [fn(a) for fn,a in zip((min,min,max,max),zip(*boxes))]


@lru_cache(maxsize=None)
def descriptor(font, ch):
    """見本帳と同じく字枠を6×6に分け、インク量を平均0、長さ1にする。"""
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
    face = ImageFont.truetype(fonts[font].face.filename, 48)
    w = max(1, round(face.getlength(ch)))
    image = Image.new('L', (w, 48))
    ImageDraw.Draw(image).text((0, 42), ch, font=face, anchor='ls', fill=255)
    y, x = np.indices((48, w))
    v = np.bincount((y//8*6 + x*6//w).ravel(), weights=np.asarray(image).ravel(), minlength=36)
    v -= v.mean()
    return v / (np.linalg.norm(v) or 1)


def similar(page, font, ch):
    # 表と文章の先頭行は編集しないため、成果物にも必ず残る。
    chars = {c for b in page['blocks'] if b['kind'] in ('表', '文章')
             for cell in b['rows'][0] for c in cell if c != ch and c.isdigit() == ch.isdigit()}
    v = descriptor(font, ch)
    return max(sorted(chars), key=lambda c: v @ descriptor(font, c), default=None)


def edit(page, seed, r):
    red_set = 301 <= seed <= 400
    changes = page['changes'] = []
    candidates = []
    for k,b in enumerate(page['blocks']):
        b['new'] = [a[:] for a in b['rows']]
        if b['kind']!='図' and not (red_set and b['kind']=='見出し'):
            # 表の先頭行と最初の段落は保存
            candidates.extend((k,i) for i in range(int(b['kind']!='見出し'),len(b['rows'])))
    r.shuffle(candidates)
    count = 0 if not red_set and seed%8==0 else r.randint(1,6)
    structural = set()
    reserved = set()
    for k,i in candidates:
        if count==0:
            break
        b = page['blocks'][k]
        if (k,i) in reserved:
            continue
        old = b['rows'][i]
        cols = b.get('cols',[0])
        j = r.choice([a for a,v in enumerate(cols) if v!=5])
        s = old[j]
        if red_set:
            red = True
            good = r.random() < .5
            wrong = not good and r.random() >= .7
        else:
            red = bool(r.randrange(2))
            good = r.random()>=.15 if red else None
        options = ['insert','delete']
        if cols[j]==0:
            options += ['word']*3
        digits = [a for a,t in enumerate(s) if t.isdigit()]
        pairs = [a for a in digits if a+1 in digits and s[a]!=s[a+1]]
        if digits:
            options += ['digit']*4
        if pairs:
            options += ['transpose']*3
        if cols[j]==4:
            options = ['digit']*3+(['transpose'] if pairs else [])
        if b['kind']=='表' and k not in structural and i+1<len(b['rows']) and (k,i+1) not in reserved:
            # 行操作には別の字への置換がない。
            rows = ['rowAdd','rowDelete','rowSwap']
            if not red_set:
                options += rows
            elif not wrong and r.random() < .05:
                options = rows
        op = r.choice(options)
        parent = len(changes)+1

        def record(kind, a, z, col, before, after, expected=None, cause=None):
            mark = {'rowAdd':'1行追加','rowDelete':'行トル','rowSwap':'入れ替え'}.get(kind)
            changes.append(dict(id=len(changes)+1,kind=kind,block=k,type=b['kind'],
                                red=red and not cause, instruction=(mark or r.choice(['取消','引出','丸'])) if red and not cause else None,
                                followed=None if cause else good, cause=cause, before=before, after=after,
                                expected=expected if red and not cause else None, oldIndex=a,newIndex=z,col=col))

        reserved.add((k,i))
        count -= 1
        if op.startswith('row'):
            structural.add(k)
            reserved.add((k,i+1))
            added = row(r,b)
            before = [] if op=='rowAdd' else old + (b['rows'][i+1] if op=='rowSwap' else [])
            target = added if op=='rowAdd' else [] if op=='rowDelete' else b['rows'][i+1]+old
            join = lambda a: ' '.join(a)
            record(op,i,i,None,join(before),join(before if good is False else target),join(target))
            if good is not False:
                b['action'] = [op,i,parent,added]
            continue
        pos = r.randrange(len(s))
        end = pos+1
        if op=='digit':
            lookalikes = {'0':'689','6':'0895','8':'0693','9':'068','3':'8','1':'7','7':'1','5':'6'}
            close = [a for a in digits if s[a] in lookalikes] if red_set else []
            pos = r.choice(close or digits)
            end = pos+1
            val = r.choice(lookalikes[s[pos]]) if close else str((int(s[pos])+r.randint(1,9))%10)
        elif op=='transpose':
            pos = r.choice(pairs)
            end = pos+2
            val = s[pos:end][::-1]
        elif op=='word':
            pos = 0 if b['kind']!='文章' else r.choice([0]+[a.end() for a in re.finditer('。',s) if a.end()<len(s)])
            end = s.find('の',pos) if b['kind']!='表' else len(s)
            if end<0:
                end = len(s)
            val = word(r)
            while val==s[pos:end]:
                val = word(r)
        elif op=='insert':
            end = pos
            val = r.choice('青波灯' if not digits else '12345')
        else:
            val = ''
        if (181 <= seed <= 220 or red_set) and op in ('word', 'digit') and pos < end and (r.randrange(3)==0 if red_set else r.randrange(2)):
            at = r.randrange(pos, end)
            candidate = similar(page, b['font'], s[at])
            if candidate is not None:
                op, pos, end, val = 'similar', at, at+1, candidate
        actual = val
        if red_set and not good:
            actual = s[pos:end]
            if wrong:
                pool = '0123456789' if digits else '霞空花'
                actual = r.choice([ch for ch in pool if ch not in (actual, val)])
        elif good is False:
            actual = s[pos:end] if r.randrange(2) else ('霞' if not digits else str((int(val or 0)+2)%10))
            if actual==val:
                actual = s[pos:end]
        new = s[:pos]+actual+s[end:]
        b['new'][i][j] = new
        record(op,i,i,j,s[pos:end],actual,val)
        changes[-1]['offset'] = pos
        if cols[j]==4 and 5 in cols:
            tax = cols.index(5)
            n = int(re.sub(r'\D','',new))
            value = price((11*n+5)//10,b['style'])
            if old[tax]!=value:
                b['new'][i][tax] = value
                record('tax',i,i,tax,old[tax],value,cause=parent)

    for k,b in enumerate(page['blocks']):
        if 'action' not in b:
            continue
        op,i,parent,added = b.pop('action')
        rows = b['new']
        if op=='rowSwap':
            rows[i:i+2] = rows[i:i+2][::-1]
            continue
        shift = 1 if op=='rowAdd' else -1
        if shift==1:
            rows.insert(i,added)
        else:
            rows.pop(i)
        for e in changes:
            if e['block']==k and e['oldIndex']>i:
                e['newIndex'] += shift
        for a in range(i+(shift<0),len(b['rows'])):
            record('move',a,a+shift,None,' '.join(b['rows'][a]),' '.join(rows[a+shift]),cause=parent)


def locate(page):
    for e in page['changes'][:]:
        b = page['blocks'][e['block']]
        tail = []
        for side,index,key,field in [('rows','oldIndex','pdf','before'),('new','newIndex','output','after')]:
            i = e[index]
            boxes = b[side+'Boxes'][i]
            if e['col'] is None:
                box = union(boxes+(b[side+'Boxes'][i+1] if e['kind']=='rowSwap' else []))
                if not e[field]:
                    box[3] = box[1]+1
            elif b['kind']=='文章':
                box = boxes[0]
            else:
                box = boxes[e['col']]
            if 'offset' in e:
                s = b[side][i][e['col']]
                length = lambda t: pdfmetrics.stringWidth(t,b['font'],b['size'])
                pos = e['offset']
                if b['kind']=='文章':
                    n = 0
                    for line,box in enumerate(boxes):
                        n = 1
                        while n<len(s) and length(s[:n+1])<=b['width']:
                            n += 1
                        if pos<n or line==len(boxes)-1:
                            break
                        pos,s = pos-n,s[n:]
                    tail.append((boxes[line+1:],s[n:]))
                    s = s[:n]
                scale = (box[2]-box[0])/max(.01,length(s))
                x = box[0]+length(s[:pos])*scale
                box = [x,box[1],x+max(1,length(e[field])*scale),box[3]]
            e[key] = box
        if tail and tail[0][1]!=tail[1][1]:
            page['changes'].append(dict(id=len(page['changes'])+1,kind='reflow',type='文章',block=e['block'],
                cause=e['id'],red=False,instruction=None,followed=None,expected=None,
                before=tail[0][1],after=tail[1][1],pdf=union(tail[0][0]) or e['pdf'],output=union(tail[1][0]) or e['output']))


def pen_stroke(c, r):
    def stroke(x1, y1, x2, y2):
        n = max(3, math.ceil(math.hypot(x2-x1,y2-y1)/7))
        path = c.beginPath()
        path.moveTo(x1,y1)
        for i in range(1,n):
            path.lineTo(x1+(x2-x1)*i/n, y1+(y2-y1)*i/n+r.uniform(-.32,.32))
        path.lineTo(x2,y2)
        c.drawPath(path)

    return stroke


def pen_mark(c, r, stroke, style, a, z, y, height):
    if style=='丸':
        rx = max(2,(z-a)/2+r.uniform(-.5,2))
        ry = height*r.uniform(.34,.62)
        path = c.beginPath()
        for i in range(33):
            angle = i*math.pi/16
            x = (a+z)/2+rx*math.cos(angle)+r.uniform(-.22,.22)
            v = y+ry*math.sin(angle)+r.uniform(-.22,.22)
            (path.lineTo if i else path.moveTo)(x,v)
        c.drawPath(path)
    elif style=='1行追加':
        stroke(a-4,y-3,a,y)
        stroke(a,y,a-4,y+3)
    elif style=='入れ替え':
        c.bezier(a,y+7,a-16,y+7,a-16,y-7,a,y-7)
    elif style!='引出':
        variant = r.choice(['single','double','slash'])
        if variant=='slash':
            stroke(a-1,y-height*.4,z+1,y+height*.4)
        else:
            for dy in ([-1.3,1.3] if variant=='double' else [0]):
                stroke(a-1,y+dy,z+1,y+dy+r.uniform(-.7,.7))


def markup(page,c,r):
    red_set = 301 <= page['seed'] <= 400
    if red_set:
        mode = 'multiply' if page['seed']%2 else 'opaque'
        page['pen'] = dict(mode=mode,width=r.uniform(.6,2))
        if mode=='multiply':
            c.setBlendMode('Multiply')
        c.setLineCap(1)
        c.setLineJoin(1)
        line = pen_stroke(c,r)
    else:
        line = c.line
    for e in page['changes']:
        if not e['red']:
            continue
        a,t,z,u = e['pdf']
        y = page['h']-(t+u)/2
        style = e['instruction']
        color = ((r.uniform(.75,.9),r.uniform(.05,.2),r.uniform(.05,.2)) if red_set else
                 (r.uniform(.7,1),r.uniform(0,.16),r.uniform(0,.18)))
        c.setStrokeColorRGB(*color)
        c.setFillColorRGB(*color)
        c.setLineWidth(page['pen']['width'] if red_set else r.uniform(.55,1.6))
        if red_set:
            pen_mark(c,r,line,style,a,z,y,u-t)
        elif style=='丸':
            c.ellipse(a-2,y-7,z+2,y+7)
        elif style=='1行追加':
            c.lines([(a-4,y-3,a,y),(a,y,a-4,y+3)])
        elif style=='入れ替え':
            c.bezier(a,y+7,a-16,y+7,a-16,y-7,a,y-7)
        elif style!='引出':
            c.line(a,y,z,y+r.uniform(-2,2))
        label = style if e['kind'].startswith('row') else e['expected'] or 'トル'
        if style=='1行追加':
            label += ' '+e['expected']
        tx,ty = a,y+r.choice([-14,8])
        if style=='引出' or e['kind'].startswith('row'):
            tx = r.choice([3,page['w']-page['margin']+2])
            ty = min(page['h']-12,max(6+8*((len(label)-1)//4),y+r.uniform(-29,29)))
            line(a if tx<a else z,y,tx,ty)
        c.setFont('ipag',7)
        for n in range(0,len(label),4):
            c.drawString(tx,ty-8*(n//4),label[n:n+4])


def scan(page,folder,r,save):
    import cv2
    import numpy as np
    import pymupdf
    dpi,quality = r.randint(100,300),r.randint(40,90)
    angle,scale = r.uniform(-.6,.6),r.uniform(.97,1.03)
    noise = r.uniform(.5,6)
    paper = [r.randint(242,255) for _ in range(3)]
    k = dpi/72
    w,h = page['w']*k,page['h']*k
    factor = r.choice([1,1,1.12,2**.5])
    W,H = round(w*factor),round(h*factor)
    matrix = cv2.getRotationMatrix2D((w/2,h/2),angle,scale)
    matrix[:,2] += [r.uniform(.1,.9)*(W-w),r.uniform(.1,.9)*(H-h)]
    page['scan'] = dict(dpi=dpi,quality=quality,angle=angle,scale=scale,noise=noise,
                        paperRGB=paper,width=W,height=H,matrix=matrix.tolist())
    for e in page['changes']:
        a,t,z,u = e['pdf']
        pts = np.array([[x*k,y*k,1] for x in (a,z) for y in (t,u)]) @ matrix.T
        e['scan'] = [*pts.min(0).tolist(),*pts.max(0).tolist()]
    if not save:
        return
    with pymupdf.open(folder/'pdf.pdf') as doc:
        pix = doc[0].get_pixmap(dpi=dpi)
        pixels = np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,3)
        img = cv2.warpAffine(pixels,matrix,(W,H),borderValue=(255,255,255))
    if 141 <= page['seed'] <= 180:
        # 紙にだけ書き込む。位置合わせ前の紙面座標から画像座標へ変換。
        def stroke(points,gray):
            pts = np.array([[x*k,y*k,1] for x,y in points]) @ matrix.T
            cv2.polylines(img,[np.rint(pts).astype(np.int32)],False,(gray,)*3,max(1,round(k*.8)),cv2.LINE_AA)
        x = r.randint(348,365)
        stroke([(x,27),(x+4,34),(x+12,21)],15)
        y = r.randint(515,540)
        stroke([(60,y),(65,y-6),(68,y+1),(72,y-4),(76,y),(85,y-5)],115)
    rng = np.random.default_rng(page['seed'])
    for y in range(0,H,128):
        strip = img[y:y+128]
        strip[:] = np.clip(strip*(np.array(paper)/255)+rng.normal(0,noise,(*strip.shape[:2],1)),0,255)
    ok,jpeg = cv2.imencode('.jpg',img[:,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,quality])
    if not ok:
        raise RuntimeError('JPEG')
    with pymupdf.open() as doc:
        p = doc.new_page(width=W/k,height=H/k)
        p.insert_image(p.rect,stream=jpeg.tobytes())
        doc.save(folder/'scan.pdf',no_new_id=True)


def generate(root,seed,mode):
    r = random.Random(seed)
    reflow = 141 <= seed <= 180
    page = reflow_page(r) if reflow else layout(r)
    page['seed'] = seed
    if not reflow:
        edit(page,seed,r)
    folder = root/f's{seed}'
    folder.mkdir(parents=True,exist_ok=True)
    render(page,folder/'new.pdf','new').save()
    c = render(page,folder/'pdf.pdf','rows')
    locate(page)
    markup(page,c,r)
    c.save()
    scan(page,folder,r,mode!="pdf")
    if mode!="both":
        (folder/("scan.pdf" if mode=="pdf" else "pdf.pdf")).unlink(missing_ok=True)
    (folder/'truth.json').write_text(json.dumps(page,ensure_ascii=False,indent=1))


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('start',type=int)
    parser.add_argument('count',type=int)
    parser.add_argument('--mode',choices=['scan','pdf','both'],default='both')
    args = parser.parse_args()
    for seed in range(args.start,args.start+args.count):
        generate(args.root,seed,args.mode)
