"""Read and write Home Assistant's recorder.yaml for the Pi Health Monitor page.

There is no YAML library in the add-on image, so the file is read line by line. Only the keys the
page manages (auto_purge, auto_repack, purge_keep_days, commit_interval, include, exclude) are ever
rewritten. Everything else in the file (db_url, other keys, comments between keys) is kept as it was,
and a managed key that did not change keeps its original lines, comments and all.

If the file contains something this reader does not understand inside a managed key, saving is
refused instead of guessing, so the file can never be damaged by the editor.
"""
import json
import os
import re
import time
import urllib.request

CONF = os.environ.get("HA_CONFIG", "/homeassistant")
FILE = os.path.join(CONF, "recorder.yaml")
BACKUPS = os.environ.get("RECORDER_BACKUP_DIR", "/data/recorder_backups")
KEEP_BACKUPS = 10
TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")

# Home Assistant's own defaults. A setting still at its default is left out of a new file.
DEFAULTS = {"auto_purge": True, "auto_repack": True, "purge_keep_days": 10, "commit_interval": 5}
SCALARS = ["auto_purge", "auto_repack", "purge_keep_days", "commit_interval"]
LISTS = {
    "include": ["domains", "entity_globs", "entities"],
    "exclude": ["domains", "entity_globs", "entities", "event_types"],
}
MANAGED = SCALARS + list(LISTS)

ITEM = {
    "domains": re.compile(r"^[a-z0-9_]+$"),
    "entities": re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$"),
    "entity_globs": re.compile(r"^[A-Za-z0-9_.*?\[\]!-]+$"),
    "event_types": re.compile(r"^[A-Za-z0-9_.:-]+$"),
}
TOP = re.compile(r"^([A-Za-z_][A-Za-z0-9_-]*)\s*:(.*)$")
BACKUP_NAME = re.compile(r"^recorder-\d{8}-\d{6}-\d{2}\.yaml$")  # sorts oldest to newest by name


# ---------------------------------------------------------------- reading
def _value(raw):
    """The value part of 'key: value  # comment', without quotes and comment. None if it can't be read."""
    v = raw.strip()
    if v.startswith("#"):
        return ""
    if v[:1] in ("'", '"'):
        end = v.find(v[0], 1)
        return v[1:end] if end > 0 else None
    i = v.find(" #")
    return (v[:i] if i >= 0 else v).strip()


def _chunks(text):
    """[(key or None, [lines])]. A chunk is a top-level 'key:' line and what belongs to it. Blank lines and
    comments at the left edge between keys, and anything before the first key, form chunks of their own
    (key None) so they survive a rewrite."""
    raw, key, cur = [], None, []
    for line in text.splitlines():
        m = TOP.match(line)
        if m:
            raw.append((key, cur))
            key, cur = m.group(1), [line]
        else:
            cur.append(line)
    raw.append((key, cur))
    out = []
    for key, lines in raw:
        if not lines:
            continue
        if key is not None:
            tail = []
            while len(lines) > 1 and (not lines[-1].strip() or lines[-1].startswith("#")):
                tail.insert(0, lines.pop())
            out.append((key, lines))
            if tail:
                out.append((None, tail))
        else:
            out.append((None, lines))
    return out


def _scalar(key, raw):
    v = _value(raw)
    if not v:
        return None, "has no value this editor can read"
    if key in ("auto_purge", "auto_repack"):
        low = v.lower()
        if low in ("true", "yes", "on"):
            return True, None
        if low in ("false", "no", "off"):
            return False, None
        return None, "should be true or false"
    try:
        return int(v), None
    except ValueError:
        return None, "should be a plain number"


def _block(name, lines, problems):
    """Parses an include/exclude block. Returns (lists, number of comment lines inside it)."""
    res = {k: [] for k in LISTS[name]}
    comments = 0
    rest = _value(TOP.match(lines[0]).group(2))
    if rest != "":
        problems.append("%s: the settings should be on the lines below '%s:'" % (name, name))
        return res, comments
    cur = None
    for ln in lines[1:]:
        s = ln.strip()
        if not s:
            continue
        if s.startswith("#"):
            comments += 1
            continue
        if "\t" in ln[:len(ln) - len(ln.lstrip())]:
            problems.append("%s: uses tabs for indentation" % name)
            continue
        if s.startswith("-"):
            v = _value(s[1:])
            if cur is None or not v:
                problems.append("%s: could not read the line '%s'" % (name, s))
            else:
                res[cur].append(v)
            continue
        m = re.match(r"^([a-z_]+)\s*:(.*)$", s)
        if not m or m.group(1) not in LISTS[name]:
            problems.append("%s: could not read the line '%s'" % (name, s))
            cur = None
            continue
        cur = m.group(1)
        v = _value(m.group(2))
        if v == "":
            continue
        if v is not None and v.startswith("[") and v.endswith("]"):
            res[cur].extend(i.strip().strip("'\"") for i in v[1:-1].split(",") if i.strip())
        else:
            problems.append("%s.%s: could not read the value on that line" % (name, cur))
    for sub, items in res.items():
        good = []
        for i in items:
            if not ITEM[sub].match(i):
                problems.append("%s.%s: '%s' has characters this editor does not handle" % (name, sub, i))
            elif i not in good:
                good.append(i)
        res[sub] = good
    return res, comments


def parse(text):
    """{'values': settings, 'present': keys found, 'problems': [...], 'comments': n, 'extras': other keys}."""
    problems, comments, extras, present = [], 0, [], set()
    vals = {k: DEFAULTS[k] for k in SCALARS}
    for name in LISTS:
        vals[name] = {k: [] for k in LISTS[name]}
    for key, lines in _chunks(text):
        if key is None:
            continue
        if key in present:
            problems.append("'%s' appears twice" % key)
        if key == "recorder":
            problems.append("The settings are inside a 'recorder:' key. This editor expects them at the top of "
                            "recorder.yaml (the file that configuration.yaml includes).")
        elif key in SCALARS:
            present.add(key)
            v, err = _scalar(key, TOP.match(lines[0]).group(2))
            if err:
                problems.append("%s %s" % (key, err))
            else:
                vals[key] = v
            if any(x.strip() and not x.strip().startswith("#") for x in lines[1:]):
                problems.append("%s has extra lines this editor does not understand" % key)
        elif key in LISTS:
            present.add(key)
            vals[key], c = _block(key, lines, problems)
            comments += c
        else:
            extras.append(key)
    return {"values": vals, "present": present, "problems": problems, "comments": comments, "extras": extras}


# ---------------------------------------------------------------- checking and writing
def validate(cfg):
    """(clean settings, [error messages])."""
    errors, clean = [], {}
    if not isinstance(cfg, dict):
        return None, ["Nothing to save"]
    for k in ("auto_purge", "auto_repack"):
        if isinstance(cfg.get(k), bool):
            clean[k] = cfg[k]
        else:
            errors.append("%s must be on or off" % k)
    for k, lo, hi in (("purge_keep_days", 1, 3650), ("commit_interval", 0, 3600)):
        v = cfg.get(k)
        if isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi:
            clean[k] = v
        else:
            errors.append("%s must be a whole number from %d to %d" % (k, lo, hi))
    for name, subs in LISTS.items():
        d = cfg.get(name) or {}
        clean[name] = {}
        if not isinstance(d, dict):
            errors.append("%s is not a list of settings" % name)
            continue
        for extra in set(d) - set(subs):
            if d.get(extra):
                errors.append("%s can't have %s" % (name, extra))
        for sub in subs:
            items = d.get(sub) or []
            good = []
            if not isinstance(items, list):
                errors.append("%s.%s must be a list" % (name, sub))
                items = []
            for i in items:
                i = i.strip() if isinstance(i, str) else i
                if not isinstance(i, str) or len(i) > 255 or not ITEM[sub].match(i):
                    errors.append("'%s' is not a valid %s entry (%s)" % (i, sub[:-1] if sub != "entities" else "entity", name))
                elif i not in good:
                    good.append(i)
            clean[name][sub] = good
    return clean, errors


def _q(v):
    return v if re.match(r"^[A-Za-z0-9_]", v) else "'" + v.replace("'", "''") + "'"


def _scalar_line(k, v):
    return "%s: %s" % (k, "true" if v is True else "false" if v is False else v)


def _block_lines(name, d):
    out = []
    for sub in LISTS[name]:
        items = d.get(sub) or []
        if items:
            out.append("  %s:" % sub)
            out.extend("    - %s" % _q(i) for i in items)
    return ["%s:" % name] + out if out else []


def render(clean, original):
    """The new file text: the original with only the managed keys that changed rewritten."""
    old = parse(original)["values"]
    done, out = set(), []
    for key, lines in _chunks(original):
        if key not in MANAGED:
            out.extend(lines)
            continue
        done.add(key)
        if clean[key] == old[key]:
            out.extend(lines)
        elif key in SCALARS:
            out.append(_scalar_line(key, clean[key]))
        else:
            out.extend(_block_lines(key, clean[key]))
    for key in MANAGED:
        if key in done:
            continue
        if key in SCALARS:
            if clean[key] != DEFAULTS[key]:
                out.append(_scalar_line(key, clean[key]))
        else:
            out.extend(_block_lines(key, clean[key]))
    return "\n".join(out).rstrip("\n") + "\n" if out else ""


def _read():
    try:
        with open(FILE, encoding="utf-8") as f:
            return f.read()
    except FileNotFoundError:
        return None


def _atomic_write(text):
    tmp = FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    try:
        os.chmod(tmp, os.stat(FILE).st_mode & 0o777)
    except OSError:
        pass
    os.replace(tmp, FILE)


def _backup(text):
    """Keeps a copy of the file before it changes. Returns the backup's name."""
    try:
        os.makedirs(BACKUPS, exist_ok=True)
        stamp, n = time.strftime("recorder-%Y%m%d-%H%M%S"), 0
        name = "%s-%02d.yaml" % (stamp, n)
        while os.path.exists(os.path.join(BACKUPS, name)) and n < 99:  # several saves in one second
            n += 1
            name = "%s-%02d.yaml" % (stamp, n)
        with open(os.path.join(BACKUPS, name), "w", encoding="utf-8") as f:
            f.write(text)
        for old in sorted(os.listdir(BACKUPS), reverse=True)[KEEP_BACKUPS:]:
            if BACKUP_NAME.match(old):
                os.remove(os.path.join(BACKUPS, old))
        return name
    except OSError:  # no private storage (plain Docker): keep one copy next to the file
        with open(FILE + ".bak", "w", encoding="utf-8") as f:
            f.write(text)
        return "recorder.yaml.bak"


def included():
    """Does configuration.yaml actually load recorder.yaml? If not, editing it changes nothing."""
    try:
        with open(os.path.join(CONF, "configuration.yaml"), encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return {"state": "unknown"}
    for line in text.splitlines():
        m = re.match(r"^recorder\s*:(.*)$", line)
        if m:
            if re.fullmatch(r"!include\s+recorder\.yaml", _value(m.group(1)) or ""):
                return {"state": "yes"}
            return {"state": "no", "note": "configuration.yaml sets up the recorder somewhere other than recorder.yaml."}
    return {"state": "unknown"}


def load():
    text = _read()
    p = parse(text or "")
    cfg = dict(p["values"])
    return {"ok": True, "exists": text is not None, "config": cfg, "defaults": DEFAULTS, "problems": p["problems"],
            "comments": p["comments"], "extras": p["extras"], "included": included(), "supervisor": bool(TOKEN),
            "text": text or ""}


def preview(cfg):
    clean, errors = validate(cfg)
    if errors:
        return {"ok": False, "errors": errors}
    return {"ok": True, "text": render(clean, _read() or "")}


def save(cfg):
    clean, errors = validate(cfg)
    if errors:
        return {"ok": False, "errors": errors}
    original = _read()
    problems = parse(original or "")["problems"]
    if problems:
        return {"ok": False, "errors": ["recorder.yaml has something this editor can't edit safely, so nothing was saved:"] + problems}
    text = render(clean, original or "")
    if text == (original or ""):
        return {"ok": True, "changed": False, "text": text}
    backup = _backup(original) if original is not None else None
    _atomic_write(text)
    return {"ok": True, "changed": True, "text": text, "backup": backup}


def backups():
    try:
        names = sorted((n for n in os.listdir(BACKUPS) if BACKUP_NAME.match(n)), reverse=True)
    except OSError:
        names = []
    out = []
    for n in names:
        st = os.stat(os.path.join(BACKUPS, n))
        out.append({"name": n, "t": st.st_mtime, "size": st.st_size})
    return {"ok": True, "backups": out}


def restore(name):
    if not isinstance(name, str) or not BACKUP_NAME.match(name):
        return {"ok": False, "errors": ["Unknown backup"]}
    try:
        with open(os.path.join(BACKUPS, name), encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return {"ok": False, "errors": ["That backup is gone"]}
    current = _read()
    if current is not None and current != text:
        _backup(current)  # so a restore can be undone too
    _atomic_write(text)
    return {"ok": True}


# ---------------------------------------------------------------- Home Assistant
def _core(path, method="GET", timeout=60):
    req = urllib.request.Request("http://supervisor/core/api" + path, method=method, data=b"" if method == "POST" else None,
                                 headers={"Authorization": "Bearer " + TOKEN})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


_ents = {"t": 0, "rows": []}


def entities():
    """Every entity Home Assistant knows, for the pickers. Cached for a minute."""
    if not TOKEN:
        return {"ok": False, "error": "Entity suggestions only work when this runs as a Home Assistant add-on."}
    if time.time() - _ents["t"] > 60:
        rows = _core("/states")
        _ents["rows"] = sorted(({"e": s["entity_id"], "n": (s.get("attributes") or {}).get("friendly_name") or ""} for s in rows),
                               key=lambda x: x["e"])
        _ents["t"] = time.time()
    return {"ok": True, "entities": _ents["rows"]}


def check_config():
    if not TOKEN:
        return {"ok": False, "error": "Only works as a Home Assistant add-on."}
    r = _core("/config/core/check_config", "POST", 180)
    return {"ok": r.get("result") == "valid", "errors": r.get("errors")}


def restart():
    """Restarts Home Assistant, but only if it says the configuration is valid."""
    chk = check_config()
    if not chk["ok"]:
        return {"ok": False, "error": chk.get("error") or "Home Assistant says the configuration is not valid, so it was not restarted.",
                "errors": chk.get("errors")}
    req = urllib.request.Request("http://supervisor/core/restart", method="POST", data=b"",
                                 headers={"Authorization": "Bearer " + TOKEN})

    def go():
        try:
            urllib.request.urlopen(req, timeout=600).read()
        except Exception:  # noqa: BLE001  (the page loses its connection while Home Assistant restarts)
            pass

    import threading
    threading.Thread(target=go, daemon=True).start()
    return {"ok": True}
