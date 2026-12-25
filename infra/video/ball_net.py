"""找球的小模型（Tools shell，v3.3）：看連續 3 格畫面，畫出「球在哪」的熱點圖。

YOLO 一次只看一格，球只有 5–12 個像素時常常認不出來；這個模型看得到「剛剛在哪、現在在哪」，而且只學球這一件事，所以很小、很快。
訓練在 analysis/train_ball.py（SoccerTrack v1 廣角影片，LGPL 3.0）。輸出是原畫面的一半大小。
"""
import numpy as np
import torch
from torch import nn

STRIDE = 2
LAYERS = 12                      # 前、現在、後三格＋沒有人的背景，各 3 個顏色


def _conv(a: int, b: int, stride: int = 1) -> nn.Sequential:
    return nn.Sequential(nn.Conv2d(a, b, 3, stride, 1, bias=False), nn.BatchNorm2d(b), nn.ReLU(inplace=True))


class BallNet(nn.Module):
    """小型 U-Net：先縮小看周圍（這是球還是襪子？），再放大回來指出精確位置。"""

    def __init__(self, width: tuple[int, ...] = (32, 48, 80, 128)):
        super().__init__()
        self.stem = nn.Sequential(_conv(LAYERS, width[0], 2), _conv(width[0], width[0]))
        self.down = nn.ModuleList(nn.Sequential(_conv(a, b, 2), _conv(b, b), _conv(b, b)) for a, b in zip(width, width[1:]))
        self.side = nn.ModuleList(nn.Conv2d(b, a, 1) for a, b in zip(width, width[1:]))
        self.up = nn.ModuleList(_conv(a, a) for a in width[:-1])
        self.head = nn.Conv2d(width[0], 1, 1)
        nn.init.constant_(self.head.bias, -4.0)              # 一開始就猜「幾乎都不是球」，訓練比較穩

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        xs = [self.stem(x)]
        for d in self.down:
            xs.append(d(xs[-1]))
        y = xs[-1]
        for i in range(len(self.up) - 1, -1, -1):
            y = self.up[i](xs[i] + nn.functional.interpolate(self.side[i](y), size=xs[i].shape[-2:], mode="nearest"))
        return self.head(y)


def background(frames: list[np.ndarray]) -> np.ndarray:
    """鏡頭不動時，好幾格的中位數 = 沒有人的球場：白線、場邊的備用球都會留在背景裡，相減就消失。"""
    k = len(frames) // 2
    return np.partition(np.stack(frames), k, axis=0)[k]       # 比 np.median 快很多，答案一樣（單數張）


def stack(frames: list[np.ndarray]) -> np.ndarray:
    """4 張 BGR（前、現在、後、背景）→ 12 個色版，uint8。"""
    return np.concatenate([f.transpose(2, 0, 1) for f in frames], 0)


def ready(batch: torch.Tensor) -> torch.Tensor:
    """uint8 → 模型吃的數字：前後兩格和背景改成「跟現在差多少」，會動的東西才會跳出來。"""
    x = batch.float() / 255.0
    now = x[:, 3:6]
    return torch.cat([(x[:, :3] - now) * 2.0, (now - 0.4) * 2.0, (x[:, 6:9] - now) * 2.0, (now - x[:, 9:]) * 2.0], 1)


def peaks(heat: torch.Tensor, least: float, most: int = 8) -> list[list[tuple[float, float, float]]]:
    """熱點圖（已經過 sigmoid，B×1×H×W）→ 每張最亮的幾個點：(x, y, 信心)，單位是原畫面的像素。"""
    top = nn.functional.max_pool2d(heat, 9, 1, 4)
    out = []
    for h, t in zip(heat[:, 0], top[:, 0]):
        ys, xs = torch.nonzero((h == t) & (h >= least), as_tuple=True)
        score, order = h[ys, xs].sort(descending=True)
        pts = []
        for s, i in zip(score[:most].tolist(), order[:most].tolist()):
            y, x = int(ys[i]), int(xs[i])
            y0, x0 = max(0, y - 2), max(0, x - 2)
            w = h[y0:y + 3, x0:x + 3].double()                # 附近加權平均：比半個像素更準
            gy = torch.arange(y0, y0 + w.shape[0], device=w.device, dtype=w.dtype)
            gx = torch.arange(x0, x0 + w.shape[1], device=w.device, dtype=w.dtype)
            total = w.sum()
            pts.append((float((w.sum(0) * gx).sum() / total) * STRIDE + 0.5, float((w.sum(1) * gy).sum() / total) * STRIDE + 0.5, s))
        out.append(pts)
    return out
