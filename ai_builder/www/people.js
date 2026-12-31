/* People page: per person, which sections and tiles show on the Hub home page, and their default dashboard (written to Browser Mod). */
let TILES = {custom: [], over: {}};
const msg = (t, bad) => { const m = $("#msg"); m.hidden = !t; m.textContent = t || ""; m.style.border = bad ? "1px solid #ef476f" : ""; };
async function api(path, body) {
  try {
    const r = await fetch(path, body === undefined ? {} : {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
    return await r.json();
  } catch (e) { return {ok: false, error: String(e)}; }
}
function tileName(id, name) { const o = (TILES.over || {})[id]; return (o && o.name) || name; }

function card(u, panels, me) {
  const hs = new Set(u.hide_sections || []), ht = new Set(u.hide_tiles || []);
  const sel = el("select", {}, el("option", {value: ""}, "Leave it as Home Assistant normally does"), panels.map(p => el("option", {value: p.path}, p.title)));
  if (u.homepage && !panels.some(p => p.path === u.homepage)) sel.append(el("option", {value: u.homepage}, u.homepage));
  sel.value = u.homepage || "";
  const secBox = new Map(), tileBox = new Map();
  const body = el("div", {});
  body.append(el("h3", {}, "Home Assistant opens this dashboard"), sel, el("p", {class: "dim"}, "Saved in Browser Mod for this person. Browser Mod needs to be installed."));
  body.append(el("h3", {}, "What shows on the Hub home page"), el("p", {class: "dim"}, "Untick anything this person shouldn't see."));
  const custom = (TILES.custom || []).map(c => ({section: c.section || "links", id: c.id, name: c.name}));
  const all = BUILTIN.map(([section, id, name]) => ({section, id, name: tileName(id, name)})).concat(custom.map(c => Object.assign(c, {name: tileName(c.id, c.name)})));
  for (const [sec, label] of SECTIONS) {
    const cb = el("input", {type: "checkbox", checked: !hs.has(sec)}); secBox.set(sec, cb);
    body.append(el("label", {class: "row"}, cb, el("b", {}, label)));
    for (const t of all.filter(x => x.section === sec)) {
      const tb = el("input", {type: "checkbox", checked: !ht.has(t.id)}); tileBox.set(t.id, tb);
      body.append(el("label", {class: "row sub"}, tb, t.name));
    }
  }
  const btn = el("button", {class: "pri", type: "button", onclick: async () => {
    btn.disabled = true; msg("Saving…");
    const r = await api("api/people/save", {
      id: u.id, name: u.name, homepage: sel.value, push: true,
      hide_sections: [...secBox].filter(([, c]) => !c.checked).map(([k]) => k),
      hide_tiles: [...tileBox].filter(([, c]) => !c.checked).map(([k]) => k),
    });
    btn.disabled = false;
    if (!r.ok) return msg(r.error || "Could not save", true);
    const bm = r.browser_mod;
    msg("Saved." + (bm ? " " + bm.message : ""), !!(bm && !bm.ok));
  }}, "Save for " + (u.name || "this person"));
  body.append(btn);
  return el("details", {class: "card pcard", open: u.id === me}, el("summary", {}, (u.name || "Unnamed person") + (u.id === me ? " (you)" : "")), body);
}

(async () => {
  const [p, t] = await Promise.all([api("api/people"), api("api/home/tiles")]);
  if (t && t.custom) TILES = t;
  if (!p.ok) return msg(p.error || "Could not load the people", true);
  if (p.note) msg(p.note);
  const list = $("#list");
  if (!p.users.length) list.append(el("p", {class: "dim"}, "No people yet. Anyone who opens the Hub shows up here."));
  for (const u of p.users) list.append(card(u, p.panels, p.me));
})();
