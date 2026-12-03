/* Live card preview. The Home Assistant page this add-on runs in (same origin) draws the real card, with its own card
   code, custom cards, card_mod and theme, and it is laid over the box on this page. No dashboard in a frame, so it
   works in the phone app too. */
(function () {
  const HA = (() => { try { return window.top.document.querySelector("home-assistant") ? window.top : null; } catch (e) { return null; } })();
  const box = $("#livebox"), stage = $("#lstage"), size = $("#lsize"), note = $("#lmsg");
  let host = null, scr = null, card = null, shown = "", seen = "", since = 0, helpers = null, busy = false;
  const say = (t, c) => { note.className = "msg " + (c || ""); note.textContent = t || ""; };

  function visible() {
    if (document.hidden || box.hidden || !stage.getClientRects().length) return false;
    for (let w = window; w !== w.top; w = w.parent) {
      const fe = w.frameElement;
      if (!fe || !fe.getClientRects().length) return false;
    }
    return true;
  }
  /* where the box is inside the Home Assistant page, and how much of it is actually on screen */
  function place() {
    const r = stage.getBoundingClientRect();
    let x = r.left, y = r.top, x0 = Math.max(0, r.left), y0 = Math.max(0, r.top), x1 = Math.min(innerWidth, r.right), y1 = Math.min(innerHeight, r.bottom);
    for (let w = window; w !== w.top; w = w.parent) {
      const fe = w.frameElement, f = fe.getBoundingClientRect(), ox = f.left + fe.clientLeft, oy = f.top + fe.clientTop, p = w.parent;
      x += ox; y += oy;
      x0 = Math.max(x0 + ox, 0); y0 = Math.max(y0 + oy, 0); x1 = Math.min(x1 + ox, p.innerWidth); y1 = Math.min(y1 + oy, p.innerHeight);
    }
    return {x, y, w: r.width, h: r.height, clip: [y0 - y, x + r.width - x1, y + r.height - y1, x0 - x]};
  }
  function follow() {
    if (!host) return;
    try {
      const bar = document.querySelector("#v-edit > .bar");
      if (bar) box.style.top = bar.offsetHeight + "px";
      if (!card || !visible()) host.style.display = "none";
      else {
        host.style.display = "block";
        const wide = +size.value;
        scr.style.width = wide + "px";
        const tall = scr.offsetHeight || 100, room = Math.max(120, innerHeight * 0.38);
        const k = Math.min(1, stage.clientWidth / wide, room / tall);
        stage.style.height = Math.ceil(tall * k) + "px";
        const r = place();
        Object.assign(host.style, {left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px",
          clipPath: "inset(" + r.clip.map(v => Math.max(0, v) + "px").join(" ") + ")"});
        scr.style.transform = "translateX(" + Math.max(0, (r.w - wide * k) / 2) + "px) scale(" + k + ")";
      }
    } catch (e) { host.style.display = "none"; }
    requestAnimationFrame(follow);
  }
  function makeHost() {
    if (host) return;
    const d = HA.document;
    host = d.createElement("div"); scr = d.createElement("div");
    host.setAttribute("data-aib-card-preview", "");
    host.style.cssText = "position:fixed;z-index:6;overflow:hidden;pointer-events:none;display:none;border-radius:10px";
    scr.style.cssText = "position:absolute;left:0;top:0;transform-origin:0 0;padding:8px;box-sizing:border-box;color:var(--primary-text-color);font-family:var(--ha-font-family-body,Roboto,sans-serif)";
    host.append(scr); d.body.append(host);
    host.style.background = "var(--lovelace-background,var(--primary-background-color))";
    requestAnimationFrame(follow);
  }
  const gone = () => { if (host) { host.remove(); host = scr = card = null; shown = ""; } };
  addEventListener("pagehide", gone); addEventListener("unload", gone);

  async function draw(text) {
    let cfg;
    try { cfg = jsyaml.load(text); } catch (e) { say("The YAML has a mistake, so the preview is showing the last good version.", "warn"); return; }
    if (!cfg || !cfg.type) return;
    const hidden = cfg.type === "conditional" && cfg.card;
    if (hidden) cfg = cfg.card;  /* a show / hide card would be invisible while its switch is off */
    if (!helpers) {
      if (!HA.loadCardHelpers) { say("Open any dashboard once, then come back here and the preview will appear.", "warn"); shown = ""; return; }
      helpers = await HA.loadCardHelpers();
    }
    let e;
    try { e = helpers.createCardElement(cfg); } catch (x) { say("Home Assistant could not draw this card: " + x.message, "bad"); return; }
    e.hass = HA.document.querySelector("home-assistant").hass;
    makeHost();
    scr.replaceChildren(e); card = e;
    say(hidden ? "Shown as if its show / hide switch is on." : "");
  }

  setInterval(async () => {
    const ta = $("#yaml"), text = ta.value;
    box.hidden = !text.trim() || $("#v-edit").hidden;
    if (box.hidden) { if (card) { scr.replaceChildren(); card = null; stage.style.height = "0px"; } shown = ""; return; }
    if (!HA) { say("The preview only works when this is opened inside Home Assistant.", "warn"); return; }
    if (card) { try { card.hass = HA.document.querySelector("home-assistant").hass; } catch (e) { /* not ready */ } }
    if (text !== seen) { seen = text; since = Date.now(); }
    if (busy || text === shown || Date.now() - since < 200) return;
    busy = true; shown = text;
    try { await draw(text); } catch (e) { say("Couldn't draw the preview: " + e.message, "bad"); }
    busy = false;
  }, 250);
})();
