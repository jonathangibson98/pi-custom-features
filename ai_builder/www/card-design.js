/* Click-to-style controls, no-AI starters and the dashboard preview for the Cards page. Uses E, cur, $ and friends from cards.js. */
(function () {
  const SLIDERS = [["height", "Height", 60, 800, 5, "px"], ["padding", "Inside cushion", 0, 60, 2, "px"], ["margin", "Outside gap", 0, 40, 2, "px"],
    ["radius", "Corner roundness", 0, 40, 2, "px"], ["zoom", "Content size", 60, 200, 5, "%"], ["opacity", "Background strength", 0, 100, 2, "%"],
    ["blur", "Background blur", 0, 30, 1, "px"], ["border", "Border thickness", 0, 8, 1, "px"]];
  const CHIPS = [["width", "Width", [["1", "1 column"], ["2", "2 columns"], ["3", "3 columns"], ["full", "Full width"]]],
    ["align", "Text lines up", [["left", "Left"], ["center", "Center"], ["right", "Right"]]],
    ["vcenter", "Up and down", [["yes", "Center it"]]],
    ["overflow", "If it doesn't fit", [["hidden", "Cut off"], ["auto", "Scroll"]]],
    ["shadow", "Shadow", [["none", "None"], ["soft", "Soft"], ["strong", "Strong"]]]];
  const COLOURS = [["bg", "Background colour"], ["text", "Text colour"], ["borderColor", "Border colour"]];
  const PRESETS = [["Compact", {padding: 6, margin: 0, radius: 10, zoom: 90}], ["Roomy", {padding: 20, margin: 6, radius: 18}],
    ["TV big", {padding: 16, zoom: 130, align: "center"}], ["Glass", {bg: "#ffffff", opacity: 6, radius: 16, blur: 10, border: 1, borderColor: "#3a3f4b"}]];
  let D = {}, title = null, seconds = null, timer = null, job = Promise.resolve();

  function parsed() {
    try { return jsyaml.load($("#yaml").value) || null; } catch (e) { return null; }
  }
  const target = c => c && c.type === "conditional" && c.card ? c.card : c;
  function readDesign() {
    const t = target(parsed()) || {};
    let st = (t.card_mod || {}).style;
    if (st && typeof st === "object") st = st["."];
    const re = /\/\* aib-design:start (\{[^\n]*?\}) \*\//;
    const m = re.exec(typeof t.content === "string" ? t.content : "") || re.exec(st || "");
    D = {};
    if (m) { try { D = JSON.parse(m[1]); } catch (e) { D = {}; } }
    title = null; seconds = null;
    return t;
  }

  async function send() {
    const before = $("#yaml").value, m = $("#dmsg");
    const r = await api("cards/design", {yaml: before, design: D, title: title, seconds: seconds});
    if ($("#yaml").value !== before) return;
    if (!r.ok) { m.className = "msg bad"; m.textContent = r.error; return; }
    $("#yaml").value = E.yaml = r.yaml; E.needs = r.needs || [];
    m.className = "msg ok"; m.textContent = "Applied. Save to keep it.";
    drawNotes(); markDirty();
  }
  function changed() {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; job = job.then(send); }, 350);
  }
  window.designFlush = () => {
    if (timer) { clearTimeout(timer); timer = null; job = job.then(send); }
    return job;
  };

  /* ---------- one-tap rewrites of the card's own HTML ---------- */
  const SPLIT = /<\/span>\s*-\s*(\{\{[^{}]*\}\})\s*<\/div>/;
  function splitColumns(body) {
    const row = /<div class="([\w-]+)"><span[^>]*>[^<]*<\/span>\s*-\s*\{\{/.exec(body);
    if (!row || !body.includes("</style>")) return body;
    return body.replace(SPLIT, "</span><span>$1</span></div>")
      .replace("</style>", "." + row[1] + " { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); column-gap: 12px; } ." + row[1] + " > span { overflow: hidden; text-overflow: ellipsis; } </style>");
  }
  /* animation names are shared by every card on a view, so two cards with the same name break each other */
  const shared = body => [...new Set([...body.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1]))].filter(n => !/-aib[0-9a-z]{4}$/.test(n));
  function ownAnimations(body) {
    const tag = "-aib" + Math.random().toString(36).slice(2, 6).padEnd(4, "0");
    shared(body).forEach(n => { body = body.replace(new RegExp("((?:@keyframes|animation(?:-name)?:)\\s+)" + n + "(?![\\w-])", "g"), "$1" + n + tag); });
    return body;
  }
  async function rewrite(fn) {
    await designFlush();
    const cfg = parsed(), t = target(cfg);
    if (!t || typeof t.content !== "string") return;
    t.content = fn(t.content);
    $("#yaml").value = E.yaml = jsyaml.dump(cfg, {lineWidth: -1});
    markDirty(); drawControls();
    $("#dmsg").className = "msg ok"; $("#dmsg").textContent = "Done. Check the preview, then Save.";
  }

  function drawControls() {
    const t = readDesign(), box = $("#dcontrols");
    box.replaceChildren();
    const redraw = () => { const keep = title; draw(); title = keep; };
    box.append(el("div", {class: "row chips"},
      ...PRESETS.map(p => el("button", {class: "btn sm", onclick: () => { Object.assign(D, p[1]); redraw(); changed(); }}, p[0])),
      el("button", {class: "btn sm danger", onclick: () => { D = {}; redraw(); changed(); }}, "Reset all")));
    const name = el("input", {value: t.title || "", maxlength: 120, placeholder: "No title"});
    name.oninput = () => { title = name.value; changed(); };
    box.append(el("div", {class: "dctl"}, el("label", {class: "l"}, "Title on the card"), name));
    const body = typeof t.content === "string" ? t.content : "";
    const fixes = [];
    if (SPLIT.test(body)) fixes.push(["Names and places in 2 columns", splitColumns]);
    if (shared(body).length) fixes.push(["Fix overlapping text", ownAnimations]);
    if (fixes.length) box.append(el("div", {class: "row chips"}, fixes.map(([text, fn]) => el("button", {class: "btn sm", onclick: () => rewrite(fn)}, text))));
    const turn = /\{%-?\s*set\s+(?:seconds_per_\w+\s*=\s*|duration\s*=[^%}]*?\*\s*)(\d+)(?=\s*-?%\})/.exec(body);
    if (turn) {
      const val = el("b", {}, turn[1] + "s"), r = el("input", {type: "range", min: 2, max: 60, step: 1, "aria-label": "Seconds per item"});
      r.value = turn[1];
      r.oninput = () => { seconds = +r.value; val.textContent = r.value + "s"; changed(); };
      box.append(el("div", {class: "dctl"}, el("div", {class: "top"}, el("span", {}, "Seconds per item (higher = slower)"), val), r));
    }
    function draw() {
      [...box.querySelectorAll("[data-d]")].forEach(x => x.remove());
      CHIPS.forEach(([key, label, opts]) => {
        box.append(el("div", {class: "dctl", "data-d": "1"}, el("label", {class: "l"}, label), el("div", {class: "row chips"},
          ...[["", "As is"]].concat(opts).map(([v, text]) => el("button", {class: "btn sm" + ((D[key] || "") === v ? " on" : ""), onclick: () => {
            if (v) D[key] = v; else delete D[key];
            redraw(); changed();
          }}, text)))));
      });
      SLIDERS.forEach(([key, label, min, max, step, unit]) => {
        const off = min - step, show = () => key in D ? D[key] + unit : "As is";
        const val = el("input", {type: "text", class: "dval", inputmode: "numeric", "aria-label": label + " (type a number)"});
        const r = el("input", {type: "range", min: off, max: max, step: step, "aria-label": label});
        const sync = () => { val.value = show(); r.value = key in D ? D[key] : off; };
        const setTo = n => {   /* not a number means "as is"; typed numbers are kept between the smallest and largest value */
          if (!isFinite(n)) delete D[key]; else D[key] = Math.max(min, Math.min(max, Math.round(n)));
          sync(); changed();
        };
        r.oninput = () => setTo(+r.value <= off ? NaN : +r.value);
        val.onfocus = () => { val.value = key in D ? D[key] : ""; setTimeout(() => val.select(), 0); };
        val.onchange = () => { const t = val.value.trim(); if (t === "") delete D[key]; else if (/^-?\d+(\.\d+)?/.test(t)) setTo(parseFloat(t)); sync(); changed(); };
        val.onkeydown = e => { if (e.key === "Enter") val.blur(); };
        val.onblur = sync;
        /* the buttons move by 5; from "As is" the first + lands on the smallest value */
        const nudge = d => () => { const cur = key in D ? D[key] : null; setTo(cur === null ? (d > 0 ? min : NaN) : cur + d < min ? NaN : cur + d); };
        const minus = el("button", {class: "btn sm stp", type: "button", "aria-label": label + " minus 5", onclick: nudge(-5)}, "\u2212");
        const plus = el("button", {class: "btn sm stp", type: "button", "aria-label": label + " plus 5", onclick: nudge(5)}, "+");
        sync();
        box.append(el("div", {class: "dctl", "data-d": "1"}, el("div", {class: "top"}, el("span", {}, label), val), el("div", {class: "srow"}, minus, r, plus)));
      });
      COLOURS.forEach(([key, label]) => {
        const pick = el("input", {type: "color", "aria-label": label});
        pick.value = D[key] || "#ffffff";
        const state = el("button", {class: "btn sm", disabled: !(key in D), onclick: () => { delete D[key]; redraw(); changed(); }}, key in D ? "Back to as is" : "As is");
        pick.oninput = () => { D[key] = pick.value; state.disabled = false; state.textContent = "Back to as is"; changed(); };
        box.append(el("div", {class: "dctl row", "data-d": "1"}, el("span", {class: "grow"}, label), pick, state));
      });
    }
    draw();
  }

  /* ---------- where to preview ---------- */
  async function loadViews() {
    const r = await api("cards/views");
    const sel = $("#dwhere"), keep = sel.value;
    sel.replaceChildren(el("option", {value: ""}, E.link ? "Where it already is (" + E.link.title + ")" : "The card by itself"),
      ...(E.link ? [el("option", {value: "alone"}, "The card by itself")] : []),
      ...(r.views || []).map(v => el("option", {value: JSON.stringify({url: v.url, view: v.view})}, v.label)));
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
    const sw = $("#swhere"), kp = sw.value;
    sw.replaceChildren(el("option", {value: ""}, "Pick a dashboard view"), ...(r.views || []).map(v => el("option", {value: JSON.stringify({url: v.url, view: v.view})}, v.label)));
    if ([...sw.options].some(o => o.value === kp)) sw.value = kp;
  }
  /* the Put it on my dashboard box: a card already on a dashboard is updated by Save, so it only says where it is */
  function drawSend() {
    const has = !!($("#yaml").value || "").trim();
    $("#sendsec").hidden = !has;
    $("#sendform").hidden = !!E.link;
    $("#sendnote").textContent = E.link ? "This card is on your " + E.link.title + " dashboard. Saving here keeps it up to date." :
      "Adds this card to the end of the view you pick. After that, saving here keeps the dashboard card up to date. A copy of the dashboard is kept first so you can undo it in Dashboards.";
  }
  $("#sendbtn").onclick = async () => {
    const m = $("#sendmsg"), w = $("#swhere").value;
    if (!w) { m.className = "msg warn"; m.textContent = "Pick a dashboard view first."; return; }
    const b = $("#sendbtn"); b.disabled = true; m.className = "msg"; m.textContent = "Saving, then adding it...";
    try {
      await designFlush();
      if (dirty || !cur.saved) await $("#save").onclick();
      if (!cur.saved) { m.className = "msg bad"; m.textContent = "It could not be saved, so it was not sent."; return; }
      if (E.link) { m.className = "msg ok"; m.textContent = "It was already on a dashboard and was updated."; drawSend(); return; }
      const r = await api("cards/library/send", Object.assign({id: cur.id}, JSON.parse(w)));
      if (!r.ok) { m.className = "msg bad"; m.textContent = r.error; return; }
      E.link = r.item.state.link;
      m.className = "msg ok"; m.textContent = "Done. It is at the end of " + E.link.title + (E.link.view ? " > " + E.link.view : "") + ". Open that dashboard and refresh it.";
      drawSend(); notifyChanged("cards");
    } finally { b.disabled = false; }
  };
  window.designDraw = () => {
    const has = !!($("#yaml").value || "").trim();
    $("#designsec").hidden = !has; $("#dashsec").hidden = !has; drawSend(); $("#sendmsg").textContent = "";
    $("#dmsg").textContent = ""; $("#pvmsg").textContent = "";
    clearTimeout(timer); timer = null;
    if (has) { drawControls(); loadViews(); }
  };
  $("#yaml").addEventListener("change", () => { if (parsed()) drawControls(); });

  async function makePreview() {
    await designFlush();
    const w = $("#dwhere").value, m = $("#pvmsg");
    m.className = "msg"; m.textContent = "Putting it on the preview dashboard...";
    const r = await api("cards/dash_preview", {yaml: $("#yaml").value, id: cur.id, alone: w === "alone", where: w && w !== "alone" ? JSON.parse(w) : null});
    if (!r.ok) { m.className = "msg bad"; m.textContent = r.error; return null; }
    m.textContent = "";
    return r.url;
  }

  /* Full screen moves Home Assistant to the preview, which closes this page, so the work in progress is parked first. */
  const KEY = "aib_card_draft";
  $("#dfull").onclick = async () => {
    const url = await makePreview();
    if (!url) return;
    E.name = $("#name").value.trim() || "My card";
    try { localStorage.setItem(KEY, JSON.stringify({t: Date.now(), cur: cur, dirty: dirty, state: stateOut()})); } catch (e) { /* storage blocked */ }
    try {
      const top = window.top;
      top.history.pushState(null, "", url);
      top.dispatchEvent(new top.CustomEvent("location-changed", {detail: {replace: false}}));
    } catch (e) { window.open(url, "_blank"); }
  };
  window.restoreDraft = () => {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || "null"); localStorage.removeItem(KEY); } catch (e) { d = null; }
    if (!d || Date.now() - d.t > 1800000) return;
    openEditor(d.state, d.cur);
    if (d.dirty) markDirty();
    say("Back where you left off.", "ok");
  };

  /* ---------- add any card that is already on a dashboard ---------- */
  async function listCards() {
    const list = $("#addlist"), v = JSON.parse($("#addview").value || "null");
    list.replaceChildren();
    if (!v) return;
    const r = await api("cards/dash_cards?url=" + encodeURIComponent(v.url) + "&view=" + v.view);
    if (!r.ok) { list.append(el("p", {class: "msg bad"}, r.error)); return; }
    if (!r.cards.length) list.append(el("p", {class: "dim"}, "No cards on that view."));
    r.cards.forEach(c => list.append(el("div", {class: "row"}, el("span", {class: "grow"}, (c.i + 1) + ". " + c.label), el("button", {class: "btn sm", onclick: async () => {
      const a = await api("cards/add", {url: v.url, view: v.view, i: c.i, hash: c.hash});
      if (!a.ok) { flash(a.error, "bad"); return; }
      $("#addbox").hidden = true; await loadLib(); openItem(a.item);
    }}, "Add"))));
  }
  $("#addfrom").onclick = async () => {
    const box = $("#addbox");
    box.hidden = !box.hidden;
    if (box.hidden) return;
    const r = await api("cards/views"), sel = $("#addview");
    sel.replaceChildren(el("option", {value: ""}, "Pick one..."), ...(r.views || []).map(v => el("option", {value: JSON.stringify({url: v.url, view: v.view})}, v.label)));
    $("#addlist").replaceChildren();
  };
  $("#addview").onchange = listCards;

  /* ---------- start without AI ---------- */
  const q = s => "'" + s + "'";
  const STARTERS = [
    ["Text from a sensor", e => ({type: "custom:html-template-card", title: "", ignore_line_breaks: true,
      content: "<div style=\"font-size:18px;line-height:1.4\">{{ state_attr(" + q(e) + ", 'content') or states(" + q(e) + ") }}</div>"})],
    ["Big value", e => ({type: "custom:html-template-card", ignore_line_breaks: true,
      content: "<div style=\"font-size:48px;font-weight:700;text-align:center\">{{ states(" + q(e) + ") }} {{ state_attr(" + q(e) + ", 'unit_of_measurement') or '' }}</div>\n<div style=\"text-align:center;opacity:.7\">{{ state_attr(" + q(e) + ", 'friendly_name') }}</div>"})],
    ["List of entities", (e, all) => ({type: "entities", entities: all})],
    ["Simple tile", e => ({type: "tile", entity: e})]];
  $("#starters").append(...STARTERS.map(([label, make]) => {
    const b = el("button", {class: "btn sm"}, label);
    const run = () => {
      const card = make(E.entities[0], E.entities.slice());
      if (!card.title) delete card.title;
      let y = jsyaml.dump(card, {lineWidth: -1});
      if (E.toggle) y = wrapYaml(y, E.toggle);
      $("#yaml").value = E.yaml = y; E.notes = ""; E.unknown = []; E.needs = card.type.startsWith("custom:") ? [card.type] : [];
      drawCardSec(); markDirty();
    };
    b.onclick = () => {
      const m = $("#bres");
      if (!E.entities.length) { m.className = "msg warn"; m.textContent = "Pick an entity above first."; return; }
      if (($("#yaml").value || "").trim() && b.dataset.armed !== "1") {
        b.dataset.armed = "1"; b.textContent = "Tap again: replaces the card";
        setTimeout(() => { b.dataset.armed = ""; b.textContent = label; }, 3000);
        return;
      }
      b.dataset.armed = ""; b.textContent = label; m.textContent = ""; run();
    };
    return b;
  }));
})();
