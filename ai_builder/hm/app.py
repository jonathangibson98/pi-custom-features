import urllib.parse
import json, os, time, threading, shutil, socket, http.client, urllib.request
from urllib.parse import urlparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from concurrent.futures import ThreadPoolExecutor

import checks
import launcher_card
import recorder_cfg
import manager
import zones

TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
API = "http://supervisor"
INTERVAL = 5
PORT = int(os.environ.get("PORT", "8099"))

# Runs as a Home Assistant add-on when a Supervisor token is present,
# otherwise as a plain Docker / docker compose container.
MODE = "supervisor" if TOKEN else "docker"
DOCKER_HOST = os.environ.get("DOCKER_HOST", "unix:///var/run/docker.sock")
DISK_PATH = os.environ.get("DISK_PATH", "/data" if MODE == "supervisor" else "/")
cache = {"ready": False, "mode": MODE}
prev = {"idle": None, "total": None}

THROTTLE = {
    0: "Under-voltage NOW", 1: "Freq capped NOW", 2: "Throttled NOW", 3: "Soft temp limit NOW",
    16: "Under-voltage since boot", 17: "Freq capped since boot",
    18: "Throttled since boot", 19: "Soft temp limit since boot",
}


def sup(path):
    req = urllib.request.Request(API + path, headers={"Authorization": "Bearer " + TOKEN})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.load(r).get("data", {})


class UnixHTTPConnection(http.client.HTTPConnection):
    def __init__(self, path, timeout=20):
        super().__init__("localhost", timeout=timeout)
        self.unix_path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.unix_path)


def docker_get(path):
    u = urlparse(DOCKER_HOST)
    if u.scheme == "unix":
        conn = UnixHTTPConnection(u.path)
    else:  # tcp://host:port, e.g. a docker-socket-proxy
        conn = http.client.HTTPConnection(u.hostname, u.port or 2375, timeout=20)
    try:
        conn.request("GET", path)
        r = conn.getresponse()
        data = r.read()
        if r.status != 200:
            raise RuntimeError(f"docker API {path} -> HTTP {r.status}")
        return json.loads(data)
    finally:
        conn.close()


def docker_post(path, timeout=900):
    u = urlparse(DOCKER_HOST)
    conn = UnixHTTPConnection(u.path, timeout) if u.scheme == "unix" else \
        http.client.HTTPConnection(u.hostname, u.port or 2375, timeout=timeout)
    try:
        conn.request("POST", path)
        r = conn.getresponse()
        data = r.read()
        if r.status != 200:
            raise RuntimeError(f"docker API {path} -> HTTP {r.status}: {data[:200]!r}")
        return json.loads(data or b"{}")
    finally:
        conn.close()


# ---------------------------------------------------------------- junk cleanup
# Clears what piles up on a Pi: Docker build cache from add-ons built on it, old add-on images
# left after updates, and old Alexa voice clips. Run from the page, or monthly from Home Assistant:
#   action: hassio.addon_stdin  data: {addon: <this add-on>, input: cleanup}
CLEAN_FILE = os.path.join(os.environ.get("DATA_DIR", "/data"), "cleanup.json")
CLIP_DIRS = [d for d in ("/homeassistant/www/alexa_tts", "/config/www/alexa_tts") if os.path.isdir(d)]
CLIP_DAYS = 30
clean_lock = threading.Lock()


def load_clean():
    try:
        with open(CLEAN_FILE) as f:
            return json.load(f)
    except Exception:
        return {}


def gb(n):
    return f"{n / 1e9:.1f} GB" if n >= 1e8 else f"{n / 1e6:.0f} MB"


def run_cleanup(source="page"):
    if not clean_lock.acquire(blocking=False):
        return {"running": True}
    out = {"t": time.time(), "source": source, "steps": [], "freed": 0, "ok": True}
    cache["cleanup_running"] = True
    try:
        if os.path.exists(urlparse(DOCKER_HOST).path) or urlparse(DOCKER_HOST).scheme != "unix":
            for label, path, key in (("Docker build cache", "/build/prune?all=1", "SpaceReclaimed"),
                                     ("Old add-on images", '/images/prune?filters={"dangling":["true"]}', "SpaceReclaimed")):
                try:
                    n = int(docker_post(path.replace('"', "%22")).get(key) or 0)
                    out["freed"] += n
                    out["steps"].append(f"{label}: {gb(n)}")
                except Exception as e:
                    out["ok"] = False
                    out["steps"].append(f"{label}: failed ({e})")
        else:
            out["steps"].append("Docker leftovers: skipped (turn off Protection mode for this add-on to allow it)")
        cutoff, n_files, n_bytes = time.time() - CLIP_DAYS * 86400, 0, 0
        for d in CLIP_DIRS:
            for name in os.listdir(d):
                f = os.path.join(d, name)
                try:
                    st = os.stat(f)
                    if os.path.isfile(f) and st.st_mtime < cutoff:
                        os.remove(f)
                        n_files, n_bytes = n_files + 1, n_bytes + st.st_size
                except OSError:
                    pass
        out["freed"] += n_bytes
        if CLIP_DIRS:
            out["steps"].append(f"Alexa voice clips older than {CLIP_DAYS} days: {n_files} ({gb(n_bytes)})")
    finally:
        cache["cleanup_running"] = False
        clean_lock.release()
    out["freed_text"] = gb(out["freed"])
    try:
        with open(CLEAN_FILE, "w") as f:
            json.dump(out, f)
    except OSError:
        pass
    cache["cleanup"] = out
    print(f"[cleanup] {source}: freed {out['freed_text']} | " + " | ".join(out["steps"]), flush=True)
    return out


# ---------------------------------------------------------------- Core update pre-download
# Home Assistant installs a Core update by pulling its Docker image, which is the slow part. This pulls the new image
# ahead of time, any time you like (or automatically, with the predownload_core option), so pressing Update later only
# has to unpack and restart. From Home Assistant:  action: hassio.addon_stdin  data: {addon: <this add-on>, input: predownload}
core_lock = threading.Lock()
MIN_FREE = 2.5e9  # a Core image is about 0.6 GB to download and 1.5 GB unpacked


def docker_ok():
    u = urlparse(DOCKER_HOST)
    return os.path.exists(u.path) if u.scheme == "unix" else True


def docker_stream_post(path, timeout=3600):
    """POST that streams JSON lines back (an image pull). Yields each line, decoded."""
    u = urlparse(DOCKER_HOST)
    conn = UnixHTTPConnection(u.path, timeout) if u.scheme == "unix" else \
        http.client.HTTPConnection(u.hostname, u.port or 2375, timeout=timeout)
    try:
        conn.request("POST", path)
        r = conn.getresponse()
        if r.status != 200:
            raise RuntimeError(f"docker API {path} -> HTTP {r.status}: {r.read()[:200]!r}")
        for raw in r:
            raw = raw.strip()
            if raw:
                try:
                    yield json.loads(raw)
                except ValueError:
                    continue
    finally:
        conn.close()


def pull_percent(layers):
    """Overall download progress, 0 to 100, from {layer id: [bytes so far, bytes total]}."""
    tot = sum(t for _, t in layers.values())
    return int(100 * sum(min(c, t) for c, t in layers.values()) / tot) if tot else 0


def core_status():
    """What the page needs: the installed and the newest Core version, and whether the newest image is already here."""
    i = sup("/core/info")
    image, latest = i.get("image") or "", i.get("version_latest") or ""
    present = False
    if image and latest and docker_ok():
        try:
            docker_get(f"/images/{image}:{latest}/json")
            present = True
        except Exception:  # noqa: BLE001
            present = False
    return {"image": image, "current": i.get("version"), "latest": latest, "update_available": bool(i.get("update_available")),
            "present": present}


def run_core_download(source="page"):
    if not core_lock.acquire(blocking=False):
        return
    st = cache.setdefault("core_dl", {})
    try:
        st.update(state="running", pct=0, msg="Checking…", source=source, t=time.time(), docker=docker_ok())
        info = core_status()
        st.update({k: info[k] for k in ("current", "latest", "update_available", "present")})
        if not info["update_available"]:
            return st.update(state="idle", msg=f"Home Assistant Core is up to date ({info['current']}).")
        if info["present"]:
            return st.update(state="done", pct=100, msg=f"{info['latest']} is already downloaded. Update from Settings > Updates.")
        if not docker_ok():
            return st.update(state="error", msg="No access to Docker. Turn off Protection mode for this add-on, then try again.")
        free = shutil.disk_usage(DISK_PATH).free
        if free < MIN_FREE:
            return st.update(state="error", msg=f"Only {gb(free)} free. A Core update needs about {gb(MIN_FREE)}. Run Junk cleanup first.")
        layers = {}
        q = "fromImage=%s&tag=%s" % (info["image"], info["latest"])
        st.update(msg=f"Downloading {info['latest']}…")
        for ev in docker_stream_post("/images/create?" + q):
            if ev.get("error"):
                raise RuntimeError(ev["error"])
            lid, det, status = ev.get("id"), ev.get("progressDetail") or {}, ev.get("status") or ""
            if lid and det.get("total"):
                layers[lid] = [det.get("current") or 0, det["total"]]
            elif lid and layers.get(lid) and status in ("Download complete", "Pull complete", "Extracting"):
                layers[lid][0] = layers[lid][1]
            if status.startswith("Extracting") and layers and pull_percent(layers) >= 99:
                st["msg"] = f"Unpacking {info['latest']}…"
            st["pct"] = min(99, pull_percent(layers))
        info = core_status()
        if info["present"]:
            st.update(state="done", pct=100, present=True, msg=f"{info['latest']} is downloaded. Update from Settings > Updates and it will be quick.")
        else:
            raise RuntimeError("the download finished but the image is not there")
    except Exception as e:  # noqa: BLE001
        st.update(state="error", msg=f"Download failed: {e}", failed_for=st.get("latest"))
    finally:
        core_lock.release()
        print(f"[core download] {source}: {st.get('state')} | {st.get('msg')}", flush=True)


def core_check():
    """Every 10 minutes: refresh what the page shows, and start the download by itself if the option is on."""
    if core_lock.locked():
        return
    st = cache.setdefault("core_dl", {"state": "idle", "pct": 0, "msg": ""})
    info = core_status()
    st.update({k: info[k] for k in ("current", "latest", "update_available", "present")}, docker=docker_ok())
    if st.get("state") == "done" and not info["update_available"]:
        st.update(state="idle", pct=0, msg="")
    if (options().get("predownload_core") and info["update_available"] and not info["present"] and docker_ok()
            and st.get("failed_for") != info["latest"]):
        threading.Thread(target=run_core_download, args=("automatic",), daemon=True).start()


def stdin_listener():
    import sys
    for line in sys.stdin:
        cmd = line.strip().strip('"').lower()
        if cmd in ("cleanup", "clean", "junk"):
            threading.Thread(target=run_cleanup, args=("Home Assistant",), daemon=True).start()
        elif cmd in ("predownload", "download", "core"):
            threading.Thread(target=run_core_download, args=("Home Assistant",), daemon=True).start()


def docker_row(c):
    try:
        s = docker_get(f"/containers/{c['Id']}/stats?stream=false")
        cpu, pre = s.get("cpu_stats", {}), s.get("precpu_stats", {})
        cpu_d = cpu.get("cpu_usage", {}).get("total_usage", 0) - pre.get("cpu_usage", {}).get("total_usage", 0)
        sys_d = cpu.get("system_cpu_usage", 0) - pre.get("system_cpu_usage", 0)
        # share of the whole host's CPU, same scale as the host CPU card
        cpu_pct = 100.0 * cpu_d / sys_d if cpu_d > 0 and sys_d > 0 else 0.0
        ms = s.get("memory_stats", {})
        st = ms.get("stats", {})
        cache = st.get("inactive_file", st.get("total_inactive_file", st.get("cache", 0)))
        mem = max(ms.get("usage", 0) - cache, 0)
        limit = ms.get("limit") or 0
        net = s.get("networks") or {}
        return {
            "name": (c.get("Names") or [c["Id"][:12]])[0].lstrip("/"), "slug": c["Id"][:12],
            "cpu": round(cpu_pct, 1), "mem": mem,
            "mem_pct": round(100 * mem / limit, 1) if limit else 0,
            "rx": sum(n.get("rx_bytes", 0) for n in net.values()),
            "tx": sum(n.get("tx_bytes", 0) for n in net.values()),
        }
    except Exception:
        return None


def docker_rows():
    containers = docker_get("/containers/json")  # running containers only
    with ThreadPoolExecutor(16) as ex:  # each stats call blocks ~1s for its 2nd sample
        return [r for r in ex.map(docker_row, containers) if r]


def read(path, default=None):
    try:
        with open(path) as f:
            return f.read().strip()
    except Exception:
        return default


def cpu_percent():
    v = [int(x) for x in read("/proc/stat").split("\n")[0].split()[1:]]
    idle, total = v[3] + v[4], sum(v)
    pct = 0.0
    if prev["total"] is not None and total > prev["total"]:
        pct = 100.0 * (1 - (idle - prev["idle"]) / (total - prev["total"]))
    prev["idle"], prev["total"] = idle, total
    return round(max(pct, 0), 1)


def meminfo():
    m = {}
    for line in read("/proc/meminfo", "").split("\n"):
        k, _, v = line.partition(":")
        if v:
            m[k] = int(v.split()[0]) * 1024
    used = m.get("MemTotal", 0) - m.get("MemAvailable", 0)
    return {
        "total": m.get("MemTotal", 0), "used": used,
        "pct": round(100 * used / m["MemTotal"], 1) if m.get("MemTotal") else 0,
        "swap_total": m.get("SwapTotal", 0), "swap_used": m.get("SwapTotal", 0) - m.get("SwapFree", 0),
    }


def throttle():
    for p in ("/sys/devices/platform/soc/soc:firmware/get_throttled",
              "/sys/devices/platform/soc/soc:firmware/rpi-hwmon/get_throttled"):
        raw = read(p)
        if raw is not None:
            try:
                val = int(raw, 16)
            except ValueError:
                continue
            return {"available": True, "raw": hex(val), "flags": [t for b, t in THROTTLE.items() if val & (1 << b)]}
    return {"available": False, "raw": None, "flags": []}


def pick(s):
    return {
        "cpu": round(s.get("cpu_percent", 0) or 0, 1),
        "mem": s.get("memory_usage", 0) or 0,
        "mem_pct": round(s.get("memory_percent", 0) or 0, 1),
        "rx": s.get("network_rx", 0) or 0,
        "tx": s.get("network_tx", 0) or 0,
    }


def one(name, slug, path):
    try:
        return {"name": name, "slug": slug, **pick(sup(path))}
    except Exception:
        return None


def collect():
    t = read("/sys/class/thermal/thermal_zone0/temp")
    temp_c = round(int(t) / 1000, 1) if t else None
    freq = read("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq")
    load = (read("/proc/loadavg", "0 0 0").split()[:3])
    disk = {}
    if MODE == "supervisor":
        try:
            h = sup("/host/info")
            disk = {"total": h.get("disk_total"), "used": h.get("disk_used")}
        except Exception:
            pass
    if not disk.get("total"):
        u = shutil.disk_usage(DISK_PATH)
        disk = {"total": round(u.total / 1e9, 1), "used": round(u.used / 1e9, 1)}
    disk["pct"] = round(100 * disk["used"] / disk["total"], 1) if disk["total"] else 0

    if MODE == "supervisor":
        jobs = [("Home Assistant Core", "core", "/core/stats"), ("Supervisor", "supervisor", "/supervisor/stats")]
        try:
            for a in sup("/addons").get("addons", []):
                if a.get("state") == "started":
                    jobs.append((a["name"], a["slug"], f"/addons/{a['slug']}/stats"))
        except Exception:
            pass
        with ThreadPoolExecutor(6) as ex:
            rows = [r for r in ex.map(lambda j: one(*j), jobs) if r]
    else:
        try:
            rows = docker_rows()
            cache.pop("docker_error", None)
        except Exception as e:  # keep host metrics working without the socket
            rows = []
            cache["docker_error"] = str(e)
    rows.sort(key=lambda r: r["cpu"], reverse=True)

    return {
        "ready": True, "ts": time.time(), "mode": MODE,
        "cpu": cpu_percent(), "cores": os.cpu_count(),
        "freq_mhz": round(int(freq) / 1000) if freq else None,
        "temp_c": temp_c, "temp_f": round(temp_c * 9 / 5 + 32, 1) if temp_c is not None else None,
        "load": [float(x) for x in load],
        "uptime": float(read("/proc/uptime", "0").split()[0]),
        "mem": meminfo(), "disk": disk, "throttle": throttle(), "addons": rows,
    }


IMPORTABLE = {"database_scan": True, "predownload_core": False, "launcher_card": True, "default_radius": 100}


def options():
    """The add-on's options. A value still at its default is replaced by the one imported from the old Health Monitor add-on, if any."""
    try:
        with open("/data/options.json") as f:
            o = json.load(f)
    except Exception:
        o = {}
    try:
        with open(os.path.join(os.environ.get("DATA_DIR", "/data"), "imported_options.json")) as f:
            imp = json.load(f)
        for k, d in IMPORTABLE.items():
            if k in imp and o.get(k, d) == d:
                o[k] = imp[k]
    except Exception:
        pass
    return o


def slow_checks():
    """The deeper checks run every 10 minutes, the database scan twice a day. Each in its own thread so the live numbers never wait."""
    last_db = 0
    time.sleep(20)
    while True:
        if MODE == "supervisor":
            try:
                checks.run_all(dict(cache))
            except Exception as e:  # noqa: BLE001
                print("Health checks failed:", e, flush=True)
            if time.time() - last_db > checks.DB_SCAN_EVERY * 2 and options().get("database_scan", True):
                last_db = time.time()
                threading.Thread(target=checks.db_scan, daemon=True).start()
            try:
                core_check()
            except Exception as e:  # noqa: BLE001
                print("Core update check failed:", e, flush=True)
        time.sleep(600)


def sampler():
    n = 0
    while True:
        try:
            cache.update(collect())
            cache.pop("error", None)
            if n % 12 == 0:  # one history point a minute
                checks.record(cache)
            n += 1
        except Exception as e:
            cache["error"] = str(e)
        time.sleep(INTERVAL)


HTML = r"""<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Home Assistant Manager</title><script>if(/[?&]embed=1/.test(location.search))document.write("<style>.tabs,h1{display:none!important}</style>")</script><style>
*{box-sizing:border-box}body{margin:0;padding:14px;font-family:-apple-system,Segoe UI,Roboto,sans-serif;
background:linear-gradient(160deg,#0d0d0d,#1a1a2e);color:#eee;min-height:100vh}
h1{font-size:20px;margin:0 0 12px}h2{font-size:15px;margin:18px 0 8px;color:#aaa}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.card{background:#ffffff0d;border:1px solid #ffffff14;border-radius:12px;padding:12px}
.lbl{font-size:12px;color:#999}.val{font-size:24px;font-weight:600;margin:2px 0 6px}.sub{font-size:12px;color:#888}
.bar{height:6px;background:#ffffff14;border-radius:3px;overflow:hidden}.bar i{display:block;height:100%}
table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;color:#888;font-weight:500;padding:6px 4px}
td{padding:7px 4px;border-top:1px solid #ffffff10}.r{text-align:right}.warn{color:#ffb703}.bad{color:#ff4d6d}.ok{color:#2ec4b6}
.wrap{overflow-x:auto}
button{font:inherit;font-weight:600;padding:9px 16px;border-radius:10px;border:0;background:#2ec4b6;color:#04121c;cursor:pointer}button:disabled{opacity:.6;cursor:default}
button.ghost{background:#ffffff14;color:inherit}.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.grow{flex:1;min-width:0}
.score{display:flex;gap:16px;align-items:center}.big{font-size:44px;font-weight:700;min-width:78px;text-align:center}
.chk{display:flex;gap:10px;padding:10px 12px;margin-top:8px;border-radius:10px;background:#ffffff0a;border:1px solid #ffffff10}
.chk .dot{width:10px;height:10px;border-radius:50%;margin-top:6px;flex:none}.chk b{font-weight:600}.chk .fix{font-size:12px;color:#aaa;margin-top:3px}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}.spark{width:100%;height:60px;display:block;margin:6px 0}
details.card{margin-bottom:8px}summary{cursor:pointer;font-weight:600}.mono{font-family:ui-monospace,Menlo,monospace;font-size:12px;word-break:break-all}
pre{white-space:pre-wrap;background:#00000040;border-radius:8px;padding:10px;font-size:12px}.aiout{white-space:pre-wrap;margin-top:10px;line-height:1.5}
</style><!-- ha-mobile v1.1.0: copied from .shared/ha-mobile.css, edit it there -->
<style id="ha-mobile">
/* HA Mobile v1.1.0
 * Shared phone fixes for every add-on page, tuned for the Home Assistant iPhone app.
 * Copied into each page by .shared/sync_mobile.py: edit it here, then run .shared/sync.sh.
 * Rules use :where() (no specificity), so a page's own styles always win; only the
 * font-size rule that stops iOS zooming into text fields is forced.
 */
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
:where(body){overflow-wrap:break-word} /* long words and error text wrap instead of widening the page */
:where(img,video,canvas){max-width:100%}
:where(img,video){height:auto}
:where(pre){max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
:where(code,a,td,th,li,p){overflow-wrap:anywhere}
:where(table){max-width:100%}
@media (max-width:760px){
  /* iOS zooms the whole page into any text field under 16px; this stops it */
  input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]):not([type=button]):not([type=submit]),
  select,textarea{font-size:16px!important}
  /* the page never scrolls sideways: only up and down (and pinch) */
  html,body{max-width:100%;overflow-x:hidden}
  html{touch-action:pan-y pinch-zoom}
  /* wide tables scroll sideways instead of stretching the page */
  :where(table){display:block;overflow-x:auto;-webkit-overflow-scrolling:touch}
  /* rows of tabs scroll sideways instead of getting cut off */
  :where(.tabs,.subtabs,.seg,[role=tablist]){flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none;max-width:100%}
  :where(.tabs,.subtabs,.seg,[role=tablist])::-webkit-scrollbar{display:none}
  :where(.tabs,.subtabs,.seg,[role=tablist])>*{flex-shrink:0}
  :where(dialog,.modal,.dialog,.sheet){max-width:calc(100vw - 16px)}
}
@media (pointer:coarse){
  /* finger-sized targets (Apple's guideline is 44pt) */
  :where(button,.btn,[role=tab],[role=button],select,summary){min-height:40px}
  :where(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file])){min-height:40px}
  :where(input[type=checkbox],input[type=radio]){width:20px;height:20px}
  :where(input[type=range]){min-height:32px}
  :where(a[href="backups"]){display:inline-block;padding:10px 12px} /* the Backups link at the bottom of each page */
  :where(a,button,summary,label,[role=button]){-webkit-tap-highlight-color:transparent;touch-action:manipulation}
}
</style>
<!-- /ha-mobile -->
</head><body>
<!-- ha-theme v1.3.0: copied from .shared/ha-theme.js, edit it there -->
<script>
window.__hbAddon = "pi_health_monitor";
/* HA Theme Bridge v1.3.0
 * Makes an add-on web UI follow the active Home Assistant theme (colors, dark/light,
 * dashboard wallpaper, glass blur, card corners and shadows) and updates live when
 * the theme changes. It reads the theme from the Home Assistant page that holds the
 * add-on (ingress runs on the same origin) and remaps this page's own colors to it.
 * Opened outside Home Assistant it does nothing, so the page keeps its own look.
 * Wallpaper, first match wins: the add-on's own "wallpaper" option (Configuration tab), then the
 * shared add-on wallpaper picked in Photo Hub (/local/addon-wallpaper/wallpaper.json), then the theme's.
 * The add-on option:
 *   empty = use the theme's wallpaper, "none" = no wallpaper, or an image:
 *   /local/pic.jpg (= /config/www/pic.jpg), just pic.jpg, /config/www/..., or https://...
 * Readability: over a wallpaper it measures the picture's bright and dark areas and dims (dark
 * themes) or lightens (light themes) it just enough for text to reach a 4.5:1 contrast.
 * Opt out on a page: <html data-ha-theme-off>
 * Variables you can use in new pages: --hb-bg --hb-card --hb-text --hb-text2 --hb-line
 * --hb-primary --hb-accent --hb-on --hb-error --hb-warning --hb-success --hb-field,
 * plus every core HA variable (--primary-color, --card-background-color, ...).
 */
(function () {
  'use strict';
  if (window.__haThemeBridge) return;
  window.__haThemeBridge = 1;
  var doc = document, root = doc.documentElement;
  if (root.hasAttribute('data-ha-theme-off')) return;

  /* ---------- find the Home Assistant window above us ---------- */
  var HA = null;
  try {
    var w = window;
    while (w.parent && w.parent !== w) {
      w = w.parent;
      if (w.document && w.document.querySelector('home-assistant')) HA = w;
    }
  } catch (e) { /* cross-origin parent: stop climbing */ }
  if (!HA) return;
  var nested = window.parent !== HA;

  /* ---------- color helpers ---------- */
  function parse(c) {
    if (!c) return null;
    c = String(c).trim().toLowerCase();
    var m;
    if (c.charAt(0) === '#') {
      var h = c.slice(1);
      if (!/^[0-9a-f]+$/.test(h)) return null;
      if (h.length === 3 || h.length === 4) h = h.replace(/./g, '$&$&');
      if (h.length !== 6 && h.length !== 8) return null;
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16),
        h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
    }
    if ((m = c.match(/^rgba?\(([^)]+)\)$/))) {
      var p = m[1].split(/[\s,\/]+/).filter(Boolean);
      if (p.length < 3) return null;
      var f = function (v, alpha) {
        return /%$/.test(v) ? parseFloat(v) * (alpha ? 0.01 : 2.55) : parseFloat(v);
      };
      var out = [f(p[0]), f(p[1]), f(p[2]), p.length > 3 ? f(p[3], 1) : 1];
      for (var i = 0; i < 4; i++) if (isNaN(out[i])) return null;
      return out;
    }
    if (c === 'white') return [255, 255, 255, 1];
    if (c === 'black') return [0, 0, 0, 1];
    if (c === 'transparent') return [0, 0, 0, 0];
    return null;
  }
  function info(c) {
    var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), ch = mx - mn, h = 0;
    if (ch) {
      if (mx === r) h = ((g - b) / ch) % 6;
      else if (mx === g) h = (b - r) / ch + 2;
      else h = (r - g) / ch + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return { l: (mx + mn) / 2, ch: ch, h: h, a: c[3] };
  }
  /* greys, plus the dark navy/indigo shades many dark UIs use as their "grey" */
  function isNeutral(i) {
    return i.ch < 0.12 || (i.ch < 0.2 && i.h >= 200 && i.h <= 290 && (i.l < 0.32 || i.l > 0.85));
  }
  function lum(c) { return c ? (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 : 0; }
  function rgbStr(c) { return Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]); }
  function hueRole(h) {
    return (h < 15 || h >= 335) ? 'error' : h < 65 ? 'warning' : h < 170 ? 'success' : 'primary';
  }
  function tint(role, a) { return 'rgba(var(--hb-' + role + '-rgb),' + (Math.round(a * 1000) / 1000) + ')'; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  var probe = null;
  function toRGB(v) {
    v = (v || '').trim();
    if (!v) return null;
    var p = parse(v);
    if (p) return p;
    if (!probe) {
      probe = doc.createElement('i');
      probe.style.display = 'none';
      (doc.body || root).appendChild(probe);
    }
    probe.style.color = '';
    probe.style.color = v;
    if (!probe.style.color) return null;
    return parse(getComputedStyle(probe).color);
  }

  /* ---------- what the page looked like before we touched it ---------- */
  var REFS = { dark: { b: 0.08, t: 0.92 }, light: { b: 0.96, t: 0.12 } };
  var designScheme = 'dark';
  (function measure() {
    var el = doc.body || root, cs = getComputedStyle(el);
    var txt = parse(cs.color), bg = parse(cs.backgroundColor);
    if (!bg || bg[3] < 0.5) bg = parse(getComputedStyle(root).backgroundColor);
    if (txt) designScheme = info(txt).l > 0.5 ? 'dark' : 'light';
    else if (bg && bg[3] > 0.5) designScheme = info(bg).l < 0.5 ? 'dark' : 'light';
    var ref = REFS[designScheme];
    if (txt) ref.t = info(txt).l;
    if (bg && bg[3] > 0.5 && Math.abs(info(bg).l - ref.t) > 0.3) ref.b = info(bg).l;
  })();

  /* ---------- color rewriting rules ---------- */
  var COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/g;
  var cardVars = {}, solidVars = {}, pageVars = {};

  function lastCompound(sel) {
    return (sel || '').split(',').map(function (s) {
      var parts = s.trim().split(/\s*[\s>+~]\s*/);
      return parts[parts.length - 1] || '';
    });
  }
  function kindOf(sel) {
    var lasts = lastCompound(sel), k = '';
    for (var i = 0; i < lasts.length; i++) {
      var s = lasts[i].toLowerCase();
      if (/^(html|body|:root)\b/.test(s)) return 'page';
      if (/\.(overlay|backdrop|scrim|mask|shade|sheet|modal|lightbox)\b|::backdrop/.test(s)) return 'scrim';
      if (/^(input|select|textarea)\b|\.(input|field-input|textfield)\b/.test(s)) k = k || 'input';
      else if (/^(header|nav|footer)\b|\.(top|topbar|nav|navbar|header|footer|bar|toolbar|appbar|bottom|tabbar|savebar)\b/.test(s)) k = k || 'bar';
      else if (/\.(card|panel|surface|sheet|modal|dialog|popup|menu|toast|drawer|pane|tile)\b|^(dialog|details)\b/.test(s)) k = k || 'card';
    }
    return k;
  }
  function ctxOf(p) {
    if (/^background(-color|-image)?$/.test(p)) return 'bg';
    if (p === 'color' || p === 'caret-color' || p === '-webkit-text-fill-color' || p === 'text-decoration-color') return 'text';
    if (/^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?-color$/.test(p) || p === 'outline-color' || p === 'column-rule-color') return 'line';
    if (p === 'accent-color') return 'accent';
    return '';
  }

  /* returns {v, solid, card} or null to leave the color alone */
  function mapColor(c, ctx, ref, kind) {
    var i = info(c), a = i.a, dark = ref.b < 0.5;
    if (a === 0) return null;
    var span = ref.t - ref.b, t = span ? (i.l - ref.b) / span : 0, at = Math.abs(t);
    var neutral = isNeutral(i) || (ctx === 'line' && i.ch < 0.26 && (dark ? i.l < 0.45 : i.l > 0.6));
    if (neutral) {
      if (a < 0.98) {
        if (t > 0.5) return { v: tint('text', a) };            /* light-on-dark wash -> text tint */
        if (ctx !== 'bg' || kind === 'scrim') return null;     /* overlays and shadows stay */
        if (i.l < 0.05 && a < 0.5) return { v: 'var(--hb-inset)' };  /* black wash = inset box */
        if (i.l < 0.05) return null;
        if (kind === 'bar' || a > 0.8) return { v: 'var(--hb-bar)', card: true };
        if (kind === 'card' || a > 0.4) return { v: 'var(--hb-card)', card: true };
        return { v: 'var(--hb-inset)' };
      }
      if (ctx === 'text') return { v: t > 0.72 ? 'var(--hb-text)' : 'var(--hb-text2)' };
      if (ctx === 'line') return { v: 'var(--hb-line)' };
      if (ctx === 'accent') return { v: 'var(--hb-primary)' };
      if (kind === 'page') return { v: 'var(--hb-bg)' };
      if (kind === 'input') return { v: 'var(--hb-field)' };
      if (kind === 'bar') return { v: 'var(--hb-bar)', card: true };
      if (kind === 'card' && t < 0.45) return { v: 'var(--hb-card)', card: true };
      if (at < 0.04) return { v: 'var(--hb-inset)' };
      if (t > 0.6) return null;                                 /* bright chip on dark page: leave */
      return { v: tint('text', clamp(0.03 + at * 0.4, 0.05, 0.16)) };
    }
    var role = hueRole(i.h);
    if (a < 0.98) return { v: tint(role, a) };
    if (ctx === 'bg') {
      if (dark ? i.l < 0.3 : i.l > 0.82) return { v: tint(role, 0.2) };   /* tinted note/chip bg */
      return { v: 'var(--hb-' + role + ')', solid: true };
    }
    return { v: 'var(--hb-' + role + ')' };
  }

  var SEM_NAMES = [
    [/^(ok|good|success|live|green|pos|positive)(-?\d)?$/, 'success'],
    [/^(bad|red|danger|err|error|neg|negative)(-?\d)?$/, 'error'],
    [/^(warn|warning|amber)(-?\d)?$/, 'warning'],
    [/^(acc|accent|ac|primary|brand|link)$/, 'primary'],
    [/^(acc|accent|ac|primary)-?2$/, 'accent']
  ];
  function mapVar(name, val, ref) {
    var n = name.slice(2).toLowerCase();
    if (/^hb-/.test(n)) return null;
    var c = parse(val);
    if (!c) return null;
    var i = info(c), neutral = isNeutral(i), dark = ref.b < 0.5;
    var span = ref.t - ref.b, t = span ? (i.l - ref.b) / span : 0, at = Math.abs(t);
    if (n === 'on' || /^(acc|accent|ac|primary)-?(ink|on|fg|text)$|^on-(acc|accent|primary)$/.test(n)) return { v: 'var(--hb-on)' };
    var soft = /(-|^)(soft|tint|wash|bg|bg2|weak)$|soft$/.test(n), base = n.replace(/-?(soft|tint|wash|bg|bg2|weak|ink)$|soft$/, '');
    for (var k = 0; k < SEM_NAMES.length; k++) {
      if (SEM_NAMES[k][0].test(base) && (!neutral || base !== n)) {
        var role = SEM_NAMES[k][1];
        if (/-ink$/.test(n)) return { v: 'var(--hb-text)' };
        if (soft || i.a < 0.98) return { v: tint(role === 'accent' ? 'primary' : role, i.a < 0.98 ? i.a : 0.16) };
        return { v: 'var(--hb-' + role + ')', solid: true };
      }
    }
    if (/-ink$/.test(n)) return { v: 'var(--hb-text)' };
    if (!neutral) return null;                                 /* unknown colorful var (state colors): leave */
    if (i.a < 0.98) return t > 0.5 ? { v: tint('text', i.a) } : null;
    if (/line|border|sep|divid|rule|stroke|outline/.test(n)) return { v: 'var(--hb-line)' };
    if (/^(mut|muted|dim|mu|sub|sec|secondary|faint|hint|txt2|text2|tx2|ink2|subtle)(-?\d)?$/.test(n)) return { v: 'var(--hb-text2)' };
    if (/^(text|txt|tx|fg|fore|ink|c|font-color|text-color)(-?\d)?$/.test(n) && t > 0.3) return { v: t > 0.72 ? 'var(--hb-text)' : 'var(--hb-text2)' };
    if (/field|input|code|well/.test(n)) return { v: 'var(--hb-field)' };
    if (/chip|card-?2|panel-?2|surface-?2|bg-?3|raised|hover|alt|elev/.test(n)) return { v: tint('text', dark ? 0.08 : 0.06) };
    if (/card|panel|surface|sheet|tile|box|pane/.test(n)) return { v: 'var(--hb-card)', card: true };
    if (/^(bg|bg-?[0-2]|background|base|page|canvas|app-bg|ink)$/.test(n) || at < 0.04) return { v: 'var(--hb-bg)' };
    if (t > 0.72) return { v: 'var(--hb-text)' };
    if (t > 0.4) return { v: 'var(--hb-text2)' };
    return { v: tint('text', clamp(0.03 + at * 0.4, 0.05, 0.14)) };
  }

  function refVarNames(v) {
    var out = [], re = /var\(\s*(--[\w-]+)/g, m;
    while ((m = re.exec(v || ''))) out.push(m[1]);
    return out;
  }

  function doStyle(st, sel, scheme) {
    var ref = REFS[scheme], kind = kindOf(sel), names = [], k;
    for (k = 0; k < st.length; k++) names.push(st[k]);
    var solidBg = false, isCard = false;
    names.forEach(function (p) {
      var v = st.getPropertyValue(p), pr = st.getPropertyPriority(p);
      if (p.indexOf('--') === 0) {
        var r = mapVar(p, v, ref);
        pageVars[p] = 1;
        if (r) {
          if (r.card) cardVars[p] = 1;
          if (r.solid) solidVars[p] = 1;
          st.setProperty(p, r.v, pr);
        }
        return;
      }
      var ctx = ctxOf(p);
      if (!ctx || !v) return;
      var nv = v.replace(COLOR_RE, function (tok) {
        var c = parse(tok);
        if (!c) return tok;
        var r = mapColor(c, ctx, ref, kind);
        if (!r) return tok;
        if (ctx === 'bg' && r.solid) solidBg = true;
        if (ctx === 'bg' && r.card) isCard = true;
        return r.v;
      });
      if (nv !== v) st.setProperty(p, nv, pr);
    });
    /* shorthands that mix var() with literal colors only show up on the shorthand itself */
    ['background', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'outline'].forEach(function (p) {
      var v = st.getPropertyValue(p);
      if (!v || v.indexOf('var(') < 0) return;
      var ctx = p === 'background' ? 'bg' : 'line', pr = st.getPropertyPriority(p);
      var nv = v.replace(COLOR_RE, function (tok) {
        var c = parse(tok), r = c && mapColor(c, ctx, REFS[scheme], kind);
        if (!r) return tok;
        if (ctx === 'bg' && r.card) isCard = true;
        return r.v;
      });
      if (nv !== v) st.setProperty(p, nv, pr);
    });
    /* backgrounds written as var(--card) / var(--accent) */
    ['background', 'background-color', 'background-image'].forEach(function (p) {
      refVarNames(st.getPropertyValue(p)).forEach(function (n) {
        if (cardVars[n]) isCard = true;
        if (solidVars[n]) solidBg = true;
      });
    });
    if (solidBg) {
      var col = st.getPropertyValue('color');
      if (!col || /var\(--hb-text2?\)/.test(col) || refVarNames(col).some(function (n) {
        return /^--(text|txt|tx|ink|fg|c)$/.test(n);
      })) st.setProperty('color', 'var(--hb-on)');
    }
    if (isCard && kind !== 'page') {
      st.setProperty('-webkit-backdrop-filter', 'var(--hb-blur)');
      st.setProperty('backdrop-filter', 'var(--hb-blur)');
      ['top-left', 'top-right', 'bottom-right', 'bottom-left'].forEach(function (c) {
        var p = 'border-' + c + '-radius', v = st.getPropertyValue(p);
        if (v && v.indexOf('--hb-radius') < 0) st.setProperty(p, 'var(--hb-radius,' + v + ')');
      });
      var sh = st.getPropertyValue('box-shadow');
      if (sh.indexOf('--hb-shadow') < 0) st.setProperty('box-shadow', 'var(--hb-shadow,' + (sh || 'none') + ')');
      ['top', 'right', 'bottom', 'left'].forEach(function (s) {
        var p = 'border-' + s + '-color', v = st.getPropertyValue(p);
        if (v === 'var(--hb-line)') st.setProperty(p, 'var(--hb-card-border,var(--hb-line))');
        var pw = 'border-' + s + '-width', w = st.getPropertyValue(pw);
        if (w && w.indexOf('--hb-') < 0) st.setProperty(pw, 'var(--hb-card-border-width,' + w + ')');
      });
    }
  }

  function schemeOfMedia(text, fallback) {
    var m = /prefers-color-scheme\s*:\s*(dark|light)/.exec(text || '');
    return m ? m[1] : fallback;
  }
  function walk(rules, scheme) {
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.style && r.selectorText != null) {
        doStyle(r.style, r.selectorText, scheme);
        if (r.cssRules && r.cssRules.length) walk(r.cssRules, scheme);
      } else if (r.cssRules && !(r.type === 7)) {           /* media / supports / layer / container */
        walk(r.cssRules, r.media ? schemeOfMedia(r.media.mediaText, scheme) : scheme);
      }
    }
  }
  var done = typeof WeakSet === 'function' ? new WeakSet() : null, doneList = [];
  function seen(s) {
    if (done) { if (done.has(s)) return true; done.add(s); return false; }
    if (doneList.indexOf(s) >= 0) return true; doneList.push(s); return false;
  }
  function baseScheme(rules) {
    var dark = false, light = false;
    (function scan(rs) {
      for (var i = 0; i < rs.length; i++) {
        var r = rs[i];
        if (r.media) {
          var s = schemeOfMedia(r.media.mediaText, '');
          if (s === 'dark') dark = true;
          if (s === 'light') light = true;
        }
      }
    })(rules);
    if (dark && !light) return 'light';
    if (light && !dark) return 'dark';
    return designScheme;
  }
  function processSheets() {
    for (var i = 0; i < doc.styleSheets.length; i++) {
      var s = doc.styleSheets[i], rules;
      if (s.ownerNode && s.ownerNode.id === 'hb-style') continue;
      try { rules = s.cssRules; } catch (e) { continue; }   /* other-origin CSS (CDN): skip */
      if (!rules || seen(s)) continue;
      walk(rules, baseScheme(rules));
    }
  }

  /* ---------- read the HA theme and publish it as variables ---------- */
  var CORE = ['primary-color', 'dark-primary-color', 'light-primary-color', 'accent-color', 'text-primary-color',
    'primary-text-color', 'secondary-text-color', 'disabled-text-color', 'text-light-primary-color',
    'primary-background-color', 'secondary-background-color', 'card-background-color', 'ha-card-background',
    'divider-color', 'error-color', 'warning-color', 'success-color', 'info-color', 'state-icon-color',
    'paper-item-icon-color', 'sidebar-background-color', 'sidebar-text-color', 'app-header-background-color',
    'app-header-text-color', 'ha-card-border-radius', 'ha-card-box-shadow', 'ha-card-border-color',
    'ha-card-border-width', 'primary-font-family', 'paper-font-body1_-_font-family', 'lovelace-background',
    'input-fill-color', 'mdc-theme-primary', 'switch-checked-color', 'table-row-background-color',
    'table-row-alternative-background-color', 'code-editor-background-color', 'markdown-code-background-color'];
  var BLUR_VARS = ['ha-card-backdrop-filter', 'card-backdrop-filter', 'ha-card-backdrop', 'backdrop-filter',
    'glass-blur', 'ha-blur', 'blur', 'card-blur', 'ha-card-blur'];
  var MOD_VARS = ['card-mod-card', 'card-mod-card-yaml', 'card-mod-root', 'card-mod-view', 'card-mod-row'];
  var lastKey = '', copied = {}, wallOverride = null;   /* null = no add-on option set */
  var globalWall = null;                               /* null = no shared wallpaper from Photo Hub */

  function themeSource() {
    var d = HA.document;
    return d.querySelector('home-assistant') || d.documentElement;
  }
  function readTheme() {
    var cs = HA.getComputedStyle(themeSource());
    var g = function (n) { return (cs.getPropertyValue('--' + n) || '').trim(); };
    var th = { vars: {} };
    var names = CORE.slice(), i, st = HA.document.documentElement.style;
    for (i = 0; i < st.length; i++) if (st[i].indexOf('--') === 0) names.push(st[i].slice(2));
    for (i = 0; i < cs.length; i++) if (cs[i].indexOf('--') === 0 && names.length < 900) names.push(cs[i].slice(2));
    names.forEach(function (n) {
      var v = g(n);
      if (v && v.length < 400) th.vars['--' + n] = v;
    });
    var blur = '';
    for (i = 0; i < BLUR_VARS.length && !blur; i++) blur = g(BLUR_VARS[i]);
    for (i = 0; i < MOD_VARS.length && !blur; i++) {
      var m = /backdrop-filter\s*:\s*([^;}!\n]+)/i.exec(g(MOD_VARS[i]));
      if (m) blur = m[1].trim();
    }
    if (/^[\d.]+(px|rem|em)$/.test(blur)) blur = 'blur(' + blur + ')';
    if (/var\(/.test(blur)) blur = '';
    th.blur = blur;
    th.bg = toRGB(g('primary-background-color')) || [17, 17, 17, 1];
    th.bg2 = toRGB(g('secondary-background-color')) || th.bg;
    th.text = toRGB(g('primary-text-color')) || (lum(th.bg) < 0.5 ? [225, 225, 225, 1] : [33, 33, 33, 1]);
    th.text2 = toRGB(g('secondary-text-color')) || th.text;
    th.cardRaw = g('ha-card-background') || g('card-background-color');
    th.card = toRGB(th.cardRaw) || th.bg2;
    th.line = g('divider-color') || 'rgba(' + rgbStr(th.text) + ',.12)';
    th.primary = toRGB(g('primary-color')) || [3, 169, 244, 1];
    th.accent = toRGB(g('accent-color')) || th.primary;
    th.on = toRGB(g('text-primary-color')) || [255, 255, 255, 1];
    th.error = toRGB(g('error-color')) || [219, 68, 55, 1];
    th.warning = toRGB(g('warning-color')) || [255, 166, 0, 1];
    th.success = toRGB(g('success-color')) || [67, 160, 71, 1];
    th.info = toRGB(g('info-color')) || [3, 155, 229, 1];
    th.wall = g('lovelace-background');
    if (th.wall && !/url\(|gradient\(/.test(th.wall) && !toRGB(th.wall)) th.wall = '';
    if (wallOverride !== null) th.wall = wallOverride;
    else if (globalWall !== null) th.wall = globalWall;
    th.radius = g('ha-card-border-radius');
    th.shadow = g('ha-card-box-shadow');
    th.cardBorder = g('ha-card-border-color');
    th.cardBorderW = g('ha-card-border-width');
    th.dark = th.wall ? lum(th.text) > 0.5 : lum(th.bg) < 0.5;
    return th;
  }

  function set(n, v) {
    if (v == null || v === '') root.style.removeProperty(n);
    else root.style.setProperty(n, v);
  }
  function css(c) {
    return c[3] < 1 ? 'rgba(' + rgbStr(c) + ',' + (Math.round(c[3] * 1000) / 1000) + ')' : 'rgb(' + rgbStr(c) + ')';
  }

  /* ---------- wallpaper readability ---------- */
  var dimCache = {};           /* wallpaper url -> {dark: alpha, light: alpha} */
  function lin(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function relLum(c) { return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]); }
  function contrast(a, b) { return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }
  function wallUrl(w) { var m = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(w || ''); return m ? m[1] : ''; }
  /* smallest overlay alpha so text over the worst part of the picture still reads */
  function needed(stats, th) {
    /* browsers mix a see-through layer in screen (sRGB) values, so blend those, then measure */
    var out = 0.12, bg = th.bg;
    [[th.text, 4.5], [th.text2, 3.2]].forEach(function (t) {
      var tl = relLum(t[0]), worst = tl > 0.5 ? stats.hi : stats.lo;
      for (var a = 0.12; a <= 0.85; a += 0.02) {
        var mix = [0, 1, 2].map(function (i) { return a * bg[i] + (1 - a) * worst[i]; });
        if (contrast(tl, relLum(mix)) >= t[1]) { out = Math.max(out, a); return; }
      }
      out = Math.max(out, 0.85);
    });
    return Math.round(out * 100) / 100;
  }
  function measure(url, th) {
    if (dimCache[url] || !window.Image) return;
    dimCache[url] = { pending: true };
    var img = new Image();
    if (/^https?:/.test(url) && url.indexOf(location.origin) !== 0) img.crossOrigin = 'anonymous';
    img.onload = function () {
      try {
        var cv = doc.createElement('canvas'), n = 48;
        cv.width = cv.height = n;
        var cx = cv.getContext('2d');
        cx.drawImage(img, 0, 0, n, n);
        var px = cx.getImageData(0, 0, n, n).data, ls = [];
        for (var i = 0; i < px.length; i += 4) {
          var c = [px[i], px[i + 1], px[i + 2]];
          ls.push({ l: relLum(c), c: c });
        }
        ls.sort(function (a, b) { return a.l - b.l; });
        /* 5% darkest / brightest areas: what text over the busiest part of the picture sits on */
        dimCache[url] = { lo: ls[Math.floor(ls.length * 0.05)].c, hi: ls[Math.floor(ls.length * 0.95)].c };
      } catch (e) { dimCache[url] = { failed: true }; }  /* other site without CORS: use a safe default */
      lastKey = ''; apply();
    };
    img.onerror = function () { dimCache[url] = { failed: true }; };
    img.src = url;
  }
  function dimFor(th) {
    var url = wallUrl(th.wall);
    if (!url) return 0;
    var st = dimCache[url];
    if (!st) { measure(url, th); return 0.35; }
    if (st.pending || st.failed) return 0.35;
    return needed(st, th);
  }

  function apply() {
    var th;
    try { th = readTheme(); } catch (e) { return; }
    var key = JSON.stringify(th);
    if (key === lastKey) return;
    lastKey = key;

    /* every HA variable, so new pages can just use var(--primary-color) */
    Object.keys(copied).forEach(function (n) { if (!th.vars[n]) root.style.removeProperty(n); });
    copied = {};
    Object.keys(th.vars).forEach(function (n) {
      if (pageVars[n]) return;
      root.style.setProperty(n, th.vars[n]);
      copied[n] = 1;
    });

    var cardSame = Math.abs(lum(th.card) - lum(th.bg)) < 0.01 && th.card[3] > 0.95 && !th.wall;
    set('--hb-bg', th.wall ? 'rgba(' + rgbStr(th.bg) + ',.45)' : css(th.bg));
    set('--hb-bg2', css(th.bg2));
    set('--hb-card', cardSame ? 'rgba(' + rgbStr(th.text) + ',.05)' : (th.cardRaw && !toRGB(th.cardRaw) ? th.cardRaw : css(th.card)));
    set('--hb-text', css(th.text));
    set('--hb-text2', css(th.text2));
    set('--hb-line', th.line);
    set('--hb-primary', css(th.primary));
    set('--hb-accent', css(th.accent));
    set('--hb-on', css(th.on));
    ['error', 'warning', 'success', 'info'].forEach(function (k) { set('--hb-' + k, css(th[k])); });
    ['text', 'bg', 'primary', 'accent', 'error', 'warning', 'success', 'info'].forEach(function (k) {
      set('--hb-' + k + '-rgb', rgbStr(th[k]));
    });
    set('--hb-field', 'rgba(' + rgbStr(th.text) + ',' + (th.dark ? '.07' : '.05') + ')');
    set('--hb-inset', 'rgba(' + rgbStr(th.bg) + ',' + (th.wall ? '.35' : '.6') + ')');
    set('--hb-bar', th.card[3] < 0.95 || th.wall ? 'var(--hb-card)' : 'rgba(' + rgbStr(th.bg) + ',.92)');
    set('--hb-blur', th.blur || 'none');
    set('--hb-radius', th.radius);
    set('--hb-shadow', th.shadow);
    set('--hb-card-border', th.cardBorder);
    set('--hb-card-border-width', th.cardBorderW);
    var dim = th.wall ? dimFor(th) : 0, veil = 'rgba(' + rgbStr(th.bg) + ',' + dim + ')';
    set('--hb-dim', String(dim));
    set('--hb-page', th.wall ? (dim ? 'linear-gradient(' + veil + ',' + veil + ') fixed, ' : '') + th.wall : css(th.bg));
    root.style.setProperty('color-scheme', th.dark ? 'dark' : 'light');
    /* a frame whose page and frame element disagree on color-scheme gets an opaque backdrop; keep them equal */
    try { if (window.frameElement) window.frameElement.style.colorScheme = th.dark ? 'dark' : 'light'; } catch (e) { /* cross-origin */ }
    root.classList.toggle('hb-dark', th.dark);
    root.classList.toggle('hb-light', !th.dark);
    root.classList.toggle('hb-wallpaper', !!th.wall);
    root.classList.toggle('hb-glass', !!th.blur);

    var s = doc.getElementById('hb-style');
    if (!s) {
      s = doc.createElement('style');
      s.id = 'hb-style';
      (doc.head || root).appendChild(s);
    }
    var page = nested && th.wall ? 'transparent' : 'var(--hb-page)';
    s.textContent =
      'html.hb-themed{background:' + page + ' !important;min-height:100%}' +
      'html.hb-themed body{background:transparent !important;color:var(--hb-text)}' +
      (th.wall ? 'html.hb-themed iframe{background:transparent !important}' +
        'html.hb-themed.hb-wallpaper body{text-shadow:0 1px 3px rgba(' + rgbStr(th.bg) + ',.55)}' +
        'html.hb-themed.hb-wallpaper input,html.hb-themed.hb-wallpaper textarea,html.hb-themed.hb-wallpaper select{text-shadow:none}' : '') +
      'html.hb-themed ::placeholder{color:var(--hb-text2);opacity:.8}';
    root.classList.add('hb-themed');
  }

  /* ---------- per add-on wallpaper option ---------- */
  function wallCss(v) {
    v = String(v == null ? '' : v).trim();
    if (!v || /^(theme|default|auto)$/i.test(v)) return null;
    if (/^(none|off|no)$/i.test(v)) return '';
    if (/url\(|gradient\(/.test(v)) return v;
    v = v.replace(/^\/?(config|homeassistant)\/www\//, '/local/').replace(/^www\//, '/local/');
    if (!/^(https?:)?\/\//.test(v) && v.charAt(0) !== '/') v = '/local/' + v;
    return 'center / cover no-repeat fixed url("' + v.replace(/"/g, '%22') + '")';
  }
  function loadWallpaperOption() {
    var m = /^\/api\/hassio_ingress\/[^/]+\//.exec(location.pathname);
    var el = themeSource(), hass = el && el.hass;
    if (!m || !hass || !hass.callWS || !(hass.user && hass.user.is_admin)) return;
    var base = m[0], key = 'hb-addon:' + base, hint = window.__hbAddon || '';
    var call = function (ep) {
      return hass.callWS({ type: 'supervisor/api', endpoint: ep, method: 'get' });
    };
    var ingressOf = function (info) { return String((info && (info.ingress_url || info.ingress_entry)) || ''); };
    var useInfo = function (info) {
      var o = (info && info.options) || {};
      wallOverride = 'wallpaper' in o ? wallCss(o.wallpaper) : null;
      lastKey = '';
      apply();
    };
    var cached = '';
    try { cached = sessionStorage.getItem(key) || ''; } catch (e) {}
    var find = function () {
      return call('/addons').then(function (r) {
        var list = (r && r.addons) || r || [], slugs = list.map(function (a) { return a.slug; });
        if (hint) slugs.sort(function (a, b) {
          var ha = a === hint || a.slice(-hint.length - 1) === '_' + hint, hb = b === hint || b.slice(-hint.length - 1) === '_' + hint;
          return (hb ? 1 : 0) - (ha ? 1 : 0);
        });
        var i = 0;
        var next = function () {
          if (i >= slugs.length || i >= 60) return null;
          var slug = slugs[i++];
          return call('/addons/' + slug + '/info').then(function (info) {
            if (ingressOf(info) && base.indexOf(ingressOf(info).replace(/\/?$/, '/')) === 0) {
              try { sessionStorage.setItem(key, slug); } catch (e) {}
              return info;
            }
            return next();
          }, next);
        };
        return next();
      });
    };
    (cached ? call('/addons/' + cached + '/info').then(function (info) {
      return ingressOf(info) && base.indexOf(ingressOf(info).replace(/\/?$/, '/')) === 0 ? info : find();
    }, find) : find()).then(function (info) { if (info) useInfo(info); }, function () {});
  }

  /* ---------- shared add-on wallpaper (picked in Photo Hub) ---------- */
  function loadGlobalWallpaper() {
    if (!window.fetch) return;
    fetch('/local/addon-wallpaper/wallpaper.json?t=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var next = d && d.url ? wallCss(d.url) : null;
        if (next !== globalWall) { globalWall = next; lastKey = ''; apply(); }
      }, function () {});
  }

  /* ---------- run now, then follow changes ---------- */
  function run() { try { processSheets(); } catch (e) {} apply(); }
  run();
  var tm = null;
  function later() { clearTimeout(tm); tm = setTimeout(run, 120); }
  try {
    var mo = new HA.MutationObserver(later);
    mo.observe(HA.document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    mo.observe(themeSource(), { attributes: true, attributeFilter: ['style', 'class'] });
    if (HA.document.head) mo.observe(HA.document.head, { childList: true, subtree: true, characterData: true });
    var mq = HA.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', later); else if (mq.addListener) mq.addListener(later);
  } catch (e) {}
  try {
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        for (var j = 0; j < list[i].addedNodes.length; j++) {
          var n = list[i].addedNodes[j];
          if (n.id === 'hb-style') continue;
          if (n.tagName === 'STYLE') later();
          if (n.tagName === 'LINK') n.addEventListener('load', later);
        }
      }
    }).observe(doc.head || root, { childList: true });
  } catch (e) {}
  doc.addEventListener('visibilitychange', function () { if (!doc.hidden) { later(); loadGlobalWallpaper(); } });
  window.addEventListener('load', later);
  try { loadWallpaperOption(); } catch (e) {}
  try { loadGlobalWallpaper(); } catch (e) {}
  window.haThemeBridge = { refresh: function () { lastKey = ''; run(); }, reloadWallpaper: loadGlobalWallpaper };
})();
</script>
<!-- /ha-theme -->
<h1>&#10084;&#65039; <span id="apptitle">Home Assistant Manager</span> <span id="st" class="sub"></span></h1>
<!--RECORDER_TABS-->
<div class="grid" id="cards"></div>
<div id="hwrap" hidden>
<h2>Health checks <span id="hupd" class="sub"></span></h2>
<div class="card"><div class="score"><div id="score" class="big">–</div><div class="grow"><div id="hsum" class="sub"></div>
<div class="row"><button id="recheck" type="button" class="ghost">Check again</button><button id="aibtn" type="button">&#10024; Ask AI what to fix</button></div></div></div>
<div id="checks"></div><div id="aiout" class="aiout" hidden></div></div>
<h2>Last 24 hours</h2><div class="grid3"><div class="card"><div class="lbl">CPU %</div><svg id="sp-cpu" class="spark" viewBox="0 0 300 60" preserveAspectRatio="none"></svg><div class="sub" id="sl-cpu"></div></div>
<div class="card"><div class="lbl">Temp °C</div><svg id="sp-temp" class="spark" viewBox="0 0 300 60" preserveAspectRatio="none"></svg><div class="sub" id="sl-temp"></div></div>
<div class="card"><div class="lbl">Memory %</div><svg id="sp-mem" class="spark" viewBox="0 0 300 60" preserveAspectRatio="none"></svg><div class="sub" id="sl-mem"></div></div></div>
<h2>Database <span class="sub">what fills the recorder</span></h2>
<div class="card" id="db"><div id="dbinfo" class="sub">Not scanned yet.</div>
<div class="wrap"><table id="dbt" hidden><thead><tr><th>Entity</th><th class="r">Rows</th><th class="r">Share</th><th class="r">About</th></tr></thead><tbody id="dbrows"></tbody></table></div>
<div id="dbextra" class="sub"></div><pre id="dbyaml" hidden></pre>
<div class="row"><button id="dbbtn" type="button" class="ghost">Scan now</button></div></div>
<h2>More detail</h2>
<details class="card"><summary>Unavailable entities <span id="uacnt" class="sub"></span></summary><div id="ua" class="sub mono"></div>
<div class="sub" style="margin-top:12px">Ignored (not counted). Add any entity, even one that is fine right now. * matches anything.</div>
<div class="row"><input id="igin" list="iglist" placeholder="sensor.name or sensor.name_*" autocapitalize="off" autocomplete="off" spellcheck="false" style="flex:1;min-width:0;font-size:16px"><button id="igbtn" type="button">Ignore</button></div><datalist id="iglist"></datalist>
<div id="igmsg" class="sub"></div><div id="ig" class="sub mono"></div></details>
<details class="card"><summary>Log: busiest sources</summary><div id="logsrc"></div></details>
<details class="card"><summary>Biggest things in the config folder</summary><div id="csize"></div></details>
</div>
<h2>Throttling / power</h2><div class="card" id="thr"></div>
<h2>Junk cleanup</h2><div class="card" id="junk"><div class="sub">Clears Docker build leftovers, old add-on images and Alexa voice clips older than 30 days. Runs monthly from Home Assistant; this is the same thing now.</div>
<div id="jlast" class="sub" style="margin:8px 0"></div><button id="jbtn" type="button">Clean now</button></div>
<div id="cdlwrap" style="display:none"><h2>Core update download</h2><div class="card" id="cdl"><div class="sub" style="margin:0 0 8px">Downloads the next Home Assistant Core version now, so installing it later is quick. Needs Protection mode off, like Junk cleanup.</div>
<div id="cmsg" style="margin:8px 0"></div><progress id="cprog" max="100" value="0" style="width:100%;display:none"></progress><button id="cbtn" type="button">Download update now</button></div></div>
<h2 id="rt">Add-ons &amp; system (sorted by CPU)</h2>
<div class="card wrap"><table><thead><tr><th>Name</th><th class="r">CPU</th><th class="r">RAM</th><th class="r">RAM %</th></tr></thead>
<tbody id="rows"></tbody></table></div>
<!--RECORDER_UI-->
<script>
const col=p=>p>85?'#ff4d6d':p>60?'#ffb703':'#2ec4b6';
const mb=b=>b>=1073741824?(b/1073741824).toFixed(2)+' GB':(b/1048576).toFixed(0)+' MB';
const up=s=>{const d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return (d?d+'d ':'')+h+'h '+m+'m'};
const card=(l,v,s,p)=>`<div class="card"><div class="lbl">${l}</div><div class="val" style="color:${p==null?'inherit':col(p)}">${v}</div>${p==null?'':`<div class="bar"><i style="width:${Math.min(p,100)}%;background:${col(p)}"></i></div>`}<div class="sub">${s||''}</div></div>`;
function render(d){
 if(!d.ready){document.getElementById('st').textContent='warming up...';return}
 const tp=d.temp_c==null?null:(d.temp_c-30)/55*100;
 document.getElementById('cards').innerHTML=
  card('CPU',d.cpu+'%',d.cores+' cores'+(d.freq_mhz?' @ '+d.freq_mhz+' MHz':''),d.cpu)+
  card('Temp',d.temp_c==null?'n/a':d.temp_c+'&deg;C',d.temp_f==null?'':d.temp_f+'&deg;F',tp)+
  card('Memory',d.mem.pct+'%',mb(d.mem.used)+' / '+mb(d.mem.total),d.mem.pct)+
  card('Disk',d.disk.pct+'%',d.disk.used+' / '+d.disk.total+' GB',d.disk.pct)+
  card('Load',d.load[0],'5m '+d.load[1]+' | 15m '+d.load[2],d.load[0]/d.cores*100)+
  card('Uptime',up(d.uptime),d.mem.swap_total?'Swap '+mb(d.mem.swap_used):'No swap');
 const t=d.throttle;
 document.getElementById('thr').innerHTML=!t.available?'<span class="sub">Not exposed on this hardware</span>':
  t.flags.length?t.flags.map(f=>`<div class="${f.includes('NOW')?'bad':'warn'}">&#9888; ${f}</div>`).join(''):'<span class="ok">&#10003; All clear, no throttling or under-voltage</span>';
 if(d.mode==='docker')document.getElementById('rt').textContent='Containers (sorted by CPU)';
 document.getElementById('rows').innerHTML=(d.addons.length?'':'<tr><td colspan="4" class="sub">'+(d.docker_error?'Docker API unavailable: '+d.docker_error:'No running containers')+'</td></tr>')+d.addons.map(a=>`<tr><td>${a.name}</td><td class="r" style="color:${col(a.cpu)}">${a.cpu}%</td><td class="r">${mb(a.mem)}</td><td class="r">${a.mem_pct}%</td></tr>`).join('');
 document.getElementById('st').textContent='updated '+new Date(d.ts*1000).toLocaleTimeString();
}
async function tick(){try{const d=await (await fetch('api/stats')).json();render(d);junk(d);coredl(d)}catch(e){document.getElementById('st').textContent='offline'}}
function junk(d){const c=d.cleanup||{},el=document.getElementById('jlast'),b=document.getElementById('jbtn');
 b.disabled=!!d.cleanup_running;b.textContent=d.cleanup_running?'Cleaning…':'Clean now';
 el.innerHTML=c.t?('Last run '+new Date(c.t*1000).toLocaleString()+' ('+(c.source||'')+'): freed <b>'+c.freed_text+'</b><br>'+(c.steps||[]).map(x=>'· '+x.replace(/</g,'&lt;')).join('<br>')):'Not run yet.';}
document.getElementById('jbtn').onclick=async()=>{const b=document.getElementById('jbtn');b.disabled=true;b.textContent='Cleaning…';try{await fetch('api/cleanup',{method:'POST'})}catch(e){}setTimeout(tick,1500)};
function coredl(d){const c=d.core_dl,w=document.getElementById('cdlwrap');if(!c||!c.latest&&!c.msg){w.style.display='none';return}w.style.display='';
 const b=document.getElementById('cbtn'),p=document.getElementById('cprog'),m=document.getElementById('cmsg'),run=c.state==='running';
 let t;if(run)t=c.msg||'Downloading…';else if(c.state==='error'||c.state==='done'||(c.state==='idle'&&c.msg))t=c.msg;
 else if(!c.update_available)t='Home Assistant Core is up to date'+(c.current?' ('+c.current+')':'')+'.';
 else if(c.present)t='<b>'+c.latest+'</b> is already downloaded. Update from Settings &gt; Updates.';
 else t='Core <b>'+c.current+'</b> → <b>'+c.latest+'</b> is waiting. Not downloaded yet.';
 m.innerHTML=(c.state==='error'?'<span style="color:#ff4d6d">':'')+(/<b>|&gt;/.test(t)?t:t.replace(/</g,'&lt;'))+(c.state==='error'?'</span>':'');
 p.style.display=run?'':'none';p.value=c.pct||0;if(run)m.innerHTML+=' '+(c.pct||0)+'%';
 b.disabled=run||!c.update_available||!!c.present;b.textContent=run?'Downloading…':(c.present?'Downloaded ✓':'Download update now');}
document.getElementById('cbtn').onclick=async()=>{const b=document.getElementById('cbtn');b.disabled=true;try{await fetch('api/coredownload',{method:'POST'})}catch(e){}setTimeout(tick,1200)};
const LV={ok:'#2ec4b6',warn:'#ffb703',bad:'#ff4d6d',unknown:'#888'};
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function spark(id,pts,i,fmt){const el=document.getElementById('sp-'+id),v=pts.map(p=>p[i]).filter(x=>x!=null);if(v.length<2){el.innerHTML='';document.getElementById('sl-'+id).textContent='collecting…';return}
 const lo=Math.min(...v),hi=Math.max(...v),r=(hi-lo)||1,xs=300/(v.length-1);
 const d=v.map((y,k)=>(k?'L':'M')+(k*xs).toFixed(1)+' '+(56-(y-lo)/r*52).toFixed(1)).join(' ');
 el.innerHTML='<path d="'+d+'" fill="none" stroke="#2ec4b6" stroke-width="2" vector-effect="non-scaling-stroke"/>';
 document.getElementById('sl-'+id).textContent='low '+fmt(lo)+' · high '+fmt(hi)+' · now '+fmt(v[v.length-1]);}
function health(h){
 window.LASTDB=h.db;if(window.recSuggest)recSuggest();
 document.getElementById('hwrap').hidden=false;
 const sc=h.score;document.getElementById('score').textContent=sc==null?'…':sc;document.getElementById('score').style.color=sc==null?'':sc>=85?LV.ok:sc>=60?LV.warn:LV.bad;
 const n=k=>h.checks.filter(c=>c.level===k).length;
 document.getElementById('hsum').innerHTML=h.checks.length?`<b>${sc>=85?'Looking good':sc>=60?'A few things to look at':'Needs attention'}</b> · ${n('bad')} problem${n('bad')==1?'':'s'}, ${n('warn')} warning${n('warn')==1?'':'s'}, ${n('ok')} fine`:'Running the first checks…';
 document.getElementById('hupd').textContent=h.updated?'checked '+new Date(h.updated*1000).toLocaleTimeString():'';
 document.getElementById('checks').innerHTML=h.checks.map(c=>`<div class="chk"><span class="dot" style="background:${LV[c.level]}"></span><div><b>${esc(c.title)}</b>${c.detail?'<div class="sub">'+esc(c.detail)+'</div>':''}${c.fix?'<div class="fix">&#10148; '+esc(c.fix)+'</div>':''}${(c.ignorable||[]).map(k=>`<button type="button" class="ghost" data-ign="${esc(k)}" data-on="1" style="margin:6px 6px 0 0">Ignore ${esc(k)}</button>`).join('')}</div></div>`).join('');
 const hs=h.history||[];spark('cpu',hs,1,x=>x.toFixed(0)+'%');spark('temp',hs,2,x=>x.toFixed(0)+'°');spark('mem',hs,3,x=>x.toFixed(0)+'%');
 const d=h.db,b=document.getElementById('dbbtn');b.disabled=h.db_running;b.textContent=h.db_running?'Scanning…':'Scan now';
 if(d){document.getElementById('dbinfo').innerHTML=d.ok?`<b>${esc(d.size_text)}</b> · ${(d.states||0).toLocaleString()} state rows${d.days?' · keeps '+d.days+' days':''} · scanned ${new Date(d.t*1000).toLocaleString()} (${d.took}s)`:'<span class="warn">'+esc(d.error||'')+'</span>';
  document.getElementById('dbt').hidden=!d.ok;
  document.getElementById('dbrows').innerHTML=(d.entities||[]).map(e=>`<tr><td class="mono">${esc(e.entity_id)}</td><td class="r">${e.rows.toLocaleString()}</td><td class="r" style="color:${e.pct>10?LV.bad:e.pct>3?LV.warn:'inherit'}">${e.pct}%</td><td class="r">${esc(e.est)}</td></tr>`).join('');
  document.getElementById('dbextra').innerHTML=(d.statistics?'<div style="margin-top:8px">Statistics: '+d.stat_series+' series. Most rows: '+d.statistics.slice(0,5).map(x=>esc(x.id)+' ('+x.rows.toLocaleString()+')').join(', ')+'</div>':'')+(d.events?'<div>Events: '+d.events.map(x=>esc(x.type)+' '+x.rows.toLocaleString()).join(', ')+'</div>':'')+(d.exclude_yaml?'<div style="margin-top:8px">To stop recording the busiest ones, add to configuration.yaml (they disappear from history graphs):</div>':'');
  const y=document.getElementById('dbyaml');y.hidden=!d.exclude_yaml;y.textContent=d.exclude_yaml||'';}
 document.getElementById('uacnt').textContent='('+h.unavailable.length+')';const igrow=(id,on,label)=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0"><span style="overflow-wrap:anywhere">${esc(id)}</span><button type="button" class="ghost" data-ig="${esc(id)}" data-on="${on}">${label}</button></div>`;
 document.getElementById('ua').innerHTML=h.unavailable.map(id=>igrow(id,1,'Ignore')).join('')||'None';
 document.getElementById('ig').innerHTML=(h.ignored||[]).map(id=>igrow(id,'','Stop ignoring')).join('')+(h.ignored_issues||[]).map(k=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0"><span style="overflow-wrap:anywhere">repair: ${esc(k)}</span><button type="button" class="ghost" data-ign="${esc(k)}" data-on="">Stop ignoring</button></div>`).join('')||'Nothing ignored';
 document.getElementById('iglist').innerHTML=(h.entity_ids||[]).map(id=>`<option value="${esc(id)}">`).join('');
 document.getElementById('logsrc').innerHTML='<table>'+h.log_sources.map(x=>`<tr><td style="color:${x.level==='WARNING'?LV.warn:LV.bad}">${x.level}</td><td>${esc(x.source)}</td><td class="r">${x.count}</td></tr>`).join('')+'</table>';
 document.getElementById('csize').innerHTML='<table>'+h.config_sizes.map(x=>`<tr><td class="mono">${esc(x.name)}</td><td class="r">${x.text}</td></tr>`).join('')+'</table>';
}
async function htick(){try{const h=await (await fetch('api/health')).json();if(h.checks.length||h.db||(h.history||[]).length)health(h)}catch(e){}}
async function ignore(entity,on){const m=document.getElementById('igmsg');m.textContent='Saving…';
 try{const r=await (await fetch('api/ignore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entity,on})})).json();
  if(r.ok===false){m.textContent=r.error;return false}m.textContent='';health(r);return true}catch(x){m.textContent='Error: '+x;return false}}
document.getElementById('ua').onclick=document.getElementById('ig').onclick=e=>{const b=e.target.closest('[data-ig]');if(b)ignore(b.dataset.ig,!!b.dataset.on)};
async function ignoreIssue(kind,on){const m=document.getElementById('igmsg');m.textContent='Saving…';
 try{const r=await (await fetch('api/ignore_issue',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,on})})).json();
  if(r.ok===false){m.textContent=r.error;return}m.textContent='';health(r)}catch(x){m.textContent='Error: '+x}}
for(const id of ['checks','ig'])document.getElementById(id).addEventListener('click',e=>{const b=e.target.closest('[data-ign]');if(b)ignoreIssue(b.dataset.ign,!!b.dataset.on)});
document.getElementById('igbtn').onclick=async()=>{const i=document.getElementById('igin');if(i.value.trim()&&await ignore(i.value,true))i.value=''};
document.getElementById('dbbtn').onclick=async()=>{await fetch('api/db_scan',{method:'POST'});setTimeout(htick,1500)};
document.getElementById('recheck').onclick=async e=>{e.target.disabled=true;e.target.textContent='Checking…';try{health(await (await fetch('api/recheck',{method:'POST'})).json())}catch(x){}e.target.disabled=false;e.target.textContent='Check again'};
document.getElementById('aibtn').onclick=async e=>{const o=document.getElementById('aiout');e.target.disabled=true;o.hidden=false;o.textContent='The AI is reading the report…';
 try{const r=await (await fetch('api/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).json();o.textContent=r.ok?r.text:'Error: '+r.error}catch(x){o.textContent='Error: '+x}e.target.disabled=false};
tick();setInterval(tick,5000);htick();setInterval(htick,30000);
</script></body></html>"""

try:  # recorder_ui.html = the tab bar, then <!--PANE-->, then the Recorder pane. Missing file: the page stays as it was.
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "recorder_ui.html"), encoding="utf-8") as _f:
        _tabs, _pane = _f.read().split("<!--PANE-->", 1)
    try:  # manager_ui.html = the Add-ons, Zones and Logs tabs; the tab buttons stay hidden outside Home Assistant
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "manager_ui.html"), encoding="utf-8") as _f:
            _pane += _f.read()
    except OSError:
        pass
    HTML = HTML.replace("<!--RECORDER_TABS-->", _tabs).replace("<!--RECORDER_UI-->", _pane)
except (OSError, ValueError):
    HTML = HTML.replace("<!--RECORDER_TABS-->", "").replace("<!--RECORDER_UI-->", "")
if MODE != "supervisor":  # the plain Docker version has its own name
    HTML = HTML.replace("Home Assistant Manager", "Device Health Manager")


class H(BaseHTTPRequestHandler):
    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def recorder_post(self, path):
        """Recorder editor: save, preview, check config, restart, restore a backup."""
        try:
            n = min(int(self.headers.get("Content-Length") or 0), 1_000_000)
            body = json.loads(self.rfile.read(n) or b"{}") if n else {}
            if path.endswith("api/recorder"):
                return self.send_json(recorder_cfg.save(body))
            if path.endswith("api/recorder/preview"):
                return self.send_json(recorder_cfg.preview(body))
            if path.endswith("api/recorder/ai"):
                entity = str(options().get("ai_task_entity") or "").strip()
                return self.send_json(recorder_cfg.ai_fill(
                    body.get("request"), body.get("exclude"),
                    lambda prompt: checks.ai_generate(entity, "Recorder helper", prompt), checks.state.get("db")))
            if path.endswith("api/recorder/check"):
                return self.send_json(recorder_cfg.check_config())
            if path.endswith("api/recorder/restart"):
                return self.send_json(recorder_cfg.restart())
            if path.endswith("api/recorder/restore"):
                return self.send_json(recorder_cfg.restore(body.get("name")))
            return self.send_json({"ok": False, "error": "Unknown request"}, 404)
        except Exception as e:  # noqa: BLE001
            return self.send_json({"ok": False, "error": str(e)})

    def manager_route(self, path, post):
        """Add-ons, backups, zones and logs. Add-on mode only. Returns True when the request was handled."""
        names = ("api/addons", "api/addon", "api/backups", "api/zones", "api/logs")
        if not any("/" + n in path or path == n or path.endswith(n) or ("/" + n + "/") in path for n in names):
            return False
        if MODE != "supervisor":
            self.send_json({"ok": False, "error": "Only works as a Home Assistant add-on"}, 400)
            return True
        try:
            n = min(int(self.headers.get("Content-Length") or 0), 100_000) if post else 0
            body = json.loads(self.rfile.read(n) or b"{}") if n else {}
            q = dict(urllib.parse.parse_qsl(urlparse(self.path).query))
            ai = str(options().get("ai_task_entity") or "").strip()
            rad = float(options().get("default_radius") or 100)
            tail = path.rsplit("api/", 1)[1]
            routes = {
                ("GET", "addons"): lambda: manager.addons(),
                ("POST", "addon"): lambda: manager.addon_action(body.get("slug"), body.get("action")),
                ("POST", "addons/update_all"): lambda: manager.update_all(),
                ("GET", "backups"): lambda: manager.backups(),
                ("POST", "backups/new"): lambda: manager.backup_now(body.get("name")),
                ("POST", "backups/delete"): lambda: manager.backup_delete(body.get("slug")),
                ("GET", "logs/sources"): lambda: manager.sources(),
                ("GET", "logs"): lambda: manager.logs(q.get("source"), q.get("lines") or 300),
                ("GET", "zones/config"): lambda: {"default_radius": rad, "ai": True},
                ("GET", "zones/search"): lambda: zones.search(q.get("q")),
                ("POST", "zones/suggest"): lambda: zones.suggest(body, lambda p: checks.ai_generate(ai, "Zone naming", p, 90)),
                ("POST", "zones/create"): lambda: zones.create(body, rad),
                ("GET", "zones"): lambda: {"ok": True, "zones": zones.zone_list()},
                ("POST", "zones/delete"): lambda: zones.delete(body.get("id")),
            }
            fn = routes.get(("POST" if post else "GET", tail))
            self.send_json(fn() if fn else {"ok": False, "error": "Unknown request"}, 200 if fn else 404)
        except Exception as e:  # noqa: BLE001
            self.send_json({"ok": False, "error": str(e)[:200]})
        return True

    def do_POST(self):
        path = self.path.split("?")[0]
        if self.manager_route(path, True):
            return
        if path.endswith("api/db_scan"):
            threading.Thread(target=checks.db_scan, daemon=True).start()
            return self.send_json({"started": True})
        if path.endswith("api/ignore_issue"):
            try:
                n = min(int(self.headers.get("Content-Length") or 0), 10_000)
                body = json.loads(self.rfile.read(n) or b"{}")
                checks.set_ignored_issue(body.get("kind"), bool(body.get("on")))
                checks.run_all(dict(cache))
                return self.send_json(checks.view())
            except Exception as e:  # noqa: BLE001
                return self.send_json({"ok": False, "error": str(e)})
        if path.endswith("api/ignore"):
            try:
                n = min(int(self.headers.get("Content-Length") or 0), 10_000)
                body = json.loads(self.rfile.read(n) or b"{}")
                checks.set_ignored(body.get("entity"), bool(body.get("on")))
                checks.run_all(dict(cache))
                return self.send_json(checks.view())
            except Exception as e:  # noqa: BLE001
                return self.send_json({"ok": False, "error": str(e)})
        if path.endswith("api/recheck"):
            checks.run_all(dict(cache))
            return self.send_json(checks.view())
        if path.endswith("api/ai"):
            try:
                n = int(self.headers.get("Content-Length") or 0)
                q = json.loads(self.rfile.read(n) or b"{}").get("question", "")[:1000] if n else ""
                if not checks.state["checks"]:
                    checks.run_all(dict(cache))
                return self.send_json({"ok": True, "text": checks.ask_ai(str(options().get("ai_task_entity") or "").strip(), q)})
            except Exception as e:  # noqa: BLE001
                return self.send_json({"ok": False, "error": str(e)})
        if path.endswith("api/coredownload"):
            if MODE != "supervisor":
                return self.send_json({"error": "Only works as a Home Assistant add-on"}, 400)
            threading.Thread(target=run_core_download, daemon=True).start()
            time.sleep(0.3)
            return self.send_json({"started": True})
        if path.endswith("api/recorder") or "api/recorder/" in path:
            return self.recorder_post(path)
        if self.path.split("?")[0].endswith("api/cleanup"):
            threading.Thread(target=run_cleanup, daemon=True).start()
            time.sleep(0.3)
            body = json.dumps({"started": True}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)
        else:
            self.send_response(404)
            self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0]
        if self.manager_route(path, False):
            return
        if path.endswith("api/recorder") or path.endswith("api/recorder/entities") or path.endswith("api/recorder/backups"):
            try:
                if path.endswith("entities"):
                    return self.send_json(recorder_cfg.entities())
                return self.send_json(recorder_cfg.backups() if path.endswith("backups") else recorder_cfg.load())
            except Exception as e:  # noqa: BLE001
                return self.send_json({"ok": False, "error": str(e)})
        if self.path.split("?")[0].endswith("api/health"):
            return self.send_json(checks.view())
        if self.path.split("?")[0].endswith("api/stats"):
            body, ctype = json.dumps(dict(cache)).encode(), "application/json"
        else:
            body, ctype = HTML.encode(), "text/html; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


def install_launcher_card():
    """Puts the Add-on Launcher dashboard card in place (once, at start, in the background)."""
    if MODE != "supervisor" or not options().get("launcher_card", True):
        return
    try:
        print("[launcher card]", launcher_card.install(TOKEN), flush=True)
    except Exception as e:  # noqa: BLE001
        print("[launcher card] could not be installed:", e, flush=True)


if __name__ == "__main__":
    threading.Thread(target=install_launcher_card, daemon=True).start()
    cache["cleanup"] = load_clean()
    cache["cleanup_running"] = False
    threading.Thread(target=sampler, daemon=True).start()
    threading.Thread(target=slow_checks, daemon=True).start()
    threading.Thread(target=stdin_listener, daemon=True).start()
    ThreadingHTTPServer((os.environ.get("BIND", "0.0.0.0"), PORT), H).serve_forever()
