"""Things Build mode can edit beyond automations, scripts and scenes: every template entity (made in the UI as a helper,
written in a YAML file, or managed by this add-on) and the helpers (input_boolean, input_number...).

- UI template helper: edited through Home Assistant's own options flow, so Home Assistant checks it.
- Template entity written in a YAML file: only its own block is replaced (the rest of the file, comments included, is kept),
  the old file is backed up, and Home Assistant's config check must pass or the change is put back.
- Helper made in the UI: edited with the helper's websocket update call.
"""
import logging
import re

import yaml

log = logging.getLogger("ai_builder.edit")

SKIP_DIRS = {".storage", "custom_components", ".git", "www", "deps", "blueprints", "tts", ".cloud", "ai_builder", "__pycache__", "node_modules"}
TEMPLATE_DOMAINS = ("sensor", "binary_sensor", "select", "number", "switch", "light", "button", "cover", "fan", "lock", "image",
                    "vacuum", "weather", "alarm_control_panel", "event", "update", "text", "humidifier", "siren", "valve")


class _Loose(yaml.SafeLoader):
    pass


_Loose.add_multi_constructor("!", lambda loader, suffix, node: loader.construct_scalar(node) if isinstance(node, yaml.ScalarNode) else None)


class _Dump(yaml.SafeDumper):
    pass


_Dump.add_representer(str, lambda d, s: d.represent_scalar("tag:yaml.org,2002:str", s, style="|" if "\n" in s else None))


def _indent(line):
    return len(line) - len(line.lstrip(" "))


def find_block(text, uid, field="unique_id"):
    """The lines (start, end) of the YAML list item that has `field: uid` (unique_id or name), and its dash column. None if not found."""
    lines = text.split("\n")
    pat = re.compile(r"^(\s*)(-\s+)?" + re.escape(field) + r":\s*[\"']?" + re.escape(uid) + r"[\"']?\s*(#.*)?$")
    for idx, ln in enumerate(lines):
        m = pat.match(ln)
        if not m:
            continue
        key_col = len(m.group(1)) + (len(m.group(2)) if m.group(2) else 0)
        dash = key_col - 2
        if dash < 0:
            continue
        start = None
        for i in range(idx, -1, -1):
            l = lines[i]
            if not l.strip():
                continue
            if _indent(l) == dash and l.lstrip().startswith("- "):
                start = i
                break
            if _indent(l) < dash:
                break
        if start is None:
            continue
        end = start + 1
        while end < len(lines) and (not lines[end].strip() or _indent(lines[end]) > dash):
            end += 1
        while end > start + 1 and not lines[end - 1].strip():
            end -= 1
        return start, end, dash
    return None


def parse_block(lines, start, end, dash):
    txt = "\n".join((l[dash:] if l.strip() else "") for l in lines[start:end])
    data = yaml.load(txt, Loader=_Loose)  # noqa: S506 - tolerant SafeLoader subclass
    if isinstance(data, list) and len(data) == 1 and isinstance(data[0], dict):
        return data[0]
    raise ValueError("it is not a single entity block")


class Editables:
    def __init__(self, conf_dir, ha, ws_call, helper_fields, write_file, slug):
        self.conf, self.ha, self.ws, self.helper_fields, self.write, self.slug = conf_dir, ha, ws_call, helper_fields, write_file, slug

    # ---------------------------------------------------------------- what exists
    def _yaml_files(self):
        out = []
        try:
            for p in sorted(self.conf.rglob("*.yaml")):
                rel = p.relative_to(self.conf)
                if any(part in SKIP_DIRS or part.startswith(".") for part in rel.parts[:-1]):
                    continue
                try:
                    if p.stat().st_size <= 600_000:
                        out.append(p)
                except OSError:
                    continue
                if len(out) >= 500:
                    break
        except OSError:
            pass
        return out

    def scan_yaml(self):
        """Every template entity written in the YAML files: [{file, domain, name, uid}]. Reads templates.yaml, template: in
        configuration.yaml and packages, so entities without a unique_id are found too."""
        out = []
        for p in self._yaml_files():
            try:
                text = p.read_text()
            except (OSError, UnicodeDecodeError):
                continue
            if "template" not in text and p.name not in ("templates.yaml", "template.yaml"):
                continue
            try:
                data = yaml.load(text, Loader=_Loose)  # noqa: S506 - tolerant SafeLoader subclass
            except yaml.YAMLError:
                continue
            tpl = data.get("template") if isinstance(data, dict) else data
            if isinstance(tpl, dict):
                tpl = [tpl]
            if not isinstance(tpl, list):
                continue
            rel = str(p.relative_to(self.conf))
            for blk in tpl:
                if not isinstance(blk, dict):
                    continue
                for dom in TEMPLATE_DOMAINS:
                    for ent in blk.get(dom) or []:
                        if isinstance(ent, dict) and ent.get("name") is not None:
                            out.append({"file": rel, "domain": dom, "name": str(ent["name"]), "uid": str(ent.get("unique_id") or "")})
        return out

    def locate_yaml(self, ref):
        """ref is 'file::field=value'. Returns (path, text, (start, end, dash)) or None."""
        rel, _, rest = ref.partition("::")
        field, _, value = rest.partition("=")
        if field not in ("unique_id", "name") or not value:
            return None
        p = (self.conf / rel).resolve()
        if self.conf.resolve() not in p.parents or not p.is_file():
            return None
        try:
            text = p.read_text()
        except (OSError, UnicodeDecodeError):
            return None
        b = find_block(text, value, field)
        return (p, text, b) if b else None

    async def list(self, app, states, reg, managed_ids):
        """Targets for template entities and helpers: [{kind, id, name, entity, where}]."""
        by_ent = {s["entity_id"]: s for s in states}
        ent_of_uid = {str(e.get("unique_id")): e.get("entity_id") for e in reg if e.get("platform") == "template" and e.get("unique_id")}
        out = []
        for t in self.scan_yaml():
            if t["uid"] in managed_ids:
                continue  # managed by this add-on, listed already
            field, value = ("unique_id", t["uid"]) if t["uid"] else ("name", t["name"])
            ent = ent_of_uid.get(t["uid"]) or f"{t['domain']}.{self.slug(t['name'])}"
            out.append({"kind": "template", "id": f"yaml:{t['file']}::{field}={value}", "name": t["name"], "entity": ent, "where": t["file"], "sub": t["domain"]})
        for e in reg:
            ent, plat = e.get("entity_id") or "", e.get("platform")
            if ent not in by_ent:
                continue
            name = (by_ent[ent].get("attributes") or {}).get("friendly_name") or ent
            dom = ent.split(".")[0]
            uid = str(e.get("unique_id") or "")
            if plat == "template" and dom in TEMPLATE_DOMAINS and e.get("config_entry_id"):
                out.append({"kind": "template", "id": "ui:" + e["config_entry_id"], "name": name, "entity": ent, "where": "Made in Helpers", "sub": dom})
            elif plat in self.helper_fields and dom == plat and uid:
                out.append({"kind": "helper", "id": f"{plat}:{uid}", "name": name, "entity": ent, "where": "Made in Helpers", "sub": plat})
        return out

    # ---------------------------------------------------------------- load
    async def load(self, app, kind, tid):
        tid = str(tid)
        if kind == "template" and tid.startswith("ui:"):
            fields = await self._flow_values(app, tid[3:])
            return fields
        if kind == "template" and tid.startswith("yaml:"):
            hit = self.locate_yaml(tid[5:])
            if not hit:
                raise RuntimeError("Could not find that template in your YAML files (it may have been renamed or moved).")
            p, text, (s, e, d) = hit
            try:
                return parse_block(text.split("\n"), s, e, d)
            except (ValueError, yaml.YAMLError) as ex:
                raise RuntimeError(f"Could not read its block in {p.name}: {ex}")
        if kind == "helper":
            t, _, hid = tid.partition(":")
            if t not in self.helper_fields:
                raise RuntimeError("That helper type can't be edited here.")
            r = await self.ws(app, {"type": f"{t}/list"})
            item = next((x for x in (r.get("result") or []) if str(x.get("id")) == hid), None) if r.get("success") else None
            if not item:
                raise RuntimeError("Could not load that helper (it may be written in YAML, which can't be changed from here).")
            return {"type": t, **{k: v for k, v in item.items() if k in self.helper_fields[t]}}
        return None

    async def _flow_values(self, app, entry_id):
        st, d = await self.ha(app, "POST", "/config/config_entries/options/flow", {"handler": entry_id})
        if st != 200 or not isinstance(d, dict) or not d.get("flow_id"):
            raise RuntimeError("Home Assistant would not open that helper for editing: %s" % (d if isinstance(d, str) else (d or {}).get("message", st)))
        try:
            if d.get("type") != "form":
                raise RuntimeError("That helper has no settings to edit here.")
            return self._schema_values(d.get("data_schema") or [])
        finally:
            await self.ha(app, "DELETE", "/config/config_entries/options/flow/" + str(d["flow_id"]))

    def _schema_values(self, schema):
        vals = {}
        for f in schema:
            name = f.get("name")
            if not name:
                continue
            if f.get("type") == "expandable":
                vals[name] = self._schema_values(f.get("schema") or [])
                continue
            sv = (f.get("description") or {}).get("suggested_value")
            if sv is None:
                sv = f.get("default")
            if sv is not None:
                vals[name] = sv
        return vals

    # ---------------------------------------------------------------- save
    async def save(self, app, it):
        src, tid, cfg = it.get("edit_src"), str(it.get("edit_id") or ""), dict(it.get("config") or {})
        if src == "ui":
            return await self._save_ui(app, tid, cfg)
        if src == "yaml":
            return await self._save_yaml(app, tid, cfg)
        if src == "helper":
            return await self._save_helper(app, tid, cfg)
        raise RuntimeError("Can't edit that here.")

    async def _save_ui(self, app, entry_id, cfg):
        st, d = await self.ha(app, "POST", "/config/config_entries/options/flow", {"handler": entry_id})
        if st != 200 or not isinstance(d, dict) or not d.get("flow_id"):
            raise RuntimeError("Home Assistant would not open that helper for editing.")
        fid = str(d["flow_id"])
        try:
            if d.get("type") != "form":
                raise RuntimeError("That helper has no settings to edit here.")
            allowed = {}

            def pick(schema, src):
                out = {}
                for f in schema:
                    n = f.get("name")
                    if n in src:
                        out[n] = pick(f.get("schema") or [], src[n]) if f.get("type") == "expandable" and isinstance(src[n], dict) else src[n]
                    elif f.get("type") == "expandable":
                        pass
                return out

            allowed = pick(d.get("data_schema") or [], cfg)
            missing = [f["name"] for f in d.get("data_schema") or [] if f.get("required") and f.get("name") and f["name"] not in allowed and f.get("type") != "expandable"]
            if missing:
                raise RuntimeError("The new version is missing: " + ", ".join(missing))
            st, r = await self.ha(app, "POST", "/config/config_entries/options/flow/" + fid, allowed)
            if st != 200 or not isinstance(r, dict):
                raise RuntimeError("Home Assistant said: %s" % (r if isinstance(r, str) else (r or {}).get("message", st)))
            if r.get("type") == "create_entry":
                fid = ""
                return {"entity": None, "name": str(cfg.get("name") or "Template helper")}
            errs = r.get("errors") or {}
            raise RuntimeError("Home Assistant rejected it: " + (", ".join(f"{k}: {v}" for k, v in errs.items()) or "it needs another step that can't be done here."))
        finally:
            if fid:
                await self.ha(app, "DELETE", "/config/config_entries/options/flow/" + fid)

    async def _save_yaml(self, app, uid, cfg):
        hit = self.locate_yaml(uid)
        if not hit:
            raise RuntimeError("Could not find that template in your YAML files any more.")
        p, text, (s, e, d) = hit
        if "unique_id=" in uid.partition("::")[2][:10]:
            cfg["unique_id"] = uid.partition("=")[2]
        if not cfg.get("name"):
            raise RuntimeError("The template needs a name.")
        block = yaml.dump([cfg], Dumper=_Dump, sort_keys=False, allow_unicode=True, width=1000, default_flow_style=False).rstrip("\n")
        new_lines = [(" " * d + l) if l else l for l in block.split("\n")]
        lines = text.split("\n")
        new_text = "\n".join(lines[:s] + new_lines + lines[e:])
        self.write(p, new_text, True)  # keeps a backup copy of the old file
        st, c = await self.ha(app, "POST", "/config/core/check_config", {})
        if st == 200 and isinstance(c, dict) and c.get("result") == "invalid":
            p.write_text(text)  # put it back
            raise RuntimeError("Home Assistant's config check failed, so nothing was changed: " + str(c.get("errors"))[:300])
        st, r = await self.ha(app, "POST", "/services/template/reload", {})
        if st != 200:
            raise RuntimeError("Saved, but the template reload failed: %s" % r)
        return {"entity": None, "name": str(cfg.get("name")), "note": f"Saved in {p.relative_to(self.conf)}. The old file is backed up."}

    async def _save_helper(self, app, tid, cfg):
        t, _, hid = tid.partition(":")
        if t not in self.helper_fields:
            raise RuntimeError("That helper type can't be edited here.")
        fields = {k: cfg[k] for k in self.helper_fields[t] if k in cfg}
        if not fields.get("name"):
            raise RuntimeError("The helper needs a name.")
        r = await self.ws(app, {"type": f"{t}/update", f"{t}_id": hid, **fields})
        if not r.get("success"):
            raise RuntimeError((r.get("error") or {}).get("message", "Home Assistant would not change that helper."))
        return {"entity": None, "name": fields["name"]}
