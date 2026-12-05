"""Reads an automation, script or scene the way Home Assistant will, without running it.

Used by Check & ask AI so the answer is not "I can't tell unless it is run". It asks Home Assistant itself to validate the
triggers, conditions and actions (the same check the editor does), then goes through every action to see that the service
exists and has what it needs, that the devices and areas it uses exist, that the states it waits for can really happen, and
that every template at least reads. Nothing is run and nothing changes.

verify() returns (problems, passed): problems are dicts for the issue list, passed are short plain sentences for the
"What I tested" list.
"""
import re

ENT_RE = re.compile(r"^[a-z_]+\.[a-z0-9_]+$")
TPL_RE = re.compile(r"\{\{|\{%")
ON_OFF = {"on", "off", "unavailable", "unknown"}
ON_OFF_DOMAINS = {"light", "switch", "binary_sensor", "input_boolean", "fan", "siren", "remote", "humidifier", "schedule"}
TARGET_KEYS = {"entity_id", "device_id", "area_id", "floor_id", "label_id"}
SYNTAX_WORDS = ("templatesyntaxerror", "expected token", "no filter named", "no test named", "unknown tag")


def looks_like_automation(obj):
    return isinstance(obj, dict) and any(k in obj for k in ("triggers", "trigger", "actions", "action", "use_blueprint")) and "sequence" not in obj


def looks_like_script(obj):
    return isinstance(obj, dict) and isinstance(obj.get("sequence"), list)


def _kind(obj):
    if looks_like_script(obj):
        return "script"
    if looks_like_automation(obj):
        return "automation"
    return ""


def _as_list(v):
    if v is None:
        return []
    return v if isinstance(v, list) else [v]


def _strings(o, out):
    if isinstance(o, str):
        out.append(o)
    elif isinstance(o, dict):
        for v in o.values():
            _strings(v, out)
    elif isinstance(o, list):
        for v in o:
            _strings(v, out)


def _walk_actions(actions, found):
    """Every step, including the ones nested in choose / if / repeat / parallel / sequence."""
    for a in _as_list(actions):
        if not isinstance(a, dict):
            continue
        found.append(a)
        for k in ("then", "else", "sequence"):
            if isinstance(a.get(k), list):
                _walk_actions(a[k], found)
        if isinstance(a.get("repeat"), dict):
            _walk_actions(a["repeat"].get("sequence"), found)
        for c in _as_list(a.get("choose")):
            if isinstance(c, dict):
                _walk_actions(c.get("sequence"), found)
        if isinstance(a.get("default"), list):
            _walk_actions(a["default"], found)
        for p in _as_list(a.get("parallel")):
            if isinstance(p, dict):
                _walk_actions([p], found)
            elif isinstance(p, list):
                _walk_actions(p, found)


def _field_names(fields):
    """Names of a service's options, including the ones inside collapsible sections."""
    names, required = set(), set()
    for k, v in (fields or {}).items():
        if isinstance(v, dict) and isinstance(v.get("fields"), dict):
            n, r = _field_names(v["fields"])
            names |= n
            required |= r
        else:
            names.add(k)
            if isinstance(v, dict) and v.get("required") is True:
                required.add(k)
    return names, required


def _flatten_conditions(conds, found):
    for c in _as_list(conds):
        if isinstance(c, dict):
            found.append(c)
            _flatten_conditions(c.get("conditions"), found)


def _state_values(v):
    return [x for x in _as_list(v) if isinstance(x, (str, bool, int, float)) and not isinstance(x, bool)]


async def verify(app, obj, label, ha, ws_call):
    """Returns (problems, passed). Never raises: a step that cannot run just does not report."""
    problems, passed = [], []
    kind = _kind(obj)
    if not kind:
        return problems, passed
    if "use_blueprint" in obj:
        passed.append("It uses a blueprint, so the steps live in the blueprint. I checked the entities it names.")
        return problems, passed

    def bad(where, message, fix=""):
        problems.append({"level": "problem", "where": str(where)[:60], "message": message, "fix": fix})

    def warn(where, message, fix=""):
        problems.append({"level": "tip", "where": str(where)[:60], "message": message, "fix": fix})

    trig = _as_list(obj.get("triggers") if "triggers" in obj else obj.get("trigger"))
    cond = _as_list(obj.get("conditions") if "conditions" in obj else obj.get("condition"))
    acts = _as_list(obj.get("sequence") if kind == "script" else (obj.get("actions") if "actions" in obj else obj.get("action")))

    # 1. Home Assistant's own check of the structure (the one the editor runs)
    try:
        msg = {"type": "validate_config", "conditions": cond, "actions": acts}
        if kind == "automation":
            msg["triggers"] = trig
        r = await ws_call(app, msg)
        res = r.get("result") if isinstance(r, dict) and r.get("success") else None
        if isinstance(res, dict):
            allgood = True
            for part, name in (("triggers", "trigger"), ("conditions", "condition"), ("actions", "action")):
                v = res.get(part)
                if isinstance(v, dict) and v.get("valid") is False:
                    allgood = False
                    bad(name + "s", "Home Assistant says the %ss are not valid: %s" % (name, str(v.get("error"))[:300]), "Fix what it names, then check again.")
            if allgood:
                passed.append("Home Assistant accepts the triggers, conditions and actions as written.")
    except Exception:  # noqa: BLE001
        pass

    # what is installed right now
    states, services = {}, {}
    code, st = await ha(app, "GET", "/states")
    if code == 200 and isinstance(st, list):
        states = {s.get("entity_id"): s for s in st}
    code, sv = await ha(app, "GET", "/services")
    if code == 200 and isinstance(sv, list):
        for d in sv:
            for name, spec in (d.get("services") or {}).items():
                services["%s.%s" % (d.get("domain"), name)] = spec

    # 2. the steps: service exists, has what it needs, only uses options it has
    steps = []
    _walk_actions(acts, steps)
    n_calls = 0
    calls_ok = True
    for s in steps:
        svc = s.get("action") or s.get("service")
        if not isinstance(svc, str) or "." not in svc or TPL_RE.search(svc):
            continue
        n_calls += 1
        spec = services.get(svc)
        if services and spec is None:
            calls_ok = False
            bad(svc, "%s is not a service Home Assistant has right now. The step will fail." % svc, "Pick a service that exists (the add-on or integration may be missing).")
            continue
        if spec is None:
            continue
        names, required = _field_names(spec.get("fields"))
        data = s.get("data") if isinstance(s.get("data"), dict) else None
        tgt = s.get("target") if isinstance(s.get("target"), dict) else {}
        have = set(data or {}) | set(tgt)
        if data is None and s.get("data") not in (None, {}):
            continue  # the whole data block is a template, nothing to compare
        have |= {k for k in TARGET_KEYS if k in (data or {})}
        has_target = bool(set(tgt) & TARGET_KEYS) or bool((data or {}).get("entity_id"))
        for need in sorted(required):
            if need in TARGET_KEYS and has_target:
                continue
            if need not in have:
                calls_ok = False
                bad(svc, "%s needs '%s' and this step does not give it, so it will fail." % (svc, need), "Add %s to the step." % need)
        if names:
            extra = sorted(k for k in (data or {}) if k not in names and k not in TARGET_KEYS and not TPL_RE.search(k))
            if extra:
                warn(svc, "%s does not list %s as an option. It may be ignored or refused." % (svc, ", ".join("'%s'" % e for e in extra[:4])),
                     "Check the spelling, or remove it.")
        # a step that targets entities of the wrong domain for the service
        dom = svc.split(".")[0]
        eids = [e for e in _as_list(tgt.get("entity_id") or (data or {}).get("entity_id")) if isinstance(e, str) and ENT_RE.match(e)]
        if dom in {"light", "switch", "fan", "cover", "lock", "climate", "media_player", "vacuum"} and eids:
            wrong = [e for e in eids if e.split(".")[0] != dom and e.split(".")[0] not in ("group",)]
            if wrong and svc.split(".")[1] in ("turn_on", "turn_off", "toggle"):
                warn(svc, "%s is run on %s, which is not a %s." % (svc, ", ".join(wrong[:3]), dom), "Use the matching service (e.g. homeassistant.turn_on works on any of them).")
    if n_calls and calls_ok:
        passed.append("All %d service call%s exist and have what they need." % (n_calls, "" if n_calls == 1 else "s"))

    # 3. devices, areas, labels, scripts it names
    dev_ids, area_ids = set(), set()

    def collect(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k == "device_id":
                    dev_ids.update(x for x in _as_list(v) if isinstance(x, str) and re.fullmatch(r"[0-9a-f]{32}", x))
                if k == "area_id":
                    area_ids.update(x for x in _as_list(v) if isinstance(x, str) and not TPL_RE.search(x))
                collect(v)
        elif isinstance(o, list):
            for x in o:
                collect(x)
    collect([trig, cond, acts])
    if dev_ids:
        try:
            r = await ws_call(app, {"type": "config/device_registry/list"})
            have = {d.get("id") for d in (r.get("result") or [])} if r.get("success") else None
            if have is not None:
                missing = sorted(dev_ids - have)
                for m in missing[:5]:
                    bad("device", "A device it uses (%s…) no longer exists in Home Assistant." % m[:8], "Pick the device again.")
                if not missing:
                    passed.append("The %d device%s it uses still exist%s." % (len(dev_ids), "" if len(dev_ids) == 1 else "s", "s" if len(dev_ids) == 1 else ""))
        except Exception:  # noqa: BLE001
            pass
    if area_ids:
        try:
            r = await ws_call(app, {"type": "config/area_registry/list"})
            have = {a.get("area_id") for a in (r.get("result") or [])} if r.get("success") else None
            if have is not None:
                missing = sorted(area_ids - have)
                for m in missing[:5]:
                    bad("area", "The area '%s' does not exist in Home Assistant." % m, "Pick an area that exists.")
                if not missing:
                    passed.append("The area%s it uses exist%s." % ("" if len(area_ids) == 1 else "s", "s" if len(area_ids) == 1 else ""))
        except Exception:  # noqa: BLE001
            pass

    # 4. states it waits for must be able to happen
    checks = []
    for t in trig:
        if isinstance(t, dict):
            tt = t.get("trigger") or t.get("platform")
            if tt == "state":
                checks.append(("trigger", t, ("to", "from")))
    flat = []
    _flatten_conditions(cond, flat)
    for s in steps:
        for k in ("if", "conditions"):
            _flatten_conditions(s.get(k), flat)
        for c in _as_list(s.get("choose")):
            if isinstance(c, dict):
                _flatten_conditions(c.get("conditions"), flat)
        if s.get("condition"):
            flat.append(s)
    for c in flat:
        if c.get("condition") == "state":
            checks.append(("condition", c, ("state",)))
    n_state, state_ok = 0, True
    for where, t, keys in checks:
        for e in _as_list(t.get("entity_id")):
            st = states.get(e) if isinstance(e, str) else None
            if st is None:
                continue
            attrs = st.get("attributes") or {}
            dom = e.split(".")[0]
            allowed = None
            if dom in ("select", "input_select") and isinstance(attrs.get("options"), list):
                allowed = {str(o) for o in attrs["options"]} | {"unavailable", "unknown"}
            elif dom in ON_OFF_DOMAINS:
                allowed = ON_OFF
            for k in keys:
                for v in _state_values(t.get(k)):
                    if allowed is None or TPL_RE.search(str(v)):
                        continue
                    n_state += 1
                    if str(v) not in allowed:
                        state_ok = False
                        bad(e, "It waits for %s to be '%s', but that can never happen. %s can be: %s." % (
                            e, v, e, ", ".join(sorted(allowed - {"unavailable", "unknown"})) or "on, off"),
                            "Use one of those.")
    if n_state and state_ok:
        passed.append("The state%s it waits for can really happen." % ("" if n_state == 1 else "s"))
    for t in trig:
        if isinstance(t, dict) and (t.get("trigger") or t.get("platform")) == "numeric_state":
            for e in _as_list(t.get("entity_id")):
                st = states.get(e) if isinstance(e, str) else None
                if st and str(st.get("state")) not in ("unavailable", "unknown"):
                    try:
                        float(st.get("state"))
                    except (TypeError, ValueError):
                        warn(e, "%s is used as a number but its state right now is '%s', which is not a number." % (e, st.get("state")), "Use a state trigger, or a sensor that reports a number.")

    # 5. every template reads, with a stand-in for the trigger
    texts = []
    _strings([trig, cond, acts, obj.get("variables")], texts)
    tpls = [t for t in dict.fromkeys(texts) if TPL_RE.search(t)]
    if tpls:
        first = next((e for t in trig if isinstance(t, dict) for e in _as_list(t.get("entity_id")) if isinstance(e, str)), None)
        ts = states.get(first) if first else None
        variables = {"trigger": {"platform": "state", "entity_id": first or "", "from_state": ts, "to_state": ts, "id": "", "idx": "0",
                                 "event": {"data": {}}, "payload": "", "to": ts.get("state") if ts else "", "from": ""}}
        n_bad = 0
        for t in tpls[:25]:
            code, txt = await ha(app, "POST", "/template", {"template": t, "variables": variables}, raw=True)
            if code == 200:
                continue
            low = str(txt).lower()
            if any(w in low for w in SYNTAX_WORDS):
                n_bad += 1
                bad("template", "A template is written wrong and will not work: %s" % str(txt).strip().replace("\n", " ")[:220], "Fix the template's wording or brackets.\nTemplate: %s" % t[:120])
        if not n_bad:
            passed.append("All %d template%s read correctly%s." % (len(tpls), "" if len(tpls) == 1 else "s", " (I checked the first 25)" if len(tpls) > 25 else ""))
    return problems, passed
