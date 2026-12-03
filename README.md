# 研習影片網站

- `config.json`：六個科目的播放清單 ID、各學年寒假日期（新學年公布後加一行）。
- `scripts/update.py`：抓影片並分學期，寫到 `data/videos.json`。
- `.github/workflows/update.yml`：每天台灣時間 00:00 自動執行。
