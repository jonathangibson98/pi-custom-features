/* App-style polish shared by every page: soft transitions, press feedback, a toast for quick confirmations, loading shimmer,
   phone-friendly sizing. Plain CSS plus toast(text, kind) and skeleton(n). Respects "reduce motion". */
(function () {
  const css = `
html{-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:transparent}
@media (prefers-reduced-motion:no-preference){
  html{scroll-behavior:smooth}
  @keyframes pg-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  @keyframes pop-in{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}
  @keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
  #v-lib,#v-help,#v-set,#v-edit,#build,#mine,#frames>iframe:not([hidden]),.fold-body:not([hidden]),#out>*,#tres>*{animation:pg-in .26s cubic-bezier(.2,.8,.2,1) both}
  .btn,.chip,.tab,button.tab,.pick,.li[role=button],.fold-h,summary,select,input[type=checkbox]{transition:transform .14s ease,background-color .18s ease,opacity .18s ease,box-shadow .2s ease,border-color .18s ease}
  .btn:active:not(:disabled),.chip:active,.pick:active,.li[role=button]:active{transform:scale(.97)}
  .card{transition:box-shadow .25s ease,border-color .25s ease}
  .fold-chev{transition:transform .22s cubic-bezier(.2,.8,.2,1)}
}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
:where(button,.btn,[role=button],a,summary,label.check,.pick,.chip,.tab){touch-action:manipulation;-webkit-user-select:none;user-select:none}
:where(input,textarea,select,button):focus-visible,[role=button]:focus-visible,summary:focus-visible{outline:2px solid var(--accent,#0a84ff);outline-offset:2px;border-radius:10px}
@media (pointer:coarse){input:not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea{font-size:16px}}
.btn:disabled{opacity:.55;cursor:default}
#dock,.bar{padding-bottom:calc(env(safe-area-inset-bottom,0px) + 8px)}
body{overscroll-behavior-y:none;-webkit-font-smoothing:antialiased}
.skel{height:56px;border-radius:14px;margin-top:10px;background:linear-gradient(100deg,rgba(128,128,128,.12) 30%,rgba(128,128,128,.26) 50%,rgba(128,128,128,.12) 70%);background-size:200% 100%;animation:shimmer 1.3s linear infinite}
#toasts{position:fixed;left:0;right:0;bottom:calc(env(safe-area-inset-bottom,0px) + 86px);display:flex;flex-direction:column;align-items:center;gap:8px;z-index:9999;pointer-events:none;padding:0 16px}
.toast{max-width:560px;padding:12px 16px;border-radius:16px;background:rgba(28,28,32,.92);color:#fff;font-size:.95rem;line-height:1.35;box-shadow:0 10px 30px rgba(0,0,0,.35);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);animation:pop-in .28s cubic-bezier(.2,.8,.2,1) both;border:1px solid rgba(255,255,255,.12)}
.toast.ok{border-color:rgba(52,199,89,.6)}.toast.bad{border-color:rgba(255,69,58,.7)}
.toast.out{opacity:0;transform:translateY(10px);transition:opacity .25s,transform .25s}
`;
  const s = document.createElement("style"); s.id = "polish-css"; s.textContent = css; document.head.append(s);
  window.toast = (text, kind) => {
    let box = document.getElementById("toasts");
    if (!box) { box = document.createElement("div"); box.id = "toasts"; box.setAttribute("aria-live", "polite"); document.body.append(box); }
    const t = document.createElement("div"); t.className = "toast " + (kind || ""); t.textContent = text; box.append(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 320); }, kind === "bad" ? 6000 : 3000);
  };
  window.skeleton = (n) => Array.from({length: n || 3}, () => { const d = document.createElement("div"); d.className = "skel"; return d; });
})();
