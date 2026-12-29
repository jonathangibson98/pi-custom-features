/* Shared by Announcements and Facts: info sources (what the AI is told) and the entity picker.
   Needs the page to define: S (settings, with S.sources) and ENT (entity list). Both are read when called. */
const ind = (t, n) => t.split("\n").map(l => l ? " ".repeat(n) + l : l).join("\n");
const slug = (s, d) => (s || d || "announcement").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60).replace(/_$/, "") || d || "announcement";

const TYPES = {household: "Household info", locations: "Where everyone is", weather: "Weather", news: "News feed", calendar: "Calendar", todo: "To-do list", trash: "Trash reminder", entity: "Entity / attribute", template: "Custom template"};
const DOMS = {weather: ["weather"], news: ["sensor"], calendar: ["calendar"], todo: ["todo"], trash: ["schedule", "binary_sensor", "input_boolean"], locations: ["sensor"], household: null, entity: null};
function uid(L, type) { let n = 1, id = type; while (L.some(x => x.id === id)) { n++; id = type + "_" + n } return id }
function mk(L, type, o) { const base = (type === "entity" && o && o.label) ? slug(o.label) : type; return Object.assign({id: uid(L, base), type, label: TYPES[type], entity: "", entities: [], attribute: "", extra: "", text: "", days: 7, template: ""}, o || {}) }
function migrate(s) {
  const L = [], add = (t, o) => L.push(mk(L, t, o));
  add("household", {text: s.household_context || "", entity: s.combined_info_entity || "", attribute: s.combined_info_attribute || ""});
  add("locations", {entity: s.locations_entity || ""});
  if (s.weather_entity) add("weather", {entity: s.weather_entity, extra: s.inside_temp_entity || ""});
  if (s.news_entity) add("news", {label: "News headlines", entity: s.news_entity});
  if ((s.calendar_entities || []).length) add("calendar", {label: "Calendar (7 days)", entities: s.calendar_entities});
  if (s.todo_entity) add("todo", {entity: s.todo_entity});
  if (s.trash_entity) add("trash", {entity: s.trash_entity});
  (s.custom_sources || []).forEach(c => add("entity", {label: c.label, entity: c.entity, attribute: c.attribute || ""}));
  return L;
}
/* Where a source can be used: shared by announcements and facts (the default), or only one of them. Sources an AI made
   (the helper, an import) are flagged ai:true and live in their own "Made by AI" section, scoped to what made them.
   The page defines SCOPE as "ann" or "fact". */
/* Settings and Data sources are their own pages under the Settings menu */
function goSettings(page) {
  try { if (window.parent && window.parent !== window && typeof window.parent.show === "function") { window.parent.show(page || "settings"); return; } } catch (e) { /* not inside the add-on page */ }
  location.href = page || "settings";
}
const SCOPES = [["shared", "Shared (announcements and facts)"], ["ann", "Announcements only"], ["fact", "Facts only"]];
const scopeOf = s => (s.scope === "ann" || s.scope === "fact" || (s.scope === "one" && s.owner)) ? s.scope : "shared";
/* "one" = made for just one automation or script (owner is its id, or "__new" while it has not been saved yet). Only that one sees it. */
/* The data sources the item being opened already uses. Its own "just this one" sources are always shown for it, even before the page has caught up with which item is open. */
let CUR_SRC = new Set();
const curOwner = () => (typeof cur !== "undefined" && cur && cur.id) ? cur.id : "__new";
const pageScope = () => (typeof SCOPE === "string" ? SCOPE : "");
const seesScope = (s, sc) => scopeOf(s) === "one" ? (!sc || s.owner === curOwner() || CUR_SRC.has(s.id) || (s.owner === "__new" && typeof cur !== "undefined" && cur && !cur.saved)) : (!sc || scopeOf(s) === "shared" || scopeOf(s) === sc);
/* Names of local sources end with this, so it is obvious in every list that only one automation or script can use them. */
const LOCAL_TAG = " (this one only)";
const tagLocal = n => { if (!String(n.label || "").endsWith(LOCAL_TAG)) n.label = (n.label || "Data") + LOCAL_TAG; };
const untagLocal = n => { if (String(n.label || "").endsWith(LOCAL_TAG)) n.label = n.label.slice(0, -LOCAL_TAG.length); };
/* A proper two-button question. The browser confirm() can show only OK on a phone, so cancelling meant tapping outside it. */
function askShare(names, what) {
  return new Promise(done => {
    const end = v => { wrap.remove(); done(v); };
    const wrap = el("div", {style: "position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px"},
      el("div", {class: "card", style: "max-width:420px;width:100%;max-height:90vh;overflow:auto"},
        el("b", {}, "Share the new data sources?"),
        el("p", {class: "help", style: "margin-top:8px"}, "The import made: " + names + ". Right now only this " + what + " can use them, and their names say so."),
        el("div", {style: "display:flex;flex-direction:column;gap:8px;margin-top:12px"},
          el("button", {type: "button", class: "btn good", onclick: () => end(false)}, "Keep just for this one"),
          el("button", {type: "button", class: "btn", onclick: () => end(true)}, "Add to all data sources"))));
    document.body.append(wrap);
  });
}
/* Add a source that only this automation or script can use. Starts from what is saved, so nothing made elsewhere is lost. */
async function addOneSource(o) {
  const fresh = await api("ann/options");
  if (fresh.error) return {error: fresh.error};
  if (!Array.isArray(fresh.sources)) fresh.sources = migrate(fresh);
  const n = mk(fresh.sources, o.type || "entity", o); n.scope = "one"; n.owner = curOwner(); tagLocal(n); fresh.sources.push(n);
  const saved = await api("ann/settings", fresh);
  if (saved.error) return {error: saved.error};
  S = saved; if (!Array.isArray(S.sources)) S.sources = [];
  return {source: S.sources.find(x => x.id === n.id) || n};
}
/* Once an automation or script is saved it has its id: hand it the sources made for it while it was new. */
/* Hand every "not saved yet" source (or just the ones in `only`) to this item for good. Always reads what is saved first, so it never
   trusts a stale page. Returns true when something changed. */
async function claimOneSources(id, only) {
  if (!id) return false;
  const fresh = await api("ann/options");
  if (fresh.error || !Array.isArray(fresh.sources)) return false;
  let n = 0;
  fresh.sources.forEach(x => { if (x.scope === "one" && x.owner === "__new" && (!only || only.includes(x.id))) { x.owner = id; n++; } });
  if (!n) return false;
  const saved = await api("ann/settings", fresh);
  if (saved.error) return false;
  S = saved; if (!Array.isArray(S.sources)) S.sources = [];
  return true;
}
/* "Add data for just this one": a small form. onAdded(source) runs after it is saved. */
function oneSourceForm(onAdded) {
  const kind = el("select", {style: "width:auto"}, el("option", {value: "entity"}, "Entity / attribute"), el("option", {value: "template"}, "Custom template"));
  const label = el("input", {type: "text", placeholder: "What to call it (for example Gate camera)"});
  let ent = "";
  const pk = picker(null, false, () => ent ? [ent] : [], v => { ent = v[0] || ""; });
  const attr = el("input", {type: "text", placeholder: "Attribute (optional, leave empty for the whole entity)"});
  const tpl = el("textarea", {rows: 3, placeholder: "{{ states('sensor.example') }}"});
  const msg = el("p", {class: "dim small"}), go = el("button", {type: "button", class: "btn sm good"}, "Add for just this one");
  const sync = () => { const t = kind.value === "template"; pk.hidden = attr.hidden = t; tpl.hidden = !t; };
  kind.onchange = sync; sync();
  go.onclick = async () => {
    const t = kind.value === "template", name = label.value.trim() || (t ? "Custom data" : ent);
    if (!t && !ent) { msg.textContent = "Pick an entity first."; return; }
    if (t && !tpl.value.trim()) { msg.textContent = "Type the template first."; return; }
    go.disabled = true; msg.textContent = "Saving...";
    const r = await addOneSource(t ? {type: "template", label: name, template: tpl.value.trim()} : {type: "entity", label: name, entity: ent, attribute: attr.value.trim()});
    go.disabled = false;
    if (r.error) { msg.textContent = r.error; return; }
    label.value = attr.value = tpl.value = ""; ent = ""; msg.textContent = "Added. It is ticked here and no other automation or script can use it.";
    onAdded(r.source);
  };
  return el("div", {class: "card sub", style: "margin-top:12px"}, el("b", {}, "Add data for just this one"),
    el("p", {class: "dim small"}, "Data only this automation or script can use. It never shows up in the other ones or in your shared list."),
    kind, el("label", {class: "l"}, "Name"), label, pk, attr, tpl, go, msg);
}
/* With a Household sensor picked, people and their music are not data sources you set up: they are built-in ticks in their own section. */
const TOPIC_SENSOR = "sensor.random_interest";
const TOPIC_TPL = `{% set t = states('${TOPIC_SENSOR}') %}{{ '' if t in ['unknown', 'unavailable', 'none', ''] else t }}`;
/* Personalized Info's shuffle sensor: one topic per run, picked there (and not music unless you turned that on). Facts page only. */
const topicBuiltIn = () => (pageScope() === "fact" && typeof ENT !== "undefined" && Array.isArray(ENT) && ENT.some(e => e.id === TOPIC_SENSOR))
  ? [{id: "random_topic", type: "template", label: "Random topic", tick: "Use the random topic from Personalized Info", builtin: true, topic: true, template: TOPIC_TPL}] : [];
const builtIns = () => { const H = S.household_sensor; if (!H) return topicBuiltIn();
  const old = (S.sources || []).find(x => x.type === "household");  /* keep its id, so scripts already made stay ticked */
  return [{id: old ? old.id : "household", type: "household", label: "Everyone's info", tick: "Include everyone's info", builtin: true, text: old ? old.text || "" : ""},
    {id: "music_prefs", type: "template", label: "Music preferences", tick: "Include music preferences", builtin: true, template: `{{ state_attr('${H}', 'music_text') or '' }}`}].concat(topicBuiltIn()); };
const usable = () => { const B = builtIns(); return B.concat((S.sources || []).filter(s => !(B.some(b => b.type === "household") && s.type === "household"))).filter(s => seesScope(s, pageScope())).filter(s => {
  if (["weather", "news", "todo", "trash", "entity"].includes(s.type)) return !!s.entity;
  if (s.type === "calendar") return (s.entities || []).length > 0;
  if (s.type === "template") return !!(s.template || "").trim();
  return true;
}); };
/* A calendar entity's state and attributes only hold its one next event, so read the calendar itself instead. This also
   catches the template older versions of the source helper saved for a calendar. */
function calDump(s) {
  if (s.type === "entity" && !s.attribute && !s.template && /^calendar\./.test(s.entity || "")) return s.entity;
  const m = /^\{\{ states\('(calendar\.[a-z0-9_]+)'\) \}\} \{\{ states\.\1\.attributes \| default\('', true\) \}\}$/.exec((s.template || "").trim());
  return m ? m[1] : "";
}
function genPre(s) {
  const lb = JSON.stringify;
  if (s.type === "weather") return `  - alias: ${lb("Get forecast: " + s.label)}\n    action: weather.get_forecasts\n    target:\n      entity_id: ${s.entity}\n    data:\n      type: daily\n    response_variable: fc_${s.id}\n`;
  if (s.type === "calendar") return `  - alias: ${lb("Get events: " + s.label)}\n    action: calendar.get_events\n    target:\n      entity_id:\n${s.entities.map(c => "        - " + c).join("\n")}\n    data:\n      start_date_time: "{{ now().strftime('%Y-%m-%d 00:00:00') }}"\n      duration:\n        days: ${s.days || 7}\n    response_variable: cal_${s.id}\n`;
  const cal = calDump(s);
  if (cal) return `  - alias: ${lb("Get events: " + s.label)}\n    action: calendar.get_events\n    target:\n      entity_id: ${cal}\n    data:\n      duration:\n        days: ${s.days || 7}\n    response_variable: cal_${s.id}\n`;
  if (s.type === "todo") return `  - alias: ${lb("Get items: " + s.label)}\n    action: todo.get_items\n    target:\n      entity_id: ${s.entity}\n    data:\n      status: needs_action\n    response_variable: todo_${s.id}\n`;
  return "";
}
function auto(s) {
  const E = s.entity, A = s.attribute;
  const ent = A ? `{{ state_attr('${E}', '${A}') }}` : `{{ states('${E}') }} {{ states.${E}.attributes | default('', true) }}`;
  if (s.type === "household") {
    const H = (typeof S !== "undefined" && S && S.household_sensor) || "";  /* the Household sensor setting wins: everyone, one line each */
    if (H) return ((s.text || "") + ` {{ state_attr('${H}', 'everyone_text') or state_attr('${H}', 'household_text') or states('${H}') }}`).trim();
    return ((s.text || "") + (E ? " " + (A ? ent : `{{ states('${E}') }}`) : "")).trim();
  }
  if (s.type === "locations") return E ? `{% for name, loc in states.${E}.attributes.items() if name != 'friendly_name' %}{{ name }} is at {{ loc }}. {% endfor %}\nA location of Home means they are at our house.` : "{% for p in states.person %}{{ p.name }} is {{ p.state }}. {% endfor %}";
  if (s.type === "weather") return `Right now it is {{ states('${E}') }}, {{ state_attr('${E}', 'temperature') | float(0) | round(0) | int }} degrees, humidity {{ state_attr('${E}', 'humidity') | float(0) | round(0) | int }} percent, wind {{ state_attr('${E}', 'wind_speed') | float(0) | round(0) | int }}.\nDaily forecast:\n{% for d in fc_${s.id}['${E}']['forecast'][:7] %}- {{ d.datetime[:10] }}: {{ d.condition | default('unknown') }}, high {{ d.temperature | default(0) | float(0) | round(0) | int }}, low {{ d.templow | default(0) | float(0) | round(0) | int }}, rain {{ d.precipitation | default(0) | float(0) | round(2) }}\n{% endfor %}` + (s.extra ? `\nInside temp: {{ states('${s.extra}') | float(0) | round(0) | int }} degrees.` : "");
  if (s.type === "news") return `{% for a in (state_attr('${E}', 'entries') or [])[:25] %}- {{ a.title }}: {{ a.summary }}\n{% endfor %}`;
  if (s.type === "calendar") return `{% for cal, d in cal_${s.id}.items() %}[{{ cal }}]\n{% for e in d.events %}- {{ e.summary }}: {{ e.start }}\n{% else %}(no events)\n{% endfor %}{% endfor %}`;
  if (s.type === "todo") return `{% for item in todo_${s.id}.get('${E}', {}).get('items', []) %}- {{ item.summary }}{% if item.get('due') %} (due {{ item.get('due') }}){% endif %}\n{% else %}Nothing on the list.\n{% endfor %}`;
  if (s.type === "trash") return `{{ 'Trash pickup is tomorrow, remind us to take it to the curb.' if is_state('${E}', 'on') else 'No trash pickup tomorrow, do not mention trash.' }}`;
  if (s.type === "entity" && !A && E.startsWith("media_player.")) return `{% if is_state('${E}', 'playing') %}{{ state_attr('${E}', 'media_title') }} by {{ state_attr('${E}', 'media_artist') }}{% else %}Nothing is playing.{% endif %}`;
  if (s.type === "entity" && !A) return `{{ states('${E}') }}{% if states.${E} %}{% for k, v in states.${E}.attributes.items() if k not in ['friendly_name', 'icon', 'entity_picture', 'supported_features', 'attribution', 'device_class'] %}; {{ k.replace('_', ' ') }}: {{ v }}{% endfor %}{% endif %}`;
  if (s.type === "entity") return ent;
  return "";
}
const body = s => calDump(s) ? `{% for e in cal_${s.id}.get('${calDump(s)}', {}).get('events', []) %}- {{ e.summary }}: {{ e.start }}\n{% else %}(no events)\n{% endfor %}`
  : s.type === "template" ? s.template : (s.template || auto(s));

/* Add a source an AI made, unless one that reads the same thing is already visible here (then reuse it, so nothing piles up).
   New ones are flagged ai:true and scoped to the page or kind that made them. Returns the source. */
function addAiSource(list, type, o, scope) {
  const sc = scope || pageScope() || "shared", sorted = a => JSON.stringify([...(a || [])].sort());
  const hit = list.find(x => seesScope(x, sc) && x.type === type && (type === "calendar" ? sorted(x.entities) === sorted((o || {}).entities)
    : type === "template" ? String(x.template || "").trim() === String((o || {}).template || "").trim()
    : ["household", "locations"].includes(type) ? true : (x.entity || "") === ((o || {}).entity || "") && (x.attribute || "") === ((o || {}).attribute || "")));
  if (hit) return hit;
  const n = mk(list, type, o); n.ai = true; n.scope = sc; list.push(n); return n;
}

/* ---------- entity picker ---------- */
function picker(doms, multi, get, set) {
  const w = el("div", {class: "picker"}), chips = el("div", {class: "chips"}), inp = el("input", {}), list = el("div", {class: "plist"});
  inp.placeholder = "Search or type an entity id" + (doms ? " (" + doms.map(d => d + ".*").join(", ") + ")" : "");
  const draw = () => { chips.replaceChildren(); get().forEach(v => chips.append(el("button", {class: "chip on x", onclick: () => { set(get().filter(x => x !== v)); draw() }}, v))); inp.hidden = !multi && get().length > 0 };
  const pick = id => { set(multi ? [...new Set([...get(), id])] : [id]); inp.value = ""; list.replaceChildren(); draw() };
  const show = () => {
    const t = inp.value.trim().toLowerCase(); list.replaceChildren();
    const add = (txt, sub, id) => list.append(el("div", {class: "pi", onpointerdown: ev => { ev.preventDefault(); pick(id) }}, txt, sub ? el("small", {}, sub) : null));
    if (/^[a-z_]+\.[a-z0-9_]+$/.test(t) && !ENT.some(e => e.id === t) && (!doms || doms.includes(t.split(".")[0]))) add("Use typed value: " + t, "", t);
    ENT.filter(e => !doms || doms.includes(e.id.split(".")[0])).filter(e => !t || e.id.includes(t) || e.name.toLowerCase().includes(t)).slice(0, 30).forEach(e => add(e.name, e.id, e.id));
  };
  inp.oninput = show; inp.onfocus = show; inp.onblur = () => setTimeout(() => list.replaceChildren(), 200);
  draw(); w.append(chips, inp, list); return w;
}

/* "Check with AI" button. getBody() returns what to send ({kind, name, id, yaml, auto_yaml, ai}); res is where the answer goes.
   hooks (optional, turns on the tick boxes and "Fix selected with AI"): state() the editor's current settings, apply(state) puts settings
   back into the editor and marks it as changed, sourceIds() the data source ids that exist. */
function aiReview(btn, res, getBody, hooks) {
  let last = null;
  const busy = (b, on, text) => { b.disabled = on; if (text) b.textContent = text; };
  function showFix(r, before) {
    const out = el("div", {style: "margin-top:12px"});
    if (r.applied.length) {
      out.append(el("div", {class: "note ok"}, el("div", {}, el("b", {}, "Changed " + r.applied.length + " setting" + (r.applied.length === 1 ? "" : "s") + " in the editor. "), "Nothing is saved or pushed yet. Look it over, then Save.")),
        el("div", {class: "list", style: "margin-top:10px"}, r.applied.map(a => el("div", {class: "li"}, el("div", {class: "t"}, el("b", {}, a.key),
          el("small", {style: "display:block"}, "Was: " + (a.before || "(empty)")), el("small", {style: "display:block"}, "Now: " + (a.after || "(empty)")))))));
      const undo = el("button", {type: "button", class: "btn sm", style: "margin-top:10px", onclick: () => { hooks.apply(before); out.replaceChildren(el("div", {class: "note"}, el("div", {}, "Put everything back the way it was."))); }}, "Undo these changes");
      out.append(undo);
    } else out.append(el("div", {class: "note warn"}, el("div", {}, "The AI did not change anything.")));
    (r.notes || []).forEach(n => out.append(el("p", {class: "help"}, (n.done ? "Done" : "Not changed") + " - " + (n.where ? n.where + ": " : "") + n.note)));
    out.append(el("p", {class: "help"}, "Press Check it again to see what is left."));
    return out;
  }
  function draw(r) {
    last = r;
    const probs = r.issues.filter(i => i.level === "problem"), tips = r.issues.filter(i => i.level !== "problem");
    const boxes = [];
    const row = i => {
      const cb = hooks ? el("input", {type: "checkbox", style: "flex:none;width:20px;height:20px;margin-right:2px", "aria-label": "Fix this"}) : null;
      if (cb) boxes.push([cb, i]);
      return el("div", {class: "li"}, cb, el("div", {class: "t"}, el("b", {}, (i.level === "problem" ? "Fix: " : "Tip: ") + (i.where || "")), el("small", {style: "display:block"}, i.message + (i.fix ? " " + i.fix : ""))));
    };
    const fixOut = el("div", {});
    const fixBtn = el("button", {type: "button", class: "btn", disabled: true}, "Fix selected with AI");
    const all = el("button", {type: "button", class: "btn sm"}, "Tick all");
    const upd = () => { const n = boxes.filter(([c]) => c.checked).length; fixBtn.disabled = !n; fixBtn.textContent = n ? "Fix " + n + " selected with AI" : "Fix selected with AI"; };
    boxes.forEach(([c]) => c.onchange = upd);
    const list = r.issues.length ? el("div", {class: "list", style: "margin-top:10px"}, [...probs, ...tips].map(row)) : null;
    boxes.forEach(([c]) => c.onchange = upd);
    all.onclick = () => { const on = boxes.some(([c]) => !c.checked); boxes.forEach(([c]) => c.checked = on); all.textContent = on ? "Untick all" : "Tick all"; upd(); };
    fixBtn.onclick = async () => {
      const picked = boxes.filter(([c]) => c.checked).map(([, i]) => i); if (!picked.length) return;
      const before = JSON.parse(JSON.stringify(hooks.state()));
      busy(fixBtn, true, "Fixing..."); fixOut.replaceChildren(el("p", {class: "dim small"}, "Your AI Task is working on it. This can take up to a minute."));
      try {
        const g = getBody();
        const f = await api("review/fix", {kind: g.kind, name: g.name, id: g.id, ai: g.ai, state: before, issues: picked, source_ids: hooks.sourceIds ? hooks.sourceIds() : [], sources: g.sources});
        if (!f || f.ok === false || f.error) { fixOut.replaceChildren(el("div", {class: "note bad"}, el("div", {}, (f && f.error) || "The fix failed."))); return; }
        if (f.applied.length) hooks.apply(f.state);
        fixOut.replaceChildren(showFix(f, before));
      } catch (e) { fixOut.replaceChildren(el("div", {class: "note bad"}, el("div", {}, "The fix failed: " + e))); }
      finally { busy(fixBtn, false); upd(); }
    };
    res.replaceChildren(...[
      el("div", {class: "note " + (r.verdict === "good" ? "ok" : "warn")}, el("div", {}, el("b", {}, r.verdict === "good" ? "Looks good. " : probs.length + " thing" + (probs.length === 1 ? "" : "s") + " to fix. "), r.summary || "")),
      r.ai_error ? el("p", {class: "help"}, r.ai_error) : null,
      list,
      hooks && r.issues.length && (r.ai && !r.ai_error) ? el("div", {class: "inline", style: "margin-top:10px"}, fixBtn, all) : null,
      hooks && r.issues.length && (!r.ai || r.ai_error) ? el("p", {class: "help"}, "Set an AI Task to let it fix things for you.") : null,
      fixOut,
      r.ai ? el("p", {class: "help"}, "Checked with " + r.ai + ".") : null].filter(Boolean));
  }
  btn.onclick = async () => {
    const b = getBody();
    const old = btn.textContent; busy(btn, true, "Checking...");
    res.replaceChildren(el("p", {class: "dim small"}, "Reading it with your AI Task. This can take up to a minute."));
    try {
      const r = await api("review", b);
      if (!r || r.ok === false || r.error) { res.replaceChildren(el("div", {class: "note bad"}, el("div", {}, (r && r.error) || "The check failed."))); return; }
      draw(r);
    } catch (e) { res.replaceChildren(el("div", {class: "note bad"}, el("div", {}, "The check failed: " + e))); }
    finally { busy(btn, false, old); }
  };
}

/* Repair banner: finds library items that use an AI Task that no longer exists and switches them all to one that does.
   o: {box, items (library items, each {id, name, state, pushed_at}), def (the default AI Task from Settings),
       saveDefault(entity) -> true/false, save(it, state) -> result, push(it, state) -> result, done(text, ok)} */
function aiRepair(o) {
  o.box.replaceChildren();
  const have = ENT.filter(e => e.id.startsWith("ai_task.")).map(e => e.id);
  if (!ENT.length) return;  /* the entity list did not load, so we cannot tell what is missing */
  const ID = /ai_task\.[a-z0-9_]+/g, gone = id => id && !have.includes(id);
  const missingOf = it => {
    const st = it.state || {}, m = new Set();
    if (st.ai) { if (gone(st.ai)) m.add(st.ai); } else if (gone(o.def) && o.def) m.add(o.def);
    ["raw", "autoRaw"].forEach(k => (String(st[k] || "").match(ID) || []).forEach(id => { if (gone(id)) m.add(id); }));
    return [...m];
  };
  const bad = o.items.map(it => ({it, miss: missingOf(it)})).filter(x => x.miss.length);
  const defBad = !!o.def && gone(o.def);
  if (!bad.length && !defBad) return;
  const names = [...new Set(bad.flatMap(x => x.miss).concat(defBad ? [o.def] : []))];
  const sel = el("select", {style: "width:auto;max-width:100%"}, have.map(id => el("option", {value: id}, id)));
  const btn = el("button", {type: "button", class: "btn sm", style: "margin-top:8px"}, have.length ? "Switch them and update" : "No AI Task found");
  btn.disabled = !have.length;
  const msg = el("p", {class: "help"});
  const run = async () => {
    const to = sel.value; btn.disabled = true; msg.textContent = "Working...";
    const fixes = [];
    let defOk = !defBad;
    if (defBad) { defOk = await o.saveDefault(to); if (!defOk) { msg.textContent = "Could not save the new default AI Task."; btn.disabled = false; return; } }
    let done = 0; const fail = [];
    for (const x of bad) {
      const st = JSON.parse(JSON.stringify(x.it.state || {}));
      if (st.ai && gone(st.ai)) st.ai = to;
      ["raw", "autoRaw"].forEach(k => { if (typeof st[k] === "string") st[k] = st[k].replace(ID, id => gone(id) ? to : id); });
      const r = x.it.pushed_at ? await o.push(x.it, st) : await o.save(x.it, st);
      if (r && r.ok) done++; else fail.push(x.it.name + ": " + ((r && (r.detail || r.error)) || "failed"));
    }
    o.done("Switched " + done + " of " + bad.length + " to " + to + (x_default(defBad, to)) + "." + (fail.length ? " Failed: " + fail.join("; ") : ""), !fail.length);
  };
  const x_default = (d, to) => d ? " and made it your default AI Task" : "";
  confirmTap(btn, "Tap again to switch and update Home Assistant", run);
  o.box.append(el("div", {class: "note warn"}, el("div", {},
    el("b", {}, "Some of these use an AI Task that does not exist any more. "), (bad.length ? bad.length + " item" + (bad.length === 1 ? "" : "s") + ": " : "") +
      (bad.length ? bad.slice(0, 6).map(x => x.it.name).join(", ") + (bad.length > 6 ? " and more" : "") + ". " : "Your default AI Task is missing. ") +
      "Missing: " + names.join(", ") + ". They stop at the AI step every time they run, so nothing new is written.",
    el("div", {style: "margin-top:8px"}, el("span", {class: "dim small"}, "Use this one instead: "), sel), btn, msg)));
}

/* AI Task choice for one announcement or fact: use the default from Settings, or pick a specific one.
   get()/set(): the saved override ("" = default). def: the default AI Task entity id. onChange(): called after a change. */
function aiChoice(get, set, def, onChange) {
  const box = el("div", {class: "aichoice"});
  let custom = !!get();
  const draw = () => {
    const seg = el("div", {class: "seg"}, [[false, "Use my default"], [true, "Pick one"]].map(([c, label]) => el("button", {type: "button", class: custom === c ? "on" : "", onclick: () => {
      custom = c; if (!c) { set(""); if (onChange) onChange(); } draw(); }}, label)));
    box.replaceChildren(...[seg,
      custom ? el("div", {style: "margin-top:8px"}, picker(["ai_task"], false, get ? () => (get() ? [get()] : []) : () => [], a => { set(a[0] || ""); if (onChange) onChange(); draw(); }))
        : null,
      el("p", {class: "help"}, custom
        ? (get() ? "This one uses " + get() + "." : "Nothing picked yet, so it uses the default" + (def ? " (" + def + ")" : "") + " until you do.")
        : (def ? "Using your default: " + def + ". Change the default in Settings > General." : "No default AI Task is set. Pick one here, or set a default in Settings > General."))].filter(Boolean));
  };
  draw();
  return box;
}


/* ---------- import: turn a hand-made script or automation into the form ----------
   The server reads it and says which data sources it needs. New ones go in the "Made by AI" section of Settings, only for
   what imported them (one that reads the same thing is reused). Returns the converted result, or {ok:false}. */
async function convertImport(target, yaml, autoYaml) {
  const sc = target === "fact" ? "fact" : "ann";
  const r = await api("convert", {target, yaml, auto_yaml: autoYaml || "", sources: ((typeof S === "object" && S.sources) || []).filter(x => seesScope(x, sc))});
  if (!r || !r.ok) return r || {ok: false, error: "That failed."};
  const fresh = await api("ann/options");  /* start from what is saved now, so nothing is lost */
  if (fresh.error) return {ok: false, error: fresh.error};
  if (!Array.isArray(fresh.sources)) fresh.sources = migrate(fresh);
  let changed = false;
  const made = [];
  const ids = (r.sources || []).map(x => {
    if (x.existing && fresh.sources.some(s => s.id === x.existing)) return x.existing;
    const n = mk(fresh.sources, x.new.type, Object.assign({}, x.new, {template: x.new.type === "template" ? x.new.template : ""}));
    n.ai = true; n.scope = "one"; n.owner = "__new"; tagLocal(n);  /* made by the import: just for this one until the person says otherwise */
    fresh.sources.push(n); made.push(n); changed = true; return n.id;
  });
  if (made.length) {  /* ask once whether they should be shared. The default is just this one. */
    if (await askShare(made.map(n => n.label).join(", "), target === "fact" ? "fact" : "announcement")) {
      made.forEach(n => { delete n.scope; delete n.owner; untagLocal(n); });  /* shared by everything; still flagged as made by AI */
      r.shared = true;
    }
  }
  Object.entries(r.settings_add || {}).forEach(([k, add]) => {
    const cur = Array.isArray(fresh[k]) ? fresh[k] : [], more = (add || []).filter(v => !cur.includes(v));
    if (more.length) { fresh[k] = cur.concat(more); changed = true; }
  });
  if (changed) {
    const saved = await api("ann/settings", fresh);
    if (saved.error) return {ok: false, error: saved.error};
    S = saved; if (!Array.isArray(S.sources)) S.sources = [];
  }
  r.state.src = [...new Set(ids)];
  r.added = (r.sources || []).filter(x => !x.existing).map(x => x.label);
  return r;
}
function convertNote(r, what) {
  const split = what === "fact" ? "the instructions, format and rules" : "the instructions and the voice";
  const p = ["Converted into a normal " + what + "." + (r.used_ai ? " Your AI Task split your prompt into " + split + ", so read them before you push." : "")];
  if ((r.added || []).length) p.push("New data sources added to Settings: " + r.added.join(", ") + ".");
  return p.concat(r.notes || []).join(" ");
}

const varNames = s => ({weather: "fc_" + s.id + " (forecast response)", calendar: "cal_" + s.id + " (events response)", todo: "todo_" + s.id + " (items response)"}[s.type] || "");

function editor(s) {
  const box = el("div", {class: "card sub"}), f = (l, node) => box.append(el("label", {class: "l"}, l), node);
  const tpl = el("textarea", {class: "code"});
  const sync = () => { if (!s.template) tpl.value = auto(s) };
  const txt = (k, ph) => { const i = el("input", {placeholder: ph || "", value: s[k] || ""}); i.oninput = () => { s[k] = i.value; sync() }; return i };
  const one = (k, d, l) => f(l, picker(d, false, () => s[k] ? [s[k]] : [], a => { s[k] = a[0] || ""; sync() }));
  f("Name (shown in the editor and told to the AI)", (() => { const i = el("input", {value: s.label}); i.oninput = () => { s.label = i.value }; return i })());
  if (s.type === "household") { const t = el("textarea", {value: s.text || "", placeholder: "Who lives here, pets, friends, running jokes..."}); t.oninput = () => { s.text = t.value; sync() }; f("Text", t); one("entity", null, "Extra entity to append (optional)"); f("Its attribute (blank = state)", txt("attribute")); }
  if (s.type === "locations") one("entity", DOMS.locations, "Sensor whose attributes are name: place (blank = use people)");
  if (s.type === "weather") { one("entity", DOMS.weather, "Weather entity"); one("extra", ["sensor"], "Inside temperature sensor (optional)"); }
  if (s.type === "news") one("entity", DOMS.news, 'News feed sensor (needs an "entries" attribute)');
  if (s.type === "calendar") { f("Calendars", picker(DOMS.calendar, true, () => s.entities || [], a => { s.entities = a; sync() })); const d = el("input", {type: "number", value: s.days || 7}); d.oninput = () => { s.days = +d.value || 7; sync() }; f("Days ahead", d); }
  if (s.type === "todo") one("entity", DOMS.todo, "To-do list");
  if (s.type === "trash") one("entity", DOMS.trash, "Entity that is on when pickup is tomorrow");
  if (s.type === "entity") { one("entity", null, "Entity"); f("Attribute (blank = state + all attributes)", txt("attribute")); }
  tpl.value = body(s); tpl.oninput = () => { if (s.type === "template") s.template = tpl.value; else s.template = tpl.value === auto(s) ? "" : tpl.value };
  const hint = varNames(s);
  box.append(el("label", {class: "l"}, s.type === "template" ? "Template (Home Assistant Jinja)" : "Template the script uses (edit to fix it)"), tpl,
    el("p", {class: "help"}, (hint ? "Available variable: " + hint + ". " : "") + "This text becomes variable src_" + s.id + ". Use Preview the data in the editor to see what it renders."));
  if (s.type !== "template") box.append(el("button", {class: "btn sm", style: "margin-top:8px", onclick: () => { s.template = ""; tpl.value = auto(s) }}, "Reset template to auto"));
  return box;
}

/* ---------- the data sources page ----------
   o: {redraw(), preview(x) -> Promise<text>, aiEdit(x, request, previewText) -> Promise<{ok, changes, applied, notes}>, changed() (optional)}
   Every source is visible here, with who can use it (both, announcements or facts) one tap away, a live preview of what the AI is told,
   and a box to have the AI change it. */
let SRC_OPEN = "", SRC_Q = "", SRC_F = "all";
const SRC_PREV = {}, SRC_AI = {};
function srcManager(host, o) {
  const list = S.sources || (S.sources = []);
  const dirty = () => { if (o.changed) o.changed(); };
  const kindOf = x => x.ai ? "ai" : scopeOf(x);
  const where = x => scopeOf(x) === "shared" ? "Announcements and facts" : scopeOf(x) === "ann" ? "Announcements only" : scopeOf(x) === "one" ? 'Just one: ' + (x.owner === "__new" ? "a new one" : x.owner) : "Facts only";
  const prevBox = x => {
    const p = SRC_PREV[x.id]; if (!p) return null;
    const box = el("div", {class: "card sub", style: "margin-top:10px"});
    if (p.loading) { box.append(el("p", {class: "dim small"}, el("span", {class: "spin"}), " Reading it from Home Assistant now..."), ...skeleton(2)); return box; }
    const stale = p.snap !== JSON.stringify(x);
    box.append(el("div", {class: "row", style: "justify-content:space-between;align-items:center"}, el("b", {}, "What the AI is told"),
      el("span", {class: "dim small"}, p.error ? "" : (p.text || "").length + " characters")));
    if (p.error) box.append(el("div", {class: "note bad", style: "margin-top:8px"}, el("div", {}, p.error)));
    else box.append(el("pre", {style: "max-height:280px;overflow:auto;margin-top:8px;white-space:pre-wrap"}, p.text ? p.text.slice(0, 6000) + (p.text.length > 6000 ? "\n...(cut for this view)" : "") : "(empty: the AI would be told nothing from this source)"));
    if (stale && !p.error) box.append(el("p", {class: "help"}, "You changed this source after this preview. Refresh to see the new data."));
    box.append(el("div", {class: "row", style: "margin-top:8px"}, el("button", {class: "btn sm", onclick: () => runPrev(x)}, "Refresh"), el("button", {class: "btn sm quiet", onclick: () => { delete SRC_PREV[x.id]; o.redraw(); }}, "Close preview")));
    return box;
  };
  async function runPrev(x) {
    SRC_PREV[x.id] = {loading: true}; o.redraw();
    let r; try { r = await o.preview(x); } catch (e) { r = {error: String(e)}; }
    SRC_PREV[x.id] = Object.assign({snap: JSON.stringify(x)}, typeof r === "string" ? {text: r} : r);
    o.redraw();
  }
  const aiBox = x => {
    const box = el("div", {class: "card sub", style: "margin-top:10px"}), ta = el("textarea", {style: "min-height:64px", placeholder: "Tell the AI what to change, e.g. \"only show the next 3 days\", \"use the kitchen sensor instead\" or \"say it shorter\""});
    const go = el("button", {type: "button", class: "btn primary sm", style: "margin-top:8px"}, "Change it with AI"), out = el("div", {style: "margin-top:10px"});
    const r0 = SRC_AI[x.id]; if (r0) out.replaceChildren(...r0.nodes());
    go.onclick = async () => {
      const ask = ta.value.trim(); if (!ask) { ta.focus(); return; }
      go.disabled = true; go.textContent = "Working..."; out.replaceChildren(el("p", {class: "dim small"}, el("span", {class: "spin"}), " Your AI Task is changing it. This can take up to a minute."));
      let r; try { r = await o.aiEdit(x, ask, (SRC_PREV[x.id] || {}).text || ""); } catch (e) { r = {ok: false, error: String(e)}; }
      go.disabled = false; go.textContent = "Change it with AI";
      if (!r || r.ok === false) { out.replaceChildren(el("div", {class: "note bad"}, el("div", {}, (r && r.error) || "That did not work."))); return; }
      const before = {}; Object.keys(r.changes || {}).forEach(k => { before[k] = x[k]; });
      Object.assign(x, r.changes || {}); dirty();
      const undo = () => { Object.assign(x, before); delete SRC_AI[x.id]; dirty(); o.redraw(); if (SRC_PREV[x.id]) runPrev(x); };
      SRC_AI[x.id] = {nodes: () => [
        (r.applied || []).length ? el("div", {class: "note ok"}, el("div", {}, el("b", {}, "Changed. "), "Look at the new preview, then press Save settings to keep it.")) : el("div", {class: "note warn"}, el("div", {}, "The AI did not change anything.")),
        (r.applied || []).length ? el("div", {class: "list", style: "margin-top:8px"}, r.applied.map(a => el("div", {class: "li"}, el("div", {class: "t"}, el("b", {}, a.key),
          el("small", {style: "display:block;white-space:pre-wrap"}, "Was: " + (Array.isArray(a.before) ? a.before.join(", ") : String(a.before || "(empty)")).slice(0, 400)),
          el("small", {style: "display:block;white-space:pre-wrap"}, "Now: " + (Array.isArray(a.after) ? a.after.join(", ") : String(a.after || "(empty)")).slice(0, 400)))))) : null,
        ...(r.notes || []).map(n => el("p", {class: "help"}, n)),
        (r.applied || []).length ? el("button", {type: "button", class: "btn sm", style: "margin-top:8px", onclick: undo}, "Undo") : null].filter(Boolean)};
      ta.value = ""; o.redraw(); if ((r.applied || []).length) runPrev(x);
    };
    box.append(el("label", {class: "l"}, "Change it with AI"), ta, go, out);
    return box;
  };
  const row = x => {
    const open = SRC_OPEN === x.id, r = el("div", {class: "card sub srcitem"});
    const sub = TYPES[x.type] + (x.template && x.type !== "template" ? " · custom template" : "") + (x.ai ? " · made by AI" : "");
    r.append(el("div", {class: "row", style: "align-items:center;gap:10px"}, el("div", {class: "t", style: "flex:1;min-width:0"}, el("b", {}, x.label), el("small", {style: "display:block"}, sub)),
      el("button", {class: "btn sm", onclick: () => { if (SRC_PREV[x.id] && !SRC_PREV[x.id].loading) { delete SRC_PREV[x.id]; o.redraw(); } else runPrev(x); }}, SRC_PREV[x.id] ? "Hide preview" : "Preview"),
      el("button", {class: "btn sm" + (open ? " primary" : ""), onclick: () => { SRC_OPEN = open ? "" : x.id; o.redraw(); }}, open ? "Done" : "Edit")));
    r.append(el("div", {style: "margin-top:10px"}, el("span", {class: "dim small", style: "display:block;margin-bottom:6px"}, "Used by"),
      el("div", {class: "seg"}, [["shared", "Both"], ["ann", "Announcements"], ["fact", "Facts"]].map(([v, l]) => el("button", {type: "button", class: scopeOf(x) === v ? "on" : "", onclick: () => {
        if (scopeOf(x) === v) return; delete x.owner; if (v === "shared") delete x.scope; else x.scope = v; dirty(); o.redraw(); }}, l)))));
    const pb = prevBox(x); if (pb) r.append(pb);
    if (open) {
      r.append(aiBox(x), editor(x));
      const tools = el("div", {class: "row", style: "margin-top:12px;gap:8px"});
      if (x.ai) tools.append(el("button", {class: "btn sm", title: "Move it out of the Made by AI group", onclick: () => { delete x.ai; dirty(); o.redraw(); }}, "Keep it in my own list"));
      const db = el("button", {class: "btn danger sm"}, "Remove this source");
      confirmTap(db, "Tap again to remove", () => { list.splice(list.indexOf(x), 1); delete SRC_PREV[x.id]; delete SRC_AI[x.id]; SRC_OPEN = ""; dirty(); o.redraw(); });
      tools.append(db); r.append(tools);
    }
    return r;
  };
  const shown = S.household_sensor ? list.filter(x => x.type !== "household") : list;
  const counts = {all: shown.length, shared: 0, ann: 0, fact: 0, one: 0, ai: 0};
  shown.forEach(x => { counts[scopeOf(x)]++; if (x.ai) counts.ai++; });
  const q = el("input", {type: "search", placeholder: "Search your sources", value: SRC_Q, autocomplete: "off"});
  q.oninput = () => { SRC_Q = q.value; const pos = q.selectionStart; o.redraw(); const n = host.querySelector("input[type=search]"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } };
  if (S.household_sensor) host.append(el("p", {class: "help"}, "People are built in from your Household sensor (" + S.household_sensor + "), so they need no source here. Tick Include everyone's info or Include music preferences when you make something."));
  host.append(q, el("div", {class: "chips", style: "margin-top:8px"}, [["all", "All"], ["shared", "Both"], ["ann", "Announcements"], ["fact", "Facts"], ["one", "Just one"], ["ai", "Made by AI"]].map(([k, l]) =>
    el("button", {type: "button", class: "chip" + (SRC_F === k ? " on" : ""), onclick: () => { SRC_F = k; o.redraw(); }}, l + " " + counts[k]))));
  const t = SRC_Q.trim().toLowerCase();
  const mine = shown.filter(x => (SRC_F === "all" || (SRC_F === "ai" ? !!x.ai : scopeOf(x) === SRC_F)) && (!t || (x.label + " " + x.type + " " + (x.entity || "") + " " + (x.entities || []).join(" ")).toLowerCase().includes(t)));
  host.append(el("div", {class: "stack", style: "margin-top:12px"}, mine.length ? mine.map(row) : [el("p", {class: "dim small"}, shown.length ? "Nothing matches." : "No sources yet. Add one below.")]));
  const sel = el("select", {style: "width:auto"}), wh = el("select", {style: "width:auto"});
  Object.entries(TYPES).forEach(([k, l]) => sel.append(el("option", {value: k}, l)));
  SCOPES.forEach(([v, l]) => wh.append(el("option", {value: v}, l)));
  host.append(el("div", {class: "row", style: "margin-top:16px;flex-wrap:wrap;gap:8px"}, sel, wh, el("button", {class: "btn", onclick: () => {
    const n = mk(list, sel.value); if (wh.value !== "shared") n.scope = wh.value; list.push(n); SRC_OPEN = n.id; dirty(); o.redraw();
  }}, "Add source")));
}
/* Save only the sources, on top of what is saved now (the Facts page uses this so it never overwrites Announcements settings). */
async function saveSources() {
  const fresh = await api("ann/options");
  if (fresh.error) return {error: fresh.error};
  fresh.sources = S.sources;
  const saved = await api("ann/settings", fresh);
  if (!saved.error) { S = saved; if (!Array.isArray(S.sources)) S.sources = []; }
  return saved;
}

/* ---------- pick a file from the Files tab (same add-on) as the place a fact or announcement is saved ---------- */
const FILES_PREFIX = "file_reader/overwrite/";
const fileSensorOf = rel => "sensor.file_reader_" + String(rel).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
/* onPick({file: full topic, sensor: entity id, rel}) */
function filesPicker(onPick) {
  const sel = el("select", {style: "max-width:360px"}, el("option", {value: ""}, "Loading your files..."));
  const note = el("p", {class: "help"}, "Uses the file's topic and its sensor from the Files tab. Nothing is changed in the file.");
  api("files/info").then(j => {
    const fs = (j && Array.isArray(j.files)) ? j.files : [];
    sel.replaceChildren(el("option", {value: ""}, fs.length ? "Pick one of your files..." : "No files yet (make one in the Files tab)"), ...fs.map(f => el("option", {value: f}, f)));
  }).catch(() => { sel.replaceChildren(el("option", {value: ""}, "Couldn't load your files")); });
  sel.onchange = () => { if (!sel.value) return; onPick({file: FILES_PREFIX + sel.value, sensor: fileSensorOf(sel.value), rel: sel.value}); sel.value = ""; };
  return el("div", {}, el("label", {class: "l"}, "Use a file from the Files tab"), sel, note);
}
