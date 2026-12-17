"""Сповіщення на телефон після перевірки графіка.

Запускається з GitHub Actions: python scripts/notify.py СТАРИЙ.json НОВИЙ.json
Код підписки (PUSH_SUBSCRIPTION) і приватний ключ (VAPID_PRIVATE_KEY) беруться
лише з секретів репозиторію. Журнали Actions публічні, тому скрипт нічого не друкує.
"""
import json
import os
import sys
from datetime import datetime

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("Europe/Kyiv")
except Exception:  # старі бази часових поясів
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("Europe/Kiev")

MONTHS = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня",
          "серпня", "вересня", "жовтня", "листопада", "грудня"]
SITE = "https://rovibescode.github.io"  # VAPID приймає лише адресу без шляху
REMIND_FROM, REMIND_TO = 15, 37  # хвилин до відключення


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def mins(t):
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def at(t):
    return ("об " if t.startswith("11:") else "о ") + t


def hours(m):
    v = round(m / 60, 2)
    s = (str(int(v)) if v == int(v) else str(v).rstrip("0")).replace(".", ",")
    return s + " год"


def length(w):
    a, b = mins(w["from"]), mins(w["to"])
    return (b if b > a else b + 24 * 60) - a


def nice(date):
    y, m, d = date.split("-")
    return f"{int(d)} {MONTHS[int(m) - 1]}"


def by_date(data):
    return {d.get("date"): d for d in data.get("days", []) if d.get("date")}


def messages(groups, old, new, now):
    today = now.strftime("%Y-%m-%d")
    now_min = now.hour * 60 + now.minute
    od, nd = by_date(old), by_date(new)
    out = []
    for g in groups:
        for date, day in sorted(nd.items()):
            if date < today:
                continue
            wins = day.get("groups", {}).get(g)
            if wins is None:
                continue
            prev = od.get(date, {}).get("groups", {}).get(g)
            if prev == wins:
                continue
            when = "сьогодні" if date == today else nice(date)
            if not wins:
                body = "Відключень не заплановано."
            else:
                total = sum(length(w) for w in wins)
                body = ", ".join(f'{w["from"]}–{w["to"]}' for w in wins) + f". Разом без світла: {hours(total)}."
            title = f"Група {g}: {'змінився графік' if prev is not None else 'графік'} на {when}"
            out.append({"title": title, "body": body, "tag": f"day-{g}-{date}"})
        for w in nd.get(today, {}).get("groups", {}).get(g) or []:
            left = mins(w["from"]) - now_min
            if REMIND_FROM < left <= REMIND_TO:
                out.append({"title": f"Група {g}: скоро вимкнуть світло",
                            "body": f'Вимкнуть {at(w["from"])}, до {w["to"]} ({hours(length(w))}).',
                            "tag": f"soon-{g}-{today}-{w['from']}"})
    return out


def main():
    raw, key = os.environ.get("PUSH_SUBSCRIPTION", ""), os.environ.get("VAPID_PRIVATE_KEY", "")
    if not raw.strip() or not key.strip() or len(sys.argv) < 3:
        return
    try:
        code = json.loads(raw)
        groups, sub = [str(g) for g in code.get("groups", [])], code["sub"]
    except Exception:
        return
    msgs = messages(groups, load(sys.argv[1]), load(sys.argv[2]), datetime.now(TZ))
    if not msgs:
        return
    from pywebpush import webpush
    for m in msgs:
        try:
            webpush(subscription_info=sub, data=json.dumps(m, ensure_ascii=False),
                    vapid_private_key=key.strip(), vapid_claims={"sub": SITE},
                    ttl=3600, headers={"Urgency": "high"})
        except Exception:
            pass


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
