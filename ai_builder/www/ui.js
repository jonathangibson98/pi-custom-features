/* Small helpers shared by every page. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* el("div", {class: "card", onclick: fn}, child, "text", [more, kids]) */
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else if (k === "checked" || k === "disabled" || k === "hidden") e[k] = !!v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}

/* Settings keys the server is allowed to change on its own (a locked add-on option, an empty AI Task falling back
   to the option, the personality list being tidied). Anything else that comes back different from what was sent
   means the save did not stick. */
const DRIFT_SKIP = new Set(["personalities", "helper_ai_task_entity", "ai_task_entity", "prefix_locked"]);
function settingsDrift(sent, got) {
  if (!sent || !got || typeof sent !== "object" || typeof got !== "object") return [];
  return Object.keys(sent).filter(k => !DRIFT_SKIP.has(k) && k in got && JSON.stringify(sent[k]) !== JSON.stringify(got[k]));
}
function driftBanner(keys) {
  let b = document.getElementById("savewarn");
  if (!b) {
    b = document.createElement("div"); b.id = "savewarn";
    b.style.cssText = "position:fixed;left:12px;right:12px;bottom:84px;z-index:50;padding:12px 14px;border-radius:12px;background:#7a1f1f;color:#fff;font-size:.9rem;box-shadow:0 6px 20px rgba(0,0,0,.4)";
    document.body.append(b);
  }
  b.replaceChildren("Saved, but the add-on sent back different values for: " + keys.join(", ") + ". Something on the add-on side is overriding what you saved, so your change did not stick. ",
    el("button", {class: "btn sm", style: "margin-left:8px", onclick: () => b.remove()}, "Dismiss"));
}

/* api("status") -> GET, api("ann/push", {...}) -> POST. Never throws.
   Always asks the network (cache: no-store) so a page reload can never show settings from before the last save. */
async function api(path, body) {
  const opts = body === undefined ? { cache: "no-store" } : { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  try {
    const r = await fetch(new URL("api/" + path, document.baseURI), opts);
    const j = await r.json();
    if (path === "ann/settings" && body !== undefined && j && !j.error) {
      const bad = settingsDrift(body, j);
      if (bad.length) driftBanner(bad);
    }
    return j;
  } catch (e) { return { ok: false, error: "Couldn't reach the add-on: " + e.message }; }
}

/* Fill a dropdown with plain names, A to Z, like the iPhone's own picker likes them. An id is added only when two share a name.
   items: [{value, name, id}] */
function fillSelect(sel, first, items) {
  const n = {};
  items.forEach(i => { const k = String(i.name).toLowerCase(); n[k] = (n[k] || 0) + 1; });
  const out = items.map(i => ({value: i.value, label: n[String(i.name).toLowerCase()] > 1 ? i.name + " (" + (i.id || i.value) + ")" : String(i.name)}))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, {sensitivity: "base"}));
  sel.replaceChildren(el("option", {value: ""}, first), ...out.map(o => el("option", {value: o.value}, o.label)));
}

/* A button that needs a second tap within 3 seconds before it runs. */
function confirmTap(btn, label, fn) {
  const first = btn.textContent;
  let t = null;
  btn.addEventListener("click", ev => {
    if (!t) {
      btn.textContent = label; btn.classList.add("armed");
      t = setTimeout(() => { t = null; btn.textContent = first; btn.classList.remove("armed"); }, 3000);
      return;
    }
    clearTimeout(t); t = null; btn.textContent = first; btn.classList.remove("armed");
    fn(ev);
  });
  return btn;
}

const ago = s => {
  if (!s) return "";
  const d = new Date(String(s).replace(" ", "T"));
  if (isNaN(d)) return s;
  const m = Math.round((Date.now() - d) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return m + " min ago";
  if (m < 1440) return Math.round(m / 60) + " h ago";
  if (m < 43200) return Math.round(m / 1440) + " d ago";
  return String(s).slice(0, 10);
};

/* ---------- the tabs talk to each other ----------
   Every tab is its own page in the same add-on, so they share localStorage. A change in one tab (a rename, a push,
   a save) is announced with notifyChanged(), and the other open tabs hear it through the storage event. */
function notifyChanged(what) {
  try { localStorage.setItem("aib_changed", JSON.stringify({what: what || "", t: Date.now()})); } catch (e) { /* storage blocked */ }
}
function onChanged(fn) {
  window.addEventListener("storage", e => {
    if (e.key !== "aib_changed" || !e.newValue) return;
    try { fn(JSON.parse(e.newValue).what || ""); } catch (err) { /* ignore */ }
  });
}
/* open the Cards tab with a card started from something made here (an announcement or a fact) */
function sendToCards(src) {
  try { localStorage.setItem("aib_card_from", JSON.stringify(Object.assign({}, src, {t: Date.now()}))); } catch (e) { /* storage blocked */ }
  try { if (window.parent && window.parent !== window && typeof window.parent.show === "function") { window.parent.show("cards"); return; } } catch (e) { /* not inside the add-on page */ }
  location.href = "cards";
}
/* a Rename button that turns into a text box with Save / Cancel. save(newName) returns {ok, error} */
function renameButton(current, save, done) {
  const wrap = el("span", {style: "display:contents"});
  const btn = el("button", {class: "btn sm", onclick: () => {
    const inp = el("input", {value: current || "", maxlength: 80, style: "max-width:240px;min-width:140px"});
    const msg = el("span", {class: "dim small"});
    let remembered = false; try { remembered = localStorage.getItem("aib_match_id") === "1"; } catch (e) { /* storage blocked */ }
    const chk = el("input", {type: "checkbox"}); chk.checked = remembered;
    const chkRow = el("label", {class: "dim small", style: "display:flex;gap:6px;align-items:center;width:100%"}, chk,
      "Also change the entity ID to match (anything using the old ID must be updated)");
    const ok = el("button", {class: "btn primary sm", onclick: async () => {
      const n = inp.value.trim(); if (!n) { msg.textContent = "Type a name."; return; }
      if (n === current && !chk.checked) { wrap.replaceChildren(btn); return; }  /* same name + the box ticked = just fix the entity ID */
      try { localStorage.setItem("aib_match_id", chk.checked ? "1" : "0"); } catch (e) { /* storage blocked */ }
      ok.disabled = true; msg.textContent = "Renaming...";
      const r = await save(n, chk.checked); ok.disabled = false;
      if (!r || !r.ok) { msg.textContent = (r && (r.error || r.detail)) || "That failed."; return; }
      notifyChanged("rename"); if (done) done(r);
    }}, "Save");
    const no = el("button", {class: "btn quiet sm", onclick: () => wrap.replaceChildren(btn)}, "Cancel");
    inp.onkeydown = e => { if (e.key === "Enter") ok.click(); if (e.key === "Escape") no.click(); };
    wrap.replaceChildren(el("span", {class: "inline", style: "flex-wrap:wrap;gap:6px;width:100%"}, inp, ok, no, msg, chkRow)); inp.focus(); inp.select();
  }}, "Rename");
  wrap.append(btn);
  return wrap;
}

/* The "also change the entity ID" tick box for the editors. Remembers the choice; the first time it starts from the
   add-on option "Change the entity id when a name changes". box.checked() says whether it is ticked. */
function matchIdBox() {
  let saved = null, touched = false;
  try { saved = localStorage.getItem("aib_match_id"); } catch (e) { /* storage blocked */ }
  const chk = el("input", {type: "checkbox"}); chk.checked = saved === "1";
  if (saved === null) api("match_default").then(r => { if (r && r.on && !touched) chk.checked = true; }).catch(() => {});
  chk.addEventListener("change", () => { touched = true; try { localStorage.setItem("aib_match_id", chk.checked ? "1" : "0"); } catch (e) { /* storage blocked */ } });
  const row = el("label", {class: "dim small", style: "display:flex;gap:8px;align-items:flex-start;margin-top:8px"}, chk,
    el("span", {}, "Also change the entity ID to match the name when I Save or Push (anything still using the old ID must be updated)"));
  return {row, checked: () => chk.checked};
}
