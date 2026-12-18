#!/usr/bin/env python3
# ============================================================
# 角色头像抓取工具: 从 Wikipedia REST API 获取 MCU 角色条目
# 的首图, 下载 缩略图(320px 原始) + 640px 大图 到 assets/chars/
# 用法: python tools/fetch_images.py  (可断点续跑, 已有文件跳过)
# 图片版权: Wikimedia 上各条目图片, 详情见 assets/chars/manifest.json
# ============================================================
import json, re, time, urllib.request, urllib.parse, urllib.error, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "chars"
UA = "MarvelCosmosBot/0.1 (fan education project; contact azaraitop@gmail.com)"

# 角色 id -> [候选 en.wikipedia 词条, 首个命中生效]
CHARS = {
    "tony": ["Tony Stark (Marvel Cinematic Universe)"],
    "rhodey": ["James Rhodes (Marvel Cinematic Universe)"],
    "pepper": ["Pepper Potts (Marvel Cinematic Universe)", "Pepper Potts"],
    "cap": ["Steve Rogers (Marvel Cinematic Universe)"],
    "bucky": ["Bucky Barnes (Marvel Cinematic Universe)"],
    "sam": ["Sam Wilson (Marvel Cinematic Universe)"],
    "thor": ["Thor (Marvel Cinematic Universe)"],
    "loki": ["Loki (Marvel Cinematic Universe)"],
    "jane": ["Jane Foster (Marvel Cinematic Universe)"],
    "heimdall": ["Heimdall (Marvel Cinematic Universe)", "Heimdall (comics)"],
    "valkyrie": ["Valkyrie (Marvel Cinematic Universe)", "Valkyrie (Marvel Comics)"],
    "hulk": ["Bruce Banner (Marvel Cinematic Universe)"],
    "nat": ["Natasha Romanoff (Marvel Cinematic Universe)"],
    "clint": ["Clint Barton (Marvel Cinematic Universe)"],
    "fury": ["Nick Fury (Marvel Cinematic Universe)"],
    "wanda": ["Wanda Maximoff (Marvel Cinematic Universe)"],
    "vision": ["Vision (Marvel Cinematic Universe)"],
    "pietro": ["Pietro Maximoff (Marvel Cinematic Universe)", "Quicksilver (Marvel Cinematic Universe)", "Quicksilver (Marvel Comics)"],
    "ultron": ["Ultron (Marvel Cinematic Universe)", "Ultron (Marvel Comics)", "Ultron"],
    "thanos": ["Thanos (Marvel Cinematic Universe)"],
    "peter": ["Peter Parker (Marvel Cinematic Universe)"],
    "strange": ["Stephen Strange (Marvel Cinematic Universe)"],
    "wong": ["Wong (Marvel Cinematic Universe)"],
    "ancient": ["Ancient One (Marvel Cinematic Universe)", "Ancient One"],
    "quill": ["Peter Quill (Marvel Cinematic Universe)"],
    "gamora": ["Gamora (Marvel Cinematic Universe)"],
    "rocket": ["Rocket (Marvel Cinematic Universe)"],
    "groot": ["Groot (Marvel Cinematic Universe)"],
    "drax": ["Drax (Marvel Cinematic Universe)"],
    "mantis": ["Mantis (Marvel Cinematic Universe)"],
    "nebula": ["Nebula (Marvel Cinematic Universe)"],
    "scott": ["Scott Lang (Marvel Cinematic Universe)"],
    "hope": ["Hope van Dyne (Marvel Cinematic Universe)", "Hope van Dyne"],
    "tchalla": ["T'Challa (Marvel Cinematic Universe)"],
    "shuri": ["Shuri (Marvel Cinematic Universe)"],
    "okoye": ["Okoye (Marvel Cinematic Universe)", "Okoye (character)", "Okoye (comics)"],
    "carol": ["Carol Danvers (Marvel Cinematic Universe)"],
    "shangchi": ["Shang-Chi (Marvel Cinematic Universe)"],
    "wenwu": ["Wenwu (Marvel Cinematic Universe)", "Wenwu", "Xu Wenwu"],
    "sersi": ["Sersi (Marvel Cinematic Universe)", "Sersi"],
    "ikaris": ["Ikaris (Marvel Cinematic Universe)", "Ikaris"],
    "deadpool": ["Deadpool (film character)", "Deadpool"],
    "wolverine": ["Logan (film character)", "Wolverine (character)"],
}


def http_get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, r.headers.get("Content-Type", ""), r.read()
        except urllib.error.HTTPError as e:
            return e.code, "", b""
        except Exception:
            time.sleep(0.8 * (i + 1))
    return 0, "", b""


def get_thumb(title):
    st, _, body = http_get(
        "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(title))
    if st != 200:
        return None, None
    try:
        return (json.loads(body).get("thumbnail") or {}).get("source"), title
    except Exception:
        return None, None


def save(url, path):
    if path.exists() and path.stat().st_size > 800:
        return True
    if not url:
        return False
    st, ct, data = http_get(url)
    if st == 200 and len(data) > 800 and ct.startswith("image/"):
        path.write_bytes(data)
        return True
    return False


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    done = fail = 0
    for cid, titles in CHARS.items():
        f1, f2 = OUT / f"{cid}.jpg", OUT / f"{cid}_hero.jpg"
        if f1.exists() and f1.stat().st_size > 800 and f2.exists() and f2.stat().st_size > 800:
            manifest[cid] = {"status": "ok", "title": "(cached)"}
            done += 1
            continue
        src = used = None
        for t in titles:
            src, used = get_thumb(t)
            if src:
                break
        if not src:
            manifest[cid] = {"status": "no-thumb"}
            fail += 1
            print("NOIMG", cid)
            continue
        # 640px 属于 Wikimedia 允许的缩略图档位; 若源图不足 640 会回退
        hero_url = re.sub(r"/(\d+)px-", "/640px-", src)
        ok_t = save(src, f1)
        ok_h = save(hero_url, f2) or save(src, f2)
        if ok_t and ok_h:
            done += 1
        else:
            fail += 1
        manifest[cid] = {"status": "ok" if (ok_t and ok_h) else "partial",
                         "title": used, "src": src}
        print(("OK  " if ok_t and ok_h else "PART"), cid)
        time.sleep(0.15)

    (OUT / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"DONE ok={done}/{len(CHARS)} fail={fail}")
    sys.exit(1 if fail else 0)


if __name__ == "__main__":
    main()
