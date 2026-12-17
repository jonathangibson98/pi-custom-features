"""Duty Hub's rules: what a responsibility is, when it is due next, what is left to pay.

Pure Python (standard library only), no Home Assistant and no web framework in here, so it is easy to test.

A responsibility ("item") has a `kind`. The kinds are listed in KINDS; to add a new type of responsibility later
(a chore, a renewal, a pet's shots...) add one entry there. Every kind shares the same engine: a title, an optional
due date, an optional repeat, notes, a history of when it was done. `money` kinds also have an amount.
"""
from __future__ import annotations

import calendar
import math
import re
import uuid
from datetime import date, datetime, timedelta

# sign: -1 money you pay out, +1 money coming to you, 0 not money.
# person: asks who it is with. money: has an amount. debt: an amount that is paid off in pieces.
KINDS = {
    "bill": {"label": "Bill", "sign": -1, "money": True, "person": False, "debt": False},
    "i_owe": {"label": "I owe", "sign": -1, "money": True, "person": True, "debt": True},
    "owed_to_me": {"label": "Owed to me", "sign": 1, "money": True, "person": True, "debt": True},
    "task": {"label": "Other", "sign": 0, "money": False, "person": False, "debt": False},
}
UNITS = ("none", "day", "week", "month", "year")
MAX_EVERY = {"day": 365, "week": 104, "month": 36, "year": 10}
MAX_ITEMS = 2000
MAX_HISTORY = 100
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

DEFAULT_SETTINGS = {
    "currency": "USD",          # ISO code, for the Home Assistant money sensors
    "symbol": "$",              # shown in the app and in reminders
    "remind_days": 3,           # an item counts as "due soon" this many days ahead
    "notify_service": "",       # for example notify.mobile_app_your_phone
    "notify_time": "09:00",     # when the daily reminder goes out
    "notify_overdue": True,     # keep listing overdue items in each reminder
    "notify_owed": True,        # include money people owe you
    "last_digest": "",          # date the last reminder went out (so it is sent once a day)
    "calendars": [],            # calendar entities whose events are shown as bills: [{"entity", "kind"}]
    "cal_lookback": 7,          # unpaid calendar events this many days old still count as overdue
    "cal_ahead": 90,            # how many days ahead to read from the calendars
    "todo_bills": "",           # Home Assistant to-do list kept in step with what is due (tick = paid)
    "todo_need": "",            # to-do list for things you need to buy (tick = got it)
    "todo_want": "",            # to-do list for things you want to buy
}
TODO_KEYS = ("todo_bills", "todo_need", "todo_want")
TODO_RE = re.compile(r"todo\.[a-z0-9_]+")
TODO_DEFAULTS = {"todo_bills": "todo.duty_hub_bills", "todo_need": "todo.duty_hub_need_to_buy", "todo_want": "todo.duty_hub_want_to_buy"}
CAL_KINDS = ("bill", "task")
MAX_CALENDARS = 10
CAL_RE = re.compile(r"calendar\.[a-z0-9_]+")
AMOUNT_RE = re.compile(r"(?<![\w.])[$€£]\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?")


# ------------------------------------------------------------------ dates
def parse_date(s):
    if isinstance(s, date) and not isinstance(s, datetime):
        return s
    s = str(s or "").strip()
    if not DATE_RE.match(s):
        raise ValueError("Dates look like 2026-12-31")
    try:
        return date.fromisoformat(s)
    except ValueError:
        raise ValueError("That date does not exist") from None


def add_period(d, every, unit, anchor_day=None):
    """d plus `every` days / weeks / months / years. Months keep the original day (the 31st goes to the
    last day of shorter months and comes back), so a monthly bill never drifts earlier."""
    every = int(every)
    if unit == "day":
        return d + timedelta(days=every)
    if unit == "week":
        return d + timedelta(weeks=every)
    months = every * (12 if unit == "year" else 1)
    idx = d.year * 12 + (d.month - 1) + months
    y, m = divmod(idx, 12)
    m += 1
    day = min(int(anchor_day or d.day), calendar.monthrange(y, m)[1])
    return date(y, m, day)


def repeats(item):
    r = item.get("repeat") or {}
    return bool(item.get("due")) and r.get("unit") in MAX_EVERY


def next_occurrence(item):
    """The due date after the current one, or None when it does not repeat."""
    if not repeats(item):
        return None
    r = item["repeat"]
    return add_period(parse_date(item["due"]), r.get("every", 1), r["unit"], item.get("anchor"))


def repeat_text(item):
    r = item.get("repeat") or {}
    u, n = r.get("unit"), int(r.get("every") or 1)
    if u not in MAX_EVERY:
        return ""
    names = {"day": "day", "week": "week", "month": "month", "year": "year"}
    if n == 1:
        return {"day": "Daily", "week": "Weekly", "month": "Monthly", "year": "Yearly"}[u]
    if u == "week" and n == 2:
        return "Every 2 weeks"
    return "Every %d %ss" % (n, names[u])


# ------------------------------------------------------------------ amounts
def money(v, what="Amount"):
    try:
        x = float(v)
    except (TypeError, ValueError):
        raise ValueError("%s must be a number" % what) from None
    if not math.isfinite(x) or x < 0 or x > 1e9:
        raise ValueError("%s must be between 0 and 1,000,000,000" % what)
    return round(x, 2)


def remaining(item):
    """What is still to be paid. Bills have no partial payments: they are the full amount until paid."""
    k = KINDS.get(item.get("kind"), {})
    if not k.get("money"):
        return 0.0
    amt = float(item.get("amount") or 0)
    if k["debt"]:
        return max(round(amt - float(item.get("paid") or 0), 2), 0.0)
    return amt


# ------------------------------------------------------------------ validation
def clean_item(raw, existing=None, now_iso=""):
    """A new item or an edited one from what the web page sent. Raises ValueError with a message to show."""
    if not isinstance(raw, dict):
        raise ValueError("Bad request")
    kind = raw.get("kind", (existing or {}).get("kind"))
    if kind not in KINDS:
        raise ValueError("Pick what kind of responsibility this is")
    if existing and existing["kind"] != kind:
        raise ValueError("A responsibility cannot change kind. Add a new one instead.")
    k = KINDS[kind]
    title = str(raw.get("title") or "").strip()
    if not title:
        raise ValueError("Give it a name")
    if len(title) > 120:
        raise ValueError("The name is too long (120 characters at most)")
    out = {
        "id": (existing or {}).get("id") or uuid.uuid4().hex[:12],
        "kind": kind,
        "title": title,
        "category": str(raw.get("category") or "").strip()[:40],
        "notes": str(raw.get("notes") or "").strip()[:1000],
        "status": (existing or {}).get("status", "active"),
        "history": (existing or {}).get("history", []),
        "created": (existing or {}).get("created") or now_iso,
        "paid": 0.0,
    }
    person = str(raw.get("person") or "").strip()[:80]
    if k["person"]:
        if not person:
            raise ValueError("Who is it with?")
        out["person"] = person
    else:
        out["person"] = ""
    who = str(raw.get("who", (existing or {}).get("who", "")) or "").strip()[:80] if k["debt"] else ""
    out["who"] = "" if who.lower() == "me" else who  # whose debt it is; blank means yours
    if out["who"] and out["who"].lower() == out["person"].lower():
        raise ValueError("Pick two different people")
    if k["money"]:
        out["amount"] = money(raw.get("amount"), "Amount")
        if k["debt"] and out["amount"] <= 0:
            raise ValueError("Enter how much")
    else:
        out["amount"] = 0.0
    if k["debt"]:
        out["paid"] = money(raw.get("paid", (existing or {}).get("paid", 0)), "Paid so far")
        if out["paid"] > out["amount"] + 0.004:
            raise ValueError("Paid so far is more than the amount")
        if out["status"] == "done" and out["paid"] < out["amount"] - 0.004:
            out["status"] = "active"
    out["autopay"] = bool(raw.get("autopay")) if kind == "bill" else False
    due = raw.get("due")
    out["due"] = parse_date(due).isoformat() if due else None
    rep = raw.get("repeat") or {}
    unit = rep.get("unit", "none") if isinstance(rep, dict) else "none"
    if unit not in UNITS:
        raise ValueError("Pick how often it repeats")
    if unit == "none":
        out["repeat"] = {"every": 1, "unit": "none"}
    else:
        try:
            every = int(rep.get("every", 1))
        except (TypeError, ValueError):
            raise ValueError("How often must be a whole number") from None
        if not 1 <= every <= MAX_EVERY[unit]:
            raise ValueError("How often must be 1 to %d" % MAX_EVERY[unit])
        if not out["due"]:
            raise ValueError("Pick a due date for something that repeats")
        out["repeat"] = {"every": every, "unit": unit}
    if kind == "bill" and not out["due"]:
        raise ValueError("Pick the date it is due")
    rd = raw.get("remind_days")
    if rd in (None, ""):
        out["remind_days"] = None
    else:
        try:
            rd = int(rd)
        except (TypeError, ValueError):
            raise ValueError("Remind days must be a whole number") from None
        if not 0 <= rd <= 60:
            raise ValueError("Remind days must be 0 to 60")
        out["remind_days"] = rd
    old = existing or {}
    # the day of the month a monthly or yearly item keeps coming back to
    out["anchor"] = old.get("anchor") if (old.get("due") == out["due"] and old.get("anchor")) else (
        parse_date(out["due"]).day if out["due"] else None)
    return out


def clean_settings(raw, current):
    """Settings from the web page, merged over the current ones."""
    s = dict(DEFAULT_SETTINGS)
    s.update(current or {})
    if not isinstance(raw, dict):
        raise ValueError("Bad request")
    if "currency" in raw:
        c = str(raw["currency"]).strip().upper()
        if not re.fullmatch(r"[A-Z]{3}", c):
            raise ValueError("Currency is a 3-letter code like USD")
        s["currency"] = c
    if "symbol" in raw:
        s["symbol"] = str(raw["symbol"]).strip()[:4]
    if "remind_days" in raw:
        try:
            n = int(raw["remind_days"])
        except (TypeError, ValueError):
            raise ValueError("Remind days must be a whole number") from None
        if not 0 <= n <= 60:
            raise ValueError("Remind days must be 0 to 60")
        s["remind_days"] = n
    if "notify_service" in raw:
        v = str(raw["notify_service"]).strip()
        if v and not re.fullmatch(r"notify\.[a-z0-9_]+", v):
            raise ValueError("The notify service looks like notify.mobile_app_your_phone")
        s["notify_service"] = v
    if "notify_time" in raw:
        v = str(raw["notify_time"]).strip()
        if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v):
            raise ValueError("Reminder time looks like 09:00")
        s["notify_time"] = v
    for k in ("notify_overdue", "notify_owed"):
        if k in raw:
            s[k] = bool(raw[k])
    for k, lo, hi in (("cal_lookback", 0, 60), ("cal_ahead", 7, 365)):
        if k in raw:
            try:
                n = int(raw[k])
            except (TypeError, ValueError):
                raise ValueError("Calendar days must be whole numbers") from None
            if not lo <= n <= hi:
                raise ValueError("Calendar days look back 0 to 60 and ahead 7 to 365")
            s[k] = n
    for k in TODO_KEYS:
        if k in raw:
            v = str(raw[k] or "").strip().lower()
            if v and not TODO_RE.fullmatch(v):
                raise ValueError("A to-do list looks like todo.bills")
            s[k] = v
    if "calendars" in raw:
        cals, seen = raw["calendars"], set()
        if not isinstance(cals, list) or len(cals) > MAX_CALENDARS:
            raise ValueError("Up to %d calendars" % MAX_CALENDARS)
        out = []
        for c in cals:
            ent = str(c.get("entity", "") if isinstance(c, dict) else "").strip()
            kind = c.get("kind", "bill") if isinstance(c, dict) else "bill"
            if not CAL_RE.fullmatch(ent):
                raise ValueError("A calendar looks like calendar.bills")
            if kind not in CAL_KINDS:
                raise ValueError("Calendar events can be bills or other responsibilities")
            if ent not in seen:
                seen.add(ent)
                out.append({"entity": ent, "kind": kind})
        s["calendars"] = out
    return s


# ------------------------------------------------------------------ calendar events
def parse_amount(*texts):
    """An amount written with a currency sign in an event's title or notes ("Electric $82.50"), else 0.
    A bare number is ignored: "Bill #3" is not three dollars."""
    for t in texts:
        m = AMOUNT_RE.search(str(t or ""))
        if m:
            return round(float(m.group(1).replace(",", "") + (m.group(2) or "")), 2)
    return 0.0


def calendar_item(ev, kind, done=None):
    """A calendar event as a read-only item. `done` is how it was paid ({"date", "amount"}) or None."""
    return {"id": "cal:" + ev["key"], "kind": kind, "title": ev["title"], "source": "calendar",
            "amount": ev["amount"] if kind == "bill" else 0.0, "person": "", "category": ev.get("calendar_name", ""),
            "notes": ev.get("notes", ""), "status": "done" if done else "active", "paid": 0.0, "autopay": False,
            "due": ev["due"], "repeat": {"every": 1, "unit": "none"}, "remind_days": None, "anchor": None, "created": "",
            "history": [{"date": done["date"], "amount": float(done.get("amount") or 0), "note": ""}] if done else []}


# ------------------------------------------------------------------ views and actions
def view(item, today, soon_days):
    """The item plus what the screens need: days until due, a state and what is left."""
    v = dict(item)
    v["remaining"] = remaining(item)
    v["repeat_text"] = repeat_text(item)
    nxt = next_occurrence(item) if item.get("status") != "done" else None
    v["next_due"] = nxt.isoformat() if nxt else None
    due = parse_date(item["due"]) if item.get("due") else None
    days = (due - today).days if due else None
    v["days"] = days
    if item.get("status") == "done":
        state = "done"
    elif days is None:
        state = "nodate"
    elif days < 0:
        state = "overdue"
    elif days == 0:
        state = "today"
    else:
        lead = item.get("remind_days")
        state = "soon" if days <= (soon_days if lead is None else lead) else "later"
    v["state"] = state
    return v


def pay(item, amount, on, note=""):
    """Record a payment (or, for an 'Other' item, that it is done). Returns the updated item.

    Bills and 'Other' items move to their next due date when they repeat, otherwise they are done.
    Debts add to `paid`; when it reaches the amount they are settled, otherwise a repeating one moves on."""
    k = KINDS[item["kind"]]
    it = dict(item)
    it["history"] = list(item.get("history") or [])
    if it.get("status") == "done":
        raise ValueError("That one is already done")
    settled = True
    if k["debt"]:
        left = remaining(item)
        amt = left if amount in (None, "") else money(amount, "Payment")
        if amt <= 0:
            raise ValueError("Enter how much was paid")
        if amt > left + 0.004:
            raise ValueError("That is more than the %.2f left" % left)
        it["paid"] = round(float(item.get("paid") or 0) + amt, 2)
        settled = it["paid"] >= float(item["amount"]) - 0.004
    elif k["money"]:
        amt = float(item["amount"]) if amount in (None, "") else money(amount, "Payment")
    else:
        amt = 0.0
    it["history"].append({"date": on.isoformat(), "amount": amt, "note": str(note or "")[:200]})
    it["history"] = it["history"][-MAX_HISTORY:]
    if settled and k["debt"]:
        it["status"] = "done"
    elif repeats(item):
        it["due"] = next_occurrence(item).isoformat()
    elif settled:
        it["status"] = "done"
    return it


def skip(item, on):
    """Skip this time without paying: move a repeating item to its next date."""
    if not repeats(item):
        raise ValueError("Only things that repeat can be skipped")
    it = dict(item)
    it["history"] = (list(item.get("history") or []) + [{"date": on.isoformat(), "amount": 0.0, "note": "skipped"}])[-MAX_HISTORY:]
    it["due"] = next_occurrence(item).isoformat()
    return it


def reopen(item):
    it = dict(item)
    if it.get("status") != "done":
        raise ValueError("That one is not done")
    it["status"] = "active"
    if KINDS[it["kind"]]["debt"] and remaining(it) <= 0:
        it["paid"] = 0.0
    return it


# ------------------------------------------------------------------ totals for the sensors and the top of the app
def summary(items, today, soon_days):
    views = [view(i, today, soon_days) for i in items if i.get("status") != "done"]
    dated = sorted((v for v in views if v["due"]), key=lambda v: v["due"])

    def slim(v):
        return {"id": v["id"], "title": v["title"], "kind": v["kind"], "amount": v["remaining"] if v["kind"] in
                ("i_owe", "owed_to_me") else v["amount"], "person": v["person"], "who": v.get("who", ""), "due": v["due"], "days": v["days"]}

    overdue = [v for v in dated if v["state"] == "overdue"]
    soon = [v for v in dated if v["state"] in ("today", "soon")]
    out_week = [v for v in dated if not v.get("who") and KINDS[v["kind"]]["sign"] < 0 and v["days"] is not None and 0 <= v["days"] <= 7]
    owe = sum(v["remaining"] for v in views if v["kind"] == "i_owe" and not v.get("who"))  # totals are your money only
    owed = sum(v["remaining"] for v in views if v["kind"] == "owed_to_me" and not v.get("who"))
    nxt = dated[0] if dated else None
    return {
        "today": today.isoformat(),
        "next_due": nxt["due"] if nxt else None,
        "next": slim(nxt) if nxt else None,
        "overdue_count": len(overdue), "overdue": [slim(v) for v in overdue][:25],
        "overdue_total": round(sum(v["remaining"] for v in overdue if KINDS[v["kind"]]["sign"] < 0 and not v.get("who")), 2),
        "due_soon_count": len(soon), "due_soon": [slim(v) for v in soon][:25],
        "due_7d_total": round(sum(v["remaining"] for v in out_week), 2),
        "i_owe_total": round(owe, 2), "owed_to_me_total": round(owed, 2), "net_owed": round(owed - owe, 2),
        "active_count": len(views),
    }


def digest(items, today, settings):
    """What the daily reminder says: [(group, view)] for overdue, due today and coming up, or [] to stay quiet."""
    out = []
    for i in items:
        if i.get("status") == "done":
            continue
        if i["kind"] == "owed_to_me" and not settings.get("notify_owed", True):
            continue
        v = view(i, today, int(settings.get("remind_days", 3)))
        if v["state"] == "overdue" and settings.get("notify_overdue", True):
            out.append(("overdue", v))
        elif v["state"] in ("today", "soon"):
            out.append((v["state"], v))
    order = {"overdue": 0, "today": 1, "soon": 2}
    out.sort(key=lambda t: (order[t[0]], t[1]["due"] or ""))
    return out


def fmt_money(n, symbol):
    return "%s%s" % (symbol, format(n, ",.2f"))


def describe(v, symbol):
    """One item in plain words: "Electric $82.50 (autopay)", "Pay Sam $20.00 (Lunch)", "Alex owes you $60.00 (Dinner)"."""
    if v.get("who"):  # someone else's debt: name both sides, never "you"
        a, b = (v["who"], v["person"]) if v["kind"] == "i_owe" else (v["person"], v["who"])
        return "%s owes %s %s" % (a, b, fmt_money(v["remaining"], symbol)) + (" (%s)" % v["title"] if v["title"] else "")
    if v["kind"] == "owed_to_me":
        what = "%s owes you %s" % (v["person"], fmt_money(v["remaining"], symbol))
        return what + (" (%s)" % v["title"] if v["title"] else "")
    if v["kind"] == "i_owe":
        return "Pay %s %s (%s)" % (v["person"], fmt_money(v["remaining"], symbol), v["title"])
    if v["kind"] == "bill":
        amt = " " + fmt_money(v["amount"], symbol) if v["amount"] else ""  # a calendar bill may have no amount yet
        return "%s%s%s" % (v["title"], amt, " (autopay)" if v.get("autopay") else "")
    return v["title"]


def digest_text(rows, symbol):
    """(title, message) for a notification."""
    lines = []
    for grp, v in rows:
        d = v["days"]
        when = "%d day%s overdue" % (-d, "" if d == -1 else "s") if grp == "overdue" else (
            "due today" if grp == "today" else "in %d day%s" % (d, "" if d == 1 else "s"))
        lines.append("%s: %s" % (when, describe(v, symbol)))
    n = len(rows)
    title = "Duty Hub: %d thing%s need%s attention" % (n, "" if n == 1 else "s", "s" if n == 1 else "")
    return title, "\n".join(lines)


# ------------------------------------------------------------------ the one Home Assistant sensor
def days_phrase(days, due=None):
    """"2 days overdue", "today", "tomorrow", "in 3 days (Fri, Dec 5)"."""
    if days is None:
        return "no date"
    if days < 0:
        return "%d day%s overdue" % (-days, "" if days == -1 else "s")
    if days == 0:
        return "today"
    if days == 1:
        return "tomorrow"
    stamp = " (%s, %s %d)" % (due.strftime("%a"), due.strftime("%b"), due.day) if due else ""
    return "in %d days%s" % (days, stamp)


def friendly(items, today, settings, buy=None):
    """Everything the Home Assistant sensor says, as {"state": short text, "attributes": {...}}.

    Written to be read aloud or dropped into an AI prompt: sentences and plain lists first (`summary`, `overdue`,
    `due_today`, `coming_up`, `next_due`, `you_owe`, `owed_to_you`), then the same things as numbers and lists of
    items for templates and automations. `buy` is the shopping list; its details join the same sensor (`shopping`,
    `needs`, `wants`, counts, totals and item lists), and `summary_all` reads bills and shopping together."""
    sym = settings.get("symbol", "$")
    views = [view(i, today, int(settings.get("remind_days", 3))) for i in items if i.get("status") != "done"]
    dated = sorted((v for v in views if v["due"]), key=lambda v: v["due"])

    def phrase(v):
        return days_phrase(v["days"], parse_date(v["due"]) if v["due"] else None)

    def line(v):
        return "%s, %s" % (describe(v, sym), phrase(v))

    def entry(v):
        amt = v["remaining"] if KINDS[v["kind"]]["debt"] else v["amount"]
        return {"name": v["title"], "amount": fmt_money(amt, sym) if amt else None, "person": v["person"] or None,
                "who": v.get("who") or None, "due": v["due"], "when": phrase(v)}

    def text(vs):
        return "; ".join(line(v) for v in vs) if vs else "None"

    over = [v for v in dated if v["state"] == "overdue"]
    tod = [v for v in dated if v["state"] == "today"]
    soon = [v for v in dated if v["state"] == "soon"]
    theirs = sorted((v for v in views if v.get("who")), key=lambda v: (v["who"].lower(), v["due"] or "9999"))
    owe = sorted((v for v in views if v["kind"] == "i_owe" and not v.get("who")), key=lambda v: (v["person"].lower(), v["due"] or "9999"))
    owed = sorted((v for v in views if v["kind"] == "owed_to_me" and not v.get("who")), key=lambda v: (v["person"].lower(), v["due"] or "9999"))

    def owe_text(vs, empty):
        by = {}
        for v in vs:
            by.setdefault(v["person"], []).append(v)
        if not by:
            return empty
        return "; ".join("%s %s (%s)" % (p, fmt_money(sum(x["remaining"] for x in g), sym), ", ".join(x["title"] for x in g))
                         for p, g in by.items())

    owe_total = round(sum(v["remaining"] for v in owe), 2)
    owed_total = round(sum(v["remaining"] for v in owed), 2)
    out_week = round(sum(v["remaining"] for v in dated if not v.get("who") and KINDS[v["kind"]]["sign"] < 0 and v["days"] is not None
                         and 0 <= v["days"] <= 7), 2)
    nxt = next((v for v in dated if v["state"] not in ("overdue",)), None) or (dated[0] if dated else None)

    parts = []
    if over:
        parts.append("Overdue: %s." % text(over))
    if tod:
        parts.append("Due today: %s." % text(tod))
    if soon:
        parts.append("Coming up: %s." % text(soon))
    if not (over or tod or soon):
        parts.append("Nothing is overdue, due today or coming up soon." + (
            " Next is %s." % line(nxt) if nxt else ""))
    if owe_total:
        parts.append("You owe %s in total: %s." % (fmt_money(owe_total, sym), owe_text(owe, "")))
    if owed_total:
        parts.append("People owe you %s in total: %s." % (fmt_money(owed_total, sym), owe_text(owed, "")))

    others = "; ".join(describe(v, sym) for v in theirs) if theirs else "Nobody"
    if theirs:
        parts.append("Other people's debts, not yours: %s." % others)

    bits = []
    for n, word in ((len(over), "overdue"), (len(tod), "due today"), (len(soon), "coming up")):
        if n:
            bits.append("%d %s" % (n, word))
    shop = buy_sensor(buy or [], settings)["attributes"]
    if shop["need_count"] or shop["want_count"]:
        bits += [b for b in (shop["need_count"] and "%d need%s" % (shop["need_count"], "" if shop["need_count"] == 1 else "s"),
                             shop["want_count"] and "%d want%s" % (shop["want_count"], "" if shop["want_count"] == 1 else "s")) if b]
    state = ", ".join(bits) if bits else "All clear"
    attrs = {
        "summary": " ".join(parts),
        "summary_all": " ".join(parts + ([shop["summary"]] if shop["need_count"] or shop["want_count"] else [])),
        "shopping": shop["summary"],
        "overdue": text(over), "due_today": text(tod), "coming_up": text(soon),
        "next_due": line(nxt) if nxt else "Nothing scheduled",
        "you_owe": owe_text(owe, "Nobody"), "owed_to_you": owe_text(owed, "Nobody"), "other_peoples_debts": others,
        "overdue_count": len(over), "due_today_count": len(tod), "coming_up_count": len(soon),
        "you_owe_total": owe_total, "owed_to_you_total": owed_total,
        "net_owed_to_you": round(owed_total - owe_total, 2), "going_out_next_7_days": out_week,
        "next_due_date": nxt["due"] if nxt else None,
        "todo_lists": {"bills": settings.get("todo_bills", ""), "need": settings.get("todo_need", ""), "want": settings.get("todo_want", "")},
        "overdue_items": [entry(v) for v in over][:25], "due_today_items": [entry(v) for v in tod][:25],
        "coming_up_items": [entry(v) for v in soon][:25],
    }
    attrs.update({k: v for k, v in shop.items() if k != "summary"})
    return {"state": state[:250], "attributes": attrs}


# ------------------------------------------------------------------ stuff to buy
# A separate, simple list: things you need and things you want, each with an optional link and price.
BUY_WHEN = ("need", "want")
MAX_BUY = 500
LINK_RE = re.compile(r"^https?://[^\s<>\"']+$", re.I)


def clean_buy(raw, existing=None, now_iso=""):
    """A new thing to buy or an edited one. Raises ValueError with a message to show."""
    if not isinstance(raw, dict):
        raise ValueError("Bad request")
    old = existing or {}
    which = raw.get("want", old.get("want"))
    if which not in BUY_WHEN:
        raise ValueError("Pick need or want")
    name = str(raw.get("name") or "").strip()
    if not name:
        raise ValueError("Give it a name")
    if len(name) > 120:
        raise ValueError("That name is too long (120 letters at most)")
    link = str(raw.get("link") or "").strip()
    if link and "://" not in link:
        if re.match(r"^[a-z][a-z0-9+.-]*:(?!\d)", link, re.I):  # javascript:, data:, mailto: ... are not shop links
            raise ValueError("That link does not look right. It should start with https://")
        link = "https://" + link
    if link and (len(link) > 500 or not LINK_RE.match(link)):
        raise ValueError("That link does not look right. It should start with https://")
    price = raw.get("price")
    if price in (None, ""):
        price = 0.0
    else:
        try:
            price = float(str(price).replace(",", "").lstrip("$€£ "))
        except ValueError:
            raise ValueError("Price must be a number") from None
        if not math.isfinite(price) or price < 0 or price > 100000000:
            raise ValueError("Price must be a positive number")
        price = round(price, 2)
    got = bool(raw.get("got", old.get("got", False)))
    return {"id": old.get("id") or uuid.uuid4().hex[:12], "name": name, "want": which, "link": link, "price": price,
            "notes": str(raw.get("notes") or "").strip()[:1000], "got": got,
            "got_on": (old.get("got_on") or now_iso[:10]) if got else "",
            "created": old.get("created") or now_iso}


def buy_sort(items):
    return sorted(items, key=lambda b: (b["got"], b["name"].lower()))


def buy_line(b, symbol):
    return "%s (%s)" % (b["name"], fmt_money(b["price"], symbol)) if b["price"] else b["name"]


def buy_sensor(items, settings):
    """What the Stuff to buy sensor says, as {"state": headline, "attributes": {...}}: needs and wants kept apart."""
    sym = settings.get("symbol", "$")
    open_ = [b for b in items if not b.get("got")]
    groups = {w: buy_sort([b for b in open_ if b["want"] == w]) for w in BUY_WHEN}

    def count(n, word):
        return "%d %s%s" % (n, word, "" if n == 1 else "s")

    def entry(b):
        return {"name": b["name"], "price": fmt_money(b["price"], sym) if b["price"] else None, "link": b["link"] or None,
                "notes": b["notes"] or None}

    def text(vs):
        return ", ".join(buy_line(b, sym) for b in vs) if vs else "Nothing"

    n, w = groups["need"], groups["want"]
    bits = [count(len(n), "need")] if n else []
    if w:
        bits.append(count(len(w), "want"))
    parts = []
    if n:
        parts.append("You need to buy: %s." % text(n))
    if w:
        parts.append("You want to buy: %s." % text(w))
    total = lambda vs: round(sum(b["price"] for b in vs), 2)
    return {"state": ", ".join(bits) if bits else "Nothing to buy", "attributes": {
        "summary": " ".join(parts) or "Nothing to buy.",
        "needs": text(n), "wants": text(w),
        "need_count": len(n), "want_count": len(w), "need_total": total(n), "want_total": total(w),
        "need_items": [entry(b) for b in n][:50], "want_items": [entry(b) for b in w][:50]}}


# ------------------------------------------------------------------ to-do list sync
def todo_desired(everything, buy, settings, today, target):
    """What the Home Assistant to-do list for `target` ("bills", "need" or "want") should hold right now, as
    [{id, summary, description, due}]. Bills: everything overdue, due today or due soon. Buy lists: what is still to get."""
    sym = settings.get("symbol", "$")
    out = []
    if target == "bills":
        soon = int(settings.get("remind_days", 3))
        rows = [view(i, today, soon) for i in everything]
        for v in sorted((v for v in rows if v["state"] in ("overdue", "today", "soon")), key=lambda v: (v["due"], v["title"].lower())):
            out.append({"id": v["id"], "summary": describe(v, sym)[:120], "description": days_phrase(v["days"], parse_date(v["due"])).capitalize(),
                        "due": v["due"]})
    else:
        for b in buy_sort([b for b in buy if not b.get("got") and b["want"] == target]):
            bits = [b["link"], fmt_money(b["price"], sym) if b["price"] else "", b["notes"]]
            out.append({"id": b["id"], "summary": b["name"][:120], "description": " · ".join(x for x in bits if x)[:1000], "due": None})
    return out[:150]


def split_link(text):
    """(link, rest) from free text: the first web address in it, and everything else."""
    text = str(text or "")
    m = re.search(r"https?://[^\s<>\"']+", text)
    if not m:
        return "", text.strip()
    return m.group(0), (text[:m.start()] + text[m.end():]).strip(" \t\n·-")


def todo_list_name(entity):
    """The name to give a new list so Home Assistant makes exactly this entity id: todo.duty_hub_bills -> Duty Hub Bills."""
    return " ".join(w.capitalize() for w in entity.split(".", 1)[1].split("_") if w)
