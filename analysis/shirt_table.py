"""每個編號的球衣顏色（Lab 中位數）一行一個，查「為什麼分錯隊」用：python -m analysis.shirt_table <影片>.stitched.csv
印出：編號 格數 亮度 a b x y（畫面位置，百分比）。不含畫面、名字。"""
import sys
from collections import defaultdict
from statistics import median

from domain.tracking import PLAYER
from infra.video.tracker import read_csv


def main() -> None:
    by: dict[int, list] = defaultdict(list)
    for d in read_csv(sys.argv[1]):
        if d.kind == PLAYER and d.track >= 0 and d.look:
            by[d.track].append(d)
    for no, ds in sorted(by.items(), key=lambda kv: -len(kv[1])):
        if len(ds) >= 5:
            print(no, len(ds), *(round(median(d.look[k] for d in ds)) for k in range(3)), round(100 * median(d.x for d in ds)), round(100 * median(d.y for d in ds)), sep=" ", end=";")
    print()


if __name__ == "__main__":
    main()
