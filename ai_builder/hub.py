"""The Home Assistant Hub parts that sit next to AI Builder:

* runs the old Health Monitor / Home Assistant Manager code (the hm/ folder) as a helper program on a private port and
  passes /manager/... through to it, so it shares this add-on's page and sidebar entry;
* copies the settings of an old Health Monitor add-on over, so nothing has to be filled in again;
* stores the home page's tiles: which are hidden, renamed, their pictures, and your own links.

Nothing here touches AI Builder's own data. Everything it saves is under /data/hm and /data/home."""
import asyncio
import json
import logging
import os
import re
import sys
import time
import urllib.parse
from pathlib import Path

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
SECRET_KEYS = {"ha_token", "files_api_token", "mqtt_password"}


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

    async def find_old(self, app):
        """The Pi Health Monitor / Home Assistant Manager add-on, if installed."""
        for a in (await self._sup(app, "/addons")).get("addons", []):
            if str(a.get("slug", "")).endswith("_pi_health_monitor"):
                return a
        return None

    async def import_old(self, app):
        old = await self.find_old(app)
        if not old:
            return {"ok": False, "error": "The old Health Monitor add-on is not installed, so there is nothing to copy."}
        slug = old["slug"]
        info = await self._sup(app, "/addons/%s/info" % slug)
        opts = info.get("options") or {}
        got = {k: opts[k] for k in ("database_scan", "predownload_core", "launcher_card", "default_radius") if k in opts}
        done = ["its settings"] if got else []
        (self.hm_data / "imported_options.json").write_text(json.dumps(got))
        ents, issues = [], []
        if old.get("state") == "started":
            try:
                async with app["http"].get("http://%s:8099/api/health" % slug.replace("_", "-"), timeout=8) as r:
                    h = await r.json()
                ents, issues = list(h.get("ignored") or []), list(h.get("ignored_issues") or [])
            except Exception as e:  # noqa: BLE001
                log.info("Could not read the old add-on's ignore lists: %s", e)
        note = ""
        for name, items, fname in (("ignored entities", ents, "ignored_entities.json"), ("ignored repairs", issues, "ignored_issues.json")):
            if items:
                p = self.hm_data / fname
                try:
                    have = json.loads(p.read_text())
                except (OSError, ValueError):
                    have = []
                p.write_text(json.dumps(sorted(set(have) | {str(x) for x in items})))
                done.append("%d %s" % (len(items), name))
        if old.get("state") != "started":
            note = " Start the old add-on once and import again to also copy its ignore lists."
        (self.hm_data / "imported").write_text(slug)
        return {"ok": True, "old": slug, "message": "Copied " + (", ".join(done) if done else "nothing new") + " from %s.%s" % (old.get("name") or slug, note)}

    async def auto_import(self, app):
        """Once, a little after start: copy the old add-on's settings if it is there."""
        if (self.hm_data / "imported").exists():
            return
        await asyncio.sleep(25)
        try:
            r = await self.import_old(app)
            log.info("Import from the old Health Monitor: %s", r.get("message") or r.get("error"))
        except Exception as e:  # noqa: BLE001
            log.info("Import from the old Health Monitor skipped: %s", e)

    # ------------------------------------------------------------ home page tiles
    def load_tiles(self):
        try:
            d = json.loads(self.tiles_file.read_text())
        except (OSError, ValueError):
            d = {}
        return {"hidden": list(d.get("hidden") or []), "over": dict(d.get("over") or {}), "custom": list(d.get("custom") or []),
                "order": dict(d.get("order") or {}), "title": str(d.get("title") or ""), "bg": str(d.get("bg") or "")}

    def clean(self, d):
        """Only keep what is well formed, so a bad save can't break the home page."""
        out = {"hidden": [str(x)[:60] for x in (d.get("hidden") or []) if isinstance(x, str)][:200], "over": {}, "custom": [], "order": {},
               "title": str(d.get("title") or "")[:60], "bg": str(d.get("bg") or "")[:300]}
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

    async def old_info(self, request):
        try:
            old = await self.find_old(request.app)
            return web.json_response({"ok": True, "found": bool(old), "name": (old or {}).get("name"), "imported": (self.hm_data / "imported").exists()})
        except Exception as e:  # noqa: BLE001
            return web.json_response({"ok": False, "error": str(e)[:200]})

    async def old_import(self, request):
        try:
            return web.json_response(await self.import_old(request.app))
        except Exception as e:  # noqa: BLE001
            return web.json_response({"ok": False, "error": "Could not import: %s" % str(e)[:200]})

    # ------------------------------------------------------------ pictures already on the system
    def _lib_root(self, src):
        root = LIB_DIRS.get(src)
        return Path(root) if root and Path(root).is_dir() else None

    async def lib_list(self, request):
        """Pictures in the SVG maker's folder and Home Assistant's www folder, for the picture picker."""
        src = request.query.get("src", "icons")
        root = self._lib_root(src)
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
        return web.json_response({"ok": True, "files": out})

    async def lib_get(self, request):
        src, rel = request.match_info["src"], request.match_info["rel"]
        root = self._lib_root(src)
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
        try:
            return json.loads((self.hm_data.parent / "options.json").read_text())
        except (OSError, ValueError):
            return {}

    async def options_get(self, request):
        o = self._options_now()
        return web.json_response({"ok": True, "options": {k: ({"secret_set": bool(v)} if k in SECRET_KEYS else v) for k, v in o.items()}})

    async def options_save(self, request):
        """Save changed options through the Supervisor. Only keys that already exist as options are accepted; a secret is only
        changed when a new value is sent, or cleared when its name is in "clear"."""
        try:
            body = await request.json()
            changes, clear = dict(body.get("changes") or {}), set(body.get("clear") or [])
        except (ValueError, AttributeError):
            return web.json_response({"ok": False, "error": "Bad data"}, status=400)
        o = self._options_now()
        if not o:
            return web.json_response({"ok": False, "error": "Could not read the current options."})
        new = dict(o)
        for k, v in changes.items():
            if k not in o and k not in ("database_scan", "predownload_core", "launcher_card", "default_radius"):
                continue
            if k in SECRET_KEYS and v in ("", None):
                continue
            new[k] = v
        for k in clear:
            if k in SECRET_KEYS:
                new[k] = ""
        try:
            async with request.app["http"].post(SUP + "/addons/self/options", json={"options": new},
                                                headers={"Authorization": "Bearer " + SUP_TOKEN}, timeout=30) as r:
                j = await r.json()
            if r.status != 200 or j.get("result") == "error":
                return web.json_response({"ok": False, "error": str(j.get("message") or "Home Assistant refused those values.")[:400]})
        except Exception as e:  # noqa: BLE001
            return web.json_response({"ok": False, "error": "Could not reach the Supervisor: %s" % str(e)[:200]})
        return web.json_response({"ok": True})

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
