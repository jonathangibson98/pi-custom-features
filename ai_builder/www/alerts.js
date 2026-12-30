/* Alerts page: AI-written phone notifications, each one its own Home Assistant automation. */
const app = $("#app");
let META = {targets: [], personalities: [], entities: [], ai_task: "", house: false}, LIST = [], NAMES = {};

const say = (t, bad) => { const m = $("#msg"); if (m) { m.textContent = t || ""; m.className = "small " + (bad ? "bad" : "ok"); } };
const nm = e => NAMES[e] || (e || "").replace(/^[a-z_]+\./, "").replace(/_/g, " ");
const dirs = [["leave", "leaves"], ["enter", "arrives at"]];

function when(t) {
  if (t.type === "event") return "the event " + t.event_type + " fires";
  if (t.type === "zone") return nm(t.entity) + (t.dir === "enter" ? " arrives at " : " leaves ") + nm(t.zone);
  if (t.type === "state") return nm(t.entity) + (t.to ? " becomes " + t.to : " changes") + (t.for ? " for " + t.for + "s" : "");
  return "a custom trigger";
}

async function load() {
  const [m, l] = await Promise.all([api("alerts/meta"), api("alerts")]);
  if (m && m.ok) { META = m; NAMES = {}; m.entities.forEach(x => { const [id, n] = x.split("|"); NAMES[id] = n; }); }
  LIST = (l && l.alerts) || [];
  if (!(l && l.ok)) return fail((l && l.error) || "Could not reach the add-on.");
  showList();
}
const fail = t => app.replaceChildren(el("div", {class: "card tone-bad"}, t));

/* ---------------- the list ---------------- */
function showList() {
  app.replaceChildren(
    el("div", {class: "head"}, el("div", {}, el("h1", {}, "Alerts"),
      el("p", {class: "sub"}, "When something happens, the AI writes a short message and sends it to the phones you pick. Each alert is its own Home Assistant automation, so it keeps working even if this add-on is stopped."))),
    el("div", {class: "row"}, el("button", {class: "btn primary", onclick: () => edit(null)}, "+ New alert"),
      el("button", {class: "btn", onclick: showImport}, "Move one over from an automation")),
    el("div", {id: "msg", class: "small"}),
    ...(LIST.length ? LIST.map(card) : [el("div", {class: "card"}, el("p", {class: "dim"}, "No alerts yet. Make one, or move over an automation that already has an AI Task and a phone notification in it."))]));
}

function card(a) {
  const sw = el("input", {type: "checkbox", class: "sw", checked: a.on, disabled: !a.in_ha, title: a.in_ha ? "On or off" : "Open it and press Save first",
    onchange: async () => { const r = await api("alerts/toggle", {id: a.id, enabled: sw.checked}); if (!r.ok) { sw.checked = !sw.checked; say(r.error, true); } else say(sw.checked ? a.name + " is on" : a.name + " is off"); }});
  return el("div", {class: "card acard"},
    el("div", {class: "top"}, el("h2", {}, a.name), sw),
    el("div", {class: "small dim"}, "When: " + a.triggers.map(when).join("  •  ")),
    el("div", {class: "small dim"}, "To: " + a.targets.map(t => t.replace(/^notify\.(mobile_app_)?/, "").replace(/_/g, " ")).join(", ")),
    !a.in_ha ? el("div", {class: "small warn"}, "Not in Home Assistant yet. Open it and press Save.") : a.last ? el("div", {class: "small dim"}, "Last sent: " + new Date(a.last).toLocaleString()) : null,
    el("div", {class: "row"},
      el("button", {class: "btn sm", onclick: () => edit(a)}, "Edit"),
      el("button", {class: "btn sm", disabled: !a.in_ha, onclick: async ev => { ev.target.disabled = true; say("Running it now… the AI takes a few seconds."); const r = await api("alerts/run", {id: a.id}); ev.target.disabled = false; say(r.ok ? "Started. Check the phones." : r.error, !r.ok); }}, "Send a test now")));
}

/* ---------------- the editor ---------------- */
function blankTrigger(type) {
  return type === "zone" ? {type, entity: "", zone: "zone.home", dir: "leave"} : type === "state" ? {type, entity: "", to: "", for: 0} : type === "custom" ? {type, yaml: "trigger: state\nentity_id: \n"} : {type: "event", event_type: ""};
}

function edit(a) {
  const S = a ? JSON.parse(JSON.stringify(a)) : {name: "", enabled: true, triggers: [blankTrigger("event")], targets: [], title: "", prompt: "", personality: "", house: true, live: [], max: 256, fallback: "", cooldown: 0};
  const dl = el("datalist", {id: "ents"}, META.entities.map(x => { const [id, n] = x.split("|"); return el("option", {value: id}, n); }));
  const inp = (key, o, props) => el("input", Object.assign({value: o[key] == null ? "" : o[key], oninput: ev => { o[key] = ev.target.value; }}, props || {}));
  const ent = (key, o, ph) => inp(key, o, {list: "ents", placeholder: ph || "start typing a name or entity id", autocomplete: "off"});

  const trigBox = el("div"), liveBox = el("div");
  function drawTriggers() {
    trigBox.replaceChildren(...S.triggers.map((t, i) => {
      const kind = el("select", {onchange: ev => { S.triggers[i] = blankTrigger(ev.target.value); drawTriggers(); }},
        [["event", "An event fires"], ["zone", "Someone leaves or arrives at a zone"], ["state", "Something changes state"], ["custom", "Custom (YAML)"]].map(([v, l]) => el("option", {value: v, selected: t.type === v}, l)));
      let f = [];
      if (t.type === "event") f = [inp("event_type", t, {placeholder: "event name, like my_custom_event"})];
      else if (t.type === "zone") f = [ent("entity", t, "a person, like person.jon"),
        el("select", {onchange: ev => { t.dir = ev.target.value; }}, dirs.map(([v, l]) => el("option", {value: v, selected: t.dir === v}, l))), ent("zone", t, "zone.home")];
      else if (t.type === "state") f = [ent("entity", t), inp("to", t, {placeholder: "becomes this state (empty = any change)"}), inp("for", t, {type: "number", min: 0, placeholder: "for this many seconds (0 = right away)"})];
      else f = [el("textarea", {style: "min-height:90px", class: "mono", oninput: ev => { t.yaml = ev.target.value; }}, t.yaml)];
      return el("div", {class: "trow"}, kind, ...f, S.triggers.length > 1 ? el("button", {class: "btn sm quiet", onclick: () => { S.triggers.splice(i, 1); drawTriggers(); }}, "Remove this trigger") : null);
    }));
  }
  function drawLive() {
    liveBox.replaceChildren(...S.live.map((x, i) => el("div", {class: "lrow"}, inp("label", x, {placeholder: "label the AI sees"}),
      ent("entity", x, x.kind === "distance" ? "first person" : "an entity"), x.kind === "distance" ? ent("entity2", x, "second person") : null,
      el("button", {class: "btn sm quiet", onclick: () => { S.live.splice(i, 1); drawLive(); }}, "Remove"))));
  }
  drawTriggers(); drawLive();

  const picks = el("div", {class: "picks"}, META.targets.length ? META.targets.map(t => el("label", {class: "check"},
    el("input", {type: "checkbox", checked: S.targets.includes(t.id), onchange: ev => { S.targets = ev.target.checked ? [...S.targets, t.id] : S.targets.filter(x => x !== t.id); }}), el("span", {}, t.name)))
    : [el("p", {class: "help"}, "No phones found. Open the Home Assistant app on a phone once so it shows up here.")]);
  const per = el("select", {onchange: ev => { S.personality = ev.target.value; }}, el("option", {value: ""}, "None (plain)"),
    META.personalities.filter(p => p !== "Default").map(p => el("option", {value: p, selected: S.personality === p}, p)));
  const save = async ev => {
    ev.target.disabled = true; say("Saving…");
    const r = await api("alerts/save", Object.assign({}, S, {id: a ? a.id : ""}));
    ev.target.disabled = false;
    if (r.ok) { await load(); say(S.name + " is saved and live in Home Assistant."); } else say(r.error, true);
  };

  app.replaceChildren(dl,
    el("div", {class: "head"}, el("h1", {}, a ? "Edit alert" : "New alert")),
    el("div", {class: "card"},
      el("label", {class: "f", style: "margin-top:0"}, "Name"), inp("name", S, {placeholder: "e.g. Someone is driving"}),
      el("label", {class: "f"}, "When does it go off?"), trigBox,
      el("select", {style: "margin-top:8px", onchange: ev => { if (ev.target.value) { S.triggers.push(blankTrigger(ev.target.value)); drawTriggers(); } ev.target.value = ""; }},
        el("option", {value: ""}, "+ Add another trigger"), el("option", {value: "event"}, "An event fires"), el("option", {value: "zone"}, "Zone"), el("option", {value: "state"}, "State change"), el("option", {value: "custom"}, "Custom (YAML)")),
      el("p", {class: "help"}, "Any one of these starts it.")),
    el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "Who gets it?"), picks,
      el("label", {class: "f"}, "Notification title"), inp("title", S, {placeholder: "same as the name if empty"})),
    el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "What should the AI say?"),
      el("textarea", {oninput: ev => { S.prompt = ev.target.value; }, placeholder: "e.g. Tell me my partner just left the house. Make it short, natural and a little sarcastic."}, S.prompt),
      el("label", {class: "f"}, "Style"), per, el("p", {class: "help"}, "Styles come from AI settings → Personalities."),
      el("label", {class: "check"}, el("input", {type: "checkbox", checked: S.house && META.house, disabled: !META.house, onchange: ev => { S.house = ev.target.checked; }}),
        el("span", {}, "Tell the AI about the household" + (META.house ? "" : " (set it up in AI settings first)")))),
    el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "Live data the AI should see"), liveBox,
      el("div", {class: "row", style: "margin-top:8px"},
        el("button", {class: "btn sm", onclick: () => { S.live.push({kind: "entity", label: "", entity: "", entity2: ""}); drawLive(); }}, "+ An entity (people include where they are)"),
        el("button", {class: "btn sm", onclick: () => { S.live.push({kind: "distance", label: "Distance apart", entity: "", entity2: ""}); drawLive(); }}, "+ How far apart two people are")),
      el("p", {class: "help"}, "A person's entity gives the AI their zone and their coordinates. “How far apart” works the distance out for it, so it doesn't have to guess.")),
    el("details", {class: "card"}, el("summary", {}, "More options"),
      el("label", {class: "f"}, "Longest message (characters)"), inp("max", S, {type: "number", min: 40, max: 1900}),
      el("label", {class: "f"}, "If the AI fails, send this instead"), inp("fallback", S, {placeholder: "the title if empty"}),
      el("label", {class: "f"}, "Don't send again within (minutes, 0 = no limit)"), inp("cooldown", S, {type: "number", min: 0})),
    el("div", {id: "msg", class: "small"}),
    el("div", {class: "row"}, el("button", {class: "btn primary", onclick: save}, "Save"), el("button", {class: "btn", onclick: showList}, "Back"),
      a ? confirmTap(el("button", {class: "btn danger"}, "Delete"), "Tap again to delete", async () => { const r = await api("alerts/delete", {id: a.id}); if (r.ok) load(); else say(r.error, true); }) : null));
}

/* ---------------- moving over an existing automation ---------------- */
async function showImport() {
  const r = await api("alerts/automations");
  const list = (r && r.automations) || [];
  const sel = el("select", {}, el("option", {value: ""}, "Pick an automation…"), list.map(x => el("option", {value: x.id}, x.name)));
  const out = el("div", {class: "stack"});
  app.replaceChildren(el("div", {class: "head"}, el("div", {}, el("h1", {}, "Move one over"),
      el("p", {class: "sub"}, "Pick an automation that asks the AI for a message and sends it to a phone. If it has a branch per trigger (like “Someone is driving”), each branch becomes its own alert."))),
    el("div", {class: "card"}, sel, el("div", {class: "row", style: "margin-top:10px"},
      el("button", {class: "btn primary", onclick: async ev => {
        if (!sel.value) return; ev.target.disabled = true; out.replaceChildren(el("p", {class: "dim"}, "Reading it…"));
        const d = await api("alerts/import", {id: sel.value}); ev.target.disabled = false;
        if (!d.ok) { out.replaceChildren(el("div", {class: "card tone-bad"}, d.error)); return; }
        preview(d, sel.value, out);
      }}, "Read it"), el("button", {class: "btn", onclick: showList}, "Back"))),
    out);
}

function preview(d, oldId, out) {
  const drafts = d.drafts;
  const go = el("button", {class: "btn primary"}, "Create " + drafts.length + " alert" + (drafts.length > 1 ? "s" : ""));
  go.onclick = async () => {
    go.disabled = true; const done = [], bad = [];
    for (const x of drafts) { const r = await api("alerts/save", x); (r.ok ? done : bad).push(r.ok ? x.name : x.name + ": " + r.error); }
    const box = [el("div", {class: "card " + (bad.length ? "tone-warn" : "tone-ok")}, el("b", {}, done.length + " created" + (bad.length ? ", " + bad.length + " need attention" : "")), ...bad.map(b => el("p", {class: "small bad"}, b)))];
    if (done.length) box.push(el("div", {class: "card"}, el("p", {}, "Turn off “" + d.name + "” so nothing goes out twice? A copy of it is saved first."),
      el("div", {class: "row", style: "margin-top:8px"}, confirmTap(el("button", {class: "btn"}, "Turn it off"), "Tap again to turn it off", async ev => {
        const r = await api("alerts/retire", {id: oldId}); out.append(el("p", {class: "small " + (r.ok ? "ok" : "bad")}, r.ok ? r.entity + " is off. Copy saved." : r.error)); }),
        el("button", {class: "btn", onclick: load}, "Done"))));
    out.replaceChildren(...box);
  };
  out.replaceChildren(...drafts.map(x => el("div", {class: "card acard"}, el("h2", {}, x.name), el("div", {class: "small dim"}, "When: " + x.triggers.map(when).join("  •  ")),
      el("div", {class: "small dim"}, "To: " + (x.targets.join(", ") || "(none found)")), el("div", {class: "small"}, x.prompt.slice(0, 220) + (x.prompt.length > 220 ? "…" : "")))),
    ...d.notes.map(n => el("p", {class: "small warn"}, n)), go);
}

load();
