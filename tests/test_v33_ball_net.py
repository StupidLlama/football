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


def test_net_finder_reports_where_the_moving_ball_is(tmp_path, monkeypatch):
    """假裝模型只會說「跟背景比哪裡變亮」：位置要換算回整張畫面的比例，不動的亮點不算。"""
    import cv2
    import numpy as np

    from infra.video import ball_net
    from infra.video.ball import NetBallFinder

    class Bright(torch.nn.Module):
        def forward(self, x):
            return torch.nn.functional.avg_pool2d(x[:, 9:].mean(1, keepdim=True), 2) * 20 - 6

        def load_state_dict(self, *a, **k): pass
    monkeypatch.setattr(ball_net, "BallNet", Bright)
    torch.save({"slow": {}}, tmp_path / "net.pt")
    path, frames = tmp_path / "a.avi", []
    out = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 25, (330, 170))
    for i in range(60):
        img = np.full((170, 330, 3), 60, np.uint8)
        cv2.circle(img, (300, 20), 4, (250, 250, 250), -1)           # 場邊的備用球：不動
        cv2.circle(img, (20 + 4 * i, 100), 4, (250, 250, 250), -1)
        frames.append(img)
        out.write(img)
    out.release()
    finder = NetBallFinder(str(tmp_path / "net.pt"), str(path), conf=0.5)
    for i, img in enumerate(frames):
        finder.look(i / 25, img, [])
    spots = finder.done()
    assert len({s.t for s in spots}) == 58                             # 第一格和最後一格少了前後，不看
    assert all(abs(s.x * 330 - (20 + 4 * s.t * 25)) < 1.5 and abs(s.y * 170 - 100) < 1.5 for s in spots)


def test_spot_without_a_size_gets_the_size_a_ball_should_have():
    from domain.ball import Spot, find_ball
    from domain.tracking import PLAYER, Detection
    who = [Detection(round(i * 0.08, 2), -1, PLAYER, 0.1 + 0.02 * k, 0.5, 0.02, 0.1, 0.9) for i in range(20) for k in range(3)]
    spots = [Spot(round(i * 0.08, 2), 0.5 + 0.01 * i, 0.5, 0.0, 0.0, 0.8) for i in range(20)]
    out = find_ball(spots, who, 2.0)
    assert len(out) == 20 and all(abs(d.h - 0.0125) < 0.001 and abs(d.w * 2 - d.h) < 0.001 for d in out)
