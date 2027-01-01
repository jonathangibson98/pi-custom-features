"""The old Local Hub add-on, now a part of the Hub.

Its code (the lh/ folder) runs as a helper program on a private port, and the Hub passes /lh/... through to it. The three
home page tiles (Local Devices, Home Features, Daily Facts) open its pages. The first time, "Copy my data" stops the old
Local Hub add-on (it stays installed), copies its data folder here and then starts this copy, so two copies never fight over
the same Tuya devices, Bluetooth strips and MQTT entities."""
import asyncio
import json
import logging
import os
import shutil
import sys
import tarfile
import tempfile
import time
from pathlib import Path

import aiohttp
from aiohttp import web

log = logging.getLogger("lh")
LH_PORT = 8765   # private: only the Hub itself talks to it (it is bound to 127.0.0.1)
LH_DIR = Path(__file__).resolve().parent / "lh"
SUP = os.environ.get("SUPERVISOR_API", "http://supervisor")
SUP_TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
DOCKER_SOCK = os.environ.get("DOCKER_SOCK", "/var/run/docker.sock")
MAX_COPY = 600 * 1024 * 1024
# old add-on option -> the Hub setting that now holds it
OPTION_MAP = {"check_seconds": "lh_check_seconds", "keep_days": "lh_keep_days", "backup_path": "lh_backup_path",
              "backup_every": "lh_backup_every", "backup_keep": "lh_backup_keep", "lookahead_days": "lh_lookahead_days",
              "upcoming_count": "lh_upcoming_count", "refresh_minutes": "lh_refresh_minutes", "combined_days": "lh_combined_days"}
# only filled in when the Hub's own box is still empty
SHARED_MAP = {"mqtt_host": "mqtt_host", "mqtt_port": "mqtt_port", "mqtt_username": "mqtt_user", "mqtt_password": "mqtt_password",
              "wallpaper": "wallpaper", "ai_task_entity": "ai_task_entity"}
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade",
       "host", "content-length", "content-encoding"}


def safe_members(tar):
    """Only plain files and folders under data/, nothing that could land outside the target folder."""
    for m in tar.getmembers():
        parts = Path(m.name).parts
        if not parts or parts[0] != "data" or ".." in parts or m.name.startswith("/") or not (m.isfile() or m.isdir()):
            continue
        rel = Path(*parts[1:]) if len(parts) > 1 else None
        if rel is None or str(rel) in ("options.json",):
            continue
        m.name = str(rel)
        m.mode = 0o600 if m.isfile() else 0o700
        yield m


class LocalPart:
    def __init__(self, hub, data_dir):
        self.hub = hub
        self.dir = Path(data_dir) / "lh"
        self.marker = self.dir / ".ready"
        self.go = asyncio.Event()
        self.proc = None
        self.busy = False
        self.error = ""
        self.dir.mkdir(parents=True, exist_ok=True)

    # ------------------------------------------------------------ state
    def wanted(self):
        a = self.hub.apps_on()
        return any(a.get(k) for k in ("localdev", "features", "daily"))

    def ready(self):
        return self.marker.exists()

    def up(self):
        return bool(self.proc and self.proc.returncode is None)

    async def _sup(self, app, path, method="GET", body=None):
        async with app["http"].request(method, SUP + path, json=body, headers={"Authorization": "Bearer " + SUP_TOKEN}, timeout=aiohttp.ClientTimeout(total=60)) as r:
            try:
                return r.status, (await r.json()).get("data") or {}
            except Exception:  # noqa: BLE001
                return r.status, {}

    async def find_old(self, app):
        try:
            _, d = await self._sup(app, "/addons")
        except Exception as e:  # noqa: BLE001
            log.info("Could not list add-ons: %s", e)
            return None
        for a in d.get("addons", []):
            if str(a.get("slug", "")).endswith("_tuya_local"):
                return a
        return None

    async def status(self, request):
        app = request.app
        old = await self.find_old(app)
        if not self.ready() and not old:
            self.mark("fresh")   # nothing to copy, so just start
        st = "ready" if self.ready() else "old_found"
        return web.json_response({"ok": True, "state": st, "up": self.up(), "busy": self.busy, "error": self.error, "wanted": self.wanted(),
                                  "old": {"slug": old["slug"], "name": old.get("name") or "Local Hub", "state": old.get("state"), "version": old.get("version")} if old else None})

    async def status_boot(self, app):
        """A little after start: with no old Local Hub around there is nothing to copy, so just begin."""
        await asyncio.sleep(20)
        if not self.ready() and not await self.find_old(app):
            self.mark("fresh")

    def mark(self, what):
        self.dir.mkdir(parents=True, exist_ok=True)
        self.marker.write_text("%s %s" % (what, time.strftime("%Y-%m-%d %H:%M")))
        self.go.set()

    # ------------------------------------------------------------ copying the old add-on's data
    async def _docker_copy(self, slug, dest):
        """The old add-on's /data folder as a tar stream straight from Docker (only works while the add-on is running)."""
        if not os.path.exists(DOCKER_SOCK):
            raise RuntimeError("Docker isn't available to this add-on (no docker.sock).")
        conn = aiohttp.UnixConnector(path=DOCKER_SOCK)
        async with aiohttp.ClientSession(connector=conn) as s:
            ref = "addon_%s" % slug
            async with s.get("http://docker/containers/%s/json" % ref) as r0:
                found = r0.status == 200
            if not found:   # the name isn't what we expected: look at what Docker really has
                async with s.get("http://docker/containers/json", params={"all": "true"}) as rl:
                    lst = await rl.json() if rl.status == 200 else []
                names = [n.lstrip("/") for c in lst for n in (c.get("Names") or [])]
                tail = slug.split("_", 1)[-1]
                match = [n for n in names if n == ref or slug in n or (tail in n and n.startswith("addon_"))]
                if match:
                    ref = match[0]
                else:
                    addon_names = sorted(n for n in names if n.startswith("addon_"))
                    raise RuntimeError("Docker has no container for %s. Containers it shows: %s" % (slug, ", ".join(addon_names[:20]) or ("none (%d total)" % len(names))))
            async with s.get("http://docker/containers/%s/archive" % ref, params={"path": "/data"}, timeout=aiohttp.ClientTimeout(total=600)) as r:
                if r.status != 200:
                    raise RuntimeError("Docker refused (%s): %s" % (r.status, (await r.text())[:150]))
                tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".tar")
                size = 0
                try:
                    async for chunk in r.content.iter_chunked(1 << 20):
                        size += len(chunk)
                        if size > MAX_COPY:
                            raise RuntimeError("The old data folder is bigger than 600 MB, which is more than expected, so I stopped.")
                        tmp.write(chunk)
                    tmp.close()
                    def extract():
                        with tarfile.open(tmp.name) as t:
                            t.extractall(dest, members=safe_members(t))
                    await asyncio.get_running_loop().run_in_executor(None, extract)
                finally:
                    try:
                        os.unlink(tmp.name)
                    except OSError:
                        pass

    async def migrate(self, request):
        app = request.app
        if self.busy:
            return web.json_response({"ok": False, "error": "Already copying."}, status=409)
        self.busy, self.error = True, ""
        restore = slug = None
        try:
            old = await self.find_old(app)
            if not old:
                return web.json_response({"ok": False, "error": "The old Local Hub add-on isn't installed, so there is nothing to copy."})
            slug = old["slug"]
            _, info = await self._sup(app, "/addons/%s/info" % slug)
            opts = info.get("options") or {}
            was_started = info.get("state") == "started"
            # Supervisor deletes an add-on's container when it stops, so the data can only be read while it is running.
            if not was_started:
                await self._sup(app, "/addons/%s/start" % slug, "POST")
                for _ in range(60):
                    await asyncio.sleep(1)
                    if (await self._sup(app, "/addons/%s/info" % slug))[1].get("state") == "started":
                        break
                await asyncio.sleep(3)
            restore = "stop" if not was_started else "start"
            dest = Path(tempfile.mkdtemp(prefix="lh_in_", dir=str(self.dir.parent)))
            try:
                await self._docker_copy(slug, dest)
                n = sum(1 for _ in dest.rglob("*") if _.is_file())
                if not n:
                    raise RuntimeError("The old add-on's data folder was empty.")
                shutil.copytree(dest, self.dir, dirs_exist_ok=True)
            finally:
                shutil.rmtree(dest, ignore_errors=True)
            # now stop it, so nothing else talks to your devices and it can't change the data after the copy
            await self._sup(app, "/addons/%s/stop" % slug, "POST")
            for _ in range(40):
                await asyncio.sleep(1)
                if (await self._sup(app, "/addons/%s/info" % slug))[1].get("state") != "started":
                    break
            restore = None
            await self._sup(app, "/addons/%s/options" % slug, "POST", {"boot": "manual"})   # so it doesn't start again at boot and clash with this copy
            changes, cur = {}, self.hub._options_now()
            for k, v in OPTION_MAP.items():
                if opts.get(k) is not None:
                    changes[v] = opts[k]
            for k, v in SHARED_MAP.items():
                if opts.get(k) not in (None, "", 0) and cur.get(v) in (None, "", 1883 if k == "mqtt_port" else None):
                    changes[v] = opts[k]
            port = ((info.get("network") or {}).get("8780/tcp")) or opts.get("party_display_port")
            if port:
                changes["lh_party_port"] = int(port)
            if changes:
                err = await self.hub.apply_settings(app, changes)
                if err:
                    log.warning("Copied the data, but could not save its settings: %s", err)
            self.mark("copied-from-" + slug)
            return web.json_response({"ok": True, "message": "Copied %d files and the settings from %s. It is stopped and set to not start at boot; it is still installed." % (n, old.get("name") or slug)})
        except Exception as e:  # noqa: BLE001
            self.error = str(e)[:300]
            log.warning("Copying from the old Local Hub failed: %s", e)
            if restore and slug:   # put things back how they were
                try:
                    await self._sup(app, "/addons/%s/%s" % (slug, restore), "POST")
                except Exception:  # noqa: BLE001
                    pass
            return web.json_response({"ok": False, "error": self.error + (" The old Local Hub was put back how it was." if restore else "")})
        finally:
            self.busy = False

    async def fresh(self, request):
        """Start with nothing copied. Only allowed while the old add-on is stopped (or not there), so the two never run together."""
        old = await self.find_old(request.app)
        if old and old.get("state") == "started":
            return web.json_response({"ok": False, "error": "The old Local Hub is still running. Stop it first, or use Copy my data (it stops it for you)."})
        self.mark("fresh")
        return web.json_response({"ok": True})

    # ------------------------------------------------------------ running the helper program
    def write_options(self):
        eff = self.hub._options_now()
        o = {"mqtt_host": eff.get("mqtt_host", ""), "mqtt_port": eff.get("mqtt_port", 1883), "mqtt_username": eff.get("mqtt_user", ""),
             "mqtt_password": eff.get("mqtt_password", ""), "wallpaper": eff.get("wallpaper", ""), "ai_task_entity": eff.get("ai_task_entity", ""),
             "party_display_port": int(eff.get("lh_party_port") or 0)}
        for old_key, new_key in OPTION_MAP.items():
            o[old_key] = eff.get(new_key)
        tmp = self.dir / "options.json.tmp"
        tmp.write_text(json.dumps(o))
        os.chmod(tmp, 0o600)
        tmp.replace(self.dir / "options.json")

    async def old_running(self, app):
        old = await self.find_old(app)
        return bool(old and old.get("state") == "started")

    async def run(self, app):
        fails = 0
        while True:
            if not self.ready():
                self.go.clear()
                await self.go.wait()
            if await self.old_running(app):   # never run next to the old add-on
                log.warning("The old Local Hub is running, so this copy waits. Stop it first.")
                await asyncio.sleep(30)
                continue
            started = time.time()
            try:
                self.write_options()
                env = dict(os.environ, TUYA_DATA_DIR=str(self.dir), TUYA_PORT=str(LH_PORT), TUYA_BIND="127.0.0.1", PYTHONUNBUFFERED="1")
                self.proc = await asyncio.create_subprocess_exec(sys.executable, "-u", str(LH_DIR / "run.py"), env=env, cwd=str(LH_DIR),
                                                                 stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
                                                                 stderr=asyncio.subprocess.STDOUT, start_new_session=True)
                async for line in self.proc.stdout:
                    log.info("[local] %s", line.decode("utf-8", "replace").rstrip()[:300])
                await self.proc.wait()
            except asyncio.CancelledError:
                self.stop()
                raise
            except Exception as e:  # noqa: BLE001
                log.warning("Local devices part could not start: %s", e)
            fails = fails + 1 if time.time() - started < 30 else 0
            await asyncio.sleep(min(5 * 2 ** fails, 120))

    def stop(self):
        if self.proc and self.proc.returncode is None:
            try:
                os.killpg(self.proc.pid, 15)
            except OSError:
                pass

    async def stdin_line(self, app, line):
        """hassio.addon_stdin text meant for Party Lights ('party on', 'disco', 'off', 'game power_hour on')."""
        if not self.up():
            return
        try:
            async with app["http"].post("http://127.0.0.1:%d/f/party/api/stdin" % LH_PORT, json={"line": line}, timeout=aiohttp.ClientTimeout(total=10)):
                pass
        except Exception as e:  # noqa: BLE001
            log.info("Could not pass %r on to Party Lights: %s", line, e)

    # ------------------------------------------------------------ the pages
    async def proxy(self, request):
        """/lh/<anything> goes to the helper program. Until the data is copied, people get the setup page."""
        tail = request.match_info.get("tail", "")
        if not self.ready() or not self.wanted():
            if request.method == "GET" and not tail.startswith("api/"):
                raise web.HTTPFound("../lhsetup")
            return web.json_response({"ok": False, "error": "Local devices isn't set up yet."}, status=503)
        url = "http://127.0.0.1:%d/%s" % (LH_PORT, tail)
        headers = {k: v for k, v in request.headers.items() if k.lower() not in HOP and k.lower() not in ("cookie", "authorization", "x-ingress-path")}
        try:
            async with request.app["http"].request(request.method, url, params=request.rel_url.query, data=await request.read() or None,
                                                   headers=headers, allow_redirects=False, timeout=aiohttp.ClientTimeout(total=180)) as r:
                data = await r.read()
                out = {k: v for k, v in r.headers.items() if k.lower() not in HOP}
                out["Cache-Control"] = "no-store"
                loc = out.get("Location")
                if loc:
                    out["Location"] = loc
                return web.Response(body=data, status=r.status, headers=out)
        except Exception:  # noqa: BLE001
            return web.Response(status=503, text="The local devices part is still starting. Try again in a few seconds.")

    def routes(self):
        return [web.get("/api/lh/status", self.status), web.post("/api/lh/migrate", self.migrate), web.post("/api/lh/fresh", self.fresh),
                web.route("*", "/lh/{tail:.*}", self.proxy)]
