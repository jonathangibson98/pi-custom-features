"""Keep the Cards page and your dashboards in step.

Any dashboard card that reads a sensor written by one of your facts or announcements is listed in Cards by itself.
Change it on the dashboard and Cards follows; change it in Cards and press Save and the dashboard follows.
Only that one card is ever replaced, and the dashboard's previous version is kept first.
"""
import asyncio
import difflib
import hashlib
import json
import logging
import re
import time

import yaml

log = logging.getLogger("ai_builder.card_sync")


class _Dumper(yaml.SafeDumper):
    pass


def _text(dumper, value):
    return dumper.represent_scalar("tag:yaml.org,2002:str", value, style="|" if "\n" in value else None)


_Dumper.add_representer(str, _text)


def dump(card):
    return yaml.dump(card, Dumper=_Dumper, sort_keys=False, allow_unicode=True, width=1000)


def digest(card):
    return hashlib.sha1(json.dumps(card, sort_keys=True, default=str).encode()).hexdigest()


def units(config):
    """Every single card on a dashboard as (parent, index or key, card). Stacks and grids are looked inside;
    a show/hide (conditional) wrapper stays together with the one card it wraps."""
    out = []

    def visit(parent, key):
        card = parent[key]
        if not isinstance(card, dict):
            return
        if isinstance(card.get("cards"), list):
            for i in range(len(card["cards"])):
                visit(card["cards"], i)
            return
        inner = card.get("card")
        if card.get("type") == "conditional" and isinstance(inner, dict) and isinstance(inner.get("cards"), list):
            visit(card, "card")
            return
        if card.get("type"):
            out.append((parent, key, card))

    for view in (config or {}).get("views") or []:
        for holder in [view] + list(view.get("sections") or []):
            for i in range(len(holder.get("cards") or [])):
                visit(holder["cards"], i)
    return out


def reads(card, sensor):
    return re.search(r"(?<![\w.])" + re.escape(sensor) + r"(?!\w)", json.dumps(card)) is not None


def find(found, link, last=""):
    """The dashboard card a saved card is linked to: the identical one, else the same-numbered one reading its sensor."""
    for unit in found:
        if digest(unit[2]) == link.get("hash"):
            return unit
    if not link.get("sensor"):
        # a card added by hand that reads no fact: after a dashboard edit, take the card that still looks most like it
        try:
            was = json.dumps(yaml.safe_load(last or ""), sort_keys=True, default=str)
        except yaml.YAMLError:
            return None
        scored = [(difflib.SequenceMatcher(None, was, json.dumps(u[2], sort_keys=True, default=str), autojunk=False).ratio(), i)
                  for i, u in enumerate(found)]
        best = max(scored, default=(0, 0))
        return found[best[1]] if best[0] >= 0.75 else None
    same = [u for u in found if reads(u[2], link["sensor"])]
    n = link.get("n", 0)
    return same[n] if n < len(same) else None


def number(found, unit, sensor):
    same = [u[2] for u in found if reads(u[2], sensor)]
    return next((i for i, c in enumerate(same) if c is unit[2]), 0)


def view_of(config, card):
    """(number, name) of the view a card sits on."""
    for i, view in enumerate((config or {}).get("views") or []):
        if any(u[2] is card for u in units({"views": [view]})):
            return i, str(view.get("title") or view.get("path") or "View %d" % (i + 1))
    return 0, ""


def key_of(link):
    return "%s|%s|%d" % (link.get("url", ""), link.get("sensor", ""), link.get("n", 0))


def reconcile(lib, boards, sources, ignored):
    """Bring the saved cards in line with the dashboards that could be read. Returns True when something changed.
    boards: [(url, title, config)]. sources: {sensor: made item}."""
    before = json.dumps(lib, sort_keys=True)
    now = time.strftime("%Y-%m-%d %H:%M")
    for url, title, config in boards:
        found = units(config)
        taken = []
        linked = [(cid, item) for cid, item in lib.items()
                  if ((item.get("state") or {}).get("link") or {}).get("url") == url]
        exact = {}
        for cid, item in linked:
            unit = next((u for u in found if digest(u[2]) == item["state"]["link"].get("hash")
                         and not any(u[2] is t for t in taken)), None)
            if unit:
                exact[cid] = unit
                taken.append(unit[2])
        for cid, item in linked:
            state = item["state"]
            link = state["link"]
            unit = exact.get(cid) or find([u for u in found if not any(u[2] is t for t in taken)], link, state.get("yaml"))
            if unit is None:
                if link.get("auto"):
                    del lib[cid]
                else:
                    state.pop("link")
                continue
            if cid not in exact:
                taken.append(unit[2])
            if digest(unit[2]) != link.get("hash"):
                state["yaml"] = dump(unit[2])
                link["hash"] = digest(unit[2])
                item["updated"] = now
            link["n"] = number(found, unit, link.get("sensor") or "")
            link["title"] = title
        for unit in found:
            if any(unit[2] is t for t in taken):
                continue
            sensor = next((s for s in sources if reads(unit[2], s)), None)
            if not sensor:
                continue
            link = {"url": url, "title": title, "sensor": sensor, "n": number(found, unit, sensor), "hash": digest(unit[2])}
            if key_of(link) in ignored:
                continue
            taken.append(unit[2])
            same = None
            for item in lib.values():
                state = item.get("state") or {}
                if state.get("link"):
                    continue
                try:
                    if yaml.safe_load(state.get("yaml") or "") == unit[2]:
                        same = item
                        break
                except yaml.YAMLError:
                    pass
            if same:
                same["state"]["link"] = link
                link["view_no"], link["view"] = view_of(config, unit[2])
                continue
            made = sources[sensor]
            info = made.get("file") or {}
            base = re.sub(r"[^a-z0-9]+", "_", (made.get("name") or sensor).lower()).strip("_")[:50] or "card"
            cid, i = base, 2
            while cid in lib:
                cid, i = "%s_%d" % (base, i), i + 1
            name = (made.get("name") or sensor)[:70] + " card"
            text = dump(unit[2])
            toggle = made.get("toggle") or ""
            lib[cid] = {"id": cid, "name": name, "updated": now, "state": {
                "name": name, "request": "Brought in from your %s dashboard." % title, "entities": [sensor],
                "toggle": toggle if toggle in text else "", "style": "any", "yaml": text, "notes": "", "needs": [],
                "unknown": [], "source": {"kind": made.get("kind"), "id": made.get("id"), "name": made.get("name")},
                "shape": info.get("shape") or "", "link": dict(link, auto=True)}}
    for url, title, config in boards:  # note which view each linked card is on, for the grouped list
        found = units(config)
        for item in lib.values():
            link = (item.get("state") or {}).get("link")
            if link and link.get("url") == url:
                unit = find(found, link, item["state"].get("yaml"))
                if unit:
                    link["view_no"], link["view"] = view_of(config, unit[2])
    return json.dumps(lib, sort_keys=True) != before


def label(card):
    """A name a person would recognise for one dashboard card."""
    inner = card.get("card") if card.get("type") == "conditional" and isinstance(card.get("card"), dict) else card
    text = str(inner.get("content") or "")
    kind = str(inner.get("type") or "card").replace("custom:", "")
    if inner.get("title") or inner.get("name"):
        return str(inner.get("title") or inner.get("name")).strip()[:60]
    if "ticker" in text:
        return "Scrolling ticker"
    if "person-row" in text:
        return "People and places list"
    found = re.search(r"['\"]((?:sensor|calendar|weather|media_player|person)\.[a-z0-9_]+)", json.dumps(inner).replace("\\", ""))
    if found:
        return "%s (%s)" % (found.group(1).split(".", 1)[1].replace("_", " ").title(), kind)
    return kind


def view_cards(config, view):
    views = (config or {}).get("views") or []
    return units({"views": [views[view]]}) if 0 <= view < len(views) else []


class CardSync:
    def __init__(self, dashboards, library, save_library, made, ignored_file, preview):
        self.dash, self.library, self.save_library = dashboards, library, save_library
        self.made, self.ignored_file, self.preview = made, ignored_file, preview
        self.lock = asyncio.Lock()

    def ignored(self):
        try:
            return set(json.loads(self.ignored_file.read_text()))
        except (OSError, ValueError):
            return set()

    def forget(self, item):
        """Deleted in Cards: leave the dashboard alone and don't bring it back."""
        link = (item.get("state") or {}).get("link")
        if link:
            self.ignored_file.write_text(json.dumps(sorted(self.ignored() | {key_of(link)})))

    def sources(self):
        out = {}
        for x in self.made():
            sensor = (x.get("file") or {}).get("sensor") if x.get("kind") in ("announcement", "fact") else None
            if sensor and re.match(r"^[a-z_]+\.[a-z0-9_]+$", sensor):
                out.setdefault(sensor, x)
        return out

    async def sync(self, app):
        async with self.lock:
            boards = []
            for b in await self.dash.list_all(app):
                url = b.get("url_path") or ""
                if url == self.preview or b.get("mode") == "yaml":
                    continue
                try:
                    boards.append((url, b.get("title") or url, await self.dash.get_config(app, url)))
                except RuntimeError:
                    continue  # automatic or unreadable dashboard: leave its cards as they are
            lib = self.library()
            if reconcile(lib, boards, self.sources(), self.ignored()):
                self.save_library(lib)

    async def add(self, app, url, title, view, index, expected):
        """Link one chosen dashboard card. Returns the saved item (the existing one if it is already listed)."""
        async with self.lock:
            config = await self.dash.get_config(app, url)
            here = view_cards(config, view)
            if not 0 <= index < len(here) or digest(here[index][2]) != expected:
                raise ValueError("That dashboard just changed. Open the list again.")
            card = here[index][2]
            found = units(config)
            unit = next(u for u in found if u[2] is card)
            lib = self.library()
            n = number(found, unit, "")
            for item in lib.values():
                link = (item.get("state") or {}).get("link")
                if link and link.get("url") == url and link.get("hash") == expected and (not link.get("sensor") or link.get("sensor") in json.dumps(card)):
                    return item
            link = {"url": url, "title": title, "sensor": "", "n": n, "hash": expected}
            link["view_no"], link["view"] = view_of(config, card)
            name = label(card)
            base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:50] or "card"
            cid, i = base, 2
            while cid in lib:
                cid, i = "%s_%d" % (base, i), i + 1
            lib[cid] = {"id": cid, "name": name, "updated": time.strftime("%Y-%m-%d %H:%M"), "state": {
                "name": name, "request": "Added from your %s dashboard." % title, "entities": [], "toggle": "", "style": "any",
                "yaml": dump(card), "notes": "", "needs": [], "unknown": [], "source": None, "shape": "", "link": link}}
            self.save_library(lib)
            return lib[cid]

    async def push(self, app, item, base):
        """Write a saved card back to its dashboard. base is the dashboard version the editor started from.
        Returns a message when it could not, else an empty string."""
        state = item["state"]
        link = state["link"]
        try:
            card = yaml.safe_load(state.get("yaml") or "")
        except yaml.YAMLError:
            card = None
        if not isinstance(card, dict) or not card.get("type"):
            return "Saved here, but the dashboard was not changed: that YAML is not a card."
        inner = card.get("card")
        if isinstance(card.get("cards"), list) or (isinstance(inner, dict) and isinstance(inner.get("cards"), list)):
            return "Saved here, but not sent: a synced card has to stay one card, not a stack. Paste stacks in by hand."
        if digest(card) == link.get("hash"):
            return ""
        if base != link.get("hash"):
            return "Not sent: this card changed on the dashboard while you had it open. Open it again, then redo your change."
        try:
            config = await self.dash.get_config(app, link["url"])
            unit = find(units(config), link)
            if unit is None:
                return "Saved here, but that card is no longer on the dashboard."
            if digest(unit[2]) != link.get("hash"):
                return "Not sent: this card changed on the dashboard. Open it again, then redo your change."
            self.dash.keep_version(link["url"], json.loads(json.dumps(config)), "Before Cards updated one card")
            unit[0][unit[1]] = card
            await self.dash.save_config(app, link["url"], config)
        except Exception as e:  # noqa: BLE001
            return "Saved here, but Home Assistant did not update the dashboard: %s" % e
        link["hash"] = digest(card)
        link["n"] = number(units(config), next(u for u in units(config) if u[2] is card), link["sensor"])
        return ""

    async def send(self, app, cid, url, title, view):
        """Put a saved, not-yet-linked card at the end of one dashboard view, and link it so later saves update it.
        Returns (item, message): the message is set (and item None) when it could not be done."""
        async with self.lock:
            lib = self.library()
            item = lib.get(cid)
            if not item:
                return None, "Save the card first."
            state = item["state"]
            if state.get("link"):
                return None, "That card is already on your %s dashboard. Save sends your changes there." % state["link"].get("title", "")
            try:
                card = yaml.safe_load(state.get("yaml") or "")
            except yaml.YAMLError:
                card = None
            if not isinstance(card, dict) or not card.get("type"):
                return None, "That YAML is not a card."
            inner = card.get("card")
            if isinstance(card.get("cards"), list) or (isinstance(inner, dict) and isinstance(inner.get("cards"), list)):
                return None, "Stacks can't be sent and kept in step. Paste a stack in by hand."
            config = await self.dash.get_config(app, url)
            views = (config or {}).get("views") or []
            if not 0 <= view < len(views):
                return None, "That dashboard view is not there any more. Pick it again."
            v = views[view]
            if isinstance(v.get("sections"), list) and v["sections"]:
                v["sections"][-1].setdefault("cards", []).append(card)   # a sections view: the last section
            elif v.get("type") == "panel" and v.get("cards"):
                return None, "That view shows a single card full screen, so there is no room to add one."
            else:
                v.setdefault("cards", []).append(card)
            self.dash.keep_version(url, json.loads(json.dumps(config)), "Before Cards added a card")
            await self.dash.save_config(app, url, config)
            found = units(config)
            unit = next((u for u in found if u[2] is card), None)
            link = {"url": url, "title": title, "sensor": "", "n": number(found, unit, "") if unit else 0, "hash": digest(card)}
            link["view_no"], link["view"] = view_of(config, card)
            state["link"] = link
            item["updated"] = time.strftime("%Y-%m-%d %H:%M")
            self.save_library(lib)
            return item, ""

    async def loop(self, app):
        await asyncio.sleep(20)
        while True:
            try:
                await self.sync(app)
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001 - try again next round
                log.warning("card sync: %s", e)
            await asyncio.sleep(60)
