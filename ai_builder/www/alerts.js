/* Alerts page: AI-written phone notifications, each one its own Home Assistant automation. */
const app = $("#app");
let META = {targets: [], personalities: [], entities: [], sources: [], ai_task: "", house: false}, LIST = [], NAMES = {};

/* put things into a box, skipping null/false (the browser's own replaceChildren would print the word "null") */
const fill = (box, ...kids) => box.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false));
const say = (t, bad) => { const m = $("#msg"); if (m) { m.textContent = t || ""; m.className = "small " + (bad ? "bad" : "ok"); } };
const nm = e => NAMES[e] || (e || "").replace(/^[a-z_]+\./, "").replace(/_/g, " ");
const dirs = [["leave", "leaves"], ["enter", "arrives at"]];

const DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
const TRIGS = [["event", "An event fires"], ["zone", "Someone leaves or arrives at a zone"], ["state", "Something changes state"], ["numeric", "A number goes above or below a value"],
  ["time", "A time of day"], ["sun", "Sunrise or sunset"], ["calendar", "A calendar event starts or ends"], ["template", "A template becomes true"], ["custom", "Custom (YAML)"]];
const off = n => n ? (n < 0 ? Math.abs(n) + " min before" : n + " min after") : "";

function when(t) {
  if (t.type === "event") return "the event " + t.event_type + " fires";
  if (t.type === "zone") return nm(t.entity) + (t.dir === "enter" ? " arrives at " : " leaves ") + nm(t.zone);
  if (t.type === "state") return nm(t.entity) + (t.to ? " becomes " + t.to : " changes") + (t.for ? " for " + t.for + "s" : "");
  if (t.type === "numeric") return nm(t.entity) + (t.above !== "" ? " goes above " + t.above : "") + (t.below !== "" ? " goes below " + t.below : "");
  if (t.type === "time") return "it is " + t.at;
  if (t.type === "sun") return [off(t.offset), t.event].filter(Boolean).join(" ");
  if (t.type === "calendar") return [off(t.offset), nm(t.entity) + " event " + (t.event === "end" ? "ends" : "starts")].filter(Boolean).join(" ");
  if (t.type === "template") return "a template becomes true";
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
    el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "✨ Describe what you want"),
      el("textarea", {id: "aireq", style: "min-height:90px", placeholder: "e.g. Tell me if the garage door has been open for more than 10 minutes at night, and make it sound annoyed."}),
      el("div", {class: "row", style: "margin-top:8px"}, el("button", {class: "btn primary", onclick: async ev => {
        const req = $("#aireq").value.trim(); if (!req) { say("Say what you want first.", true); return; }
        ev.target.disabled = true; say("The AI is building it… up to 30 seconds.");
        const r = await api("alerts/assist", {request: req}); ev.target.disabled = false;
        if (r.ok) edit(Object.assign({}, r.draft, {__new: true, __req: req})); else say(r.error, true);
      }}, "Build it with AI")),
      el("p", {class: "help"}, "The AI picks the trigger, who gets it and the wording. You check it, change anything, then press Save. Nothing is saved or sent until you do.")),
    el("div", {class: "row"}, el("button", {class: "btn", onclick: () => edit(null)}, "+ Build one by hand"),
      el("button", {class: "btn", onclick: () => showSources()}, "Data sources"),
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
    el("div", {class: "small dim"}, "To: " + [...a.targets.map(t => t.replace(/^notify\.(mobile_app_)?/, "").replace(/_/g, " ")), ...(a.speakers || []).map(x => "🔊 " + nm(x)), ...(a.persistent ? ["HA notifications"] : [])].join(", ")),
    !a.in_ha ? el("div", {class: "small warn"}, "Not in Home Assistant yet. Open it and press Save.") : a.last ? el("div", {class: "small dim"}, "Last sent: " + new Date(a.last).toLocaleString()) : null,
    el("div", {class: "row"},
      el("button", {class: "btn sm", onclick: () => edit(a)}, "Edit"),
      el("button", {class: "btn sm", disabled: !a.in_ha, onclick: async ev => { ev.target.disabled = true; say("Running it now… the AI takes a few seconds."); const r = await api("alerts/run", {id: a.id}); ev.target.disabled = false; say(r.ok ? "Started. Check the phones." : r.error, !r.ok); }}, "Send a test now")));
}

/* ---------------- the editor ---------------- */
function blankTrigger(type) {
  const B = {
    event: {type: "event", event_type: ""}, zone: {type, entity: "", zone: "zone.home", dir: "leave"}, state: {type, entity: "", to: "", for: 0},
    numeric: {type, entity: "", above: "", below: "", for: 0}, time: {type, at: "07:30"}, sun: {type, event: "sunset", offset: 0},
    calendar: {type, entity: "", event: "start", offset: -30}, template: {type, template: "", for: 0}, custom: {type, yaml: "trigger: state\nentity_id: \n"}};
  return B[type] || B.event;
}

/* starting points: they fill in the boring parts, you pick the things */
const IDEAS = [
  ["Door or window left open", () => ({name: "Left open", triggers: [{type: "state", entity: "", to: "on", for: 300}], title: "Left open", prompt: "Tell us this has been left open for 5 minutes and ask if we meant to. Short and friendly."})],
  ["Someone arrives home", () => ({name: "Arrived home", triggers: [{type: "zone", entity: "", zone: "zone.home", dir: "enter"}], title: "Arrived home", prompt: "Tell us who just got home. One short, warm line."})],
  ["Someone leaves home", () => ({name: "Left home", triggers: [{type: "zone", entity: "", zone: "zone.home", dir: "leave"}], title: "Left home", prompt: "Tell us who just left the house. One short line."})],
  ["Low battery", () => ({name: "Low battery", triggers: [{type: "numeric", entity: "", above: "", below: 20, for: 0}], title: "Low battery", prompt: "Tell us this battery is low and needs charging or a new battery. Short.", cooldown: 720})],
  ["Too hot or too cold", () => ({name: "Temperature warning", triggers: [{type: "numeric", entity: "", above: 85, below: "", for: 300}], title: "Temperature", prompt: "Tell us the temperature is out of range and what that means. Short.", cooldown: 120})],
  ["Washer or dryer finished", () => ({name: "Cycle finished", triggers: [{type: "state", entity: "", to: "off", for: 120}], title: "Done", prompt: "Tell us the machine just finished its cycle and the laundry needs moving. Short.", cooldown: 30})],
  ["Morning briefing", () => ({name: "Morning briefing", triggers: [{type: "time", at: "07:30"}], title: "Good morning", house: true, prompt: "Give a quick good-morning briefing: what is on today's calendar, anything we should remember, and the weather if you know it. Under 3 sentences."})],
  ["Calendar reminder", () => ({name: "Calendar reminder", triggers: [{type: "calendar", entity: "", event: "start", offset: -30}], title: "Coming up", prompt: "Remind us what is coming up in 30 minutes. Short."})],
  ["Sunset reminder", () => ({name: "Sunset", triggers: [{type: "sun", event: "sunset", offset: -30}], title: "Sunset soon", prompt: "Tell us the sun sets in about half an hour. Short and nice."})],
  ["Something with an exact message (no AI)", () => ({name: "My alert", mode: "text", triggers: [{type: "event", event_type: ""}], prompt: "{{ what_happened }}"})]];

function edit(a) {
  const S = a ? JSON.parse(JSON.stringify(a)) : {name: "", enabled: true, triggers: [blankTrigger("event")], targets: [], speakers: [], persistent: false, priority: "normal", mode: "ai", conditions: [],
    title: "", prompt: "", personality: "", house: true, live: [], sources: [], max: 256, fallback: "", cooldown: 0};
  S.speakers = S.speakers || []; S.conditions = S.conditions || []; S.sources = S.sources || []; S.mode = S.mode || "ai"; S.priority = S.priority || "normal";
  const dl = el("datalist", {id: "ents"}, META.entities.map(x => { const [id, n] = x.split("|"); return el("option", {value: id}, n); }));
  const inp = (key, o, props) => el("input", Object.assign({value: o[key] == null ? "" : o[key], oninput: ev => { o[key] = ev.target.value; }}, props || {}));
  const ent = (key, o, ph) => inp(key, o, {list: "ents", placeholder: ph || "start typing a name or entity id", autocomplete: "off"});
  const sel = (key, o, opts, after) => el("select", {onchange: ev => { o[key] = ev.target.value; after && after(); }}, opts.map(([v, l]) => el("option", {value: v, selected: String(o[key]) === v}, l)));

  const trigBox = el("div"), liveBox = el("div"), condBox = el("div"), aiBox = el("div", {class: "stack"}), nameBox = el("div"), srcBox = el("div");
  function drawTriggers() {
    trigBox.replaceChildren(...S.triggers.map((t, i) => {
      const kind = el("select", {onchange: ev => { S.triggers[i] = blankTrigger(ev.target.value); drawTriggers(); }}, TRIGS.map(([v, l]) => el("option", {value: v, selected: t.type === v}, l)));
      let f = [];
      if (t.type === "event") f = [inp("event_type", t, {placeholder: "event name, like my_custom_event"})];
      else if (t.type === "zone") f = [ent("entity", t, "a person, like person.jon"), sel("dir", t, [["leave", "leaves"], ["enter", "arrives at"]]), ent("zone", t, "zone.home")];
      else if (t.type === "state") f = [ent("entity", t), inp("to", t, {placeholder: "becomes this state, like on (empty = any change)"}), inp("for", t, {type: "number", min: 0, placeholder: "for this many seconds (0 = right away)"})];
      else if (t.type === "numeric") f = [ent("entity", t, "a sensor"), inp("above", t, {type: "number", step: "any", placeholder: "goes above this number"}), inp("below", t, {type: "number", step: "any", placeholder: "goes below this number"}), inp("for", t, {type: "number", min: 0, placeholder: "for this many seconds (0 = right away)"})];
      else if (t.type === "time") f = [inp("at", t, {type: "time"})];
      else if (t.type === "sun") f = [sel("event", t, [["sunset", "Sunset"], ["sunrise", "Sunrise"]]), inp("offset", t, {type: "number", placeholder: "minutes (negative = before)"})];
      else if (t.type === "calendar") f = [ent("entity", t, "a calendar, like calendar.family"), sel("event", t, [["start", "starts"], ["end", "ends"]]), inp("offset", t, {type: "number", placeholder: "minutes (negative = before)"})];
      else if (t.type === "template") f = [el("textarea", {style: "min-height:70px", class: "mono", placeholder: "{{ states('sensor.x') | float > 5 }}", oninput: ev => { t.template = ev.target.value; }}, t.template || ""), inp("for", t, {type: "number", min: 0, placeholder: "for this many seconds"})];
      else f = [el("textarea", {style: "min-height:90px", class: "mono", oninput: ev => { t.yaml = ev.target.value; }}, t.yaml)];
      return el("div", {class: "trow"}, kind, ...f, S.triggers.length > 1 ? el("button", {class: "btn sm quiet", onclick: () => { S.triggers.splice(i, 1); drawTriggers(); }}, "Remove this trigger") : null);
    }));
  }
  function drawConds() {
    condBox.replaceChildren(...S.conditions.map((c, i) => {
      let f = [];
      if (c.type === "window") f = [el("span", {class: "small dim"}, "Only between"), inp("after", c, {type: "time"}), el("span", {class: "small dim"}, "and"), inp("before", c, {type: "time"})];
      else if (c.type === "days") f = [el("div", {class: "row"}, DAYS.map(([v, l]) => el("label", {class: "check"}, el("input", {type: "checkbox", checked: (c.days || []).includes(v),
        onchange: ev => { c.days = ev.target.checked ? [...(c.days || []), v] : (c.days || []).filter(x => x !== v); }}), el("span", {}, l))))];
      else f = [el("span", {class: "small dim"}, "Only when"), ent("entity", c), sel("not", c, [["", "is"], ["true", "is not"]]), inp("is", c, {placeholder: "this state, like home or on"})];
      return el("div", {class: "trow"}, ...f, el("button", {class: "btn sm quiet", onclick: () => { S.conditions.splice(i, 1); drawConds(); }}, "Remove"));
    }));
  }
  function drawLive() {
    liveBox.replaceChildren(...S.live.map((x, i) => el("div", {class: "lrow"}, inp("label", x, {placeholder: "label the AI sees"}),
      ent("entity", x, x.kind === "distance" ? "first person" : "an entity"), x.kind === "distance" ? ent("entity2", x, "second person") : null,
      el("button", {class: "btn sm quiet", onclick: () => { S.live.splice(i, 1); drawLive(); }}, "Remove"))));
  }
  const speakers = el("div", {class: "picks"});
  function drawMode() {
    const text = S.mode === "text";
    if (typeof drawSrc === "function") drawSrc();
    fill(aiBox,
      el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "How is the message made?"),
        sel("mode", S, [["ai", "The AI writes it each time"], ["text", "Send exactly this text (no AI)"]], () => { drawMode(); }),
        el("label", {class: "f"}, text ? "The message" : "What should the AI say?"),
        el("textarea", {oninput: ev => { S.prompt = ev.target.value; }, placeholder: text ? "e.g. The back door has been open for a while" : "e.g. Tell me my partner just left the house. Make it short, natural and a little sarcastic."}, S.prompt),
        el("p", {class: "help"}, text ? "You can use templates like {{ states('sensor.x') }}. {{ what_happened }} is a plain-words line about what started it."
          : "The AI is always told what just happened (which sensor, which person, which zone), so you only need to say how you want it written."),
        text ? null : [el("label", {class: "f"}, "Style"), el("select", {onchange: ev => { S.personality = ev.target.value; }}, el("option", {value: ""}, "None (plain)"),
          META.personalities.filter(p => p !== "Default").map(p => el("option", {value: p, selected: S.personality === p}, p))), el("p", {class: "help"}, "Styles come from AI settings → Personalities."),
          el("label", {class: "check"}, el("input", {type: "checkbox", checked: S.house && META.house, disabled: !META.house, onchange: ev => { S.house = ev.target.checked; }}),
            el("span", {}, "Tell the AI about the household" + (META.house ? "" : " (set it up in AI settings first)")))]),
      text ? null : el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "Live data the AI should see"), liveBox,
        el("div", {class: "row", style: "margin-top:8px"},
          el("button", {class: "btn sm", onclick: () => { S.live.push({kind: "entity", label: "", entity: "", entity2: ""}); drawLive(); }}, "+ An entity (people include where they are)"),
          el("button", {class: "btn sm", onclick: () => { S.live.push({kind: "distance", label: "Distance apart", entity: "", entity2: ""}); drawLive(); }}, "+ How far apart two people are")),
        el("p", {class: "help"}, "A person's entity gives the AI their zone and their coordinates. “How far apart” is worked out by Home Assistant, so the AI doesn't have to guess.")));
  }
  function drawSrc() {
    const text = S.mode === "text", all = META.sources || [];
    srcBox.replaceChildren(el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "Data sources (information to feed it)"),
      all.length ? el("div", {class: "picks"}, all.map(x => el("label", {class: "check"}, el("input", {type: "checkbox", checked: S.sources.includes(x.id),
        onchange: ev => { S.sources = ev.target.checked ? [...S.sources, x.id] : S.sources.filter(y => y !== x.id); }}), el("span", {}, x.name + (text ? "   → {{ " + x.id + " }}" : "")))))
        : el("p", {class: "help"}, "None yet. Make some from the Data sources button on the Alerts page: the weather, a calendar, a to-do list, a web page, a sensor and more."),
      el("p", {class: "help"}, text ? "Tick one, then put its code (shown after the arrow) in your message." : "Each one you tick is looked up when the alert goes off and handed to the AI along with what happened.")));
  }
  drawTriggers(); drawLive(); drawConds(); drawMode();

  const picks = el("div", {class: "picks"}, META.targets.length ? META.targets.map(t => el("label", {class: "check"},
    el("input", {type: "checkbox", checked: S.targets.includes(t.id), onchange: ev => { S.targets = ev.target.checked ? [...S.targets, t.id] : S.targets.filter(x => x !== t.id); }}), el("span", {}, t.name)))
    : [el("p", {class: "help"}, "No phones found. Open the Home Assistant app on a phone once so it shows up here.")]);
  speakers.replaceChildren(...(META.speakers || []).map(t => el("label", {class: "check"}, el("input", {type: "checkbox", checked: S.speakers.includes(t.id),
    onchange: ev => { S.speakers = ev.target.checked ? [...S.speakers, t.id] : S.speakers.filter(x => x !== t.id); }}), el("span", {}, t.name))));
  const save = async ev => {
    ev.target.disabled = true; say("Saving…");
    const r = await api("alerts/save", Object.assign({}, S, {id: a ? a.id : ""}));
    ev.target.disabled = false;
    if (r.ok) { await load(); say(S.name + " is saved and live in Home Assistant."); } else say(r.error, true);
  };
  const clone = () => { const c = JSON.parse(JSON.stringify(S)); ["notes", "needs", "__new", "__req", "in_ha", "entity", "on", "last"].forEach(k => delete c[k]); return c; };
  const refineIn = el("input", {placeholder: "e.g. only on weekdays, or make it funnier, or also tell MJ"});
  const refine = el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "✨ Ask the AI to change this"), refineIn,
    el("div", {class: "row", style: "margin-top:8px"}, el("button", {class: "btn sm", onclick: async ev => {
      const fb = refineIn.value.trim(); if (!fb) { say("Say what to change first.", true); return; }
      ev.target.disabled = true; say("The AI is changing it… up to 30 seconds.");
      const r = await api("alerts/assist", {request: S.__req || "", feedback: fb, current: clone()}); ev.target.disabled = false;
      if (r.ok) edit(Object.assign({}, r.draft, a && a.id ? {id: a.id, enabled: a.enabled} : {__new: true, __req: S.__req || ""})); else say(r.error, true);
    }}, "Change it")));
  const banner = (S.notes || (S.needs || []).length) ? el("div", {class: "card " + ((S.needs || []).length ? "tone-warn" : "tone-ok")},
    S.notes ? el("p", {}, "✨ " + S.notes) : null,
    (S.needs || []).length ? [el("b", {}, "Still to do:"), el("ul", {}, S.needs.map(n => el("li", {}, n)))] : null,
    el("p", {class: "small dim"}, "Check everything below, then press Save at the bottom.")) : null;
  const ideas = a ? null : el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "Start from an idea (optional)"),
    el("select", {onchange: ev => {
      const i = +ev.target.value; if (isNaN(i) || ev.target.value === "") return;
      Object.assign(S, IDEAS[i][1]()); S.speakers = S.speakers || []; S.conditions = S.conditions || [];
      edit(Object.assign({}, S, {__new: true})); }}, el("option", {value: ""}, "Pick one, or build your own below"), IDEAS.map(([n], i) => el("option", {value: i}, n))),
    el("p", {class: "help"}, "It fills in the trigger and the wording. You pick the sensors, the people and the phones."));

  fill(app, dl,
    el("div", {class: "head"}, el("h1", {}, a && !a.__new ? "Edit alert" : "New alert")),
    banner, a && a.__new ? null : ideas, refine,
    el("div", {class: "card"},
      el("label", {class: "f", style: "margin-top:0"}, "Name"), inp("name", S, {placeholder: "e.g. Garage left open"}),
      el("label", {class: "f"}, "When does it go off?"), trigBox,
      el("select", {style: "margin-top:8px", onchange: ev => { if (ev.target.value) { S.triggers.push(blankTrigger(ev.target.value)); drawTriggers(); } ev.target.value = ""; }},
        el("option", {value: ""}, "+ Add another trigger"), TRIGS.map(([v, l]) => el("option", {value: v}, l))),
      el("p", {class: "help"}, "Any one of these starts it.")),
    el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "Only when… (optional)"), condBox,
      el("div", {class: "row", style: "margin-top:8px"},
        el("button", {class: "btn sm", onclick: () => { S.conditions.push({type: "window", after: "", before: ""}); drawConds(); }}, "+ During certain hours"),
        el("button", {class: "btn sm", onclick: () => { S.conditions.push({type: "days", days: []}); drawConds(); }}, "+ On certain days"),
        el("button", {class: "btn sm", onclick: () => { S.conditions.push({type: "state", entity: "", is: "", not: ""}); drawConds(); }}, "+ When something is a certain state")),
      el("p", {class: "help"}, "All of these have to be true for it to go off. Hours can cross midnight, like 22:00 to 06:00.")),
    el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "Send it to"), picks,
      (META.speakers || []).length ? [el("label", {class: "f"}, "Say it out loud on" + (META.tts ? "" : " (needs a voice in AI settings)")), speakers] : null,
      el("label", {class: "check", style: "margin-top:8px"}, el("input", {type: "checkbox", checked: !!S.persistent, onchange: ev => { S.persistent = ev.target.checked; }}), el("span", {}, "Also add it to the Home Assistant notifications")),
      el("label", {class: "f"}, "Notification title"), inp("title", S, {placeholder: "same as the name if empty"}),
      el("label", {class: "f"}, "Priority on iPhone"), sel("priority", S, [["normal", "Normal"], ["time-sensitive", "Time sensitive (breaks through Focus)"]])),
    aiBox, srcBox,
    el("details", {class: "card"}, el("summary", {}, "More options"),
      el("label", {class: "f"}, "Longest message (characters)"), inp("max", S, {type: "number", min: 40, max: 1900}),
      el("label", {class: "f"}, "If the AI fails, send this instead"), inp("fallback", S, {placeholder: "the title if empty"}),
      el("label", {class: "f"}, "Don't send again within (minutes, 0 = no limit)"), inp("cooldown", S, {type: "number", min: 0})),
    el("div", {id: "msg", class: "small"}),
    el("div", {class: "row"}, el("button", {class: "btn primary", onclick: save}, "Save"), el("button", {class: "btn", onclick: showList}, "Back"),
      a && !a.__new ? confirmTap(el("button", {class: "btn danger"}, "Delete"), "Tap again to delete", async () => { const r = await api("alerts/delete", {id: a.id}); if (r.ok) load(); else say(r.error, true); }) : null));
}

/* ---------------- data sources ---------------- */
const KIND_HELP = {
  entity: "Hands the AI the current state of one thing, plus any extra details you list (like battery or humidity).",
  template: "For anything else. Write a Home Assistant template; whatever it prints is what the AI sees.",
  calendar: "The events coming up on one calendar, looked up fresh every time the alert goes off.",
  weather: "The forecast from one weather entity, looked up fresh every time.",
  todo: "The things still to do on one list, looked up fresh every time.",
  web: "This add-on fetches the page or feed on a timer and keeps the text where Home Assistant can read it. Pages that need a login, or build themselves with JavaScript, won't work."};

async function showSources(note) {
  const r = await api("alerts/sources");
  if (!(r && r.ok)) return fail((r && r.error) || "Could not reach the add-on.");
  const list = r.sources;
  app.replaceChildren(
    el("div", {class: "head"}, el("div", {}, el("h1", {}, "Data sources"),
      el("p", {class: "sub"}, "Information you can hand to any alert: the weather, a calendar, a to-do list, a sensor, a web page. Make a source once here, then tick it inside each alert that should know it."))),
    el("div", {class: "row"}, el("button", {class: "btn primary", onclick: () => editSource(null, r.kinds)}, "+ New data source"), el("button", {class: "btn", onclick: load}, "Back to alerts")),
    el("div", {id: "msg", class: "small"}),
    ...(list.length ? list.map(x => el("div", {class: "card acard"}, el("div", {class: "top"}, el("h2", {}, x.name)),
      el("div", {class: "small dim"}, x.kind_name + (x.kind === "web" ? ": " + x.url.replace(/^https?:\/\//, "").slice(0, 60) : x.entity ? ": " + nm(x.entity) : "")),
      el("div", {class: "small dim"}, x.used_by.length ? "Used by: " + x.used_by.join(", ") : "Not used by any alert yet"),
      x.error ? el("div", {class: "small bad"}, "Last fetch failed: " + x.error) : x.updated ? el("div", {class: "small dim"}, "Fetched " + new Date(x.updated).toLocaleString()) : null,
      el("div", {class: "row"}, el("button", {class: "btn sm", onclick: () => editSource(x, r.kinds)}, "Edit"))))
      : [el("div", {class: "card"}, el("p", {class: "dim"}, "No data sources yet. Make one, like “Weather” or “Family calendar”."))]));
  if (note) say(note);
}

function editSource(x, kinds) {
  const S = x ? JSON.parse(JSON.stringify(x)) : {name: "", kind: "entity", entity: "", attrs: [], template: "", days: 3, forecast: "daily", count: 5, url: "", path: "", refresh: 30, max: 1500};
  S.attrs = Array.isArray(S.attrs) ? S.attrs.join(", ") : (S.attrs || "");
  const dl = el("datalist", {id: "ents"}, META.entities.map(e => { const [id, n] = e.split("|"); return el("option", {value: id}, n); }));
  const inp = (key, props) => el("input", Object.assign({value: S[key] == null ? "" : S[key], oninput: ev => { S[key] = ev.target.value; }}, props || {}));
  const ent = ph => inp("entity", {list: "ents", placeholder: ph, autocomplete: "off"});
  const fields = el("div"), out = el("div"), lab = t => el("label", {class: "f"}, t);
  function draw() {
    const k = S.kind;
    fields.replaceChildren(el("div", {},
      k === "entity" ? [lab("What to read"), ent("start typing a name or entity id"), lab("Extra details to include (optional)"), inp("attrs", {placeholder: "e.g. battery, humidity (separate with commas)"})] : null,
      k === "template" ? [lab("Template"), el("textarea", {class: "mono", style: "min-height:110px", placeholder: "{{ states('sensor.x') }} and {{ state_attr('sensor.x', 'battery') }}", oninput: ev => { S.template = ev.target.value; }}, S.template)] : null,
      k === "calendar" ? [lab("Calendar"), ent("a calendar, like calendar.family"), lab("How many days ahead"), inp("days", {type: "number", min: 1, max: 14}), lab("Most events to show"), inp("count", {type: "number", min: 1, max: 30})] : null,
      k === "weather" ? [lab("Weather entity"), ent("like weather.home"), lab("Forecast"), el("select", {onchange: ev => { S.forecast = ev.target.value; }},
        [["daily", "Day by day"], ["twice_daily", "Day and night"], ["hourly", "Hour by hour"]].map(([v, l]) => el("option", {value: v, selected: S.forecast === v}, l))), lab("How many entries"), inp("count", {type: "number", min: 1, max: 24})] : null,
      k === "todo" ? [lab("List"), ent("a to-do list, like todo.shopping"), lab("Most items to show"), inp("count", {type: "number", min: 1, max: 40})] : null,
      k === "web" ? [lab("Web address"), inp("url", {placeholder: "https://…", autocapitalize: "off", autocorrect: "off"}), lab("Only this part (optional, for JSON)"), inp("path", {placeholder: "e.g. main.temp or items.0.title", autocapitalize: "off"}),
        lab("Fetch it every (minutes)"), inp("refresh", {type: "number", min: 5, max: 1440}), lab("Longest text to keep (characters)"), inp("max", {type: "number", min: 100, max: 4000})] : null,
      el("p", {class: "help"}, KIND_HELP[k])));
  }
  draw();
  const test = async ev => {
    ev.target.disabled = true; out.replaceChildren(el("p", {class: "dim"}, "Looking it up…"));
    const r = await api("alerts/sources/preview", Object.assign({}, S, {id: x ? x.id : ""})); ev.target.disabled = false;
    out.replaceChildren(r.ok ? el("div", {class: "card"}, el("b", {}, "This is what the AI would see right now:"), el("pre", {class: "mono", style: "white-space:pre-wrap;word-break:break-word;margin:8px 0 0"}, r.text))
      : el("div", {class: "card tone-bad"}, r.error));
  };
  const save = async ev => {
    ev.target.disabled = true; say("Saving…");
    const r = await api("alerts/sources/save", Object.assign({}, S, {id: x ? x.id : ""})); ev.target.disabled = false;
    if (!r.ok) { say(r.error, true); return; }
    const m = await api("alerts/meta"); if (m && m.ok) META.sources = m.sources;
    await showSources(S.name + " is saved." + ((r.warnings || []).length ? " " + r.warnings.join(" ") : ""));
  };
  app.replaceChildren(dl, el("div", {class: "head"}, el("h1", {}, x ? "Edit data source" : "New data source")),
    el("div", {class: "card"}, el("label", {class: "f", style: "margin-top:0"}, "Name"), inp("name", {placeholder: "e.g. Weather, Family calendar, Gas price"}),
      lab("What kind of information is it?"), el("select", {onchange: ev => { S.kind = ev.target.value; draw(); }}, (kinds || []).map(([v, l]) => el("option", {value: v, selected: S.kind === v}, l))),
      fields),
    out, el("div", {id: "msg", class: "small"}),
    el("div", {class: "row"}, el("button", {class: "btn", onclick: test}, "Show me what the AI would see"), el("button", {class: "btn primary", onclick: save}, "Save"), el("button", {class: "btn", onclick: () => showSources()}, "Back"),
      x ? confirmTap(el("button", {class: "btn danger"}, "Delete"), "Tap again to delete", async () => { const r = await api("alerts/sources/delete", {id: x.id}); if (r.ok) showSources(x.name + " is deleted."); else say(r.error, true); }) : null));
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
