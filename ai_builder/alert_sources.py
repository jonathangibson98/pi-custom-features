"""Data sources for Alerts: named pieces of information that any alert can hand to the AI.

A source is one of: an entity (its state and some attributes), a template, upcoming calendar events, a weather forecast,
a to-do list, or a web page / JSON feed. Each one turns into (a) zero or more steps that fetch the data inside the alert's
Home Assistant automation and (b) one template line that says it in plain words. The automation then has a variable called
src_<name> that the AI prompt (or an exact-text message) can use.

Web pages cannot be fetched from inside an automation, so this add-on fetches them on a timer and keeps the text in a
sensor-like state (sensor.alert_src_<name>) that the automation reads.
"""
import asyncio
import html
import json
import logging
import re
import time
from datetime import datetime, timezone
from pathlib import Path

import aiohttp

log = logging.getLogger("ai_builder.alert_sources")

KINDS = ("entity", "template", "calendar", "weather", "todo", "web")
KIND_LABELS = {"entity": "A device or sensor", "template": "Something I work out (template)", "calendar": "Upcoming calendar events",
               "weather": "Weather forecast", "todo": "A to-do or shopping list", "web": "A web page or JSON feed"}
SRC_RE = re.compile(r"^src_[a-z0-9_]{1,40}$")
ENT_RE = re.compile(r"^[a-z_]+\.[a-z0-9_]+$")
ATTR_RE = re.compile(r"^[a-z][a-z0-9_]{0,39}$")
URL_RE = re.compile(r"^https?://[^\s]{4,490}$")
PATH_RE = re.compile(r"^[\w.\- ]{0,120}$")
MAX_PAGE = 300_000


def slug(s):
    return re.sub(r"[^a-z0-9]+", "_", str(s).lower()).strip("_")


def num(v, lo, hi, default):
    try:
        n = int(float(v))
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, n))


def walk(data, path):
    """Pick a part out of JSON with a dotted path like main.temp or items.0.title."""
    for tok in [t for t in path.split(".") if t != ""]:
        if isinstance(data, list):
            try:
                data = data[int(tok)]
            except (ValueError, IndexError):
                raise ValueError("There is no item %s in that list." % tok)
        elif isinstance(data, dict):
            if tok not in data:
                raise ValueError("There is no “%s” in that JSON." % tok)
            data = data[tok]
        else:
            raise ValueError("Can't go into “%s”: that part is just a value." % tok)
    return data


def to_text(body, ctype, path, limit):
    """Plain text out of whatever the site sent."""
    looks_json = "json" in ctype or body.lstrip()[:1] in ("{", "[")
    if path:
        try:
            parsed = json.loads(body)
        except ValueError:
            raise ValueError("That page isn't JSON, so the path can't be used. Clear the path box.")
        data = walk(parsed, path)
        out = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    elif looks_json:
        try:
            out = json.dumps(json.loads(body), ensure_ascii=False, separators=(",", ":"))
        except ValueError:
            out = body
    elif "html" in ctype or re.search(r"<html|<body|<!doctype", body[:2000], re.I):
        b = re.sub(r"(?is)<(script|style|noscript|svg|head)\b.*?</\1>", " ", body)
        b = re.sub(r"(?s)<!--.*?-->", " ", b)
        b = re.sub(r"(?s)<[^>]+>", " ", b)
        out = html.unescape(b)
    else:
        out = body
    return re.sub(r"[ \t\r\f\v]+", " ", re.sub(r"\n\s*\n+", "\n", out)).strip()[:limit]


class Sources:
    def __init__(self, data_dir, ha):
        self.file = Path(data_dir) / "alert_sources.json"
        self.ha = ha
        self.cache = {}   # web text kept in memory so it can be put back after Home Assistant restarts

    # ------------------------------------------------------------ storage
    def lib(self):
        try:
            d = json.loads(self.file.read_text())
            return d if isinstance(d, dict) else {}
        except (OSError, ValueError):
            return {}

    def save_lib(self, lib):
        tmp = self.file.with_name(self.file.name + ".tmp")
        tmp.write_text(json.dumps(lib, indent=2))
        tmp.replace(self.file)

    def restore(self, data):
        out = {}
        for k, v in (data or {}).items():
            s, err = self.clean(v, {}, out)
            if not err and s["id"] == k:
                out[k] = s
        self.save_lib(out)
        return len(out)

    # ------------------------------------------------------------ checking what the page sent
    def clean(self, b, old, lib=None):
        lib = self.lib() if lib is None else lib
        if not isinstance(b, dict):
            return None, "That data source is not valid."
        name = re.sub(r"\s+", " ", re.sub(r"[{}\n\r]", " ", str(b.get("name") or ""))).strip()[:60]
        if not name:
            return None, "Give the data source a name, like “Garage weather”."
        kind = b.get("kind")
        if kind not in KINDS:
            return None, "Pick what kind of data source this is."
        e = str(b.get("entity") or "").strip()
        out = {"name": name, "kind": kind, "entity": "", "attrs": [], "template": "", "days": 3, "forecast": "daily", "count": 5,
               "url": "", "path": "", "refresh": 30, "max": 1500}
        need = {"calendar": "calendar.", "weather": "weather.", "todo": "todo."}
        if kind in ("entity", "calendar", "weather", "todo"):
            if not ENT_RE.match(e) or (kind in need and not e.startswith(need[kind])):
                return None, "Pick %s." % {"entity": "the thing to read", "calendar": "a calendar", "weather": "a weather entity", "todo": "a to-do list"}[kind]
            out["entity"] = e
        if kind == "entity":
            raw = b.get("attrs") or []
            raw = re.split(r"[,\n]", raw) if isinstance(raw, str) else raw
            out["attrs"] = [a for a in (str(x).strip().lower().replace(" ", "_") for x in raw) if ATTR_RE.match(a)][:6]
        elif kind == "template":
            t = str(b.get("template") or "").replace("\r", "").strip()[:2000]
            if not t:
                return None, "Type the template."
            out["template"] = t
        elif kind == "calendar":
            out.update(days=num(b.get("days"), 1, 14, 3), count=num(b.get("count"), 1, 30, 10))
        elif kind == "weather":
            out.update(forecast=b.get("forecast") if b.get("forecast") in ("daily", "hourly", "twice_daily") else "daily", count=num(b.get("count"), 1, 24, 5))
        elif kind == "todo":
            out.update(count=num(b.get("count"), 1, 40, 15))
        else:
            url = str(b.get("url") or "").strip()
            path = str(b.get("path") or "").strip()
            if not URL_RE.match(url):
                return None, "Type the web address, starting with http:// or https://"
            if not PATH_RE.match(path):
                return None, "The path can only have letters, numbers, dots and dashes, like main.temp"
            out.update(url=url, path=path, refresh=num(b.get("refresh"), 5, 1440, 30), max=num(b.get("max"), 100, 4000, 1500))
        sid = str(old.get("id") or "")
        if not SRC_RE.match(sid):
            sid = ("src_" + slug(name))[:44].rstrip("_")
            base, n = sid, 2
            while sid in lib:
                sid, n = "%s_%d" % (base[:40], n), n + 1
        out["id"] = sid
        return out, None

    # ------------------------------------------------------------ what goes into the automation
    @staticmethod
    def var(s):
        return "r_" + s["id"]

    @staticmethod
    def web_entity(s):
        return "sensor.alert_" + s["id"]

    def steps(self, s):
        """Actions that fetch the data (only calendars, weather and to-do lists need any)."""
        k, e, v = s["kind"], s["entity"], self.var(s)
        if k == "calendar":
            return [{"alias": "Look up: " + s["name"], "action": "calendar.get_events", "target": {"entity_id": e},
                     "data": {"duration": {"days": s["days"]}}, "response_variable": v, "continue_on_error": True}]
        if k == "weather":
            return [{"alias": "Look up: " + s["name"], "action": "weather.get_forecasts", "target": {"entity_id": e},
                     "data": {"type": s["forecast"]}, "response_variable": v, "continue_on_error": True}]
        if k == "todo":
            return [{"alias": "Look up: " + s["name"], "action": "todo.get_items", "target": {"entity_id": e},
                     "data": {"status": "needs_action"}, "response_variable": v, "continue_on_error": True}]
        return []

    def line(self, s):
        """A template that says the data in plain words."""
        k, e, v = s["kind"], s["entity"], self.var(s)
        if k == "entity":
            t = "{{ states('%s') }}{%% set u = state_attr('%s', 'unit_of_measurement') %%}{{ (' ' ~ u) if u else '' }}" % (e, e)
            for a in s["attrs"]:
                t += ", %s: {{ state_attr('%s', '%s') }}" % (a.replace("_", " "), e, a)
            return t
        if k == "template":
            return s["template"]
        if k == "web":
            return "{{ state_attr('%s', 'text') or 'not available yet' }}" % self.web_entity(s)
        got = "(%s['%s'] if (%s is defined and %s and '%s' in %s) else {})" % (v, e, v, v, e, v)
        if k == "calendar":
            return ("{%% set ev = (%s).get('events') or [] %%}{%% for x in ev[:%d] %%}- {{ x.get('summary') }} ({{ x.get('start') }}"
                    "{{ (' to ' ~ x.get('end')) if x.get('end') else '' }}){{ (', at ' ~ x.get('location')) if x.get('location') else '' }}\n"
                    "{%% else %%}nothing in the next %d day%s{%% endfor %%}" % (got, s["count"], s["days"], "" if s["days"] == 1 else "s"))
        if k == "weather":
            cut = 16 if s["forecast"] == "hourly" else 10
            return ("Now: {{ states('%s') }}{%% if state_attr('%s', 'temperature') is not none %%}, {{ state_attr('%s', 'temperature') }}{{ state_attr('%s', 'temperature_unit') or '' }}{%% endif %%}\n"
                    "{%% for x in (%s).get('forecast') or [] %%}{%% if loop.index <= %d %%}{{ (x.get('datetime') or '')[:%d] }}: {{ x.get('condition') or '' }}"
                    "{%% if x.get('temperature') is not none %%}, {{ x.get('temperature') }}{%% endif %%}"
                    "{%% if x.get('templow') is not none %%} (low {{ x.get('templow') }}){%% endif %%}"
                    "{%% if x.get('precipitation_probability') is not none %%}, {{ x.get('precipitation_probability') }}%% chance of rain{%% endif %%}\n{%% endif %%}{%% endfor %%}"
                    % (e, e, e, e, got, s["count"], cut))
        return ("{%% set it = (%s).get('items') or [] %%}{%% for x in it[:%d] %%}- {{ x.get('summary') }}{{ (' (due ' ~ x.get('due') ~ ')') if x.get('due') else '' }}\n"
                "{%% else %%}nothing on the list{%% endfor %%}" % (got, s["count"]))

    # ------------------------------------------------------------ trying one out
    async def preview(self, app, s):
        """What the AI would see right now, as a plain text."""
        if s["kind"] == "web":
            text, err = await self.fetch_web(app, s)
            return (text or "(the page was empty)", "") if not err else ("", err)
        variables = {}
        for st in self.steps(s):
            dom, svc = st["action"].split(".")
            body = dict(st["data"], entity_id=s["entity"])
            code, res = await self.ha(app, "POST", "/services/%s/%s" % (dom, svc), body, params={"return_response": "1"}, timeout=30)
            if code != 200 or not isinstance(res, dict):
                msg = res.get("message") if isinstance(res, dict) else res
                return "", "Home Assistant said %s: %s" % (code, str(msg)[:300])
            variables[self.var(s)] = res.get("service_response") or {}
        code, text = await self.ha(app, "POST", "/template", {"template": self.line(s), "variables": variables}, raw=True, timeout=20)
        if code != 200:
            return "", "The template didn't work: " + str(text)[:300]
        return text.strip() or "(nothing)", ""

    # ------------------------------------------------------------ web pages
    async def fetch_web(self, app, s):
        try:
            async with app["http"].get(s["url"], timeout=aiohttp.ClientTimeout(total=15), max_redirects=5,
                                       headers={"User-Agent": "HomeAssistantHub-Alerts"}) as r:
                if r.status != 200:
                    return "", "The site answered %d." % r.status
                buf = b""
                async for chunk in r.content.iter_chunked(65536):
                    buf += chunk
                    if len(buf) > MAX_PAGE:
                        break
                body = buf.decode(r.charset or "utf-8", "replace")
                ctype = r.headers.get("Content-Type", "").lower()
        except asyncio.TimeoutError:
            return "", "The site took too long to answer."
        except aiohttp.ClientError as e:
            return "", "Couldn't reach the site: %s" % str(e)[:150]
        try:
            return to_text(body, ctype, s["path"], s["max"]), ""
        except ValueError as e:
            return "", str(e)

    async def publish(self, app, s):
        c = self.cache.get(s["id"]) or {}
        attrs = {"text": c.get("text", ""), "updated": c.get("iso", ""), "source_url": s["url"], "error": c.get("error", ""),
                 "friendly_name": "Alert data: " + s["name"]}
        await self.ha(app, "POST", "/states/" + self.web_entity(s), {"state": "error" if c.get("error") else "ok", "attributes": attrs}, raw=True, timeout=15)

    async def refresh(self, app, s):
        """Fetch a web source now and put it in Home Assistant."""
        text, err = await self.fetch_web(app, s)
        old = self.cache.get(s["id"]) or {}
        c = {"at": time.time(), "url": s["url"], "path": s["path"], "max": s["max"]}
        if err:
            c.update(text=old.get("text", ""), iso=old.get("iso", ""), error=err)
        else:
            c.update(text=text, iso=datetime.now(timezone.utc).isoformat(timespec="seconds"), error="")
        self.cache[s["id"]] = c
        await self.publish(app, s)
        return err

    async def forget(self, app, s):
        self.cache.pop(s["id"], None)
        if s["kind"] == "web":
            await self.ha(app, "DELETE", "/states/" + self.web_entity(s), raw=True, timeout=10)

    async def tick(self, app):
        now = time.time()
        live = {s["id"] for s in self.lib().values() if s["kind"] == "web"}
        for gone in [k for k in self.cache if k not in live]:
            self.cache.pop(gone, None)
        for s in self.lib().values():
            if s["kind"] != "web":
                continue
            c = self.cache.get(s["id"])
            every = 300 if (c or {}).get("error") else s["refresh"] * 60
            if not c or (c["url"], c["path"], c["max"]) != (s["url"], s["path"], s["max"]) or now - c["at"] >= every:
                await self.refresh(app, s)
            else:   # Home Assistant forgets states it did not make itself when it restarts
                code, _ = await self.ha(app, "GET", "/states/" + self.web_entity(s), raw=True, timeout=10)
                if code == 404:
                    await self.publish(app, s)

    async def loop(self, app):
        await asyncio.sleep(20)
        while True:
            try:
                await self.tick(app)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("Data sources: the refresh round failed")
            await asyncio.sleep(60)
