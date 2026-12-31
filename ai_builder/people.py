"""People: what each person sees in the Hub, and which dashboard Home Assistant opens for them (set in Browser Mod)."""
import asyncio
import json
import logging
import re
from pathlib import Path

import aiohttp
from aiohttp import web

log = logging.getLogger("people")

USER_RE = re.compile(r"^[0-9a-f]{32}$")
SEC_RE = re.compile(r"^[a-z]{2,20}$")
TILE_RE = re.compile(r"^[A-Za-z0-9_\-]{1,60}$")
PANEL_RE = re.compile(r"^[A-Za-z0-9_\-]{1,100}$")
SKIP_PANELS = {"config", "profile", "developer-tools", "energy", "history", "logbook", "map", "media-browser", "calendar", "todo"}
BM_ID = "ai-builder-hub"


class People:
    def __init__(self, data_dir, ws_call, ws_url, token):
        self.file = Path(data_dir) / "people.json"
        self.ws_call = ws_call
        self.ws_url = ws_url
        self.token = token

    # ------------------------------------------------------------ storage
    def load(self):
        try:
            d = json.loads(self.file.read_text())
            return d if isinstance(d, dict) and isinstance(d.get("users"), dict) else {"users": {}}
        except Exception:
            return {"users": {}}

    def store(self, d):
        self.file.parent.mkdir(parents=True, exist_ok=True)
        self.file.write_text(json.dumps(d, indent=1))

    @staticmethod
    def clean(u):
        """Keep only well formed values."""
        out = {"name": str(u.get("name") or "")[:60],
               "hide_sections": [s for s in (u.get("hide_sections") or []) if isinstance(s, str) and SEC_RE.match(s)][:20],
               "hide_tiles": [t for t in (u.get("hide_tiles") or []) if isinstance(t, str) and TILE_RE.match(t)][:300],
               "homepage": ""}
        hp = str(u.get("homepage") or "").strip().strip("/")
        if PANEL_RE.match(hp):
            out["homepage"] = hp
        return out

    # ------------------------------------------------------------ who is asking
    @staticmethod
    def who(request):
        uid = (request.headers.get("X-Remote-User-Id") or "").strip().lower()
        name = (request.headers.get("X-Remote-User-Display-Name") or request.headers.get("X-Remote-User-Name") or "").strip()
        return (uid if USER_RE.match(uid) else ""), name[:60]

    async def r_me(self, request):
        uid, name = self.who(request)
        d = self.load()
        u = d["users"].get(uid) if uid else None
        if uid and u is None:  # remember that this person has opened the Hub, so they show up on the People page
            d["users"][uid] = {"name": name, "hide_sections": [], "hide_tiles": [], "homepage": ""}
            self.store(d)
            u = d["users"][uid]
        elif uid and name and u.get("name") != name:
            u["name"] = name
            self.store(d)
        u = u or {}
        return web.json_response({"ok": True, "id": uid, "name": name, "hide_sections": u.get("hide_sections", []), "hide_tiles": u.get("hide_tiles", [])})

    # ------------------------------------------------------------ lists for the page
    async def r_list(self, request):
        app = request.app
        me, _ = self.who(request)
        d = self.load()
        users = {k: dict(v, id=k) for k, v in d["users"].items()}
        note = ""
        try:
            r = await self.ws_call(app, {"type": "config/auth/list"})
            if r.get("success"):
                for a in r.get("result") or []:
                    if a.get("system_generated") or a.get("is_active") is False or not USER_RE.match(str(a.get("id"))):
                        continue
                    u = users.setdefault(a["id"], {"id": a["id"], "name": "", "hide_sections": [], "hide_tiles": [], "homepage": ""})
                    u["name"] = a.get("name") or u.get("name") or a.get("username") or "Person"
            else:
                note = "Could not read the Home Assistant people list, so only people who have opened the Hub are shown."
        except Exception as e:  # noqa: BLE001
            note = "Could not read the Home Assistant people list (%s), so only people who have opened the Hub are shown." % str(e)[:100]
        panels = [{"path": "lovelace", "title": "Overview (main dashboard)"}]
        try:
            r = await self.ws_call(app, {"type": "get_panels"})
            if r.get("success"):
                for k, v in sorted((r.get("result") or {}).items(), key=lambda kv: str(kv[1].get("title") or kv[0]).lower()):
                    if not isinstance(v, dict) or not v.get("title") or k in SKIP_PANELS or k == "lovelace" or not PANEL_RE.match(k):
                        continue
                    panels.append({"path": k, "title": str(v["title"])[:60]})
        except Exception as e:  # noqa: BLE001
            log.warning("Could not list the dashboards: %s", e)
        return web.json_response({"ok": True, "me": me, "users": sorted(users.values(), key=lambda u: (u["id"] != me, str(u.get("name")).lower())),
                                  "panels": panels, "note": note})

    # ------------------------------------------------------------ Browser Mod
    async def bm_set(self, app, user, value):
        """Set (or clear, with None) one person's default dashboard in Browser Mod and wait until Browser Mod shows it back."""
        try:
            async with app["http"].ws_connect(self.ws_url) as ws:
                await ws.receive_json()
                await ws.send_json({"type": "auth", "access_token": self.token})
                if (await ws.receive_json()).get("type") != "auth_ok":
                    return False, "Could not sign in to Home Assistant."
                await ws.send_json({"id": 1, "type": "browser_mod/connect", "browserID": BM_ID})
                end = asyncio.get_event_loop().time() + 10
                sent = False
                while True:
                    left = end - asyncio.get_event_loop().time()
                    if left <= 0:
                        return False, "Browser Mod did not confirm the change."
                    m = await asyncio.wait_for(ws.receive_json(), timeout=left)
                    if m.get("id") == 1 and m.get("type") == "result" and not m.get("success"):
                        return False, "Browser Mod isn't answering (is it installed and loaded?): %s" % str((m.get("error") or {}).get("message") or "")[:120]
                    if m.get("id") == 1 and m.get("type") == "event":
                        got = (((m.get("event") or {}).get("result") or {}).get("user_settings") or {}).get(user, {}) or {}
                        if not sent:  # the first update is just Browser Mod's current state; now make the change
                            sent = True
                            await ws.send_json({"id": 2, "type": "browser_mod/settings", "key": "defaultPanel", "value": value, "user": user})
                            continue
                        if got.get("defaultPanel") == value:
                            return True, "Browser Mod now opens %s for this person." % (value or "its normal start page")
        except asyncio.TimeoutError:
            return False, "Browser Mod did not confirm the change."
        except (aiohttp.ClientError, RuntimeError) as e:
            return False, "Could not reach Home Assistant: %s" % str(e)[:100]

    async def r_save(self, request):
        try:
            b = await request.json()
            uid = str(b.get("id") or "").lower()
        except Exception:
            return web.json_response({"ok": False, "error": "Bad data"}, status=400)
        if not USER_RE.match(uid):
            return web.json_response({"ok": False, "error": "Unknown person"}, status=400)
        d = self.load()
        old = d["users"].get(uid) or {}
        new = self.clean(b)
        new["name"] = new["name"] or old.get("name", "")
        d["users"][uid] = new
        self.store(d)
        out = {"ok": True, "browser_mod": None}
        if "homepage" in b and (new["homepage"] != (old.get("homepage") or "") or b.get("push")):
            ok, msg = await self.bm_set(request.app, uid, new["homepage"] or None)
            out["browser_mod"] = {"ok": ok, "message": msg}
        return web.json_response(out)

    def routes(self):
        return [web.get("/api/people/me", self.r_me), web.get("/api/people", self.r_list), web.post("/api/people/save", self.r_save)]
