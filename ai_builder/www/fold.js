/* Folding cards: optional sections start closed and show a one-line summary, so the page stays short on a phone.
   Mark a card with data-fold="closed" (or "open"). Check / Ask / Try cards (#checkcard, #askcard, #trycard) fold by themselves.
   foldSum(id, text) sets the summary shown next to the title; foldOpen(id) opens one. */
(function () {
  const css = ".fold-h{display:flex;align-items:center;gap:8px;cursor:pointer;-webkit-user-select:none;user-select:none}.fold-h h2{flex:1;min-width:0}"
    + ".fold-sum{margin-left:8px;font-size:.8rem;font-weight:400;color:var(--dim,#888);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:48%}"
    + ".fold-chev{flex:none;width:10px;height:10px;border-right:2px solid var(--dim,#888);border-bottom:2px solid var(--dim,#888);transform:rotate(45deg);transition:transform .15s;margin:0 4px 3px 0}"
    + ".fold-h[aria-expanded=true] .fold-chev{transform:rotate(-135deg);margin-bottom:-3px}.fold-body{margin-top:12px}.fold-body[hidden]{display:none}"
    + ".card[data-folded] > .fold-h{margin-bottom:0}";
  const stl = document.createElement("style"); stl.textContent = css; document.head.append(stl);
  const KEY = "fold:" + (location.pathname.split("/").filter(Boolean).pop() || "home"), AUTO = {askcard: 1, checkcard: 1, trycard: 1};
  let saved = {}; try { saved = JSON.parse(sessionStorage.getItem(KEY) || "{}") } catch (e) { saved = {} }
  const keyOf = c => c.id || ((c.querySelector(".ch h2") || {}).textContent || "").replace(/^\s*\d+\s*/, "").trim();
  const find = id => [...document.querySelectorAll("section.card[data-folded]")].find(c => c.id === id || keyOf(c) === id);
  function fold(c) {
    if (c.dataset.folded) return;
    const mode = c.dataset.fold || (AUTO[c.id] ? "closed" : "");
    const ch = c.querySelector(":scope > .ch"); if (!mode || !ch) return;
    c.dataset.folded = "1";
    const body = document.createElement("div"); body.className = "fold-body";
    const note = ch.querySelector("p");
    [...c.children].forEach(x => { if (x !== ch) body.append(x) });
    if (note) body.prepend(note);
    c.append(body);
    const sum = document.createElement("span"); sum.className = "fold-sum"; sum.dataset.sum = "1";
    const h2 = ch.querySelector("h2"); (h2 || ch).append(sum);
    const chev = document.createElement("span"); chev.className = "fold-chev"; chev.setAttribute("aria-hidden", "true"); ch.append(chev);
    ch.classList.add("fold-h"); ch.setAttribute("role", "button"); ch.tabIndex = 0;
    const key = keyOf(c);
    const set = on => { body.hidden = !on; ch.setAttribute("aria-expanded", on ? "true" : "false"); };
    set(key in saved ? !!saved[key] : mode === "open");
    const tog = () => { const on = body.hidden; set(on); saved[key] = on; try { sessionStorage.setItem(KEY, JSON.stringify(saved)) } catch (e) { /* ignore */ } };
    ch.addEventListener("click", ev => { if (ev.target.closest("button,a,input,select")) return; tog(); });
    ch.addEventListener("keydown", ev => { if ((ev.key === "Enter" || ev.key === " ") && ev.target === ch) { ev.preventDefault(); tog(); } });
  }
  const run = () => document.querySelectorAll("section.card").forEach(fold);
  window.foldSum = (id, text) => { const c = find(id); const s = c && c.querySelector("[data-sum]"); if (s && s.textContent !== text) s.textContent = text || ""; };
  window.foldOpen = id => { const c = find(id); const h = c && c.querySelector(":scope > .fold-h"); if (h && h.getAttribute("aria-expanded") !== "true") h.click(); };
  run();
  new MutationObserver(run).observe(document.body, {childList: true, subtree: true});
})();
