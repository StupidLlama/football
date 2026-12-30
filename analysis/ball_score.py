"""找球的成績單（v3.5）：人在比賽畫面上點出球的真正位置，再跟分析結果（.stitched.csv 的 ball 列）比。

    python -m analysis.ball_score frames D:/clips/132831.mp4 --out D:/marks      # 抽 150 張，做出標球的網頁
    （打開 D:/marks/132831/mark.html 標完，按「下載標記」得到 132831.ball.json）
    python -m analysis.ball_score score D:/marks/132831.ball.json D:/clips/132831.stitched.csv [別的結果.csv …]

Precision = 標對的 ÷ 有標出來的；Recall = 標對的 ÷ 看得到球的張數；F1 = 2PR ÷ (P+R)。
抽的圖、標記都是比賽畫面，不要放進 repo。
"""
import argparse
import csv
import json
import math
import random
from pathlib import Path

# 名稱 → 離真正的球幾個像素以內算對（跟影片寬度成比例）
REACH = {
    "4px": lambda w: 4.0,                        # 影片原本大小的 4 像素（最嚴）
    "4px@1920": lambda w: 4.0 * w / 1920,        # WASB 論文的標準（1920 寬的 4 像素）換算過來
    "ball_eval": lambda w: 20.0 * w / 6500,      # analysis/ball_eval.py 用的距離
}


def score(marks: dict, found: dict[float, tuple[float, float]], reach: float) -> dict:
    """marks：標記檔；found：{秒: (x, y)}，像素。死球（dead）和沒點位置的「不確定」不算；有點位置的「不確定」（unsure）算半張。"""
    W, H = marks["size"]
    right = shown = visible = n = 0
    for m in marks["marks"]:
        if m["ball"] == "unsure" or m.get("dead"):
            continue
        w = 0.5 if m.get("unsure") else 1
        n += w
        truth, got = m["ball"], found.get(m["t"])
        visible += w * (truth is not None)
        shown += w * (got is not None)
        right += w * (truth is not None and got is not None and math.hypot(got[0] - truth[0], got[1] - truth[1]) <= reach)
    p, r = right / shown if shown else 0.0, right / visible if visible else 0.0
    return {"n": n, "visible": visible, "shown": shown, "right": right, "precision": p, "recall": r, "f1": 2 * p * r / (p + r) if p + r else 0.0}


def by_kind(marks: dict, found: dict[float, tuple[float, float]], reach: float) -> dict[str, list[int]]:
    """四類各自的 [張數, 分析有標出球的, 標對的]。死球優先；沒點位置的舊「不確定」也歸在不確定。"""
    out = {k: [0, 0, 0] for k in ("確定", "不確定", "看不到", "死球")}
    for m in marks["marks"]:
        truth, got = m["ball"], found.get(m["t"])
        row = out["死球" if m.get("dead") else "看不到" if truth is None else "不確定" if m.get("unsure") or truth == "unsure" else "確定"]
        row[0] += 1
        row[1] += got is not None
        row[2] += isinstance(truth, list) and got is not None and math.hypot(got[0] - truth[0], got[1] - truth[1]) <= reach
    return out


def found_in(path: Path, size: tuple[int, int]) -> dict[float, tuple[float, float]]:
    """分析結果 CSV（欄位 t, kind, x, y, conf；x、y 是畫面比例）→ {秒: 像素}。一格有兩顆就取信心高的。"""
    best: dict[float, tuple] = {}
    with path.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row["kind"] == "ball":
                t, c = round(float(row["t"]), 2), float(row.get("conf") or 0)
                if t not in best or c > best[t][0]:
                    best[t] = (c, float(row["x"]) * size[0], float(row["y"]) * size[1])
    return {t: (x, y) for t, (_, x, y) in best.items()}


def frames(video: Path, out: Path, count: int) -> None:
    """整支影片隨機抽 count 張「分析會看的那幾格」。順序打亂：只標一部分，算出來的分數也公平。"""
    import cv2

    from infra.config import load_tracking
    cap = cv2.VideoCapture(str(video))
    fps, total = cap.get(cv2.CAP_PROP_FPS), int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    size = [int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))]
    stride = max(1, round(fps / load_tracking()[0].sample_fps))
    order = random.Random(video.stem).sample(range(0, total, stride), min(count, len(range(0, total, stride))))
    to = out / video.stem
    to.mkdir(parents=True, exist_ok=True)
    want, i = set(order), 0
    while want and cap.grab():
        if i in want:
            cv2.imwrite(str(to / f"{i}.jpg"), cap.retrieve()[1], [cv2.IMWRITE_JPEG_QUALITY, 92])
            want.discard(i)
        i += 1
    cap.release()
    items = [{"frame": k, "t": round(k / fps, 2)} for k in order if k not in want]
    page = PAGE.replace("__DATA__", json.dumps({"video": video.stem, "size": size, "frames": items}))
    (to / "mark.html").write_text(page, encoding="utf-8")
    print(f"{len(items)} 張 → {to / 'mark.html'}")


PAGE = """<!doctype html><meta charset="utf-8"><title>標球</title>
<style>body{margin:0;background:#111;color:#eee;font:16px sans-serif}p{margin:8px}button{font:inherit;padding:6px 14px;margin-right:6px}canvas{display:block;width:100%;cursor:crosshair}</style>
<p id="top"></p>
<p><button id="no">看不到球 (N)</button><button id="unsure">不確定 (U)</button><button id="back">上一張 (←)</button><button id="out">看整張 (Esc)</button><button id="save">下載標記</button></p>
<p>先點球的附近放大，再點球的正中心。飛在空中、模糊的球點中心；被完全擋住 = 看不到。進度會自己存，標到一半也可以下載。</p>
<canvas id="c"></canvas>
<script>
const D=__DATA__,key="ball-marks-"+D.video,[W,H]=D.size,c=document.getElementById("c"),g=c.getContext("2d")
let marks=JSON.parse(localStorage.getItem(key)||"{}"),i=D.frames.findIndex(f=>!(f.frame in marks)),zoom=null,img=new Image()
if(i<0)i=D.frames.length-1
c.width=W;c.height=H
function draw(){
  const [x,y,w,h]=zoom||[0,0,W,H]
  g.imageSmoothingEnabled=false;g.drawImage(img,x,y,w,h,0,0,W,H)
  const m=marks[D.frames[i].frame]
  if(Array.isArray(m)){g.strokeStyle="#c6f432";g.lineWidth=3;g.beginPath();g.arc((m[0]-x)*W/w,(m[1]-y)*H/h,zoom?40:14,0,7);g.stroke()}
  top_.textContent=`${D.video}　第 ${i+1} / ${D.frames.length} 張，已標 ${Object.keys(marks).length} 張`+(m===null?"（看不到球）":m==="unsure"?"（不確定）":"")
}
const top_=document.getElementById("top")
function show(){zoom=null;img=new Image();img.onload=draw;img.src=D.frames[i].frame+".jpg"}
function put(v){marks[D.frames[i].frame]=v;localStorage.setItem(key,JSON.stringify(marks));if(i<D.frames.length-1){i++;show()}else{draw();alert("標完了，按「下載標記」")}}
c.onclick=e=>{
  const r=c.getBoundingClientRect(),[x,y,w,h]=zoom||[0,0,W,H],px=x+(e.clientX-r.left)/r.width*w,py=y+(e.clientY-r.top)/r.height*h
  if(zoom)return put([Math.round(px*10)/10,Math.round(py*10)/10])
  const zw=W/10,zh=H/10;zoom=[Math.min(W-zw,Math.max(0,px-zw/2)),Math.min(H-zh,Math.max(0,py-zh/2)),zw,zh];draw()
}
function back(){if(i>0){i--;show()}}
document.getElementById("no").onclick=()=>put(null)
document.getElementById("unsure").onclick=()=>put("unsure")
document.getElementById("back").onclick=back
document.getElementById("out").onclick=()=>{zoom=null;draw()}
document.getElementById("save").onclick=()=>{
  const a=document.createElement("a"),done=D.frames.filter(f=>f.frame in marks).map(f=>({...f,ball:marks[f.frame]}))
  a.href=URL.createObjectURL(new Blob([JSON.stringify({video:D.video,size:D.size,marks:done})],{type:"application/json"}));a.download=D.video+".ball.json";a.click()
}
onkeydown=e=>{const k=e.key.toLowerCase();if(k==="n")put(null);else if(k==="u")put("unsure");else if(k==="arrowleft")back();else if(k==="escape"){zoom=null;draw()}}
show()
</script>"""


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=("frames", "score"))
    ap.add_argument("first", type=Path, help="frames：影片；score：標記檔")
    ap.add_argument("results", type=Path, nargs="*", help="score：要打分數的 CSV")
    ap.add_argument("--out", type=Path, help="frames：存哪裡")
    ap.add_argument("--n", type=int, default=150)
    a = ap.parse_args()
    if a.what == "frames":
        return frames(a.first, a.out or a.first.parent / "ball_marks", a.n)
    marks = json.loads(a.first.read_text(encoding="utf-8"))
    for path in a.results:
        found = found_in(path, marks["size"])
        for name, reach in REACH.items():
            s = score(marks, found, reach(marks["size"][0]))
            print(f"{path.name}　{name}（{reach(marks['size'][0]):.1f} px）　{s['n']} 張、看得到球 {s['visible']}　"
                  f"Precision {s['precision']:.1%}　Recall {s['recall']:.1%}　F1 {s['f1']:.1%}")
        for kind, (n, shown, right) in by_kind(marks, found, REACH["ball_eval"](marks["size"][0])).items():
            print(f"{path.name}　{kind}　{n} 張、分析標出球 {shown}、標對 {right}")


if __name__ == "__main__":
    main()
