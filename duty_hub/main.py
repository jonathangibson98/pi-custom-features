"""Duty Hub: bills, money people owe you and money you owe, and other responsibilities, with reminders.

Flask web page through Home Assistant ingress, MQTT sensors, a daily reminder to a notify service and backups.
The rules live in engine.py; the page is index.html.
"""
import asyncio
import hashlib
import json
import os
import threading
import time
from datetime import datetime, time as dtime, timedelta
from zoneinfo import ZoneInfo

import requests
from flask import Flask, Response, jsonify, request, send_file

import addon_backup
import engine

try:
    import paho.mqtt.client as paho
except Exception:  # paho missing: MQTT is skipped, everything else still works
    paho = None

VERSION = "1.9.0"
TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
API = "http://supervisor/core/api"
SUPERVISOR = "http://supervisor"
HEADERS = {"Authorization": f"Bearer {TOKEN}"}

DATA_DIR = os.environ.get("DH_DATA_DIR", "/data")
HERE = os.path.dirname(os.path.abspath(__file__))
try:
    with open(os.path.join(DATA_DIR, "options.json")) as f:
        OPTS = json.load(f)
except (OSError, ValueError):
    OPTS = {}
STORE = os.path.join(DATA_DIR, "duty_hub.json")
# created before anything is read, so a queued restore is unpacked first
BACKUP = addon_backup.Backup("duty_hub", "Duty Hub", VERSION, [("data", DATA_DIR, "replace", [])], data_dir=DATA_DIR)

AVAIL = "duty_hub/status"
STATE_TOPIC = "duty_hub/state"
LISTS_TOPIC = "duty_hub/lists"  # what the dashboard card shows: bills due, need, want (no to-do lists needed)
CMD_TOPIC = "duty_hub/cmd"      # the card sends ticks and additions here
DEVICE = {"identifiers": ["duty_hub"], "name": "Duty Hub", "manufacturer": "jonathangibson98",
          "model": "Responsibilities", "sw_version": VERSION}
INGRESS_OK = {"172.30.32.2", "127.0.0.1", "::1"}

lock = threading.RLock()
app = Flask(__name__)
data = {"items": [], "buy": [], "todo": {}, "settings": dict(engine.DEFAULT_SETTINGS), "cal_done": {}, "cal_hidden": {}, "cal_amounts": {}}
cal = {"events": [], "t": 0.0, "error": "", "last": "", "busy": False}  # calendar events read from Home Assistant
_tz = {"zone": None, "t": 0.0}
mq = {"client": None, "ready": False, "last": None}
todo_st = {"bills": "", "need": "", "want": ""}  # what the last to-do sync said, shown in Settings
todo_tried = set()  # lists we already tried to create this run
card_st = {"file": False, "resource": "", "error": "", "restart": False}
wake = threading.Event()  # set to run the to-do sync right away
retry = {"at": 0.0}  # when a failed reminder may be tried again


def log(msg):
    print("[duty_hub] " + msg, flush=True)


# ------------------------------------------------------------------ storage
def load():
    try:
        with open(STORE, encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        d = {}
    items = d.get("items") if isinstance(d.get("items"), list) else []
    s = dict(engine.DEFAULT_SETTINGS)
    if isinstance(d.get("settings"), dict):
        s.update({k: v for k, v in d["settings"].items() if k in s})
    data["items"], data["settings"] = items, s
    data["buy"] = [b for b in d.get("buy", []) if isinstance(b, dict) and b.get("want") in engine.BUY_WHEN and b.get("name")] \
        if isinstance(d.get("buy"), list) else []
    for k in ("cal_done", "cal_hidden", "cal_amounts"):
        data[k] = d[k] if isinstance(d.get(k), dict) else {}
    td = d.get("todo") if isinstance(d.get("todo"), dict) else {}
    data["todo"] = {t: {"entity": str(v.get("entity", "")), "ids": {str(a): str(b) for a, b in (v.get("ids") or {}).items()}}
                    for t, v in td.items() if t in todo_st and isinstance(v, dict) and isinstance(v.get("ids") or {}, dict)}


def save():
    tmp = STORE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"version": 1, "items": data["items"], "buy": data["buy"], "settings": data["settings"],
                   "cal_done": data["cal_done"], "cal_hidden": data["cal_hidden"],
                   "cal_amounts": data["cal_amounts"], "todo": data["todo"]}, f, indent=1)
    os.replace(tmp, STORE)


def find(item_id):
    for i, it in enumerate(data["items"]):
        if it["id"] == item_id:
            return i, it
    return None, None


# ------------------------------------------------------------------ calendars
# Events from the calendar entities picked in Settings are shown as bills (or other responsibilities). They are
# read from Home Assistant, never changed there: paying one only marks it paid in Duty Hub.
def event_key(entity, raw, due):
    base = "|".join([entity, str(raw.get("uid") or ""), str(raw.get("recurrence_id") or ""), due, str(raw.get("summary") or "")])
    return hashlib.sha1(base.encode("utf-8")).hexdigest()[:16]


def parse_event(entity, name, raw, tzinfo):
    """One calendar event from Home Assistant as {key, title, due, amount, notes, calendar_name}, or None."""
    if not isinstance(raw, dict):
        return None
    st = raw.get("start")
    st = st.get("dateTime") or st.get("date") if isinstance(st, dict) else st
    if not st:
        return None
    try:
        if len(str(st)) <= 10:
            due = engine.parse_date(str(st)[:10])
        else:
            dt = datetime.fromisoformat(str(st).replace("Z", "+00:00"))
            due = (dt.astimezone(tzinfo) if dt.tzinfo else dt).date()
    except ValueError:
        return None
    title = str(raw.get("summary") or "").strip()[:120] or "(no title)"
    notes = str(raw.get("description") or "").strip()[:1000]
    return {"key": event_key(entity, raw, due.isoformat()), "title": title, "due": due.isoformat(), "notes": notes,
            "amount": engine.parse_amount(title, notes), "calendar_name": name, "entity": entity}


def fetch_calendar(entity, start, end):
    r = requests.get("%s/calendars/%s" % (API, entity), headers=HEADERS, params={"start": start, "end": end}, timeout=20)
    if r.status_code == 404:
        raise RuntimeError("Home Assistant has no %s" % entity)
    r.raise_for_status()
    return r.json()


def refresh_calendars():
    """Read the picked calendars. Never raises; a problem is kept in cal["error"] and shown in Settings."""
    if cal["busy"]:
        return
    cal["busy"] = True
    try:
        with lock:
            s = dict(data["settings"])
        zi = zone()
        t = local_now().date()
        start = datetime.combine(t - timedelta(days=s["cal_lookback"]), dtime.min, zi).isoformat()
        end = datetime.combine(t + timedelta(days=s["cal_ahead"] + 1), dtime.min, zi).isoformat()
        events, problems = [], []
        for c in s["calendars"]:
            try:
                for raw in fetch_calendar(c["entity"], start, end):
                    ev = parse_event(c["entity"], c["entity"].split(".", 1)[1].replace("_", " ").title(), raw, zi)
                    if ev:
                        ev["kind"] = c["kind"]
                        events.append(ev)
            except Exception as e:  # noqa: BLE001
                problems.append("%s: %s" % (c["entity"], str(e)[:90]))
        seen, uniq = set(), []
        for ev in events:  # the same event can come twice (a multi-day entry, or one calendar listed twice)
            if ev["key"] not in seen:
                seen.add(ev["key"])
                uniq.append(ev)
        with lock:
            cal["events"] = uniq
            cal["error"] = "; ".join(problems)
            cal["last"] = local_now().isoformat(timespec="seconds")
            cal["t"] = time.time()
            cutoff = (t - timedelta(days=s["cal_lookback"] + 120)).isoformat()  # forget old paid / hidden marks
            for k in ("cal_done", "cal_hidden", "cal_amounts"):
                data[k] = {key: v for key, v in data[k].items() if str(v.get("due", "9999") if isinstance(v, dict) else v) >= cutoff}
            save()
    finally:
        cal["busy"] = False
    publish_state()


def series_key(ev):
    return "s|%s|%s" % (ev["entity"], ev["title"].strip().lower())


def eff_amount(ev):
    """The amount to use for an event: set for just that date, else set for every event with its title on that
    calendar, else the one written in the event."""
    for k in ("e|" + ev["key"], series_key(ev)):
        if k in data["cal_amounts"]:
            return float(data["cal_amounts"][k]["amount"])
    return ev["amount"]


def calendar_items():
    out = []
    for ev in cal["events"]:
        if ev["key"] in data["cal_hidden"]:
            continue
        out.append(engine.calendar_item(dict(ev, amount=eff_amount(ev)), ev["kind"], data["cal_done"].get(ev["key"])))
    return out


def all_items(t=None):
    """Your own items plus the calendar ones."""
    return data["items"] + calendar_items()


def cal_event(item_id):
    key = item_id[4:]
    return next((e for e in cal["events"] if e["key"] == key), None)


def cal_action(item_id, what, body=None):
    """pay / reopen / hide for a calendar item."""
    with lock:
        ev = cal_event(item_id)
        if ev is None:
            return err("That event is no longer on the calendar", 404)
        if what == "pay":
            body = body or {}
            amt = body.get("amount")
            try:
                on = engine.parse_date(body.get("date")) if body.get("date") else today()
                amount = eff_amount(ev) if amt in (None, "") else engine.money(amt, "Payment")
            except ValueError as e:
                return err(str(e))
            if item_id[4:] in data["cal_done"]:
                return err("That one is already done")
            data["cal_done"][item_id[4:]] = {"date": on.isoformat(), "amount": amount, "due": ev["due"]}
        elif what == "reopen":
            if data["cal_done"].pop(item_id[4:], None) is None:
                return err("That one is not done")
        elif what == "hide":
            data["cal_hidden"][item_id[4:]] = ev["due"]
        elif what == "amount":
            body = body or {}
            if ev["kind"] != "bill":
                return err("Only bills have an amount")
            key = ("e|" + ev["key"]) if body.get("only_this") else series_key(ev)
            raw = body.get("amount")
            if raw in (None, ""):
                data["cal_amounts"].pop(key, None)
            else:
                try:
                    amount = engine.money(raw, "Amount")
                except ValueError as e:
                    return err(str(e))
                if key not in data["cal_amounts"] and len(data["cal_amounts"]) >= 500:
                    return err("That is the most amounts this add-on keeps (500)")
                data["cal_amounts"][key] = {"amount": amount, "due": ev["due"]} if body.get("only_this") else {"amount": amount}
        changed()
    return jsonify({"ok": True})


# ------------------------------------------------------------------ time
def zone():
    """Home Assistant's time zone (looked up hourly), else the add-on's own."""
    now = time.time()
    if _tz["zone"] is None or now - _tz["t"] > 3600:
        name = ""
        try:
            name = requests.get(API + "/config", headers=HEADERS, timeout=5).json().get("time_zone", "")
        except Exception:  # noqa: BLE001
            pass
        try:
            _tz["zone"] = ZoneInfo(name or os.environ.get("TZ") or "UTC")
        except Exception:  # noqa: BLE001
            _tz["zone"] = ZoneInfo("UTC")
        _tz["t"] = now
    return _tz["zone"]


def local_now():
    return datetime.now(zone())


def today():
    return local_now().date()


# ------------------------------------------------------------------ people for the "who owes" dropdown
_people = {"t": 0.0, "names": []}


def people_names(states):
    """Everyone in the Personalized Info sensor (found by its attributes, whatever it is called; pets left out),
    or Home Assistant's People when there is no such sensor."""
    for s in states:
        a = s.get("attributes") or {}
        if isinstance(a.get("everyone"), dict) and "everyone_text" in a:
            names = [str(p["name"])[:80] for p in a["everyone"].values()
                     if isinstance(p, dict) and p.get("name") and not (p.get("breed") or p.get("species"))]
            if names:
                return sorted(set(names), key=str.lower)
    return sorted((s.get("attributes") or {}).get("friendly_name") or s["entity_id"].split(".", 1)[1]
                  for s in states if str(s.get("entity_id", "")).startswith("person."))


def ha_people():
    """The names to pick from, asked at most every five minutes."""
    if time.time() - _people["t"] > 300:
        _people["t"] = time.time()
        try:
            r = requests.get(API + "/states", headers=HEADERS, timeout=8)
            r.raise_for_status()
            _people["names"] = people_names(r.json())
        except Exception:  # noqa: BLE001 - the dropdown still has Me and names already used
            pass
    return _people["names"]


# ------------------------------------------------------------------ state for the page and the sensors
def soon_days():
    return int(data["settings"].get("remind_days", 3))


def build_state():
    t = today()
    with lock:
        everything = all_items(t)
        items = [engine.view(i, t, soon_days()) for i in everything]
        summ = engine.summary(everything, t, soon_days())
        settings = dict(data["settings"])
        calendar = {"count": len(cal["events"]), "error": cal["error"], "last": cal["last"], "hidden": len(data["cal_hidden"])}
    settings.pop("last_digest", None)
    kinds = {k: {"label": v["label"], "money": v["money"], "person": v["person"], "debt": v["debt"], "sign": v["sign"]}
             for k, v in engine.KINDS.items()}
    return {"items": items, "buy": engine.buy_sort(data["buy"]), "summary": summ, "settings": settings, "kinds": kinds, "today": t.isoformat(),
            "version": VERSION, "people": ha_people(), "mqtt": mq["ready"], "calendar": calendar, "todo": dict(todo_st), "card": dict(card_st)}


def err(msg, code=400):
    return jsonify({"error": msg}), code


# ------------------------------------------------------------------ web
@app.before_request
def guard():
    """Your bills are private: only Home Assistant's ingress proxy may talk to the add-on."""
    if request.remote_addr not in INGRESS_OK and not os.environ.get("DH_DEV"):
        return Response("Forbidden: open this through Home Assistant", status=403)
    return None


@app.after_request
def nocache(resp):
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


@app.get("/")
def index():
    return send_file(os.path.join(HERE, "index.html"), mimetype="text/html")


@app.get("/api/state")
def api_state():
    return jsonify(build_state())


def changed():
    """After any change: save, update the sensors, and let the to-do lists catch up."""
    save()
    publish_state()
    wake.set()


@app.post("/api/items")
def api_add():
    raw = request.get_json(force=True, silent=True)
    try:
        with lock:
            if len(data["items"]) >= engine.MAX_ITEMS:
                raise ValueError("That is the most this add-on keeps (%d)" % engine.MAX_ITEMS)
            item = engine.clean_item(raw, None, local_now().isoformat(timespec="seconds"))
            data["items"].append(item)
            changed()
    except ValueError as e:
        return err(str(e))
    return jsonify({"ok": True, "id": item["id"]})


def find_buy(buy_id):
    for i, b in enumerate(data["buy"]):
        if b["id"] == buy_id:
            return i, b
    return None, None


@app.post("/api/buy")
def api_buy_add():
    raw = request.get_json(force=True, silent=True)
    try:
        with lock:
            if len(data["buy"]) >= engine.MAX_BUY:
                raise ValueError("That is the most this list keeps (%d)" % engine.MAX_BUY)
            b = engine.clean_buy(raw, None, local_now().isoformat(timespec="seconds"))
            data["buy"].append(b)
            changed()
    except ValueError as e:
        return err(str(e))
    return jsonify({"ok": True, "id": b["id"]})


@app.put("/api/buy/<buy_id>")
def api_buy_edit(buy_id):
    raw = request.get_json(force=True, silent=True)
    with lock:
        i, old = find_buy(buy_id)
        if old is None:
            return err("That one no longer exists", 404)
        try:
            data["buy"][i] = engine.clean_buy(raw, old, local_now().isoformat(timespec="seconds"))
        except ValueError as e:
            return err(str(e))
        changed()
    return jsonify({"ok": True})


@app.post("/api/buy/<buy_id>/got")
def api_buy_got(buy_id):
    """Tick an item off (bought) or put it back on the list."""
    raw = request.get_json(force=True, silent=True) or {}
    with lock:
        i, old = find_buy(buy_id)
        if old is None:
            return err("That one no longer exists", 404)
        data["buy"][i] = engine.clean_buy({"name": old["name"], "link": old["link"], "price": old["price"],
                                           "notes": old["notes"], "got": bool(raw.get("got", True))}, old,
                                          local_now().isoformat(timespec="seconds"))
        changed()
    return jsonify({"ok": True})


@app.delete("/api/buy/<buy_id>")
def api_buy_delete(buy_id):
    with lock:
        i, old = find_buy(buy_id)
        if old is None:
            return err("That one no longer exists", 404)
        del data["buy"][i]
        changed()
    return jsonify({"ok": True})


@app.post("/api/buy/clear_got")
def api_buy_clear():
    with lock:
        data["buy"] = [b for b in data["buy"] if not b["got"]]
        changed()
    return jsonify({"ok": True})


CAL_MSG = "That one comes from your calendar. Change it there."


@app.put("/api/items/<item_id>")
def api_edit(item_id):
    if item_id.startswith("cal:"):
        return err(CAL_MSG)
    raw = request.get_json(force=True, silent=True)
    with lock:
        i, old = find(item_id)
        if old is None:
            return err("That one no longer exists", 404)
        try:
            data["items"][i] = engine.clean_item(raw, old)
        except ValueError as e:
            return err(str(e))
        changed()
    return jsonify({"ok": True})


@app.delete("/api/items/<item_id>")
def api_delete(item_id):
    if item_id.startswith("cal:"):
        return err("Remove it from your calendar, or hide it.")
    with lock:
        i, old = find(item_id)
        if old is None:
            return err("That one no longer exists", 404)
        del data["items"][i]
        changed()
    return jsonify({"ok": True})


def act(item_id, fn):
    with lock:
        i, old = find(item_id)
        if old is None:
            return err("That one no longer exists", 404)
        try:
            data["items"][i] = fn(old)
        except ValueError as e:
            return err(str(e))
        changed()
    return jsonify({"ok": True})


@app.post("/api/items/<item_id>/pay")
def api_pay(item_id):
    body = request.get_json(force=True, silent=True) or {}
    if item_id.startswith("cal:"):
        return cal_action(item_id, "pay", body)
    try:
        on = engine.parse_date(body.get("date")) if body.get("date") else today()
    except ValueError as e:
        return err(str(e))
    return act(item_id, lambda it: engine.pay(it, body.get("amount"), on, body.get("note")))


@app.post("/api/settle")
def api_settle():
    """Pay off everything still open with one person, for one direction (I owe / owed to me), in one tap."""
    body = request.get_json(force=True, silent=True) or {}
    kind, person = body.get("kind"), str(body.get("person") or "").strip().lower()
    if kind not in ("i_owe", "owed_to_me") or not person:
        return err("Pick who to settle up with")
    who = str(body.get("who") or "").strip().lower()
    n = 0
    with lock:
        for i, it in enumerate(data["items"]):
            if it["kind"] == kind and str(it.get("who") or "").lower() == who and it.get("status") != "done" and it["person"].strip().lower() == person and engine.remaining(it) > 0:
                data["items"][i] = engine.pay(it, None, today(), "Settled up")
                n += 1
        if not n:
            return err("Nothing is open with them", 404)
        changed()
    return jsonify({"ok": True, "count": n})


@app.post("/api/items/<item_id>/skip")
def api_skip(item_id):
    if item_id.startswith("cal:"):
        return err(CAL_MSG)
    return act(item_id, lambda it: engine.skip(it, today()))


@app.post("/api/items/<item_id>/reopen")
def api_reopen(item_id):
    if item_id.startswith("cal:"):
        return cal_action(item_id, "reopen")
    return act(item_id, engine.reopen)


@app.post("/api/items/<item_id>/amount")
def api_cal_amount(item_id):
    if not item_id.startswith("cal:"):
        return err("Edit this one with its Edit button")
    return cal_action(item_id, "amount", request.get_json(force=True, silent=True))


@app.post("/api/items/<item_id>/hide")
def api_hide(item_id):
    if not item_id.startswith("cal:"):
        return err("Only calendar items can be hidden")
    return cal_action(item_id, "hide")


@app.post("/api/settings")
def api_settings():
    raw = request.get_json(force=True, silent=True)
    with lock:
        try:
            new = engine.clean_settings(raw, data["settings"])
        except ValueError as e:
            return err(str(e))
        cal_changed = any(new[k] != data["settings"][k] for k in ("calendars", "cal_lookback", "cal_ahead"))
        data["settings"] = new
        save()
    if cal_changed:
        threading.Thread(target=refresh_calendars, daemon=True).start()
    publish_state(force=True)
    todo_tried.clear()
    wake.set()
    return jsonify({"ok": True})


@app.post("/api/todo/create")
def api_todo_create():
    """Fill any empty to-do box with the default list name; the sync then makes the lists that do not exist yet."""
    with lock:
        s = dict(data["settings"])
        for k, v in engine.TODO_DEFAULTS.items():
            if not s.get(k):
                s[k] = v
        data["settings"] = s
        save()
    todo_tried.clear()
    wake.set()
    return jsonify({"ok": True, "settings": {k: s[k] for k in engine.TODO_KEYS}})


@app.post("/api/card/install")
def api_card_install():
    install_card()
    return jsonify(dict(card_st))


@app.get("/api/todo_entities")
def api_todo_entities():
    try:
        r = requests.get(API + "/states", headers=HEADERS, timeout=15)
        r.raise_for_status()
        lists = [{"entity_id": s["entity_id"], "name": (s.get("attributes") or {}).get("friendly_name", "")} for s in r.json()
                 if str(s.get("entity_id", "")).startswith("todo.")]
        return jsonify({"lists": sorted(lists, key=lambda x: x["entity_id"])})
    except Exception as e:  # noqa: BLE001
        return jsonify({"lists": [], "error": "Could not ask Home Assistant (%s)" % str(e)[:80]})


@app.get("/api/calendar_entities")
def api_calendar_entities():
    try:
        r = requests.get(API + "/calendars", headers=HEADERS, timeout=10)
        r.raise_for_status()
        return jsonify({"calendars": [{"entity_id": c["entity_id"], "name": c.get("name", "")} for c in r.json()]})
    except Exception as e:  # noqa: BLE001
        return jsonify({"calendars": [], "error": "Could not ask Home Assistant (%s)" % str(e)[:80]})


@app.post("/api/calendars/refresh")
def api_calendars_refresh():
    refresh_calendars()
    return jsonify({"ok": not cal["error"], "count": len(cal["events"]), "error": cal["error"]})


@app.post("/api/calendars/unhide")
def api_calendars_unhide():
    with lock:
        data["cal_hidden"] = {}
        changed()
    return jsonify({"ok": True})


# ------------------------------------------------------------------ reminders
def notify_services():
    r = requests.get(API + "/services", headers=HEADERS, timeout=10)
    r.raise_for_status()
    out = []
    for dom in r.json():
        if dom.get("domain") == "notify":
            out = sorted("notify." + k for k in (dom.get("services") or {}) if k != "send_message")
    return out


@app.get("/api/notify_services")
def api_notify_services():
    try:
        return jsonify({"services": notify_services()})
    except Exception as e:  # noqa: BLE001
        return jsonify({"services": [], "error": "Could not ask Home Assistant (%s)" % str(e)[:80]})


def send_notify(service, title, message):
    """(ok, problem). service looks like notify.mobile_app_your_phone."""
    if not service.startswith("notify."):
        return False, "Pick a notify service first"
    try:
        r = requests.post("%s/services/notify/%s" % (API, service.split(".", 1)[1]), headers=HEADERS,
                          json={"title": title, "message": message}, timeout=15)
    except requests.RequestException as e:
        return False, "Could not reach Home Assistant (%s)" % str(e)[:80]
    if r.status_code >= 400:
        return False, "Home Assistant said %d: %s" % (r.status_code, r.text[:120])
    return True, ""


@app.post("/api/test_notify")
def api_test_notify():
    svc = data["settings"].get("notify_service", "")
    ok, problem = send_notify(svc, "Duty Hub test", "If you can read this, reminders will reach you.")
    return jsonify({"ok": ok, "error": problem}) if ok else (jsonify({"ok": False, "error": problem}), 400)


def maybe_digest():
    """Once a day, at the chosen time, one message listing what is overdue, due today and coming up."""
    with lock:
        s = dict(data["settings"])
    if not s["notify_service"] or time.time() < retry["at"]:
        return
    now = local_now()
    day = now.date().isoformat()
    if s["last_digest"] == day or now.strftime("%H:%M") < s["notify_time"]:
        return
    with lock:
        rows = engine.digest(all_items(now.date()), now.date(), s)
    if not rows:
        return
    title, msg = engine.digest_text(rows, s["symbol"])
    ok, problem = send_notify(s["notify_service"], title, msg)
    if ok:
        with lock:
            data["settings"]["last_digest"] = day
            save()
        log("Reminder sent (%d item%s)" % (len(rows), "" if len(rows) == 1 else "s"))
    else:
        retry["at"] = time.time() + 300  # try again in five minutes, not every tick
        log("Reminder failed: " + problem)


# ------------------------------------------------------------------ MQTT sensors
# One entity does it all: its state is a short headline and its attributes carry everything else in plain words
# (see engine.friendly). These were separate entities before 1.3.0; their discovery messages are cleared on connect.
OLD_ENTITIES = [("sensor", k) for k in ("next_due", "due_soon", "overdue", "due_7d", "i_owe", "owed_to_me", "net_owed", "stuff_to_buy")] + [
    ("binary_sensor", "has_overdue")]


def mqtt_creds():
    host = (OPTS.get("mqtt_host") or "").strip()
    if host:
        return {"host": host, "port": int(OPTS.get("mqtt_port") or 1883),
                "username": (OPTS.get("mqtt_username") or "").strip() or None, "password": OPTS.get("mqtt_password") or None}
    r = requests.get(SUPERVISOR + "/services/mqtt", headers=HEADERS, timeout=10)
    r.raise_for_status()
    d = r.json()["data"]
    return {"host": d["host"], "port": int(d["port"]), "username": d.get("username"), "password": d.get("password"),
            "ssl": bool(d.get("ssl"))}


def publish_discovery():
    c = mq["client"]
    if not c or not mq["ready"]:
        return
    cfg = {"name": None, "unique_id": "duty_hub_overview", "default_entity_id": "sensor.duty_hub", "icon": "mdi:clipboard-check-outline",
           "state_topic": STATE_TOPIC, "value_template": "{{ value_json.state }}",
           "json_attributes_topic": STATE_TOPIC, "json_attributes_template": "{{ value_json.attributes | tojson }}",
           "availability_topic": AVAIL, "device": DEVICE}
    c.publish("homeassistant/sensor/duty_hub/overview/config", json.dumps(cfg), qos=1, retain=True)
    lists = {"name": "Lists", "unique_id": "duty_hub_lists", "default_entity_id": "sensor.duty_hub_lists", "icon": "mdi:format-list-checks",
             "state_topic": LISTS_TOPIC, "value_template": "{{ value_json.count }}",
             "json_attributes_topic": LISTS_TOPIC, "json_attributes_template": "{{ value_json | tojson }}",
             "availability_topic": AVAIL, "device": DEVICE}
    c.publish("homeassistant/sensor/duty_hub/lists/config", json.dumps(lists), qos=1, retain=True)
    for comp, key in OLD_ENTITIES:  # an empty retained message removes an entity Home Assistant already has
        c.publish("homeassistant/%s/duty_hub/%s/config" % (comp, key), "", qos=1, retain=True)


def publish_state(force=False):
    c = mq["client"]
    if not c or not mq["ready"]:
        return
    with lock:
        payload = json.dumps(engine.friendly(all_items(today()), today(), data["settings"], data["buy"]), sort_keys=True)
    if payload != mq["last"] or force:
        c.publish(STATE_TOPIC, payload, qos=1, retain=True)
        mq["last"] = payload
    publish_lists(force)


def lists_payload():
    """The three lists the card shows, straight from Duty Hub's own data (kept small: the first 40 of each)."""
    with lock:
        every, buy, st = all_items(today()), data["buy"], data["settings"]
        out = {k: [{"uid": d["id"], "summary": d["summary"], "description": d["description"]}
                   for d in engine.todo_desired(every, buy, st, today(), k)[:40]] for k in ("bills", "need", "want")}
    out["count"] = sum(len(v) for v in out.values())
    return out


def publish_lists(force=False):
    c = mq["client"]
    if not c or not mq["ready"]:
        return
    try:
        payload = json.dumps(lists_payload(), sort_keys=True)
    except Exception as e:  # noqa: BLE001
        log("Could not build the card lists: %s" % str(e)[:80])
        return
    if payload != mq.get("last_lists") or force:
        c.publish(LISTS_TOPIC, payload, qos=1, retain=True)
        mq["last_lists"] = payload


def handle_cmd(raw):
    """A tick or an addition from the dashboard card, sent over MQTT. Same effect as ticking in the add-on itself."""
    try:
        cmd = json.loads(raw)
        action, target = str(cmd.get("action", "")), str(cmd.get("list", ""))
        if target not in ("bills", "need", "want"):
            return
        if action == "tick":
            item_id = str(cmd.get("id", ""))[:80]
            if item_id:
                todo_tick(target, item_id)
        elif action == "add" and target != "bills":
            name = " ".join(str(cmd.get("name", "")).split())[:120]
            if not name:
                return
            with lock:
                if len(data["buy"]) >= engine.MAX_BUY:
                    return
                data["buy"].append(engine.clean_buy({"want": target, "name": name}, None, local_now().isoformat(timespec="seconds")))
        else:
            return
        with app.app_context():
            changed()
    except (ValueError, TypeError, KeyError):
        return
    except Exception as e:  # noqa: BLE001
        log("Card command failed: %s" % str(e)[:80])


def _on_message(client, userdata, msg):
    if msg.topic == CMD_TOPIC:
        handle_cmd(msg.payload.decode("utf-8", "ignore"))


def _on_connect(client, userdata, flags, rc, props=None):
    ok = getattr(rc, "is_failure", None)
    if (ok is not None and ok) or (ok is None and rc != 0):
        log("MQTT connect refused: %s" % rc)
        return
    mq["ready"] = True
    client.publish(AVAIL, "online", qos=1, retain=True)
    publish_discovery()
    client.subscribe(CMD_TOPIC, qos=1)
    publish_state(force=True)
    log("MQTT connected, sensors published")


def _on_disconnect(client, userdata, *args):
    mq["ready"] = False


def start_mqtt():
    if paho is None:
        log("MQTT library missing, skipping the sensors")
        return
    while True:
        try:
            creds = mqtt_creds()
            break
        except Exception as e:  # noqa: BLE001
            log("No MQTT broker found (%s). Install Mosquitto or fill in the MQTT options. Retrying in 30s." % str(e)[:80])
            time.sleep(30)
    try:
        c = paho.Client(paho.CallbackAPIVersion.VERSION2, client_id="duty_hub")
    except AttributeError:
        c = paho.Client(client_id="duty_hub")
    if creds.get("username"):
        c.username_pw_set(creds["username"], creds.get("password"))
    if creds.get("ssl"):
        c.tls_set()
    c.will_set(AVAIL, "offline", qos=1, retain=True)
    c.on_connect = _on_connect
    c.on_disconnect = _on_disconnect
    c.on_message = _on_message
    c.reconnect_delay_set(1, 60)
    mq["client"] = c
    c.connect_async(creds["host"], creds["port"], 60)
    c.loop_start()


# ------------------------------------------------------------------ dashboard card
# The add-on carries its own card (duty-hub-card.js). It is copied into Home Assistant's www folder and added as a
# dashboard resource, so `type: custom:duty-hub-card` works without any manual download.
CARD_FILE = "duty-hub-card.js"
CARD_URL = "/local/" + CARD_FILE
CARD_WWW = os.environ.get("DH_WWW_DIR", "/homeassistant/www")
WS_URL = "ws://supervisor/core/websocket"


async def _ha_ws(msg):
    import aiohttp
    async with aiohttp.ClientSession() as http:
        async with http.ws_connect(WS_URL, timeout=20) as ws:
            await ws.receive_json()
            await ws.send_json({"type": "auth", "access_token": TOKEN})
            if (await ws.receive_json()).get("type") != "auth_ok":
                raise RuntimeError("WebSocket sign-in failed")
            msg = dict(msg, id=1)
            await ws.send_json(msg)
            while True:
                r = await ws.receive_json()
                if r.get("id") == 1:
                    if not r.get("success"):
                        raise RuntimeError((r.get("error") or {}).get("message") or "Home Assistant said no")
                    return r.get("result")


def ha_ws(msg):
    return asyncio.run(_ha_ws(msg))


def install_card():
    """Copy the card to /local and make sure it is a dashboard resource. Never raises; the result is in card_st."""
    card_st.update(error="", restart=False)
    try:
        src = os.path.join(os.path.dirname(os.path.abspath(__file__)), CARD_FILE)
        if not os.path.isdir(os.path.dirname(CARD_WWW)):
            raise RuntimeError("Home Assistant's config folder is not available to this add-on")
        if not os.path.isdir(CARD_WWW):
            os.makedirs(CARD_WWW)
            card_st["restart"] = True  # Home Assistant only serves /local after a restart if www did not exist
        dst = os.path.join(CARD_WWW, CARD_FILE)
        want = open(src, "rb").read()
        try:
            same = open(dst, "rb").read() == want
        except OSError:
            same = False
        if not same:
            tmp = dst + ".tmp"
            with open(tmp, "wb") as f:
                f.write(want)
            os.replace(tmp, dst)
        card_st["file"] = True
        url = "%s?v=%s" % (CARD_URL, VERSION)
        try:
            res = ha_ws({"type": "lovelace/resources"}) or []
            mine = next((r for r in res if str(r.get("url", "")).split("?")[0] == CARD_URL), None)
            if mine is None:
                ha_ws({"type": "lovelace/resources/create", "res_type": "module", "url": url})
            elif mine.get("url") != url:
                ha_ws({"type": "lovelace/resources/update", "resource_id": mine["id"], "res_type": "module", "url": url})
            card_st["resource"] = url
        except Exception as e:  # noqa: BLE001 - e.g. dashboards in YAML mode
            card_st["resource"] = ""
            card_st["error"] = "The card file is in place, but it could not be added as a dashboard resource (%s). Add %s as a JavaScript module under Settings > Dashboards > Resources." % (str(e)[:80], url)
    except Exception as e:  # noqa: BLE001
        card_st["error"] = "Could not install the card: %s" % str(e)[:120]
    return card_st


# ------------------------------------------------------------------ Home Assistant to-do lists
# Up to three to-do lists (bills, things to need, things to want) are kept in step with Duty Hub, so the stock To-do
# list card (and Assist) can show them with tick boxes: tick a bill and it is paid, tick a buy item and you got it.
# Items typed into a need/want list in Home Assistant (or added by voice) are added to the buy list.
TODO_TARGETS = (("bills", "todo_bills"), ("need", "todo_need"), ("want", "todo_want"))


def ha_service(domain, service, body, response=False):
    r = requests.post("%s/services/%s/%s%s" % (API, domain, service, "?return_response" if response else ""),
                      headers=HEADERS, json=body, timeout=20)
    if r.status_code >= 400:
        raise RuntimeError("Home Assistant said %d (%s)" % (r.status_code, r.text[:100].replace("\n", " ")))
    return r.json() if r.content else {}


def entity_exists(entity):
    try:
        return requests.get("%s/states/%s" % (API, entity), headers=HEADERS, timeout=10).status_code != 404
    except requests.RequestException:
        return True  # cannot tell (Home Assistant is down or restarting), so do not try to create anything


def create_todo_list(entity):
    """Make a Local To-do list that becomes `entity` (todo.duty_hub_bills -> a list called Duty Hub Bills)."""
    name = engine.todo_list_name(entity)
    base = API + "/config/config_entries/flow"
    r = requests.post(base, headers=HEADERS, json={"handler": "local_todo", "show_advanced_options": False}, timeout=20)
    if r.status_code >= 400:
        raise RuntimeError("Could not make the list: Home Assistant's Local To-do is not available (%d)" % r.status_code)
    flow = r.json()
    if flow.get("type") != "form" or not flow.get("flow_id"):
        raise RuntimeError("Could not make the list: Local To-do answered something unexpected")
    r = requests.post("%s/%s" % (base, flow["flow_id"]), headers=HEADERS, json={"todo_list_name": name}, timeout=20)
    res = r.json() if r.content else {}
    if r.status_code >= 400 or res.get("type") != "create_entry":
        try:
            requests.delete("%s/%s" % (base, flow["flow_id"]), headers=HEADERS, timeout=10)
        except requests.RequestException:
            pass
        raise RuntimeError("Could not make the list: %s" % (res.get("reason") or res.get("errors") or res.get("message") or r.status_code))
    for _ in range(20):
        if entity_exists(entity):
            log("Made the to-do list %s" % entity)
            return
        time.sleep(0.5)
    raise RuntimeError("Made a list called %s but it did not show up as %s. Pick it in Settings." % (name, entity))


def todo_items(entity):
    got = (ha_service("todo", "get_items", {"entity_id": entity, "status": ["needs_action", "completed"]}, True)
           .get("service_response") or {}).get(entity)
    if got is None:
        raise RuntimeError("Home Assistant has no %s" % entity)
    return got.get("items") or []


def todo_tick(target, item_id):
    """The tick box was ticked in Home Assistant: pay the bill, or mark the buy item as got."""
    if target == "bills":
        if item_id.startswith("cal:"):
            with app.app_context():
                cal_action(item_id, "pay", {})
            return
        with lock:
            i, old = find(item_id)
            if old is not None:
                try:
                    data["items"][i] = engine.pay(old, None, today(), "Ticked in Home Assistant")
                except ValueError:
                    pass
    else:
        with lock:
            i, old = find_buy(item_id)
            if old is not None:
                data["buy"][i] = engine.clean_buy({"name": old["name"], "link": old["link"], "price": old["price"], "notes": old["notes"],
                                                  "got": True}, old, local_now().isoformat(timespec="seconds"))


def sync_todo_one(target, entity):
    st = data["todo"].setdefault(target, {"entity": entity, "ids": {}})
    if st["entity"] != entity:
        st.update(entity=entity, ids={})
    ids = st["ids"]
    try:
        ha = todo_items(entity)  # if this fails nothing below runs and nothing is changed
    except RuntimeError:
        if entity in todo_tried or entity_exists(entity):
            raise
        todo_tried.add(entity)
        todo_st[target] = "Creating the list…"
        create_todo_list(entity)
        ha = todo_items(entity)
    by_uid = {i["uid"]: i for i in ha}
    changes = 0
    # 1. things done in Home Assistant: ticked, or deleted
    for item_id, uid in list(ids.items()):
        hi = by_uid.get(uid)
        if hi is None:
            ids.pop(item_id)
            if target != "bills":  # deleting a buy item in the to-do list deletes it here too
                with lock:
                    i, old = find_buy(item_id)
                    if old is not None:
                        del data["buy"][i]
            changes += 1
        elif hi.get("status") == "completed":
            todo_tick(target, item_id)
            ha_service("todo", "remove_item", {"entity_id": entity, "item": [uid]})
            ids.pop(item_id)
            by_uid.pop(uid, None)
            changes += 1
    # 2. make the list match Duty Hub
    with lock:
        desired = engine.todo_desired(all_items(today()), data["buy"], data["settings"], today(), target)
    want = {d["id"]: d for d in desired}
    for item_id, uid in list(ids.items()):
        if item_id not in want:
            ha_service("todo", "remove_item", {"entity_id": entity, "item": [uid]})
            ids.pop(item_id)
            by_uid.pop(uid, None)
            changes += 1
            continue
        d, hi = want[item_id], by_uid[uid]
        if (hi.get("summary") != d["summary"] or (hi.get("description") or "") != d["description"]
                or (d["due"] and str(hi.get("due") or "")[:10] != d["due"])):
            body = {"entity_id": entity, "item": uid, "rename": d["summary"], "description": d["description"]}
            if d["due"]:
                body["due_date"] = d["due"]
            ha_service("todo", "update_item", body)
    added = []
    for d in desired:
        if d["id"] not in ids:
            body = {"entity_id": entity, "item": d["summary"], "description": d["description"]}
            if d["due"]:
                body["due_date"] = d["due"]
            ha_service("todo", "add_item", body)
            added.append(d)
    if added or target != "bills":
        now_in = todo_items(entity) if added else list(by_uid.values())  # by_uid no longer has what was just removed
        known = set(ids.values())
        loose = [i for i in now_in if i["uid"] not in known and i.get("status") != "completed"]
        for d in added:  # find what we just added by its name
            j = next((i for i in loose if i.get("summary") == d["summary"]), None)
            if j:
                ids[d["id"]] = j["uid"]
                loose.remove(j)
        # 3. typed into a need/want list in Home Assistant: add it to the buy list
        if target != "bills":
            for j in loose:
                try:
                    with lock:
                        if len(data["buy"]) >= engine.MAX_BUY:
                            break
                        link, rest = engine.split_link(j.get("description"))
                        b = engine.clean_buy({"want": target, "name": (j.get("summary") or "")[:120], "link": link, "notes": rest},
                                             None, local_now().isoformat(timespec="seconds"))
                        data["buy"].append(b)
                    ids[b["id"]] = j["uid"]
                    changes += 1
                except ValueError:
                    continue
    return changes


def sync_todo():
    """Run each configured to-do list. Never raises; a problem is shown in Settings."""
    changes = 0
    before = json.dumps(data["todo"], sort_keys=True)
    for target, key in TODO_TARGETS:
        with lock:
            entity = data["settings"].get(key, "")
        if not entity:
            todo_st[target] = ""
            continue
        try:
            n = sync_todo_one(target, entity)
            changes += n
            todo_st[target] = "In step (%s)" % datetime.now().strftime("%H:%M")
        except Exception as e:  # noqa: BLE001
            todo_st[target] = "Could not sync: %s" % str(e)[:120]
    if changes:
        save()
        publish_state()
    elif json.dumps(data["todo"], sort_keys=True) != before:
        save()  # remembers which Home Assistant item is which; only written when that changed
    return changes


# How often the background loop looks at things. Most ticks do nothing: the heavy work only runs when something changed.
TICK = 20  # seconds between looks
SYNC_EVERY = 300  # a full to-do sync at least this often, to catch edits that do not change the list's item count
SENSOR_EVERY = 60  # re-check the sensor at least this often (it changes at midnight too); edits republish it straight away
CAL_EVERY = 1200  # read the calendars this often (the Refresh button does it on demand)
loop_st = {"sync": 0.0, "sensor": 0.0, "day": "", "probe": {}}


def todo_probe(entity):
    """One tiny request: the to-do list's state (its open item count). None if Home Assistant can't say."""
    try:
        r = requests.get("%s/states/%s" % (API, entity), headers=HEADERS, timeout=8)
        return r.json().get("state") if r.status_code == 200 else None
    except Exception:  # noqa: BLE001
        return None


def todo_entities():
    with lock:
        return [data["settings"].get(k, "") for _, k in TODO_TARGETS if data["settings"].get(k, "")]


def sync_todo_if_needed(woke):
    """The full to-do sync reads every list item from Home Assistant, so only run it when it can matter:
    you changed something here, a list's open count changed (ticked, added or deleted there), the day rolled over,
    something failed last time, or it has been a few minutes."""
    ents = todo_entities()
    if not ents:
        sync_todo()  # clears the status lines
        loop_st["probe"] = {}
        return
    now = time.time()
    probes = {e: todo_probe(e) for e in ents}
    failed = any(v.startswith("Could not") for v in todo_st.values())
    due = (woke or probes != loop_st["probe"] or loop_st["day"] != today().isoformat()
           or now - loop_st["sync"] >= (60 if failed else SYNC_EVERY))
    if not due:
        return
    sync_todo()
    loop_st.update(sync=time.time(), day=today().isoformat(), probe={e: todo_probe(e) for e in ents})  # after, so our own changes don't count


def worker():
    """Every few seconds: look cheaply, and only do the heavy work (reading calendars and to-do lists, rebuilding the
    sensor) when something changed or it is due. Edits made here wake it at once."""
    while True:
        woke = wake.is_set()
        wake.clear()
        try:
            if data["settings"]["calendars"] and time.time() - cal["t"] > CAL_EVERY:
                refresh_calendars()
            if woke or time.time() - loop_st["sensor"] >= SENSOR_EVERY:
                publish_state()
                loop_st["sensor"] = time.time()
            maybe_digest()
            sync_todo_if_needed(woke)
        except Exception as e:  # noqa: BLE001
            log("Background job failed: %s" % e)
        wake.wait(TICK)


# ------------------------------------------------------------------ backups (shared module, see addon_backup.py)
@app.route("/backups", defaults={"sub": ""}, methods=["GET", "POST"])
@app.route("/backups/<path:sub>", methods=["GET", "POST"])
def backups(sub):
    st, ct, body, hdr = BACKUP.handle(request.method, sub, request.args, request.get_data(), request.remote_addr)
    return Response(body, status=st, content_type=ct, headers=hdr)


def start_card_install():
    time.sleep(8)  # let Home Assistant finish starting
    try:
        install_card()
    except Exception as e:  # noqa: BLE001
        log("Card install failed: %s" % e)


def main():
    os.makedirs(DATA_DIR, exist_ok=True)
    load()
    BACKUP.start()
    threading.Thread(target=start_mqtt, daemon=True).start()
    threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=start_card_install, daemon=True).start()
    log("Duty Hub %s started" % VERSION)
    app.run(host="0.0.0.0", port=8099, threaded=True)


if __name__ == "__main__":
    main()
