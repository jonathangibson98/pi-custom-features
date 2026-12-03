"""Installs the Add-on Launcher dashboard card, so it comes with this add-on instead of being set up by hand.

On start it copies the card into Home Assistant's www folder and adds it to the dashboard resources (the same thing
you would do by hand under Settings > Dashboards > Resources). It runs once, in the background, and does nothing if
everything is already in place.
"""
import asyncio, json, os, re, shutil

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "addon-launcher-card.js")
NAME = "addon-launcher-card"
WS_URL = "ws://supervisor/core/websocket"


def www_dir():
    for d in ("/homeassistant/www", "/config/www"):
        if os.path.isdir(os.path.dirname(d)) and os.path.isdir(d):
            return d
    return ""


def copy_card():
    """Copy the card into www. Returns (url, message)."""
    www = www_dir()
    if not www:
        return "", "Home Assistant has no www folder yet. Create /config/www, restart Home Assistant once, then restart this add-on."
    try:
        with open(SRC) as f:
            text = f.read()
    except OSError:
        return "", "The card file is missing from this add-on."
    m = re.search(r'VERSION\s*=\s*"([^"]+)"', text)
    ver = m.group(1) if m else "1"
    dst_dir = os.path.join(www, NAME)
    dst = os.path.join(dst_dir, NAME + ".js")
    os.makedirs(dst_dir, exist_ok=True)
    try:
        same = open(dst).read() == text
    except OSError:
        same = False
    if not same:
        shutil.copyfile(SRC, dst)
    return "/local/%s/%s.js?v=%s" % (NAME, NAME, ver), ""


async def _register(token, url):
    import aiohttp  # only needed for this one-time step

    async with aiohttp.ClientSession() as s, s.ws_connect(WS_URL, timeout=20) as ws:
        await ws.receive_json()
        await ws.send_json({"type": "auth", "access_token": token})
        if (await ws.receive_json()).get("type") != "auth_ok":
            return "Home Assistant refused the login for the dashboard resource step."
        n = 0

        async def call(msg):
            nonlocal n
            n += 1
            msg["id"] = n
            await ws.send_json(msg)
            while True:
                r = await asyncio.wait_for(ws.receive_json(), 20)
                if r.get("id") == n:
                    return r

        r = await call({"type": "lovelace/resources"})
        if not r.get("success"):
            return "Couldn't read the dashboard resources (%s). If your dashboards are set up in YAML, add the card there by hand." % ((r.get("error") or {}).get("message") or "unknown")
        mine = [x for x in r.get("result") or [] if NAME + ".js" in str(x.get("url"))]
        if any(x.get("url") == url for x in mine):
            return "ok"
        if mine:
            r = await call({"type": "lovelace/resources/update", "resource_id": mine[0]["id"], "res_type": "module", "url": url})
        else:
            r = await call({"type": "lovelace/resources/create", "res_type": "module", "url": url})
        if not r.get("success"):
            return "Couldn't add the card to the dashboard resources: %s" % ((r.get("error") or {}).get("message") or "unknown")
        return "added"


def install(token):
    """Returns a one-line result for the log."""
    url, why = copy_card()
    if not url:
        return why
    try:
        res = asyncio.run(_register(token, url))
    except Exception as e:  # noqa: BLE001
        return "Copied the card, but couldn't add it to the dashboard resources: %s" % e
    if res == "ok":
        return "Launcher card is installed (%s)." % url.split("?v=")[1]
    if res == "added":
        return "Launcher card installed. Reload your browser or the phone app once, then add the 'Add-on Launcher' card to a dashboard."
    return res
