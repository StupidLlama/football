"""v3.3 找球的小模型：答案圖和讀出來的位置對得上、輸出大小對、只猜「沒有球」會被罰。沒有 torch 的環境跳過。"""
import pytest

torch = pytest.importorskip("torch")
pytest.importorskip("cv2")

from analysis.train_ball import loss_of, target  # noqa: E402
from infra.video.ball_net import BallNet, peaks, ready  # noqa: E402


def test_answer_picture_reads_back_the_same_place():
    heat = target(torch.tensor([[100.3, 50.7, 8.0, 1.0], [0.0, 0.0, 8.0, 0.0]]), 256)
    (one,), none = peaks(heat, 0.3)
    assert abs(one[0] - 100.3) < 0.6 and abs(one[1] - 50.7) < 0.6 and none == []


def test_output_is_half_size_and_starts_with_no_ball():
    net = BallNet().eval()
    with torch.no_grad():
        out = net(ready(torch.zeros(1, 12, 64, 96, dtype=torch.uint8)))
    assert out.shape == (1, 1, 32, 48) and float(out.sigmoid().max()) < 0.2


def test_missing_the_ball_costs_more_than_finding_it():
    where = torch.tensor([[40.5, 40.5, 8.0, 1.0]])
    want = target(where, 96)
    right = torch.where(want > 0.5, 4.0, -6.0)
    assert float(loss_of(right, want, where[:, 3])) < 0.3 * float(loss_of(torch.full_like(want, -6.0), want, where[:, 3]))
