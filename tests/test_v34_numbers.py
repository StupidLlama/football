"""v3.4 讀球衣號碼：權重載得起來、大的號碼讀得到、太小的不讀；CSV 存了讀回來一樣，舊檔沒有這欄也能讀。"""
import csv

import pytest

from domain.tracking import PLAYER, Detection
from infra.video.tracker import read_csv, write_csv


def test_csv_keeps_numbers(tmp_path):
    d = Detection(1.0, 3, PLAYER, 0.5, 0.5, 0.01, 0.1, 0.9, num="25:97 23:2")
    path = write_csv(tmp_path / "a.csv", [d], slim=True)
    assert read_csv(path)[0].num == "25:97 23:2"
    rows = [r[:-1] for r in csv.reader(path.open(encoding="utf-8"))]
    old = tmp_path / "old.csv"
    old.write_text("\n".join(",".join(r) for r in rows), encoding="utf-8")
    assert read_csv(old)[0].num == ""


def test_reads_a_big_number():
    pytest.importorskip("torch")
    cv2, np = pytest.importorskip("cv2"), pytest.importorskip("numpy")
    from infra.video.numbers import NumberReader
    img = np.full((400, 400, 3), (60, 120, 60), np.uint8)
    cv2.rectangle(img, (150, 80), (250, 200), (40, 30, 200), -1)                   # 紅球衣、白 10 號
    cv2.putText(img, "10", (163, 150), cv2.FONT_HERSHEY_SIMPLEX, 1.9, (255, 255, 255), 9, cv2.LINE_AA)
    near, far = NumberReader().read(img, [(0.5, 0.45, 0.25, 0.6), (0.5, 0.45, 0.02, 0.1)])
    assert near.split(":")[0] == "10" and far == ""
