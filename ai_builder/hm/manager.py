"""Home Assistant Manager tools for the add-on: add-ons (start, stop, restart, update), backups, and logs.
Talks to the Supervisor with the add-on's own token. Standard library only. Only works inside Home Assistant."""
import json
import os
import re
import threading
import time
import urllib.request

TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
API = os.environ.get("SUPERVISOR_API", "http://supervisor")
SELF = os.environ.get("HOSTNAME", "")  # the add-on's own container is named addon_<slug>; its slug is checked below
SLUG_RE = re.compile(r"^[a-z0-9_]{1,80}$")
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
ACTIONS = ("start", "stop", "restart", "update")
LOG_SOURCES = ("core", "supervisor", "host", "dns", "audio", "multicast", "observer")

status = {"update_all": {"state": "idle"}, "backup": {"state": "idle"}}
_lock = threading.Lock()


def _call(method, path, body=None, timeout=20, raw=False, headers=None):
    h = {"Authorization": "Bearer " + TOKEN}
    h.update(headers or {})
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(API + path, data=data, method=method, headers=h)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        payload = r.read()
    if raw:
        return payload.decode("utf-8", "replace")
    return (json.loads(payload or b"{}") or {}).get("data", {})


def _err(e):
    body = ""
    if hasattr(e, "read"):
        try:
            body = json.loads(e.read().decode("utf-8", "replace")).get("message", "")
        except Exception:  # noqa: BLE001
            body = ""
    return body or str(e)[:200]


def own_slug():
    try:
        return _call("GET", "/addons/self/info").get("slug", "")
    except Exception:  # noqa: BLE001
        return ""


def addons():
    """Every installed add-on, sorted: updates first, then running, then by name."""
    me = own_slug()
    rows = []
    for a in _call("GET", "/addons").get("addons", []):
        rows.append({"slug": a.get("slug"), "name": a.get("name"), "state": a.get("state"), "version": a.get("version"),
                     "latest": a.get("version_latest"), "update": bool(a.get("update_available")), "self": a.get("slug") == me,
                     "icon": bool(a.get("icon"))})
    rows.sort(key=lambda r: (not r["update"], r["state"] != "started", (r["name"] or "").lower()))
    return {"ok": True, "addons": rows, "update_all": dict(status["update_all"])}


def addon_action(slug, action):
    if not SLUG_RE.match(str(slug or "")) or action not in ACTIONS:
        return {"ok": False, "error": "Bad request"}
    if slug == own_slug() and action in ("stop", "update"):
        return {"ok": False, "error": "That would stop this page. Do it from Settings > Add-ons instead."}
    try:
        _call("POST", "/addons/%s/%s" % (slug, action), timeout=900 if action == "update" else 120)
        return {"ok": True}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": _err(e)}


def update_all():
    """Update every add-on that has an update, one at a time, in the background. This add-on goes last, and is left out."""
    with _lock:
        if status["update_all"].get("state") == "running":
            return {"ok": True}
        status["update_all"] = {"state": "running", "done": 0, "total": 0, "current": "", "errors": []}
    threading.Thread(target=_update_all_run, daemon=True).start()
    return {"ok": True}


def _update_all_run():
    st = status["update_all"]
    try:
        todo = [a for a in addons()["addons"] if a["update"] and not a["self"]]
        st["total"] = len(todo)
        for a in todo:
            st["current"] = a["name"]
            r = addon_action(a["slug"], "update")
            if not r["ok"]:
                st["errors"].append("%s: %s" % (a["name"], r["error"]))
            st["done"] += 1
        st["state"] = "done"
    except Exception as e:  # noqa: BLE001
        st["errors"].append(_err(e))
        st["state"] = "done"
    st["current"] = ""


def backups():
    out = []
    for b in _call("GET", "/backups").get("backups", []):
        out.append({"slug": b.get("slug"), "name": b.get("name"), "date": b.get("date"), "size": b.get("size"),
                    "type": b.get("type"), "location": b.get("location")})
    out.sort(key=lambda b: b.get("date") or "", reverse=True)
    return {"ok": True, "backups": out[:40], "job": dict(status["backup"])}


def backup_now(name=""):
    with _lock:
        if status["backup"].get("state") == "running":
            return {"ok": True}
        status["backup"] = {"state": "running", "t": time.time()}
    nm = " ".join(str(name or "").split())[:60] or "Manual backup " + time.strftime("%Y-%m-%d %H:%M")

    def run():
        try:
            _call("POST", "/backups/new/full", {"name": nm}, timeout=1800)
            status["backup"] = {"state": "done", "t": time.time()}
        except Exception as e:  # noqa: BLE001
            status["backup"] = {"state": "error", "error": _err(e), "t": time.time()}
    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


def backup_delete(slug):
    if not SLUG_RE.match(str(slug or "")):
        return {"ok": False, "error": "Bad request"}
    try:
        _call("DELETE", "/backups/" + slug, timeout=60)
        return {"ok": True}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": _err(e)}


def sources():
    """What the Logs tab can show: the system logs plus every installed add-on."""
    out = [{"id": s, "name": n} for s, n in (("core", "Home Assistant Core"), ("supervisor", "Supervisor"), ("host", "Operating system"))]
    try:
        out += [{"id": "addon:" + a["slug"], "name": a["name"]} for a in sorted(addons()["addons"], key=lambda a: (a["name"] or "").lower())]
    except Exception:  # noqa: BLE001
        pass
    return {"ok": True, "sources": out}


def logs(source, lines=300):
    source = str(source or "core")
    if source.startswith("addon:"):
        slug = source[6:]
        if not SLUG_RE.match(slug):
            return {"ok": False, "error": "Bad request"}
        path = "/addons/%s/logs" % slug
    elif source in LOG_SOURCES:
        path = "/%s/logs" % source
    else:
        return {"ok": False, "error": "Bad request"}
    lines = max(20, min(int(lines or 300), 1000))
    try:
        text = _call("GET", path, timeout=30, raw=True, headers={"Accept": "text/plain", "Range": "entries=:-%d:" % lines})
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": _err(e)}
    text = ANSI.sub("", text)
    rows = text.splitlines()[-lines:]
    return {"ok": True, "text": "\n".join(rows)[-120000:], "lines": len(rows)}
