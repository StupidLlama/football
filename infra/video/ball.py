"""找球的眼睛（Tools shell，v3.3）：每一格畫面裡「比背景亮的小東西」＋ YOLO 用原始解析度認的球。挑哪個才是球在 domain/ball.py。

全景畫面 4096 寬，球只有 8–12 個像素；縮到 2560 給 YOLO 找人時，球剩下 6 個像素，大多認不出來。所以多做兩件事：
1. 鏡頭不動 → 每個像素平常的亮度就是背景；突然變亮的一小塊可能是球（只用 CPU，放在另一條執行緒，跟顯示卡同時跑）。
2. 每隔幾格，用原始解析度再讓 YOLO 找一次球（只看有人的那一條，省時間）。
"""
from queue import Queue
from threading import Thread

import numpy as np

from domain.ball import Spot

COCO_BALL = 32
CROWDED = 1500       # 一格裡亮點比這還多 = 鏡頭在動，這一格不看亮點


class BallFinder:
    """tracker.track(..., watch=finder.look)：每看一格叫一次；全部看完後 finder.done() 拿到所有的點。"""

    def __init__(self, model: str = "yolo11s.pt", every_s: float = 0.24, conf: float = 0.08, brighter: int = 22, max_side: int = 4096):
        self.model_name, self.every_s, self.conf, self.brighter, self.max_side = model, every_s, conf, brighter, max_side
        self.spots: list[Spot] = []
        self._model = None
        self._next = 0.0
        self._band: tuple[float, float] | None = None      # 有人的那一條（畫面上下，0–1）
        self._bg = None
        self._queue: Queue = Queue(maxsize=8)
        self._bright: list[Spot] = []
        self._thread = Thread(target=self._work, daemon=True)
        self._thread.start()

    def look(self, t: float, img: np.ndarray, people: list[tuple[float, float, float, float]]) -> None:
        """people：這一格的人（x、y、w、h，畫面比例），用來決定要看哪一條。"""
        if people:
            top, low = min(y - h / 2 for _, y, _, h in people), max(y + h / 2 for _, y, _, h in people)
            a, b = self._band or (1.0, 0.0)
            self._band = (min(a, max(0.0, top - 0.08)), max(b, min(1.0, low + 0.03)))   # 球會飛得比人高一點
        self._queue.put((t, img))
        if t >= self._next and self._band:
            self._next = t + self.every_s - 1e-6
            self._detect(t, img)

    def done(self) -> list[Spot]:
        self._queue.put(None)
        self._thread.join()
        return sorted(self.spots + self._bright, key=lambda s: s.t)

    def _detect(self, t: float, img: np.ndarray) -> None:
        if self._model is None:
            from ultralytics import YOLO
            self._model = YOLO(self.model_name)
        H, W = img.shape[:2]
        y0 = int(self._band[0] * H) // 32 * 32            # 固定成 32 的倍數，大小才不會一直變
        y1 = min(H, -(-int(self._band[1] * H) // 32) * 32)
        size = min(self.max_side, max(W, 1280))
        r = self._model.predict(img[y0:y1], imgsz=size, conf=self.conf, classes=[COCO_BALL], verbose=False)[0]
        for (x, y, w, h), c in zip(r.boxes.xywh.tolist(), r.boxes.conf.tolist()):
            self.spots.append(Spot(t, x / W, (y + y0) / H, w / W, h / H, c))

    def _work(self) -> None:
        while (item := self._queue.get()) is not None:
            try:
                self._bright += self._lights(*item)
            except Exception as e:  # noqa: BLE001        # 這條執行緒停掉的話，主程式會一直等
                print(f"（找亮點失敗：{type(e).__name__}）")

    def _lights(self, t: float, img: np.ndarray) -> list[Spot]:
        import cv2
        b, g, r = cv2.split(img)
        now = cv2.min(cv2.min(b, g), r)                   # 三個顏色的最小值：白的才高，草地、球衣都低
        if self._bg is None:
            self._bg = now
            return []
        diff = cv2.blur(cv2.subtract(now, self._bg), (3, 3))
        # 背景每格只往現在的畫面靠近 1：經過的東西改不動它，慢慢變的陽光跟得上
        up, down = cv2.compare(now, self._bg, cv2.CMP_GT), cv2.compare(now, self._bg, cv2.CMP_LT)
        self._bg = cv2.subtract(cv2.add(self._bg, cv2.bitwise_and(up, 1)), cv2.bitwise_and(down, 1))
        mask = cv2.threshold(diff, self.brighter, 1, cv2.THRESH_BINARY)[1]
        n, _, st, mid = cv2.connectedComponentsWithStatsWithAlgorithm(mask, 8, cv2.CV_16U, cv2.CCL_SPAGHETTI)
        if n < 2:
            return []
        H, W = now.shape
        k = W / 4096
        w, h, area = st[1:, 2], st[1:, 3], st[1:, 4]
        ok = (w >= 3) & (h >= 3) & (w <= 45 * max(k, .4)) & (h <= 40 * max(k, .4)) & (area >= 0.4 * w * h)
        if ok.sum() > CROWDED:
            return []
        return [Spot(t, float(mid[i + 1, 0] / W), float(mid[i + 1, 1] / H), float(w[i] / W), float(h[i] / H)) for i in np.flatnonzero(ok)]


class NetBallFinder:
    """用自己訓練的小模型找球（infra/video/ball_net.py），用法跟 BallFinder 一樣。

    每次看前、現在、後三格，加上「沒有人的球場」（這兩分鐘裡 15 格的中位數，陽光會慢慢變，所以一直更新）。
    """
    EVERY, SHOTS = 8.0, 15           # 背景：每幾秒留一格、留幾格
    REDO = 5                         # 每多幾格新的就重算一次背景

    def __init__(self, net: str, video: str, conf: float = 0.2, max_side: int = 4096, fix=None):
        import torch
        from infra.video.ball_net import BallNet
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.model = BallNet().to(self.device).eval()
        self.model.load_state_dict(torch.load(net, map_location=self.device, weights_only=True)["slow"])
        self.conf, self.max_side = conf, max_side
        self.spots: list[Spot] = []
        self._kept: list[tuple[float, np.ndarray]] = []
        self._shots = [self._fit(fix(f) if fix else f) for f in _some_frames(video, self.EVERY, self.SHOTS)]
        self._new, self._next, self._empty = 0, self.EVERY * self.SHOTS, None

    def _fit(self, img: np.ndarray) -> np.ndarray:
        import cv2
        H, W = img.shape[:2]
        s = min(1.0, self.max_side / W)
        self._size = (W * s, H * s)                       # 下面會切掉右邊、下面幾個像素，換算位置要用切之前的大小
        img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA) if s < 1 else img
        return img[:img.shape[0] // 16 * 16, :img.shape[1] // 16 * 16]

    def look(self, t: float, img: np.ndarray, people: list) -> None:
        img = self._fit(img)
        if t >= self._next:
            self._next = t + self.EVERY
            self._shots = (self._shots + [img])[-self.SHOTS:]
            self._new += 1
        if self._empty is None or self._new >= self.REDO:
            self._empty, self._new = self._background(img), 0
        self._kept = (self._kept + [(t, img)])[-3:]
        if len(self._kept) == 3:
            self._find()

    def done(self) -> list[Spot]:
        return self.spots

    def _tensor(self, img: np.ndarray):
        import torch
        return torch.from_numpy(img).to(self.device).permute(2, 0, 1)

    def _background(self, now: np.ndarray):
        import torch
        shots = self._shots[:len(self._shots) // 2 * 2 - 1] if len(self._shots) > 2 else [now]
        return torch.stack([self._tensor(f) for f in shots]).median(0).values

    def _find(self) -> None:
        import torch
        from infra.video.ball_net import peaks, ready
        t = self._kept[1][0]
        with torch.inference_mode(), torch.autocast(self.device, enabled=self.device == "cuda"):
            x = torch.cat([*(self._tensor(f) for _, f in self._kept), self._empty])[None]
            heat = self.model(ready(x)).float().sigmoid()
        W, H = self._size
        self.spots += [Spot(t, x / W, y / H, 0.0, 0.0, round(c, 3)) for x, y, c in peaks(heat, self.conf)[0]]


def _some_frames(video: str, every: float, most: int) -> list[np.ndarray]:
    """影片開頭每 every 秒拿一格，最多 most 格；太短的影片就平均分。"""
    import cv2
    cap = cv2.VideoCapture(video)
    fps, n = cap.get(cv2.CAP_PROP_FPS) or 25, cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
    step, out = min(every * fps, n / most), []
    for k in range(most):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(step * (k + 0.5)))
        ok, img = cap.read()
        if ok:
            out.append(img)
    cap.release()
    return out
