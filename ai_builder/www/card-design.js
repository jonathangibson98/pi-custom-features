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
  let D = {}, title = null, timer = null, job = Promise.resolve();

  function parsed() {
    try { return jsyaml.load($("#yaml").value) || null; } catch (e) { return null; }
  }
  const target = c => c && c.type === "conditional" && c.card ? c.card : c;
  function readDesign() {
    const t = target(parsed()) || {};
    let st = (t.card_mod || {}).style;
    if (st && typeof st === "object") st = st["."];
    const m = /\/\* aib-design:start (\{[^\n]*\}) \*\//.exec(st || "");
    D = {};
    if (m) { try { D = JSON.parse(m[1]); } catch (e) { D = {}; } }
    title = null;
    return t;
  }

  async function send() {
    const before = $("#yaml").value, m = $("#dmsg");
    const r = await api("cards/design", {yaml: before, design: D, title: title});
    if ($("#yaml").value !== before) return;
    if (!r.ok) { m.className = "msg bad"; m.textContent = r.error; return; }
    $("#yaml").value = E.yaml = r.yaml; E.needs = r.needs || [];
    m.className = "msg ok"; m.textContent = "Applied. Press Preview to see it, Save to keep it.";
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
        const off = min - step, val = el("b", {}, key in D ? D[key] + unit : "As is");
        const r = el("input", {type: "range", min: off, max: max, step: step, "aria-label": label});
        r.value = key in D ? D[key] : off;
        r.oninput = () => {
          if (+r.value <= off) delete D[key]; else D[key] = +r.value;
          val.textContent = key in D ? D[key] + unit : "As is"; changed();
        };
        box.append(el("div", {class: "dctl", "data-d": "1"}, el("div", {class: "top"}, el("span", {}, label), val), r));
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
  }
  let shown = null;
  window.designDraw = () => {
    const has = !!($("#yaml").value || "").trim();
    $("#designsec").hidden = !has; $("#dashsec").hidden = !has;
    $("#dmsg").textContent = ""; $("#pvmsg").textContent = ""; $("#dframe").replaceChildren(); shown = null;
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
    m.className = "msg ok"; m.textContent = "Showing it below. If the box stays blank or asks you to log in, use Open full screen.";
    return r.url;
  }
  function frame(url) {
    const [w, h] = $("#dscreen").value.split("x").map(Number), box = $("#dframe");
    const wrap = el("div", {class: "box"}), f = el("iframe", {src: location.origin + url, title: "Dashboard preview"});
    box.replaceChildren(wrap); wrap.append(f);
    const scale = Math.min(1, wrap.clientWidth / w);
    f.style.width = w + "px"; f.style.height = h + "px"; f.style.transform = "scale(" + scale + ")"; wrap.style.height = Math.round(h * scale) + "px";
  }
  $("#dprev").onclick = async () => { const url = await makePreview(); if (url) { shown = url; frame(url); } };
  $("#dscreen").onchange = () => { if (shown) frame(shown); };
  $("#dwhere").onchange = () => { if (shown) $("#dprev").click(); };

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
