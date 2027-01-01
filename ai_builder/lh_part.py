"""The old Local Hub add-on, now a part of the Hub.

Its code (the lh/ folder) runs as a helper program on a private port, and the Hub passes /lh/... through to it. The three
home page tiles (Local Devices, Home Features, Daily Facts) open its pages. It never runs while the old Local Hub add-on is
running, so two copies never fight over the same Tuya devices, Bluetooth strips and MQTT entities."""
import asyncio
import json
import logging
import os
import sys
import time
from pathlib import Path

import aiohttp
from aiohttp import web

log = logging.getLogger("lh")
LH_PORT = 8765   # private: only the Hub itself talks to it (it is bound to 127.0.0.1)
LH_DIR = Path(__file__).resolve().parent / "lh"
SUP = os.environ.get("SUPERVISOR_API", "http://supervisor")
SUP_TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
# the helper's own option name -> the Hub setting that holds it
OPTION_MAP = {"check_seconds": "lh_check_seconds", "keep_days": "lh_keep_days", "backup_path": "lh_backup_path",
              "backup_every": "lh_backup_every", "backup_keep": "lh_backup_keep", "lookahead_days": "lh_lookahead_days",
              "upcoming_count": "lh_upcoming_count", "refresh_minutes": "lh_refresh_minutes", "combined_days": "lh_combined_days"}
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade",
       "host", "content-length", "content-encoding"}


class LocalPart:
    def __init__(self, hub, data_dir):
        self.hub = hub
        self.dir = Path(data_dir) / "lh"
        self.proc = None
        self.dir.mkdir(parents=True, exist_ok=True)

    # ------------------------------------------------------------ state
    def wanted(self):
        a = self.hub.apps_on()
        return any(a.get(k) for k in ("localdev", "features", "daily"))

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
        """/lh/<anything> goes to the helper program."""
        tail = request.match_info.get("tail", "")
        if not self.wanted():
            if request.method == "GET" and not tail.startswith("api/"):
                raise web.HTTPFound("../")
            return web.json_response({"ok": False, "error": "Local devices is switched off in the Hub options."}, status=503)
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
            if await self.old_running(request.app):
                return web.Response(status=503, text="The old Local Hub add-on is still running, so this one waits. Stop the old Local Hub add-on (Settings > Add-ons) and this page starts by itself.")
            return web.Response(status=503, text="The local devices part is still starting. Try again in a few seconds.")

    def routes(self):
        return [web.route("*", "/lh/{tail:.*}", self.proxy)]
