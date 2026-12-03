"""Click-to-style options for a card, and the "show it on my dashboard" preview.

The choices are written into the card's own card_mod style, between two markers, together with a copy of the choices.
So they travel with the card to the dashboard and back, and the buttons read them again next time.
"""
import copy
import json
import re

import card_sync

BLOCK = re.compile(r"\n?/\* aib-design:start .*?/\* aib-design:end \*/\n?", re.S)
SEL = "ha-card:not(#aib1):not(#aib2)"  # strong enough to win over the card's own !important styles
NUMBERS = {"height": (40, 2000), "padding": (0, 80), "margin": (0, 60), "radius": (0, 60), "zoom": (50, 250),
           "opacity": (0, 100), "blur": (0, 40), "border": (0, 10)}
CHOICES = {"width": ("1", "2", "3", "full"), "align": ("left", "center", "right"), "overflow": ("auto", "hidden"),
           "vcenter": ("yes",), "shadow": ("none", "soft", "strong")}
COLORS = ("bg", "text", "borderColor")
SHADOWS = {"none": "none", "soft": "0 4px 12px rgba(0,0,0,0.25)", "strong": "0 10px 30px rgba(0,0,0,0.55)"}


def clean(design):
    out = {}
    d = design if isinstance(design, dict) else {}
    for k, (lo, hi) in NUMBERS.items():
        v = d.get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            out[k] = int(min(max(v, lo), hi))
    for k, allowed in CHOICES.items():
        if d.get(k) in allowed:
            out[k] = d[k]
    for k in COLORS:
        if re.match(r"^#[0-9a-fA-F]{6}$", str(d.get(k) or "")):
            out[k] = d[k].lower()
    return out


def rgba(hex_, percent):
    return "rgba(%d, %d, %d, %s)" % (int(hex_[1:3], 16), int(hex_[3:5], 16), int(hex_[5:7], 16), round(percent / 100, 2))


def css(d):
    rules = []

    def add(prop, value):
        rules.append("  %s: %s !important;" % (prop, value))

    if "height" in d:
        add("height", "%dpx" % d["height"])
        add("min-height", "%dpx" % d["height"])
        add("box-sizing", "border-box")
    if "height" in d or "overflow" in d:
        add("overflow", d.get("overflow", "hidden"))
    for key, prop in (("padding", "padding"), ("margin", "margin"), ("radius", "border-radius")):
        if key in d:
            add(prop, "%dpx" % d[key])
    if "bg" in d or "opacity" in d:
        add("background", rgba(d.get("bg", "#ffffff"), d.get("opacity", 100 if "bg" in d else 6)))
    if "blur" in d:
        add("backdrop-filter", "blur(%dpx)" % d["blur"])
        add("-webkit-backdrop-filter", "blur(%dpx)" % d["blur"])
    if "border" in d or "borderColor" in d:
        add("border", "%dpx solid %s" % (d.get("border", 1), d.get("borderColor", "#ffffff")))
    if "shadow" in d:
        add("box-shadow", SHADOWS[d["shadow"]])
    if d.get("vcenter"):
        add("display", "flex")
        add("flex-direction", "column")
        add("justify-content", "center")
    out = ["%s {\n%s\n}" % (SEL, "\n".join(rules))] if rules else []
    inside = ["  %s: %s !important;" % (p, d[k]) for k, p in (("align", "text-align"), ("text", "color")) if k in d]
    if inside:
        out.append("%s,\n%s *:not(style) {\n%s\n}" % (SEL, SEL, "\n".join(inside)))
    if "zoom" in d:
        out.append("%s > *:not(style) {\n  zoom: %s;\n}" % (SEL, d["zoom"] / 100))
    return "\n".join(out)


def stored(style):
    m = re.search(r"/\* aib-design:start (\{[^\n]*\}) \*/", style)
    try:
        return json.loads(m.group(1)) if m else {}
    except ValueError:
        return {}


def apply(card, design, title=None):
    """A copy of the card with these choices. title: None leaves it alone, "" removes it."""
    card = copy.deepcopy(card)
    wrapped = card.get("type") == "conditional" and isinstance(card.get("card"), dict)
    target = card["card"] if wrapped else card
    if isinstance(target.get("cards"), list):
        raise ValueError("These options work on one card at a time, not a stack or grid of cards.")
    d = clean(design)
    mod = target.get("card_mod") if isinstance(target.get("card_mod"), dict) else {}
    style = mod.get("style")
    holder, key = mod, "style"
    if isinstance(style, dict):
        holder, key = style, "."
        style = style.get(".")
    style = style if isinstance(style, str) else ""
    old = stored(style)
    rest = BLOCK.sub("\n", style).strip("\n")
    if d:
        block = "/* aib-design:start %s */\n%s\n/* aib-design:end */" % (json.dumps(d, sort_keys=True), css(d))
        rest = (rest + "\n" if rest else "") + block
    if rest:
        holder[key] = rest + "\n"
        target["card_mod"] = mod
    elif key in holder:
        del holder[key]
        if holder is not mod and not holder:
            mod.pop("style", None)
        if not mod:
            target.pop("card_mod", None)
    # width lives on the outer card; only ever remove what was set here before
    width = d.get("width")
    if width or old.get("width"):
        for name, prop, value in (("view_layout", "grid-column", "1 / -1" if width == "full" else "span %s" % width),
                                  ("grid_options", "columns", "full" if width in ("3", "full") else int(width or 0) * 4)):
            box = card.get(name) if isinstance(card.get(name), dict) else {}
            if width:
                box[prop] = value
                card[name] = box
            else:
                box.pop(prop, None)
                if not box:
                    card.pop(name, None)
    if title is not None:
        if str(title).strip():
            target["title"] = str(title).strip()[:120]
        else:
            target.pop("title", None)
    return card


def preview_config(card, config, link=None, view=0):
    """A one-view dashboard showing the card where it would sit. config None means the card by itself."""
    if card.get("type") == "conditional" and isinstance(card.get("card"), dict):
        # a show / hide card would be invisible while its switch is off, so preview what is inside it
        card = dict(card["card"], **{k: card[k] for k in ("view_layout", "grid_options") if k in card})
    if config is None:
        return {"views": [{"title": "Preview", "path": "preview", "cards": [card]}]}
    config = copy.deepcopy(config)
    views = config.get("views") or []
    if not views:
        return preview_config(card, None)
    if link:
        unit = card_sync.find(card_sync.units(config), link)
        if unit:
            old = unit[2]
            unit[0][unit[1]] = card
            for i, v in enumerate(views):
                if any(u[2] is card for u in card_sync.units({"views": [v]})):
                    view = i
                    break
            else:
                unit[0][unit[1]] = old
    chosen = views[view if 0 <= view < len(views) else 0]
    if not any(u[2] is card for u in card_sync.units({"views": [chosen]})):
        if chosen.get("type") == "sections" or chosen.get("sections"):
            chosen["sections"] = [{"type": "grid", "cards": [card]}] + list(chosen.get("sections") or [])
        elif chosen.get("type") == "panel":
            chosen["cards"] = [card]
        else:
            chosen["cards"] = [card] + list(chosen.get("cards") or [])
    chosen.pop("visible", None)
    chosen.pop("subview", None)
    return dict(config, views=[chosen])
