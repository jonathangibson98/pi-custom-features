/* Shared by Announcements and Facts: the "When it runs" schedule.
   One place builds the YAML (triggers and conditions) and draws the panel, so both pages behave the same.
   Needs the page to define: el(), $(), picker() and ENT (the entity list). */
const SCHED = (() => {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const OPS = [["is", "is"], ["not", "is not"], ["above", "is above"], ["below", "is below"]];
  const DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
  const MODES = [["any", "Any of them"], ["all", "All of them"], ["none", "None of them"]];
  const clone = x => JSON.parse(JSON.stringify(x));
  /* the settings added on top of what the pages already had; older saved schedules just get these defaults */
  const extra = () => ({homeMode: "any", from: "", to: "", win2: {from: "", to: ""}, days: [], months: [], sun: "", only: [], gap: 0, atMore: [], sunEvent: "", sunOffset: 0, watchTo: "",
    timed: [], arrive: [], leave: [], trig: [], noTrigger: false, onStart: false, calEnt: "", calEvent: "start", calOffset: 0, atEntity: "", atOffset: 0, dom: "", weeks: ""});
  const fill = a => {
    const d = extra();
    for (const k of Object.keys(d)) if (a[k] === undefined || a[k] === null) a[k] = d[k];
    for (const k of ["home", "days", "only", "months", "atMore", "timed", "arrive", "leave", "trig"]) if (!Array.isArray(a[k])) a[k] = [];
    if (!a.win2 || typeof a.win2 !== "object") a.win2 = {from: "", to: ""};
    return a;
  };
  const isTime = t => /^\d{1,2}:\d{2}$/.test(t || "");
  const hms = t => t.padStart(5, "0") + ":00";
  const name = id => { const e = (typeof ENT !== "undefined" ? ENT : []).find(x => x.id === id); return e && e.name ? e.name : id; };

  const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"], WEEKEND = ["sat", "sun"];
  const timedList = a => (a.timed || []).filter(t => t && isTime(t.at));
  const partDays = d => (d || []).length > 0 && d.length < 7;
  const dayText = d => !partDays(d) ? "daily" : d.length === 5 && WEEKDAYS.every(x => d.includes(x)) ? "weekdays" : d.length === 2 && WEEKEND.every(x => d.includes(x)) ? "weekends" : DAYS.filter(x => d.includes(x[0])).map(x => x[1]).join(" ");
  const monthDays = v => [...new Set(String(v || "").split(/[^0-9]+/).map(Number).filter(n => n >= 1 && n <= 31))].sort((x, y) => x - y);
  /* minutes (negative = before) as Home Assistant's "-00:30:00" */
  const offset = v => { const m = Math.round(+v || 0); return (m < 0 ? "-" : "") + String(Math.floor(Math.abs(m) / 60)).padStart(2, "0") + ":" + String(Math.abs(m) % 60).padStart(2, "0") + ":00"; };
  const beforeAfter = v => { const m = Math.round(+v || 0); return m ? Math.abs(m) + " min " + (m < 0 ? "before " : "after ") : "at "; };


  /* ---------- the other trigger types ---------- */
  const secs = v => Math.max(0, Math.round(+v || 0));
  const forYaml = v => secs(v) > 0 ? `    for:\n      seconds: ${secs(v)}\n` : "";
  /* label, what each needs, and the YAML. Each one is complete only when its main field is filled. */
  const TRIG = {
    button: {label: "A button is pressed", ok: t => !!t.entity, yaml: t => {
      const multi = /^event\./.test(t.entity) && t.count;
      return `  - trigger: button.pressed\n    target:\n      entity_id: ${t.entity}\n` + (multi ? `    options:\n      press_count: ${q(t.count)}\n` : ""); },
      text: t => "when " + name(t.entity) + " is pressed" + (/^event\./.test(t.entity) && t.count ? " (" + (t.count === "1" ? "single" : t.count === "2" ? "double" : t.count + "x") + ")" : "")},
    numeric: {label: "A number goes above or below a value", ok: t => !!t.entity && (t.above !== "" && t.above != null || t.below !== "" && t.below != null), yaml: t =>
      `  - trigger: numeric_state\n    entity_id: ${t.entity}\n` + (t.attr ? `    attribute: ${t.attr}\n` : "") + (t.above !== "" && t.above != null ? `    above: ${+t.above}\n` : "") + (t.below !== "" && t.below != null ? `    below: ${+t.below}\n` : "") + forYaml(t.for),
      text: t => name(t.entity) + (t.above !== "" && t.above != null ? " goes above " + t.above : "") + (t.below !== "" && t.below != null ? " goes below " + t.below : "")},
    zone: {label: "Someone enters or leaves a zone", ok: t => !!t.entity && !!t.zone, yaml: t =>
      `  - trigger: zone\n    entity_id: ${t.entity}\n    zone: ${t.zone}\n    event: ${t.event === "leave" ? "leave" : "enter"}\n`,
      text: t => name(t.entity) + (t.event === "leave" ? " leaves " : " enters ") + name(t.zone)},
    event: {label: "An event fires", ok: t => !!(t.text || "").trim(), yaml: t => `  - trigger: event\n    event_type: ${q((t.text || "").trim())}\n`, text: t => "event " + t.text},
    webhook: {label: "A webhook is called", ok: t => true, yaml: t => `  - trigger: webhook\n    webhook_id: ${q(t.text || "")}\n    allowed_methods:\n      - POST\n      - GET\n    local_only: true\n`, text: t => "webhook " + (t.text || "(new id)")},
    template: {label: "A template becomes true", ok: t => !!(t.text || "").trim(), yaml: t => `  - trigger: template\n    value_template: ${q((t.text || "").trim())}\n` + forYaml(t.for), text: t => "template becomes true"},
    mqtt: {label: "An MQTT message arrives", ok: t => !!(t.text || "").trim(), yaml: t => `  - trigger: mqtt\n    topic: ${q((t.text || "").trim())}\n` + ((t.payload || "").trim() ? `    payload: ${q(t.payload.trim())}\n` : ""), text: t => "MQTT " + t.text},
    tag: {label: "A tag is scanned", ok: t => !!(t.text || "").trim(), yaml: t => `  - trigger: tag\n    tag_id: ${q((t.text || "").trim())}\n`, text: t => "tag " + t.text},
    sentence: {label: "A sentence is said to Assist", ok: t => !!(t.text || "").trim(), yaml: t => `  - trigger: conversation\n    command:\n      - ${q((t.text || "").trim())}\n`, text: t => "you say \"" + t.text + "\""},
    shutdown: {label: "Home Assistant shuts down", ok: t => true, yaml: t => `  - trigger: homeassistant\n    event: shutdown\n`, text: t => "when Home Assistant shuts down"}
  };
  const trigList = a => (a.trig || []).filter(t => t && TRIG[t.type] && TRIG[t.type].ok(t));
  const randomId = () => "ai_builder_" + Math.random().toString(36).slice(2, 10);

  /* ---------- YAML ---------- */
  const q = v => JSON.stringify(String(v));
  /* "is this entity on / home / has someone in it", by what kind of entity it is */
  function presence(e) {
    const d = e.split(".")[0];
    if (d === "zone") return {condition: "numeric_state", entity_id: e, above: 0};
    if (d === "person" || d === "device_tracker") return {condition: "state", entity_id: e, state: "home"};
    return {condition: "state", entity_id: e, state: "on"};
  }
  /* conditions as plain objects, in the order they are shown on the page */
  function conditions(a) {
    const C = [];
    /* a time with its own days: its trigger only counts on those days. Every other trigger (and Run now) passes. */
    const T = timedList(a), limited = T.map((t, i) => ({t, id: "timed_" + i})).filter(x => partDays(x.t.days));
    if (limited.length) C.push({condition: "or", conditions: [
      {condition: "not", conditions: [{condition: "trigger", id: limited.map(x => x.id)}]},
      ...limited.map(x => ({condition: "and", conditions: [{condition: "trigger", id: [x.id]}, {condition: "time", weekday: DAYS.map(d => d[0]).filter(d => x.t.days.includes(d))}]}))]});
    const md = monthDays(a.dom);
    if (md.length) C.push({condition: "template", value_template: "{{ now().day in [" + md.join(", ") + "] }}"});
    if (a.weeks === "odd" || a.weeks === "even") C.push({condition: "template", value_template: "{{ now().isocalendar()[1] % 2 == " + (a.weeks === "odd" ? 1 : 0) + " }}"});
    const home = a.home || [];
    if (home.length) {
      const list = home.map(presence);
      if (a.homeMode === "all") C.push(list.length === 1 ? list[0] : {condition: "and", conditions: list});
      else if (a.homeMode === "none") C.push({condition: "not", conditions: list});
      else C.push(list.length === 1 ? list[0] : {condition: "or", conditions: list});
    }
    const win = (f, t) => { const x = {condition: "time"}; if (isTime(f)) x.after = hms(f); if (isTime(t)) x.before = hms(t); return Object.keys(x).length > 1 ? x : null; };
    const w1 = win(a.from, a.to), w2 = a.win2 ? win(a.win2.from, a.win2.to) : null;
    if (w1 && w2) C.push({condition: "or", conditions: [w1, w2]});
    else if (w1 || w2) C.push(w1 || w2);
    if ((a.days || []).length && a.days.length < 7) C.push({condition: "time", weekday: DAYS.map(d => d[0]).filter(d => a.days.includes(d))});
    if ((a.months || []).length && a.months.length < 12) C.push({condition: "template", value_template: "{{ now().month in [" + [...a.months].sort((x, y) => x - y).join(", ") + "] }}"});
    if (a.sun === "day") C.push({condition: "state", entity_id: "sun.sun", state: "above_horizon"});
    if (a.sun === "night") C.push({condition: "state", entity_id: "sun.sun", state: "below_horizon"});
    for (const o of a.only || []) {
      if (!o.entity) continue;
      const op = o.op || (o.not ? "not" : "is");
      if (o.state === "" || o.state == null) continue;
      if (op === "above" || op === "below") {
        if (isNaN(+o.state)) continue;
        const c = {condition: "numeric_state", entity_id: o.entity}; if (o.attr) c.attribute = o.attr; c[op] = +o.state; C.push(c); continue;
      }
      const c = {condition: "state", entity_id: o.entity, state: String(o.state)};
      if (o.attr) c.attribute = o.attr;
      if (op === "is" && +o.for > 0) c.for = {minutes: Math.round(+o.for)};
      C.push(op === "not" ? {condition: "not", conditions: [c]} : c);
    }
    if (+a.gap > 0) C.push({condition: "template", value_template: "{{ this.attributes.last_triggered is none or (now() - this.attributes.last_triggered).total_seconds() >= " + Math.round(+a.gap) * 60 + " }}"});
    return C;
  }
  /* an object as YAML lines. Strings are double-quoted (JSON strings are valid YAML), numbers stay numbers. */
  function emit(o, pad) {
    let out = "";
    for (const [k, v] of Object.entries(o)) {
      if (Array.isArray(v) && v.length && typeof v[0] === "object") out += pad + k + ":\n" + v.map(x => pad + "  - " + emit(x, pad + "    ").trimStart()).join("");
      else if (Array.isArray(v)) out += pad + k + ":\n" + v.map(x => pad + "  - " + q(x) + "\n").join("");
      else if (v && typeof v === "object") out += pad + k + ":\n" + emit(v, pad + "  ");
      else out += pad + k + ": " + (typeof v === "number" ? v : q(v)) + "\n";
    }
    return out;
  }
  /* "conditions:\n  - ...", or "" when there are none */
  function conditionsYaml(a) {
    const C = conditions(a);
    return C.length ? "conditions:\n" + C.map(c => "  - " + emit(c, "    ").trimStart()).join("") : "";
  }
  /* the triggers, each one a block that starts with "  - trigger:" */
  function triggers(a) {
    const T = [];
    if (a.noTrigger) return T;
    if (+a.every > 0) {
      if (a.unit === "hours") T.push(`  - trigger: time_pattern\n    hours: "/${Math.min(23, Math.max(1, Math.round(+a.every)))}"\n    minutes: 0\n`);
      else T.push(`  - trigger: time_pattern\n    minutes: "/${Math.min(59, Math.max(1, Math.round(+a.every)))}"\n`);
    }
    if (isTime(a.at)) T.push(`  - trigger: time\n    at: "${hms(a.at)}"\n`);
    (a.atMore || []).filter(isTime).forEach(t => T.push(`  - trigger: time\n    at: "${hms(t)}"\n`));
    timedList(a).forEach((t, i) => T.push(`  - trigger: time\n    at: "${hms(t.at)}"\n    id: "timed_${i}"\n`));
    if (a.atEntity) T.push(`  - trigger: time\n    at:\n` + (+a.atOffset ? `      entity_id: ${a.atEntity}\n      offset: "${offset(a.atOffset)}"\n` : `      - ${a.atEntity}\n`));
    if ((a.arrive || []).length) T.push(`  - trigger: state\n    entity_id:\n` + a.arrive.map(e => `      - ${e}\n`).join("") + `    to: "home"\n    not_from:\n      - "unknown"\n      - "unavailable"\n`);
    if ((a.leave || []).length) T.push(`  - trigger: state\n    entity_id:\n` + a.leave.map(e => `      - ${e}\n`).join("") + `    from: "home"\n    not_to:\n      - "unknown"\n      - "unavailable"\n`);
    if (a.calEnt) T.push(`  - trigger: calendar\n    entity_id: ${a.calEnt}\n    event: ${a.calEvent === "end" ? "end" : "start"}\n` + (+a.calOffset ? `    offset: "${offset(a.calOffset)}"\n` : ""));
    if (a.onStart) T.push(`  - trigger: homeassistant\n    event: start\n`);
    if (a.sunEvent === "sunrise" || a.sunEvent === "sunset") {
      const m = Math.round(+a.sunOffset || 0), hh = String(Math.floor(Math.abs(m) / 60)).padStart(2, "0"), mm = String(Math.abs(m) % 60).padStart(2, "0");
      T.push(`  - trigger: sun\n    event: ${a.sunEvent}\n` + (m ? `    offset: "${m < 0 ? "-" : ""}${hh}:${mm}:00"\n` : ""));
    }
    if (a.watch) T.push(`  - trigger: state\n    entity_id: ${a.watch}\n` + (a.watchAttr ? `    attribute: ${a.watchAttr}\n` : "") + (a.watchTo ? `    to: ${q(a.watchTo)}\n` : "") + (+a.watchFor > 0 ? `    for:\n      seconds: ${Math.round(+a.watchFor)}\n` : ""));
    trigList(a).forEach(t => T.push(TRIG[t.type].yaml(t)));
    return T;
  }
  const hasTrigger = a => !!(a && (a.noTrigger || trigList(a).length || (+a.every > 0) || isTime(a.at) || (a.atMore || []).some(isTime) || timedList(a).length || a.atEntity || (a.arrive || []).length || (a.leave || []).length || a.calEnt || a.onStart || a.sunEvent || a.watch));

  /* ---------- plain-words summary ---------- */
  function when(a) {
    const p = [];
    if (a.noTrigger) return ["no trigger (you add it in Home Assistant)"];
    if (+a.every > 0) p.push("every " + Math.round(+a.every) + (a.unit === "hours" ? " h" : " min"));
    const times = [a.at, ...(a.atMore || [])].filter(isTime);
    if (times.length) p.push("daily at " + times.join(", "));
    timedList(a).forEach(t => p.push(dayText(t.days) + " at " + t.at));
    if (a.atEntity) p.push(beforeAfter(a.atOffset) + "the time in " + name(a.atEntity));
    if ((a.arrive || []).length) p.push("when " + a.arrive.map(name).join(" or ") + " gets home");
    if ((a.leave || []).length) p.push("when " + a.leave.map(name).join(" or ") + " leaves");
    if (a.calEnt) p.push(beforeAfter(a.calOffset) + "an event " + (a.calEvent === "end" ? "ends" : "starts") + " in " + name(a.calEnt));
    if (a.onStart) p.push("when Home Assistant starts");
    if (a.sunEvent) { const m = Math.round(+a.sunOffset || 0); p.push((m ? Math.abs(m) + " min " + (m < 0 ? "before " : "after ") : "at ") + a.sunEvent); }
    trigList(a).forEach(t => p.push(TRIG[t.type].text(t)));
    if (a.watch) p.push("when " + a.watch + (a.watchTo ? " changes to " + a.watchTo : " changes"));
    return p;
  }
  function only(a) {
    const p = [], n = (a.home || []).length;
    if (n) p.push((a.homeMode === "all" ? "all of " : a.homeMode === "none" ? "none of " : "any of ") + (n <= 3 ? a.home.map(name).join(", ") : n + " people/places") + " home");
    if (isTime(a.from) || isTime(a.to)) p.push((a.from || "00:00") + " to " + (a.to || "24:00") + (a.win2 && (isTime(a.win2.from) || isTime(a.win2.to)) ? " or " + (a.win2.from || "00:00") + " to " + (a.win2.to || "24:00") : ""));
    if ((a.months || []).length && a.months.length < 12) p.push([...a.months].sort((x, y) => x - y).map(m => MONTHS[m - 1]).join(" "));
    const md = monthDays(a.dom);
    if (md.length) p.push("on day " + md.join(", ") + " of the month");
    if (a.weeks) p.push(a.weeks + " weeks");
    if ((a.days || []).length && a.days.length < 7) p.push(DAYS.filter(d => a.days.includes(d[0])).map(d => d[1]).join(" "));
    if (a.sun) p.push(a.sun === "day" ? "daytime" : "after dark");
    const o = (a.only || []).filter(x => x.entity && x.state !== "" && x.state != null).length;
    if (o) p.push(o + " extra check" + (o > 1 ? "s" : ""));
    if (+a.gap > 0) p.push("at most every " + Math.round(+a.gap) + " min");
    return p;
  }
  const summary = a => {
    const w = when(a).join(" and ") || "no trigger set", o = only(a);
    return w + (o.length ? ", only if " + o.join(", ") : "");
  };

  /* ---------- who is home (also used for the default in Settings) ---------- */
  /* a: any object with .home (list of entity ids) and .homeMode ("any", "all", "none"), changed in place.
     o: {onChange(), defaultHome: [], defaultMode: "any"}. The default button shows only while the list is empty. */
  function homePicker(a, o) {
    const O = o || {}, box = el("div", {class: "sched-home"});
    if (!Array.isArray(a.home)) a.home = [];
    if (!MODES.some(m => m[0] === a.homeMode)) a.homeMode = "any";
    const upd = () => { if (O.onChange) O.onChange(); draw(); };
    function draw() {
      const people = (typeof ENT !== "undefined" ? ENT : []).filter(e => e.id.startsWith("person."));
      const mode = el("div", {class: "seg"}, MODES.map(([id, label]) => el("button", {type: "button", class: a.homeMode === id ? "on" : "", onclick: () => { a.homeMode = id; upd(); }}, label)));
      const chips = el("div", {class: "chips", style: "margin:8px 0"});
      people.forEach(p => {
        const on = a.home.includes(p.id);
        chips.append(el("button", {type: "button", class: "chip" + (on ? " on" : ""), onclick: () => { a.home = on ? a.home.filter(x => x !== p.id) : [...a.home, p.id]; upd(); }}, p.name || p.id));
      });
      const others = a.home.filter(x => !x.startsWith("person."));
      const more = el("details", {class: "sched-more"}, el("summary", {}, "Add a zone, device tracker or any on/off entity" + (others.length ? " (" + others.length + ")" : "")),
        picker(null, true, () => others, v => { a.home = [...a.home.filter(x => x.startsWith("person.")), ...v]; upd(); }),
        el("p", {class: "help"}, "A zone (like zone.home) counts when someone is in it. People and device trackers count when home. Anything else counts when on."));
      if (others.length) more.open = true;
      const dh = O.defaultHome || [];
      const defBtn = dh.length && !a.home.length
        ? el("button", {type: "button", class: "btn sm", style: "margin-top:6px", onclick: () => { a.home = [...dh]; a.homeMode = O.defaultMode || "any"; upd(); }}, "Use my defaults (" + (MODES.find(m => m[0] === (O.defaultMode || "any")) || MODES[0])[1].toLowerCase() + ": " + (dh.length <= 3 ? dh.map(name).join(", ") : dh.length + " picked") + ")") : null;
      box.replaceChildren(...[mode, chips, people.length ? null : el("p", {class: "help"}, "No person entities found. Use the box below."), more, defBtn,
        a.home.length ? el("div", {style: "margin-top:6px"}, el("button", {type: "button", class: "btn sm", onclick: () => { a.home = []; upd(); }}, "Clear the list")) : null,
        el("p", {class: "help"}, a.homeMode === "all" ? "Runs only when everyone you picked is home." : a.homeMode === "none" ? "Runs only when none of the ones you picked is home." : "Runs when at least one of the ones you picked is home.")].filter(Boolean));
    }
    draw();
    return box;
  }

  /* ---------- the panel ---------- */
  /* a: the schedule object (changed in place). opts: {onChange(), defaultHome: [] and defaultMode (the saved defaults from Facts > Settings)} */
  function panel(a, opts) {
    fill(a);
    const O = opts || {}, root = el("div", {class: "sched"});
    let tab = hasTrigger(a) || !only(a).length ? "when" : "only";
    const change = () => { if (O.onChange) O.onChange(); drawTop(); };
    const top = el("div", {class: "sched-top"}), tabs = el("div", {class: "seg sched-tabs"}), body = el("div", {class: "sched-body"});
    const counts = () => ({when: when(a).length, only: only(a).filter(x => !x.startsWith("at most")).length, limits: +a.gap > 0 ? 1 : 0});
    /* "Right now": ask Home Assistant whether each condition passes at this moment */
    const live = el("div", {class: "sched-live", style: "margin-top:12px;padding-top:10px;border-top:1px solid var(--line, rgba(255,255,255,.12))"});
    let liveT = null, liveSeq = 0;
    const liveNode = (n, depth) => [el("div", {style: "padding-left:" + depth * 14 + "px;margin-top:4px;font-size:.92em"},
      (n.ok === true ? "✅ " : n.ok === false ? "❌ " : "❔ ") + n.label + (n.note ? " (" + n.note + ")" : "")), ...(n.kids || []).flatMap(k => liveNode(k, depth + 1))];
    async function checkNow() {
      const my = ++liveSeq, C = conditions(a);
      if (!C.length) { live.replaceChildren(el("b", {}, "✅ Nothing blocks it right now"), el("p", {class: "help"}, "It has no conditions, so it runs whenever it triggers.")); return; }
      live.replaceChildren(el("span", {class: "dim small"}, "Checking against Home Assistant..."));
      const r = await api("conditions", {conditions: C});
      if (my !== liveSeq) return;
      if (!r || !r.ok) { live.replaceChildren(el("div", {class: "note bad"}, (r && r.error) || "Could not check them.")); return; }
      live.replaceChildren(
        el("b", {}, r.passing === true ? "✅ Passing right now: it would run" : r.passing === false ? "❌ Blocked right now: it would not run" : "❔ Not sure for some of them"),
        ...r.results.flatMap(n => liveNode(n, 0)),
        el("div", {style: "margin-top:8px"}, el("button", {type: "button", class: "btn sm", onclick: checkNow}, "Check again")),
        el("p", {class: "help"}, "Checked just now against Home Assistant, using what you have set here (even if it is not saved yet). Times use the add-on's clock."));
    }
    function drawTop() {
      const w = when(a), o = only(a);
      clearTimeout(liveT); liveT = setTimeout(checkNow, 500);
      top.replaceChildren(
        el("div", {class: "sched-line"}, el("b", {}, "Runs "), w.length ? w.join(" and ") : el("span", {class: "dim"}, "nothing yet. Set a repeat, a time or an entity on the When tab.")),
        o.length ? el("div", {class: "sched-line"}, el("b", {}, "Only if "), o.join(" · ")) : el("div", {class: "sched-line dim"}, "Always, whenever it triggers. Add limits on the Only if tab."), live);
      const c = counts();
      [...tabs.children].forEach(b => { const n = c[b.dataset.t]; b.firstChild.nodeValue = b.dataset.l + (n ? " · " + n : ""); });
    }
    [["when", "When"], ["only", "Only if"], ["limits", "Limits"]].forEach(([id, label]) => {
      const b = el("button", {type: "button", "data-t": id, "data-l": label, class: tab === id ? "on" : "", onclick: () => { tab = id; [...tabs.children].forEach(x => x.classList.toggle("on", x.dataset.t === id)); drawBody(); }}, label);
      tabs.append(b);
    });

    const field = (label, ...kids) => el("div", {class: "sched-f"}, el("label", {class: "l"}, label), ...kids);
    const num = (get, set, w) => { const i = el("input", {type: "number", min: 0, step: 1, value: get() || 0, style: "width:" + (w || 90) + "px"}); i.oninput = () => { set(i.value === "" ? 0 : +i.value); change(); }; return i; };

    function drawWhen() {
      const un = el("select", {style: "width:auto"}, el("option", {value: "minutes"}, "minutes"), el("option", {value: "hours"}, "hours"));
      un.value = a.unit === "minutes" ? "minutes" : "hours"; un.onchange = () => { a.unit = un.value; change(); };
      /* one list on screen. Every-day times are saved in at / atMore as before, times with their own days in timed. */
      const rows = [...[a.at, ...a.atMore].filter((t, i) => i > 0 || t).map(t => ({at: t, days: []})), ...a.timed.map(t => ({at: t.at, days: [...(t.days || [])], pick: partDays(t.days) && !["weekdays", "weekends"].includes(dayText(t.days))}))];
      const save = () => {
        const every = rows.filter(r => !partDays(r.days)).map(r => r.at);
        a.at = every[0] || ""; a.atMore = every.slice(1); a.timed = rows.filter(r => partDays(r.days)).map(r => ({at: r.at, days: r.days})); change();
      };
      const times = el("div", {});
      const drawTimes = () => times.replaceChildren(...rows.map((r, i) => {
        const inp = el("input", {type: "time", value: r.at || "", style: "max-width:150px"}); inp.onchange = () => { r.at = inp.value; save(); };
        const kind = el("select", {style: "width:auto"}, [["all", "Every day"], ["weekdays", "Weekdays"], ["weekends", "Weekends"], ["pick", "Pick days"]].map(([v, l]) => el("option", {value: v}, l)));
        kind.value = r.pick ? "pick" : !partDays(r.days) ? "all" : ["weekdays", "weekends"].includes(dayText(r.days)) ? dayText(r.days) : "pick";
        kind.onchange = () => { r.pick = kind.value === "pick"; r.days = kind.value === "weekdays" ? [...WEEKDAYS] : kind.value === "weekends" ? [...WEEKEND] : kind.value === "all" ? [] : r.days; save(); drawTimes(); };
        const chips = kind.value === "pick" ? el("div", {class: "chips", style: "margin-top:6px"}, DAYS.map(([id, label]) => el("button", {type: "button", class: "chip" + (r.days.includes(id) ? " on" : ""), onclick: ev => {
          r.days = r.days.includes(id) ? r.days.filter(x => x !== id) : [...r.days, id]; ev.currentTarget.classList.toggle("on"); save(); }}, label))) : "";
        return el("div", {style: "margin-top:6px"}, el("div", {class: "inline"}, inp, kind, el("button", {type: "button", class: "btn sm", onclick: () => { rows.splice(i, 1); save(); drawTimes(); }}, "Remove")), chips);
      }));
      drawTimes();
      const addTimes = list => { rows.push(...list); save(); drawTimes(); };
      const sunEv = el("select", {style: "width:auto"}, [["", "Off"], ["sunrise", "Sunrise"], ["sunset", "Sunset"]].map(([v, l]) => el("option", {value: v}, l)));
      sunEv.value = a.sunEvent || ""; sunEv.onchange = () => { a.sunEvent = sunEv.value; change(); };
      const watchOpts = el("div", {class: "inline", style: "margin-top:8px"});
      const drawWatchOpts = () => {
        watchOpts.replaceChildren(); if (!a.watch) return;
        const attr = el("input", {value: a.watchAttr || "", placeholder: "attribute (blank = state)", style: "max-width:230px"}); attr.oninput = () => { a.watchAttr = attr.value.trim(); change(); };
        const to = el("input", {value: a.watchTo || "", placeholder: "only when it becomes... (blank = any change)", style: "max-width:300px;margin-bottom:6px"}); to.oninput = () => { a.watchTo = to.value.trim(); change(); };
        watchOpts.append(to, attr, el("span", {class: "dim small"}, "after it has held for"), num(() => a.watchFor, v => a.watchFor = Math.max(0, Math.round(v))), el("span", {class: "dim small"}, "seconds"));
      };
      drawWatchOpts();
      const offsetBox = key => el("input", {type: "number", step: 5, value: a[key] || 0, style: "width:90px", oninput: ev => { a[key] = ev.target.value === "" ? 0 : +ev.target.value; change(); }});
      const who = key => {
        const people = (typeof ENT !== "undefined" ? ENT : []).filter(e => e.id.startsWith("person."));
        return el("div", {class: "chips"}, people.map(p => el("button", {type: "button", class: "chip" + (a[key].includes(p.id) ? " on" : ""), onclick: ev => {
          a[key] = a[key].includes(p.id) ? a[key].filter(x => x !== p.id) : [...a[key], p.id]; ev.currentTarget.classList.toggle("on"); change(); }}, p.name || p.id)));
      };
      const calEv = el("select", {style: "width:auto"}, [["start", "starts"], ["end", "ends"]].map(([v, l]) => el("option", {value: v}, l)));
      calEv.value = a.calEvent || "start"; calEv.onchange = () => { a.calEvent = calEv.value; change(); };
      const start = el("input", {type: "checkbox", checked: !!a.onStart}); start.onchange = () => { a.onStart = start.checked; change(); };
      /* the other trigger types: one card per trigger */
      const trigBox = el("div", {});
      const drawTrigs = () => {
        trigBox.replaceChildren(...a.trig.map((t, i) => {
          const type = el("select", {style: "width:auto;max-width:100%"}, Object.entries(TRIG).map(([k, v]) => el("option", {value: k}, v.label))); type.value = t.type;
          type.onchange = () => { const keep = t.entity; Object.keys(t).forEach(k => delete t[k]); t.type = type.value; if (t.type === "webhook") t.text = randomId(); change(); drawTrigs(); };
          const txt = (ph, key, w) => { const x = el("input", {value: t[key] || "", placeholder: ph, style: "max-width:" + (w || 320) + "px;margin-top:6px"}); x.oninput = () => { t[key] = x.value; change(); }; return x; };
          const nb = (ph, key) => { const x = el("input", {type: "number", step: "any", value: t[key] ?? "", placeholder: ph, style: "width:120px"}); x.oninput = () => { t[key] = x.value === "" ? "" : +x.value; change(); }; return x; };
          const pick = (doms, key) => picker(doms, false, () => t[key] ? [t[key]] : [], v => { t[key] = v[0] || ""; change(); if (t.type === "button") drawTrigs(); });
          const forBox = () => el("div", {class: "inline", style: "margin-top:6px"}, el("span", {class: "dim small"}, "only after it has held for"), num(() => t.for, v => t.for = secs(v), 70), el("span", {class: "dim small"}, "seconds"));
          let f = [];
          if (t.type === "button") {
            const c = el("select", {style: "width:auto;margin-top:6px"}, [["", "Any press"], ["1", "Single press"], ["2", "Double press"], ["3", "Triple press"]].map(([v, l]) => el("option", {value: v}, l)));
            c.value = t.count || ""; c.onchange = () => { t.count = c.value; change(); };
            f = [pick(["button", "input_button", "event"], "entity"), /^event\./.test(t.entity || "") ? c : el("p", {class: "help"}, "Pick a button, a button helper, or a remote's button (event) entity. Event entities can be limited to single, double or triple presses.")];
          } else if (t.type === "numeric") {
            f = [pick(null, "entity"), el("div", {class: "inline", style: "margin-top:6px"}, el("span", {class: "dim small"}, "above"), nb("a number", "above"), el("span", {class: "dim small"}, "below"), nb("a number", "below")), txt("attribute (blank = state)", "attr", 220), forBox()];
          } else if (t.type === "zone") {
            const ev = el("select", {style: "width:auto;margin-top:6px"}, [["enter", "enters"], ["leave", "leaves"]].map(([v, l]) => el("option", {value: v}, l))); ev.value = t.event || "enter"; ev.onchange = () => { t.event = ev.value; change(); };
            f = [pick(["person", "device_tracker"], "entity"), ev, pick(["zone"], "zone")];
          } else if (t.type === "event") f = [txt("event name, like my_custom_event", "text")];
          else if (t.type === "webhook") f = [txt("webhook id", "text"), el("p", {class: "help"}, "Call it at http://your-home-assistant:8123/api/webhook/ plus this id. Only local network calls are accepted.")];
          else if (t.type === "template") f = [txt("{{ states('sensor.x') | float > 5 }}", "text", 420), forBox()];
          else if (t.type === "mqtt") f = [txt("topic, like home/door", "text"), txt("payload (blank = any)", "payload", 240)];
          else if (t.type === "tag") f = [txt("tag id", "text")];
          else if (t.type === "sentence") f = [txt("a sentence, like movie time", "text"), el("p", {class: "help"}, "Say or type it to Assist. Use [brackets] for optional words and {name} for a wildcard.")];
          else f = [el("p", {class: "help"}, "Runs when Home Assistant is shutting down. There is nothing to pick.")];
          return el("div", {class: "card sub", style: "margin-top:8px"}, el("div", {class: "inline"}, type, el("button", {type: "button", class: "btn sm", onclick: () => { a.trig.splice(i, 1); change(); drawTrigs(); }}, "Remove")), ...f);
        }));
      };
      drawTrigs();
      const addTrig = el("select", {style: "width:auto;margin-top:8px"}, el("option", {value: ""}, "+ Add another kind of trigger..."), ...Object.entries(TRIG).map(([k, v]) => el("option", {value: k}, v.label)));
      addTrig.onchange = () => { if (!addTrig.value) return; const t = {type: addTrig.value}; if (t.type === "webhook") t.text = randomId(); a.trig.push(t); addTrig.value = ""; change(); drawTrigs(); };
      const none = el("input", {type: "checkbox", checked: !!a.noTrigger}); none.onchange = () => { a.noTrigger = none.checked; change(); drawWhen(); };
      const noneBox = el("label", {class: "check", style: "margin-bottom:8px"}, none, el("span", {}, "No trigger: I'll add it myself in the automation"));
      if (a.noTrigger) { body.replaceChildren(noneBox, el("p", {class: "help"}, "The automation is created with an empty trigger list, so it never starts by itself until you add a trigger in Settings > Automations. Run now still works. The conditions on the Only if tab are still added.")); return; }
      body.replaceChildren(
        noneBox,
        el("p", {class: "help"}, "Pick one or more ways to start it. They all work at the same time."),
        field("Repeat every", el("div", {class: "inline"}, num(() => a.every, v => a.every = v), un), el("p", {class: "help"}, "0 turns the repeat off. Minutes up to 59, hours up to 23.")),
        field("At these times", times, el("div", {class: "inline", style: "margin-top:6px"},
          el("button", {type: "button", class: "btn sm", onclick: () => addTimes([{at: "", days: []}])}, "Add a time"),
          el("button", {type: "button", class: "btn sm", onclick: () => addTimes([{at: "07:00", days: [...WEEKDAYS]}, {at: "10:00", days: [...WEEKEND]}])}, "Add weekday + weekend times")),
          el("p", {class: "help"}, "Each time can have its own days, like 07:00 on weekdays and 10:00 on weekends. Leave the days on the Only if tab empty when you use this, because those limit every trigger.")),
        field("At sunrise or sunset", el("div", {class: "inline"}, sunEv, el("input", {type: "number", step: 5, value: a.sunOffset || 0, style: "width:90px", oninput: ev => { a.sunOffset = ev.target.value === "" ? 0 : +ev.target.value; change(); }}), el("span", {class: "dim small"}, "minutes (negative = before)")),
          el("p", {class: "help"}, "Example: sunset with -30 runs half an hour before sunset.")),
        field("When someone gets home", who("arrive")),
        field("When someone leaves", who("leave")),
        field("Around a calendar event", picker(["calendar"], false, () => a.calEnt ? [a.calEnt] : [], v => { a.calEnt = v[0] || ""; change(); }),
          el("div", {class: "inline", style: "margin-top:6px"}, el("span", {class: "dim small"}, "when an event"), calEv, offsetBox("calOffset"), el("span", {class: "dim small"}, "minutes (negative = before)"))),
        field("At a time held in an entity", picker(["input_datetime", "sensor"], false, () => a.atEntity ? [a.atEntity] : [], v => { a.atEntity = v[0] || ""; change(); }),
          el("div", {class: "inline", style: "margin-top:6px"}, offsetBox("atOffset"), el("span", {class: "dim small"}, "minutes (negative = before)")),
          el("p", {class: "help"}, "A time helper, or a timestamp sensor such as your phone's next alarm.")),
        field("When this entity changes", picker(null, false, () => a.watch ? [a.watch] : [], v => { a.watch = v[0] || ""; drawWatchOpts(); change(); }), watchOpts),
        field("Restarts", el("label", {class: "check"}, start, el("span", {}, "Also run when Home Assistant starts"))),
        field("More kinds of trigger", trigBox, addTrig, el("p", {class: "help"}, "Button pressed, a number crossing a value, entering a zone, an event, a webhook, a template, an MQTT message, a tag, an Assist sentence, or Home Assistant shutting down.")));
    }

    function drawOnly() {
      /* 1. people */
      const homeBox = field("Who is home", homePicker(a, {onChange: change, defaultHome: O.defaultHome, defaultMode: O.defaultMode}));

      /* 2. time window + days */
      const tf = el("input", {type: "time", value: a.from || "", style: "max-width:140px"}), tt = el("input", {type: "time", value: a.to || "", style: "max-width:140px"});
      tf.onchange = () => { a.from = tf.value; change(); }; tt.onchange = () => { a.to = tt.value; change(); };
      const days = el("div", {class: "chips", style: "margin-top:6px"}, DAYS.map(([id, label]) => el("button", {type: "button", class: "chip" + (a.days.includes(id) ? " on" : ""), onclick: ev => {
        a.days = a.days.includes(id) ? a.days.filter(x => x !== id) : [...a.days, id]; ev.currentTarget.classList.toggle("on"); change(); }}, label)));
      const t2f = el("input", {type: "time", value: a.win2.from || "", style: "max-width:140px"}), t2t = el("input", {type: "time", value: a.win2.to || "", style: "max-width:140px"});
      t2f.onchange = () => { a.win2.from = t2f.value; change(); }; t2t.onchange = () => { a.win2.to = t2t.value; change(); };
      const timeBox = field("Time of day and days", el("div", {class: "inline"}, el("span", {class: "dim small"}, "between"), tf, el("span", {class: "dim small"}, "and"), tt,
        el("button", {type: "button", class: "btn sm", onclick: () => { a.from = a.to = ""; tf.value = tt.value = ""; change(); }}, "Clear")), days,
        el("div", {class: "inline", style: "margin-top:8px"}, el("span", {class: "dim small"}, "or also between"), t2f, el("span", {class: "dim small"}, "and"), t2t),
        el("div", {class: "chips", style: "margin-top:6px"}, MONTHS.map((label, i) => el("button", {type: "button", class: "chip" + (a.months.includes(i + 1) ? " on" : ""), onclick: ev => {
          a.months = a.months.includes(i + 1) ? a.months.filter(x => x !== i + 1) : [...a.months, i + 1]; ev.currentTarget.classList.toggle("on"); change(); }}, label))),
        el("p", {class: "help"}, "Leave the days and months empty for all of them. A window can cross midnight, like 22:00 to 06:00. The second window is for things like morning and evening."));

      /* 3. daylight */
      const sun = el("div", {class: "seg"}, [["", "Any time"], ["day", "Daytime only"], ["night", "After dark only"]].map(([id, label]) => el("button", {type: "button", class: (a.sun || "") === id ? "on" : "", onclick: () => { a.sun = id; change(); drawOnly(); }}, label)));
      const sunBox = field("Daylight", sun);

      /* 4. extra entity checks */
      const rows = el("div", {});
      const drawRows = () => {
        rows.replaceChildren(...a.only.map((o, i) => {
          const op = el("select", {style: "width:auto"}, OPS.map(([v, l]) => el("option", {value: v}, l))); op.value = o.op || (o.not ? "not" : "is");
          op.onchange = () => { o.op = op.value; o.not = op.value === "not"; change(); drawRows(); };
          const num_ = op.value === "above" || op.value === "below";
          const st = el("input", {value: o.state || "", placeholder: num_ ? "a number, like 75" : "state, like on or home", style: "max-width:200px"}); st.oninput = () => { o.state = st.value.trim(); change(); };
          const at_ = el("input", {value: o.attr || "", placeholder: "attribute (blank = state)", style: "max-width:200px"}); at_.oninput = () => { o.attr = at_.value.trim(); change(); };
          const forBox = op.value === "is" ? [el("span", {class: "dim small"}, "for at least"), num(() => o.for, v => o.for = Math.max(0, Math.round(v)), 70), el("span", {class: "dim small"}, "min")] : [];
          return el("div", {class: "card sub", style: "margin-top:8px"}, picker(null, false, () => o.entity ? [o.entity] : [], v => { o.entity = v[0] || ""; change(); }),
            el("div", {class: "inline", style: "margin-top:6px"}, op, st, at_), el("div", {class: "inline", style: "margin-top:6px"}, ...forBox, el("button", {type: "button", class: "btn sm", onclick: () => { a.only.splice(i, 1); change(); drawRows(); }}, "Remove")));
        }));
      };
      drawRows();
      const extraBox = field("Other things that must be true", rows, el("button", {type: "button", class: "btn sm", style: "margin-top:8px", onclick: () => { a.only.push({entity: "", state: "", not: false}); drawRows(); }}, "+ Add a check"),
        el("p", {class: "help"}, "For example a switch is on, a media player is not playing, or a temperature is above 75. All of them must be true."));
      const dom = el("input", {value: a.dom || "", placeholder: "like 1, 15", style: "max-width:200px"}); dom.oninput = () => { a.dom = dom.value; change(); };
      const weeks = el("select", {style: "width:auto"}, [["", "Every week"], ["odd", "Odd week numbers"], ["even", "Even week numbers"]].map(([v, l]) => el("option", {value: v}, l)));
      weeks.value = a.weeks || ""; weeks.onchange = () => { a.weeks = weeks.value; change(); };
      const dateBox = field("Days of the month", dom, el("p", {class: "help"}, "Empty means every day."));
      const weekBox = field("Every other week", weeks, el("p", {class: "help"}, "Uses the calendar week number. A 53-week year gives two odd weeks in a row."));
      body.replaceChildren(homeBox, timeBox, dateBox, weekBox, sunBox, extraBox);
    }

    function drawLimits() {
      body.replaceChildren(
        el("p", {class: "help"}, "Extra brakes so it does not run too often."),
        field("At most once every (minutes)", num(() => a.gap, v => a.gap = Math.max(0, Math.round(v))),
          el("p", {class: "help"}, "0 means no limit. Counts from the last time this automation ran, so a busy trigger such as an entity changing a lot cannot spam you.")));
    }
    function drawBody() { (tab === "when" ? drawWhen : tab === "only" ? drawOnly : drawLimits)(); }
    drawTop(); drawBody();
    root.append(top, tabs, body);
    return root;
  }

  return {DAYS, MONTHS, OPS, extra, fill, clone, conditions, conditionsYaml, triggers, hasTrigger, summary, panel, homePicker};
})();
