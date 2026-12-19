"use strict";
/* replaceChildren and append print null as text; drop null and false so optional pieces can be left out */
(function () {
  for (const m of ["replaceChildren", "append"]) {
    const base = Element.prototype[m];
    Element.prototype[m] = function (...kids) { return base.apply(this, kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false)); };
  }
})();
/* The visual editor for automations and scripts. The config is edited in place; every block can also be edited as YAML,
   so anything the pickers do not know about is still reachable. */

const S = {look: {entities: [], services: {}, areas: [], devices: []}, ents: {}, areas: {}, devs: {}, kind: "automation", list: [],
           cur: null, cfg: null, orig: null, dirty: false, backups: []};
const clone = o => JSON.parse(JSON.stringify(o));
const isObj = v => v !== null && typeof v === "object" && !Array.isArray(v);
const toList = v => v == null || v === "" ? [] : Array.isArray(v) ? v : [v];
const entName = id => (S.ents[id] && S.ents[id].name) || "";
const nice = id => { const n = entName(id); return n ? n : String(id); };
const short = (t, n = 70) => { t = String(t == null ? "" : t).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const dump = o => jsyaml.dump(o, {lineWidth: 100, noRefs: true, sortKeys: false});

function touch() {
  S.dirty = true;
  $("#save").disabled = false; $("#dirty").hidden = false; $("#savemsg").textContent = "";
}
/* any real change inside the editor marks it unsaved; the search boxes of the pickers are marked data-nd */
document.addEventListener("input", e => { if ($("#ed").contains(e.target) && !e.target.closest("[data-nd]")) touch(); });
document.addEventListener("change", e => { if ($("#ed").contains(e.target) && !e.target.closest("[data-nd]")) touch(); });

function setKey(obj, key, val) {
  if (val === "" || val == null || (Array.isArray(val) && !val.length)) delete obj[key]; else obj[key] = val;
}
/* typed text -> a number, true/false, a list or map, or the text as it is (templates stay text) */
function smart(text) {
  const t = String(text).trim();
  if (t === "") return "";
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === "true" || t === "false") return t === "true";
  if (/^[\[{]/.test(t) && !t.startsWith("{{") && !t.startsWith("{%")) { try { return jsyaml.load(t); } catch (e) { /* keep as text */ } }
  return text;
}
const F = (label, node, help) => el("div", {class: "fld"}, label ? el("label", {class: "l"}, label) : null, node, help ? el("p", {class: "help"}, help) : null);

/* ---------- small inputs ---------- */
function tx(obj, key, o = {}) {
  const i = o.multi ? el("textarea", {class: o.code === false ? "" : "code", rows: o.rows || 3, placeholder: o.ph || ""}) : el("input", {type: "text", placeholder: o.ph || ""});
  const v = obj[key];
  i.value = v == null ? "" : typeof v === "string" ? v : (isObj(v) || Array.isArray(v)) ? JSON.stringify(v) : String(v);
  i.addEventListener("input", () => setKey(obj, key, o.smart ? smart(i.value) : i.value));
  return i;
}
function nm(obj, key, o = {}) {
  const v = obj[key];
  if (typeof v === "string" && v !== "") return tx(obj, key, {ph: o.ph, smart: true});  /* a template or entity id: keep it as text */
  const i = el("input", {type: "number", placeholder: o.ph || "", step: o.step || "any"});
  if (o.min != null) i.min = o.min; if (o.max != null) i.max = o.max;
  i.value = v == null ? "" : v;
  i.addEventListener("input", () => { const t = i.value.trim(); if (t === "") delete obj[key]; else obj[key] = Number(t); });
  return i;
}
function chk(obj, key, label, o = {}) {
  const c = el("input", {type: "checkbox"});
  c.checked = o.inv ? obj[key] === false : (obj[key] == null ? !!o.def : !!obj[key]);
  c.addEventListener("change", () => {
    if (o.inv) { if (c.checked) obj[key] = false; else delete obj[key]; }
    else if (c.checked === !!o.def && o.def != null) delete obj[key]; else obj[key] = c.checked;
  });
  return el("label", {class: "check"}, c, el("span", {}, label));
}
function sel(obj, key, opts, o = {}) {
  const s = el("select", {});
  const cur = obj[key] == null ? "" : String(obj[key]);
  s.append(el("option", {value: ""}, o.blank || "(not set)"));
  const have = opts.map(x => String(x[0]));
  if (cur && !have.includes(cur)) s.append(el("option", {value: cur}, cur));
  opts.forEach(([v, l]) => s.append(el("option", {value: String(v)}, l)));
  s.value = cur;
  s.addEventListener("change", () => setKey(obj, key, s.value));
  return s;
}

/* ---------- search box that lists things as you type ---------- */
function combo(itemsFn, onPick, ph, o = {}) {
  const inp = el("input", {type: "text", placeholder: ph || "Search or type…", "data-nd": "1", autocomplete: "off", autocapitalize: "off"});
  const dd = el("div", {class: "dd", hidden: true});
  const wrap = el("div", {class: "combo"}, inp, dd);
  const pick = v => { v = String(v || "").trim(); if (!v) return; if (!o.keep) inp.value = ""; dd.hidden = true; onPick(v); };
  const show = () => {
    const q = inp.value.trim().toLowerCase(), items = itemsFn();
    const words = q.replace(/[._]/g, " ").split(/\s+/).filter(Boolean);
    const hit = (words.length ? items.filter(x => { const h = (x.id + " " + x.label + " " + (x.sub || "")).toLowerCase().replace(/[._]/g, " "); return words.every(w => h.includes(w)); }) : items).slice(0, 40);
    dd.replaceChildren(...hit.map(x => el("div", {class: "opt", onpointerdown: e => { e.preventDefault(); pick(x.id); }},
      el("b", {}, x.label), x.label !== x.id ? el("span", {class: "dim small"}, "  " + x.id) : null, x.sub ? el("div", {class: "dim small"}, short(x.sub, 90)) : null)));
    const t = inp.value.trim();
    if (t && !items.some(x => x.id === t)) dd.append(el("div", {class: "opt custom", onpointerdown: e => { e.preventDefault(); pick(t); }}, "Use “" + t + "”"));
    dd.hidden = !dd.children.length;
  };
  inp.addEventListener("input", show); inp.addEventListener("focus", show);
  inp.addEventListener("blur", () => { setTimeout(() => { dd.hidden = true; }, 150); if (o.blurPick && inp.value.trim()) pick(inp.value); });
  inp.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const f = dd.querySelector(".opt");
    if (f) f.dispatchEvent(new Event("pointerdown")); else pick(inp.value);
  });
  wrap.input = inp;
  return wrap;
}
const entItems = domains => () => {
  const d = domains && domains.length ? domains : null;
  return S.look.entities.filter(e => !d || d.includes(e.id.split(".")[0])).map(e => ({id: e.id, label: e.name, sub: ""}));
};
const areaItems = () => S.look.areas.map(a => ({id: a.id, label: a.name}));
const devItems = () => S.look.devices.map(a => ({id: a.id, label: a.name}));

/* a list of chips plus a search box to add more. get() returns an array, set(array) stores it */
function chipsEd(get, set, itemsFn, o = {}) {
  const box = el("div", {class: "chipsed"});
  const label = o.label || (v => nice(v));
  const fire = () => box.dispatchEvent(new Event("change", {bubbles: true}));
  const draw = () => {
    const cur = get();
    const chips = cur.map((v, i) => el("button", {type: "button", class: "chip x", title: String(v), onclick: () => { const n = get().slice(); n.splice(i, 1); set(n); draw(); fire(); }}, short(label(v), 40)));
    const add = (!o.single || !cur.length) ? combo(itemsFn, v => { set(get().concat([v])); draw(); fire(); }, o.ph) : null;
    box.replaceChildren(...chips, add);
  };
  draw();
  return box;
}
/* an entity, area or device picker that keeps the shape that was there (one value or a list) */
function pickIn(obj, key, itemsFn, o = {}) {
  const wasList = Array.isArray(obj[key]);
  return chipsEd(() => toList(obj[key]), l => { setKey(obj, key, (wasList || l.length > 1 || o.list) ? l : l[0]); },
    itemsFn, Object.assign({label: o.label}, o));
}
const entPick = (obj, key, o = {}) => pickIn(obj, key, entItems(o.domains), Object.assign({ph: "Search entities…", single: o.single}, o));
/* one value with a search list, text kept as typed */
function oneCombo(obj, key, itemsFn, ph) {
  const c = combo(itemsFn, v => {
    if (obj[key] === v) return;
    obj[key] = v; c.input.value = v; c.dispatchEvent(new Event("change", {bubbles: true})); c.dispatchEvent(new Event("picked", {bubbles: true}));
  }, ph, {keep: true, blurPick: true});
  c.input.value = obj[key] == null ? "" : obj[key];
  return c;
}

/* ---------- durations (hours / minutes / seconds) ---------- */
function durEd(obj, key) {
  const v = obj[key], box = el("div", {});
  const draw = () => {
    const cur = obj[key];
    if (isObj(cur) || cur == null) {
      const d = isObj(cur) ? cur : {};
      const mk = (k, lab) => {
        const i = el("input", {type: "number", min: 0, placeholder: "0"}); i.value = d[k] != null && d[k] !== 0 ? d[k] : "";
        i.addEventListener("input", () => {
          const o = isObj(obj[key]) ? obj[key] : {}; const t = i.value.trim();
          if (t === "") delete o[k]; else o[k] = Number(t);
          if (Object.keys(o).length) obj[key] = o; else delete obj[key];
        });
        return el("div", {}, i, el("span", {}, lab));
      };
      box.replaceChildren(el("div", {class: "dur"}, mk("hours", "hours"), mk("minutes", "minutes"), mk("seconds", "seconds"), mk("milliseconds", "ms")),
        el("button", {type: "button", class: "btn quiet sm", onclick: () => { obj[key] = obj[key] ? "00:00:00" : "00:00:05"; draw(); }}, "Type it as text instead"));
    } else {
      const t = tx(obj, key, {ph: "00:00:05 or {{ template }}"});
      box.replaceChildren(t, el("button", {type: "button", class: "btn quiet sm", onclick: () => { delete obj[key]; draw(); touch(); }}, "Use hours / minutes / seconds instead"));
    }
  };
  draw();
  return box;
}

/* ---------- any value: text, number, true/false, or YAML for lists and maps ---------- */
function yamlBox(get, set, rows) {
  const t = el("textarea", {class: "code yb", rows: rows || 4, spellcheck: "false"});
  const err = el("div", {class: "errtxt"});
  t.value = dump(get()).replace(/\n$/, "");
  t.addEventListener("input", () => { try { set(jsyaml.load(t.value)); err.textContent = ""; } catch (e) { err.textContent = "Not valid YAML yet: " + short(e.message, 120); } });
  return el("div", {}, t, err);
}
function anyIn(obj, key) {
  const v = obj[key];
  if (typeof v === "boolean") return chk(obj, key, v ? "Yes" : "No", {});
  if (isObj(v) || Array.isArray(v)) return yamlBox(() => obj[key], x => { obj[key] = x; }, 4);
  if (typeof v === "number") return nm(obj, key);
  const multi = typeof v === "string" && (v.includes("\n") || v.length > 70);
  return tx(obj, key, {multi, smart: true, rows: 3, code: multi && /\{[{%]/.test(v)});
}
/* a list of "name: value" rows for anything without a special form */
function kvEd(obj, o = {}) {
  const box = el("div", {}), skip = new Set(o.skip || []);
  const draw = () => {
    const rows = Object.keys(obj).filter(k => !skip.has(k)).map(k => el("div", {class: "kvrow"}, el("b", {}, k), anyIn(obj, k),
      el("button", {type: "button", class: "btn quiet sm", title: "Remove", onclick: () => { delete obj[k]; draw(); touch(); }}, "✕")));
    const nameIn = el("input", {type: "text", placeholder: o.addph || "Add a setting (name)…", "data-nd": "1", style: "max-width:260px"});
    const addBtn = el("button", {type: "button", class: "btn sm", onclick: () => { const k = nameIn.value.trim(); if (!k) return; if (!(k in obj)) obj[k] = ""; draw(); touch(); }}, "＋ Add");
    nameIn.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); addBtn.click(); } });
    box.replaceChildren(...rows, el("div", {class: "row", style: "margin-top:10px"}, nameIn, addBtn));
  };
  draw();
  return box;
}

/* ---------- service pickers and fields ---------- */
const svcItems = () => Object.entries(S.look.services).map(([id, v]) => ({id, label: v.name, sub: v.description}));
function targetEd(a) {
  const t = isObj(a.target) ? a.target : {};
  const box = el("div", {});
  box.addEventListener("change", () => { if (Object.keys(t).length) a.target = t; else delete a.target; });
  box.append(F("Entities", pickIn(t, "entity_id", entItems(), {ph: "Search entities…", list: true})),
    F("Areas (everything in the area)", pickIn(t, "area_id", areaItems, {ph: "Search areas…", label: v => (S.areas[v] || {}).name || v, list: true})),
    F("Devices", pickIn(t, "device_id", devItems, {ph: "Search devices…", label: v => (S.devs[v] || {}).name || v, list: true})));
  return box;
}
function fieldIn(data, key, def) {
  const s = def.selector || {}, type = Object.keys(s)[0] || "", cfg = (type && isObj(s[type])) ? s[type] : {}, cur = data[key];
  if (typeof cur === "string" && /\{[{%]/.test(cur)) return tx(data, key, {multi: cur.length > 70, smart: false});  /* a template */
  if (type === "boolean") return chk(data, key, "On", {});
  if (type === "number") {
    const n = nm(data, key, {min: cfg.min, max: cfg.max, step: cfg.step});
    return el("div", {}, n, cfg.unit_of_measurement || cfg.min != null ? el("p", {class: "help"}, (cfg.min != null ? cfg.min + " to " + cfg.max + " " : "") + (cfg.unit_of_measurement || "")) : null);
  }
  if (type === "select" && !cfg.multiple && Array.isArray(cfg.options)) {
    return sel(data, key, cfg.options.map(o => isObj(o) ? [o.value, o.label || o.value] : [o, String(o).replace(/_/g, " ")]));
  }
  if (type === "text") return tx(data, key, {multi: !!cfg.multiline, code: false});
  if (type === "entity") {
    const doms = toList(cfg.domain);
    return pickIn(data, key, entItems(doms), {ph: "Search entities…", single: !cfg.multiple});
  }
  if (type === "time") return tx(data, key, {ph: "HH:MM:SS"});
  return anyIn(data, key);
}
function serviceBody(a) {
  const keyName = "action" in a || !("service" in a) ? "action" : "service";
  const box = el("div", {});
  const draw = () => {
    const sid = a[keyName] || "", def = S.look.services[sid];
    const pickSvc = F("What to do", oneCombo(a, keyName, svcItems, "Search for a service, e.g. light turn on…"),
      def ? def.description : (sid ? "I don't know this service (it may be a template or from something not installed). You can still edit its data below." : ""));
    pickSvc.addEventListener("picked", draw);
    const parts = [pickSvc];
    if (!sid) { box.replaceChildren(...parts); return; }
    if (a.target !== undefined || !def || def.target) parts.push(F("Who or what", targetEd(a)));
    if (a.data !== undefined && !isObj(a.data)) { parts.push(F("Data", anyIn(a, "data"))); box.replaceChildren(...parts); return; }
    const fields = def ? def.fields : {};
    const fbox = el("div", {});
    const drawFields = () => {
      const have = Object.keys(fields).filter(k => k in (a.data || {}) || fields[k].required);
      const rows = have.map(k => {
        const d = fields[k], dd = a.data || (a.data = {});
        return F((d.name || k) + (d.required ? " *" : ""), el("div", {class: "row", style: "flex-wrap:nowrap"},
          el("div", {class: "grow"}, fieldIn(dd, k, d)),
          d.required ? null : el("button", {type: "button", class: "btn quiet sm", title: "Remove this setting", onclick: () => { delete a.data[k]; if (!Object.keys(a.data).length) delete a.data; drawFields(); touch(); }}, "✕")), d.description);
      });
      const left = Object.keys(fields).filter(k => !have.includes(k));
      const adder = left.length ? el("select", {"data-nd": "1", onchange: e => { const k = e.target.value; if (!k) return; (a.data || (a.data = {}))[k] = fields[k].selector && fields[k].selector.boolean ? true : (fields[k].selector && fields[k].selector.number ? (fields[k].selector.number.min || 0) : ""); drawFields(); touch(); }},
        el("option", {value: ""}, "＋ Add a setting…"), left.map(k => el("option", {value: k}, fields[k].name || k))) : null;
      const extra = Object.keys(a.data || {}).filter(k => !(k in fields));
      const exBox = extra.length || !def ? F(def ? "Other settings" : "Settings", kvEd(a.data || (a.data = {}), {skip: Object.keys(fields)})) : null;
      fbox.replaceChildren(...rows, adder ? el("div", {class: "fld"}, adder) : null, exBox);
    };
    drawFields();
    parts.push(fbox);
    box.replaceChildren(...parts);
  };
  draw();
  return box;
}

/* ---------- state / value helpers for triggers and conditions ---------- */
const COMMON_STATES = ["on", "off", "home", "not_home", "unavailable", "unknown", "open", "closed", "locked", "unlocked", "playing", "paused", "idle", "heat", "cool", "auto"];
function stateItems(entityIds) {
  return () => {
    const set = new Set();
    toList(entityIds()).forEach(id => { const e = S.ents[id]; if (e) { (e.options || []).forEach(o => set.add(o)); if (e.state) set.add(e.state); } });
    COMMON_STATES.forEach(s => set.add(s));
    return [...set].map(s => ({id: s, label: s}));
  };
}
function stateField(obj, key, entKey, o = {}) {
  /* values are text; "on" and "off" must stay text, so nothing is converted */
  if (o.multi) return chipsEd(() => toList(obj[key]).map(String), l => setKey(obj, key, l.length === 1 ? l[0] : l), stateItems(() => obj[entKey]), {label: v => v, ph: "Pick or type a state…"});
  return oneCombo(obj, key, stateItems(() => obj[entKey]), "Any state");
}

/* ---------- the kinds of trigger, condition and action ---------- */
const SUN = [["sunrise", "Sunrise"], ["sunset", "Sunset"]];
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const en = v => short(toList(v).map(nice).join(", ") || "…", 60);

const TRIGGER = {
  state: {label: "State changes", icon: "⇄", make: () => ({trigger: "state", entity_id: []}),
    sum: t => en(t.entity_id) + (t.to != null ? " → " + t.to : "") + (t.from != null ? " from " + t.from : ""),
    body: t => el("div", {}, F("Entities", entPick(t, "entity_id")), F("Attribute (leave blank for the state itself)", tx(t, "attribute", {ph: "e.g. brightness"})),
      F("From", stateField(t, "from", "entity_id")), F("To", stateField(t, "to", "entity_id")), F("For how long it stays that way", durEd(t, "for")))},
  numeric_state: {label: "Number goes above or below", icon: "#", make: () => ({trigger: "numeric_state", entity_id: []}),
    sum: t => en(t.entity_id) + (t.above != null ? " above " + t.above : "") + (t.below != null ? " below " + t.below : ""),
    body: t => el("div", {}, F("Entities", entPick(t, "entity_id")), F("Attribute (blank = the state)", tx(t, "attribute")),
      F("Above", nm(t, "above")), F("Below", nm(t, "below")), F("Value template (optional)", tx(t, "value_template", {multi: true, rows: 2})), F("For how long", durEd(t, "for")))},
  time: {label: "At a time", icon: "⏰", make: () => ({trigger: "time", at: "07:00:00"}),
    sum: t => toList(t.at).join(", "),
    body: t => F("At (HH:MM:SS, or a time helper)", tx(t, "at", {ph: "07:00:00"}))},
  time_pattern: {label: "Every so often", icon: "↻", make: () => ({trigger: "time_pattern", minutes: "/5"}),
    sum: t => ["hours", "minutes", "seconds"].filter(k => t[k] != null).map(k => k + " " + t[k]).join(", "),
    body: t => el("div", {}, F("Hours", tx(t, "hours", {ph: "e.g. /2"})), F("Minutes", tx(t, "minutes", {ph: "e.g. /5 or 30"})), F("Seconds", tx(t, "seconds", {ph: "e.g. /10"})))},
  sun: {label: "Sunrise or sunset", icon: "☀", make: () => ({trigger: "sun", event: "sunset"}),
    sum: t => t.event + (t.offset ? " " + t.offset : ""),
    body: t => el("div", {}, F("When", sel(t, "event", SUN)), F("Offset (e.g. -00:30:00 for half an hour before)", tx(t, "offset", {ph: "00:00:00"})))},
  homeassistant: {label: "Home Assistant starts or stops", icon: "⏻", make: () => ({trigger: "homeassistant", event: "start"}),
    sum: t => t.event, body: t => F("When", sel(t, "event", [["start", "Starts"], ["shutdown", "Shuts down"]]))},
  zone: {label: "Someone enters or leaves a zone", icon: "📍", make: () => ({trigger: "zone", entity_id: [], zone: "zone.home", event: "enter"}),
    sum: t => en(t.entity_id) + " " + t.event + " " + nice(t.zone),
    body: t => el("div", {}, F("People or trackers", entPick(t, "entity_id", {domains: ["person", "device_tracker"]})), F("Zone", entPick(t, "zone", {domains: ["zone"], single: true})),
      F("Event", sel(t, "event", [["enter", "Enters"], ["leave", "Leaves"]])))},
  event: {label: "An event happens", icon: "⚡", make: () => ({trigger: "event", event_type: ""}),
    sum: t => t.event_type, body: t => el("div", {}, F("Event type", tx(t, "event_type")), F("Event data (must match)", kvEd(isObj(t.event_data) ? t.event_data : (t.event_data = {}), {})))},
  template: {label: "A template becomes true", icon: "{}", make: () => ({trigger: "template", value_template: "{{ true }}"}),
    sum: t => short(t.value_template, 60), body: t => el("div", {}, F("Template", tx(t, "value_template", {multi: true})), F("For how long", durEd(t, "for")))},
  conversation: {label: "Voice command", icon: "🎤", make: () => ({trigger: "conversation", command: ["Do the thing"]}),
    sum: t => toList(t.command).join(" / "), body: t => F("What you say (one per line, {name} for a blank)", (() => {
      const a = el("textarea", {rows: 3}); a.value = toList(t.command).join("\n");
      a.addEventListener("input", () => { const l = a.value.split("\n").map(x => x.trim()).filter(Boolean); setKey(t, "command", l.length === 1 ? l[0] : l); }); return a; })())},
  mqtt: {label: "MQTT message", icon: "📡", make: () => ({trigger: "mqtt", topic: ""}), sum: t => t.topic,
    body: t => el("div", {}, F("Topic", tx(t, "topic")), F("Payload (optional)", tx(t, "payload")))},
  webhook: {label: "Webhook", icon: "🌐", make: () => ({trigger: "webhook", webhook_id: ""}), sum: t => t.webhook_id, body: t => F("Webhook ID", tx(t, "webhook_id"))},
};
const trigType = t => String(t.trigger || t.platform || "");
const trigKey = t => ("trigger" in t) || !("platform" in t) ? "trigger" : "platform";

const COND = {
  state: {label: "Entity is in a state", icon: "⇄", make: () => ({condition: "state", entity_id: [], state: "on"}),
    sum: c => en(c.entity_id) + " is " + toList(c.state).join(" or "),
    body: c => el("div", {}, F("Entities", entPick(c, "entity_id")), F("State (any of these)", stateField(c, "state", "entity_id", {multi: true})),
      F("Attribute (blank = the state)", tx(c, "attribute")), F("For at least", durEd(c, "for")), F("When there are several entities", sel(c, "match", [["all", "All of them"], ["any", "Any of them"]], {blank: "All of them"})))},
  numeric_state: {label: "Number is above or below", icon: "#", make: () => ({condition: "numeric_state", entity_id: [], below: 80}),
    sum: c => en(c.entity_id) + (c.above != null ? " > " + c.above : "") + (c.below != null ? " < " + c.below : ""),
    body: c => el("div", {}, F("Entities", entPick(c, "entity_id")), F("Attribute (blank = the state)", tx(c, "attribute")), F("Above", nm(c, "above")), F("Below", nm(c, "below")), F("Value template (optional)", tx(c, "value_template", {multi: true, rows: 2})))},
  template: {label: "Template is true", icon: "{}", make: () => ({condition: "template", value_template: "{{ true }}"}), sum: c => short(c.value_template, 60),
    body: c => F("Template", tx(c, "value_template", {multi: true}))},
  time: {label: "Time of day or weekday", icon: "⏰", make: () => ({condition: "time", after: "08:00:00", before: "22:00:00"}),
    sum: c => (c.after ? "after " + c.after + " " : "") + (c.before ? "before " + c.before + " " : "") + toList(c.weekday).join(","),
    body: c => el("div", {}, F("After", tx(c, "after", {ph: "08:00:00"})), F("Before", tx(c, "before", {ph: "22:00:00"})),
      F("On these days (none picked = every day)", chipsEd(() => toList(c.weekday), l => setKey(c, "weekday", l), () => WEEKDAYS.map(d => ({id: d, label: d})), {label: v => v, ph: "Add a day…"})))},
  sun: {label: "Sun is up or down", icon: "☀", make: () => ({condition: "sun", after: "sunset"}), sum: c => (c.after ? "after " + c.after : "") + (c.before ? " before " + c.before : ""),
    body: c => el("div", {}, F("After", sel(c, "after", SUN)), F("Before", sel(c, "before", SUN)), F("After offset", tx(c, "after_offset", {ph: "-00:30:00"})), F("Before offset", tx(c, "before_offset", {ph: "00:30:00"})))},
  trigger: {label: "What triggered it", icon: "▶", make: () => ({condition: "trigger", id: []}), sum: c => toList(c.id).join(", "),
    body: c => F("Trigger ID is (any of these)", chipsEd(() => toList(c.id).map(String), l => setKey(c, "id", l.length === 1 ? l[0] : l), () => triggerIds().map(i => ({id: i, label: i})), {label: v => v, ph: "Pick a trigger ID…"}), "Set an ID on a trigger first, then it shows up here.")},
  zone: {label: "Someone is in a zone", icon: "📍", make: () => ({condition: "zone", entity_id: [], zone: "zone.home"}), sum: c => en(c.entity_id) + " in " + nice(c.zone),
    body: c => el("div", {}, F("People or trackers", entPick(c, "entity_id", {domains: ["person", "device_tracker"]})), F("Zone", entPick(c, "zone", {domains: ["zone"], single: true})))},
  and: {label: "All of these (AND)", icon: "∧", make: () => ({condition: "and", conditions: []}), sum: c => (c.conditions || []).length + " conditions", body: c => F("All must be true", listEd("condition", c.conditions || (c.conditions = []), 1))},
  or: {label: "Any of these (OR)", icon: "∨", make: () => ({condition: "or", conditions: []}), sum: c => (c.conditions || []).length + " conditions", body: c => F("At least one must be true", listEd("condition", c.conditions || (c.conditions = []), 1))},
  not: {label: "None of these (NOT)", icon: "¬", make: () => ({condition: "not", conditions: []}), sum: c => (c.conditions || []).length + " conditions", body: c => F("All of these must be false", listEd("condition", c.conditions || (c.conditions = []), 1))},
};
const condType = c => String(c.condition || "");

/* anything without a special form: target + options + the rest as rows */
function genericBody(o) {
  const box = el("div", {});
  if (isObj(o.target) || "target" in o) box.append(F("Who or what", targetEd(o)));
  const skip = ["alias", "enabled", "id", "target", "trigger", "platform", "condition", "continue_on_error", "metadata"];
  box.append(F("Settings", kvEd(o, {skip})));
  return box;
}

const ACTION = {
  service: {label: "Do something (call a service)", icon: "▶", make: () => ({action: "", data: {}}), sum: a => { const s = a.action || a.service || "…"; const d = S.look.services[s]; return (d ? d.name + " · " : "") + s + (a.target ? " → " + en(a.target.entity_id || a.target.area_id) : ""); }, body: serviceBody},
  delay: {label: "Wait a set time", icon: "⏱", make: () => ({delay: {hours: 0, minutes: 0, seconds: 5, milliseconds: 0}}),
    sum: a => isObj(a.delay) ? ["hours", "minutes", "seconds", "milliseconds"].filter(k => a.delay[k]).map(k => a.delay[k] + " " + k.replace("milli", "m").replace("seconds", "s").replace("minutes", "min").replace("hours", "h")).join(" ") || "0" : String(a.delay),
    body: a => F("Wait for", durEd(a, "delay"))},
  wait_template: {label: "Wait until a template is true", icon: "⏳", make: () => ({wait_template: "{{ true }}", timeout: {seconds: 30}, continue_on_timeout: true}), sum: a => short(a.wait_template, 60),
    body: a => el("div", {}, F("Template", tx(a, "wait_template", {multi: true})), F("Give up after", durEd(a, "timeout")), chk(a, "continue_on_timeout", "Carry on with the next step if it times out", {def: true}))},
  wait_for_trigger: {label: "Wait for a trigger", icon: "⏳", make: () => ({wait_for_trigger: [], timeout: {seconds: 30}, continue_on_timeout: true}), sum: a => toList(a.wait_for_trigger).length + " trigger(s)",
    body: a => el("div", {}, F("Wait for any of", listEd("trigger", a.wait_for_trigger = toList(a.wait_for_trigger), 1)), F("Give up after", durEd(a, "timeout")), chk(a, "continue_on_timeout", "Carry on if it times out", {def: true}))},
  variables: {label: "Set variables", icon: "x=", make: () => ({variables: {}}), sum: a => Object.keys(a.variables || {}).join(", "),
    body: a => F("Variables (use templates like {{ states('sensor.x') }})", kvEd(isObj(a.variables) ? a.variables : (a.variables = {}), {addph: "New variable name…"}))},
  if: {label: "If / then / else", icon: "?", make: () => ({if: [], then: []}), sum: a => (toList(a.if).length) + " condition(s)",
    body: a => {
      const box = el("div", {});
      const draw = () => {
        box.replaceChildren(F("If", listEd("condition", a.if = toList(a.if), 1)), F("Then", listEd("action", a.then = toList(a.then), 1)),
          "else" in a ? F("Otherwise", el("div", {}, listEd("action", a.else = toList(a.else), 1), el("button", {type: "button", class: "btn quiet sm", onclick: () => { delete a.else; draw(); touch(); }}, "Remove the “otherwise” part")))
            : el("button", {type: "button", class: "btn sm", style: "margin-top:10px", onclick: () => { a.else = []; draw(); touch(); }}, "＋ Add an “otherwise” part"));
      };
      draw(); return box;
    }},
  choose: {label: "Choose (different things in different cases)", icon: "⑂", make: () => ({choose: [{conditions: [], sequence: []}]}), sum: a => toList(a.choose).length + " case(s)" + ("default" in a ? " + default" : ""),
    body: a => {
      const box = el("div", {});
      const draw = () => {
        const opts = toList(a.choose); a.choose = opts;
        const cases = opts.map((o, i) => {
          o.conditions = toList(o.conditions); o.sequence = toList(o.sequence);
          const ctl = el("span", {class: "ctl"}, mvBtn("↑", () => { if (i) { [opts[i - 1], opts[i]] = [opts[i], opts[i - 1]]; draw(); touch(); } }), mvBtn("↓", () => { if (i < opts.length - 1) { [opts[i + 1], opts[i]] = [opts[i], opts[i + 1]]; draw(); touch(); } }),
            confirmTap(el("button", {type: "button", class: "btn sm danger"}, "✕"), "Sure?", () => { opts.splice(i, 1); draw(); touch(); }));
          return el("div", {class: "optrow"}, el("div", {class: "row"}, el("b", {}, "Case " + (i + 1)), el("div", {class: "grow"}, tx(o, "alias", {ph: "Name this case (optional)"})), ctl),
            F("When", listEd("condition", o.conditions, 2)), F("Do", listEd("action", o.sequence, 2)));
        });
        box.replaceChildren(...cases, el("button", {type: "button", class: "btn sm", style: "margin-top:10px", onclick: () => { opts.push({conditions: [], sequence: []}); draw(); touch(); }}, "＋ Add a case"),
          "default" in a ? F("If none of the cases match", el("div", {}, listEd("action", a.default = toList(a.default), 1), el("button", {type: "button", class: "btn quiet sm", onclick: () => { delete a.default; draw(); touch(); }}, "Remove the default")))
            : el("div", {}, el("button", {type: "button", class: "btn sm", style: "margin-top:6px", onclick: () => { a.default = []; draw(); touch(); }}, "＋ Add a “none of these” default")));
      };
      draw(); return box;
    }},
  repeat: {label: "Repeat", icon: "↻", make: () => ({repeat: {count: 3, sequence: []}}), sum: a => { const r = a.repeat || {}; return r.count != null ? r.count + " times" : r.while ? "while…" : r.until ? "until…" : r.for_each ? "for each…" : ""; },
    body: a => {
      const r = isObj(a.repeat) ? a.repeat : (a.repeat = {sequence: []}), box = el("div", {});
      const mode = r.while ? "while" : r.until ? "until" : r.for_each != null ? "for_each" : "count";
      const draw = m => {
        const cur = m || mode;
        const pick = el("select", {onchange: e => { ["count", "while", "until", "for_each"].forEach(k => delete r[k]); if (e.target.value === "count") r.count = 3; else if (e.target.value === "for_each") r.for_each = []; else r[e.target.value] = []; draw(e.target.value); touch(); }},
          [["count", "A number of times"], ["while", "While conditions are true"], ["until", "Until conditions are true"], ["for_each", "For each item in a list"]].map(([v, l]) => el("option", {value: v, selected: v === cur}, l)));
        const parts = [F("How", pick)];
        if (cur === "count") parts.push(F("Times", tx(r, "count", {smart: true})));
        else if (cur === "for_each") parts.push(F("Items (one per line, or a template)", yamlBox(() => r.for_each, x => { r.for_each = x; }, 3)));
        else parts.push(F(cur === "while" ? "While" : "Until", listEd("condition", r[cur] = toList(r[cur]), 1)));
        parts.push(F("Do this each time", listEd("action", r.sequence = toList(r.sequence), 1)));
        box.replaceChildren(...parts);
      };
      draw(); return box;
    }},
  parallel: {label: "Do these at the same time", icon: "⫴", make: () => ({parallel: []}), sum: a => toList(a.parallel).length + " things", body: a => F("All start together", listEd("action", a.parallel = toList(a.parallel), 1))},
  sequence: {label: "Group of steps", icon: "☰", make: () => ({sequence: []}), sum: a => toList(a.sequence).length + " steps", body: a => F("In order", listEd("action", a.sequence = toList(a.sequence), 1))},
  stop: {label: "Stop", icon: "■", make: () => ({stop: "Done"}), sum: a => a.stop, body: a => el("div", {}, F("Reason", tx(a, "stop")), chk(a, "error", "Treat this as an error"))},
  event: {label: "Fire an event", icon: "⚡", make: () => ({event: "", event_data: {}}), sum: a => a.event, body: a => el("div", {}, F("Event name", tx(a, "event")), F("Event data", kvEd(isObj(a.event_data) ? a.event_data : (a.event_data = {}), {})))},
  condition: {label: "Stop here unless…", icon: "⛔", make: () => ({condition: "state", entity_id: [], state: "on"}), sum: a => "unless " + (COND[condType(a)] ? COND[condType(a)].sum(a) : condType(a)), body: a => condBody(a)},
  other: {label: "Something else (YAML)", icon: "⚙", make: () => ({}), sum: a => Object.keys(a).filter(k => !["alias", "enabled"].includes(k)).join(", "), body: a => genericBody(a)},
};
function actType(a) {
  if ("action" in a || "service" in a) return "service";
  for (const k of ["delay", "wait_template", "wait_for_trigger", "variables", "if", "choose", "repeat", "parallel", "sequence", "stop", "event"]) if (k in a) return k;
  if ("condition" in a) return "condition";
  return "other";
}
function condBody(c) {
  const t = condType(c), def = COND[t];
  const sw = F("Kind of check", (() => { const s = el("select", {onchange: e => { if (!COND[e.target.value]) return; const nv = COND[e.target.value].make(), keep = {alias: c.alias, enabled: c.enabled}; Object.keys(c).forEach(k => delete c[k]); Object.assign(c, nv); Object.entries(keep).forEach(([k, v]) => { if (v != null) c[k] = v; }); redrawAll(); touch(); }},
    Object.entries(COND).map(([k, v]) => el("option", {value: k, selected: k === t}, v.label)), !def ? el("option", {value: "", selected: true}, t || "other") : null); return s; })());
  return el("div", {}, sw, def ? def.body(c) : genericBody(c));
}

/* ---------- blocks and lists ---------- */
const OPEN = new WeakMap();
const mvBtn = (t, fn) => el("button", {type: "button", class: "btn sm", title: t === "↑" ? "Move up" : "Move down", onclick: e => { e.stopPropagation(); fn(); }}, t);
let CUR_REDRAW = () => {};
const redrawAll = () => CUR_REDRAW();

function triggerIds() { return (S.cfg && S.cfg.triggers ? S.cfg.triggers : []).map(t => t && t.id).filter(i => i != null && i !== "").map(String); }

const TABLE = {trigger: TRIGGER, condition: COND, action: ACTION};
const typeOf = {trigger: trigType, condition: condType, action: actType};

function makeBlock(kind, obj, arr, idx, redraw, depth, n) {
  const tbl = TABLE[kind], tid = typeOf[kind](obj), def = tbl[tid] || (kind === "trigger" ? {label: tid || "Other trigger", icon: "⚙", sum: () => "", body: genericBody}
    : kind === "condition" ? {label: tid || "Other condition", icon: "⚙", sum: () => "", body: genericBody} : ACTION.other);
  if (!OPEN.has(obj)) OPEN.set(obj, depth === 0 ? n <= 5 : n <= 2);
  const blk = el("div", {class: "blk"}), arrow = el("span", {class: "arrow"}), ti = el("span", {class: "ti"}), su = el("span", {class: "su"});
  const body = el("div", {class: "bb"}), yb = el("div", {hidden: true});
  const upd = () => {
    blk.classList.toggle("off", obj.enabled === false);
    ti.textContent = (def.icon || "") + " " + (obj.alias ? obj.alias : def.label);
    let s = ""; try { s = obj.alias ? def.label + " · " + def.sum(obj) : def.sum(obj); } catch (e) { s = ""; }
    su.textContent = short(s, 90);
  };
  const setOpen = o => { OPEN.set(obj, o); body.hidden = !o; arrow.textContent = o ? "▾" : "▸"; };
  const yamlOpen = () => {
    if (!yb.hidden) { yb.hidden = true; return; }
    const t = el("textarea", {class: "code yb", rows: 8, spellcheck: "false"}), err = el("div", {class: "errtxt"});
    t.value = dump(obj).replace(/\n$/, "");
    yb.replaceChildren(el("p", {class: "help"}, "This is the whole block. Change anything, then press Apply."), t, err,
      el("div", {class: "row", style: "margin-top:6px"}, el("button", {type: "button", class: "btn primary sm", onclick: () => {
        try { const v = jsyaml.load(t.value); if (!isObj(v)) throw new Error("It has to be a set of “name: value” lines."); Object.keys(obj).forEach(k => delete obj[k]); Object.assign(obj, v); OPEN.set(obj, true); touch(); redraw(); } catch (e) { err.textContent = short(e.message, 160); } }}, "Apply"),
      el("button", {type: "button", class: "btn quiet sm", onclick: () => { yb.hidden = true; }}, "Close")));
    yb.hidden = false;
  };
  const ctl = el("span", {class: "ctl"},
    mvBtn("↑", () => { if (idx > 0) { [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]]; touch(); redraw(); } }),
    mvBtn("↓", () => { if (idx < arr.length - 1) { [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]]; touch(); redraw(); } }),
    el("button", {type: "button", class: "btn sm", title: "Copy this", onclick: e => { e.stopPropagation(); arr.splice(idx + 1, 0, clone(obj)); touch(); redraw(); }}, "⧉"),
    el("button", {type: "button", class: "btn sm", title: "Turn this off or on without deleting it", onclick: e => { e.stopPropagation(); if (obj.enabled === false) delete obj.enabled; else obj.enabled = false; touch(); upd(); }}, "⏻"),
    confirmTap(el("button", {type: "button", class: "btn sm danger", title: "Delete"}, "✕"), "Sure?", () => { arr.splice(idx, 1); touch(); redraw(); }));
  ctl.addEventListener("click", e => e.stopPropagation());
  const head = el("div", {class: "bh", onclick: () => setOpen(!OPEN.get(obj))}, arrow, ti, su, ctl);
  body.append(F("Name (optional)", tx(obj, "alias", {ph: "A name you'll recognise"})));
  if (kind === "trigger") body.append(F("ID (so conditions can tell triggers apart)", tx(obj, "id", {ph: "e.g. arrived"})));
  try { body.append(def.body(obj)); } catch (e) { body.append(el("p", {class: "errtxt"}, "I couldn't draw this one (" + e.message + "). Use Edit as YAML.")); }
  body.append(el("div", {class: "row", style: "margin-top:12px"}, el("button", {type: "button", class: "btn sm", onclick: yamlOpen}, "Edit as YAML"), kind === "action" ? chk(obj, "continue_on_error", "Keep going if this fails") : null), yb);
  blk.append(head, body);
  blk.addEventListener("input", upd); blk.addEventListener("change", upd);
  upd(); setOpen(OPEN.get(obj));
  return blk;
}
function addMenu(kind, arr, redraw) {
  const tbl = TABLE[kind];
  const box = el("div", {class: "addmenu"}, Object.entries(tbl).filter(([k]) => k !== "other").map(([k, d]) =>
    el("button", {type: "button", class: "btn", onclick: () => { const o = d.make(); OPEN.set(o, true); arr.push(o); touch(); redraw(); }}, d.icon + " " + d.label)),
    kind !== "condition" ? el("button", {type: "button", class: "btn", onclick: () => { const o = {}; OPEN.set(o, true); arr.push(o); touch(); redraw(); }}, "⚙ Something else (type YAML)") : null);
  return box;
}
function listEd(kind, arr, depth) {
  const box = el("div", {class: "lst"});
  let menuOpen = false;
  const draw = () => {
    for (let i = 0; i < arr.length; i++) {  /* old files can hold plain text for a template condition */
      if (typeof arr[i] === "string") arr[i] = kind === "condition" ? {condition: "template", value_template: arr[i]} : {};
    }
    const blocks = arr.map((o, i) => makeBlock(kind, o, arr, i, draw, depth, arr.length));
    const add = el("button", {type: "button", class: "btn sm", onclick: () => { menuOpen = !menuOpen; draw(); }}, menuOpen ? "Close" : "＋ Add " + ({trigger: "a trigger", condition: "a condition", action: "a step"})[kind]);
    box.replaceChildren(...(blocks.length ? blocks : [el("div", {class: "empty"}, kind === "trigger" ? "No triggers yet." : kind === "condition" ? "No conditions: it always goes ahead." : "Nothing here yet.")]),
      add, menuOpen ? addMenu(kind, arr, () => { menuOpen = false; draw(); }) : null);
  };
  draw();
  return box;
}

/* ---------- the page for one automation or script ---------- */
function drawEditor() {
  const cfg = S.cfg, isAuto = S.kind === "automation", body = $("#body");
  CUR_REDRAW = drawEditor;
  const sections = [];
  const settings = el("section", {class: "card"}, el("div", {class: "ch"}, el("h2", {}, "Name and settings")),
    F("Name", tx(cfg, "alias", {ph: "Name"})), F("Description", tx(cfg, "description", {multi: true, rows: 2, code: false})));
  const modeSel = sel(cfg, "mode", [["single", "Single: ignore a new run while one is going"], ["restart", "Restart: stop the old run, start again"], ["queued", "Queued: wait in line"], ["parallel", "Parallel: run side by side"]], {blank: "Single (the default)"});
  const maxRow = el("div", {});
  const drawMax = () => maxRow.replaceChildren(["queued", "parallel"].includes(cfg.mode) ? F("How many at once (max)", nm(cfg, "max", {min: 1})) : null);
  modeSel.addEventListener("change", drawMax); drawMax();
  settings.append(F("If it is started again while it is still running", modeSel), maxRow);
  sections.push(settings);
  if (isAuto) {
    sections.push(el("section", {class: "sec"}, el("h2", {}, "When this happens ", el("small", {}, "triggers: any one starts it")), listEd("trigger", cfg.triggers, 0)));
    sections.push(el("section", {class: "sec"}, el("h2", {}, "Only if ", el("small", {}, "conditions: all must be true")), listEd("condition", cfg.conditions, 0)));
    sections.push(el("section", {class: "sec"}, el("h2", {}, "Then do ", el("small", {}, "actions: run in order")), listEd("action", cfg.actions, 0)));
  } else {
    sections.push(el("section", {class: "sec"}, el("h2", {}, "Steps ", el("small", {}, "run in order")), listEd("action", cfg.sequence, 0)));
  }
  const handled = new Set(["alias", "description", "mode", "max", "id", "triggers", "conditions", "actions", "sequence"]);
  const rest = el("details", {class: "sec"}, el("summary", {}, "Other settings (icon, variables, script inputs…)"), kvEd(cfg, {skip: [...handled], addph: "Add a setting (e.g. icon, variables, fields)…"}));
  sections.push(rest);
  body.replaceChildren(...sections);
}
function normalize(cfg, kind) {
  if (kind === "automation") {
    for (const [o, n] of [["trigger", "triggers"], ["condition", "conditions"], ["action", "actions"]]) {
      if (cfg[o] !== undefined && cfg[n] === undefined) { cfg[n] = toList(cfg[o]); delete cfg[o]; }
      cfg[n] = toList(cfg[n]);
    }
  } else cfg.sequence = toList(cfg.sequence);
  return cfg;
}

/* ---------- picking what to edit, loading, saving ---------- */
async function openItem(it) {
  $("#items").innerHTML = ""; $("#items").append(el("p", {class: "dim"}, "Opening…"));
  const r = await api("editor/load?kind=" + encodeURIComponent(it.kind) + "&id=" + encodeURIComponent(it.id));
  if (!r || !r.ok) { $("#items").replaceChildren(el("p", {class: "bad"}, (r && r.error) || "I couldn't open that one."), el("button", {class: "btn", onclick: drawList}, "Back")); return; }
  S.kind = it.kind; S.cur = it; S.cfg = normalize(clone(r.config), it.kind); S.orig = clone(r.config); S.dirty = false; S.backups = r.backups || [];
  showEditor(it);
}
function showEditor(it) {
  $("#pick").hidden = true; $("#ed").hidden = false; $("#bar").hidden = false;
  $("#whoami").textContent = (it.kind === "script" ? "Script: " : "Automation: ") + it.name;
  $("#save").disabled = true; $("#dirty").hidden = true; $("#savemsg").textContent = "";
  const v = $("#versions"); v.replaceChildren(el("option", {value: ""}, "Earlier versions…"), S.backups.map((b, i) => el("option", {value: i}, "Before the save on " + b.t)));
  v.hidden = !S.backups.length;
  try { localStorage.setItem("aib_editor_last", JSON.stringify({kind: it.kind, id: it.id})); } catch (e) { /* storage blocked */ }
  drawEditor();
  window.scrollTo(0, 0);
}
function drawList() {
  $("#newbtn").textContent = S.kind === "script" ? "＋ New script" : "＋ New automation";
  const q = $("#filter").value.trim().toLowerCase();
  const rows = S.list.filter(x => x.kind === S.kind && (!q || (x.name + " " + x.id).toLowerCase().includes(q)));
  $("#items").replaceChildren(...(rows.length ? rows.map(x => el("div", {class: "itemrow", onclick: () => openItem(x)}, el("div", {class: "grow"}, el("b", {}, x.name), el("span", {class: "dim small mono"}, x.kind === "script" ? "script." + x.id : x.id)), el("span", {class: "dim"}, "›")))
    : [el("p", {class: "dim"}, S.list.length ? "Nothing matches." : "Loading…")]));
}
function newItem() {
  const box = $("#newbox"), isS = S.kind === "script";
  if (!box.hidden) { box.hidden = true; return; }
  const name = el("input", {type: "text", placeholder: isS ? "Name of the new script" : "Name of the new automation", "data-nd": "1"});
  const go = () => {
    const nameT = name.value.trim();
    if (!nameT) { name.focus(); return; }
    let id;
    if (isS) {
      const base = nameT.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "script";
      id = base; let n = 2;
      while (S.list.some(x => x.kind === "script" && x.id === id)) id = base + "_" + n++;
    } else id = String(Date.now());
    const cfg = isS ? {alias: nameT, mode: "single", sequence: []} : {alias: nameT, description: "", mode: "single", triggers: [], conditions: [], actions: []};
    S.cur = {kind: S.kind, id, name: nameT, isNew: true}; S.cfg = normalize(cfg, S.kind); S.orig = clone(S.cfg); S.backups = [];
    box.hidden = true; name.value = "";
    showEditor(S.cur); touch();
    $("#savemsg").className = "small dim"; $("#savemsg").textContent = "New " + S.kind + ". Add " + (isS ? "steps" : "a trigger and an action") + ", then press Save.";
  };
  name.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  box.replaceChildren(el("div", {class: "card"}, el("div", {class: "ch"}, el("h2", {}, "New " + S.kind)), F("Name", name), el("div", {class: "row"}, el("button", {class: "btn primary", onclick: go}, "Create"), el("button", {class: "btn quiet", onclick: () => { box.hidden = true; }}, "Cancel"))));
  box.hidden = false; name.focus();
}
function leave() {
  if (S.dirty && !confirm("You have changes that are not saved. Leave without saving?")) return;
  S.dirty = false; $("#ed").hidden = true; $("#bar").hidden = true; $("#pick").hidden = false; drawList();
}
async function save() {
  const btn = $("#save"), msg = $("#savemsg");
  btn.disabled = true; msg.className = "small dim"; msg.textContent = "Saving…";
  const r = await api("editor/save", {kind: S.kind, id: S.cur.id, config: S.cfg});
  if (!r || !r.ok) { btn.disabled = false; msg.className = "small bad"; msg.textContent = (r && r.error) || "That didn't save."; return; }
  S.dirty = false; $("#dirty").hidden = true; msg.className = "small ok"; msg.textContent = "Saved. Home Assistant is using it now.";
  S.orig = clone(S.cfg); notifyChanged("editor");
  if (S.cur.isNew) { S.cur.isNew = false; S.cur.name = S.cfg.alias || S.cur.name; S.list.push(S.cur); S.list.sort((a, b) => a.name.localeCompare(b.name)); $("#whoami").textContent = (S.kind === "script" ? "Script: " : "Automation: ") + S.cur.name; }
  const l = await api("editor/load?kind=" + S.kind + "&id=" + encodeURIComponent(S.cur.id));
  if (l && l.ok) { S.backups = l.backups || []; const v = $("#versions"); v.replaceChildren(el("option", {value: ""}, "Earlier versions…"), S.backups.map((b, i) => el("option", {value: i}, "Before the save on " + b.t))); v.hidden = !S.backups.length; }
}
function wholeYaml() {
  const t = el("textarea", {class: "code yb", rows: 22, spellcheck: "false"}), err = el("div", {class: "errtxt"});
  t.value = dump(S.cfg).replace(/\n$/, "");
  const box = el("section", {class: "card"}, el("div", {class: "ch"}, el("h2", {}, "Whole thing as YAML")), t, err,
    el("div", {class: "row", style: "margin-top:8px"}, el("button", {class: "btn primary", onclick: () => {
      try { const v = jsyaml.load(t.value); if (!isObj(v)) throw new Error("It has to be a set of “name: value” lines."); S.cfg = normalize(v, S.kind); touch(); drawEditor(); window.scrollTo(0, 0); } catch (e) { err.textContent = short(e.message, 200); } }}, "Apply to the pickers"),
    el("button", {class: "btn", onclick: drawEditor}, "Close")));
  $("#body").replaceChildren(box);
}

$("#kindseg").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; S.kind = b.dataset.k; $("#newbox").hidden = true; $$("#kindseg button").forEach(x => x.classList.toggle("on", x === b)); drawList(); });
$("#filter").addEventListener("input", drawList);
$("#newbtn").addEventListener("click", newItem);
$("#back").addEventListener("click", leave);
$("#save").addEventListener("click", save);
$("#undo").addEventListener("click", () => { if (!S.dirty || confirm("Throw away what you changed since the last save?")) { S.cfg = normalize(clone(S.orig), S.kind); S.dirty = false; $("#dirty").hidden = true; $("#save").disabled = true; drawEditor(); } });
$("#yamlall").addEventListener("click", wholeYaml);
$("#versions").addEventListener("change", async e => {
  const i = e.target.value; if (i === "") return;
  const r = await api("editor/restore", {kind: S.kind, id: S.cur.id, index: Number(i)});
  e.target.value = "";
  if (!r || !r.ok) { $("#savemsg").className = "small bad"; $("#savemsg").textContent = (r && r.error) || "Couldn't load that version."; return; }
  S.cfg = normalize(clone(r.config), S.kind); touch(); drawEditor();
  $("#savemsg").className = "small dim"; $("#savemsg").textContent = "Loaded the earlier version. Press Save to use it.";
});
window.addEventListener("beforeunload", e => { if (S.dirty) { e.preventDefault(); e.returnValue = ""; } });

(async function start() {
  const [items, look] = await Promise.all([api("targets"), api("editor/lookups")]);
  S.list = (Array.isArray(items) ? items : []).filter(x => x.kind === "automation" || x.kind === "script").sort((a, b) => a.name.localeCompare(b.name));
  if (look && look.entities) {
    S.look = look;
    look.entities.forEach(e => { S.ents[e.id] = e; }); look.areas.forEach(a => { S.areas[a.id] = a; }); look.devices.forEach(d => { S.devs[d.id] = d; });
  }
  let last = null; try { last = JSON.parse(localStorage.getItem("aib_editor_last") || "null"); } catch (e) { /* ignore */ }
  if (last) { S.kind = last.kind === "script" ? "script" : "automation"; $$("#kindseg button").forEach(x => x.classList.toggle("on", x.dataset.k === S.kind)); }
  drawList();
})();
