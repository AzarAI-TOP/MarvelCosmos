#!/usr/bin/env python3
# ============================================================
# 角色头像抓取工具: 从 Wikipedia REST API 获取 MCU 角色条目
# 的首图, 下载 320px 缩略图到 assets/chars/
# 用法: python tools/fetch_images.py  (可断点续跑, 已有文件跳过)
# 图片版权: Wikimedia 上各条目图片, 详情见 assets/chars/manifest.json
# ============================================================
import json, time, urllib.request, urllib.parse, urllib.error, pathlib, sys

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
    # ---- 复仇者联盟5：毁灭之日 (2026) ----
    "doom": ["Doctor Doom"],
    "reed": ["Mister Fantastic"],
    "sue": ["Invisible Woman"],
    "johnny": ["Human Torch"],
    "ben": ["Thing (Marvel Comics)", "Ben Grimm"],
    "xavier": ["Charles Xavier (film character)", "Professor X"],
    "magneto": ["Magneto (film character)", "Magneto (Marvel Comics)"],
    "cyclops": ["Cyclops (Marvel Comics)"],
    "beast": ["Hank McCoy (film character)", "Beast (Marvel Comics)"],
    "nightcrawler": ["Nightcrawler (character)"],
    "mystique": ["Mystique (film character)", "Mystique (character)"],
    "gambit": ["Gambit (X-Men '97 character)", "Gambit (Marvel Comics)"],
    "yelena": ["Yelena Belova (Marvel Cinematic Universe)", "Yelena Belova"],
    "johnwalker": ["John Walker (Marvel Cinematic Universe)", "U.S. Agent"],
    "alexei": ["Red Guardian"],
    "ghost": ["Ghost (Marvel Comics)"],
    "sentry": ["Sentry (Robert Reynolds)", "Sentry (Marvel Comics)"],
    "namor": ["Namor (Marvel Cinematic Universe)", "Namor"],
    "namora": ["Namora (Marvel Cinematic Universe)", "Namora"],
    "attuma": ["Attuma (Marvel Cinematic Universe)", "Attuma"],
    "mbaku": ["M'Baku (Marvel Cinematic Universe)", "M'Baku"],
    "cassie": ["Cassie Lang"],
    "joaquin": ["Falcon (Joaquin Torres)"],
    "kate": ["Kate Bishop (Marvel Cinematic Universe)", "Kate Bishop"],
    "kamala": ["Kamala Khan (Marvel Cinematic Universe)", "Kamala Khan"],
    "peggy": ["Peggy Carter (Marvel Cinematic Universe)", "Peggy Carter"],
    "mobius": ["Mobius M. Mobius (Marvel Cinematic Universe)", "Mobius M. Mobius"],
}

# 摘要接口没有缩略图 / 首图不合适的条目: 直接用 Wikipedia 文件页 320px 缩略图
DIRECT = {
    "namor": "https://en.wikipedia.org/wiki/Special:FilePath/Namor%20the%20Sub-Mariner.png?width=320",
    "gambit": "https://en.wikipedia.org/wiki/Special:FilePath/Gambit%20%28X-Men%20%2797%20character%29.png?width=320",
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


def load_manifest():
    p = OUT / "manifest.json"
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    old = load_manifest()
    manifest = {}
    done = fail = 0
    for cid, titles in CHARS.items():
        f1 = OUT / f"{cid}.jpg"
        if f1.exists() and f1.stat().st_size > 800:
            manifest[cid] = old.get(cid) or {"status": "ok", "title": "(cached)"}
            done += 1
            continue
        src = used = None
        if cid in DIRECT:
            src, used = DIRECT[cid], "Special:FilePath"
        else:
            for t in titles:
                src, used = get_thumb(t)
                if src:
                    break
        if not src:
            manifest[cid] = {"status": "no-thumb"}
            fail += 1
            print("NOIMG", cid)
            continue
        ok = save(src, f1)
        if ok:
            done += 1
        else:
            fail += 1
        manifest[cid] = {"status": "ok" if ok else "partial",
                         "title": used, "src": src}
        print(("OK  " if ok else "PART"), cid)
        time.sleep(0.15)

    (OUT / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"DONE ok={done}/{len(CHARS)} fail={fail}")
    sys.exit(1 if fail else 0)


if __name__ == "__main__":
    main()
