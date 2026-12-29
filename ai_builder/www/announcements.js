/* Announcements page: library of saved announcements, editor, helper and settings. */
/* This page also runs as Settings > General (/settings) and Settings > Data sources (/sources) */
const MODE = (location.pathname.match(/\/(settings|sources)\/?$/) || [])[1] || "";
const SCOPE = MODE === "sources" ? "" : "ann";  /* which kind of thing this page makes: sources can be shared, or only for one kind. The sources page sees them all */
let O = {}, S = {}, ENT = [], LIB = [], FOUND = [], mem = {};
let cur = {id: null, isNew: true, pushed: false}, dirty = false, view = "lib", OPEN = "", HEL = {entity: "", goal: "", idea: ""};
let editorReady = false, rawMode = false;
let LOWP = [];  /* the players picked to be turned down; empty = the ones in Settings */
let AUTO = SCHED.fill({watch: "", home: []});  /* the schedule being edited; the panel changes it in place */
const FACT = {home: [], mode: "any"};  /* the default "someone is home" list, set in Facts > Settings */
const CARD = {sw: ""};  /* the dashboard-card switch picked in the editor (the picker widget keeps no value of its own) */
let IMPORT = {};  /* for an announcement converted from an imported script or automation: its original YAML, and the automation it replaces */

let AIPICK = "";  /* AI Task chosen for this announcement ("" = the default from Settings) */
const aiName = () => S.helper_ai_task_entity || S.ai_task_entity || "";
const ann = (path, body) => api("ann/" + path, body);
const ASK = "Made with Announcement Maker";  // marker the server uses to recognise scripts made here
const DEF = "Default", DEF_STYLE = "Sound natural and friendly. No special personality, character, jokes or slang. Just clear and helpful.";
const persOf = list => Object.fromEntries((list || []).map(p => [p.name, p.style || ""]));
/* Does a saved announcement follow the personalities in Settings? Ones saved before this setting existed follow only if
   their wording is still the same as the list it was made from (otherwise it was edited for that announcement). */
function followOf(s, list) {
  if (s && s.followPers != null) return !!s.followPers;
  const m = persOf(list || persList()), p = (s && s.pers) || {};
  return Object.keys(p).every(k => k in m && String(m[k]).trim() === String(p[k]).trim());
}
/* Following: the personality boxes show the Settings wording and can't be typed in. Not following: they are this announcement's own. */
function syncPersBox() {
  const on = $("#followPers").checked, m = persOf(persList());
  $$("[data-p]").forEach(t => { if (on && t.dataset.p in m) t.value = m[t.dataset.p]; t.readOnly = on; t.style.opacity = on ? ".7" : ""; });
  $("#perssum").textContent = on ? "See what each personality sounds like" : "Edit what each personality sounds like";
  $("#persnote").textContent = on ? "These come from Settings and update here by themselves. To change one only for this announcement, untick Use my personalities from Settings."
    : "This only changes this announcement. Tick Use my personalities from Settings to follow your Settings again (the wording you wrote here is then replaced).";
}
const persList = () => (S.personalities && S.personalities.length ? S.personalities : [{name: DEF, style: DEF_STYLE}]);


/* ---------- save to a file (plain text, or separate JSON fields for a card) ---------- */
let TXT_PREFIX = "file_reader/overwrite/";  /* the MQTT topic prefix from Facts > Settings, loaded at start */
const TXT_ROLES = [["title", "Title (top)"], ["text", "Text (middle)"], ["small", "Bottom line (small)"], ["hide", "Don't show"]];
const txtClean = f => String(f || "").replace(/[^A-Za-z0-9_\-./]/g, "");
const fieldKey = k => String(k || "").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
/* the fields mode is only used when it is switched on and has at least one field. Returns null otherwise. */
function annFields(s) {
  const t = s && s.txt;
  if (!t || !t.on || t.mode !== "fields" || s.raw != null) return null;
  const seen = new Set(), fields = [];
  (t.fields || []).forEach(f => {
    const key = fieldKey(f.key);
    if (!key || seen.has(key) || key === "notification") return;
    seen.add(key); fields.push({key, hint: String(f.hint || "").trim(), as: ["title", "text", "small", "hide"].includes(f.as) ? f.as : "text"});
  });
  if (!fields.length) return null;
  const say = fields.some(f => f.key === t.say) ? t.say : (fields.find(f => f.as === "text") || fields[0]).key;
  return {fields, say};
}
const txtFileOf = (t, name) => txtClean(t.file) || ((slug(name) || "announcement").slice(0, 54) + (t.mode === "fields" ? ".json" : ".txt"));
const txtTopicOf = (t, name) => { const f = txtFileOf(t, name); if (f.includes("/")) return f; const p = TXT_PREFIX && !TXT_PREFIX.endsWith("/") ? TXT_PREFIX + "/" : TXT_PREFIX; return p + f; };
const txtSensorOf = (t, name) => {
  const s = String(t.sensor || "").trim(); if (s) return s;
  const b = (txtFileOf(t, name).split("/").pop() || "").replace(/\.[^.]*$/, "");
  return "sensor.read_" + (b || "announcement");
};
/* what the saved file looks like, told to the Cards AI so it can build a card before the file has data */
function annShape(t, name) {
  const F = annFields({txt: Object.assign({}, t, {on: true})});
  if (t.mode === "fields" && F) {
    const role = {title: "title", text: "main text", small: "small bottom line", hide: "not shown"};
    return "Its content attribute holds ONE JSON object written by the \"" + name + "\" announcement, for example {" + F.fields.map(f => JSON.stringify(f.key) + ": \"...\"").join(", ") + "}. "
      + "Fields: " + F.fields.map(f => f.key + " = " + (f.key === F.say ? "the spoken announcement" : (f.hint || "short text")) + " (show as " + role[f.as] + ")").join("; ") + ". "
      + "Strip ```json and ``` then parse with from_json(default={}). If it is not JSON, show the raw text.";
  }
  return "Its content attribute holds the plain text of the last \"" + name + "\" announcement (what it said out loud).";
}

/* ---------- presets ---------- */
const PRE = {
  "Weather & News": {name: "Weather and News", types: ["household", "locations", "weather", "news"], task: "Give a quick weather rundown for today and the week ahead, then the top news: local first, then US, then world."},
  "Welcome Home": {name: "Welcome Home", types: ["household", "locations", "calendar", "todo", "trash"], notify: 1, task: "Welcome home whoever just arrived. Go over the to-do list, remind us about the trash if it is going out, then run through what is on the calendar this week."},
  "You're Late": {name: "You're Late", types: ["household", "locations"], task: "Call out every person by name. Roast whoever is not home and work in where they are. Be nicer to whoever is home."},
  "Blank": {name: "My announcement", types: ["household"], task: ""}
};

/* ---------- your own pasted script ---------- */
const cleanId = x => { x = String(x || "").trim().toLowerCase().replace(/^script\./, ""); return /^[a-z0-9_]{1,60}$/.test(x) ? x : "" };
function getAlias(y) {
  const m = String(y).match(/^alias:[ \t]*(.+?)[ \t]*$/m); if (!m) return "";
  let v = m[1]; if (/^[>|]/.test(v)) return "";
  if (v[0] === '"' && v.endsWith('"')) { try { return JSON.parse(v) } catch (e) { return v.slice(1, -1) } }
  if (v[0] === "'" && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}
function setAlias(y, name) {
  const line = "alias: " + JSON.stringify(name || "Announcement");
  return /^alias:.*$/m.test(y) ? y.replace(/^alias:.*$/m, () => line) : line + "\n" + y;
}
const defAuto = () => Object.assign({on: false, every: 0, unit: "hours", at: "", watch: "", watchAttr: "", watchFor: 0, home: []}, SCHED.extra());
const autoSummary = a => SCHED.summary(SCHED.fill(Object.assign({}, a)));
/* the schedule: an automation (<script id>_auto) that calls the script. Works for form scripts and pasted ones alike. */
function makeAuto(s0, sid) {
  const a = SCHED.fill(Object.assign(defAuto(), (s0 && s0.auto) || {}));
  if (!a.on) return "";
  const T = SCHED.triggers(a);
  if (!T.length && !a.noTrigger) return "";
  const y = "alias: " + JSON.stringify((s0.name || "Announcement") + " (auto)") + "\ndescription: " + ASK + "\nmode: single\nmax_exceeded: silent\n" + (T.length ? "triggers:\n" + T.join("") : "triggers: []\n") + SCHED.conditionsYaml(a);
  return y + "actions:\n  - action: script." + sid + "\n";
}
const autoProblem = s => s.auto && s.auto.on && !makeAuto(s, "x") ? "The schedule needs something to start it. Pick one on the When tab." : "";
const autoState = () => Object.assign(SCHED.clone(AUTO), {on: $("#auto-on").checked});
function drawAuto() {
  $("#schedpanel").replaceChildren(SCHED.panel(AUTO, {defaultHome: FACT.home, defaultMode: FACT.mode, onChange: () => { gen(); markDirty(); }}));
}
function applyAuto(x) {
  AUTO = SCHED.fill(Object.assign(defAuto(), SCHED.clone(x || {})));
  $("#auto-on").checked = !!AUTO.on; drawAuto();
}

function setRaw(on) {
  rawMode = !!on;
  $("#autonum").textContent = rawMode ? "3" : "7";
  $("#formcards").hidden = rawMode; $("#rawcard").hidden = !rawMode;
  $("#trycard").hidden = rawMode; $("#ymldet").hidden = rawMode;
}

/* ---------- views ---------- */
function showView(v) {
  view = v;
  const editing = v === "edit";
  $("#chrome").hidden = editing || !!MODE;
  ["lib", "help", "set", "edit"].forEach(k => $("#v-" + k).hidden = k !== v);
  $$("#tabs .tab").forEach(b => b.classList.toggle("on", b.dataset.v === v));
  $("#dock").hidden = v !== "set";
  try { window.scrollTo(0, 0) } catch (e) {}
}
$$("#tabs .tab").forEach(b => b.onclick = () => { showView(b.dataset.v); if (b.dataset.v === "lib") loadLib(); });

function setupNote() {
  const names = {ai_task_entity: "an AI Task", tts_entity: "a text-to-speech engine", speaker: "a main speaker"};
  const miss = Object.keys(names).filter(k => !S[k]);
  const box = $("#setupnote"); box.replaceChildren();
  if (!miss.length) return;
  box.append(el("div", {class: "note warn"}, el("div", {}, el("b", {}, "Finish setup to make announcements. "), "Still needed: " + miss.map(k => names[k]).join(", ") + "."),
    el("button", {class: "btn sm", onclick: () => goSettings("settings")}, "Open Settings")));
}

/* ---------- library ---------- */
const outsSummary = st => {
  const o = st.outs || [], p = [];
  if (o.includes("tts")) p.push("Speaker");
  const a = o.filter(x => x.startsWith("a:")).length, n = o.filter(x => x.startsWith("n:")).length;
  if (a) p.push(a + " Alexa");
  if (n) p.push(n + " phone" + (n > 1 ? "s" : ""));
  return p.join(", ") || "No output";
};
function flash(text, cls) { const m = $("#libmsg"); m.className = "msg " + (cls || ""); m.textContent = text || ""; }

async function loadLib() {
  const d = await ann("library");
  if (d.error) { flash(d.error, "bad"); return; }
  LIB = d.items || []; FOUND = d.found || [];
  if ((d.renamed || []).length) flash("Picked up from Home Assistant: " + d.renamed.map(x => x.from + " is now " + x.to).join(", ") + ".", "ok");
  $("#libcount").textContent = LIB.length + FOUND.length;
  renderLib();
}

function drawRepair() {
  aiRepair({box: $("#airepair"), items: LIB, def: S.ai_task_entity || "",
    saveDefault: async to => { S.ai_task_entity = to; return await saveSettings(); },
    push: (it, st) => ann("push", {id: it.id, yaml: makeYaml(Object.assign({src: [], outs: [], pers: {}}, st)), auto_yaml: makeAuto(Object.assign({}, st, {name: st.name || it.name}), it.id), state: st}),
    save: (it, st) => ann("library/save", {id: it.id, name: it.name, state: st}),
    done: (t, ok) => { flash(t, ok ? "ok" : "bad"); loadLib(); }});
}
function renderLib() {
  const live = LIB.filter(x => x.pushed_at || x.in_ha).length;
  $("#libsub").textContent = LIB.length + FOUND.length ? (LIB.length + FOUND.length) + " announcement" + (LIB.length + FOUND.length === 1 ? "" : "s") + ", " + live + " in Home Assistant" : "";
  $("#updall").hidden = !LIB.some(x => x.pushed_at);
  drawRepair();

  /* announcements saved in this browser before the library existed */
  const lg = $("#legacy"); lg.replaceChildren();
  try { mem = JSON.parse(localStorage.getItem("ann") || "{}") } catch (e) { mem = {} }
  const old = Object.keys(mem);
  if (old.length) {
    lg.append(el("div", {class: "note", style: "margin-bottom:12px"}, el("div", {}, el("b", {}, old.length + " saved setup" + (old.length > 1 ? "s" : "") + " found in this browser. "), "Move them into My announcements so they are kept with the add-on."),
      el("button", {class: "btn sm", onclick: moveOld}, "Move them")));
  }

  const box = $("#cards"); box.replaceChildren();
  if (!LIB.length && !FOUND.length) {
    box.style.display = "block";
    box.append(el("div", {class: "card empty"}, el("h3", {}, "No announcements yet"),
      el("p", {}, "Pick what the AI should know, say what it should do, and choose where it plays."),
      el("div", {class: "row"}, el("button", {class: "btn primary", onclick: () => openNew()}, "Make your first announcement"))));
  } else box.style.display = "";
  LIB.forEach(it => box.append(libCard(it)));

  const fb = $("#found"); fb.replaceChildren();
  if (FOUND.length) {
    const c = el("div", {class: "card", style: "margin-top:18px"}, el("div", {class: "ch"}, el("h2", {}, "Made earlier, in Home Assistant"),
      el("p", {}, "These scripts were pushed before saving existed. Open one to edit it here.")));
    const l = el("div", {class: "list"});
    FOUND.forEach(f => {
      const msg = el("span", {class: "dim small"});
      const del = el("button", {class: "btn danger sm"}, "Delete");
      confirmTap(del, "Tap again to delete", () => removeAnn(f.id, true, true));
      l.append(el("div", {class: "li srcrow"}, el("div", {class: "t"}, el("b", {}, f.name), el("small", {class: "mono"}, "script." + f.id)), msg,
        el("button", {class: "btn sm", onclick: () => openFound(f, msg)}, "Open"), del));
    });
    c.append(l); fb.append(c);
  }
}

function libCard(it) {
  const st = it.state || {};
  const status = !it.pushed_at && !it.in_ha ? ["warn", "Draft, not in Home Assistant"] : it.in_ha ? ["ok", "In Home Assistant"] : ["bad", "Missing in Home Assistant"];
  const msg = el("div", {class: "msg", style: "margin:0"});
  const del = el("button", {class: "btn danger sm"}, "Delete");
  confirmTap(del, it.in_ha ? "Tap again: removes it from Home Assistant too" : "Tap again to delete", () => removeAnn(it.id, !!it.in_ha));
  const run = el("button", {class: "btn sm", disabled: !it.in_ha, title: it.in_ha ? "Run it now" : "Push it to Home Assistant first", onclick: async () => {
    run.disabled = true; msg.className = "msg"; msg.textContent = "Starting...";
    const r = await ann("run", {id: it.id}); msg.className = "msg " + (r.ok ? "ok" : "bad"); msg.textContent = r.ok ? "Started." : (r.detail || r.error); run.disabled = false;
  }}, "Run now");
  const dup = el("button", {class: "btn sm", onclick: async () => {
    const id = uniqueId(slug((it.name || it.id) + " copy"));
    const r = await ann("library/save", {id, name: (it.name || it.id) + " copy", state: Object.assign({}, st, {name: (it.name || it.id) + " copy", auto: Object.assign(defAuto(), st.auto || {}, {on: false})}, st.raw != null ? {raw: setAlias(st.raw, (it.name || it.id) + " copy")} : {})});
    if (r.ok) { flash("Copied as a draft: " + id, "ok"); loadLib(); } else flash(r.error, "bad");
  }}, "Duplicate");
  return el("div", {class: "card ann"},
    el("div", {class: "top"}, el("div", {style: "min-width:0"}, el("h3", {}, it.name || it.id), el("div", {class: "dim small mono"}, it.entity || "script." + it.id)), el("span", {class: "pill " + status[0]}, status[1])),
    el("div", {class: "clamp"}, st.raw != null ? "Your own script, kept exactly as you wrote it. Open it to convert it to the normal form." : (st.task || "No instructions yet.")),
    el("div", {class: "meta"}, st.raw != null ? el("span", {class: "pill plain"}, "Own script") : [el("span", {class: "pill plain"}, (st.src || []).length + " data source" + ((st.src || []).length === 1 ? "" : "s")), el("span", {class: "pill plain"}, outsSummary(st))],
      st.cardSw ? el("span", {class: "pill plain", title: st.cardSw}, "Card switch") : null,
      st.auto && st.auto.on ? (!it.auto_in_ha ? el("span", {class: "pill warn"}, "Schedule not pushed") : it.auto_on ? el("span", {class: "pill ok"}, "Runs " + autoSummary(st.auto)) : el("span", {class: "pill warn"}, "Schedule is off in HA")) : null,
      el("span", {class: "pill plain"}, "Edited " + ago(it.updated))),
    el("div", {class: "acts"}, el("button", {class: "btn primary sm", onclick: () => openItem(it)}, "Edit"), run, dup,
      renameButton(it.name || it.id, (n, m) => api("rename", {match_id: m, lib: "ann", id: it.id, name: n}), r => { flash(r.in_ha ? "Renamed in Home Assistant too. The id stays " + it.id + "." + (r.note ? " " + r.note : "") : "Renamed. Push it to use the new name in Home Assistant.", "ok"); loadLib(); }), del), msg);
}

async function removeAnn(id, alsoScript, found) {
  const r = await ann("library/delete", {id, delete_script: !!alsoScript});
  if (r.ok) { flash(r.script_deleted ? "Deleted " + id + " and its script in Home Assistant." : "Deleted " + id + ".", "ok"); loadLib(); } else flash(r.error, "bad");
}

async function moveOld() {
  let n = 0;
  for (const k of Object.keys(mem)) {
    const id = uniqueId(slug(k)), r = await ann("library/save", {id, name: k, state: Object.assign({}, mem[k], {name: mem[k].name || k})});
    if (r.ok) { n++; delete mem[k]; }
  }
  try { localStorage.setItem("ann", JSON.stringify(mem)) } catch (e) {}
  flash("Moved " + n + " saved setup" + (n === 1 ? "" : "s") + " into the library as drafts.", "ok");
  loadLib();
}

$("#updall").onclick = () => {
  const b = $("#updall");
  if (!b.dataset.armed) {
    b.dataset.armed = 1; b.textContent = "Tap again to push all"; b.classList.add("primary");
    setTimeout(() => { delete b.dataset.armed; b.textContent = "Update all in Home Assistant"; b.classList.remove("primary") }, 4000); return;
  }
  delete b.dataset.armed; b.classList.remove("primary"); b.textContent = "Update all in Home Assistant"; updateAll();
};
async function updateAll() {
  const todo = LIB.filter(x => x.pushed_at); let ok = 0; const bad = [];
  flash("Updating " + todo.length + "...", "");
  for (const it of todo) {
    const r = await ann("push", {id: it.id, yaml: makeYaml(Object.assign({src: [], outs: [], pers: {}}, it.state)), auto_yaml: makeAuto(Object.assign({}, it.state, {name: (it.state || {}).name || it.name}), it.id), state: it.state});
    if (r.ok) ok++; else bad.push(it.name + ": " + (r.detail || r.error));
  }
  flash("Updated " + ok + " of " + todo.length + " with your current settings." + (bad.length ? " Failed: " + bad.join("; ") : ""), bad.length ? "bad" : "ok");
  loadLib();
}

/* ---------- ids ---------- */
function takenIds() {
  const s = new Set([...LIB.map(x => x.id), ...FOUND.map(x => x.id)]);
  ENT.forEach(e => { if (e.id.startsWith("script.")) s.add(e.id.slice(7)); });
  return s;
}
function uniqueId(base) {
  const t = takenIds(); let id = base, n = 2;
  while (t.has(id)) id = base.slice(0, 55) + "_" + (n++);
  return id;
}

/* ---------- editor: form <-> state ---------- */
function pickBox(parent, attr, key, label, on) {
  const i = el("input", {type: "checkbox", checked: !!on}); i.dataset[attr] = key;
  parent.append(el("label", {class: "pick", title: label}, i, el("span", {}, label)));
}
function st() {
  if (rawMode) return {name: $("#name").value, raw: $("#rawyaml").value, auto: autoState()};
  return {name: $("#name").value, auto: autoState(), src: $$("[data-s]:checked").map(c => c.dataset.s).concat([...CUR_SRC].filter(id => !$$("[data-s]").some(c => c.dataset.s === id) && (S.sources || []).some(x => x.id === id))), outs: $$("[data-o]:checked").map(c => c.dataset.o),
    json: $$('[data-o^="n:"]:checked').length > 0, nfull: !!$("#nfull").checked, pers: Object.fromEntries($$("[data-p]").map(t => [t.dataset.p, t.value])),
    usePers: $("#usePers").checked && !!O.personality_select, followPers: $("#followPers").checked, one: $("#one").value, len: +$("#len").value || 1000,
    task: $("#task").value.trim(), ai: AIPICK, vol: +$("#vol").value / 100, pause: $("#musmode").value !== "leave", lower: $("#musmode").value === "lower", lowTo: +$("#lowto").value / 100, lowPlayers: [...LOWP],
    cardSw: CARD.sw, cardWhen: $("#cardwhen").value || "talk", cardOff: $("#cardoff").checked, cardHold: Math.max(0, Math.round(+$("#cardhold").value || 0)), acts: JSON.parse(JSON.stringify(ACTS))};
}
$("#musmode").addEventListener("change", () => { $("#lowwrap").hidden = $("#musmode").value !== "lower"; });
function drawLowPick() {
  $("#lowpick").replaceChildren(picker(["media_player"], true, () => [...LOWP], a => { LOWP = [...a]; gen(); markDirty(); }));
}
function drawAi() {
  $("#aibox").replaceChildren(aiChoice(() => AIPICK, v => { AIPICK = v; }, O.ai_task_entity || "", () => { gen(); markDirty(); }));
}
function drawCardPick() {
  $("#cardpick").replaceChildren(picker(["input_boolean"], false, () => CARD.sw ? [CARD.sw] : [], a => { CARD.sw = a[0] || ""; gen(); markDirty(); }));
}
$("#cardmake").onclick = async () => {
  const m = $("#cardmsg"), b = $("#cardmake"); b.disabled = true; m.className = "msg"; m.textContent = "Making the switch...";
  const r = await ann("card_switch", {name: ($("#name").value.trim() || "Announcement") + " card"});
  b.disabled = false; m.className = "msg " + (r.ok ? "ok" : "bad"); m.textContent = r.ok ? r.message : r.error;
  if (!r.ok) return;
  if (!ENT.some(e => e.id === r.entity)) ENT.push({id: r.entity, name: r.entity});
  CARD.sw = r.entity; drawCardPick(); gen(); markDirty();
};
function applyState(s) {
  applyAuto(s.auto);
  if (s.raw != null) { setRaw(true); if (s.name != null) $("#name").value = s.name; $("#rawyaml").value = s.raw; gen(); return; }
  setRaw(false);
  if (s.name != null) $("#name").value = s.name;
  $$("[data-s]").forEach(c => c.checked = (s.src || []).includes(c.dataset.s));
  $$("[data-o]").forEach(c => c.checked = (s.outs || []).includes(c.dataset.o));
  $("#nfull").checked = !!s.nfull;
  $$("[data-p]").forEach(t => { if (s.pers && s.pers[t.dataset.p] != null) t.value = s.pers[t.dataset.p] });
  if (s.usePers != null) $("#usePers").checked = !!s.usePers && !!O.personality_select;
  $("#followPers").checked = followOf(s, persList()); syncPersBox();
  if (s.one) $("#one").value = s.one;
  if (!$("#one").value) $("#one").value = DEF;  /* the one it used was removed in Settings */
  if (s.len) $("#len").value = s.len;
  AIPICK = s.ai || ""; drawAi();
  $("#task").value = s.task ?? s.extra ?? "";
  if (s.vol != null) $("#vol").value = Math.round(s.vol * 100);
  if (s.pause != null) $("#musmode").value = !s.pause ? "leave" : s.lower ? "lower" : "pause";
  $("#lowto").value = Math.round((s.lowTo ?? 0.15) * 100); $("#lowv").textContent = $("#lowto").value; $("#lowwrap").hidden = $("#musmode").value !== "lower";
  LOWP = [...(s.lowPlayers || [])]; drawLowPick();
  CARD.sw = s.cardSw || ""; drawCardPick();
  $("#cardwhen").value = s.cardWhen === "start" ? "start" : "talk";
  $("#cardoff").checked = s.cardOff != null ? !!s.cardOff : true;
  $("#cardhold").value = s.cardHold || 0;
  ACTS = JSON.parse(JSON.stringify(s.acts || [])); drawActs();
  gen();
}
$("#followPers").onchange = () => { syncPersBox(); gen(); markDirty(); };
/* Rebuild the option lists (sources, outputs, personalities) from settings. Keeps what is already ticked. */
function build() {
  const prev = editorReady ? st() : null;
  O = S; if (!Array.isArray(S.sources)) S.sources = migrate(S);
  ["srcs", "people", "persbox", "presets", "outs"].forEach(i => $("#" + i).replaceChildren());
  $("#peoplebox").hidden = !builtIns().length;
  usable().forEach(s => pickBox($(s.builtin ? "#people" : "#srcs"), "s", s.id, s.tick || s.label + (s.ai ? " (AI)" : ""), s.type === "household"));
  const have = new Set(usable().map(x => x.id)), gone = [...CUR_SRC].filter(id => !have.has(id) && id !== "household");
  if (gone.length) $("#srcs").append(el("p", {class: "note bad", style: "margin-top:8px"}, "This uses data that is not in your sources any more: " + gone.join(", ") + ". Add it back above, or the answer will be missing it."));
  if (!$("#srcs").children.length) $("#srcs").append(el("p", {class: "dim small"}, "No data sources yet. Add some in Settings, or just for this one below."));
  const one = $("#onesrc");
  if (one && !MODE && !one.children.length) one.append(oneSourceForm(n => { build(); const c = $$("[data-s]").find(i => i.dataset.s === n.id); if (c) c.checked = true; gen(); markDirty(); }));
  if (O.speaker && O.tts_entity) pickBox($("#outs"), "o", "tts", "Main speaker (TTS)", 1);
  (O.alexa_targets || []).forEach(a => pickBox($("#outs"), "o", "a:" + a, "Alexa: " + a, 1));
  (O.notify_targets || []).forEach(a => pickBox($("#outs"), "o", "n:" + a, "Phone: " + a, 0));
  if (!$("#outs").children.length) $("#outs").append(el("p", {class: "dim small"}, "No speakers or phones yet. Add them in Settings."));
  $("#one").replaceChildren(...persList().map(p => el("option", {value: p.name}, p.name)));
  persList().forEach(p => {
    const t = el("textarea", {value: p.style || ""}); t.dataset.p = p.name; $("#persbox").append(el("label", {class: "l"}, p.name), t);
  });
  syncPersBox();
  const hasSel = !!O.personality_select;
  $("#selwrap").hidden = !hasSel; $("#usePers").checked = hasSel;
  $("#len").value = O.default_length || 1000; $("#vol").value = O.default_volume || 70;
  drawCardPick();
  Object.entries(PRE).forEach(([k, p]) => {
    $("#presets").append(el("button", {class: "chip", onclick: () => {
      const have = usable().map(x => x.type), miss = p.types.filter(t => !have.includes(t));
      $("#pnote").textContent = miss.length ? "No source set up for: " + miss.map(t => TYPES[t]).join(", ") + " (add it in Settings)." : "";
      applyState({name: p.name, src: usable().filter(x => p.types.includes(x.type)).map(x => x.id), task: p.task,
        outs: $$("[data-o]").map(c => c.dataset.o).filter(o => !o.startsWith("n:") || p.notify)});
      markDirty();
    }}, k));
  });
  if (prev) applyState(prev);
  editorReady = true;
}


/* ---------- actions: things Home Assistant does as part of the announcement ---------- */
let ACTS = [];
const validEnt = e => /^[a-z_]+\.[a-z0-9_]+$/.test(String(e || ""));
const onActs = () => { gen(); markDirty(); };
const actWhenOpts = [["before", "Before it talks"], ["after", "After it talks"]];
function actSel(opts, val, on) { const s = el("select", {}, opts.map(([v, t]) => el("option", {value: v}, t))); s.value = val; s.onchange = () => on(s.value); return s; }
function actField(label, node, help) { return el("div", {style: "margin-top:10px"}, el("label", {class: "l"}, label), node, help ? el("p", {class: "help"}, help) : null); }
function newAct(kind) {
  const base = {kind, when: "before"};
  if (kind === "music") {
    const guess = (O.music_players || [])[0] || (ENT.find(e => /^media_player\..*spotify/.test(e.id)) || {}).id || "";
    const has = id => ENT.some(e => e.id === id);
    return Object.assign(base, {player: guess, mode: "direct", shuffle: "on", media: "", mtype: "playlist", announce: true, wait: 6,
      artistFrom: "entity", artist: "", artistEnt: has("sensor.random_artist") ? "sensor.random_artist" : has("input_text.shuffle_artist") ? "input_text.shuffle_artist" : "",
      phrase: "Shuffle {artist} radio on spotify in everywhere group", ctype: "SPOTIFY", pre: "", viaOn: false, viaEnt: has("input_text.shuffle_artist") ? "input_text.shuffle_artist" : ""});
  }
  if (kind === "power") return Object.assign(base, {ents: [], op: "turn_on"});
  if (kind === "run") return Object.assign(base, {ents: []});
  if (kind === "clear") return Object.assign(base, {ents: [], when: "after"});
  return Object.assign(base, {yaml: ""});
}
function drawActs() {
  $("#actnone").hidden = ACTS.length > 0;
  $("#actlist").replaceChildren(...ACTS.map((a, i) => {
    const names = {music: "Shuffle / play music", power: "Turn on or off", run: "Run a script or scene", clear: "Clear a text helper", custom: "Custom action"};
    const f = [];
    if (a.kind === "music") {
      f.push(actField("How?", actSel([["direct", "Play a playlist, or just shuffle what's there"], ["artist", "Shuffle an artist (by name)"]], a.mode || "direct", v => { a.mode = v; drawActs(); onActs(); })));
    }
    if (a.kind === "music" && a.mode === "artist") {
      f.push(actField("Which artist?", actSel([["entity", "Read it from a helper or sensor"], ["typed", "A name I type"]], a.artistFrom || "entity", v => { a.artistFrom = v; drawActs(); onActs(); })));
      if (a.artistFrom === "typed") f.push(actField("Artist name", el("input", {value: a.artist || "", placeholder: "e.g. Motionless in White", oninput: ev => { a.artist = ev.target.value.trim(); onActs(); }})));
      else f.push(actField("Helper or sensor holding the name", picker(["input_text", "sensor", "input_select", "text"], false, () => a.artistEnt ? [a.artistEnt] : [], v => { a.artistEnt = v[0] || ""; onActs(); }),
        "It is read when the script runs. A random-artist sensor works well here."));
      const cb = el("input", {type: "checkbox"}); cb.checked = !!a.viaOn; cb.onchange = () => { a.viaOn = cb.checked; drawActs(); onActs(); };
      f.push(el("label", {class: "check", style: "margin-top:10px"}, cb, " Let my own automation play it ", el("small", {}, "Puts the artist into a text helper, like your Shuffle Artist box, and your automation does the playing")));
      if (a.viaOn) f.push(actField("Text helper to put the artist in", picker(["input_text"], false, () => a.viaEnt ? [a.viaEnt] : [], v => { a.viaEnt = v[0] || ""; onActs(); })));
      else {
        f.push(actField("What to say to the player", el("input", {value: a.phrase || "", oninput: ev => { a.phrase = ev.target.value; onActs(); }}), "{artist} is replaced with the name. This is sent as the play request, the way your automation does it."));
        f.push(actField("Request type", el("input", {value: a.ctype || "SPOTIFY", style: "max-width:200px", oninput: ev => { a.ctype = ev.target.value.trim(); onActs(); }})));
        f.push(actField("Run this script first (optional)", picker(["script"], false, () => a.pre ? [a.pre] : [], v => { a.pre = v[0] || ""; onActs(); }), "For example a script that sets the volume."));
      }
    }
    if (a.kind === "music") {
      f.push(actField(a.mode === "artist" && a.viaOn ? "Player that will be playing" : "Which player?", picker(["media_player"], false, () => a.player ? [a.player] : [], v => { a.player = v[0] || ""; onActs(); })));
      if (a.mode !== "artist") f.push(actField("Shuffle", actSel([["on", "Turn shuffle on"], ["off", "Turn shuffle off"], ["keep", "Leave it as it is"]], a.shuffle, v => { a.shuffle = v; onActs(); })));
      if (a.mode !== "artist") f.push(actField("What to play (optional)", el("input", {value: a.media || "", placeholder: "e.g. spotify:playlist:37i9dQZF1DXcBWIGoYBM5M, leave empty to just resume", oninput: ev => { a.media = ev.target.value.trim(); onActs(); }}),
        "Leave this empty to shuffle and play whatever the player last had. Paste a playlist, album or track link or ID to start that instead."));
      if (a.mode !== "artist" && a.media) f.push(actField("It is a", actSel([["playlist", "Playlist"], ["album", "Album"], ["music", "Track"], ["artist", "Artist"]], a.mtype || "playlist", v => { a.mtype = v; onActs(); })));
    } else if (a.kind === "power") {
      f.push(actField("What?", picker(null, true, () => a.ents || [], v => { a.ents = v; onActs(); })));
      f.push(actField("Do", actSel([["turn_on", "Turn on"], ["turn_off", "Turn off"], ["toggle", "Toggle"]], a.op, v => { a.op = v; onActs(); })));
    } else if (a.kind === "clear") {
      f.push(actField("Which text helper?", picker(["input_text", "text"], true, () => a.ents || [], v => { a.ents = v; onActs(); }), "It is set back to empty, so the box is blank and ready to type in again. Put it after it talks."));
    } else if (a.kind === "run") {
      f.push(actField("Which ones?", picker(["script", "scene", "automation"], true, () => a.ents || [], v => { a.ents = v; onActs(); }), "Scenes are turned on, scripts are started and automations are triggered."));
    } else {
      const t = el("textarea", {style: "min-height:110px;font-family:monospace", placeholder: "action: light.turn_on\ntarget:\n  entity_id: light.living_room\ndata:\n  brightness_pct: 40"}); t.value = a.yaml || "";
      t.oninput = () => { a.yaml = t.value; onActs(); };
      f.push(actField("Home Assistant action (YAML)", t, "Any action you could put in a script. It can be several steps, each starting with a dash."));
    }
    f.push(actField("When", actSel(actWhenOpts, a.when, v => { a.when = v; drawActs(); onActs(); })));
    if (a.kind === "music" && a.when === "before") {
      const cb = el("input", {type: "checkbox"}); cb.checked = !!a.announce; cb.onchange = () => { a.announce = cb.checked; drawActs(); onActs(); };
      f.push(el("label", {class: "check", style: "margin-top:10px"}, cb, " Let the announcement say what is playing ", el("small", {}, "The music starts first, the AI reads the song, the music pauses while it talks, then carries on")));
      if (a.announce) f.push(actField("Seconds to wait for the song to show up", el("input", {type: "number", min: 1, max: 30, value: a.wait || 6, oninput: ev => { a.wait = Math.max(1, Math.min(30, +ev.target.value || 6)); onActs(); }})));
    }
    return el("div", {class: "li", style: "display:block;margin-top:10px"}, el("div", {class: "row", style: "justify-content:space-between"}, el("b", {}, (i + 1) + ". " + names[a.kind]),
      el("button", {type: "button", class: "btn sm quiet", "aria-label": "Remove this action", onclick: () => { ACTS.splice(i, 1); drawActs(); onActs(); }}, "✕ Remove")), ...f);
  }));
}
$$("[data-addact]").forEach(b => b.onclick = () => { ACTS.push(newAct(b.dataset.addact)); drawActs(); onActs(); });
/* the YAML steps for one action (indented for the top level of `sequence`) */
function actSteps(a) {
  const tgt = ids => "    target:\n      entity_id:" + (ids.length === 1 ? " " + ids[0] + "\n" : "\n" + ids.map(x => "        - " + x).join("\n") + "\n");
  const ents = (a.ents || []).filter(validEnt);
  if (a.kind === "music") {
    if (!validEnt(a.player)) return "";
    let y = "";
    if (a.mode === "artist") {
      const src = a.artistFrom === "typed" ? JSON.stringify(String(a.artist || "")) : validEnt(a.artistEnt) ? `"{{ states('${a.artistEnt}') }}"` : "\"\"";
      y += `  - alias: Pick the artist\n    variables:\n      artist: ${src}\n`;
      if (a.viaOn && validEnt(a.viaEnt)) return y + `  - alias: Hand the artist to my automation\n    action: input_text.set_value\n` + tgt([a.viaEnt]) + `    data:\n      value: "{{ artist }}"\n`;
      if (validEnt(a.pre) && /^script\./.test(a.pre)) y += `  - alias: Run my script first\n    action: ${a.pre}\n`;
      const phrase = String(a.phrase || "Shuffle {artist} radio on spotify").replace(/\{artist\}/g, "{{ artist }}");
      return y + `  - alias: Shuffle the artist\n    action: media_player.play_media\n` + tgt([a.player]) + `    data:\n      media:\n        media_content_id: ${JSON.stringify(phrase)}\n        media_content_type: ${JSON.stringify(a.ctype || "SPOTIFY")}\n`;
    }
    if (a.shuffle === "on" || a.shuffle === "off") y += `  - alias: Music shuffle ${a.shuffle}\n    continue_on_error: true\n    action: media_player.shuffle_set\n` + tgt([a.player]) + `    data:\n      shuffle: ${a.shuffle === "on"}\n`;
    y += a.media ? `  - alias: Music start playing\n    action: media_player.play_media\n` + tgt([a.player]) + `    data:\n      media_content_id: ${JSON.stringify(a.media)}\n      media_content_type: ${JSON.stringify(a.mtype || "playlist")}\n`
      : `  - alias: Music play\n    action: media_player.media_play\n` + tgt([a.player]);
    return y;
  }
  if (a.kind === "power") return ents.length ? `  - alias: ${a.op === "turn_off" ? "Turn off" : a.op === "toggle" ? "Toggle" : "Turn on"}\n    action: homeassistant.${["turn_on", "turn_off", "toggle"].includes(a.op) ? a.op : "turn_on"}\n` + tgt(ents) : "";
  if (a.kind === "clear") {
    let y = ""; const by = {};
    ents.forEach(e => { (by[e.split(".")[0]] = by[e.split(".")[0]] || []).push(e) });
    Object.entries(by).forEach(([d, l]) => { y += `  - alias: Clear the text helper\n    action: ${d === "text" ? "text.set_value" : "input_text.set_value"}\n` + tgt(l) + `    data:\n      value: ""\n`; });
    return y;
  }
  if (a.kind === "run") {
    let y = ""; const by = {};
    ents.forEach(e => { (by[e.split(".")[0]] = by[e.split(".")[0]] || []).push(e) });
    Object.entries(by).forEach(([d, l]) => { y += `  - alias: ${d === "scene" ? "Turn on scene" : d === "script" ? "Start script" : d === "automation" ? "Trigger automation" : "Turn on"}\n    action: ${d === "scene" ? "scene.turn_on" : d === "script" ? "script.turn_on" : d === "automation" ? "automation.trigger" : "homeassistant.turn_on"}\n` + tgt(l) });
    return y;
  }
  const t = String(a.yaml || "").replace(/\s+$/, "").replace(/^\n+/, "");
  if (!t.trim()) return "";
  return /^\s*-\s/.test(t) ? ind(t, 2) + "\n" : "  - alias: Custom action\n" + ind(t, 4) + "\n";
}

/* ---------- editor: script text ---------- */
function makeYaml(s0, o) {
  if (s0.raw != null) return s0.raw;  /* a pasted script is pushed exactly as written */
  o = o || {}; const s = o.silent ? Object.assign({}, s0, {outs: [], json: false, pause: false, cardSw: ""}) : s0;
  const chosen = s.src.map(id => usable().find(x => x.id === id)).filter(Boolean), n = JSON.stringify(s.name || "Announcement"), A = O.speaker || "media_player.SET_ME", players = O.music_players || [], flag = O.talking_flag,
    sp_on = s.outs.includes("tts") && !!O.tts_entity && !!O.speaker, al = (O.alexa_targets || []).filter(a => s.outs.includes("a:" + a)), nt = (O.notify_targets || []).filter(a => s.outs.includes("n:" + a)), speak = sp_on || al.length > 0;
  s.json = s.json || nt.length > 0;
  const F = annFields(s0), tx = s0.txt && s0.txt.on && s0.raw == null && !o.silent ? s0.txt : null;  /* tests without sound never write the file */
  const cs = String(s.cardSw || "").trim(), cardOn = /^input_boolean\.[a-z0-9_]+$/.test(cs);
  const cardStep = alias => `  - alias: ${alias}\n    action: input_boolean.turn_on\n    target:\n      entity_id: ${cs}\n`;
  let y = "alias: " + n + "\ndescription: " + ASK + "\nsequence:\n  - variables:\n      current_time: '{{ now().strftime(''%A, %B %-d %Y %-I:%M %p %Z'') }}'\n";
  const acts = (s0.acts || []).filter(a => a && a.kind), aAfter = acts.filter(a => a.when === "after"), mus = acts.find(a => a.kind === "music" && a.when !== "after" && a.announce && validEnt(a.player));
  const musPause = !!mus && speak && !(s.pause && players.length && players[0] === mus.player);  /* this player is not already paused by the Pause music box */
  acts.filter(a => a.when !== "after").forEach(a => {
    if (a === mus) {
      if (o.silent) { y += "  - variables:\n      now_playing: Example Song by Example Artist (this is a test so nothing is played)\n"; return; }
      y += actSteps(a) + `  - delay:\n      seconds: ${Math.max(1, Math.min(30, +a.wait || 6))}\n  - alias: Read what is playing\n    variables:\n      now_playing: |-\n`
        + ind("{% set t = state_attr('" + a.player + "', 'media_title') %}\n{% set ar = state_attr('" + a.player + "', 'media_artist') %}\n{{ (t ~ (' by ' ~ ar if ar else '')) if t else (('a shuffle of ' ~ artist) if artist is defined and artist else '') }}", 8) + "\n";
    } else if (!o.silent) y += actSteps(a);
  });
  chosen.forEach(c => { y += genPre(c) });
  if (chosen.length) y += "  - alias: Load data sources\n    variables:\n" + chosen.map(c => { const b = body(c).trim(); return b ? `      src_${c.id}: |-\n` + ind(b, 8) : `      src_${c.id}: ""` }).join("\n") + "\n";
  const task = r => {
    const L = ["Current time: {{ current_time }}. Use this to understand what 'tonight', 'this morning', 'Friday' etc. mean."];
    chosen.forEach(c => L.push(c.label.toUpperCase() + ":\n{{ src_" + c.id + " }}"));
    if (mus) L.push("NOW PLAYING (music that just started and carries on right after your announcement): {{ now_playing }}\nIf that names a song or artist, say what is about to play as part of the announcement. If it is empty, do not mention music.");
    L.push("YOUR TASK: " + (s.task || "Give a short, useful rundown of the information above."));
    L.push("STYLE" + (F ? " (for the spoken part)" : "") + ": " + r + "\nNo markdown, bullet points, quotation marks or emojis. Keep it under " + s.len + " characters. One continuous flowing monologue that sounds natural read aloud by text-to-speech.");
    if (F) L.push("Output ONLY a JSON object, no code fences, no other text, with exactly these keys:\n" + F.fields.map(f => JSON.stringify(f.key) + ": " + (f.key === F.say
      ? "the full spoken announcement. Follow YOUR TASK and STYLE above for this one" + (f.hint ? " (" + f.hint + ")" : "") + "."
      : (f.hint || "short text") + ". Short plain text for a dashboard card, no markdown.")).join("\n") + (nt.length ? '\n"notification": one short sentence banner under 100 characters.' : ""));
    else if (s.json) L.push('Output ONLY a JSON object, no code fences, no other text, exactly like this:\n{"speech": "the full monologue", "notification": "one short sentence banner under 100 characters"}');
    return "- action: ai_task.generate_data\n  data:\n    task_name: " + n + "\n    entity_id: " + (s.ai || O.ai_task_entity || "ai_task.SET_ME") + "\n    instructions: |-\n" + ind(L.join("\n\n"), 6) + "\n  response_variable: announcement";
  };
  const styleFor = k => s.pers[k] ?? s.pers[DEF] ?? DEF_STYLE;
  if (cardOn && s.cardWhen === "start") y += cardStep("Show dashboard card early");
  if (s.usePers) {  /* one AI step: the dropdown only picks which voice goes into it. Anything unknown gets Default */
    const styles = Object.assign({}, s.pers, {[DEF]: styleFor(DEF)});
    y += "  - alias: Pick the personality\n    variables:\n      voice: |-\n" + ind("{% set styles = " + JSON.stringify(styles) + " %}\n{{ styles.get(states('" + O.personality_select + "'), styles[" + JSON.stringify(DEF) + "]) }}", 8) + "\n";
    y += ind(task("{{ voice }}"), 2) + "\n";
  } else y += ind(task(styleFor(s.one)), 2) + "\n";
  if (F) {  /* the answer is a JSON object: read it safely (code fences stripped), keep only the fields, speak the one picked */
    const item = F.fields.map(f => `'${f.key}': ((ann_json.get('${f.key}') or '') | string | trim)`).join(", ");
    y += "  - alias: Read the answer\n    variables:\n      ann_json: |-\n" + ind("{% set raw = announcement.data %}\n{% set d = (raw | string | replace('```json', '') | replace('```', '') | trim | from_json(default={})) if raw is string else raw %}\n{{ d if d is mapping else {} }}", 8) + "\n";
    y += "  - variables:\n      ann_fields: |-\n" + ind("{{ {" + item + "} }}", 8) + "\n      speech: |-\n" + ind(`{{ ann_fields.get('${F.say}', '') or ann_json.get('speech', '') or '' }}`, 8) + "\n";
    y += "  - alias: Stop if the AI answer was not usable\n    if:\n      - condition: template\n        value_template: \"{{ speech | length == 0 }}\"\n    then:\n"
      + (cardOn && s.cardWhen === "start" ? `      - action: input_boolean.turn_off\n        target:\n          entity_id: ${cs}\n` : "") + "      - stop: The AI answer was not usable JSON\n";
  } else {
    if (s.json) {  /* the AI was asked for JSON. If it comes back cut off or with a raw line break in it, from_json fails and the whole run used to crash: read what it can, else take the text out by hand */
      y += "  - alias: Read the answer\n    variables:\n      ann_raw: |-\n" + ind("{{ announcement.data | string | replace('```json', '') | replace('```', '') | trim }}", 8)
        + "\n      ann_json: |-\n" + ind("{% set d = ann_raw | from_json(default={}) %}{{ d if d is mapping else {} }}", 8)
        + "\n      speech: |-\n" + ind("{% if ann_json.get('speech') %}{{ ann_json.get('speech') }}{% else %}{{ ann_raw | regex_replace('^\\s*\\{\\s*\"speech\"\\s*:\\s*\"', '') | regex_replace('\"\\s*,\\s*\"notification\"[\\s\\S]*$', '') | regex_replace('\"?\\s*\\}?\\s*$', '') | replace('\\\\\"', '\"') }}{% endif %}", 8) + "\n";
    } else y += `  - variables:\n      speech: '{{ announcement.data }}'\n`;
  }
  /* The AI answer is in hand by now. The music is only paused or turned down right before the speech, so there is no silent wait. */
  if (speak && flag) y += `  - action: input_boolean.turn_on\n    target:\n      entity_id: ${flag}\n`;
  if (sp_on) y += `  - delay:\n      seconds: 3\n`;
  if (tx) y += "  - alias: Save announcement " + (F ? "fields" : "text") + "\n    action: mqtt.publish\n    data:\n      topic: " + JSON.stringify(txtTopicOf(tx, s0.name || "Announcement")) + "\n      payload: '" + (F ? "{{ ann_fields | tojson }}" : "{{ speech }}") + "'\n";
  if (cardOn && s.cardWhen !== "start") y += cardStep("Show dashboard card");
  /* remember first, so music that was already paused is not started again at the end */
  const pausing = speak && s.pause && !s.lower && players.length;
  /* turning down instead: each player, but never the speaker that does the talking */
  const low = Math.max(0, Math.min(1, +(s.lowTo ?? 0.15))), ducks = speak && s.lower ? [...new Set((s.lowPlayers || []).length ? s.lowPlayers : [...(s.pause ? players : []), ...(mus ? [mus.player] : [])])].filter(p => p !== A || !sp_on) : [];
  if (pausing) y += `  - alias: Remember if music was playing\n    variables:\n      was_playing: "{{ is_state('${players[0]}', 'playing') }}"\n`;
  if (pausing) y += "  - alias: Pause music if playing\n    if:\n      - condition: state\n        entity_id:\n" + players.map(p => "          - " + p).join("\n") + "\n        state: playing\n        match: any\n    then:\n      - action: media_player.media_pause\n        continue_on_error: true\n        target:\n          entity_id: " + players[0] + "\n";
  if (musPause && !s.lower) y += `  - alias: Pause the music while it talks\n    action: media_player.media_pause\n    target:\n      entity_id: ${mus.player}\n`;
  ducks.forEach((p, i) => {
    y += `  - alias: Remember music volume ${i + 1}\n    variables:\n      music_vol_${i}: "{{ (state_attr('${p}', 'volume_level') | float(-1)) if is_state('${p}', 'playing') else -1 }}"\n`
      + `  - alias: Turn music down if playing ${i + 1}\n    if:\n      - condition: template\n        value_template: "{{ music_vol_${i} | float(-1) > ${low} }}"\n    then:\n      - alias: Lower music volume\n        action: media_player.volume_set\n        continue_on_error: true\n        target:\n          entity_id: ${p}\n        data:\n          volume_level: ${low}\n`;
  });
  if (sp_on) y += `  - action: media_player.volume_set\n    target:\n      entity_id: ${A}\n    data:\n      volume_level: ${s.vol}\n`;
  if (speak) y += "  - variables:\n      deliver_t: \"{{ now().timestamp() }}\"\n";
  y += "  - alias: Deliver\n    parallel:\n";
  if (sp_on) y += `      - action: tts.speak\n        target:\n          entity_id: ${O.tts_entity}\n        data:\n          message: '{{ speech }}'\n          media_player_entity_id: ${A}\n`;
  if (al.length) y += "      - action: notify.alexa_media\n        data:\n          target:\n" + al.map(a => "            - " + a).join("\n") + "\n          message: '{{ speech }}'\n          data:\n            type: tts\n";
  const isSvc = id => { const e = ENT.find(x => x.id === id); return e ? !!e.svc : /^notify\.mobile_app_/.test(id) };
  const ne = nt.filter(i => !isSvc(i)), ns = nt.filter(isSvc), msg = "          title: " + n + "\n          message: " + ((F || s.json) ? "\"{{ ann_json.get('notification', '') or speech[:100] }}\"" : "'{{ announcement.data }}'") + "\n";
  /* "Send the whole answer": anything that is not a phone app gets the full text, cut into pieces under Discord's 2000 character limit. */
  const isPhone = id => /^notify\.mobile_app_/.test(id), whole = !!s.nfull;
  const msgFull = "            title: " + n + "\n            message: \"{{ speech[repeat.item:repeat.item + 1900] }}\"\n";
  const rep = body => "      - repeat:\n          for_each: \"{{ range(0, speech | length, 1900) | list }}\"\n          sequence:\n" + body;
  const entL = ids => "            - action: notify.send_message\n              target:\n                entity_id:\n" + ids.map(a => "                  - " + a).join("\n") + "\n              data:\n";
  const neP = whole ? ne.filter(isPhone) : ne, neF = whole ? ne.filter(a => !isPhone(a)) : [], nsP = whole ? ns.filter(isPhone) : ns, nsF = whole ? ns.filter(a => !isPhone(a)) : [];
  if (neP.length) y += "      - action: notify.send_message\n        target:\n          entity_id:\n" + neP.map(a => "            - " + a).join("\n") + "\n        data:\n" + msg;
  if (neF.length) y += rep(entL(neF).replace(/\n$/, "\n") + msgFull.replace(/^ {12}/gm, "                "));
  nsP.forEach(a => { y += "      - action: " + a + "\n        data:\n" + msg });
  nsF.forEach(a => { y += rep("            - action: " + a + "\n              data:\n" + msgFull.replace(/^ {12}/gm, "                ")) });
  if (!sp_on && !al.length && !nt.length) y += "      - delay:\n          seconds: 1\n";
  /* Alexa speakers do not report when they stop talking, so wait out the time the text needs (about 16 characters a second plus 3 seconds of lead), counted from when it was sent. */
  const alexaWait = `  - alias: Wait for Alexa to finish talking\n    delay:\n      seconds: "{{ [((speech | length) / 16 + 3 - (now().timestamp() - deliver_t)) | round(0), 0] | max | int }}"\n`;
  /* Tells the add-on how long the announcement spoke. It keeps sensor.ai_builder_speech_time_last and _total from this event, so no helpers are needed. */
  const reportSpeech = measured => `  - alias: Report how long it spoke\n    event: ai_builder_speech\n    event_data:\n      name: ${n}\n      seconds: "{{ speech_secs }}"\n      characters: "{{ speech | length }}"\n      measured: ${measured ? '"{{ speech_seen }}"' : "false"}\n`;
  if (sp_on) {
    /* Time only the speech. The speaker is "speaking" while it plays the text-to-speech audio (its media is a tts_proxy address), so music on the same speaker is not counted.
       A player that does not report what it is playing falls back to its playing state. */
    const SP = `is_state('${A}', 'playing') and 'tts' in (state_attr('${A}', 'media_content_id') | string)`;
    y += `  - alias: Wait for the speech to start\n    wait_template: "{{ ${SP} }}"\n    timeout:\n      seconds: 20\n    continue_on_timeout: true\n`
      + `  - variables:\n      speech_seen: "{{ wait.completed }}"\n      speech_t0: "{{ now().timestamp() if wait.completed else deliver_t }}"\n`
      + `  - alias: Wait for the speech to finish\n    wait_template: "{{ not (${SP}) if speech_seen else not is_state('${A}', 'playing') }}"\n    timeout:\n      seconds: 120\n    continue_on_timeout: true\n`;
    /* Always report how long it spoke (no helpers needed): measured when the speaker showed the speech, otherwise worked out from the text length. */
    y += `  - variables:\n      speech_secs: "{{ ([now().timestamp() - speech_t0, 3600] | min | round(1)) if speech_seen else ([(speech | length) / 16, 3600] | min | round(1)) }}"\n` + reportSpeech(true)
      + (O.speech_secs ? `  - alias: Save how long it spoke\n    action: input_number.set_value\n    target:\n      entity_id: ${O.speech_secs}\n    data:\n      value: "{{ speech_secs }}"\n` : "")
      + (O.speech_total ? `  - alias: Add to total speaking time\n    action: input_number.set_value\n    target:\n      entity_id: ${O.speech_total}\n    data:\n      value: "{{ (states('${O.speech_total}') | float(0) + speech_secs) | round(1) }}"\n` : "");
    if (al.length) y += alexaWait;
    y += `  - delay:\n      seconds: 2\n`;
  }
  else if (al.length) y += alexaWait + `  - variables:\n      speech_secs: "{{ [(speech | length) / 16, 3600] | min | round(1) }}"\n` + reportSpeech(false) + "  - delay:\n      seconds: 1\n";
  if (speak && flag) y += `  - action: input_boolean.turn_off\n    target:\n      entity_id: ${flag}\n`;
  ducks.forEach((p, i) => {
    y += `  - alias: Turn the music back up ${i + 1}\n    if:\n      - condition: template\n        value_template: "{{ music_vol_${i} | float(-1) > ${low} }}"\n    then:\n      - alias: Restore music volume\n        action: media_player.volume_set\n        continue_on_error: true\n        target:\n          entity_id: ${p}\n        data:\n          volume_level: "{{ music_vol_${i} }}"\n`;
  });
  if (pausing) y += "  - alias: Resume music this announcement paused\n    if:\n      - condition: template\n        value_template: \"{{ was_playing }}\"\n    then:\n      - action: media_player.media_play\n        continue_on_error: true\n        target:\n          entity_id: " + players[0] + "\n";
  if (musPause && !s.lower) y += `  - alias: Carry on with the music\n    action: media_player.media_play\n    target:\n      entity_id: ${mus.player}\n`;
  if (!o.silent) aAfter.forEach(a => { y += actSteps(a) });
  if (cardOn && s.cardOff) {  /* off after the speech is done (and the extra hold), or never if nothing waits and no hold is set */
    const hold = Math.max(0, Math.round(+s.cardHold || 0));
    if (hold > 0) y += `  - alias: Keep dashboard card up\n    delay:\n      seconds: ${hold}\n`;
    if (speak || hold > 0) y += `  - alias: Hide dashboard card\n    action: input_boolean.turn_off\n    target:\n      entity_id: ${cs}\n`;
  }
  return y;
}

/* Read a script made by this tool back into form state. Used for scripts that predate the library. */
function recover(cfg) {
  const s = {name: cfg.alias || "", src: [], outs: [], json: false, pers: {}, usePers: false, one: DEF, len: O.default_length || 1000, task: "", vol: (O.default_volume || 70) / 100, pause: false,
    cardSw: "", cardWhen: "talk", cardOff: true, cardHold: 0};
  const notes = [], acts = [];
  const walk = a => (Array.isArray(a) ? a : [a]).forEach(x => {
    if (!x || typeof x !== "object") return;
    acts.push(x);
    ["sequence", "then", "else", "parallel", "default"].forEach(k => x[k] && walk(x[k]));
    if (x.repeat && x.repeat.sequence) { if (/1900/.test(String(x.repeat.for_each || ""))) s.nfull = true; walk(x.repeat.sequence); }  /* the "whole answer" notification pieces */
    (Array.isArray(x.choose) ? x.choose : []).forEach(c => walk(c.sequence || []));
  });
  walk(cfg.sequence || []);
  const ok = new Set(usable().map(x => x.id)), lost = [];
  acts.forEach(x => { if (x.variables) Object.keys(x.variables).filter(k => k.startsWith("src_")).forEach(k => { const id = k.slice(4); (ok.has(id) ? s.src : lost).push(id) }) });
  if (lost.length) notes.push("These data sources no longer exist in Settings and were dropped: " + lost.join(", ") + ".");
  const lowStep = acts.find(x => x.alias === "Lower music volume");
  s.lower = !!lowStep; s.pause = s.lower || acts.some(x => x.alias === "Pause music if playing");
  if (lowStep) {
    s.lowTo = +(lowStep.data || {}).volume_level;
    s.lowPlayers = acts.filter(x => x.alias === "Lower music volume").flatMap(x => [].concat((x.target || {}).entity_id || []));
  }
  acts.forEach(x => {
    const a = x.action || "", d = x.data || {};
    if (a === "media_player.volume_set" && d.volume_level != null && !/^(Lower|Restore) music volume$/.test(x.alias || "")) s.vol = +d.volume_level;
    if (a === "tts.speak") s.outs.push("tts");
    if (a === "notify.alexa_media") [].concat(d.target || []).forEach(t => s.outs.push("a:" + t));
    if (a === "notify.send_message") [].concat((x.target || {}).entity_id || []).forEach(t => s.outs.push("n:" + t));
    else if (a.startsWith("notify.") && a !== "notify.alexa_media") s.outs.push("n:" + a);
  });
  const entOf = x => [].concat((x.target || {}).entity_id || (x.data || {}).entity_id || [])[0] || "";
  const secs = d => typeof d === "number" ? d : typeof d === "string" ? (d.split(":").reduce((a, v) => a * 60 + (+v || 0), 0)) : d ? (+d.hours || 0) * 3600 + (+d.minutes || 0) * 60 + (+d.seconds || 0) : 0;
  const showA = acts.find(x => /^Show dashboard card/.test(x.alias || "") && x.action === "input_boolean.turn_on");
  if (showA) {
    s.cardSw = entOf(showA); s.cardWhen = /early$/.test(showA.alias) ? "start" : "talk";
    s.cardOff = acts.some(x => x.alias === "Hide dashboard card");
    const hold = acts.find(x => x.alias === "Keep dashboard card up"); s.cardHold = hold ? secs(hold.delay) : 0;
  } else {  /* a hand-written script: an input_boolean it turns on that is not the talking flag is most likely the card switch */
    const on = acts.find(x => x.action === "input_boolean.turn_on" && entOf(x) && entOf(x) !== O.talking_flag);
    if (on) {
      s.cardSw = entOf(on); s.cardWhen = "talk"; s.cardOff = acts.some(x => x.action === "input_boolean.turn_off" && entOf(x) === s.cardSw); s.cardHold = 0;
      notes.push("Found " + s.cardSw + " being turned on, so it is filled in as the dashboard card switch" + (s.cardOff ? "." : ", and it is left on afterwards like your script does."));
    }
  }
  const ai = acts.filter(x => x.action === "ai_task.generate_data");
  const text = ai.length ? String((ai[0].data || {}).instructions || "") : "";
  const m = text.match(/YOUR TASK: ([\s\S]*?)\n\nSTYLE[^:\n]*: /);
  if (m) s.task = m[1].trim();
  else if (text) { s.task = text.trim(); s.pers = {[DEF]: "Follow the voice and tone given in the task."}; s.one = DEF; notes.push("Your own prompt was kept word for word as the instructions, and the style line only points back to it."); }
  const l = text.match(/under (\d+) characters/); if (l) s.len = +l[1];
  s.json = text.includes("Output ONLY a JSON object");
  const styleOf = t => { const z = String(t || "").match(/STYLE[^:\n]*: ([\s\S]*?)\nNo markdown/); return z ? z[1] : null };
  const ps = acts.find(x => Array.isArray(x.choose) && x.choose.some(c => JSON.stringify(c).includes("ai_task.generate_data")));
  if (ps && O.personality_select) {
    s.usePers = true;
    const known = new Set(persList().map(p => p.name)), gone = [];
    ps.choose.forEach(c => {
      const cond = (c.conditions || [])[0] || {}, a = (c.sequence || []).find(z => z.action === "ai_task.generate_data");
      if (cond.state && a) { const sy = styleOf((a.data || {}).instructions); if (sy != null) s.pers[cond.state] = sy; if (!known.has(cond.state)) gone.push(cond.state); }
    });
    if (gone.length) notes.push("These personalities are in the script but not in your list anymore, so they were dropped: " + gone.join(", ") + ".");
  } else if (O.personality_select && /\{% set styles = /.test(String((acts.map(x => (x.variables || {}).voice).find(Boolean)) || ""))) {
    let styles = {};  /* one AI step with the personalities listed in the voice variable */
    try { styles = JSON.parse(String(acts.map(x => (x.variables || {}).voice).find(Boolean)).match(/\{% set styles = ([\s\S]*?) %\}\n/)[1]); } catch (e) { notes.push("The personalities in the script could not be read, so your list from Settings is used."); }
    s.usePers = true; Object.assign(s.pers, styles);
  } else if (text) {
    const sy = styleOf(text), hit = persList().find(p => p.style === sy);
    if (hit) s.one = hit.name; else if (sy != null) { s.pers = {[DEF]: sy}; s.one = DEF; notes.push("It used a custom personality style, which is now filed under " + DEF + "."); }
  }
  if (!m && text) s.usePers = false;
  s.outs = [...new Set(s.outs)];
  return {state: s, notes};
}

/* ---------- editor: open / dirty / save ---------- */
function markDirty() { dirty = true; paintState(); }
function paintState() {
  const p = $("#estate");
  if (dirty) { p.className = "pill acc"; p.textContent = cur.pushed ? "Changed since last push" : "Unsaved changes"; }
  else if (cur.pushed) { p.className = "pill ok"; p.textContent = "In Home Assistant"; }
  else if (cur.saved) { p.className = "pill warn"; p.textContent = "Saved draft"; }
  else { p.className = "pill plain"; p.textContent = "New"; }
  $("#etitle").textContent = $("#name").value.trim() || "New announcement";
  const id = cur.id || slug($("#name").value);
  $("#idhelp").textContent = cur.id ? "Id: " + cur.id + ". It stays the same if you rename this. With a schedule it is one automation; without one it is script." + cur.id + "."
    : "It will be created with the id " + id + (takenIds().has(id) ? " (a number is added because that name is taken)." : ".");
  $("#presetwrap").hidden = !cur.isNew || rawMode;
}
function openEditor(state, c, note) {
  cur = Object.assign({id: null, isNew: true, pushed: false, saved: false}, c);
  CUR_SRC = new Set(state.src || []);
  if (editorReady) build();  /* redraw the data source boxes now that we know which item is open, so its own "just this one" sources get a box and stay ticked */
  if (cur.id && cur.saved !== false && (state.src || []).length) claimOneSources(cur.id, state.src).then(ch => { if (ch && cur) build(); });  /* heals a source an older version left unowned */
  IMPORT = {original: state.original || "", replaces: state.replaces || "", done: !!state.replacedDone};
  $("#msg").textContent = ""; $("#tres").replaceChildren(); $("#pnote").textContent = "";
  const lg = $("#elegacy"); lg.hidden = !note; if (note) lg.firstElementChild.textContent = note;
  lg.querySelectorAll(".origbtn").forEach(b => b.remove());
  if (note && IMPORT.original && state.raw == null) {  /* converted from an import: one tap goes back to the original, kept exactly as written */
    const b = el("button", {class: "btn sm origbtn", style: "margin-top:8px"}, "Use my original instead");
    confirmTap(b, "Tap again: keep it exactly as written", () => {
      setRaw(true); $("#rawyaml").value = IMPORT.original; const a = getAlias(IMPORT.original); if (a) $("#name").value = a;
      IMPORT.replaces = ""; gen(); markDirty(); lg.firstElementChild.textContent = "Switched back to your original, kept exactly as written."; b.remove();
    });
    lg.append(b);
  }
  applyState(state); dirty = false; paintState(); showView("edit");
}
const blankState = () => ({name: "My announcement", src: usable().filter(x => x.type === "household").map(x => x.id),
  outs: $$("[data-o]").map(c => c.dataset.o).filter(o => !o.startsWith("n:")), task: "", len: O.default_length || 1000, vol: (O.default_volume || 70) / 100, pause: true,
  usePers: !!O.personality_select, followPers: true, one: DEF, pers: Object.fromEntries(persList().map(p => [p.name, p.style])),
  cardSw: "", cardWhen: "talk", cardOff: true, cardHold: 0, acts: [], auto: defAuto()});
function openNew(over) { openEditor(Object.assign(blankState(), over || {}), {isNew: true}); }
function openItem(it) {
  const s = Object.assign(blankState(), it.state || {}, {name: (it.state || {}).name || it.name});
  if (!it.state || it.state.followPers === undefined) delete s.followPers;  // older item: follow only if its wording matches Settings
  openEditor(s, {id: it.id, isNew: false, pushed: !!(it.pushed_at || it.in_ha), saved: true});
}
async function openFound(f, msgEl) {
  msgEl.textContent = "Loading...";
  const r = await ann("script?id=" + encodeURIComponent(f.id));
  if (!r.ok) { msgEl.textContent = r.error; return; }
  msgEl.textContent = "";
  const {state, notes} = recover(r.config);
  const fs0 = Object.assign(blankState(), state); if (state.followPers === undefined) delete fs0.followPers;
  openEditor(fs0, {id: f.id, isNew: false, pushed: true, saved: false},
    "Opened from Home Assistant. Pushing rebuilds the script from this form, so anything you changed by hand in the script will be replaced." + (notes.length ? " " + notes.join(" ") : ""));
}

function say(text, cls) { const m = $("#msg"); m.className = "msg " + (cls || ""); m.textContent = text; }
async function persist(push) {
  const s = st();
  if (s.txt && s.txt.on && !s.txt.file) { s.txt.file = txtFileOf(s.txt, s.name); $("#txt-file").value = s.txt.file; }  /* fixed from now on, so a rename keeps the same file and sensor */
  if (push) { const bad = autoProblem(s); if (bad) { say(bad, "bad"); return; } }
  if (!cur.id) cur.id = uniqueId(slug(s.name));
  const btns = [$("#save"), $("#push")]; btns.forEach(b => b.disabled = true);
  say(push ? "Pushing to Home Assistant..." : "Saving...");
  let r;
  if (IMPORT.original && s.raw == null) Object.assign(s, {original: IMPORT.original, replaces: IMPORT.replaces || "", replacedDone: IMPORT.done});
  if (push) r = await ann("push", {id: cur.id, yaml: makeYaml(s), auto_yaml: makeAuto(s, cur.id), state: s, new: cur.isNew && !cur.pushed,
    replace_auto: IMPORT.replaces && !IMPORT.done && s.raw == null ? IMPORT.replaces : "", match_id: MATCH.checked()});
  else r = await ann("library/save", {id: cur.id, name: s.name, state: s, match_id: MATCH.checked()});
  btns.forEach(b => b.disabled = false);
  if (!(r.ok)) { say(r.detail || r.error || "That failed.", "bad"); if (!cur.saved && !cur.pushed && !cur.fixedId) cur.id = null; paintState(); return; }
  cur.saved = true; cur.isNew = false; if (push) cur.pushed = true; dirty = false; paintState(); notifyChanged("ann");
  if (await claimOneSources(cur.id)) build();  /* waited for, so leaving the page right after saving cannot lose them */
  if (push && r.replaced) IMPORT.done = true;
  const am = push ? (s.auto.on ? " It runs " + autoSummary(s.auto) + "." : r.auto === "removed" ? " The old schedule was removed." : "") : "";
  say(push ? "Done. " + r.entity + " is up to date in Home Assistant." + (r.note ? " " + r.note : "") + am + (r.replaced ? " Your old automation " + r.replaced + (r.replaced_how === "removed" ? " was removed (a copy is kept)" : " was turned off") + " so it doesn't run twice." : "") : "Saved. Home Assistant still has the previous version." + (cur.pushed ? " Push to update it." : ""), "ok");
  if (r.id_note) say($("#msg").textContent + " " + r.id_note, "ok");
  if (r.name_warning) say($("#msg").textContent + " " + r.name_warning, "bad");
}
const MATCH = matchIdBox(); $("#idhelp").after(MATCH.row);
$("#save").onclick = () => persist(false);
$("#push").onclick = () => persist(true);

let armedBack = null;
$("#back").onclick = () => {
  const b = $("#back");
  if (dirty && !armedBack) {
    b.textContent = "Leave without saving?"; b.classList.add("danger");
    armedBack = setTimeout(() => { armedBack = null; b.textContent = "← All announcements"; b.classList.remove("danger") }, 3500); return;
  }
  clearTimeout(armedBack); armedBack = null; b.textContent = "← All announcements"; b.classList.remove("danger");
  dirty = false; showView("lib"); loadLib();
};
$("#newann").onclick = () => openNew();
$("#gohelp").onclick = () => { showView("help"); $("#tabs").hidden = true; HEL.back = true; drawHelper(); };  /* the helper hands its text back to this editor */

function foldUpdate(s) {
  if (!window.foldSum) return;
  const nm = {music: "music", power: "on/off", run: "scene/script", clear: "clear helper", custom: "custom"};
  foldSum("actcard", s.acts && s.acts.length ? s.acts.length + (s.acts.length === 1 ? " action: " : " actions: ") + [...new Set(s.acts.map(a => nm[a.kind] || a.kind))].join(", ") : "None");
  foldSum("cardcard", s.cardSw ? "On" : "Off");
  foldSum("txtcard", $("#txt-on") && $("#txt-on").checked ? "On" : "Off");
  let au = "Off"; try { au = s.auto && s.auto.on ? (autoSummary(s.auto) || "On") : "Off"; } catch (e) { au = s.auto && s.auto.on ? "On" : "Off"; }
  foldSum("autocard", au);
}
function gen() {
  const s = st(); try { foldUpdate(s); } catch (e) { /* summary only */ } $("#out").textContent = makeYaml(s);
  $("#autoopts").hidden = !s.auto.on;
  $("#autoout").textContent = makeAuto(s, cur.id || slug(s.name)) || (s.auto.on ? "Set a repeat time, a time of day or an entity to watch to see the schedule." : "No schedule. Turn on \"Run on a schedule\" to make one.");
  if (rawMode) { paintState(); return; }
  $("#onewrap").hidden = s.usePers; $("#volv").textContent = Math.round(s.vol * 100);
  $("#cardopts").hidden = !s.cardSw;
  const talks = s.outs.some(o => o === "tts" || o.startsWith("a:"));
  $("#cardhelp").textContent = s.cardOff ? (talks || s.cardHold > 0 ? "It turns off after the announcement has finished playing" + (s.cardHold > 0 ? ", plus " + s.cardHold + " seconds." : ".")
    : "Nothing here speaks, so it has no finish to wait for. Add extra seconds to have it turn off by itself, or leave it on.") : "It stays on after the announcement. Turn it off from your dashboard or another automation.";
  paintState();
}
document.addEventListener("input", e => {
  if (!e.target.closest("#v-edit")) return;
  if (rawMode) {
    if (e.target.id === "name") $("#rawyaml").value = setAlias($("#rawyaml").value, e.target.value);
    else if (e.target.id === "rawyaml") { const a = getAlias(e.target.value); if (a) $("#name").value = a; }
  }
  gen(); markDirty();
});
document.addEventListener("change", e => { if (e.target.closest("#v-edit")) { gen(); markDirty(); } });

$("#run").onclick = async () => {
  if (!cur.id) { say("Push it to Home Assistant first.", "warn"); return; }
  say("Starting...");
  const r = await ann("run", {id: cur.id}); say(r.ok ? "Started it." : (r.detail || r.error), r.ok ? "ok" : "bad");
};
$("#copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("#out").textContent); say("Copied.", "ok"); }
  catch (e) { $("#out").closest("details").open = true; const r = document.createRange(); r.selectNodeContents($("#out")); getSelection().removeAllRanges(); getSelection().addRange(r); say("Selected. Press copy on your device."); }
};

/* ---------- test run ---------- */
const pre = t => el("pre", {}, t == null ? "" : String(t));
function showTest(r) {
  const b = $("#tres"); b.replaceChildren();
  if (r.status === "running") { b.append(el("p", {class: "dim small"}, el("span", {class: "spin"}), "Running. With sound this can take a couple of minutes.")); return; }
  if (r.status === "error") { b.append(el("div", {class: "note bad"}, el("div", {}, el("b", {}, "Test failed"), pre(r.error)))); return; }
  if (r.speech != null) b.append(el("b", {}, "What it said"), pre(r.speech));
  if (r.fields && typeof r.fields === "object" && Object.keys(r.fields).length) {  /* fields mode: what goes on the card */
    b.append(el("b", {style: "display:block;margin-top:10px"}, "What goes on the card"),
      el("div", {class: "list"}, Object.entries(r.fields).map(([k, v]) => el("div", {class: "li"}, el("div", {class: "t"}, el("b", {}, k), el("small", {}, String(v == null ? "" : v)))))));
  } else if (r.fields === "" || (r.fields && !Object.keys(r.fields).length)) b.append(el("div", {class: "note warn", style: "margin-top:10px"}, el("div", {}, "The AI's answer was not usable JSON, so nothing would be spoken or saved. Try again, or make the field descriptions clearer.")));
  const d = el("details", {open: r.speech == null, style: "margin-top:10px"}, el("summary", {}, "What the AI saw"));
  Object.entries(r.sources || {}).forEach(([k, v]) => d.append(el("p", {class: "dim small", style: "margin-top:8px"}, k.replace("src_", "")), pre(v)));
  b.append(d);
}
async function runTest(mode) {
  const s = st(); if (!s.src.length) { $("#tres").textContent = "Tick at least one data source first."; return; }
  const btns = ["t-data", "t-text", "t-full"].map(i => $("#" + i)); btns.forEach(x => x.disabled = true);
  try {
    const r = await ann("test", {mode, yaml: makeYaml(s, {silent: mode !== "full"})});
    if (r.ok === false || r.error) { $("#tres").textContent = r.error; return; }
    for (let i = 0; i < 200; i++) { const t = await (await fetch("./api/ann/test")).json(); showTest(t); if (t.status !== "running") break; await sleep(2500); }
  } catch (e) { $("#tres").textContent = "Failed: " + e; } finally { btns.forEach(x => x.disabled = false); }
}
askAI($("#askhost"), () => { const s = st(), id = cur.id || slug(s.name); return {section: "announcements", kind: "announcement", name: s.name, ai: s.ai || aiName(),
  content: "THE EDITOR SETTINGS (JSON):\n" + JSON.stringify(s) + "\n\nTHE SCRIPT YAML IT BUILDS:\n" + makeYaml(s) + "\n\nTHE SCHEDULE AUTOMATION YAML (may be empty):\n" + (makeAuto(s, id) || ""),
  yamls: [{label: "Script", text: makeYaml(s)}, {label: "Schedule", text: makeAuto(s, id) || ""}],
  sources: usable().map(x => ({id: x.id, label: x.label, type: x.type}))}; },
  {fix: async items => {
    const before = JSON.parse(JSON.stringify(st())), srcs = usable();
    const r = await api("review/fix", {kind: "announcement", name: before.name, id: cur.id || slug(before.name), ai: before.ai || aiName(), state: before, issues: items.slice(0, 12),
      source_ids: srcs.map(x => x.id), sources: srcs.map(x => ({id: x.id, label: x.label, type: x.type}))});
    if (!r || r.ok === false || r.error) return {ok: false, error: (r && r.error) || "The change failed."};
    if (!r.applied.length) return {ok: false, error: "The AI did not change anything. " + (r.notes || []).map(n => n.note).join(" ")};
    applyState(r.state); gen(); markDirty();
    return {ok: true, applied: r.applied, notes: r.notes, message: "The changes are in the editor. Nothing is saved or pushed yet. Look at the Was / Now list, then Save.", undo: () => { applyState(before); gen(); markDirty(); }};
  }});
aiReview($("#ai-check"), $("#check-res"), () => { const s = st(), id = cur.id || slug(s.name); return {kind: "announcement", name: s.name, id, yaml: makeYaml(s), auto_yaml: makeAuto(s, id) || "", ai: s.ai || aiName(), sources: usable().map(x => ({id: x.id, label: x.label, type: x.type}))}; },
  {state: () => st(), apply: s => { applyState(s); gen(); markDirty(); }, sourceIds: () => usable().map(x => x.id)});
$("#t-data").onclick = () => runTest("data"); $("#t-text").onclick = () => runTest("text"); $("#t-full").onclick = () => runTest("full");

/* ---------- import a pasted script ---------- */
const imsg = (t, c) => { const m = $("#impmsg"); m.className = "msg " + (c || ""); m.textContent = t || ""; };
function fillPick() {
  const sel = $("#imppick"); sel.replaceChildren(el("option", {value: ""}, "Choose a script..."));
  ENT.filter(e => e.id.startsWith("script.")).forEach(e => sel.append(el("option", {value: e.id.slice(7)}, e.name + " (" + e.id + ")")));
}
function fillAutoPick() {
  const sel = $("#impautopick"); sel.replaceChildren(el("option", {value: ""}, "Loading automations..."));
  api("facts/automations").then(r => {
    sel.replaceChildren(el("option", {value: ""}, "Choose an automation..."));
    ((r && r.items) || []).forEach(x => sel.append(el("option", {value: x.id}, x.name + " (" + x.entity + ")")));
    if (!r || !r.ok) sel.replaceChildren(el("option", {value: ""}, "Could not read your automations"));
  });
}
$("#importbtn").onclick = () => { $("#importbox").hidden = false; imsg(""); fillPick(); fillAutoPick(); $("#impyaml").focus(); };
$("#impautogo").onclick = async () => {
  const id = $("#impautopick").value; if (!id) { imsg("Choose an automation first.", "warn"); return; }
  imsg("Loading...");
  const r = await api("facts/automation?id=" + encodeURIComponent(id));
  if (!r.ok) { imsg(r.error, "bad"); return; }
  $("#impyaml").value = r.yaml; $("#impid").value = ""; imsg("Loaded. Press Import: it is converted into an announcement and your automation is replaced when you push.", "ok");
};
$("#impcancel").onclick = () => { $("#importbox").hidden = true; imsg(""); };
$("#imppickgo").onclick = async () => {
  const id = $("#imppick").value; if (!id) { imsg("Choose a script first.", "warn"); return; }
  imsg("Loading...");
  const r = await ann("script?id=" + encodeURIComponent(id));
  if (!r.ok) { imsg(r.error, "bad"); return; }
  $("#impyaml").value = r.yaml; $("#impid").value = id; imsg("Loaded. Press Import to take it over.", "ok");
};
$("#impgo").onclick = async () => {
  const b = $("#impgo"), typed = $("#impid").value.trim();
  if (typed && !cleanId(typed)) { imsg("The script id can only use lowercase letters, numbers and underscores.", "bad"); return; }
  if (($$('[name="impmode"]').find(x => x.checked) || {}).value !== "raw") { await importConvert(b, typed); return; }
  b.disabled = true; imsg("Checking your script...");
  const r = await ann("import", {yaml: $("#impyaml").value});
  b.disabled = false;
  if (!r.ok && r.automation) { imsg(r.error, "warn"); await importConvert(b, typed); return; }
  if (!r.ok) { imsg(r.error || "That failed.", "bad"); return; }
  const id = cleanId(typed) || r.id || uniqueId(slug(r.alias)), takeover = !!(cleanId(typed) || r.id);
  if (LIB.some(x => x.id === id)) { imsg("script." + id + " is already in My announcements. Open it from the list below.", "bad"); return; }
  const inHA = ENT.some(e => e.id === "script." + id);
  $("#importbox").hidden = true; $("#impyaml").value = ""; $("#impid").value = ""; imsg("");
  openEditor(Object.assign(blankState(), {name: r.alias, raw: r.yaml}), {id, isNew: true, pushed: false, saved: false, fixedId: true},
    "Imported. Your script is kept exactly as written. " + (inHA ? "script." + id + " already exists in Home Assistant, so pushing replaces it." : "Pushing creates script." + id + " in Home Assistant.") + (takeover ? "" : " Nothing is in Home Assistant yet."));
  markDirty();
};
/* convert a pasted or loaded script / automation into a normal form announcement */
async function importConvert(b, typed) {
  if (!$("#impyaml").value.trim()) { imsg("Paste your script or automation, or load one, first.", "warn"); return; }
  b.disabled = true; imsg("Reading it and converting. Your AI Task helps with the prompt, so this can take a minute...");
  const r = await convertImport("announcement", $("#impyaml").value);
  b.disabled = false;
  if (!r.ok) { imsg(r.error || "That failed.", "bad"); return; }
  build();  /* show any data sources that were just added */
  const id = cleanId(typed) || cleanId(r.id) || uniqueId(slug(r.name));
  if (LIB.some(x => x.id === id)) { imsg("script." + id + " is already in My announcements. Open it from the list below.", "bad"); return; }
  const inHA = ENT.some(e => e.id === "script." + id);
  await claimOneSources(id);  /* the new data sources belong to this one from this moment, not only after the first save */
  $("#importbox").hidden = true; $("#impyaml").value = ""; $("#impid").value = ""; imsg("");
  openEditor(Object.assign(blankState(), r.state, {original: r.original}), {id, isNew: true, pushed: false, saved: false, fixedId: true},
    convertNote(r, "announcement") + " " + (inHA ? "Pushing replaces script." + id + ", so automations that call it keep working." : "Pushing creates script." + id + "."));
  markDirty();
}
$("#rawcheck").onclick = async () => {
  say("Checking...");
  const r = await ann("import", {yaml: $("#rawyaml").value});
  say(r.ok ? "That is a valid script with " + (r.config.sequence || []).length + " top-level steps." : r.error, r.ok ? "ok" : "bad");
};
confirmTap($("#rawform"), "Tap again to convert", async () => {
  const b0 = $("#rawform"); b0.disabled = true;
  say("Converting. Your AI Task helps with the prompt, so this can take a minute...");
  const yml = $("#rawyaml").value, nm0 = $("#name").value;
  const cv = await convertImport("announcement", yml);
  b0.disabled = false;
  if (cv.ok) {
    build();  /* show any data sources that were just added */
    const keep = {id: cur.id, isNew: cur.isNew, pushed: cur.pushed, saved: cur.saved, fixedId: true};
    openEditor(Object.assign(blankState(), cv.state, {original: cv.original || yml, name: nm0 || cv.state.name}), keep,
      convertNote(cv, "announcement") + " Pushing replaces script." + cur.id + " with the form's version, so automations that call it keep working. Until you push, Use my original instead goes back.");
    markDirty(); say("Converted. Nothing is saved yet: check it, then Save or Save and push.", "ok");
    return;
  }
  if (cv.error && !/ai_task\.generate_data|YAML problem/.test(cv.error)) say(cv.error + " Trying the simple way instead...", "warn");
  const r = await ann("import", {yaml: yml});
  if (!r.ok) { say(r.error, "bad"); return; }
  const {state, notes} = recover(r.config);
  if (!state.task) { say("There is no ai_task.generate_data step in it to put in the form, so it stays as your own script.", "warn"); return; }
  const b = blankState(), nm = $("#name").value;
  const ns0 = Object.assign(b, state, {pers: Object.assign({}, b.pers, state.pers), name: nm}); if (state.followPers === undefined) delete ns0.followPers;
  applyState(ns0);
  markDirty();
  const lg = $("#elegacy"); lg.hidden = false;
  lg.firstElementChild.textContent = "Switched to the form tools. Pushing rebuilds the script from this form, so anything in your script the form does not cover is dropped. Leave without saving to keep your original." + (notes.length ? " " + notes.join(" ") : "");
  say("Switched to the form tools. Nothing is saved yet.", "ok");
});

/* ---------- helper ---------- */
function drawHelper() {
  const v = $("#v-help"); v.replaceChildren();
  const card = (t, sub) => { const c = el("div", {class: "card"}, el("div", {class: "ch"}, el("h2", {}, t), sub ? el("p", {}, sub) : null)); v.append(c); return c; };
  if (HEL.back) v.append(el("div", {class: "row"}, el("button", {class: "btn quiet sm", onclick: () => { HEL.back = false; $("#tabs").hidden = false; showView("edit"); }}, "← Back to the editor")));
  const info = "Using AI Task: " + (aiName() || "none set yet (see Settings)");
  const a = card("Write the instructions for me", "Say it your way. The AI writes clear instructions and picks the data to include.");
  const idea = el("textarea", {value: HEL.idea, placeholder: "e.g. Look at the weather for the week and tell me about it, but only if my work calendar has something on."});
  idea.oninput = () => { HEL.idea = idea.value };
  const wb = el("button", {class: "btn primary", style: "margin-top:10px"}, "Write it"), wr = el("div", {style: "margin-top:12px"});
  wb.onclick = async () => {
    if (!HEL.idea.trim()) { wr.textContent = "Type what you want first."; return; }
    wr.textContent = "Asking your AI Task..."; wb.disabled = true;
    const r = await ann("helper", {mode: "instructions", idea: HEL.idea, ai: aiName(), sources: usable().map(x => ({id: x.id, label: x.label + " (" + x.type + ")"})), calendars: (S.sources || []).filter(x => x.type === "calendar").flatMap(x => x.entities)});
    wb.disabled = false;
    if (!r.ok) { wr.textContent = r.error; return; }
    wr.replaceChildren(); const nm = el("input", {value: r.name || ""}), tk = el("textarea", {value: r.task});
    const labels = usable().filter(x => r.sources.includes(x.id)).map(x => x.label);
    const ub = el("button", {class: "btn good", onclick: () => {
      const s = {name: nm.value || "My announcement", src: r.sources.length ? r.sources : blankState().src, task: tk.value};
      if (HEL.back) { applyState(Object.assign(st(), s)); markDirty(); HEL.back = false; $("#tabs").hidden = false; showView("edit"); }
      else openNew(s);
    }}, HEL.back ? "Use in this announcement" : "Start an announcement with this");
    wr.append(el("label", {class: "l"}, "Script name"), nm, el("label", {class: "l"}, "Instructions (edit if you like)"), tk, el("p", {class: "help"}, "Will tick: " + (labels.join(", ") || "nothing extra")), el("div", {class: "row", style: "margin-top:10px"}, ub));
  };
  a.append(idea, wb, wr, el("p", {class: "help"}, info));
  const b = card("Add something to talk about", "Pick an entity and say what you want from it. The AI finds the right attribute and adds it as a data source.");
  b.append(el("label", {class: "l"}, "Entity"), picker(null, false, () => HEL.entity ? [HEL.entity] : [], x => { HEL.entity = x[0] || "" }), el("label", {class: "l"}, "What do you want from it?"));
  const gt = el("textarea", {placeholder: "e.g. Days left until the concert and where it is", value: HEL.goal, style: "min-height:70px"}); gt.oninput = () => { HEL.goal = gt.value };
  const tb = el("button", {class: "btn primary", style: "margin-top:10px"}, "Check it"), res = el("div", {style: "margin-top:12px"});
  tb.onclick = async () => {
    if (!HEL.entity || !HEL.goal) { res.textContent = "Pick an entity and say what you want."; return; }
    res.textContent = "Asking your AI Task..."; tb.disabled = true;
    const r = await ann("helper", {entity: HEL.entity, goal: HEL.goal, ai: aiName()});
    tb.disabled = false;
    if (!r.ok) { res.textContent = r.error; return; }
    res.replaceChildren(el("p", {}, el("b", {}, r.label), r.attribute ? " (attribute: " + r.attribute + ")" : " (whole entity)"), el("p", {class: "dim small"}, r.note), el("p", {class: "dim small"}, "Preview: " + r.preview));
    const ab = el("button", {class: "btn good", style: "margin-top:8px"}, "Add as data source");
    ab.onclick = async () => { addAiSource(S.sources, "entity", {label: r.label, entity: HEL.entity, attribute: r.attribute}); await saveSettings(); ab.textContent = "Added and saved"; ab.disabled = true; };
    res.append(ab);
  };
  b.append(gt, tb, res);
}

/* ---------- settings ---------- */
const FIELDS = {
  core: [["ai_task_entity", "AI Task", ["ai_task"], 0, "Writes the announcement text"], ["tts_entity", "Text-to-speech engine", ["tts"], 0, "Turns the text into speech"], ["speaker", "Main speaker", ["media_player"], 0, "Where speech plays"], ["household_sensor", "Household sensor", ["sensor"], 0, "Optional. The one sensor about your people (for example Personalized Info). The AI is taught how it is laid out, and Household info reads everyone from it"]],
  more: [["alexa_targets", "Extra Alexa speakers", ["media_player"], 1, "Spoken through the alexa_media integration"], ["music_players", "Music players to pause", ["media_player"], 1, "Paused while it talks, resumed after"], ["talking_flag", "Talking flag", ["input_boolean"], 0, "Optional. Turned on while it talks"], ["speech_secs", "Last speech time", ["input_number"], 0, "Optional. Set to how many seconds the last announcement spent speaking (not music)"], ["speech_total", "Total speech time", ["input_number"], 0, "Optional. Running total of seconds spent speaking"], ["personality_select", "Personality dropdown", ["input_select"], 0, "Optional. The dropdown that picks the personality. Use the buttons under Personalities below to create or update it"]],
  phones: [["notify_targets", "Phone notifications", ["notify"], 1, 'Type or pick. Phones show as "service"']]
};
let PERS_OLD = [], SYNC_NOTE = "";  /* the personalities as last saved, and what the last automatic update said */
const persSig = l => JSON.stringify((l || []).map(p => [p.name, p.style || ""]));
async function saveSettings() {
  S.personalities = persList().map(p => ({name: String(p.name || "").trim(), style: p.style || ""}));
  const r = await ann("settings", S);
  if (r.error) { $("#smsg").className = "msg bad"; $("#smsg").textContent = r.error; return false; }
  S = r; if (!Array.isArray(S.sources)) S.sources = []; build(); setupNote(); drawHelper(); drawSettings();
  SYNC_NOTE = ""; SET_DIRTY = false; notifyChanged("settings");
  if (persSig(persList()) !== persSig(PERS_OLD)) { const old = PERS_OLD; PERS_OLD = persList().map(p => Object.assign({}, p)); SYNC_NOTE = await syncFollowers(old); }
  return true;
}
/* Every announcement that follows the Settings personalities gets the new wording, and the ones already in Home Assistant are pushed again.
   `old` is the list before the change, to tell which announcements were following it. */
async function syncFollowers(old) {
  const d = await ann("library");
  if (!d || d.error) return "Your announcements could not be updated: " + ((d && d.error) || "no answer") + ". Open each one and push it again.";
  const list = persList(), map = persOf(list), oldNames = (old || []).map(p => p.name);
  const gone = oldNames.filter(n => !(n in map)), added = list.map(p => p.name).filter(n => !oldNames.includes(n));
  const renamed = gone.length === 1 && added.length === 1 ? {[gone[0]]: added[0]} : {};  /* one name out, one name in: a rename, so keep who used it */
  let changed = 0, pushed = 0, kept = 0; const bad = [];
  for (const it of d.items || []) {
    const s = it.state;
    if (!s || s.raw != null) continue;
    if (!followOf(s, old)) { kept++; continue; }
    const one = renamed[s.one] || s.one;
    const ns = Object.assign({}, s, {followPers: true, pers: Object.assign({}, map), one: one in map ? one : DEF});
    if (JSON.stringify(ns) === JSON.stringify(s)) continue;
    const sv = await ann("library/save", {id: it.id, name: it.name, state: ns});
    if (sv.error || sv.ok === false) { bad.push(it.name + ": " + (sv.error || "not saved")); continue; }
    changed++;
    if (it.pushed_at) {
      const p = await ann("push", {id: it.id, yaml: makeYaml(Object.assign({src: [], outs: [], pers: {}}, ns)), auto_yaml: makeAuto(Object.assign({}, ns, {name: ns.name || it.name}), it.id), state: ns});
      if (p.ok) pushed++; else bad.push(it.name + ": " + (p.detail || p.error || "not pushed"));
    }
  }
  loadLib();
  return (changed ? "Updated " + changed + " announcement" + (changed === 1 ? "" : "s") + " that follow your personalities" + (pushed ? " (" + pushed + " pushed to Home Assistant)" : "") + ". " : "No announcements needed updating. ") +
    (kept ? kept + " with their own personality wording " + (kept === 1 ? "was" : "were") + " left alone. " : "") + (bad.length ? "Could not update: " + bad.join("; ") + "." : "");
}
/* Names must be filled in and different from each other (the dropdown can't hold duplicates). */
function checkPers() {
  const seen = new Set();
  for (const p of persList()) {
    const n = String(p.name || "").trim();
    if (!n) return "Every personality needs a name.";
    if (seen.has(n.toLowerCase())) return 'Two personalities are both called "' + n + '". Give each one its own name.';
    seen.add(n.toLowerCase());
  }
  return "";
}
async function syncDropdown(create) {
  const m = $("#smsg"), bad = checkPers();
  if (bad) { m.className = "msg bad"; m.textContent = bad; return; }
  m.className = "msg"; m.textContent = "Saving, then updating Home Assistant...";
  if (!(await saveSettings())) return;
  const r = await ann("personality_dropdown", {create: !!create});
  if (r.settings) { S = r.settings; if (!Array.isArray(S.sources)) S.sources = []; build(); setupNote(); drawSettings(); }
  m.className = "msg " + (r.ok ? "ok" : "bad"); m.textContent = r.ok ? r.message + " Push your announcements again so their scripts use the new list." : r.error;
}
let SET_DIRTY = false;
function srcChanged() {
  if (SET_DIRTY) return; SET_DIRTY = true;
  const m = $("#smsg"); if (m) { m.className = "msg warn"; m.textContent = "You have changes that are not saved yet."; }
  if (window.toast) toast("Changed. Press Save settings to keep it.");
}
/* what the AI is told for one data source, read live from Home Assistant (the same Try it first data run the editor uses) */
async function previewSource(x) {
  if (!usable().some(u => u.id === x.id)) return {error: "Fill in what it reads first (the entity or template), then preview it."};
  const s = {name: "Preview", src: [x.id], outs: [], json: false, pers: {}, usePers: false, one: DEF, len: 500, task: "Preview", pause: false, vol: 0.5, cardSw: "", cardWhen: "talk", cardOff: false, cardHold: 0, acts: [], auto: {on: false}};
  const r = await ann("test", {mode: "data", yaml: makeYaml(s, {silent: true})});
  if (!r || r.ok === false || r.error) return {error: (r && r.error) || "Could not start the preview."};
  for (let i = 0; i < 60; i++) {
    await sleep(900);
    const t = await (await fetch("./api/ann/test")).json();
    if (t.status === "error") return {error: String(t.error || "The preview failed.")};
    if (t.status !== "running") return {text: String((t.sources || {})["src_" + x.id] || "").trim()};
  }
  return {error: "That took too long. Try again."};
}
async function editSourceAI(x, ask, prev) {
  if (!aiName()) return {ok: false, error: "Set a default AI Task first, in Settings > General."};
  return ann("source_edit", {source: x, request: ask, preview: prev, ai: aiName()});
}
function drawSettings() {
  if (!MODE) return;
  const v = $("#v-set"); v.replaceChildren();
  v.append(el("div", {class: "head"}, el("div", {}, el("h1", {}, MODE === "sources" ? "Data sources" : "Settings"),
    el("p", {class: "sub"}, MODE === "sources" ? "What the AI is told when it writes an announcement or a fact. Choose who can use each one, preview the data, and have the AI change it." : "Your speakers, voices and defaults. Press Save settings at the bottom to keep changes."))));
  if (MODE === "sources") {
    if (!ENT.length) v.append(el("div", {class: "note warn"}, el("div", {}, "Could not load your entity list from Home Assistant. You can still type entity ids into any field. Check the add-on's Log tab.")));
    const si = el("div", {class: "card"}); v.append(si);
    srcManager(si, {redraw: drawSettings, preview: previewSource, aiEdit: editSourceAI, changed: srcChanged});
    v.append(el("div", {style: "height:60px"}));
    return;
  }
  const card = (t, sub) => { const c = el("div", {class: "card"}, el("div", {class: "ch"}, el("h2", {}, t), sub ? el("p", {}, sub) : null)); v.append(c); return c; };
  if (!ENT.length) v.append(el("div", {class: "note warn"}, el("div", {}, "Could not load your entity list from Home Assistant. You can still type entity ids into any field. Check the add-on's Log tab.")));
  const fields = (c, list) => list.forEach(([k, l, d, m, h]) => {
    c.append(el("label", {class: "l"}, l), picker(d, !!m, () => m ? (S[k] || []) : (S[k] ? [S[k]] : []), a => { S[k] = m ? a : (a[0] || "") }));
    if (h) c.append(el("p", {class: "help"}, h));
  });
  fields(card("Voice and speakers", "The AI Task, text-to-speech engine and main speaker are required. The rest is optional."), [...FIELDS.core, ...FIELDS.more]);
  const spc = card("Speech time", "Counts only the time the speaker spends speaking an announcement. Nothing to set up: every announcement reports it by itself after you push it again.");
  spc.append(el("p", {class: "help"}, "Find it as sensor.ai_builder_speech_time_last (the most recent announcement, in seconds) and sensor.ai_builder_speech_time_total (running total). If the speaker does not show what it is playing, or it is an Alexa speaker, the time is worked out from how long the text is."));
  if (S.speech_secs || S.speech_total) {
    const sm = el("p", {class: "help"}, "Also saving to " + [S.speech_secs, S.speech_total].filter(Boolean).join(" and ") + " (older setup).");
    spc.append(sm, el("div", {class: "row", style: "margin-top:8px"}, el("button", {class: "btn", onclick: () => {
      S.speech_secs = ""; S.speech_total = ""; sm.textContent = "Stopped. Press Save settings, then push your announcements again. You can delete those two number helpers afterwards."; 
    }}, "Stop using the number helpers")));
  }
  fields(card("Phones"), FIELDS.phones);

  const sp = card("Personalities", "Each one is a voice an announcement can use. Add your own, edit the wording, or remove the ones you don't want. Default has no special personality and always stays.");
  const PL = el("div", {class: "stack"});
  persList().forEach((p, i) => {
    const isDef = p.name === DEF && i === 0, row = el("div", {class: "card sub"});
    const nm = el("input", {value: p.name, maxlength: 40, placeholder: "Name, e.g. Pirate", disabled: isDef}); nm.oninput = () => { p.name = nm.value };
    const tx = el("textarea", {value: p.style || "", placeholder: "How should it sound? e.g. Talk like a grumpy pirate. PG-13."}); tx.oninput = () => { p.style = tx.value };
    row.append(el("label", {class: "l"}, isDef ? "Default (can't be renamed or removed)" : "Name"), nm, el("label", {class: "l"}, "How it sounds"), tx);
    if (!isDef) { const rm = el("button", {class: "btn danger sm", style: "margin-top:8px"}, "Remove"); confirmTap(rm, "Tap again", () => { S.personalities.splice(i, 1); drawSettings() }); row.append(rm); }
    PL.append(row);
  });
  const addName = el("input", {placeholder: "New personality name", maxlength: 40, style: "max-width:260px"});
  const addBtn = el("button", {class: "btn", onclick: () => {
    const n = addName.value.trim(); if (!n) { $("#smsg").className = "msg bad"; $("#smsg").textContent = "Type a name first."; return; }
    S.personalities = persList().concat([{name: n, style: ""}]); drawSettings();
  }}, "Add personality");
  sp.append(PL, el("div", {class: "row", style: "margin-top:12px"}, addName, addBtn));
  sp.append(el("h3", {style: "margin-top:18px"}, "Home Assistant dropdown"),
    el("p", {class: "help"}, S.personality_select
      ? "Using " + S.personality_select + ". Saving settings keeps its options matched to this list. If it can\'t be edited (for example it is written in configuration.yaml), a new one is made for you automatically."
      : "Optional. Make a dropdown in Home Assistant so you can switch personality from a dashboard, an automation or your phone."),
    el("div", {class: "row", style: "margin-top:8px"}, S.personality_select
      ? el("button", {class: "btn", onclick: () => syncDropdown(false)}, "Update the dropdown now")
      : el("button", {class: "btn good", onclick: () => syncDropdown(true)}, "Create the dropdown for me")),
    el("p", {class: "help"}, "Announcements with Use my personalities from Settings ticked (the default) are updated automatically, and pushed again if they are already in Home Assistant, each time you save here. Ones where you unticked it keep their own wording."),
    el("div", {class: "row", style: "margin-top:8px"}, el("button", {class: "btn", id: "syncpers", onclick: async ev => {
      const b = ev.target, m = $("#smsg"); b.disabled = true; m.className = "msg"; m.textContent = "Updating your announcements...";
      const note = await syncFollowers(persList()); b.disabled = false; m.className = "msg ok"; m.textContent = note;
    }}, "Update my announcements now")));

  const s2 = card("Defaults");
  [["default_volume", "Default volume %"], ["default_length", "Default length (characters)"]].forEach(([k, l]) => {
    const f = el("input", {type: "number", value: S[k] ?? "", style: "max-width:160px"});
    f.oninput = () => { S[k] = +f.value };
    s2.append(el("label", {class: "l"}, l), f);
  });

  const s4 = card("Move settings to another install");
  const io = el("textarea", {class: "code", placeholder: "Export puts your settings here as JSON. Paste settings here and press Import."});
  s4.append(el("div", {class: "row"},
    el("button", {class: "btn sm", onclick: () => { io.value = JSON.stringify(S, null, 1) }}, "Export"),
    el("button", {class: "btn sm", onclick: () => { try { const j = JSON.parse(io.value); const keep = persList(); S = Object.assign({}, S, j); if (!Array.isArray(j.sources)) S.sources = migrate(S);
            if (!Array.isArray(j.personalities)) { S.personalities = keep.map(p => Object.assign({}, p)); [["Hype", "hype_style"], ["Roast", "roast_style"], ["Sweetie Pie", "sweet_style"]].forEach(([n, k]) => { if (!j[k]) return; const f = S.personalities.find(p => p.name === n); if (f) f.style = j[k]; else S.personalities.push({name: n, style: j[k]}); }); } drawSettings(); $("#smsg").textContent = "Imported. Review, then save."; } catch (e) { $("#smsg").textContent = "That is not valid JSON." } }}, "Import")), io,
    el("p", {class: "help"}, "Your saved announcements are included when you use the Backup tab."));
  v.append(el("div", {style: "height:60px"}));
}
$("#setsave").onclick = async () => {
  const m = $("#smsg"), bad = checkPers();
  if (bad) { m.className = "msg bad"; m.textContent = bad; return; }
  if (!(await saveSettings())) return;
  m.className = "msg ok"; m.textContent = "Settings saved. " + SYNC_NOTE; if (window.toast) toast("Saved", "ok");
  if (S.personality_select) {
    const r = await ann("personality_dropdown", {});
    if (r.settings) S = r.settings;
    if (!r.ok) { m.className = "msg bad"; m.textContent = "Settings saved, but the dropdown was not updated: " + r.error; }
    else if (!r.unchanged) m.textContent = "Settings saved. " + r.message + " " + SYNC_NOTE;
  }
};
$("#setfill").onclick = () => {
  let n = 0; Object.values(FIELDS).flat().forEach(([k, , d, m]) => { if (m || S[k]) return; const c = ENT.filter(e => d.includes(e.id.split(".")[0])); if (c.length === 1) { S[k] = c[0].id; n++ } });
  drawSettings(); $("#smsg").className = "msg"; $("#smsg").textContent = "Filled " + n + " (only where there was one match). Save to keep.";
};

/* another tab renamed or changed something: refresh the list (not while editing, so nothing typed is lost) */
onChanged(async what => {
  if (MODE) return;
  if (what === "settings") {  /* Settings or Data sources changed in the other page: pick it up here */
    const o = await api("ann/options");
    if (o && !o.error) { S = o; if (!Array.isArray(S.sources)) S.sources = migrate(S); build(); setupNote(); }
    return;
  }
  if (view === "lib") loadLib();
});

/* a rename made in Home Assistant shows up here on its own (the add-on checks every 30 seconds) */
setInterval(() => { if (view === "lib" && !document.hidden && !(document.activeElement && document.activeElement.tagName === "INPUT")) loadLib(); }, 20000);

/* ---------- start ---------- */
Promise.all([api("ann/options"), api("ann/entities").then(r => Array.isArray(r) ? r : []), api("facts/options")]).then(async ([o, e, f]) => {
  if (o.error) { $("#setupnote").append(el("div", {class: "note bad"}, o.error)); return; }
  FACT.home = f && Array.isArray(f.home_entities) ? f.home_entities : [];
  FACT.mode = f && f.home_mode ? f.home_mode : "any";
  S = o; ENT = e; PERS_OLD = persList().map(p => Object.assign({}, p)); build(); setupNote(); drawHelper(); drawSettings();
  if (MODE) { if (MODE === "sources") $("#setfill").hidden = true; showView("set"); return; }
  await loadLib(); showView("lib");
});
