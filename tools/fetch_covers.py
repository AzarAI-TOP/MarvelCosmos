#!/usr/bin/env python3
# 抓取 B 站视频封面作为电影详情页封面
# 流程: nav API 取 WBI 密钥 -> 对搜索接口签名 -> 取首个结果封面 -> 下载
# 用法: python tools/fetch_covers.py
import json, hashlib, time, pathlib, re, sys, urllib.request, urllib.parse

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
MIXIN = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9,
         42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1,
         60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52]

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "covers"
OUT.mkdir(parents=True, exist_ok=True)

def get(url, referer):
    req = urllib.request.Request(url, headers={
        "User-Agent": UA, "Referer": referer,
        "Accept": "application/json, text/plain, */*",
    })
    return urllib.request.urlopen(req, timeout=15).read()

def md5(s):
    return hashlib.md5(s.encode()).hexdigest()

# 1. WBI 密钥
nav = json.loads(get("https://api.bilibili.com/x/web-interface/nav", "https://www.bilibili.com"))
wbi = nav["data"]["wbi_img"]
img_key = wbi["img_url"].rsplit("/", 1)[1].split(".")[0]
sub_key = wbi["sub_url"].rsplit("/", 1)[1].split(".")[0]
mixin_key = "".join((img_key + sub_key)[i] for i in MIXIN)[:32]

def wbi_sign(params):
    p = dict(params)
    p["wts"] = int(time.time())
    q = urllib.parse.urlencode(sorted(p.items()))
    p["w_rid"] = md5(q + mixin_key)
    return p

def search_cover(keyword):
    p = wbi_sign({"search_type": "video", "keyword": keyword, "page": 1, "page_size": 10})
    url = "https://api.bilibili.com/x/web-interface/wbi/search/type?" + urllib.parse.urlencode(p)
    d = json.loads(get(url, "https://search.bilibili.com"))
    if d.get("code") != 0:
        return None, f"code={d.get('code')}"
    for v in d.get("data", {}).get("result", []):
        pic = (v.get("pic") or "").strip()
        if pic.startswith("//"):
            return "https:" + pic, None
        if pic.startswith("http"):
            return pic, None
    return None, "no-result"

# 2. 电影列表 (从 data.js 抽 cn 名)
data_js = (ROOT / "js" / "data.js").read_text(encoding="utf-8")
movies = re.findall(r'\{ id: "(\w+)", series: "(\w+)", cn: "([^"]+)", en: "', data_js)

manifest = {}
mp = OUT / "manifest.json"
if mp.exists():
    manifest = json.loads(mp.read_text(encoding="utf-8"))
ok = total = 0
for mid, series, cn in movies:
    total += 1
    f1 = OUT / f"{mid}.jpg"
    if f1.exists() and f1.stat().st_size > 1000:
        continue  # 已有封面: 保留原文件与 manifest 记录 (可断点续跑, 不覆盖旧图)
    kw_ok = None
    for kw in (f"{cn} 原声", f"{cn} 电影", cn):
        try:
            pic, err = search_cover(kw)
        except Exception as e:
            print(f"ERR  {mid} [{kw}]: {e}", flush=True)
            continue
        if pic:
            kw_ok = (kw, pic)
            break
        print(f"MISS {mid} [{kw}]: {err}", flush=True)
        time.sleep(0.4)
    if not kw_ok:
        print(f"FAIL {mid} {cn}", flush=True)
        continue
    kw, pic = kw_ok
    try:
        # 取较大分辨率: @672w_378h_1c.webp 替换默认
        big = re.sub(r"@\d+w_\d+h.*?\.(jpg|png)", "@672w_378h_1c.webp", pic)
        data = get(big, "https://www.bilibili.com")
        f1.write_bytes(data)
        manifest[mid] = {"keyword": kw, "pic": pic, "file": f"{mid}.jpg", "bytes": len(data)}
        ok += 1
        print(f"OK   {mid} {cn} <- {kw}", flush=True)
    except Exception as e:
        print(f"DL-ERR {mid}: {e}", flush=True)
    time.sleep(0.5)

mp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"\nDONE fetched={ok} total={total} -> {OUT}", flush=True)
