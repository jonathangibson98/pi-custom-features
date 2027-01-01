"""The Home Assistant Hub parts that sit next to AI Builder:

* runs the old Health Monitor / Home Assistant Manager code (the hm/ folder) as a helper program on a private port and
  passes /manager/... through to it, so it shares this add-on's page and sidebar entry;
* stores the home page's tiles: which are hidden, renamed, their pictures, and your own links.

Nothing here touches AI Builder's own data. Everything it saves is under /data/hm and /data/home."""
import asyncio
import json
import logging
import os
import re
import sys
import time
from pathlib import Path

import aiohttp
from aiohttp import web

log = logging.getLogger("hub")
HM_PORT = 8098
HM_DIR = Path(__file__).with_name("hm")
SUP = os.environ.get("SUPERVISOR_API", "http://supervisor")
SUP_TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
IMG_TYPES = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp", "gif": "image/gif", "svg": "image/svg+xml"}
SECTIONS = ("ai", "health", "location", "links")
ID_RE = re.compile(r"^[a-z0-9_\-]{1,40}$")


# Folders the picture picker can show (read only). "icons" is where the SVG maker saves; "www" is Home Assistant's /config/www.
_CFG = os.environ.get("HA_CONFIG_DIR", "/homeassistant")
LIB_DIRS = {"icons": _CFG + "/custom_icons", "www": _CFG + "/www", "media": "/media"}
LIB_EXT = {"png", "jpg", "jpeg", "webp", "gif", "svg"}
SECRET_KEYS = {"ha_token", "files_api_token", "mqtt_password", "admin_password", "ssh_password"}
MF_PORT = 8097  # nginx of the Mobile Files part, only reachable inside the add-on
MF_DIR = Path(__file__).resolve().parent / "mf"
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade",
       "host", "content-length", "content-encoding"}
APP_KEYS = {"ai": "app_ai_builder", "health": "app_manager", "location": "app_location", "files": "app_files", "icons": "app_icons",
            "localdev": "app_local_devices", "features": "app_home_features", "daily": "app_daily_facts"}


# ---------------------------------------------------------------- settings kept in the add-on's own data
# Only these few stay in the add-on's Configuration tab. Everything else lives in /data/settings.json and is edited on the
# Hub's own settings pages, so personal details (tokens, passwords, entity ids, paths) stay in the add-on's data.
ESSENTIAL = ("app_ai_builder", "app_manager", "app_location", "app_files", "app_icons", "app_local_devices", "app_home_features",
             "app_daily_facts", "samba_enabled", "terminal_enabled", "log_level")
DEFAULTS = {
    "app_ai_builder": True, "app_manager": True, "app_location": True, "app_files": True, "app_icons": True, "app_local_devices": True,
    "app_home_features": True, "app_daily_facts": True, "samba_enabled": True,
    "lh_party_port": 0, "lh_check_seconds": 30, "lh_keep_days": 90, "lh_backup_path": "/share/addon_backups/sleep_tracker",
    "lh_backup_every": "daily", "lh_backup_keep": 10, "lh_lookahead_days": 365, "lh_upcoming_count": 10, "lh_refresh_minutes": 5,
    "lh_combined_days": 30,
    "terminal_enabled": True, "icon_paths": [], "log_level": "info",
    "ai_task_entity": "", "request_timeout": 180, "match_entity_id": False, "template_file": "ai_builder/package.yaml",
    "appdaemon_apps_dir": "/addon_configs/a0d7b954_appdaemon/apps", "ha_token": "", "ha_url": "http://homeassistant:8123",
    "helper_ai_task_entity": "", "backup_path": "/share/ai_builder_backups", "backup_keep": 20, "facts_file_path": "", "wallpaper": "",
    "files_path": "/share/file_reader", "files_scan_interval": 30, "spotify_playlist": "", "spotify_friday_refresh": "00:03",
    "files_api_token": "", "mqtt_host": "", "mqtt_port": 1883, "mqtt_user": "", "mqtt_password": "",
    "database_scan": True, "predownload_core": False, "launcher_card": True, "default_radius": 100,
    "admin_user": "admin", "admin_password": "", "root_path": "/", "hide_from_web": [], "hide_from_samba": [],
    "trash_path": "/share/.mobile_files_trash", "puid": 0, "pgid": 0, "ssh_username": "root", "ssh_password": "",
    "ssh_authorized_keys": [], "ssh_sftp": False, "ssh_allow_tcp_forwarding": False, "packages": [], "init_commands": [],
}


def _read_json(p):
    try:
        v = json.loads(Path(p).read_text())
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def write_private(path, obj):
    p = Path(path)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2))
    os.chmod(tmp, 0o600)
    tmp.replace(p)


def build_effective(data_dir):
    """The options everything reads: defaults, then the few Configuration-tab options, then /data/settings.json."""
    d = Path(data_dir)
    o, s = _read_json(d / "options.json"), _read_json(d / "settings.json")
    eff = dict(DEFAULTS)
    eff.update({k: o[k] for k in ESSENTIAL if k in o and o[k] is not None})
    eff.update({k: v for k, v in s.items() if k in DEFAULTS and k not in ESSENTIAL})
    try:
        write_private(d / "effective.json", eff)
    except OSError as e:
        log.warning("Could not write effective.json: %s", e)
    return eff


class Hub:
    def __init__(self, data_dir):
        self.hm_data = Path(data_dir) / "hm"
        self.home = Path(data_dir) / "home"
        self.tiles_file = self.home / "tiles.json"
        self.img_dir = self.home / "img"
        for d in (self.hm_data, self.img_dir):
            d.mkdir(parents=True, exist_ok=True)
        self.proc = None

    # ------------------------------------------------------------ the helper program
    async def run_child(self):
        env = dict(os.environ, PORT=str(HM_PORT), BIND="127.0.0.1", DATA_DIR=str(self.hm_data),
                   IGNORE_FILE=str(self.hm_data / "ignored_entities.json"),
                   IGNORE_ISSUES_FILE=str(self.hm_data / "ignored_issues.json"),
                   RECORDER_BACKUP_DIR=str(self.hm_data / "recorder_backups"), PYTHONUNBUFFERED="1")
        fails = 0
        while True:
            started = time.time()
            try:
                self.proc = await asyncio.create_subprocess_exec(
                    sys.executable, "-u", str(HM_DIR / "app.py"), env=env, cwd=str(HM_DIR), stdin=asyncio.subprocess.DEVNULL,
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
                async for line in self.proc.stdout:
                    log.info("[manager] %s", line.decode("utf-8", "replace").rstrip()[:300])
                await self.proc.wait()
            except asyncio.CancelledError:
                if self.proc and self.proc.returncode is None:
                    self.proc.terminate()
                raise
            except Exception as e:  # noqa: BLE001
                log.warning("Manager helper could not start: %s", e)
            fails = fails + 1 if time.time() - started < 30 else 0
            await asyncio.sleep(min(5 * 2 ** fails, 120))

    def apps_on(self):
        o = self._options_now()
        return {k: o.get(v, True) is not False for k, v in APP_KEYS.items()}

    async def apps_get(self, request):
        return web.json_response({"ok": True, "apps": self.apps_on()})

    # ------------------------------------------------------------ Mobile Files, Samba, terminal, SSH
    async def run_mf(self):
        env = dict(os.environ, PYTHONUNBUFFERED="1")
        fails = 0
        while True:
            started = time.time()
            try:
                self.mf_proc = await asyncio.create_subprocess_exec(
                    "bash", str(MF_DIR / "start.sh"), env=env, stdin=asyncio.subprocess.DEVNULL, start_new_session=True,
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
                async for line in self.mf_proc.stdout:
                    log.info("[files] %s", line.decode("utf-8", "replace").rstrip()[:300])
                await self.mf_proc.wait()
            except asyncio.CancelledError:
                self.stop_mf()
                raise
            except Exception as e:  # noqa: BLE001
                log.warning("Files part could not start: %s", e)
            fails = fails + 1 if time.time() - started < 30 else 0
            await asyncio.sleep(min(5 * 2 ** fails, 120))

    def stop_mf(self):
        p = getattr(self, "mf_proc", None)
        if p and p.returncode is None:
            try:
                os.killpg(p.pid, 15)
            except OSError:
                pass

    async def files_proxy(self, request):
        """/mfiles/<anything> goes to the Mobile Files part (pages, downloads, uploads and the web terminal)."""
        if not self.apps_on()["files"]:
            return web.Response(status=404, text="The Files app is switched off in the add-on options.")
        tail = request.match_info.get("tail", "")
        url = "http://127.0.0.1:%d/%s" % (MF_PORT, tail)
        if request.query_string:
            url += "?" + request.query_string
        # Home Assistant already signed the person in (the Hub only answers its ingress gateway), so tell the files part that
        hdrs = {k: v for k, v in request.headers.items() if k.lower() not in HOP and k.lower() not in ("cookie", "x-real-ip", "origin")}
        hdrs["X-Real-IP"] = "172.30.32.2"
        hdrs["Accept-Encoding"] = "identity"
        if request.headers.get("Content-Length"):
            hdrs["Content-Length"] = request.headers["Content-Length"]
        if request.headers.get("Upgrade", "").lower() == "websocket":
            return await self._ws_bridge(request, url.replace("http://", "ws://", 1), hdrs)
        has_body = request.method not in ("GET", "HEAD") and (request.can_read_body or request.headers.get("Content-Length"))
        try:
            async with request.app["http"].request(request.method, url, headers=hdrs, data=request.content if has_body else None,
                                                   timeout=aiohttp.ClientTimeout(total=None, sock_read=3600), allow_redirects=False) as r:
                out = web.StreamResponse(status=r.status)
                for k, v in r.headers.items():
                    if k.lower() not in HOP:
                        if k.lower() == "location" and v.startswith("/"):
                            v = "/mfiles" + v
                        out.headers[k] = v
                if r.headers.get("Content-Length"):
                    out.content_length = int(r.headers["Content-Length"])
                await out.prepare(request)
                async for chunk in r.content.iter_chunked(65536):
                    await out.write(chunk)
                await out.write_eof()
                return out
        except (aiohttp.ClientConnectionError, asyncio.TimeoutError):
            return web.Response(status=503, text="The Files part is still starting. Try again in a few seconds.")

    async def _ws_bridge(self, request, url, hdrs):
        protos = [p.strip() for p in request.headers.get("Sec-WebSocket-Protocol", "").split(",") if p.strip()]
        ws = web.WebSocketResponse(protocols=protos, max_msg_size=0)
        await ws.prepare(request)
        try:
            async with request.app["http"].ws_connect(url, protocols=protos, headers={"X-Real-IP": "172.30.32.2"}, max_msg_size=0) as up:
                async def pump(src, dst):
                    async for m in src:
                        if m.type == aiohttp.WSMsgType.TEXT:
                            await dst.send_str(m.data)
                        elif m.type == aiohttp.WSMsgType.BINARY:
                            await dst.send_bytes(m.data)
                        else:
                            break
                    await dst.close()
                await asyncio.gather(pump(ws, up), pump(up, ws), return_exceptions=True)
        except Exception as e:  # noqa: BLE001
            log.info("Terminal connection closed: %s", e)
        return ws

    async def proxy(self, request):
        """/manager/<anything> goes to the helper program."""
        tail = request.match_info.get("tail", "")
        url = "http://127.0.0.1:%d/%s" % (HM_PORT, tail)
        if request.query_string:
            url += "?" + request.query_string
        body = await request.read()
        try:
            async with request.app["http"].request(request.method, url, data=body or None, timeout=120,
                                                   headers={"Content-Type": request.headers.get("Content-Type", "application/json")}) as r:
                data = await r.read()
                return web.Response(body=data, status=r.status, content_type=(r.headers.get("Content-Type") or "text/html").split(";")[0],
                                    charset="utf-8" if "text" in (r.headers.get("Content-Type") or "") or "json" in (r.headers.get("Content-Type") or "") else None,
                                    headers={"Cache-Control": "no-store"})
        except Exception:  # noqa: BLE001 - the helper is still starting, or restarting
            return web.json_response({"ok": False, "error": "The manager part is still starting. Try again in a few seconds."}, status=503)

    async def forward(self, app, path):
        """Used for hassio.addon_stdin commands meant for the manager (cleanup, predownload)."""
        try:
            async with app["http"].post("http://127.0.0.1:%d/%s" % (HM_PORT, path), data=b"{}", timeout=10):
                pass
        except Exception as e:  # noqa: BLE001
            log.warning("Could not pass %s on to the manager: %s", path, e)

    # ------------------------------------------------------------ import from the old add-on
    async def _sup(self, app, path):
        async with app["http"].get(SUP + path, headers={"Authorization": "Bearer " + SUP_TOKEN}, timeout=15) as r:
            return (await r.json()).get("data") or {}

    # ------------------------------------------------------------ home page tiles
    def load_tiles(self):
        try:
            d = json.loads(self.tiles_file.read_text())
        except (OSError, ValueError):
            d = {}
        return {"hidden": list(d.get("hidden") or []), "over": dict(d.get("over") or {}), "custom": list(d.get("custom") or []),
                "order": dict(d.get("order") or {}), "title": str(d.get("title") or ""), "bg": str(d.get("bg") or ""),
                "secimg": dict(d.get("secimg") or {})}

    def clean(self, d):
        """Only keep what is well formed, so a bad save can't break the home page."""
        out = {"hidden": [str(x)[:60] for x in (d.get("hidden") or []) if isinstance(x, str)][:200], "over": {}, "custom": [], "order": {},
               "title": str(d.get("title") or "")[:60], "bg": str(d.get("bg") or "")[:300],
               "secimg": {k: str(v)[:300] for k, v in (d.get("secimg") or {}).items() if k in ("ai", "health", "location", "files", "links") and isinstance(v, str)}}
        for k, v in (d.get("over") or {}).items():
            if isinstance(v, dict) and isinstance(k, str) and len(k) <= 60:
                out["over"][k] = {"name": str(v.get("name") or "")[:40], "img": str(v.get("img") or "")[:300]}
        for c in (d.get("custom") or [])[:100]:
            if not isinstance(c, dict) or not ID_RE.match(str(c.get("id") or "")):
                continue
            url = str(c.get("url") or "").strip()[:500]
            if not re.match(r"^(https?://|/|\./|[a-z0-9_\-]+(/|$))", url, re.I):
                continue
            sec = c.get("section") if c.get("section") in SECTIONS else "links"
            out["custom"].append({"id": c["id"], "name": str(c.get("name") or url)[:40], "url": url, "img": str(c.get("img") or "")[:300],
                                  "section": sec, "newtab": bool(c.get("newtab", True))})
        for sec, ids in (d.get("order") or {}).items():
            if sec in SECTIONS and isinstance(ids, list):
                out["order"][sec] = [str(x)[:60] for x in ids][:200]
        return out

    # ------------------------------------------------------------ everything the Hub keeps, for the Backup page
    def export_all(self):
        """The Hub's own data for a backup file. Passwords and tokens are left out (the Home Assistant backup of this add-on has them)."""
        import base64
        s = {k: v for k, v in _read_json(self.hm_data.parent / "settings.json").items() if k in DEFAULTS and k not in SECRET_KEYS}
        imgs = {}
        for p in sorted(self.img_dir.glob("*"))[:60]:
            if p.is_file() and p.stat().st_size <= 2_000_000:
                imgs[p.name] = base64.b64encode(p.read_bytes()).decode()
        return {"settings": s, "tiles": self.load_tiles(), "images": imgs,
                "files_app": _read_json(self.hm_data.parent / "mf" / "config.json"),
                "manager": {n: (lambda p: json.loads(p.read_text()) if p.exists() else [])(self.hm_data / n)
                            for n in ("ignored_entities.json", "ignored_issues.json")}}

    def import_all(self, d):
        """Put a backup's Hub data back. Needs a restart of the add-on to take effect everywhere."""
        import base64
        if not isinstance(d, dict):
            return []
        done = []
        s = d.get("settings")
        if isinstance(s, dict):
            cur = _read_json(self.hm_data.parent / "settings.json")
            cur.update({k: v for k, v in s.items() if k in DEFAULTS and k not in SECRET_KEYS and k not in ESSENTIAL})
            write_private(self.hm_data.parent / "settings.json", cur)
            done.append("settings")
        imgs = d.get("images")
        if isinstance(imgs, dict):
            self.img_dir.mkdir(parents=True, exist_ok=True)
            for name, b in imgs.items():
                if re.match(r"^\d{10,16}\.[a-z]{3,4}$", str(name)):
                    try:
                        (self.img_dir / name).write_bytes(base64.b64decode(b))
                    except (ValueError, OSError):
                        pass
        if isinstance(d.get("tiles"), dict):
            self.tiles_file.write_text(json.dumps(self.clean(d["tiles"])))
            done.append("home page tiles")
        fa = d.get("files_app")
        if isinstance(fa, dict) and fa.get("shares") is not None:
            p = self.hm_data.parent / "mf"
            p.mkdir(parents=True, exist_ok=True)
            (p / "config.json").write_text(json.dumps(fa, indent=2))
            done.append("Files & Samba settings")
        mg = d.get("manager")
        if isinstance(mg, dict):
            for n, items in mg.items():
                if n in ("ignored_entities.json", "ignored_issues.json") and isinstance(items, list):
                    (self.hm_data / n).write_text(json.dumps([str(x) for x in items]))
            done.append("manager ignore lists")
        build_effective(self.hm_data.parent)
        return done

    async def tiles_get(self, request):
        return web.json_response(self.load_tiles())

    async def tiles_save(self, request):
        try:
            d = self.clean(await request.json())
        except ValueError:
            return web.json_response({"ok": False, "error": "Bad data"}, status=400)
        self.img_dir.mkdir(parents=True, exist_ok=True)
        self.tiles_file.write_text(json.dumps(d))
        return web.json_response({"ok": True})

    async def img_upload(self, request):
        ext = (request.query.get("ext") or "").lower().lstrip(".")
        if ext not in IMG_TYPES:
            return web.json_response({"ok": False, "error": "Use a png, jpg, webp, gif or svg picture."}, status=400)
        body = await request.read()
        if not body or len(body) > 2_000_000:
            return web.json_response({"ok": False, "error": "The picture must be under 2 MB."}, status=400)
        self.img_dir.mkdir(parents=True, exist_ok=True)
        name = "%d.%s" % (int(time.time() * 1000), ext)
        (self.img_dir / name).write_bytes(body)
        for old in sorted(self.img_dir.iterdir())[:-200]:  # never let it grow without limit
            old.unlink(missing_ok=True)
        return web.json_response({"ok": True, "img": "api/home/img/" + name})

    async def img_get(self, request):
        name = request.match_info["name"]
        ext = name.rsplit(".", 1)[-1].lower()
        p = self.img_dir / name
        if not re.fullmatch(r"\d{10,16}\.[a-z]{3,4}", name) or ext not in IMG_TYPES or not p.is_file():
            return web.Response(status=404)
        return web.Response(body=p.read_bytes(), content_type=IMG_TYPES[ext],
                            headers={"Content-Security-Policy": "sandbox; default-src 'none'", "Cache-Control": "max-age=3600"})

    # ------------------------------------------------------------ pictures already on the system
    async def _lib_root(self, app, src):
        root = LIB_DIRS.get(src)
        if src == "icons":
            # the SVG maker lives in Photo Hub; use the save folder set there when it differs from the default
            root = await self._icons_dir(app) or root
        return Path(root) if root and Path(root).is_dir() else None

    async def _icons_dir(self, app):
        now = time.time()
        if getattr(self, "_icons_cache", None) and now - self._icons_cache[0] < 120:
            return self._icons_cache[1]
        found = ""
        try:
            for a in (await self._sup(app, "/addons")).get("addons", []):
                if str(a.get("slug", "")).endswith("_photo_shuffle"):
                    p = str(((await self._sup(app, "/addons/%s/info" % a["slug"])).get("options") or {}).get("svg_output_path") or "")
                    p = re.sub(r"^/(config|homeassistant_config)(?=/|$)", _CFG, p)
                    if p.startswith((_CFG + "/", "/share/", "/media/")) and Path(p).is_dir():
                        found = p
        except Exception as e:  # noqa: BLE001
            log.info("Could not read Photo Hub's icon folder: %s", e)
        self._icons_cache = (now, found)
        return found

    async def lib_list(self, request):
        """Pictures in the SVG maker's folder and Home Assistant's www folder, for the picture picker."""
        src = request.query.get("src", "icons")
        root = await self._lib_root(request.app, src)
        if not root:
            return web.json_response({"ok": True, "files": [], "note": "That folder does not exist yet."})
        want = {"svg"} if request.query.get("only") == "svg" else LIB_EXT
        out = []
        for p in sorted(root.rglob("*")):
            try:
                rel = p.relative_to(root)
            except ValueError:
                continue
            if len(rel.parts) > 4 or any(x.startswith(".") for x in rel.parts):
                continue
            if p.is_file() and p.suffix.lower().lstrip(".") in want and p.stat().st_size <= 8_000_000:
                out.append(str(rel))
            if len(out) >= 600:
                break
        return web.json_response({"ok": True, "files": out, "folder": str(root)})

    # ------------------------------------------------------------ the My icons app (its own folder list)
    ICON_BASES = ("/addon_configs", "/media", "/share")

    def _icon_folder(self, raw):
        """One folder from the icon_paths option: (Path, "") or (None, why not)."""
        p = re.sub(r"^/(config|homeassistant_config)(?=/|$)", _CFG, str(raw).strip().rstrip("/") or "/")
        bases = (_CFG,) + self.ICON_BASES
        if not any(p == b or p.startswith(b + "/") for b in bases):
            return None, "not allowed (only /homeassistant, /share, /media and /addon_configs can be read)"
        try:
            rp = Path(p).resolve()
        except (OSError, RuntimeError):
            return None, "could not be opened"
        if not any(rp == Path(b).resolve() or Path(b).resolve() in rp.parents for b in bases):
            return None, "points outside the folders this add-on may read"
        if not rp.is_dir():
            return None, "was not found"
        return rp, ""

    async def _icon_roots(self, app):
        raw = [x for x in (self._options_now().get("icon_paths") or []) if str(x).strip()]
        if not raw:   # automatic: the SVG maker's save folder from Photo Hub, or the default one
            auto = await self._icons_dir(app) or LIB_DIRS["icons"]
            raw = [auto]
        out, seen = [], set()
        for r in raw[:12]:
            root, why = self._icon_folder(r)
            if root is not None and root in seen:
                continue
            seen.add(root)
            out.append({"path": str(r).strip(), "root": root, "why": why, "auto": not any(str(x).strip() for x in (self._options_now().get("icon_paths") or []))})
        return out

    async def icons_list(self, request):
        """Every SVG in the folders the My icons app may read, with a note for each folder."""
        folders, files, skipped = [], [], 0
        for i, f in enumerate(await self._icon_roots(request.app)):
            info = {"i": i, "path": f["path"], "auto": f["auto"], "count": 0, "other": 0, "error": f["why"]}
            folders.append(info)
            if f["root"] is None:
                continue
            for p in sorted(f["root"].rglob("*"), key=lambda x: str(x).lower()):
                try:
                    rel = p.relative_to(f["root"])
                except ValueError:
                    continue
                if len(rel.parts) > 6 or any(x.startswith(".") for x in rel.parts) or not p.is_file():
                    continue
                ext = p.suffix.lower().lstrip(".")
                if ext == "svg":
                    if p.stat().st_size > 2_000_000:
                        info["other"] += 1
                    elif len(files) < 2000:
                        files.append({"i": i, "f": str(rel)})
                        info["count"] += 1
                elif ext in IMG_TYPES:
                    info["other"] += 1   # png, jpg ...: pictures, but not icon names Home Assistant can use
        return web.json_response({"ok": True, "folders": folders, "files": files, "capped": len(files) >= 2000})

    async def icons_get(self, request):
        try:
            f = (await self._icon_roots(request.app))[int(request.match_info["i"])]
        except (ValueError, IndexError):
            return web.Response(status=404)
        root = f["root"]
        if root is None:
            return web.Response(status=404)
        p = (root / request.match_info["rel"]).resolve()
        if root not in p.parents or p.suffix.lower() != ".svg" or not p.is_file() or p.stat().st_size > 2_000_000:
            return web.Response(status=404)
        return web.Response(body=p.read_bytes(), content_type="image/svg+xml",
                            headers={"Content-Security-Policy": "sandbox; default-src 'none'", "Cache-Control": "max-age=60"})

    async def lib_get(self, request):
        src, rel = request.match_info["src"], request.match_info["rel"]
        root = await self._lib_root(request.app, src)
        if not root:
            return web.Response(status=404)
        p = (root / rel).resolve()
        ext = p.suffix.lower().lstrip(".")
        if root.resolve() not in p.parents or ext not in IMG_TYPES or not p.is_file() or p.stat().st_size > 8_000_000:
            return web.Response(status=404)
        return web.Response(body=p.read_bytes(), content_type=IMG_TYPES[ext],
                            headers={"Content-Security-Policy": "sandbox; default-src 'none'", "Cache-Control": "max-age=300"})

    # ------------------------------------------------------------ add-on options, edited from the page
    def _options_now(self):
        """Everything the add-on runs with (defaults + Configuration tab + settings.json)."""
        return build_effective(self.hm_data.parent)

    def _supervisor_options(self):
        return _read_json(self.hm_data.parent / "options.json")

    async def _push_supervisor(self, app, essential):
        """Save the few Configuration-tab options through the Supervisor. Returns an error text or ''."""
        cur = self._supervisor_options()
        new = {k: v for k, v in cur.items() if k in ESSENTIAL}
        for k in ESSENTIAL:   # the Supervisor wants every option in a save
            new.setdefault(k, DEFAULTS[k])
        new.update(essential)
        try:
            async with app["http"].post(SUP + "/addons/self/options", json={"options": new},
                                        headers={"Authorization": "Bearer " + SUP_TOKEN}, timeout=30) as r:
                j = await r.json()
            if r.status != 200 or j.get("result") == "error":
                return str(j.get("message") or "Home Assistant refused those values.")[:400]
        except Exception as e:  # noqa: BLE001
            return "Could not reach the Supervisor: %s" % str(e)[:200]
        return ""

    async def apply_settings(self, app, changes, clear=()):
        """Essential options go to the Supervisor (Configuration tab); everything else is kept in /data/settings.json."""
        sp = self.hm_data.parent / "settings.json"
        s = _read_json(sp)
        ess = {}
        for k, v in changes.items():
            if k not in DEFAULTS:
                continue
            if (k in SECRET_KEYS) and v in ("", None):
                continue
            if k in ESSENTIAL:
                ess[k] = v
            else:
                s[k] = v
        for k in clear:
            if k in SECRET_KEYS:
                s[k] = ""
        if any(k not in ESSENTIAL for k in changes) or clear:
            try:
                write_private(sp, s)
            except OSError as e:
                return "Could not save the settings: %s" % e
        err = await self._push_supervisor(app, ess) if ess else ""
        build_effective(self.hm_data.parent)
        return err

    async def options_get(self, request):
        o = self._options_now()
        return web.json_response({"ok": True, "options": {
            k: ({"secret_set": bool(v)} if k in SECRET_KEYS else v) for k, v in o.items()}})

    async def options_save(self, request):
        """A secret is only changed when a new value is sent, or cleared when its name is in "clear"."""
        try:
            body = await request.json()
            changes, clear = dict(body.get("changes") or {}), set(body.get("clear") or [])
        except (ValueError, AttributeError):
            return web.json_response({"ok": False, "error": "Bad data"}, status=400)
        err = await self.apply_settings(request.app, changes, clear)
        return web.json_response({"ok": False, "error": err} if err else {"ok": True})

    async def restart_self(self, request):
        try:
            asyncio.get_running_loop().call_later(1.0, lambda: asyncio.ensure_future(self._restart(request.app)))
            return web.json_response({"ok": True})
        except Exception as e:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(e)[:200]})

    async def _restart(self, app):
        try:
            async with app["http"].post(SUP + "/addons/self/restart", headers={"Authorization": "Bearer " + SUP_TOKEN}, timeout=30):
                pass
        except Exception as e:  # noqa: BLE001
            log.warning("Restart failed: %s", e)
