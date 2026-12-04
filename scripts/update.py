"""每天抓取 YouTube 播放清單，依學年度學期分類，寫入 data/videos.json。

有 YT_API_KEY（YouTube Data API 金鑰）時會抓完整清單；
沒有金鑰時只能從 RSS 抓每個清單最新 15 部，並與既有資料合併。
"""
import json, os, sys, urllib.request, urllib.parse, xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone, date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TW = timezone(timedelta(hours=8))
CFG = json.load(open(os.path.join(ROOT, "config.json"), encoding="utf-8"))


def firestore_settings():
    """讀取管理後台存在 Firestore 的設定（科目與播放清單、寒假日期）。沒有設定就回傳 None。"""
    import re
    try:
        js = open(os.path.join(ROOT, "firebase-config.js"), encoding="utf-8").read()
        js = re.sub(r"/\*.*?\*/", "", js, flags=re.S)
        m = re.search(r'projectId:\s*"([^"]+)"', js)
        if not m:
            return None
        url = f"https://firestore.googleapis.com/v1/projects/{m.group(1)}/databases/(default)/documents/settings/site"
        doc = json.loads(urllib.request.urlopen(url, timeout=30).read())
    except Exception as e:
        print("讀取後台設定失敗，改用 config.json：", e, file=sys.stderr)
        return None

    def dec(v):
        if "stringValue" in v: return v["stringValue"]
        if "integerValue" in v: return int(v["integerValue"])
        if "doubleValue" in v: return v["doubleValue"]
        if "booleanValue" in v: return v["booleanValue"]
        if "arrayValue" in v: return [dec(x) for x in v["arrayValue"].get("values", [])]
        if "mapValue" in v: return {k: dec(x) for k, x in v["mapValue"].get("fields", {}).items()}
        return None
    return dec({"mapValue": {"fields": doc.get("fields", {})}})


_st = firestore_settings()
if _st:
    pls = [p for p in (_st.get("playlists") or []) if isinstance(p, dict) and p.get("subject") and p.get("id")]
    if pls:
        CFG["playlists"] = [{"subject": p["subject"], "id": p["id"]} for p in pls]
    t = _st.get("terms")
    if isinstance(t, dict) and t:
        CFG["terms"] = {str(k): v for k, v in t.items() if isinstance(v, dict)}
    print("已套用後台設定")
OUT = os.path.join(ROOT, "data", "videos.json")
KEY = os.environ.get("YT_API_KEY", "").strip()


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def _range(year, kind):
    """取得某學年暑假或寒假的 (第一天, 最後一天)；沒設定就用預設值。"""
    t = CFG.get("terms", {}).get(str(year), {}).get(kind)
    try:
        return date.fromisoformat(t[0]), date.fromisoformat(t[1])
    except Exception:
        g = year + 1911
        return (date(g, 7, 1), date(g, 8, 31)) if kind == "summer" else (date(g + 1, 1, 21), date(g + 1, 2, 10))


def term_of(dt):
    """回傳 (學年, 階段序, 標籤)。階段序：0 暑假、1 上學期、2 寒假、3 下學期。"""
    d = dt.astimezone(TW).date()
    year = d.year - 1911 if d.month >= 7 else d.year - 1912
    if d < _range(year, "summer")[0]:
        year -= 1
    elif d >= _range(year + 1, "summer")[0]:
        year += 1
    s1 = _range(year, "summer")[1]
    w0, w1 = _range(year, "winter")
    if d <= s1:
        return year, 0, f"{year}暑假"
    if d < w0:
        return year, 1, f"{year}上學期"
    if d <= w1:
        return year, 2, f"{year}寒假"
    return year, 3, f"{year}下學期"


def parse_time(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def fetch_api(pid):
    items, token = [], ""
    while True:
        q = {"part": "snippet,contentDetails", "maxResults": 50, "playlistId": pid, "key": KEY}
        if token:
            q["pageToken"] = token
        data = json.loads(get("https://www.googleapis.com/youtube/v3/playlistItems?" + urllib.parse.urlencode(q)))
        for it in data.get("items", []):
            cd, sn = it.get("contentDetails", {}), it.get("snippet", {})
            when = cd.get("videoPublishedAt")  # 私人或已刪除的影片沒有這個欄位
            if not when:
                continue
            items.append({"id": cd["videoId"], "title": sn.get("title", ""), "published": when})
        token = data.get("nextPageToken")
        if not token:
            return items


def fetch_rss(pid):
    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015"}
    root = ET.fromstring(get("https://www.youtube.com/feeds/videos.xml?playlist_id=" + pid))
    return [{"id": e.find("yt:videoId", ns).text, "title": e.find("a:title", ns).text or "",
             "published": e.find("a:published", ns).text} for e in root.findall("a:entry", ns)]


def main():
    old = {}
    if os.path.exists(OUT):
        for v in json.load(open(OUT, encoding="utf-8")).get("videos", []):
            old[(v["subject"], v["id"])] = v
    result, errors = {}, []
    for pl in CFG["playlists"]:
        subj, pid = pl["subject"], pl["id"]
        try:
            vids = fetch_api(pid) if KEY else fetch_rss(pid)
        except Exception as e:  # 單一清單失敗時保留舊資料
            errors.append(f"{subj}: {e}")
            vids = None
        if vids is None or not KEY:
            for (s, _), v in old.items():
                if s == subj:
                    result[(s, v["id"])] = v
        for v in vids or []:
            year, order, label = term_of(parse_time(v["published"]))
            if year < CFG["first_year"]:
                continue
            result[(subj, v["id"])] = {"subject": subj, "id": v["id"], "title": v["title"],
                                       "published": v["published"], "year": year, "order": order, "term": label}
    videos = sorted(result.values(), key=lambda v: v["published"], reverse=True)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump({"updated": datetime.now(TW).strftime("%Y-%m-%d %H:%M"),
               "subjects": [p["subject"] for p in CFG["playlists"]], "videos": videos},
              open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"共 {len(videos)} 部影片（{'API' if KEY else 'RSS'} 模式）")
    for e in errors:
        print("警告：", e, file=sys.stderr)


if __name__ == "__main__":
    main()
