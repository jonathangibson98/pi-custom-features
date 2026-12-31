"""Alerts: AI-written phone notifications, each one its own Home Assistant automation.

An alert is "when THIS happens, have the AI write a short message about it and send it to THESE phones". The page keeps
the form state in /data/alerts.json and writes a plain automation to Home Assistant (id alert_<name>), so it still runs
when this add-on is stopped. Alerts can also be read out of an existing automation that has the same shape
(a "choose" with one AI Task + notify branch per trigger id), so those can be moved over.
"""
import asyncio
import copy
import json
import logging
import re
import time
from pathlib import Path

import yaml
from aiohttp import web

import alert_sources

log = logging.getLogger("ai_builder.alerts")

MARK = "Made by the Alerts page of Home Assistant Hub. Edit it there."
ID_RE = re.compile(r"^alert_[a-z0-9_]{1,54}$")
ENT_RE = re.compile(r"^[a-z_]+\.[a-z0-9_]+$")
NOTIFY_RE = re.compile(r"^notify\.[a-z0-9_]+$")
EVENT_RE = re.compile(r"^[\w.\-:]{1,80}$")
TRACKED = ("person.", "device_tracker.")
PICK_DOMAINS = ("person", "device_tracker", "zone", "sensor", "binary_sensor", "input_boolean", "input_select", "input_text",
                "input_number", "weather", "sun", "calendar", "lock", "cover", "light", "switch", "media_player", "climate",
                "alarm_control_panel", "vacuum", "todo", "timer", "counter", "event", "button", "input_button")
NO_TARGET = ("send_message", "persistent_notification")
# a plain-words line about whatever started the automation, for any kind of trigger
WHAT_HAPPENED = (
    "{% set p = trigger.platform | default('') if trigger is defined and trigger else '' %}"
    "{% if p in ['state', 'numeric_state'] and trigger.to_state %}{{ trigger.to_state.name }} changed from {{ trigger.from_state.state if trigger.from_state else 'unknown' }} "
    "to {{ trigger.to_state.state }}{{ (' ' ~ trigger.to_state.attributes.unit_of_measurement) if trigger.to_state.attributes.unit_of_measurement else '' }}"
    "{% elif p == 'zone' %}{{ trigger.to_state.name if trigger.to_state else trigger.entity_id }} {{ 'left' if trigger.event == 'leave' else 'arrived at' }} {{ trigger.zone.name }}"
    "{% elif p == 'event' %}the event {{ trigger.event.event_type }} fired{{ (' with ' ~ trigger.event.data) if trigger.event.data else '' }}"
    "{% elif p == 'calendar' %}the calendar event {{ trigger.calendar_event.summary }} is {{ 'starting' if trigger.event == 'start' else 'ending' }}"
    "{% elif p == 'time' %}it is {{ now().strftime('%-I:%M %p') }}"
    "{% elif p == 'sun' %}the {{ trigger.event }} just happened"
    "{% elif p | string in ['', 'None'] %}this was started by hand (a test){% else %}{{ trigger | string | truncate(300) }}{% endif %}")


def slug(s):
    return re.sub(r"[^a-z0-9]+", "_", str(s).lower()).strip("_")


def raw_text(s):
    """Text that must reach the AI as written, even if it contains braces."""
    s = str(s)
    return "{% raw %}" + s.replace("{% endraw %}", "") + "{% endraw %}" if re.search(r"[{}]", s) else s


def jstr(s):
    """A Jinja string literal."""
    return '"' + str(s).replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ").replace("\r", " ") + '"'


def num(v, lo, hi):
    try:
        return max(lo, min(hi, int(float(v or 0))))
    except (TypeError, ValueError):
        return 0


def hms(minutes):
    m = int(minutes)
    return "%s%02d:%02d:00" % ("-" if m < 0 else "", abs(m) // 60, abs(m) % 60)


def clean_state(v, n):
    return re.sub(r"[ \t]+\n", "\n", str(v or "").replace("\r", "")).strip()[:n]


class Alerts:
    def __init__(self, data_dir, ha, settings, backup_auto, add_history, ai_json=None):
        self.file = Path(data_dir) / "alerts.json"
        self.ha, self.settings, self.backup_auto, self.add_history, self.ai_json = ha, settings, backup_auto, add_history, ai_json
        self.src = alert_sources.Sources(data_dir, ha)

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

    def export(self):
        return dict(self.lib(), __sources=self.src.lib())

    def restore(self, data):
        """Put alerts from a backup back (they are written to Home Assistant again the next time each is saved)."""
        if not isinstance(data, dict):
            return 0
        data = dict(data)
        self.src.restore(data.pop("__sources", None))
        out = {}
        for k, v in data.items():
            a, err = self.clean(v, {})
            if not err and a["id"] == k:
                out[k] = a
        self.save_lib(out)
        return len(out)

    # ------------------------------------------------------------ checking what the page sent
    def clean_trigger(self, t):
        if not isinstance(t, dict):
            raise ValueError("A trigger is not valid.")
        kind = t.get("type")
        if kind == "event":
            ev = str(t.get("event_type") or "").strip()
            if not EVENT_RE.match(ev):
                raise ValueError("Type the event name for the event trigger (letters, numbers and _ only).")
            return {"type": "event", "event_type": ev}
        if kind == "zone":
            e, z = str(t.get("entity") or ""), str(t.get("zone") or "zone.home")
            if not (ENT_RE.match(e) and e.startswith(TRACKED) and ENT_RE.match(z) and z.startswith("zone.")):
                raise ValueError("Pick a person (or device tracker) and a zone for the zone trigger.")
            return {"type": "zone", "entity": e, "zone": z, "dir": "enter" if t.get("dir") == "enter" else "leave"}
        if kind == "state":
            e = str(t.get("entity") or "")
            if not ENT_RE.match(e):
                raise ValueError("Pick the thing to watch for the state trigger.")
            return {"type": "state", "entity": e, "to": str(t.get("to") or "").strip()[:80], "for": num(t.get("for"), 0, 86400)}
        if kind == "time":
            m = re.match(r"^(\d{1,2}):(\d{2})", str(t.get("at") or "").strip())
            if not (m and int(m.group(1)) < 24 and int(m.group(2)) < 60):
                raise ValueError("Pick a time of day for the time trigger.")
            return {"type": "time", "at": "%02d:%s" % (int(m.group(1)), m.group(2))}
        if kind == "numeric":
            e = str(t.get("entity") or "")
            if not ENT_RE.match(e):
                raise ValueError("Pick the sensor for the number trigger.")
            out = {"type": "numeric", "entity": e, "above": "", "below": "", "for": num(t.get("for"), 0, 86400)}
            for k in ("above", "below"):
                v = str(t.get(k) if t.get(k) is not None else "").strip()
                if v:
                    try:
                        out[k] = float(v)
                    except ValueError:
                        raise ValueError("Above and below have to be numbers.")
            if out["above"] == "" and out["below"] == "":
                raise ValueError("Say what the number has to go above or below.")
            return out
        if kind == "calendar":
            e = str(t.get("entity") or "")
            if not (ENT_RE.match(e) and e.startswith("calendar.")):
                raise ValueError("Pick a calendar.")
            return {"type": "calendar", "entity": e, "event": "end" if t.get("event") == "end" else "start", "offset": num(t.get("offset"), -1440, 1440)}
        if kind == "sun":
            return {"type": "sun", "event": "sunrise" if t.get("event") == "sunrise" else "sunset", "offset": num(t.get("offset"), -720, 720)}
        if kind == "template":
            v = str(t.get("template") or "").strip()[:600]
            if not v:
                raise ValueError("Type the template for the template trigger.")
            return {"type": "template", "template": v, "for": num(t.get("for"), 0, 86400)}
        if kind == "custom":
            try:
                d = yaml.safe_load(str(t.get("yaml") or ""))
            except yaml.YAMLError as e:
                raise ValueError("The custom trigger YAML has a problem: %s" % str(e)[:120])
            if isinstance(d, list) and len(d) == 1:
                d = d[0]
            if not (isinstance(d, dict) and ("trigger" in d or "platform" in d)):
                raise ValueError("A custom trigger needs a line like  trigger: state  (one trigger only).")
            d.pop("id", None)
            return {"type": "custom", "yaml": yaml.safe_dump(d, sort_keys=False, allow_unicode=True).strip()}
        raise ValueError("Pick what starts the alert.")

    def clean(self, b, old):
        """(alert, error)."""
        try:
            name = re.sub(r"\s+", " ", str(b.get("name") or "")).strip()[:80]
            if not name:
                return None, "Give the alert a name."
            trig = [self.clean_trigger(t) for t in (b.get("triggers") or [])][:12]
            if not trig:
                return None, "Add at least one thing that starts the alert."
            targets = [str(x) for x in (b.get("targets") or []) if NOTIFY_RE.match(str(x))][:12]
            speakers = [str(x) for x in (b.get("speakers") or []) if re.match(r"^media_player\.[a-z0-9_]+$", str(x))][:12]
            persistent = bool(b.get("persistent"))
            if not (targets or speakers or persistent):
                return None, "Pick where it goes: a phone, a speaker, or the Home Assistant notifications."
            mode = "text" if b.get("mode") == "text" else "ai"
            prompt = clean_state(b.get("prompt"), 4000)
            if not prompt:
                return None, "Type the message." if mode == "text" else "Tell the AI what to say."
            conds = []
            for c in (b.get("conditions") or [])[:8]:
                if not isinstance(c, dict):
                    continue
                if c.get("type") == "window":
                    aft, bef = [(re.match(r"^\d{1,2}:\d{2}", str(c.get(k) or "").strip()) or [""])[0] for k in ("after", "before")]
                    norm = lambda v: ("%02d:%s" % (int(v.split(":")[0]), v.split(":")[1])) if v else ""
                    if aft or bef:
                        conds.append({"type": "window", "after": norm(aft), "before": norm(bef)})
                elif c.get("type") == "days":
                    days = [d for d in ("mon", "tue", "wed", "thu", "fri", "sat", "sun") if d in (c.get("days") or [])]
                    if days:
                        conds.append({"type": "days", "days": days})
                elif c.get("type") == "state" and ENT_RE.match(str(c.get("entity") or "")) and str(c.get("is") or "").strip():
                    conds.append({"type": "state", "entity": str(c["entity"]), "is": str(c["is"]).strip()[:80], "not": c.get("not") in (True, "true", "1", 1, "yes")})
            live = []
            for x in (b.get("live") or [])[:10]:
                if not isinstance(x, dict):
                    continue
                kind, e, e2 = x.get("kind"), str(x.get("entity") or ""), str(x.get("entity2") or "")
                if kind == "distance" and ENT_RE.match(e) and ENT_RE.match(e2):
                    live.append({"kind": "distance", "label": re.sub(r"[{}\n]", " ", str(x.get("label") or "Distance apart"))[:40].strip() or "Distance apart",
                                 "entity": e, "entity2": e2})
                elif kind == "entity" and ENT_RE.match(e):
                    live.append({"kind": "entity", "label": re.sub(r"[{}\n]", " ", str(x.get("label") or e))[:40].strip() or e, "entity": e, "entity2": ""})
            known = self.src.lib()
            sources = [x for x in dict.fromkeys(b.get("sources") or []) if isinstance(x, str) and x in known][:8]
            try:
                mx = max(40, min(1900, int(float(b.get("max") or 256))))
                cd = max(0, min(1440, int(float(b.get("cooldown") or 0))))
            except (TypeError, ValueError):
                return None, "Length and pause have to be numbers."
            aid = str(old.get("id") or b.get("id") or "")
            if not ID_RE.match(aid):
                aid = ("alert_" + slug(name))[:60].rstrip("_")
                others = self.lib()
                base, n = aid, 2
                while aid in others:
                    aid, n = "%s_%d" % (base[:56], n), n + 1
            return {"id": aid, "name": name, "enabled": b.get("enabled") is not False, "triggers": trig, "targets": targets, "speakers": speakers, "persistent": persistent,
                    "mode": mode, "conditions": conds, "priority": "time-sensitive" if b.get("priority") == "time-sensitive" else "normal",
                    "title": re.sub(r"\s+", " ", str(b.get("title") or "")).strip()[:100] or name, "prompt": prompt,
                    "personality": str(b.get("personality") or "")[:40], "house": bool(b.get("house", True)), "live": live, "sources": sources,
                    "max": mx, "fallback": clean_state(b.get("fallback"), 300), "cooldown": cd}, None
        except ValueError as e:
            return None, str(e)

    # ------------------------------------------------------------ the automation
    @staticmethod
    def trigger_yaml(t):
        if t["type"] == "event":
            return {"trigger": "event", "event_type": t["event_type"]}
        if t["type"] == "zone":
            return {"trigger": "zone", "entity_id": t["entity"], "zone": t["zone"], "event": t["dir"]}
        if t["type"] == "state":
            d = {"trigger": "state", "entity_id": t["entity"]}
            if t["to"]:
                d["to"] = t["to"]
                d["not_from"] = ["unknown", "unavailable"]
            if t["for"]:
                d["for"] = {"seconds": t["for"]}
            return d
        if t["type"] == "time":
            return {"trigger": "time", "at": t["at"] + ":00"}
        if t["type"] == "numeric":
            d = {"trigger": "numeric_state", "entity_id": t["entity"]}
            for k in ("above", "below"):
                if t[k] != "":
                    d[k] = t[k]
            if t["for"]:
                d["for"] = {"seconds": t["for"]}
            return d
        if t["type"] == "calendar":
            d = {"trigger": "calendar", "entity_id": t["entity"], "event": t["event"]}
            if t["offset"]:
                d["offset"] = hms(t["offset"])
            return d
        if t["type"] == "sun":
            d = {"trigger": "sun", "event": t["event"]}
            if t["offset"]:
                d["offset"] = hms(t["offset"])
            return d
        if t["type"] == "template":
            d = {"trigger": "template", "value_template": t["template"]}
            if t["for"]:
                d["for"] = {"seconds": t["for"]}
            return d
        return yaml.safe_load(t["yaml"])

    @staticmethod
    def condition_yaml(c):
        if c["type"] == "window":
            d = {"condition": "time"}
            if c["after"]:
                d["after"] = c["after"] + ":00"
            if c["before"]:
                d["before"] = c["before"] + ":00"
            return d
        if c["type"] == "days":
            return {"condition": "time", "weekday": c["days"]}
        d = {"condition": "state", "entity_id": c["entity"], "state": c["is"]}
        return {"condition": "not", "conditions": [d]} if c["not"] else d

    def live_line(self, x, unit):
        if x["kind"] == "distance":
            return ("%s: {%% set d = distance('%s', '%s') %%}{{ 'unknown' if d is none else (d | round(1) ~ ' %s apart in a straight line (the drive is longer)') }}"
                    % (x["label"], x["entity"], x["entity2"], unit))
        e = x["entity"]
        extra = (", latitude {{ state_attr('%s', 'latitude') }}, longitude {{ state_attr('%s', 'longitude') }}" % (e, e)) if e.startswith(TRACKED) else ""
        return "%s: {{ states('%s') }}%s" % (x["label"], e, extra)

    def build(self, a, cfg, notify_services):
        st = self.settings()
        ai = st.get("ai_task_entity") or ""
        if a.get("mode") != "text" and not ai.startswith("ai_task."):
            raise ValueError("Pick an AI Task in the AI settings first.")
        unit = "miles" if (cfg.get("unit_system") or {}).get("length") == "mi" else "km"
        tz = cfg.get("time_zone") or "UTC"
        variables = {"current_time": "{{ now().strftime('%A, %B %-d %Y %-I:%M %p %Z') }}", "what_happened": WHAT_HAPPENED}
        title = a["title"]
        slib = self.src.lib()
        srcs = [slib[i] for i in a.get("sources") or [] if i in slib]
        src_steps = []
        for x in srcs:   # look the data up first, then turn each one into a variable called src_<name>
            src_steps += self.src.steps(x)
            src_steps.append({"alias": "Read: " + x["name"], "variables": {x["id"]: self.src.line(x)}, "continue_on_error": True})
        if a.get("mode") == "text":
            actions = [{"alias": "Gather the context", "variables": variables}, *src_steps, {"alias": "Write the message", "variables": {"msg": a["prompt"]}}]
        else:
            style = ""
            if a["personality"]:
                style = next((p["style"] for p in st.get("personalities") or [] if p["name"] == a["personality"]), "")
            parts = []
            ce = st.get("combined_info_entity") or ""
            if a["house"] and ENT_RE.match(ce):
                variables["combined_info"] = "{{ state_attr('%s', '%s') }}" % (ce, re.sub(r"[^\w]", "", st.get("combined_info_attribute") or "content") or "content")
            if a["house"] and (variables.get("combined_info") or st.get("household_context")):
                parts.append("Here is context about the household:")
                if st.get("household_context"):
                    parts.append(raw_text(clean_state(st["household_context"], 3000)))
                if "combined_info" in variables:
                    parts.append("{{ combined_info }}")
            parts += ["Current date and time: {{ current_time }}", "User timezone: " + tz,
                      'Use this to understand when "tonight", "this morning", "Friday" and so on refer to.', "",
                      "What just happened: {{ what_happened }}"]
            if a["live"]:
                parts += ["", "=== LIVE DATA ==="] + [self.live_line(x, unit) for x in a["live"]]
            if srcs:
                parts += ["", "=== INFORMATION ==="] + ["%s:\n{{ %s | default('not available', true) }}" % (x["name"], x["id"]) for x in srcs]
            if style:
                parts += ["", "Style: " + raw_text(clean_state(style, 2000))]
            parts += ["", "=== WHAT TO WRITE ===", a["prompt"], "",
                      "Write ONE short phone notification. Plain text only: no markdown, no quotes, no title. At most %d characters." % a["max"]]
            msg_tpl = ("{% set raw = ai.data if (ai is defined and ai is mapping and ai.data is defined) else '' %}\n"
                       "{% set t = raw | string | replace('\\n\\n', '. ') | replace('\\n', ' ') | replace('\\\\', '') | trim %}\n"
                       "{{ (t if t else " + jstr(a["fallback"] or a["title"]) + ")[:%d] }}" % a["max"])
            actions = [{"alias": "Gather the context", "variables": variables}, *src_steps,
                       {"alias": "Ask the AI to write it", "action": "ai_task.generate_data", "continue_on_error": True,
                        "data": {"task_name": a["name"], "entity_id": ai, "instructions": "\n".join(parts)}, "response_variable": "ai"},
                       {"alias": "Tidy the answer (or use the fallback)", "variables": {"msg": msg_tpl}}]
        svc = [t for t in a["targets"] if t in notify_services]
        ents = [t for t in a["targets"] if t not in notify_services]
        for t in svc:
            data = {"title": title, "message": "{{ msg }}"}
            if a.get("priority") == "time-sensitive" and t.startswith("notify.mobile_app_"):
                data["data"] = {"push": {"interruption-level": "time-sensitive"}, "ttl": 0, "priority": "high"}
            actions.append({"alias": "Send to " + t, "action": t, "continue_on_error": True, "data": data})
        if ents:
            actions.append({"alias": "Send to " + ", ".join(ents), "action": "notify.send_message", "continue_on_error": True,
                            "target": {"entity_id": ents}, "data": {"title": title, "message": "{{ msg }}"}})
        if a.get("speakers"):
            tts = st.get("tts_entity") or ""
            if not tts.startswith("tts."):
                raise ValueError("Pick a text-to-speech voice in AI settings to use speakers.")
            actions.append({"alias": "Say it out loud", "action": "tts.speak", "continue_on_error": True, "target": {"entity_id": tts},
                            "data": {"media_player_entity_id": a["speakers"], "message": "{{ msg }}"}})
        if a.get("persistent"):
            actions.append({"alias": "Add to Home Assistant notifications", "action": "persistent_notification.create", "continue_on_error": True,
                            "data": {"title": title, "message": "{{ msg }}"}})
        auto = {"alias": a["name"], "description": MARK, "triggers": [self.trigger_yaml(t) for t in a["triggers"]],
                "conditions": [self.condition_yaml(c) for c in a.get("conditions") or []],
                "actions": actions, "mode": "queued", "max": 5, "max_exceeded": "silent"}
        if a["cooldown"]:
            auto["conditions"].append({"condition": "template", "value_template":
                                       "{{ this.attributes.last_triggered is none or (now() - this.attributes.last_triggered).total_seconds() >= %d }}" % (a["cooldown"] * 60)})
        return auto

    # ------------------------------------------------------------ talking to Home Assistant
    async def ha_info(self, app):
        code, cfg = await self.ha(app, "GET", "/config", timeout=10)
        cfg = cfg if code == 200 and isinstance(cfg, dict) else {}
        code, svc = await self.ha(app, "GET", "/services", timeout=15)
        notify = set()
        for d in (svc if code == 200 and isinstance(svc, list) else []):
            if d.get("domain") == "notify":
                notify |= {"notify." + n for n in (d.get("services") or {}) if n not in NO_TARGET}
        return cfg, notify

    async def states(self, app):
        code, st = await self.ha(app, "GET", "/states", timeout=20)
        return st if code == 200 and isinstance(st, list) else []

    @staticmethod
    def entity_of(states, aid):
        return next((s for s in states if s["entity_id"].startswith("automation.") and str((s.get("attributes") or {}).get("id")) == aid), None)

    async def push(self, app, a):
        cfg, notify = await self.ha_info(app)
        auto = self.build(a, cfg, notify)
        code, text = await self.ha(app, "POST", "/config/automation/config/" + a["id"], auto, raw=True)
        if code != 200:
            return "Home Assistant said %s: %s" % (code, str(text)[:300])
        await self.ha(app, "POST", "/services/automation/reload", {}, raw=True)
        ent = self.entity_of(await self.states(app), a["id"])
        if ent:
            await self.ha(app, "POST", "/services/automation/turn_on" if a["enabled"] else "/services/automation/turn_off",
                          {"entity_id": ent["entity_id"]}, raw=True)
        return ""

    # ------------------------------------------------------------ reading an existing automation
    def read_trigger(self, t):
        """One trigger of an existing automation as a row for the page."""
        k = str(t.get("trigger") or t.get("platform") or "")
        if k == "event" and isinstance(t.get("event_type"), str):
            return {"type": "event", "event_type": t["event_type"]}
        if k in ("zone", "zone.left", "zone.entered", "zone.enters", "zone.leaves"):
            tgt = ((t.get("target") or {}).get("entity_id")) or t.get("entity_id")
            opts = t.get("options") or {}
            zone = opts.get("zone") or t.get("zone")
            tgt = tgt[0] if isinstance(tgt, list) and len(tgt) == 1 else tgt
            zone = zone[0] if isinstance(zone, list) and len(zone) == 1 else zone
            direction = "leave" if (k in ("zone.left", "zone.leaves") or t.get("event") == "leave") else "enter"
            if isinstance(tgt, str) and isinstance(zone, str) and tgt.startswith(TRACKED) and zone.startswith("zone."):
                return {"type": "zone", "entity": tgt, "zone": zone, "dir": direction}
        if k == "state" and isinstance(t.get("entity_id"), str) and not t.get("attribute") and not t.get("from") and not isinstance(t.get("to"), (list, dict)):
            f = t.get("for")
            sec = 0
            if isinstance(f, dict):
                sec = int(f.get("hours", 0)) * 3600 + int(f.get("minutes", 0)) * 60 + int(f.get("seconds", 0))
            elif isinstance(f, str) and re.match(r"^\d+:\d+:\d+$", f):
                h, m, s = (int(x) for x in f.split(":"))
                sec = h * 3600 + m * 60 + s
            return {"type": "state", "entity": t["entity_id"], "to": "" if t.get("to") is None else str(t["to"]), "for": sec}
        d = {x: y for x, y in t.items() if x != "id"}
        return {"type": "custom", "yaml": yaml.safe_dump(d, sort_keys=False, allow_unicode=True).strip()}

    @staticmethod
    def flat(seq):
        for x in seq if isinstance(seq, list) else []:
            if isinstance(x, dict) and "sequence" in x and len(x) <= 2 and not x.get("action"):
                yield from Alerts.flat(x["sequence"])
            else:
                yield x

    def draft(self, name, rows, steps, notes):
        """An alert from the AI Task and notify steps of one branch. None if it has neither."""
        ai = next((s for s in steps if isinstance(s, dict) and str(s.get("action") or s.get("service")) == "ai_task.generate_data"), None)
        if not ai:
            return None
        instr = str((ai.get("data") or {}).get("instructions") or "")
        targets, title = [], ""
        for s in steps:
            if not isinstance(s, dict):
                continue
            act = str(s.get("action") or s.get("service") or "")
            d = s.get("data") or {}
            if act == "notify.send_message":
                e = (s.get("target") or {}).get("entity_id") or d.get("entity_id")
                targets += [x for x in ([e] if isinstance(e, str) else e or []) if isinstance(x, str)]
            elif act.startswith("notify.") and act not in ("notify.persistent_notification", "notify.alexa_media"):
                targets.append(act)
            else:
                continue
            title = title or str(d.get("title") or "")
        # the header this page writes itself, and "LABEL: {{ states('x') }}" lines, move into their own fields
        instr = re.sub(r"\A.*?refers? to\.\s*", "", instr, flags=re.S) if re.search(r"refers? to\.", instr) and "{{ combined_info }}" in instr[:400] else instr
        live = []
        def grab(m):
            live.append({"kind": "entity", "label": m.group(1).replace("_", " ").title(), "entity": m.group(2), "entity2": ""})
            return ""
        instr = re.sub(r"^[ \t]*([A-Z][A-Z0-9_ ]{1,30}):\s*\{\{\s*states\(\s*['\"]([a-z_]+\.[a-z0-9_]+)['\"]\s*\)\s*\}\}[ \t]*\n?", grab, instr, flags=re.M)
        instr = re.sub(r"^[ \t]*=+\s*LIVE DATA\s*=+[ \t]*\n?", "", instr, flags=re.M)
        instr = re.sub(r"\n{3,}", "\n\n", instr).strip()
        tracked = [x for x in live if x["entity"].startswith(TRACKED)]
        if len(tracked) >= 2 and re.search(r"minutes|how far|distance|away", instr, re.I):
            live.append({"kind": "distance", "label": "Distance apart", "entity": tracked[0]["entity"], "entity2": tracked[1]["entity"]})
            notes.append("%s: added a real 'distance apart' to the live data (the old version only gave the AI each person's zone name, not where they are)." % name)
        m = re.search(r"(\d{2,4})\s*char", instr, re.I)
        return {"name": name, "enabled": True, "triggers": rows, "targets": list(dict.fromkeys(targets)), "title": title or name,
                "prompt": instr, "personality": "", "house": "{{ combined_info }}" in str((ai.get("data") or {}).get("instructions") or ""),
                "live": live, "max": int(m.group(1)) if m else 256, "fallback": "", "cooldown": 0}

    def read_automation(self, cfg):
        """(drafts, notes) from an automation config that has branches like  choose -> trigger id -> AI Task -> notify."""
        notes, drafts = [], []
        trigs = [t for t in (cfg.get("triggers") or cfg.get("trigger") or []) if isinstance(t, dict)]
        acts = list(self.flat(cfg.get("actions") or cfg.get("action") or []))
        ch = next((x for x in acts if isinstance(x, dict) and "choose" in x), None)
        if ch:
            for i, opt in enumerate(ch.get("choose") or []):
                ids = []
                for c in opt.get("conditions") or []:
                    if isinstance(c, dict) and c.get("condition") == "trigger":
                        ids += [str(x) for x in ([c.get("id")] if not isinstance(c.get("id"), list) else c.get("id"))]
                rows = [self.read_trigger(t) for t in trigs if str(t.get("id")) in ids] if ids else [self.read_trigger(t) for t in trigs]
                steps = list(self.flat(opt.get("sequence") or []))
                d = self.draft(str(opt.get("alias") or "Alert %d" % (i + 1)), rows, steps, notes)
                if d:
                    drafts.append(d)
                else:
                    notes.append("Skipped branch %d: it has no AI Task step." % (i + 1))
        else:
            d = self.draft(str(cfg.get("alias") or "Alert"), [self.read_trigger(t) for t in trigs], acts, notes)
            if d:
                drafts.append(d)
        for d in drafts:
            if not d["triggers"]:
                notes.append("%s has no trigger I could read. Add one." % d["name"])
            if not d["targets"]:
                notes.append("%s has no phone to send to. Pick one." % d["name"])
        return drafts, notes

    @staticmethod
    def names(states):
        return {s["entity_id"]: (s.get("attributes") or {}).get("friendly_name") or s["entity_id"] for s in states}

    @staticmethod
    def targets_for(states, notify, names):
        t = [{"id": n, "name": n.replace("notify.", "").replace("_", " ")} for n in sorted(notify) if n.startswith("notify.mobile_app_")]
        t += [{"id": s["entity_id"], "name": names[s["entity_id"]] + " (notify)"} for s in states if s["entity_id"].startswith("notify.") and s["entity_id"] not in notify]
        t += [{"id": n, "name": n.replace("notify.", "").replace("_", " ") + " (service)"} for n in sorted(notify) if not n.startswith("notify.mobile_app_")]
        return t

    # ------------------------------------------------------------ AI help building an alert
    def catalog(self, states, text):
        """The entities the AI may choose from: every person, zone, calendar and speaker, plus the ones that match the request."""
        names = self.names(states)
        words = set(re.findall(r"[a-z0-9]{3,}", text.lower()))
        keep, scored, rest = [], [], []
        for s in states:
            e = s["entity_id"]
            d = e.split(".")[0]
            if d not in PICK_DOMAINS:
                continue
            line = "%s | %s | %s" % (e, names[e], str(s.get("state"))[:30])
            if d in ("person", "zone", "calendar", "media_player", "sun"):
                keep.append(line)
                continue
            score = len(words & set(re.findall(r"[a-z0-9]{3,}", (e + " " + names[e]).lower())))
            (scored if score else rest).append((score, line))
        scored.sort(key=lambda x: -x[0])
        extra = [l for _, l in scored[:70]] + [l for _, l in rest[:15]]
        return keep[:80] + extra

    async def assist(self, app, req, feedback, current):
        st = self.settings()
        ai = st.get("ai_task_entity") or ""
        if not (self.ai_json and ai.startswith("ai_task.")):
            return {"ok": False, "error": "Pick an AI Task in the AI settings first."}
        states = await self.states(app)
        _cfg, notify = await self.ha_info(app)
        names = self.names(states)
        targets = self.targets_for(states, notify, names)
        ids = set(names)
        text = " ".join([req, feedback])
        cat = self.catalog(states, text)
        pers = [p["name"] for p in st.get("personalities") or [] if p["name"] != "Default"]
        slib = self.src.lib()
        prompt = (
            "You build Home Assistant phone alerts. An alert = when something happens (triggers), only if some limits hold (conditions), "
            "a short message is made (written by an AI each time, or exact text) and sent to phones, speakers or the Home Assistant notifications.\n\n"
            "TRIGGER types (use exactly these keys; times are HH:MM 24h; offsets are minutes, negative = before; \"for\" is seconds):\n"
            '{"type":"event","event_type":"name"}\n{"type":"zone","entity":"person.x","zone":"zone.home","dir":"leave" or "enter"}\n'
            '{"type":"state","entity":"id","to":"on","for":0}  (to = the state it becomes; empty = any change)\n'
            '{"type":"numeric","entity":"sensor.x","above":number or "","below":number or "","for":0}\n{"type":"time","at":"07:30"}\n'
            '{"type":"sun","event":"sunset" or "sunrise","offset":-30}\n{"type":"calendar","entity":"calendar.x","event":"start" or "end","offset":-30}\n'
            '{"type":"template","template":"{{ jinja that is true }}","for":0}\n\n'
            'CONDITIONS (all must hold): {"type":"window","after":"22:00","before":"06:00"} | {"type":"days","days":["mon","tue","wed","thu","fri","sat","sun"]} | '
            '{"type":"state","entity":"id","is":"home","not":false}\n\n'
            "Use ONLY entity ids from the lists below. If you can't find the right one, leave that field as an empty string and add a short sentence to \"needs\" "
            "(for example: \"Pick the garage door sensor\"). Never invent an id.\n"
            "The message writer is ALWAYS told what just happened (which sensor changed to what, who left which zone), so \"prompt\" only has to say how to write it "
            "(tone, length, what to mention). Write \"prompt\" as instructions to the writer, 1 to 4 sentences. With mode \"text\", \"prompt\" is the exact message instead "
            "(it may use {{ what_happened }} and {{ states('entity') }}). Use mode \"ai\" unless the user asks for an exact or fixed message.\n"
            "Reasonable defaults: sensors that flicker need \"for\" (door left open = 300 seconds); repeating things need \"cooldown\" minutes; "
            "\"max\" 256 for a phone; \"house\" true only if household context helps; \"priority\" \"time-sensitive\" only for things that matter right away.\n"
            "Where it goes: \"targets\" are notify ids from the phone list (pick the user's phone if they say me or my phone and there is one obvious phone; "
            "otherwise leave empty and add to needs), \"speakers\" are media_player ids (only if they ask to say it out loud), \"persistent\" true only if they ask for it in Home Assistant.\n\n"
            "PHONES / NOTIFY TARGETS (id | name):\n" + "\n".join("%s | %s" % (t["id"], t["name"]) for t in targets[:30]) +
            "\n\nENTITIES (id | name | current state):\n" + "\n".join(cat) +
            "\n\nDATA SOURCES (ready-made information the writer can be handed; id | name | kind). Put the ids that help into \"sources\". "
            "If the alert needs outside information that none of these covers (the weather, a calendar, a web page), do not invent an id: add a sentence to \"needs\" such as "
            "\"Make a weather data source on the Data sources page, then tick it here\". With mode \"text\" a source is used in the message as {{ src_id }}.\n"
            + ("\n".join("%s | %s | %s" % (x["id"], x["name"], alert_sources.KIND_LABELS[x["kind"]]) for x in list(slib.values())[:40]) or "(none made yet)") +
            "\n\nSTYLES available (optional \"personality\"): " + (", ".join(pers) or "none") + "\n\n"
            + ("CURRENT ALERT (change it as asked, keep everything else): " + json.dumps(current)[:6000] + "\nCHANGE REQUESTED: " + feedback if current else "WHAT THE USER WANTS: " + req) +
            "\n\nReply with ONLY JSON, no code fences: {\"name\":\"short name\",\"title\":\"notification title\",\"mode\":\"ai\",\"triggers\":[...],\"conditions\":[...],"
            "\"prompt\":\"...\",\"personality\":\"\",\"house\":false,\"live\":[{\"kind\":\"entity\",\"label\":\"...\",\"entity\":\"id\"}],\"sources\":[],"
            "\"targets\":[],\"speakers\":[],\"persistent\":false,\"priority\":\"normal\",\"max\":256,\"fallback\":\"\",\"cooldown\":0,"
            "\"notes\":\"one or two plain sentences on what you built\",\"needs\":[\"things the user still has to pick\"]}")
        j, err = await self.ai_json(app, ai, "Alert builder", prompt)
        if err:
            return {"ok": False, "error": err}
        return {"ok": True, "draft": self.tidy(j, ids, {t["id"] for t in targets}, {x for x in ids if x.startswith("media_player.")}, set(pers), bool(st.get("combined_info_entity") or st.get("household_context")), set(slib))}

    @staticmethod
    def tidy(j, ids, tids, sids, pers, house_ok, srcids=frozenset()):
        """What the AI suggested, made safe for the form. Anything it got wrong becomes empty and goes in 'needs'."""
        needs = [str(x)[:160] for x in (j.get("needs") or []) if isinstance(x, str)][:8]
        def ent(v, dom=None):
            v = str(v or "").strip()
            if v in ids and (not dom or v.startswith(dom)):
                return v
            if v:
                needs.append("%s is not an entity in your Home Assistant. Pick the right one." % v[:60])
            return ""
        def f(v):
            try:
                return float(v) if str(v).strip() != "" else ""
            except (TypeError, ValueError):
                return ""
        trig = []
        for t in (j.get("triggers") or [])[:12]:
            if not isinstance(t, dict):
                continue
            k = t.get("type")
            if k == "event":
                trig.append({"type": "event", "event_type": str(t.get("event_type") or "")[:80]})
            elif k == "zone":
                trig.append({"type": "zone", "entity": ent(t.get("entity")), "zone": ent(t.get("zone"), "zone.") or "zone.home", "dir": "enter" if t.get("dir") == "enter" else "leave"})
            elif k == "state":
                trig.append({"type": "state", "entity": ent(t.get("entity")), "to": str(t.get("to") if t.get("to") is not None else "")[:80], "for": num(t.get("for"), 0, 86400)})
            elif k == "numeric":
                trig.append({"type": "numeric", "entity": ent(t.get("entity")), "above": f(t.get("above")), "below": f(t.get("below")), "for": num(t.get("for"), 0, 86400)})
            elif k == "time":
                trig.append({"type": "time", "at": str(t.get("at") or "07:00")[:5]})
            elif k == "sun":
                trig.append({"type": "sun", "event": "sunrise" if t.get("event") == "sunrise" else "sunset", "offset": num(t.get("offset"), -720, 720)})
            elif k == "calendar":
                trig.append({"type": "calendar", "entity": ent(t.get("entity"), "calendar."), "event": "end" if t.get("event") == "end" else "start", "offset": num(t.get("offset"), -1440, 1440)})
            elif k == "template":
                trig.append({"type": "template", "template": str(t.get("template") or "")[:600], "for": num(t.get("for"), 0, 86400)})
        if not trig:
            trig = [{"type": "event", "event_type": ""}]
            needs.append("Pick what starts this alert.")
        conds = []
        for c in (j.get("conditions") or [])[:8]:
            if not isinstance(c, dict):
                continue
            if c.get("type") == "window":
                conds.append({"type": "window", "after": str(c.get("after") or "")[:5], "before": str(c.get("before") or "")[:5]})
            elif c.get("type") == "days":
                conds.append({"type": "days", "days": [d for d in (c.get("days") or []) if d in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")]})
            elif c.get("type") == "state":
                conds.append({"type": "state", "entity": ent(c.get("entity")), "is": str(c.get("is") or "")[:80], "not": "true" if c.get("not") in (True, "true") else ""})
        live = [{"kind": "distance" if x.get("kind") == "distance" else "entity", "label": str(x.get("label") or "")[:40], "entity": ent(x.get("entity")), "entity2": ent(x.get("entity2"))}
                for x in (j.get("live") or [])[:6] if isinstance(x, dict)]
        targets = [x for x in (j.get("targets") or []) if x in tids][:12]
        speakers = [x for x in (j.get("speakers") or []) if x in sids][:12]
        if not (targets or speakers or j.get("persistent")):
            needs.append("Pick where it goes (a phone, a speaker, or the Home Assistant notifications).")
        mode = "text" if j.get("mode") == "text" else "ai"
        return {"name": str(j.get("name") or "New alert")[:80], "enabled": True, "title": str(j.get("title") or "")[:100], "mode": mode, "triggers": trig,
                "conditions": conds, "prompt": str(j.get("prompt") or "")[:4000], "personality": j.get("personality") if j.get("personality") in pers else "",
                "house": bool(j.get("house")) and house_ok, "live": live,
                "sources": [x for x in dict.fromkeys(y for y in (j.get("sources") or []) if isinstance(y, str)) if x in srcids][:8], "targets": targets, "speakers": speakers, "persistent": bool(j.get("persistent")),
                "priority": "time-sensitive" if j.get("priority") == "time-sensitive" else "normal", "max": num(j.get("max") or 256, 40, 1900),
                "fallback": str(j.get("fallback") or "")[:300], "cooldown": num(j.get("cooldown"), 0, 1440),
                "notes": str(j.get("notes") or "")[:500], "needs": list(dict.fromkeys(needs))[:8]}

    # ------------------------------------------------------------ routes
    @staticmethod
    async def body(request):
        try:
            b = await request.json()
        except ValueError:
            raise web.HTTPBadRequest(text=json.dumps({"error": "bad json"}), content_type="application/json")
        return b if isinstance(b, dict) else {}

    async def r_list(self, request):
        states = await self.states(request.app)
        out = []
        for a in self.lib().values():
            e = self.entity_of(states, a["id"])
            out.append(dict(a, in_ha=bool(e), entity=e["entity_id"] if e else "", on=(e or {}).get("state") == "on",
                            last=(e or {}).get("attributes", {}).get("last_triggered") or ""))
        return web.json_response({"ok": True, "alerts": sorted(out, key=lambda x: x["name"].lower())})

    async def r_meta(self, request):
        app = request.app
        states = await self.states(app)
        _cfg, notify = await self.ha_info(app)
        st = self.settings()
        names = self.names(states)
        targets = self.targets_for(states, notify, names)
        return web.json_response({
            "ok": True, "targets": targets, "tts": str(st.get("tts_entity") or "").startswith("tts."),
            "speakers": [{"id": s["entity_id"], "name": names[s["entity_id"]]} for s in states if s["entity_id"].startswith("media_player.")],
            "personalities": [p["name"] for p in st.get("personalities") or []],
            "sources": [{"id": x["id"], "name": x["name"], "kind": x["kind"]} for x in sorted(self.src.lib().values(), key=lambda y: y["name"].lower())],
            "ai_task": st.get("ai_task_entity") or "", "house": bool(st.get("combined_info_entity") or st.get("household_context")),
            "entities": sorted({"%s|%s" % (s["entity_id"], names[s["entity_id"]]) for s in states if s["entity_id"].split(".")[0] in PICK_DOMAINS})})

    async def r_assist(self, request):
        b = await self.body(request)
        cur = b.get("current") if isinstance(b.get("current"), dict) else None
        req, fb = str(b.get("request") or "").strip()[:2000], str(b.get("feedback") or "").strip()[:1000]
        if not (req or (cur and fb)):
            return web.json_response({"ok": False, "error": "Say what you want the alert to do first."})
        return web.json_response(await self.assist(request.app, req, fb, cur))

    async def r_save(self, request):
        app = request.app
        b = await self.body(request)
        lib = self.lib()
        old = lib.get(str(b.get("id") or ""), {})
        a, err = self.clean(b, old)
        if err:
            return web.json_response({"ok": False, "error": err})
        try:
            problem = await self.push(app, a)
        except ValueError as e:
            problem = str(e)
        lib[a["id"]] = a
        self.save_lib(lib)
        if not old:
            self.add_history({"kind": "alert", "name": a["name"], "entity": "automation." + a["id"]})
        if problem:
            return web.json_response({"ok": False, "saved": True, "id": a["id"], "error": "Saved here, but not written to Home Assistant. " + problem})
        return web.json_response({"ok": True, "id": a["id"]})

    async def r_delete(self, request):
        app = request.app
        b = await self.body(request)
        aid = str(b.get("id") or "")
        lib = self.lib()
        if aid not in lib:
            return web.json_response({"ok": False, "error": "That alert is not here."})
        code, old = await self.ha(app, "GET", "/config/automation/config/" + aid, timeout=10)
        if code == 200 and isinstance(old, dict) and old.get("description") == MARK:
            self.backup_auto(aid, old)
            await self.ha(app, "DELETE", "/config/automation/config/" + aid, raw=True)
            await self.ha(app, "POST", "/services/automation/reload", {}, raw=True)
        lib.pop(aid)
        self.save_lib(lib)
        return web.json_response({"ok": True})

    async def r_toggle(self, request):
        app = request.app
        b = await self.body(request)
        aid, on = str(b.get("id") or ""), bool(b.get("enabled"))
        lib = self.lib()
        if aid not in lib:
            return web.json_response({"ok": False, "error": "That alert is not here."})
        lib[aid]["enabled"] = on
        self.save_lib(lib)
        ent = self.entity_of(await self.states(app), aid)
        if not ent:
            return web.json_response({"ok": False, "error": "It is not in Home Assistant yet. Open it and press Save."})
        await self.ha(app, "POST", "/services/automation/turn_on" if on else "/services/automation/turn_off", {"entity_id": ent["entity_id"]}, raw=True)
        return web.json_response({"ok": True})

    async def r_run(self, request):
        app = request.app
        b = await self.body(request)
        ent = self.entity_of(await self.states(app), str(b.get("id") or ""))
        if not ent:
            return web.json_response({"ok": False, "error": "It is not in Home Assistant yet. Open it and press Save."})
        code, text = await self.ha(app, "POST", "/services/automation/trigger", {"entity_id": ent["entity_id"], "skip_condition": True}, raw=True)
        return web.json_response({"ok": code == 200, "error": "" if code == 200 else str(text)[:300]})

    async def r_autos(self, request):
        states = await self.states(request.app)
        out = [{"id": str((s.get("attributes") or {}).get("id") or ""), "entity": s["entity_id"], "state": s.get("state"),
                "name": (s.get("attributes") or {}).get("friendly_name") or s["entity_id"]}
               for s in states if s["entity_id"].startswith("automation.") and (s.get("attributes") or {}).get("id")]
        mine = set(self.lib())
        return web.json_response({"ok": True, "automations": sorted((x for x in out if x["id"] not in mine), key=lambda x: x["name"].lower())})

    async def r_import(self, request):
        b = await self.body(request)
        aid = str(b.get("id") or "")
        if not re.match(r"^[\w\-]{1,80}$", aid):
            return web.json_response({"ok": False, "error": "Pick an automation."})
        code, cfg = await self.ha(request.app, "GET", "/config/automation/config/" + aid, timeout=15)
        if code != 200 or not isinstance(cfg, dict):
            return web.json_response({"ok": False, "error": "Could not read that automation from Home Assistant."})
        drafts, notes = self.read_automation(cfg)
        if not drafts:
            return web.json_response({"ok": False, "error": "I couldn't find an AI Task + notification in that automation. " + " ".join(notes)})
        return web.json_response({"ok": True, "name": str(cfg.get("alias") or aid), "drafts": drafts, "notes": notes})

    async def r_retire(self, request):
        app = request.app
        b = await self.body(request)
        aid = str(b.get("id") or "")
        if not re.match(r"^[\w\-]{1,80}$", aid) or aid in self.lib():
            return web.json_response({"ok": False, "error": "Pick the old automation."})
        code, old = await self.ha(app, "GET", "/config/automation/config/" + aid, timeout=15)
        ent = self.entity_of(await self.states(app), aid)
        if code != 200 or not isinstance(old, dict) or not ent:
            return web.json_response({"ok": False, "error": "Could not find that automation in Home Assistant."})
        self.backup_auto(aid, old)
        await self.ha(app, "POST", "/services/automation/turn_off", {"entity_id": ent["entity_id"]}, raw=True)
        return web.json_response({"ok": True, "entity": ent["entity_id"]})

    # ------------------------------------------------------------ data sources
    def used_by(self, sid):
        return sorted(a["name"] for a in self.lib().values() if sid in (a.get("sources") or []))

    async def r_sources(self, request):
        out = []
        for x in sorted(self.src.lib().values(), key=lambda y: y["name"].lower()):
            c = self.src.cache.get(x["id"]) or {}
            out.append(dict(x, used_by=self.used_by(x["id"]), kind_name=alert_sources.KIND_LABELS[x["kind"]], var=x["id"],
                            updated=c.get("iso", ""), error=c.get("error", ""), web_entity=self.src.web_entity(x) if x["kind"] == "web" else ""))
        return web.json_response({"ok": True, "sources": out, "kinds": [[k, alert_sources.KIND_LABELS[k]] for k in alert_sources.KINDS]})

    async def r_source_save(self, request):
        app = request.app
        b = await self.body(request)
        lib = self.src.lib()
        old = lib.get(str(b.get("id") or ""), {})
        s, err = self.src.clean(b, old, lib)
        if err:
            return web.json_response({"ok": False, "error": err})
        lib[s["id"]] = s
        self.src.save_lib(lib)
        warn = []
        if s["kind"] == "web":
            problem = await self.src.refresh(app, s)
            if problem:
                warn.append("Saved, but the first fetch failed: " + problem)
        elif old.get("kind") == "web":
            await self.src.forget(app, old)
        for a in self.lib().values():   # every alert that uses it has to be written to Home Assistant again
            if s["id"] not in (a.get("sources") or []):
                continue
            try:
                problem = await self.push(app, a)
            except ValueError as e:
                problem = str(e)
            if problem:
                warn.append("%s: %s" % (a["name"], problem))
        return web.json_response({"ok": True, "id": s["id"], "warnings": warn})

    async def r_source_delete(self, request):
        b = await self.body(request)
        sid = str(b.get("id") or "")
        lib = self.src.lib()
        if sid not in lib:
            return web.json_response({"ok": False, "error": "That data source is not here."})
        used = self.used_by(sid)
        if used:
            return web.json_response({"ok": False, "error": "These alerts still use it: %s. Untick it in each one and save them first." % ", ".join(used)})
        s = lib.pop(sid)
        self.src.save_lib(lib)
        await self.src.forget(request.app, s)
        return web.json_response({"ok": True})

    async def r_source_preview(self, request):
        b = await self.body(request)
        old = self.src.lib().get(str(b.get("id") or ""), {})
        s, err = self.src.clean(b, old)
        if err:
            return web.json_response({"ok": False, "error": err})
        text, err = await self.src.preview(request.app, s)
        return web.json_response({"ok": not err, "text": text, "error": err})

    async def start(self, app):
        """Run in the background: keeps web-page data sources fresh."""
        return asyncio.create_task(self.src.loop(app))

    def routes(self):
        return [web.get("/api/alerts", self.r_list), web.get("/api/alerts/meta", self.r_meta), web.post("/api/alerts/save", self.r_save), web.post("/api/alerts/assist", self.r_assist),
                web.post("/api/alerts/delete", self.r_delete), web.post("/api/alerts/toggle", self.r_toggle),
                web.post("/api/alerts/run", self.r_run), web.get("/api/alerts/automations", self.r_autos),
                web.post("/api/alerts/import", self.r_import), web.post("/api/alerts/retire", self.r_retire),
                web.get("/api/alerts/sources", self.r_sources), web.post("/api/alerts/sources/save", self.r_source_save),
                web.post("/api/alerts/sources/delete", self.r_source_delete), web.post("/api/alerts/sources/preview", self.r_source_preview)]
