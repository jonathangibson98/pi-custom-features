"""Zone tools for the Zones tab: search an address, create a Home Assistant zone, list and delete zones, and let the AI
suggest a name and icon. Needs Home Assistant (add-on mode). Standard library, plus aiohttp (already in the add-on) for
Home Assistant's websocket, which is the only way to create a zone."""
import asyncio
import json
import os
import re
import socket
import threading
import time
import urllib.parse
import urllib.request

TOKEN = os.environ.get("SUPERVISOR_TOKEN", "")
HA = "http://supervisor/core"
WS = "ws://supervisor/core/websocket"
UA = "HA-Manager/1.0 (Home Assistant add-on)"
_nominatim_lock = threading.Lock()
_last_nominatim = [0.0]


def ws_call(msg):
    """Run one Home Assistant websocket command and return the reply."""
    import aiohttp

    async def go():
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=20)) as s:
            async with s.ws_connect(WS) as ws:
                await ws.receive_json()  # auth_required
                await ws.send_json({"type": "auth", "access_token": TOKEN})
                if (await ws.receive_json()).get("type") != "auth_ok":
                    raise RuntimeError("Home Assistant auth failed")
                msg["id"] = 1
                await ws.send_json(msg)
                while True:
                    m = await ws.receive()
                    if m.type != aiohttp.WSMsgType.TEXT:
                        raise RuntimeError("Websocket closed early")
                    data = json.loads(m.data)
                    if data.get("id") == 1:
                        return data
    return asyncio.run(go())


def _get_json(url, params=None, timeout=12):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def geo_census(q):
    data = _get_json("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress",
                     {"address": q, "benchmark": "Public_AR_Current", "format": "json"})
    out = []
    for m in data.get("result", {}).get("addressMatches", []):
        name = m["matchedAddress"].title()
        name = re.sub(r",\s*([A-Za-z]{2}),", lambda x: ", " + x.group(1).upper() + ",", name)
        out.append({"display_name": name, "name": name.split(",")[0], "category": "place", "type": "address",
                    "lat": float(m["coordinates"]["y"]), "lon": float(m["coordinates"]["x"])})
    return out


def geo_nominatim(q):
    with _nominatim_lock:  # their policy: at most 1 request per second
        wait = 1.1 - (time.time() - _last_nominatim[0])
        if wait > 0:
            time.sleep(wait)
        _last_nominatim[0] = time.time()
        data = _get_json("https://nominatim.openstreetmap.org/search", {"q": q, "format": "jsonv2", "addressdetails": "1", "limit": "6"})
    return [{"display_name": d.get("display_name", ""), "name": d.get("name", ""), "category": d.get("category", ""),
             "type": d.get("type", ""), "lat": float(d["lat"]), "lon": float(d["lon"])} for d in data]


def geo_photon(q):
    data = _get_json("https://photon.komoot.io/api/", {"q": q, "limit": "6"})
    out = []
    for f in data.get("features", []):
        p = f.get("properties", {})
        street = " ".join(x for x in [p.get("housenumber"), p.get("street")] if x)
        parts = [p.get("name"), street, p.get("city") or p.get("town") or p.get("county"), p.get("state"), p.get("postcode")]
        lon, lat = f["geometry"]["coordinates"]
        out.append({"display_name": ", ".join(dict.fromkeys(x for x in parts if x)), "name": p.get("name", ""),
                    "category": p.get("osm_key", ""), "type": p.get("osm_value", ""), "lat": float(lat), "lon": float(lon)})
    return out


def search(q):
    q = str(q or "").strip()[:200]
    if not q:
        return {"results": [], "errors": []}
    providers = [("Census", geo_census), ("OpenStreetMap", geo_nominatim), ("Photon", geo_photon)]
    replies = [None] * 3

    def one(i):
        try:
            replies[i] = providers[i][1](q)
        except Exception as e:  # noqa: BLE001
            replies[i] = e
    ts = [threading.Thread(target=one, args=(i,), daemon=True) for i in range(3)]
    [t.start() for t in ts]
    [t.join(25) for t in ts]
    results, errors, seen = [], [], set()
    for (name, _), rep in zip(providers, replies):
        if isinstance(rep, Exception) or rep is None:
            errors.append("%s: %s" % (name, rep or "timed out"))
            continue
        for r in rep:
            key = (round(r["lat"], 4), round(r["lon"], 4))
            if key not in seen:
                seen.add(key)
                results.append(r)
    return {"results": results[:10], "errors": errors}


def zone_list():
    r = ws_call({"type": "zone/list"})
    return [{"id": z.get("id"), "name": z.get("name"), "icon": z.get("icon") or "", "radius": z.get("radius"),
             "latitude": z.get("latitude"), "longitude": z.get("longitude"), "passive": bool(z.get("passive"))} for z in r.get("result", [])]


def suggest(d, generate):
    """generate(prompt) -> the AI Task's answer as text (app.py passes checks.ai_generate)."""
    try:
        existing = ["%s (%s)" % (z["name"], z["icon"] or "no icon") for z in zone_list()]
    except Exception:  # noqa: BLE001
        existing = []
    prompt = ("You help name Home Assistant zones.\nPlace: %s\nOSM name: %s\nOSM category/type: %s/%s\n"
              "Existing zones (match this naming style): %s\n\n"
              "Pick a SHORT zone name (1-3 words, what a person would actually call this place) and ONE common Material Design Icons "
              "icon in the form mdi:icon-name (for example mdi:home, mdi:dumbbell, mdi:cart, mdi:briefcase). Reply with ONLY this JSON, nothing else:\n"
              '{"name": "...", "icon": "mdi:..."}') % (str(d.get("display_name", ""))[:300], str(d.get("name", ""))[:100], str(d.get("category", ""))[:40],
                                                      str(d.get("type", ""))[:40], ", ".join(existing) or "none")
    try:
        parsed = json.loads(re.search(r"\{.*?\}", generate(prompt), re.S).group(0))
        icon = str(parsed.get("icon", "")).strip()
        return {"name": str(parsed.get("name", "")).strip()[:60], "icon": icon if re.fullmatch(r"mdi:[a-z0-9-]+", icon) else ""}
    except Exception as e:  # noqa: BLE001
        return {"error": "AI could not answer: %s" % str(e)[:150]}


def create(d, default_radius):
    try:
        name = str(d["name"]).strip()[:60]
        if not name:
            raise ValueError("Name is required")
        lat, lon = float(d["latitude"]), float(d["longitude"])
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError("Those coordinates are not on Earth")
        payload = {"type": "zone/create", "name": name, "latitude": lat, "longitude": lon,
                   "radius": max(10.0, min(float(d.get("radius") or default_radius), 5000.0)), "passive": bool(d.get("passive", False))}
        icon = str(d.get("icon") or "").strip()
        if icon:
            if not re.fullmatch(r"mdi:[a-z0-9-]+", icon):
                raise ValueError("An icon looks like mdi:home")
            payload["icon"] = icon
    except (KeyError, ValueError, TypeError) as e:
        return {"ok": False, "error": "Bad input: %s" % e}
    try:
        r = ws_call(payload)
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)[:200]}
    if not r.get("success"):
        return {"ok": False, "error": r.get("error", {}).get("message", "Home Assistant refused it")}
    return {"ok": True, "zone": r.get("result")}


def delete(zone_id):
    if not re.fullmatch(r"[A-Za-z0-9_\-]{1,80}", str(zone_id or "")):
        return {"ok": False, "error": "Bad request"}
    try:
        r = ws_call({"type": "zone/delete", "zone_id": zone_id})
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)[:200]}
    if not r.get("success"):
        return {"ok": False, "error": r.get("error", {}).get("message", "Home Assistant refused it")}
    return {"ok": True}
