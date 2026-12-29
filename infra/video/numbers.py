"""v3.4 讀球衣號碼（Evan 2026-12-29）：只讀近的人（夠大才看得清楚），網站拿來猜「這是不是 ○○」，按了才算數。

權重 numbers.pt 是用程式畫的假球衣學的（analysis/train_numbers.py），沒有用到任何真的比賽或球員照片。
一格常常讀錯（折到、轉身），所以每一格只留「幾號、多有把握」，由網站把同一個人的很多格合起來看（web/lib/shirt-number.ts）。
"""
from __future__ import annotations

from pathlib import Path

import numpy as np

WEIGHTS = Path(__file__).with_name("numbers.pt")
SIZE = 40                 # 上半身縮成 40×40
SMALLEST = 60             # 人在畫面上至少幾個像素高
KEEP = 0.02               # 機率低於這個就不記


def _net():
    import torch.nn as nn

    def block(a: int, b: int):
        return nn.Sequential(nn.Conv2d(a, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.ReLU())

    class Net(nn.Module):
        """十位（0 = 沒有十位）10 格＋個位（10 = 沒有號碼）11 格。層的名字要跟權重一樣，不要改。"""
        def __init__(self) -> None:
            super().__init__()
            self.f = nn.Sequential(block(3, 16), nn.MaxPool2d(2), block(16, 32), block(32, 32), nn.MaxPool2d(2),
                                   block(32, 48), block(48, 48), nn.MaxPool2d(2), block(48, 64))
            self.d = nn.Dropout(0.2)
            self.h = nn.Linear(64 * 25, 21)

        def forward(self, x):
            x = x.float() / 255
            x = (x - x.mean((2, 3), keepdim=True)) / (x.std((1, 2, 3), keepdim=True) + 0.05)
            return self.h(self.d(self.f(x).flatten(1)))

    return Net()


def chances(out):
    """網路的 21 格 → 1～99 號各多少機率；第 0 格 = 沒有號碼。"""
    tens, ones = out[:, :10].softmax(1), out[:, 10:].softmax(1)
    p = (tens[:, :, None] * ones[:, None, :10]).flatten(1)
    p[:, 0] = ones[:, 10]
    return p


def torso(img: np.ndarray, x: float, y: float, w: float, h: float) -> np.ndarray | None:
    """框的上半身，縮成 SIZE×SIZE（RGB）。x, y, w, h 是畫面比例、框的中心點；太小就 None。img 是 BGR。"""
    import cv2
    H, W = img.shape[:2]
    if h * H < SMALLEST:
        return None
    box = img[max(0, int((y - h / 2) * H)):int((y + h / 2) * H), max(0, int((x - w / 2) * W)):int((x + w / 2) * W)]
    hh, ww = box.shape[:2]
    part = box[int(hh * 0.12):int(hh * 0.56), int(ww * 0.1):int(ww * 0.9)]
    if part.shape[0] < 20 or part.shape[1] < 8:
        return None
    return cv2.resize(part, (SIZE, SIZE), interpolation=cv2.INTER_AREA if part.shape[0] > SIZE else cv2.INTER_LINEAR)[..., ::-1]


class NumberReader:
    def __init__(self, weights: str | Path = WEIGHTS) -> None:
        import torch
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.net = _net()
        self.net.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True))
        self.net.float().eval().to(self.device)

    def read(self, img: np.ndarray, boxes: list[tuple[float, float, float, float]]) -> list[str]:
        """每個框讀到什麼："18:97 28:2"（號碼:百分比，最多 3 個）；太小或沒看到號碼是空的。"""
        import torch
        crops = [torso(img, *b) for b in boxes]
        some = [k for k, c in enumerate(crops) if c is not None]
        out = [""] * len(boxes)
        if not some:
            return out
        x = torch.from_numpy(np.stack([crops[k] for k in some])).permute(0, 3, 1, 2).to(self.device)
        with torch.no_grad():
            p = chances(self.net(x)).cpu().numpy()
        for k, row in zip(some, p):
            best = [n for n in np.argsort(-row[1:])[:3] + 1 if row[n] >= KEEP]
            out[k] = " ".join(f"{n}:{round(float(row[n]) * 100)}" for n in best)
        return out
