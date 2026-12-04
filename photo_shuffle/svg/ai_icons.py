"""Ready-made artwork for the AI logo maker.

Language models are poor at inventing the outline of a real object. This looks the words of a request up in the free
Iconify library, hands the AI the matches by number, and swaps its <icon .../> tags for the professionally drawn
shapes. Only single words from the request are sent to Iconify. Any failure just means the AI draws on its own."""
import asyncio
import logging
import re

import aiohttp

log = logging.getLogger("svg_maker.icons")

API = "https://api.iconify.design"
SETS = ("mdi", "ph", "tabler")  # Material Design Icons (Apache 2.0), Phosphor (MIT), Tabler (MIT)
PER_WORD, MAX_ICONS, MAX_WORDS = 3, 9, 4
SKIP = set("a an the and or of with in on at to for it its my our around inside outside over under logo icon image "
           "picture make draw create design that this some like looking look style color colors background no not "
           "text letters please want me i is be behind front next top bottom big small new simple cool better".split())
COLOR = re.compile(r"#[0-9a-fA-F]{3,8}|[a-zA-Z]+|url\(#[\w.-]+\)")
TAG = re.compile(r"<icon\b([^>]*?)(?:/>|>\s*</icon\s*>)", re.I)


def keywords(text):
    words = [w for w in re.findall(r"[a-z]{3,}", str(text).lower()) if w not in SKIP]
    return list(dict.fromkeys(words))[:MAX_WORDS]


async def _json(http, url, params):
    async with http.get(url, params=params, timeout=aiohttp.ClientTimeout(total=8)) as r:
        return await r.json(content_type=None) if r.status == 200 else {}


async def find(http, text):
    """[{"name", "body", "width", "height"}] for the words in a request."""
    try:
        names = []
        for word in keywords(text):
            res = await _json(http, API + "/search", {"query": word, "prefixes": ",".join(SETS), "limit": "32"})
            hits = [n for n in res.get("icons", []) if ":" in n]
            # exact names first, then the shortest, which are the plain versions of the thing
            hits.sort(key=lambda n: (n.split(":")[1] != word, len(n.split(":")[1])))
            names += hits[:PER_WORD]
        names = list(dict.fromkeys(names))[:MAX_ICONS]
        data = {}
        for prefix in {n.split(":")[0] for n in names}:
            wanted = sorted(n.split(":")[1] for n in names if n.startswith(prefix + ":"))
            data[prefix] = await _json(http, "%s/%s.json" % (API, prefix), {"icons": ",".join(wanted)})
        out = []
        for n in names:
            prefix, key = n.split(":", 1)
            d = data.get(prefix) or {}
            icon = (d.get("icons") or {}).get(key)
            if icon and icon.get("body") and " id=" not in icon["body"]:
                out.append({"name": n, "body": icon["body"], "width": icon.get("width") or d.get("width") or 16,
                            "height": icon.get("height") or d.get("height") or 16})
        return out
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, AttributeError) as e:
        log.warning("Icon library not reachable, the AI will draw on its own: %s", e)
        return []


def prompt_lines(icons):
    if not icons:
        return []
    return [
        "READY-MADE ARTWORK. These professionally drawn symbols are available by number:",
        *("  %d = %s" % (i, x["name"]) for i, x in enumerate(icons, 1)),
        'Place one with <icon n="1" x="96" y="96" size="320" color="#1f2937"/> (x, y is its top-left corner on the '
        '512 grid, size its width; color may be a hex color, currentColor or url(#gradientId); optional rotate="-15").',
        "When a symbol matches an object in the request, you MUST use it instead of drawing that object yourself. "
        "Pick the best match, make it large, and add the background shape, rings, gradients, highlights and accents "
        "around it yourself. Draw later shapes on top of earlier ones. Ignore symbols that do not fit.", "",
    ]


def _num(attrs, key, default):
    try:
        return float(attrs.get(key, default))
    except ValueError:
        return float(default)


def expand(svg, icons):
    """Swap every <icon/> tag for the real shapes."""
    def one(m):
        a = dict(re.findall(r'([\w-]+)\s*=\s*"([^"]*)"', m.group(1)))
        n = int(_num(a, "n", 0))
        if not 1 <= n <= len(icons):
            return ""
        icon = icons[n - 1]
        color = a.get("color", "currentColor")
        if not COLOR.fullmatch(color):
            color = "currentColor"
        x, y, size = _num(a, "x", 0), _num(a, "y", 0), _num(a, "size", 320)
        scale = size / icon["width"]
        move = "translate(%g %g) scale(%g)" % (x, y, scale)
        if a.get("rotate"):
            move = "rotate(%g %g %g) " % (_num(a, "rotate", 0), x + size / 2, y + icon["height"] * scale / 2) + move
        extra = ' opacity="%g"' % _num(a, "opacity", 1) if "opacity" in a else ""
        return '<g transform="%s" fill="%s"%s>%s</g>' % (move, color, extra,
                                                       icon["body"].replace("currentColor", color))
    return TAG.sub(one, svg)
