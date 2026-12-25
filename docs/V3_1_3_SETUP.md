# v3.1.3 上線步驟（BoT-SORT、斷線接著跑）

v3.1.3 = 幫球員編號的方法從 ByteTrack 換成 **BoT-SORT**，並把追蹤拆成兩步。沒有 migration、不改隱私權政策、網站畫面不變。

- **第 1 步 找人**（YOLO，慢、要 GPU）：每一格的框存在影片旁邊的 `<影片>.boxes.csv`，每 30 秒影片存一次。Colab 斷線了，重新執行會從斷掉的地方接著跑。
- **第 2 步 編號**（BoT-SORT，只要 CPU）：把框連成一個人一個編號。同一支影片再分析一次會直接用上次的框，不用 GPU。
- 後面的合併片段、猜誰不是球員、小圖都跟 v3.1.2 一樣。

比喻：先把整場每一秒的站位拍下來，再坐下來慢慢連出每個人的跑動路線；照片拍過就不用重拍。

## 1. 上線條件：另外兩支影片也要贏

設定是看著 118577 選的，只贏這一支可能是剛好。設定**不再調**，換兩支沒看過的影片，**兩支都要「BoT-SORT＋合併」的 HOTA 比較高、每場要修比較少**才上線。

118577（4 分鐘、同一份框）：

| | HOTA | 每場要修 | 偵測率 |
|---|---|---|---|
| ByteTrack＋合併（以前） | 45.4% | 4905 | 90.7% |
| BoT-SORT＋合併 | 50.5% | 3870 | 89.1% |

偵測率少了 1.6 個百分點，比 90% 的門檻低一點：BoT-SORT 把沒把握的框丟掉（精確率 82.9 → 84.4%）。

- [ ] 開新的 Colab 筆記本（https://colab.new）→ 執行階段 → 變更執行階段類型 → **T4 GPU**
- [ ] 貼上這一格、執行，問權杖時貼 Hugging Face 的 token（打的字不會顯示）：

```python
!pip -q install ultralytics lap trackers==2.7.1
!rm -rf /content/football && git clone -q --depth 1 -b v3.1.3 https://github.com/StupidLlama/football.git /content/football
from getpass import getpass
from huggingface_hub import hf_hub_download
token = getpass("Hugging Face token：")
for clip in ("117093", "128058"):
    for f in (f"mot/clips/{clip}.mp4", f"mot/{clip}.txt"):
        hf_hub_download("atomscott/soccertrack-v2", f, repo_type="dataset", local_dir="/content/st", token=token)
    !python /content/football/analysis/tune_tracking.py /content/st/mot/clips/{clip}.mp4 /content/st/mot/{clip}.txt
```

- [ ] 把印出來的兩張表貼給 Claude

128057、132831 是 SoccerTrack v2 官方的考題，先留著不看。

## 2. 本機測試

```powershell
cd "$env:USERPROFILE\Desktop\軟工\football-team-site"
git fetch origin
git switch v3.1.3
git pull origin v3.1.3
py -m pytest
```

## 3. Colab 驗收（上線條件過了再做）

- [ ] 筆記本：https://colab.research.google.com/github/StupidLlama/football/blob/v3.1.3/analysis/potato_v3.ipynb ，「顯示程式碼」把 `--depth 1` 改成 `--depth 1 -b v3.1.3`
- [ ] 跑 118577 到「找球員 50%」左右按停止，再執行一次（網站產生新連線碼）→ 印出「上次跑到第 … 秒，接著跑」
- [ ] 跑完後再分析一次 → 印出「這支影片找過球員了」，不用 GPU
- [ ] 比賽頁的追蹤編號、小圖都正常

## 4. 上線

- [ ] v3.1.2 已經合併到 main
- [ ] Evan 說可以合併 → 合併到 main、打標籤 `v3.1.3`、更新 `docs/PROGRESS.md`

想換回以前的方法：`config/settings.toml` 的 `[tracking] tracker = "bytetrack_potato.yaml"`。
