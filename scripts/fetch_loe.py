#!/usr/bin/env python3
"""Fetch Lvivoblenergo's official outage schedule and save all groups to data/schedule.json.

Source: https://api.loe.lviv.ua/api/menus?page=1&type=photo-grafic (the JSON the official
site poweron.loe.lviv.ua reads). Standard library only. Writes the file only when the
schedule changed, so the workflow commits only real changes.
"""
import html, json, re, sys, time, urllib.request
from datetime import datetime, timezone

URL = "https://api.loe.lviv.ua/api/menus?page=1&type=photo-grafic"
OUT = "data/schedule.json"
KEEP_DAYS = 14

DATE_RE = re.compile(r"Графік\s+погодинних\s+відключень\s+на\s+(\d{2})\.(\d{2})\.(\d{4})")
INFO_RE = re.compile(r"станом\s+на\s+(\d{1,2}):(\d{2})\s+(\d{2})\.(\d{2})\.(\d{4})")
GROUP_RE = re.compile(r"Група\s+(\d+\.\d+)\.\s*(.*?)(?=Група\s+\d+\.\d+\.|\n|$)")
SPAN_RE = re.compile(r"з\s+(\d{1,2}):(\d{2})\s+до\s+(\d{1,2}):(\d{2})")


def fetch():
    last = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(URL + "&_=" + str(int(time.time())), headers={
                "Accept": "application/ld+json, application/json",
                "User-Agent": "svitlo-schedule/1.0 (+GitHub Actions)",
                "Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except Exception as e:  # network hiccup: wait and retry
            last = e
            time.sleep(10)
    raise SystemExit(f"fetch failed: {last}")


def text_of(raw):
    t = re.sub(r"<\s*br\s*/?>|</p>|</div>|</li>|</h\d>", "\n", raw or "", flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", " ", t))
    return re.sub(r"[ \t\u00a0]+", " ", t)


def hm(h, m):
    return f"{int(h):02d}:{m}"


def parse_item(raw):
    t = text_of(raw)
    d = DATE_RE.search(t)
    if not d:
        return None
    day = {"date": f"{d.group(3)}-{d.group(2)}-{d.group(1)}", "groups": {}}
    i = INFO_RE.search(t)
    if i:
        day["asOf"] = f"{i.group(5)}-{i.group(4)}-{i.group(3)} {hm(i.group(1), i.group(2))}"
    for g, rest in GROUP_RE.findall(t):
        day["groups"][g] = [{"from": hm(a, b), "to": hm(c, e)} for a, b, c, e in SPAN_RE.findall(rest)]
    return day if day["groups"] else None


def walk_items(data):
    for menu in data.get("hydra:member", []) or []:
        for item in menu.get("menuItems", []) or []:
            yield item


def main():
    data = fetch()
    fresh = {}
    for item in walk_items(data):
        day = parse_item(item.get("rawHtml") or item.get("rawMobileHtml") or "")
        if day:
            old = fresh.get(day["date"])
            if not old or day.get("asOf", "") >= old.get("asOf", ""):
                fresh[day["date"]] = day
    if not fresh:
        raise SystemExit("no schedule found in the response")

    try:
        with open(OUT, encoding="utf-8") as f:
            prev = json.load(f)
    except Exception:
        prev = {"days": []}
    days = {d["date"]: d for d in prev.get("days", []) if isinstance(d, dict) and "date" in d}
    changed = False
    for date, day in fresh.items():
        if days.get(date, {}).get("groups") != day["groups"] or days.get(date, {}).get("asOf") != day.get("asOf"):
            days[date] = day
            changed = True
    kept = sorted(days.values(), key=lambda d: d["date"])[-KEEP_DAYS:]
    if not changed and prev.get("days"):
        print("no change")
        return
    out = {"source": "Львівобленерго, api.loe.lviv.ua",
           "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "days": kept}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print("updated:", ", ".join(sorted(fresh)))


if __name__ == "__main__":
    sys.exit(main())
