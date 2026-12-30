"""v3.5 找球的成績單：Precision、Recall、F1 算得對。"""
from analysis.ball_score import by_kind, found_in, score


def test_score_counts_wrong_missed_invisible_and_unsure(tmp_path):
    marks = {"size": [1000, 500], "marks": [
        {"t": 0.0, "ball": [100, 100]},   # 找對
        {"t": 0.08, "ball": [100, 100]},  # 標錯地方
        {"t": 0.16, "ball": [100, 100]},  # 漏掉
        {"t": 0.24, "ball": None},        # 沒球卻標了
        {"t": 0.32, "ball": "unsure"},    # 不算
        {"t": 0.40, "ball": [100, 100], "dead": True},  # 死球：不算
    ]}
    half = {"size": [1000, 500], "marks": [
        {"t": 0.0, "ball": [100, 100]},
        {"t": 0.08, "ball": [100, 100], "unsure": True},  # 不確定但有位置：算半張
    ]}
    csv = tmp_path / "a.csv"
    csv.write_text("t,track,kind,x,y,w,h,conf\n0.0,1,ball,0.101,0.2,0,0,0.9\n0.08,1,ball,0.5,0.5,0,0,0.9\n"
                   "0.24,1,ball,0.5,0.5,0,0,0.9\n0.32,1,ball,0.5,0.5,0,0,0.9\n0.16,3,player,0.1,0.2,0,0,0.9\n", encoding="utf-8")
    s = score(marks, found_in(csv, (1000, 500)), 4.0)
    assert (s["n"], s["visible"], s["shown"], s["right"]) == (4, 3, 3, 1)
    k = by_kind(marks, found_in(csv, (1000, 500)), 4.0)
    assert k == {"確定": [3, 2, 1], "不確定": [1, 1, 0], "看不到": [1, 1, 0], "死球": [1, 0, 0]}
    h = score(half, found_in(csv, (1000, 500)), 4.0)
    assert (h["n"], h["right"]) == (1.5, 1) and round(h["precision"], 3) == 0.667
    assert round(s["precision"], 3) == round(s["recall"], 3) == round(s["f1"], 3) == 0.333
