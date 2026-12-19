"""Calendar Plus: adds extra info (like the age someone is turning) to Home Assistant calendar events.

It reads events from the calendars you enable, works out the extras, and publishes one sensor per calendar
through the Home Assistant API. The sensors are written again every few minutes, so they come back by
themselves after Home Assistant restarts.
"""
import asyncio
import datetime as dt
import json
import logging
import os
import re
from zoneinfo import ZoneInfo

from aiohttp import ClientSession, ClientTimeout, web

log = logging.getLogger("calendar_plus")
logging.basicConfig(level=logging.INFO, format="%(message)s")

TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
HA = os.environ.get("CP_HA", "http://supervisor/core/api")
AUTH = {"Authorization": f"Bearer {TOKEN}"}
STORE = os.environ.get("CP_STORE", "/data/calendar_plus.json")

try:
    with open("/data/options.json") as f:
        OPTS = json.load(f)
except Exception:  # noqa: BLE001
    OPTS = {}
LOOKAHEAD = int(OPTS.get("lookahead_days") or 365)
UPCOMING = int(OPTS.get("upcoming_count") or 10)
EVERY = max(1, int(OPTS.get("refresh_minutes") or 5)) * 60

KINDS = {"birthday": "Birthday (how old they are turning)", "anniversary": "Anniversary (how many years)", "plain": "Just add days until and a sentence"}
state = {"tz": "UTC", "last": "", "errors": {}}
_lock = asyncio.Lock()


def load():
    try:
        with open(STORE) as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def save(d):
    tmp = STORE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f, indent=1)
    os.replace(tmp, STORE)


async def ha(method, path, body=None):
    async with ClientSession(timeout=ClientTimeout(total=30)) as s:
        async with s.request(method, HA + path, headers=AUTH, json=body) as r:
            try:
                data = await r.json(content_type=None)
            except Exception:  # noqa: BLE001
                data = None
            return r.status, data


def today():
    return dt.datetime.now(ZoneInfo(state["tz"])).date()


# ---------- names, years and wording ----------
SUFFIX = re.compile(r"\s*(?:['’]s?\s+)?(?:\d{1,3}(?:st|nd|rd|th)\s+)?(?:birthday|bday|b-day|anniversary)\b.*$", re.I)
PREFIX = re.compile(r"^\s*(?:birthday|bday|anniversary)\s*[:\-–]\s*", re.I)
YEAR = re.compile(r"\b(19\d\d|20\d\d)\b")
AGE_IN_TEXT = re.compile(r"\b(?:turns?|turning|age)\s+(\d{1,3})\b|\b(\d{1,3})(?:st|nd|rd|th)\s+(?:birthday|bday)", re.I)


def person_of(message):
    """'Sam’s Birthday' -> 'Sam'."""
    m = PREFIX.sub("", str(message or ""))
    m = SUFFIX.sub("", m).strip(" -–:")
    return m or str(message or "").strip()


def key(name):
    return re.sub(r"[^a-z0-9]+", " ", str(name).lower().replace("’", "'")).strip()


def parse_born(v):
    """'1995' or '1995-06-14' -> (year, month|None, day|None) or None."""
    v = str(v or "").strip()
    m = re.match(r"^(\d{4})(?:-(\d{1,2})-(\d{1,2}))?$", v)
    if not m:
        return None
    return int(m.group(1)), int(m.group(2)) if m.group(2) else None, int(m.group(3)) if m.group(3) else None


def when_words(days, date):
    if days == 0:
        return "today"
    if days == 1:
        return "tomorrow"
    if days < 7:
        return "on " + date.strftime("%A")
    return "on " + date.strftime("%B ") + str(date.day)


def plural(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")


def enrich(kind, people, ev, now):
    """One calendar event in, the same event with the extras out."""
    s = ev.get("start") or {}
    all_day = "date" in s
    raw = s.get("date") or s.get("dateTime") or ""
    try:
        if all_day:
            start = dt.date.fromisoformat(raw)
            start_dt = None
        else:
            start_dt = dt.datetime.fromisoformat(raw.replace("Z", "+00:00"))
            if start_dt.tzinfo is None:
                start_dt = start_dt.replace(tzinfo=ZoneInfo(state["tz"]))
            start_dt = start_dt.astimezone(ZoneInfo(state["tz"]))
            start = start_dt.date()
    except Exception:  # noqa: BLE001
        return None
    e = ev.get("end") or {}
    msg = str(ev.get("summary") or "")
    desc = str(ev.get("description") or "")
    days = (start - now).days
    out = {"message": msg, "date": start.isoformat(), "all_day": all_day, "days_until": days,
           "start": raw, "end": e.get("date") or e.get("dateTime") or "", "weekday": start.strftime("%A"),
           "location": ev.get("location") or "", "description": desc}
    if start_dt:
        out["time"] = start_dt.strftime("%H:%M")
    when = when_words(days, start)
    if kind == "plain":
        out["text"] = f"{msg} {when}"
        return out
    name = person_of(msg)
    out["person"] = name
    p = people.get(key(name)) or {}
    if p.get("note"):
        out["note"] = p["note"]
    born = parse_born(p.get("born"))
    source = "list" if born else ""
    if not born:  # a year written in the event itself, like "Sam (1995)"
        for text in (msg, desc):
            m = YEAR.search(text)
            if m:
                born = (int(m.group(1)), None, None)
                source = "event"
                break
    if kind == "birthday":
        age = None
        if born:
            age = start.year - born[0]
        else:
            for text in (msg, desc):
                m = AGE_IN_TEXT.search(text)
                if m:
                    age = int(m.group(1) or m.group(2))
                    source = "event"
                    break
        if age is not None and age >= 0:
            out["turning_age"] = age
            out["current_age"] = age if days <= 0 else age - 1
            out["age_source"] = source
            if born and born[1] and born[2]:
                out["born"] = f"{born[0]:04d}-{born[1]:02d}-{born[2]:02d}"
            elif born:
                out["born"] = str(born[0])
            out["text"] = f"{name} turns {age} {when}" if days >= 0 else f"{name} turned {age}"
        else:
            out["text"] = f"{name}'s birthday {when}"
            out["needs_year"] = True
    else:
        if born:
            years = start.year - born[0]
            out["years"] = years
            out["text"] = f"{name}: {plural(years, 'year')} {when}" if years > 0 else f"{name} {when}"
        else:
            out["text"] = f"{name} {when}"
            out["needs_year"] = True
    return out


async def events_of(entity):
    now = today()
    a = now.isoformat() + "T00:00:00"
    b = (now + dt.timedelta(days=LOOKAHEAD)).isoformat() + "T23:59:59"
    tz = ZoneInfo(state["tz"])
    a = dt.datetime.fromisoformat(a).replace(tzinfo=tz).isoformat()
    b = dt.datetime.fromisoformat(b).replace(tzinfo=tz).isoformat()
    st, d = await ha("GET", f"/calendars/{entity}?start={a.replace('+', '%2B')}&end={b.replace('+', '%2B')}")
    if st != 200 or not isinstance(d, list):
        raise RuntimeError(f"Home Assistant answered {st} for {entity}")
    return d


def people_map(cfg):
    return {key(p.get("name", "")): p for p in cfg.get("people", []) if p.get("name")}


async def build(entity, cfg):
    kind = cfg.get("kind") or "plain"
    people = people_map(cfg)
    now = today()
    out = []
    for ev in await events_of(entity):
        r = enrich(kind, people, ev, now)
        if r:
            out.append(r)
    out.sort(key=lambda x: (x["date"], x.get("time", "")))
    return out


def slug_of(entity):
    return entity.split(".", 1)[1]


def sensor_id(entity):
    return "sensor.calendar_plus_" + slug_of(entity)


async def publish(entity, cfg, friendly):
    evs = await build(entity, cfg)
    upcoming = [e for e in evs if e["days_until"] >= 0]
    todays = [e for e in upcoming if e["days_until"] == 0]
    nxt = upcoming[0] if upcoming else None
    attrs = {"friendly_name": f"{friendly} Plus", "icon": "mdi:calendar-star", "calendar": entity, "kind": cfg.get("kind") or "plain",
             "today_count": len(todays), "today_text": ", ".join(e["text"] for e in todays),
             "upcoming": upcoming[:UPCOMING], "missing_years": sorted({e["person"] for e in upcoming if e.get("needs_year")})}
    if nxt:
        for k in ("message", "person", "date", "days_until", "all_day", "weekday", "text", "turning_age", "current_age", "years", "born", "note", "time", "location"):
            if k in nxt:
                attrs["next_" + k if k in ("date", "time") else k] = nxt[k]
    st, _ = await ha("POST", "/states/" + sensor_id(entity), {"state": (nxt["text"] if nxt else "No events")[:250], "attributes": attrs})
    if st not in (200, 201):
        raise RuntimeError(f"Could not write {sensor_id(entity)} (status {st})")
    return evs


async def refresh_all():
    async with _lock:
        cfg = load()
        st, states = await ha("GET", "/states")
        names = {s["entity_id"]: (s.get("attributes") or {}).get("friendly_name") or s["entity_id"] for s in states or [] if s["entity_id"].startswith("calendar.")}
        errs = {}
        for ent, c in (cfg.get("calendars") or {}).items():
            if not c.get("enabled"):
                continue
            try:
                await publish(ent, c, names.get(ent, ent))
            except Exception as e:  # noqa: BLE001
                log.warning("%s: %s", ent, e)
                errs[ent] = str(e)
        state["errors"] = errs
        state["last"] = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


async def loop():
    while True:
        try:
            await refresh_all()
        except Exception:  # noqa: BLE001
            log.exception("refresh failed")
        await asyncio.sleep(EVERY)


# ---------- web ----------
async def index(request):
    return web.FileResponse(os.path.join(os.path.dirname(os.path.abspath(__file__)), "index.html"))


async def get_state(request):
    cfg = load()
    st, states = await ha("GET", "/states")
    cals = [{"entity": s["entity_id"], "name": (s.get("attributes") or {}).get("friendly_name") or s["entity_id"],
             "message": (s.get("attributes") or {}).get("message") or ""} for s in states or [] if s["entity_id"].startswith("calendar.")]
    cals.sort(key=lambda c: c["name"].lower())
    saved = cfg.get("calendars") or {}
    for c in cals:
        c["cfg"] = saved.get(c["entity"]) or {"enabled": False, "kind": "plain", "people": []}
        c["sensor"] = sensor_id(c["entity"])
    return web.json_response({"calendars": cals, "kinds": KINDS, "last": state["last"], "errors": state["errors"], "tz": state["tz"]})


async def post_calendar(request):
    b = await request.json()
    ent = str(b.get("entity") or "")
    if not ent.startswith("calendar."):
        return web.json_response({"ok": False, "error": "Pick a calendar."})
    cfg = load()
    c = cfg.setdefault("calendars", {}).setdefault(ent, {"enabled": False, "kind": "plain", "people": []})
    if "enabled" in b:
        c["enabled"] = bool(b["enabled"])
    if b.get("kind") in KINDS:
        c["kind"] = b["kind"]
    if isinstance(b.get("people"), list):
        seen, ppl = set(), []
        for p in b["people"]:
            n = str(p.get("name") or "").strip()
            if not n or key(n) in seen:
                continue
            born = str(p.get("born") or "").strip()
            if born and not parse_born(born):
                return web.json_response({"ok": False, "error": f"“{born}” isn't a year or date. Use 1995 or 1995-06-14."})
            seen.add(key(n))
            ppl.append({"name": n, "born": born, "note": str(p.get("note") or "").strip()})
        c["people"] = ppl
    save(cfg)
    err = None
    if c.get("enabled"):
        try:
            await refresh_all()
            err = state["errors"].get(ent)
        except Exception as e:  # noqa: BLE001
            err = str(e)
    else:
        await ha("DELETE", "/states/" + sensor_id(ent))
    return web.json_response({"ok": not err, "error": err})


async def get_preview(request):
    ent = request.query.get("entity", "")
    c = (load().get("calendars") or {}).get(ent) or {"kind": request.query.get("kind", "plain"), "people": []}
    try:
        evs = [e for e in await build(ent, c) if e["days_until"] >= 0]
    except Exception as e:  # noqa: BLE001
        return web.json_response({"ok": False, "error": str(e)})
    names = []
    for e in evs:
        n = e.get("person")
        if n and n not in names:
            names.append(n)
    return web.json_response({"ok": True, "events": evs[:60], "names": names})


async def post_refresh(request):
    await refresh_all()
    return web.json_response({"ok": True, "last": state["last"], "errors": state["errors"]})


async def start(app):
    try:
        st, d = await ha("GET", "/config")
        if st == 200 and d.get("time_zone"):
            state["tz"] = d["time_zone"]
    except Exception:  # noqa: BLE001
        log.warning("could not read the Home Assistant time zone, using UTC")
    app["task"] = asyncio.create_task(loop())


def make_app():
    app = web.Application(client_max_size=1024 * 1024)
    app.router.add_get("/", index)
    app.router.add_get("/api/state", get_state)
    app.router.add_post("/api/calendar", post_calendar)
    app.router.add_get("/api/preview", get_preview)
    app.router.add_post("/api/refresh", post_refresh)
    app.on_startup.append(start)
    return app


if __name__ == "__main__":
    web.run_app(make_app(), host="0.0.0.0", port=8099, print=None)
