"""v3.4 訓練讀球衣號碼的小模型（infra/video/numbers.pt）。

教材全部是程式畫的假球衣（顏色、皺摺、轉身、模糊、壓縮），沒有用到任何比賽影片或球員照片。
考試另外用 118577 切出來的真畫面（不放進 repo，也不拿來訓練）。

用法（CPU 大約 20 分鐘，需要 opencv、Pillow、torch 和幾個粗體字型）：
    py analysis/train_numbers.py <字型資料夾> <輸出.pt> [幾張圖，預設 160000] [幾輪，預設 10]
"""
import sys
import time
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from infra.video.numbers import SIZE as S, _net, chances  # noqa: E402

FONTS = sorted(str(p) for p in Path(sys.argv[1]).rglob("*") if p.suffix in (".ttf", ".otf", ".pfb")) if len(sys.argv) > 2 else []
C={}
def font(r):
    k=(FONTS[r.integers(len(FONTS))],int(r.integers(40,64)));
    if k not in C: C[k]=ImageFont.truetype(*k)
    return C[k]
def smooth(r,n,k):      # 低頻的皺摺
    a=cv2.resize(r.normal(size=(k,k)).astype(np.float32),(n,n),interpolation=cv2.INTER_CUBIC);return a
def color(r):
    base=[(200,30,40),(235,225,200),(245,245,245),(30,60,170),(20,20,30),(240,200,40),(40,130,70),(110,170,220),(130,30,50),(230,110,30),(90,40,130)]
    c=np.array(base[r.integers(len(base))] if r.random()<.7 else r.integers(10,250,3),float);return np.clip(c+r.normal(0,12,3),0,255)
def one(r):
    N=96;im=np.zeros((N,N,3),np.float32)
    g=np.array([r.uniform(30,90),r.uniform(80,140),r.uniform(30,80)]);im[:]=g+smooth(r,N,48)[...,None]*r.uniform(3,18)
    if r.random()<.25: im[:]=im*r.uniform(.2,1)+r.uniform(0,90,3)*.5
    if r.random()<.15: cv2.line(im,(int(r.integers(N)),0),(int(r.integers(N)),N),(225,235,225),int(r.integers(2,7)))
    cx=N/2+r.normal(0,5);hw=r.uniform(24,42);top=r.uniform(2,18);slope=r.uniform(4,12);sh=color(r)
    lay=np.zeros((N,N),np.float32)
    ls,rs=hw*r.uniform(.85,1.15),hw*r.uniform(.85,1.15)
    p=np.array([[cx-7,top],[cx+7,top],[cx+rs*.8,top+slope],[cx+rs,top+slope+18],[cx+rs*.85,N],[cx-ls*.85,N],[cx-ls,top+slope+18],[cx-ls*.8,top+slope]],np.int32)
    cv2.fillPoly(lay,[p],1.);
    fold=smooth(r,N,int(r.integers(3,8)))*r.uniform(.02,.16)
    d=r.uniform(-1,1);yy,xx=np.mgrid[:N,:N].astype(np.float32)
    fold+=np.sin((xx*np.cos(d)+yy*np.sin(d))/r.uniform(3,9)+smooth(r,N,4)*2)*r.uniform(0,.1)*np.clip(smooth(r,N,3),0,1.5)
    side=(xx-cx)/hw*r.uniform(-.25,.25)
    shirt=np.repeat((sh[None,None]*1.0),N,0).repeat(N,1).astype(np.float32)
    dark=sh.mean()<120
    kind=r.random();lab=0
    turn=r.uniform(-1,1)*(1 if r.random()<.6 else .3)
    if kind<.62:
        lab=int(r.integers(1,100)) if r.random()<.75 else int(r.integers(1,10))
        txt=str(lab)
    elif kind<.72: txt=''.join(r.choice(list('ABCDEFGHKMNPRSTUVWXY'),r.integers(3,8)))
    else: txt=''
    if txt:
        f=font(r);sw=int(r.choice([0,0,0,2,3]))
        L=Image.new('L',(260,110),0);O=Image.new('L',(260,110),0);x=20
        for ch in txt:
            ImageDraw.Draw(L).text((x,15),ch,font=f,fill=255);ImageDraw.Draw(O).text((x,15),ch,font=f,fill=255,stroke_width=sw,stroke_fill=255)
            x+=f.getlength(ch)+r.uniform(-2,4)
        b=O.getbbox();L=np.asarray(L.crop(b),np.float32)/255;O=np.asarray(O.crop(b),np.float32)/255
        if lab: h=r.uniform(26,46);asp=r.uniform(.75,1.15)
        else: h=r.uniform(6,16);asp=1
        w=h*L.shape[1]/L.shape[0]*asp
        if not lab: w=min(w,hw*1.6)
        else: w=min(w,hw*1.55)
        px,py=cx+turn*hw*.35+r.normal(0,1.5),top+slope+r.uniform(5,12)+h/2 if lab else top+slope+r.uniform(8,40)
        # 身體是圓的：轉過去時一邊擠扁；皺摺讓字彎曲
        wx=smooth(r,N,5)*r.uniform(0,1.8);wy=smooth(r,N,5)*r.uniform(0,1.8);th=r.normal(0,.09);sk=r.normal(0,.12)
        u=(xx-px)*np.cos(th)+(yy-py)*np.sin(th)+wx;v=-(xx-px)*np.sin(th)+(yy-py)*np.cos(th)+wy;u=u+v*sk
        q=np.clip((xx-cx)/hw,-.98,.98);ang=np.arcsin(q)*hw
        u=np.where(abs(turn)>.3,u*(1+.5*abs(turn)*np.clip(np.sign(turn)*u/hw,0,1)),u)*(1+.35*abs(turn))
        mx=((u/w+.5)*L.shape[1]).astype(np.float32);my=((v/h+.5)*L.shape[0]).astype(np.float32)
        a=cv2.remap(L,mx,my,cv2.INTER_LINEAR);o=cv2.remap(O,mx,my,cv2.INTER_LINEAR)
        while 1:
            c=np.array([[250,250,250],[20,20,25],color(r)][int(r.choice([0,1,2],p=[.45,.35,.2]))],float)
            if abs((c-sh)@np.array([.3,.59,.11]))>55: break
        oc=color(r)
        shirt=shirt*(1-o[...,None])+oc*o[...,None];shirt=shirt*(1-a[...,None])+c*a[...,None]
        if lab:
            # 看得到多少：被身體邊緣切掉太多就不算有號碼（丟掉）
            vis=(o*lay).sum()/max(o.sum(),1)
            if vis<.8: return None
    shirt=shirt*(1+fold+side)[...,None]
    im=im*(1-lay[...,None])+shirt*lay[...,None]
    skin=np.array([r.uniform(120,220),r.uniform(80,170),r.uniform(60,140)])
    if r.random()<.8: cv2.ellipse(im,(int(cx+r.normal(0,4)),int(top-6)),(int(r.uniform(8,13)),int(r.uniform(9,15))),0,0,360,(np.array([25,20,20])+r.uniform(0,30)).tolist() if r.random()<.75 else skin.tolist(),-1)
    ac=(skin if r.random()<.6 else color(r)).tolist()
    for s in (-1,1):
        if r.random()<.75:
            x0=cx+s*hw*.95;p1=(int(x0),int(top+slope+20));p2=(int(x0+s*r.uniform(-10,10)),int(top+slope+r.uniform(40,60)));cv2.line(im,p1,p2,ac,int(r.uniform(6,11)));cv2.line(im,p2,(int(p2[0]+r.uniform(-14,14)),int(p2[1]+25)),ac,int(r.uniform(5,9)))
    if r.random()<.3: im[int(N*r.uniform(.86,1)):]=color(r)
    # 裁一小塊、縮小、糊、過度銳化、雜訊
    m=6;x0,y0=r.uniform(0,m*1.5),r.uniform(0,m*1.5);k=N-r.uniform(m,m*2.2)
    im=cv2.warpAffine(im,np.float32([[N/k,0,-x0*N/k],[0,N/k,-y0*N/k]]),(N,N),borderMode=cv2.BORDER_REPLICATE)
    n=int(r.uniform(20,56));im=cv2.GaussianBlur(im,(0,0),max(.3,N/n*.45));im=cv2.resize(im,(max(10,int(n*r.uniform(.7,1.05))),n),interpolation=cv2.INTER_AREA)
    if r.random()<.3: ks=int(r.integers(2,4));im=cv2.blur(im,(ks,1))
    if r.random()<.7: im=im+(im-cv2.GaussianBlur(im,(0,0),1.1))*r.uniform(.3,1.8)
    im=im*r.uniform(.75,1.25)+r.uniform(-20,20)+r.normal(0,r.uniform(0,7),im.shape)
    im=np.clip(im,0,255).astype(np.uint8)
    if r.random()<.6: im=cv2.imdecode(cv2.imencode('.jpg',im,[1,int(r.integers(35,90))])[1],1)
    return cv2.resize(im,(S,S),interpolation=cv2.INTER_LINEAR),lab

def many(job):
    seed, n = job
    cv2.setNumThreads(1)
    r, X, Y = np.random.default_rng(seed), [], []
    while len(X) < n:
        z = one(r)
        if z:
            X.append(z[0])
            Y.append(z[1])
    return np.stack(X), np.array(Y)


def train(X, Y, rounds: int):
    import torch
    import torch.nn.functional as F
    net, n, bs = _net(), len(Y) - 6000, 256
    opt = torch.optim.AdamW(net.parameters(), 3e-3, weight_decay=0.02)
    pace = torch.optim.lr_scheduler.OneCycleLR(opt, 6e-3, total_steps=rounds * (n // bs))
    for k in range(rounds):
        net.train()
        order, start = torch.randperm(n), time.time()
        for i in range(n // bs):
            j = order[i * bs:(i + 1) * bs]
            x, y = X[j].float() * (0.8 + 0.4 * torch.rand(len(j), 3, 1, 1)), Y[j]
            dx, dy = np.random.randint(-3, 4, 2)
            out, has = net(torch.roll(x, (int(dy), int(dx)), (2, 3))), y > 0
            loss = F.cross_entropy(out[:, 10:], torch.where(has, y % 10, 10)) + F.cross_entropy(out[has][:, :10], y[has] // 10)
            opt.zero_grad()
            loss.backward()
            opt.step()
            pace.step()
        net.eval()
        with torch.no_grad():
            right = torch.cat([chances(net(X[i:i + 500])).argmax(1) for i in range(n, n + 6000, 500)]) == Y[n:]
        print(k, f"{time.time() - start:.0f} 秒，沒看過的假球衣對 {right.float().mean():.1%}", flush=True)
    return net


if __name__ == "__main__":
    import torch
    count, rounds = int(sys.argv[3]) if len(sys.argv) > 3 else 160000, int(sys.argv[4]) if len(sys.argv) > 4 else 10
    with Pool() as pool:
        made = pool.map(many, [(100 + i, 2000) for i in range(max(4, count // 2000))])
    X, Y = torch.tensor(np.concatenate([a for a, _ in made])).permute(0, 3, 1, 2), torch.tensor(np.concatenate([b for _, b in made]))
    net = train(X, Y, rounds)
    torch.save({k: v.half() if v.is_floating_point() else v for k, v in net.state_dict().items()}, sys.argv[2])
