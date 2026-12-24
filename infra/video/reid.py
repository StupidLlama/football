"""re-ID「長相指紋」（Tools shell，v3.1.2）：每個球員的框算出 512 個數字，同一個人的兩張圖指紋很像。

比喻：比球衣顏色更細的「認人」。顏色只分得出兩隊，同隊的兩個人顏色一樣；
re-ID 模型看過很多人，學會看身材、髮型、褲襪、姿勢這些細節，所以同隊的人也分得出來。

模型：OSNet x0.25（Zhou 等人 2019，torchreid，MIT 授權，網路結構照原作者的程式寫，權重用作者在 MSMT17 行人資料集訓練好的）。
很小（約 0.2M 個參數），Colab T4 上一格 20 幾個人只要幾毫秒。第一次用會自動下載權重（gdown，約 3 MB）。
指紋只存在使用者 Drive 的 .tracks.csv（每秒一格），不送到網站和資料庫。

原始程式：https://github.com/KaiyangZhou/deep-person-reid（torchreid/models/osnet.py）
Copyright (c) 2018 Kaiyang Zhou，MIT License：保留這段聲明即可自由使用、修改。
"""
import base64
from pathlib import Path

import numpy as np

# 權重下載位置（torchreid 模型庫的 osnet_x0_25_msmt17；可以在 config/settings.toml 的 [tracking] reid_weights 換）
DEFAULT_WEIGHTS = "https://drive.google.com/uc?id=1sSwXSUlj4_tHZequ_iZ8w_Jh0VaRQMqF"
CACHE = Path.home() / ".cache" / "potato" / "osnet_x0_25_msmt17.pth"
SIZE = (128, 256)                     # 寬 × 高（模型訓練時的大小）
MEAN, STD = np.array([0.485, 0.456, 0.406]), np.array([0.229, 0.224, 0.225])


def _build(feature_dim: int = 512):
    """OSNet x0.25 的網路結構（跟 torchreid 一樣的層名，權重才對得上）。torch 很大：要用才 import。"""
    import torch
    from torch import nn
    from torch.nn import functional as F

    class ConvLayer(nn.Module):
        def __init__(self, cin, cout, k, stride=1, padding=0, groups=1, IN=False):
            super().__init__()
            self.conv = nn.Conv2d(cin, cout, k, stride=stride, padding=padding, bias=False, groups=groups)
            self.bn = nn.InstanceNorm2d(cout, affine=True) if IN else nn.BatchNorm2d(cout)
            self.relu = nn.ReLU(inplace=True)

        def forward(self, x):
            return self.relu(self.bn(self.conv(x)))

    class Conv1x1(nn.Module):
        def __init__(self, cin, cout, stride=1, groups=1):
            super().__init__()
            self.conv = nn.Conv2d(cin, cout, 1, stride=stride, padding=0, bias=False, groups=groups)
            self.bn = nn.BatchNorm2d(cout)
            self.relu = nn.ReLU(inplace=True)

        def forward(self, x):
            return self.relu(self.bn(self.conv(x)))

    class Conv1x1Linear(nn.Module):
        def __init__(self, cin, cout, stride=1):
            super().__init__()
            self.conv = nn.Conv2d(cin, cout, 1, stride=stride, padding=0, bias=False)
            self.bn = nn.BatchNorm2d(cout)

        def forward(self, x):
            return self.bn(self.conv(x))

    class LightConv3x3(nn.Module):
        def __init__(self, cin, cout):
            super().__init__()
            self.conv1 = nn.Conv2d(cin, cout, 1, stride=1, padding=0, bias=False)
            self.conv2 = nn.Conv2d(cout, cout, 3, stride=1, padding=1, bias=False, groups=cout)
            self.bn = nn.BatchNorm2d(cout)
            self.relu = nn.ReLU(inplace=True)

        def forward(self, x):
            return self.relu(self.bn(self.conv2(self.conv1(x))))

    class ChannelGate(nn.Module):
        def __init__(self, cin, reduction=16):
            super().__init__()
            self.global_avgpool = nn.AdaptiveAvgPool2d(1)
            self.fc1 = nn.Conv2d(cin, cin // reduction, kernel_size=1, bias=True, padding=0)
            self.relu = nn.ReLU(inplace=True)
            self.fc2 = nn.Conv2d(cin // reduction, cin, kernel_size=1, bias=True, padding=0)
            self.gate_activation = nn.Sigmoid()

        def forward(self, x):
            g = self.gate_activation(self.fc2(self.relu(self.fc1(self.global_avgpool(x)))))
            return x * g

    class OSBlock(nn.Module):
        def __init__(self, cin, cout, IN=False, bottleneck_reduction=4):
            super().__init__()
            mid = cout // bottleneck_reduction
            self.conv1 = Conv1x1(cin, mid)
            self.conv2a = LightConv3x3(mid, mid)
            self.conv2b = nn.Sequential(*[LightConv3x3(mid, mid) for _ in range(2)])
            self.conv2c = nn.Sequential(*[LightConv3x3(mid, mid) for _ in range(3)])
            self.conv2d = nn.Sequential(*[LightConv3x3(mid, mid) for _ in range(4)])
            self.gate = ChannelGate(mid)
            self.conv3 = Conv1x1Linear(mid, cout)
            self.downsample = Conv1x1Linear(cin, cout) if cin != cout else None
            self.IN = nn.InstanceNorm2d(cout, affine=True) if IN else None

        def forward(self, x):
            x1 = self.conv1(x)
            x2 = (self.gate(self.conv2a(x1)) + self.gate(self.conv2b(x1)) + self.gate(self.conv2c(x1))
                  + self.gate(self.conv2d(x1)))
            out = self.conv3(x2) + (self.downsample(x) if self.downsample is not None else x)
            if self.IN is not None:
                out = self.IN(out)
            return F.relu(out)

    class OSNet(nn.Module):
        def __init__(self, layers=(2, 2, 2), channels=(16, 64, 96, 128)):
            super().__init__()
            self.conv1 = ConvLayer(3, channels[0], 7, stride=2, padding=3)
            self.maxpool = nn.MaxPool2d(3, stride=2, padding=1)
            self.conv2 = self._layer(layers[0], channels[0], channels[1], True)
            self.conv3 = self._layer(layers[1], channels[1], channels[2], True)
            self.conv4 = self._layer(layers[2], channels[2], channels[3], False)
            self.conv5 = Conv1x1(channels[3], channels[3])
            self.global_avgpool = nn.AdaptiveAvgPool2d(1)
            self.fc = nn.Sequential(nn.Linear(channels[3], feature_dim), nn.BatchNorm1d(feature_dim), nn.ReLU(inplace=True))

        @staticmethod
        def _layer(n, cin, cout, reduce):
            blocks = [OSBlock(cin, cout)] + [OSBlock(cout, cout) for _ in range(1, n)]
            if reduce:
                blocks.append(nn.Sequential(Conv1x1(cout, cout), nn.AvgPool2d(2, stride=2)))
            return nn.Sequential(*blocks)

        def forward(self, x):
            x = self.conv5(self.conv4(self.conv3(self.conv2(self.maxpool(self.conv1(x))))))
            return self.fc(self.global_avgpool(x).flatten(1))

    return torch, OSNet()


class Reid:
    """載入一次，之後每一格呼叫 embed(圖, 框們)。GPU 有就用 GPU、半精度。"""

    def __init__(self, weights: str = DEFAULT_WEIGHTS):
        torch, model = _build()
        path = Path(weights)
        if not path.is_file():
            path = CACHE
            if not path.is_file():
                import gdown   # Colab 內建
                path.parent.mkdir(parents=True, exist_ok=True)
                gdown.download(weights, str(path), quiet=True)
        state = torch.load(str(path), map_location="cpu", weights_only=False)
        state = state.get("state_dict", state) if isinstance(state, dict) else state
        state = {k.removeprefix("module."): v for k, v in state.items() if not k.removeprefix("module.").startswith("classifier")}
        missing, _ = model.load_state_dict(state, strict=False)
        if missing:
            raise RuntimeError(f"re-ID 權重對不上：少了 {len(missing)} 個（例如 {missing[0]}）")
        self.torch = torch
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.half = self.device == "cuda"
        self.model = model.eval().to(self.device)
        if self.half:
            self.model = self.model.half()

    def embed(self, img: np.ndarray, boxes: list[tuple[float, float, float, float]]) -> list[np.ndarray | None]:
        """img 是 BGR 原圖；boxes 是畫面比例的中心點框 (x, y, w, h)。回傳每個框的指紋（長度 1 的向量），框是空的就 None。"""
        import cv2
        H, W = img.shape[:2]
        crops, keep = [], []
        for i, (x, y, w, h) in enumerate(boxes):
            x0, x1 = max(0, int((x - w / 2) * W)), min(W, int((x + w / 2) * W))
            y0, y1 = max(0, int((y - h / 2) * H)), min(H, int((y + h / 2) * H))
            if x1 - x0 < 2 or y1 - y0 < 4:
                continue
            crop = cv2.resize(img[y0:y1, x0:x1], SIZE, interpolation=cv2.INTER_LINEAR)[:, :, ::-1] / 255.0
            crops.append((crop - MEAN) / STD)
            keep.append(i)
        out: list[np.ndarray | None] = [None] * len(boxes)
        if not crops:
            return out
        torch = self.torch
        with torch.no_grad():
            batch = torch.from_numpy(np.stack(crops).transpose(0, 3, 1, 2).astype(np.float32)).to(self.device)
            feats = self.model(batch.half() if self.half else batch).float()
            feats = torch.nn.functional.normalize(feats, dim=1).cpu().numpy()
        for i, f in zip(keep, feats):
            out[i] = f
        return out


def quantize(vec: np.ndarray) -> bytes:
    """指紋縮成每個數字 1 個位元組（−1～1 → −127～127）：512 個數字 = 512 bytes，CSV 才不會太大。"""
    return np.clip(np.round(np.asarray(vec, dtype=np.float32) * 127), -127, 127).astype(np.int8).tobytes()


def pack(raw: bytes | None) -> str:
    """指紋 → CSV 一格（base64，512 bytes 約 684 個字）；沒有就空字串。"""
    return base64.b64encode(raw).decode("ascii") if raw else ""


def unpack(text: str) -> bytes | None:
    """CSV 一格 → 指紋（512 個 −127～127 的位元組；domain/stitching.py 直接拿來算像不像，不用 numpy）。"""
    if not text:
        return None
    raw = base64.b64decode(text)
    return raw if len(raw) >= 16 else None
