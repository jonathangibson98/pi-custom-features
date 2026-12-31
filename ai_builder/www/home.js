/* Home Assistant Hub home page: tiles that open each part, with pictures you can change and links you can add. */
const SECTIONS = [["ai", "AI Builder"], ["health", "Health & manager"], ["location", "Location"], ["files", "Files & Samba"], ["icons", "My icons"], ["links", "My links"]];
const SECMETA = {ai: ["🛠", "#5b6cff"], health: ["❤️", "#ff4d6d"], location: ["📍", "#ef476f"], files: ["📂", "#4cc9f0"], icons: ["🎨", "#a855f7"], links: ["🔗", "#6c8cff"]};
let CURSEC = "";
try { const q = new URLSearchParams(location.search); CURSEC = (location.hash.match(/^#s=(\w+)/) || [])[1] || (q.get("r") ? sessionStorage.getItem("hubsec") || "" : ""); } catch (e) {}
function openSec(s) { CURSEC = s; try { if (s) sessionStorage.setItem("hubsec", s); else sessionStorage.removeItem("hubsec"); } catch (e) {} history.replaceState(null, "", location.pathname + (s ? "#s=" + s : "")); render(); window.scrollTo(0, 0); }
let APPS = {ai: true, health: true, location: true, files: true};
const BUILTIN = [
  ["ai", "builder", "Automations & more", "🛠", "#5b6cff", "app#builder"], ["ai", "editor", "Editor", "✏️", "#7a5bff", "app#editor"],
  ["ai", "dashboards", "Dashboards", "🖥", "#2fa4ff", "app#dashboards"], ["ai", "cards", "Cards", "🃏", "#e0558a", "app#cards"],
  ["ai", "announcements", "Announcements", "📣", "#ff8c42", "app#announcements"], ["ai", "alerts", "Alerts", "🚨", "#ff5d73", "app#alerts"], ["ai", "facts", "Facts", "💡", "#f2b705", "app#facts"],
  ["ai", "test", "Test", "🧪", "#2ec4b6", "app#test"], ["ai", "files", "Files", "📁", "#6c8cff", "app#files"],
  ["ai", "backup", "Backup", "💾", "#59b36b", "app#backup"], ["ai", "settings", "AI settings", "⚙️", "#8a8fb5", "app#settings"],
  ["ai", "opts", "Add-on options", "🔧", "#8a8fb5", "options?g=ai"], ["ai", "sources", "Data sources", "🧬", "#7a8cff", "app#sources"], ["ai", "factsettings", "Facts settings", "🎛", "#c9a227", "app#factsettings"],
  ["health", "health", "Health", "❤️", "#ff4d6d", "app#health"], ["health", "recorder", "Recorder", "🗄", "#ffb703", "app#recorder"],
  ["health", "addons", "Add-ons", "🧩", "#2ec4b6", "app#addons"], ["health", "logs", "Logs", "📜", "#8a8fb5", "app#logs"], ["health", "hopts", "Health options", "🔧", "#8a8fb5", "options?g=health"],
  ["files", "mfiles", "File manager", "📂", "#4cc9f0", "app#mfiles"], ["files", "mterm", "Terminal", "⌨️", "#2b2d42", "app#mterm"], ["files", "fopts", "Files, Samba & SSH options", "🔧", "#8a8fb5", "options?g=files"],
  ["location", "zones", "Zones", "📍", "#ef476f", "app#zones"], ["location", "lopts", "Location options", "🔧", "#8a8fb5", "options?g=location"],
];
const $ = id => document.getElementById(id);
let T = {hidden: [], over: {}, custom: [], order: {}, title: "", bg: "", secimg: {}}, edit = false, showHidden = false, cur = null;

const say = (t, bad) => { const m = $("msg"); m.textContent = t || ""; m.style.color = bad ? "var(--bad)" : "var(--ok)"; };
async function api(path, body, raw) {
  try {
    const r = await fetch(path, body === undefined ? {} : {method: "POST", headers: raw ? {} : {"Content-Type": "application/json"}, body: raw || JSON.stringify(body)});
    return await r.json();
  } catch (e) { return {ok: false, error: String(e)}; }
}
const save = () => api("api/home/tiles", T).then(r => { if (!r.ok) say(r.error || "Could not save", true); });

function allTiles() {
  const b = BUILTIN.map(([section, id, name, emoji, color, url]) => ({section, id, name, emoji, color, url, builtin: true}));
  const c = T.custom.map(x => ({section: x.section || "links", id: x.id, name: x.name, url: x.url, img: x.img, newtab: x.newtab, emoji: "🔗", color: "#6c8cff"}));
  return b.concat(c).map(t => { const o = T.over[t.id] || {}; return Object.assign(t, {name: o.name || t.name, img: o.img || t.img || ""}); });
}
function ordered(sec, list) {
  const ids = T.order[sec] || [], rank = id => { const i = ids.indexOf(id); return i < 0 ? 1e6 : i; };
  return list.map((t, i) => [t, i]).sort((a, b) => rank(a[0].id) - rank(b[0].id) || a[1] - b[1]).map(x => x[0]);
}
function imgSrc(u) { return /^(https?:|data:)/.test(u) ? u : u; }
function tileEl(t, list) {
  const a = document.createElement(edit ? "div" : "a");
  a.className = "tile" + (edit ? " edit" : "") + (T.hidden.includes(t.id) ? " off" : "");
  if (!edit) {
    a.href = t.url;
    if (/^https?:/i.test(t.url)) { if (t.newtab !== false) { a.target = "_blank"; a.rel = "noopener"; } }
    else if (t.url.startsWith("/")) a.target = "_top";
  }
  const ico = document.createElement("div");
  if (t.img) { ico.className = "ico sq"; const i = document.createElement("img"); i.src = imgSrc(t.img); i.alt = ""; i.onerror = () => { ico.className = "ico"; ico.textContent = t.emoji; ico.style.background = t.color; i.remove(); }; ico.append(i); }
  else { ico.className = "ico"; ico.textContent = t.emoji; ico.style.background = t.color; }
  const nm = document.createElement("div"); nm.className = "nm"; nm.textContent = t.name;
  const go = document.createElement("div"); go.className = "go"; go.textContent = "⇥";
  const tools = document.createElement("div"); tools.className = "tools";
  const mk = (txt, fn, title) => { const b = document.createElement("button"); b.type = "button"; b.textContent = txt; b.title = title; b.onclick = e => { e.preventDefault(); fn(); }; return b; };
  const i = list.indexOf(t);
  const row = document.createElement("div"); row.style.cssText = "display:flex;gap:4px";
  row.append(mk("✎", () => openEdit(t), "Edit"), mk("↑", () => move(t, list, -1), "Move up"), mk("↓", () => move(t, list, 1), "Move down"));
  tools.append(row); a.append(ico, nm, go, tools);
  return a;
}
function move(t, list, d) {
  const ids = list.map(x => x.id), i = ids.indexOf(t.id), j = i + d;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]]; T.order[t.section] = ids; save(); render();
}
function render() {
  const bl = $("bgl"); bl.classList.toggle("on", !!T.bg);
  bl.style.backgroundImage = T.bg ? "url('" + T.bg.replace(/'/g, "%27") + "')" : "";
  $("ttl").textContent = T.title || "Home Assistant Hub"; document.title = T.title || "Home Assistant Hub";
  $("gear").classList.toggle("on", edit); $("bar").classList.toggle("on", edit);
  $("hid").textContent = showHidden ? "Hide the hidden tiles" : "Show hidden tiles";
  const root = $("root"); root.replaceChildren();
  const tiles = allTiles();
  const secs = SECTIONS.filter(([sec]) => APPS[sec] !== false);
  const visible = sec => { const list = ordered(sec, tiles.filter(t => t.section === sec)); return {list, shown: list.filter(t => edit || showHidden || !T.hidden.includes(t.id))}; };
  const full = (sec, label) => {
    const {list, shown} = visible(sec);
    if (!shown.length && !(edit && sec === "links")) return;
    const h = document.createElement("div"); h.className = "sec"; h.textContent = label;
    const g = document.createElement("div"); g.className = "grid";
    (edit ? list : shown).forEach(t => g.append(tileEl(t, list)));
    root.append(h, g);
  };
  if (edit) {
    const bar = document.createElement("div"); bar.className = "sec"; bar.textContent = "Section pictures (the big icons)";
    const row = document.createElement("div"); row.className = "grid";
    secs.forEach(([sec, label]) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "secpick"; b.textContent = (T.secimg || {})[sec] ? "🖼 " + label : label + " — pick picture";
      b.onclick = () => {
        const pick = u => { T.secimg = Object.assign({}, T.secimg, {[sec]: u}); save(); render(); };
        const m = prompt(label + " picture: 1 = my saved icons, 2 = my Home Assistant pictures, 3 = go back to the default icon", "1");
        if (m === "1") gallery("icons", true, "My saved icons", pick);
        else if (m === "2") gallery("www", false, "My Home Assistant pictures", pick);
        else if (m === "3") { const s = Object.assign({}, T.secimg); delete s[sec]; T.secimg = s; save(); render(); }
      };
      row.append(b);
    });
    root.append(bar, row); secs.forEach(([sec, label]) => full(sec, label)); return;
  }
  const cur = secs.find(([sec]) => sec === CURSEC);
  if (cur) {
    const back = document.createElement("a"); back.href = "#"; back.className = "sback"; back.textContent = "← All sections";
    back.onclick = e => { e.preventDefault(); openSec(""); };
    root.append(back); if (cur[0] === "icons") iconSearch(root); else full(cur[0], cur[1]); return;
  }
  const g = document.createElement("div"); g.className = "secgrid";
  secs.forEach(([sec, label]) => {
    const n = sec === "icons" ? 1 : visible(sec).shown.length; if (!n) return;
    const b = document.createElement("button"); b.type = "button"; b.className = "sbig";
    const ic = document.createElement("div"); ic.className = "sico"; ic.style.background = SECMETA[sec][1];
    const pic = (T.secimg || {})[sec];
    if (pic) { ic.classList.add("pic"); const im = document.createElement("img"); im.src = pic; im.alt = ""; im.onerror = () => { ic.classList.remove("pic"); ic.textContent = SECMETA[sec][0]; }; ic.append(im); } else ic.textContent = SECMETA[sec][0];
    const nm = document.createElement("div"); nm.className = "snm"; nm.textContent = label;
    const ct = document.createElement("div"); ct.className = "sct"; ct.textContent = sec === "icons" ? "Search & copy" : n + (n === 1 ? " page" : " pages");
    b.append(ic, nm, ct); b.onclick = () => openSec(sec); g.append(b);
  });
  root.append(g);
}

/* ---------------- search my icons, with a copy-link button ---------------- */
let ICONS = null, ICONF = [], ICONQ = "", ICONN = 24;
async function copyLater(getText) {
  const p = getText();
  try {   // Safari only allows copying inside the tap, so hand it a promise instead of waiting for the text first
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({"text/plain": p.then(t => new Blob([t], {type: "text/plain"}))})]);
      return await p;
    }
  } catch (e) {}
  const t = await p;
  try { await navigator.clipboard.writeText(t); return t; } catch (e) {}
  try {
    const ta = document.createElement("textarea"); ta.value = t; ta.style.cssText = "position:fixed;opacity:0"; document.body.append(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); if (ok) return t;
  } catch (e) {}
  throw {text: t};
}
function iconSearch(root) {
  const h = document.createElement("div"); h.className = "sec"; h.textContent = "Search my icons";
  const inp = document.createElement("input"); inp.type = "search"; inp.className = "isrch"; inp.placeholder = "Search your saved icons by name"; inp.value = ICONQ;
  inp.autocapitalize = "off"; inp.autocorrect = "off"; inp.spellcheck = false;
  const pre = document.createElement("input"); pre.type = "text"; pre.className = "isrch ipre"; pre.autocapitalize = "off"; pre.autocorrect = "off"; pre.spellcheck = false;
  try { pre.value = localStorage.getItem("hubiconprefix") || "local"; } catch (e) { pre.value = "local"; }
  const pl = document.createElement("div"); pl.className = "icnote"; pl.textContent = "Icon prefix (the collection name in Custom Icons, usually local):";
  const note = document.createElement("div"); note.className = "icnote";
  const grid = document.createElement("div"); grid.className = "icgrid";
  const where = document.createElement("div"); where.className = "icnote";
  const more = document.createElement("button"); more.type = "button"; more.className = "icmore"; more.hidden = true;
  const prefix = () => (pre.value.trim().replace(/:+$/, "") || "local");
  const flash = (b, txt, ok) => { const old = b.dataset.t || b.textContent; b.dataset.t = old; b.textContent = txt; b.classList.toggle("done", !!ok); setTimeout(() => { b.textContent = old; b.classList.remove("done"); }, 1600); };
  const doCopy = async (b, text) => {
    note.replaceChildren();
    try { await copyLater(async () => text); flash(b, "Copied ✓", true); note.textContent = "Copied " + text; }
    catch (e) { const i = document.createElement("input"); i.readOnly = true; i.value = text; note.textContent = "Couldn't copy by itself. Tap the text below, then Copy:"; note.append(i); i.focus(); i.select(); }
  };
  const draw = () => {
    grid.replaceChildren(); ICONQ = inp.value;
    if (ICONS === null) { note.textContent = "Loading your icons…"; more.hidden = true; return; }
    const q = inp.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = ICONS.filter(x => q.every(w => x.f.toLowerCase().includes(w)));
    note.textContent = !ICONS.length ? "No saved icons yet. Make some in the SVG maker (Photo Hub) and they show up here." : hits.length ? hits.length + (hits.length === 1 ? " icon" : " icons") + (q.length ? " match" : "") : "Nothing matches that.";
    hits.slice(0, ICONN).forEach(x => {
      const f = x.f, name = f.split("/").pop().replace(/\.[^.]+$/, "");
      const c = document.createElement("div"); c.className = "icc";
      const pic = document.createElement("div"); pic.className = "pic"; const im = document.createElement("img"); im.loading = "lazy"; im.alt = "";
      im.onerror = () => { im.remove(); pic.style.cssText += ";display:grid;place-items:center;height:auto;padding:22px 6px;font-size:.75rem;opacity:.8"; pic.textContent = "Can't preview this one"; };
      im.src = "api/home/icons/" + x.i + "/" + f.split("/").map(encodeURIComponent).join("/"); pic.append(im);
      const fn = document.createElement("div"); fn.className = "fn"; fn.textContent = prefix() + ":" + name;
      const cp = document.createElement("div"); cp.className = "cp";
      const b1 = document.createElement("button"); b1.type = "button"; b1.textContent = "Copy"; b1.onclick = () => doCopy(b1, prefix() + ":" + name);
      cp.append(b1); c.append(pic, fn, cp); grid.append(c);
    });
    more.hidden = hits.length <= ICONN; more.textContent = "Show more (" + (hits.length - ICONN) + " left)";
    where.replaceChildren(...ICONF.map(fo => {
      const d = document.createElement("div");
      d.textContent = (fo.error ? "⚠️ " : "📁 ") + fo.path + (fo.auto ? " (automatic)" : "") + " — " + (fo.error ? fo.error : fo.count + (fo.count === 1 ? " icon" : " icons") + (fo.other ? ", " + fo.other + " other picture" + (fo.other === 1 ? "" : "s") + " skipped (only SVG files work as icon names)" : ""));
      return d;
    }));
  };
  more.onclick = () => { ICONN += 24; draw(); };
  inp.oninput = () => { ICONN = 24; draw(); };
  pre.oninput = () => { try { localStorage.setItem("hubiconprefix", prefix()); } catch (e) {} draw(); };
  const hint = document.createElement("div"); hint.className = "icnote"; hint.textContent = "To change which folders it reads, open Add-on options, then Hub, then Icon folders.";
  root.append(h, inp, note, grid, more, pl, pre, where, hint); draw();
  if (ICONS === null) api("api/home/icons").then(r => { ICONS = (r && r.files) || []; ICONF = (r && r.folders) || []; if (inp.isConnected) draw(); });
}
function openEdit(t) {
  const d = $("dlg"), c = t || {name: "", url: "", img: "", newtab: true, section: "links", id: "", emoji: "🔗", color: "#6c8cff"};
  cur = {t: c, img: c.img || ""}; $("dt").textContent = t ? "Edit tile" : "Add a link";
  $("dn").value = c.name; $("du").value = c.url || ""; $("dimg").value = /^https?:/.test(cur.img) ? cur.img : ""; $("dtab").checked = c.newtab !== false;
  const custom = !c.builtin; $("durlw").hidden = !custom; $("dtabw").hidden = !custom;
  $("ddel").hidden = !t; $("ddel").textContent = custom ? "Delete" : (T.hidden.includes(c.id) ? "Show again" : "Hide");
  drawPrev(); d.showModal();
}
function drawPrev() {
  const p = $("dp"); p.replaceChildren(); p.style.background = "";
  if (cur.img) { const i = document.createElement("img"); i.src = cur.img; p.append(i); } else { p.textContent = cur.t.emoji || "🔗"; p.style.background = cur.t.color; }
}
$("dup").onclick = () => $("dfile").click();
$("dfile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  const r = await api("api/home/img?ext=" + encodeURIComponent(ext), 1, f);
  if (r.ok) { cur.img = r.img; $("dimg").value = ""; drawPrev(); } else say(r.error || "Upload failed", true);
  e.target.value = "";
};
$("dimg").oninput = () => { const v = $("dimg").value.trim(); if (/^https?:\/\//i.test(v)) { cur.img = v; drawPrev(); } };
let galPick = null;
async function gallery(src, only, title, pick) {
  galPick = pick; $("gt").textContent = title; $("gm").textContent = "Loading…"; $("gal").replaceChildren(); $("gdlg").showModal();
  const r = await api("api/home/lib?src=" + src + (only ? "&only=svg" : ""));
  const files = (r && r.files) || [];
  $("gm").textContent = files.length ? files.length + " found" + (files.length >= 600 ? " (showing the first 600)" : "") : (r.note || "Nothing found in that folder.");
  files.forEach(f => {
    const url = "api/home/lib/" + src + "/" + f.split("/").map(encodeURIComponent).join("/");
    const b = document.createElement("button"); b.type = "button"; b.title = f;
    const i = document.createElement("img"); i.src = url; i.loading = "lazy"; i.alt = f; b.append(i);
    b.onclick = () => { $("gdlg").close(); galPick(url); };
    $("gal").append(b);
  });
}
$("gx").onclick = () => $("gdlg").close();
$("dsvg").onclick = () => gallery("icons", true, "My saved icons", u => { cur.img = u; $("dimg").value = ""; drawPrev(); });
$("dimgs").onclick = () => gallery("www", false, "My Home Assistant pictures (the www folder)", u => { cur.img = u; $("dimg").value = ""; drawPrev(); });
$("dre").onclick = () => { cur.img = ""; $("dimg").value = ""; drawPrev(); };
$("dcancel").onclick = () => $("dlg").close();
$("ddel").onclick = () => {
  const c = cur.t;
  if (c.builtin) { T.hidden = T.hidden.includes(c.id) ? T.hidden.filter(x => x !== c.id) : T.hidden.concat(c.id); }
  else T.custom = T.custom.filter(x => x.id !== c.id);
  $("dlg").close(); save(); render();
};
$("f").onsubmit = ev => {
  if (ev.submitter && ev.submitter.value !== "ok") return;
  const c = cur.t, name = $("dn").value.trim() || c.name;
  if (c.builtin) { T.over[c.id] = {name: name === (BUILTIN.find(b => b[1] === c.id) || [])[2] ? "" : name, img: cur.img}; }
  else {
    const url = $("du").value.trim(); if (!url) { ev.preventDefault(); return; }
    let x = T.custom.find(y => y.id === c.id);
    if (!x) { x = {id: "l" + Date.now().toString(36), section: "links"}; T.custom.push(x); }
    Object.assign(x, {name, url, img: cur.img, newtab: $("dtab").checked});
  }
  save(); render();
};
$("add").onclick = () => openEdit(null);
$("gear").onclick = () => { edit = !edit; say(""); render(); };
$("hid").onclick = () => { showHidden = !showHidden; render(); };
$("ttlbtn").onclick = () => { const v = prompt("Page title", T.title || "Home Assistant Hub"); if (v !== null) { T.title = v.trim().slice(0, 60); save(); render(); } };
$("bg").onclick = () => {
  const m = prompt("Background: type 1 to pick one of my Home Assistant pictures, 2 to upload a picture, 3 to use my Home Assistant theme wallpaper", "1");
  if (m === "3") { T.bg = ""; save(); render(); say("Using your Home Assistant theme wallpaper."); }
  else if (m === "1") gallery("www", false, "Pick the background", u => { T.bg = u; save(); render(); say("Background set."); });
  else if (m === "2") {
    const i = document.createElement("input"); i.type = "file"; i.accept = "image/*";
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return;
      const r = await api("api/home/img?ext=" + encodeURIComponent((f.name.split(".").pop() || "").toLowerCase()), 1, f);
      if (r.ok) { T.bg = r.img; save(); render(); say("Background set."); } else say(r.error || "Upload failed", true);
    };
    i.click();
  }
};
$("imp").onclick = async () => {
  say("Looking for the old add-on…");
  const r = await api("api/home/import", {});
  say(r.message || r.error || "Nothing happened", !r.ok);
};
$("impmf").onclick = async () => {
  say("Looking for the old Mobile Files & Samba add-on…");
  const r = await api("api/home/mf/import", {});
  say(r.message || r.error || "Nothing happened", !r.ok);
  if (r.ok && r.restart && confirm("Restart the add-on now so the copied settings take effect?")) api("api/opt/restart", {});
};
(async () => {
  const [r, a] = await Promise.all([api("api/home/tiles"), api("api/home/apps")]);
  if (r && r.custom) T = Object.assign(T, r);
  if (a && a.apps) APPS = a.apps;
  render();
})();
