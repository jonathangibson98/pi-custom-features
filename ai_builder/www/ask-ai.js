/* "Check & ask AI" box, shared by Build, Announcements, Facts, Cards, Dashboards and Files.
   askAI(host, getCtx, opts) fills the element `host` with the box. getCtx() runs each time a button is pressed and returns
   what is on screen right now:
     {section, name, content (text the AI should read), yamls: [{label, text}] (optional, parsed and entity-checked first),
      ai (optional AI Task entity), kind/sources (Announcements and Facts only)}
   Checking, suggesting and asking only read and answer. They never change anything.
   opts.fix (optional) turns on the tick boxes, the "Changes I want" list and the Make these changes button:
     fix(items, ctx) -> Promise<{ok, error?, message?, applied?: [{key, before, after}], notes?: [{where, done, note}], undo?: fn}>
     where items = [{where, message, fix}] (ticked suggestions, ticked errors and the owner's own typed changes).
     The page puts the result in its own editor (never saves or pushes it), and undo puts everything back.
   Needs ui.js (el, api). */

/* One line per wanted change, for pages whose AI takes a plain-words instruction. */
function askFixText(items) {
  return "Make these changes:\n" + items.map(i => "- " + (i.where && i.where !== "Your change" ? i.where + ": " : "") + i.message + (i.fix ? " (idea: " + i.fix + ")" : "")).join("\n");
}

function askAI(host, getCtx, opts) {
  opts = opts || {};
  const canFix = typeof opts.fix === "function";
  const history = [], rows = [], wishes = [];  /* rows: tick boxes on shown results; wishes: changes the owner typed */
  const out = el("div", {style: "margin-top:12px"});
  const q = el("textarea", {style: "min-height:70px", placeholder: opts.placeholder || "Ask anything about this, e.g. \"why would this never run?\" or \"how can I make it shorter?\" (optional when you press Check or Suggest)"});
  const bCheck = el("button", {type: "button", class: "btn primary"}, "Check for errors");
  const bSug = el("button", {type: "button", class: "btn"}, "Suggest improvements");
  const bAsk = el("button", {type: "button", class: "btn"}, "Ask");
  const bClear = el("button", {type: "button", class: "btn sm quiet", hidden: true}, "Clear results");
  const all = [bCheck, bSug, bAsk];
  const lock = (on, active, text) => all.forEach(b => { b.disabled = on; if (b === active) { b.dataset.t = b.dataset.t || b.textContent; b.textContent = on ? text : b.dataset.t; } });

  /* ---- the "Changes I want" list ---- */
  const wishBox = el("div", {class: "list", style: "margin-top:8px"});
  const wishIn = el("textarea", {style: "min-height:56px", placeholder: "Type something you want changed or added, e.g. \"only run when I'm home\", \"make it shorter and funnier\", \"add a second speaker\""});
  const bAdd = el("button", {type: "button", class: "btn sm"}, "Add to my list");
  const bFix = el("button", {type: "button", class: "btn primary", disabled: true}, "Make these changes");
  const bTick = el("button", {type: "button", class: "btn sm quiet"}, "Tick all");
  const fixOut = el("div", {style: "margin-top:12px"});
  const live = () => rows.filter(r => r.cb.isConnected);
  const picked = () => [...live().filter(r => r.cb.checked).map(r => r.item), ...wishes.filter(w => w.cb.checked).map(w => w.item)];
  const upd = () => { const n = picked().length; bFix.disabled = !n; bFix.textContent = n ? "Make " + n + " change" + (n === 1 ? "" : "s") + " with AI" : "Make these changes"; };
  const drawWishes = () => { wishBox.replaceChildren(...wishes.map(w => el("div", {class: "li"}, w.cb, el("div", {class: "t"}, el("b", {}, "Your change"),
    el("small", {style: "display:block;white-space:pre-wrap"}, w.item.message)),
    el("button", {type: "button", class: "btn sm quiet", "aria-label": "Remove", onclick: () => { wishes.splice(wishes.indexOf(w), 1); drawWishes(); upd(); }}, "✕")))); };
  const addWish = () => {
    const t = wishIn.value.trim(); if (!t) { wishIn.focus(); return; }
    const cb = el("input", {type: "checkbox", checked: true, style: "flex:none;width:20px;height:20px;margin-right:2px", "aria-label": "Include this change"});
    cb.onchange = upd; wishes.push({cb, item: {where: "Your change", message: t.slice(0, 600), fix: ""}});
    wishIn.value = ""; drawWishes(); upd();
  };
  bAdd.onclick = addWish;
  wishIn.addEventListener("keydown", ev => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); addWish(); } });
  bTick.onclick = () => { const all2 = [...live().map(r => r.cb), ...wishes.map(w => w.cb)]; const on = all2.some(c => !c.checked); all2.forEach(c => c.checked = on); bTick.textContent = on ? "Untick all" : "Tick all"; upd(); };

  async function runFix(items) {
    if (!items.length) return;
    let ctx; try { ctx = getCtx() || {}; } catch (e) { ctx = {}; }
    bFix.disabled = true; const old = bFix.textContent; bFix.textContent = "Working...";
    fixOut.replaceChildren(el("p", {class: "dim small"}, el("span", {class: "spin"}), " Your AI Task is making the changes. This can take up to a minute."));
    let r;
    try { r = await opts.fix(items, ctx); } catch (e) { r = {ok: false, error: "The change failed: " + e}; }
    bFix.textContent = old;
    if (!r || r.ok === false) { fixOut.replaceChildren(el("div", {class: "note bad"}, el("div", {}, (r && r.error) || "That did not work."))); upd(); return; }
    const kids = [el("div", {class: "note ok"}, el("div", {}, el("b", {}, "Done. "), r.message || "The changes are in the editor. Nothing is saved or pushed yet. Look it over, then Save."))];
    if (r.applied && r.applied.length) kids.push(el("div", {class: "list", style: "margin-top:10px"}, r.applied.map(a => el("div", {class: "li"}, el("div", {class: "t"}, el("b", {}, a.key),
      el("small", {style: "display:block"}, "Was: " + (a.before || "(empty)")), el("small", {style: "display:block"}, "Now: " + (a.after || "(empty)")))))));
    (r.notes || []).forEach(n => kids.push(el("p", {class: "help"}, (n.done ? "Done" : "Not changed") + " - " + (n.where ? n.where + ": " : "") + n.note)));
    if (typeof r.undo === "function") kids.push(el("button", {type: "button", class: "btn sm", style: "margin-top:10px", onclick: () => { try { r.undo(); } catch (e) { /* ignore */ } fixOut.replaceChildren(el("div", {class: "note"}, el("div", {}, "Put everything back the way it was."))); }}, "Undo these changes"));
    kids.push(el("p", {class: "help"}, "Press Check for errors again to see what is left."));
    fixOut.replaceChildren(...kids);
    /* the ticked items are done: drop the typed ones, untick the shown ones */
    for (let i = wishes.length - 1; i >= 0; i--) if (wishes[i].cb.checked) wishes.splice(i, 1);
    live().forEach(x => { if (x.cb.checked) { x.cb.checked = false; x.cb.disabled = true; } });
    drawWishes();
    dropLists();  /* the old error / idea lists are done with: clear them so they don't pile up */
  }
  bFix.onclick = () => runFix(picked());

  const dropLists = () => {
    out.querySelectorAll('[data-mode="check"],[data-mode="suggest"]').forEach(b => b.remove());
    for (let i = rows.length - 1; i >= 0; i--) if (!rows[i].cb.isConnected) rows.splice(i, 1);
    bTick.textContent = "Tick all"; if (!out.children.length) bClear.hidden = true; upd();
  };
  const issueRow = i => {
    let cb = null;
    if (canFix) { cb = el("input", {type: "checkbox", style: "flex:none;width:20px;height:20px;margin-right:2px", "aria-label": "Fix this"}); cb.onchange = upd; rows.push({cb, item: {where: i.where || "", message: i.message, fix: i.fix || ""}}); }
    return el("div", {class: "li"}, cb, el("div", {class: "t"},
      el("b", {}, (i.level === "problem" ? "Fix: " : "Tip: ") + (i.where || "")),
      el("small", {style: "display:block;white-space:pre-wrap"}, i.message + (i.fix ? " " + i.fix : ""))));
  };

  function show(r, asked) {
    if (r.mode === "check" || r.mode === "suggest") dropLists();  /* before the new rows exist, so only the old ones go */
    const kids = [];
    if (asked) kids.push(el("p", {class: "help", style: "white-space:pre-wrap"}, el("b", {}, "You: "), asked));
    const first = rows.length;
    const list = r.issues.length ? el("div", {class: "list", style: "margin-top:10px"}, [...r.issues.filter(i => i.level === "problem"), ...r.issues.filter(i => i.level !== "problem")].map(issueRow)) : null;
    const mine = rows.slice(first);
    if (r.mode === "check") {
      const probs = r.issues.filter(i => i.level === "problem");
      kids.push(el("div", {class: "note " + (probs.length ? "warn" : "ok")}, el("div", {},
        el("b", {}, probs.length ? probs.length + " thing" + (probs.length === 1 ? "" : "s") + " to fix. " : "No errors found. "), r.summary || "")));
      if (canFix && probs.length && !r.ai_error) {
        const items = mine.filter(x => x.item.message && r.issues.some(i => i.level === "problem" && i.message === x.item.message)).map(x => x.item);
        kids.push(el("div", {class: "row", style: "margin-top:10px"}, el("button", {type: "button", class: "btn primary", onclick: ev => { ev.target.disabled = true; runFix(items); }}, "Fix all " + items.length + " with AI")));
      }
    } else if (r.mode === "suggest") {
      kids.push(el("div", {class: "note ok"}, el("div", {}, r.summary || (r.issues.length ? "Here are some ideas." : "I could not find anything worth changing."))));
      if (canFix && r.issues.length) kids.push(el("p", {class: "help"}, "Tick the ones you want, add your own below, then press Make these changes."));
    } else if (r.answer) {
      kids.push(el("div", {class: "note"}, el("div", {style: "white-space:pre-wrap"}, r.answer)));
    }
    if (r.ai_error) kids.push(el("p", {class: "help"}, r.mode === "check" ? "Only the basic checks ran. " + r.ai_error : r.ai_error));
    if (list) kids.push(list);
    if (r.mode === "check" && r.tested && r.tested.length) kids.push(el("div", {class: "help", style: "margin-top:10px"}, el("b", {}, "What I tested (nothing was run or changed)"),
      ...r.tested.map(t => el("div", {style: "margin-top:4px"}, "\u2713 " + t))));
    if (r.ai && !r.ai_error) kids.push(el("p", {class: "help"}, "Answered by " + r.ai + ". Nothing was changed."));
    /* a new check or suggest list replaces the old one; only chat answers pile up */
    const blk = el("div", {style: "margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--line, rgba(128,128,128,.25))"}, kids);
    blk.dataset.mode = r.mode || "ask";
    out.prepend(blk);
    bClear.hidden = false; upd();
  }

  async function go(mode, btn) {
    let ctx;
    try { ctx = getCtx() || {}; } catch (e) { ctx = {}; }
    const question = q.value.trim();
    if (mode === "ask" && !question) { q.focus(); return; }
    lock(true, btn, mode === "check" ? "Checking..." : mode === "suggest" ? "Thinking..." : "Asking...");
    const wait = el("p", {class: "dim small"}, el("span", {class: "spin"}), " Your AI Task is reading it. This can take up to a minute.");
    out.prepend(wait);
    try {
      const r = await api("ask", Object.assign({}, ctx, {mode, question, history}));
      wait.remove();
      if (!r || r.ok === false || r.error) { out.prepend(el("div", {class: "note bad"}, el("div", {}, (r && r.error) || "That did not work."))); return; }
      show(r, mode === "ask" ? question : question ? "(" + (mode === "check" ? "check" : "suggest") + ") " + question : "");
      if (mode === "ask") { history.push({q: question, a: r.answer}); q.value = ""; }
    } catch (e) {
      wait.remove(); out.prepend(el("div", {class: "note bad"}, el("div", {}, "That did not work: " + e)));
    } finally { lock(false, btn); }
  }

  bCheck.onclick = () => go("check", bCheck);
  bSug.onclick = () => go("suggest", bSug);
  bAsk.onclick = () => go("ask", bAsk);
  q.addEventListener("keydown", ev => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); go("ask", bAsk); } });
  bClear.onclick = () => { out.replaceChildren(); history.length = 0; rows.length = 0; bClear.hidden = true; bTick.textContent = "Tick all"; upd(); };

  host.replaceChildren(
    el("p", {class: "dim small", style: "margin-bottom:10px"}, opts.intro || (canFix
      ? "Your AI Task reads what is on this page. Check it for errors, ask for ideas, or type your own question. Then have it make the changes for you. Nothing is saved until you save it."
      : "Your AI Task reads what is on this page. Check it for errors, ask for ideas, or type your own question. Nothing is changed or run.")),
    el("div", {class: "row", style: "flex-wrap:wrap;gap:8px"}, bCheck, bSug),
    el("label", {class: "l", style: "margin-top:14px"}, "Ask a question"),
    q,
    el("div", {class: "row", style: "margin-top:8px"}, bAsk, bClear),
    canFix ? el("div", {style: "margin-top:18px;padding-top:14px;border-top:1px solid var(--line, rgba(128,128,128,.25))"},
      el("label", {class: "l"}, "Changes I want"),
      el("p", {class: "help"}, "Tick suggestions and errors below, and type your own. The AI makes them all in one go, and you can undo it."),
      wishIn,
      el("div", {class: "row", style: "margin-top:8px"}, bAdd),
      wishBox,
      el("div", {class: "row", style: "margin-top:10px"}, bFix, bTick),
      fixOut) : null,
    out);
}

/* Builds the whole card (title and all) and puts it in `parent`; use when the page has no ready-made spot for it. */
function askAICard(parent, getCtx, opts) {
  const body = el("div", {});
  parent.append(el("section", {class: "card", id: "askcard"}, el("div", {class: "ch"}, el("h2", {}, "✨ Check & ask AI")), body));
  askAI(body, getCtx, opts);
}
