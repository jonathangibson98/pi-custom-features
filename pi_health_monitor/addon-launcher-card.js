/*
 * Launcher Card for Home Assistant
 *
 * One button that opens a tidy list of shortcuts, built automatically:
 *   - every installed add-on that has a web page (so new ones show up by themselves
 *     and removed ones disappear),
 *   - optionally your custom sidebar panels and dashboards,
 *   - plus any extra links you add by hand.
 *
 * Use it as:   type: custom:addon-launcher-card
 * Docs:        dashboard_cards/README.md
 */

const VERSION = "1.2.2";

const DEFAULTS = {
  title: "Launcher",
  icon: "mdi:rocket-launch",
  start_open: false,
  columns: 2,
  auto: true, // true = list everything found; false = only the shortcuts in `pick`, in that order
  pick: [], // add-on slugs / panel paths to show when auto is false
  show: ["addons"], // addons, panels, dashboards (when auto is true)
  only_running: true,
  admin_only: true,
  hide: [],
  names: {},
  icons: {},
  extra: [],
  cache_minutes: 5,
};

// Fallback icons, picked by words in the name. Override any of them with `icons:`.
const ICON_GUESS = [
  [/ssh|terminal|shell/i, "mdi:console"],
  [/file|samba|share/i, "mdi:folder-network"],
  [/health|monitor|system/i, "mdi:heart-pulse"],
  [/backup/i, "mdi:backup-restore"],
  [/photo|image|picture/i, "mdi:image-multiple"],
  [/party|light|lamp/i, "mdi:lightbulb-group"],
  [/zone|map|location|gps/i, "mdi:map-marker-radius"],
  [/travel|drive|route/i, "mdi:car-clock"],
  [/sleep/i, "mdi:sleep"],
  [/work|hours|time/i, "mdi:briefcase-clock"],
  [/team|sport|score/i, "mdi:scoreboard"],
  [/release|calendar/i, "mdi:calendar-star"],
  [/bill|money|duty|budget/i, "mdi:clipboard-check-outline"],
  [/voice|speech|assist|ai|chat/i, "mdi:robot-happy-outline"],
  [/cast|tv|screen/i, "mdi:cast"],
  [/vpn|tailscale|network/i, "mdi:lan"],
  [/mqtt|broker/i, "mdi:transit-connection-variant"],
  [/icloud|apple/i, "mdi:apple-icloud"],
  [/device|info/i, "mdi:cellphone-information"],
  [/people|person|info/i, "mdi:account-group"],
];
const DEFAULT_ICON = "mdi:puzzle";

const norm = (s) => String(s == null ? "" : s).toLowerCase();

function guessIcon(name) {
  for (const [re, icon] of ICON_GUESS) if (re.test(name)) return icon;
  return DEFAULT_ICON;
}

// A hide/names/icons key can be a slug, a name or a path. Match on any of them.
function keysFor(item) {
  return [item.id, item.name, item.path].map(norm).filter(Boolean);
}
function matches(item, list) {
  const ks = keysFor(item);
  return (list || []).some((h) => {
    const x = norm(h);
    return x && ks.some((k) => k === x || k.includes(x));
  });
}
function lookup(item, map) {
  const ks = keysFor(item);
  for (const key of Object.keys(map || {})) {
    const x = norm(key);
    if (ks.some((k) => k === x)) return map[key];
  }
  for (const key of Object.keys(map || {})) {
    const x = norm(key);
    if (x && ks.some((k) => k.includes(x))) return map[key];
  }
  return undefined;
}

// Run `fn` over `items` with at most `n` in flight.
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const idx = i++;
      try {
        out[idx] = await fn(items[idx]);
      } catch (e) {
        out[idx] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
  return out;
}


const ADDON_ERROR = "Add-ons are not available here (this needs Home Assistant OS or Supervised, and an admin user).";
const cacheKey = (running) => "addon-launcher-card:" + VERSION + ":" + (running ? "r" : "a");
const runningOnly = (cfg) => (cfg.auto === false ? false : !!cfg.only_running); // when you pick by hand, stopped add-ons are allowed

function readCache(minutes, running) {
  try {
    const c = JSON.parse(sessionStorage.getItem(cacheKey(running)) || "null");
    if (c && Date.now() - c.t < (minutes || 5) * 60000) return c.addons;
  } catch (e) {
    /* no storage, no cache */
  }
  return null;
}

function writeCache(addons, running) {
  try {
    sessionStorage.setItem(cacheKey(running), JSON.stringify({ t: Date.now(), addons }));
  } catch (e) {
    /* ignore */
  }
}

// Ask the Supervisor for add-ons that have a web page. Throws if it can't.
async function loadAddons(hass, cfg) {
  const running = runningOnly(cfg);
  const cached = readCache(cfg.cache_minutes, running);
  if (cached) return cached;
  const list = await hass.callWS({ type: "supervisor/api", endpoint: "/addons", method: "get" });
  const all = (list && (list.addons || (list.data && list.data.addons))) || [];
  const wanted = all.filter((a) => !running || a.state === "started");
  const infos = await pool(wanted, 5, (a) =>
    hass.callWS({ type: "supervisor/api", endpoint: "/addons/" + a.slug + "/info", method: "get" })
  );
  const out = [];
  wanted.forEach((a, i) => {
    const info = infos[i] && (infos[i].data || infos[i]);
    if (info && info.ingress) out.push({ slug: a.slug, name: a.name });
  });
  out.sort((a, b) => a.name.localeCompare(b.name));
  writeCache(out, running);
  return out;
}

// The final list of shortcuts for a config. Used by the card and by the editor.
function buildItems(cfg, hass, addons) {
  if (!cfg) return [];
  const items = [];
  const seen = new Set();
  const add = (item) => {
    if (!item.path || seen.has(item.path)) return;
    if (!item.forced && matches(item, cfg.hide)) return; // links you add by hand under extra are never hidden
    seen.add(item.path);
    item.name = lookup(item, cfg.names) || item.name;
    // An icon you picked on a link yourself (under extra) always wins. Otherwise: icons list, then the item's own, then a guess.
    item.icon = (item.forced && item.icon) || lookup(item, cfg.icons) || item.icon || guessIcon(item.name);
    items.push(item);
  };

  for (const e of cfg.extra) {
    if (e && e.path) add({ id: e.path, name: e.name || e.path, path: e.path, icon: e.icon, group: "extra", forced: true });
  }
  const picking = cfg.auto === false;
  const groups = picking ? ["addons", "panels", "dashboards"] : cfg.show;
  const auto = [];
  if (groups.includes("addons")) {
    for (const a of addons || []) auto.push({ id: a.slug, name: a.name, path: "/app/" + a.slug, group: "addons" });
  }
  if (hass && hass.panels) {
    const panels = Object.values(hass.panels);
    if (groups.includes("panels")) {
      for (const p of panels) {
        if (!p || !p.url_path || !p.title) continue;
        if (!["custom", "iframe"].includes(p.component_name)) continue;
        if (/^hassio|^app$/.test(p.url_path)) continue;
        const name = hass.localize ? hass.localize("panel." + p.title) || p.title : p.title;
        auto.push({ id: p.url_path, name, path: "/" + p.url_path, icon: p.icon, group: "panels" });
      }
    }
    if (groups.includes("dashboards")) {
      for (const p of panels) {
        if (!p || !p.url_path || p.component_name !== "lovelace") continue;
        auto.push({ id: p.url_path, name: p.title || p.url_path, path: "/" + p.url_path, icon: p.icon, group: "dashboards" });
      }
    }
  }
  if (picking) {
    // Only what was picked, in the order it was picked. Anything no longer there (removed add-on) is skipped.
    for (const id of cfg.pick || []) {
      const a = auto.find((x) => x.id === id || x.path === id);
      if (a) add(a);
    }
    return items;
  }
  // Hand-added links first, then the automatic ones; drop automatic duplicates of a name already shown.
  const names = new Set(items.map((i) => norm(i.name)));
  for (const a of auto) {
    if (names.has(norm(a.name)) && a.group !== "addons") continue;
    add(a);
    names.add(norm(a.name));
  }
  return items;
}

function normalizeConfig(config) {
  const cfg = { ...DEFAULTS, ...config };
  if (typeof cfg.show === "string") cfg.show = [cfg.show];
  cfg.show = (cfg.show || []).map(norm);
  for (const k of ["hide", "extra", "pick"]) if (!Array.isArray(cfg[k])) cfg[k] = cfg[k] ? [cfg[k]] : [];
  if (!cfg.names || typeof cfg.names !== "object") cfg.names = {};
  if (!cfg.icons || typeof cfg.icons !== "object") cfg.icons = {};
  return cfg;
}

class AddonLauncherCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._open = false;
    this._addons = null; // null = not loaded yet, [] = loaded but none
    this._addonError = "";
    this._loading = false;
    this._hass = null;
    this._sig = "";
  }

  static async getConfigElement() {
    return document.createElement("addon-launcher-card-editor");
  }

  static getStubConfig() {
    return { type: "custom:addon-launcher-card", title: "Settings", show: ["addons", "panels", "dashboards"] };
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const cfg = normalizeConfig(config);
    this._config = cfg;
    this._open = !!cfg.start_open;
    this._sig = "";
    this._render();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) this._maybeLoad();
    this._render();
  }

  getCardSize() {
    return this._open ? 1 + Math.ceil(this._items().length / (this._config.columns || 2)) : 1;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 3 };
  }

  // ---- data -------------------------------------------------------------------------------------------------------

  async _maybeLoad() {
    const cfg = this._config;
    if (!cfg || !this._hass || this._loading) return;
    if (cfg.auto !== false && !cfg.show.includes("addons")) {
      this._addons = [];
      return;
    }
    if (cfg.admin_only && this._hass.user && !this._hass.user.is_admin) return;
    const cached = readCache(cfg.cache_minutes, runningOnly(cfg));
    if (cached) {
      this._addons = cached;
      return;
    }
    this._loading = true;
    try {
      this._addons = await loadAddons(this._hass, cfg);
      this._addonError = "";
    } catch (e) {
      this._addons = [];
      this._addonError = ADDON_ERROR;
    }
    this._loading = false;
    this._sig = "";
    this._render();
  }

  _items() {
    return buildItems(this._config, this._hass, this._addons);
  }

  // ---- UI ---------------------------------------------------------------------------------------------------------

  _go(path) {
    history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }

  _render() {
    const cfg = this._config;
    if (!cfg) return;
    const hass = this._hass;
    if (cfg.admin_only && hass && hass.user && !hass.user.is_admin) {
      this.style.display = "none";
      return;
    }
    this.style.display = "";
    const items = this._items();
    const sig = JSON.stringify([this._open, items.map((i) => [i.path, i.name, i.icon]), this._addonError, this._loading, cfg.title, cfg.icon, cfg.columns]);
    if (sig === this._sig) return;
    this._sig = sig;

    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const cols = Math.max(1, Math.min(6, Number(cfg.columns) || 2));
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-card {
          overflow: hidden;
          background: var(--ha-card-background, var(--card-background-color, rgba(255,255,255,.06)));
          border-radius: var(--ha-card-border-radius, 20px);
        }
        .head {
          display: flex; align-items: center; gap: 12px; padding: 14px 16px;
          cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent;
        }
        .head:active { opacity: .8; }
        .head ha-icon { --mdc-icon-size: 26px; color: var(--primary-color); }
        .title { flex: 1; font-size: 16px; font-weight: 600; color: var(--primary-text-color); }
        .count { font-size: 12px; color: var(--secondary-text-color); }
        .chev { transition: transform .2s; color: var(--secondary-text-color); }
        .open .chev { transform: rotate(180deg); }
        .body { display: none; padding: 0 10px 12px; }
        .open .body { display: block; }
        .grid { display: grid; grid-template-columns: repeat(${cols}, minmax(0, 1fr)); gap: 8px; }
        .item {
          display: flex; align-items: center; gap: 10px; padding: 10px 12px; min-height: 44px; box-sizing: border-box;
          border-radius: 14px; cursor: pointer; border: 1px solid var(--divider-color, rgba(255,255,255,.12));
          background: rgba(127,127,127,.08); color: var(--primary-text-color); font-size: 14px;
          -webkit-tap-highlight-color: transparent; text-align: left;
        }
        .item:hover { background: rgba(127,127,127,.16); }
        .item:active { transform: scale(.98); }
        .item ha-icon { --mdc-icon-size: 22px; flex: none; color: var(--primary-color); }
        .item span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .note { padding: 8px 6px; font-size: 13px; color: var(--secondary-text-color); }
      </style>
      <ha-card class="${this._open ? "open" : ""}">
        <div class="head" role="button" tabindex="0" aria-expanded="${this._open}">
          <ha-icon icon="${esc(cfg.icon)}"></ha-icon>
          <div class="title">${esc(cfg.title)}</div>
          <div class="count">${items.length ? items.length : ""}</div>
          <ha-icon class="chev" icon="mdi:chevron-down"></ha-icon>
        </div>
        <div class="body">
          ${this._loading ? '<div class="note">Looking for add-ons...</div>' : ""}
          ${this._addonError ? `<div class="note">${esc(this._addonError)}</div>` : ""}
          ${!this._loading && !items.length && !this._addonError ? '<div class="note">Nothing to show yet. Check the card\'s <code>show</code> and <code>hide</code> settings.</div>' : ""}
          <div class="grid">
            ${items
              .map(
                (it, i) => `<div class="item" role="button" tabindex="0" data-i="${i}">
                  <ha-icon icon="${esc(it.icon)}"></ha-icon><span>${esc(it.name)}</span></div>`
              )
              .join("")}
          </div>
        </div>
      </ha-card>`;

    const head = this.shadowRoot.querySelector(".head");
    const toggle = () => {
      this._open = !this._open;
      this._sig = "";
      this._render();
    };
    head.addEventListener("click", toggle);
    head.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
    this.shadowRoot.querySelectorAll(".item").forEach((el) => {
      const go = () => this._go(items[Number(el.dataset.i)].path);
      el.addEventListener("click", go);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      });
    });
  }
}


// ---- visual editor ------------------------------------------------------------------------------------------------

const EDITOR_LABELS = {
  title: "Title (the text on the button)",
  icon: "Icon",
  show: "What to list automatically",
  mode: "How should the list be made?",
  add: "Add a shortcut",
  columns: "Buttons per row",
  start_open: "Open the list when the page loads",
  only_running: "Only list add-ons that are running",
  admin_only: "Only show to admin users",
  name: "Name",
  path: "Page address (for example /dashboard-cast)",
};

// Write only what differs from the defaults, so the YAML (if you ever look at it) stays short.
function cleanOut(cfg, raw) {
  const out = { type: "custom:addon-launcher-card" };
  for (const k of Object.keys(raw || {})) if (k !== "type" && !(k in DEFAULTS)) out[k] = raw[k]; // keep visibility, grid options...
  for (const k of Object.keys(DEFAULTS)) {
    if (JSON.stringify(cfg[k]) === JSON.stringify(DEFAULTS[k])) continue;
    out[k] = cfg[k];
  }
  return out;
}

class AddonLauncherCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._cfg = null;
    this._raw = {};
    this._hass = null;
    this._addons = [];
    this._error = "";
    this._loading = false;
    this._loaded = false;
    this._lastEmitted = "";
  }

  setConfig(config) {
    // Home Assistant hands our own change straight back; re-drawing then would steal the cursor from the field.
    const incoming = JSON.stringify(config || {});
    const mine = incoming === this._lastEmitted && this._cfg;
    this._raw = config || {};
    this._cfg = normalizeConfig(config || {});
    if (!mine) this._render();
    this._load();
  }

  set hass(hass) {
    this._hass = hass;
    this.shadowRoot.querySelectorAll("ha-form").forEach((f) => (f.hass = hass));
    this._load();
  }

  async _load() {
    if (this._loaded || this._loading || !this._hass || !this._cfg) return;
    this._loading = true;
    try {
      this._addons = await loadAddons(this._hass, { ...this._cfg, only_running: this._cfg.only_running });
      this._error = "";
    } catch (e) {
      this._addons = [];
      this._error = ADDON_ERROR;
    }
    this._loading = false;
    this._loaded = true;
    this._render();
  }

  _emit(cfg, redraw) {
    this._cfg = cfg;
    const out = cleanOut(cfg, this._raw);
    this._lastEmitted = JSON.stringify(out);
    this._raw = out;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: out }, bubbles: true, composed: true }));
    if (redraw) this._render();
  }

  _form(schema, data, onChange) {
    const f = document.createElement("ha-form");
    f.hass = this._hass;
    f.schema = schema;
    f.data = data;
    f.computeLabel = (sc) => EDITOR_LABELS[sc.name] || sc.name;
    f.addEventListener("value-changed", (ev) => {
      ev.stopPropagation();
      onChange(ev.detail.value);
    });
    return f;
  }

  // Every shortcut the card could make from the current settings, ignoring what is hidden / renamed so far.
  _candidates() {
    const c = this._cfg;
    return buildItems({ ...c, hide: [], names: {}, icons: {}, extra: [] }, this._hass, this._addons);
  }

  _render() {
    const cfg = this._cfg;
    if (!cfg) return;
    const root = this.shadowRoot;
    root.innerHTML = `<style>
      :host { display: block; }
      h3 { margin: 22px 0 4px; font-size: 15px; font-weight: 600; color: var(--primary-text-color); }
      p.help { margin: 0 0 10px; font-size: 13px; color: var(--secondary-text-color); }
      .row { border: 1px solid var(--divider-color); border-radius: 12px; padding: 10px 12px 2px; margin-bottom: 10px; }
      .row.off { opacity: .55; }
      .rhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
      .rname { font-weight: 600; font-size: 14px; color: var(--primary-text-color); }
      .rpath { font-size: 12px; color: var(--secondary-text-color); }
      button { cursor: pointer; border: 1px solid var(--divider-color); background: transparent; color: var(--primary-text-color);
        border-radius: 10px; padding: 8px 14px; font-size: 14px; }
      button.add { border-style: dashed; width: 100%; padding: 12px; color: var(--primary-color); }
      button.del { color: var(--error-color, #db4437); padding: 4px 10px; }
      button.mv { padding: 4px 10px; min-width: 36px; }
      button:disabled { opacity: .35; cursor: default; }
      .btns { display: flex; gap: 6px; flex: none; }
      button.add { margin: 0 0 12px; }
      .note { font-size: 13px; color: var(--secondary-text-color); padding: 6px 0 10px; }
    </style>`;
    const add = (el) => root.appendChild(el);
    const el = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };

    // 1. the basics
    const picking = cfg.auto === false;
    const schema = [
      { name: "title", selector: { text: {} } },
      { name: "icon", selector: { icon: {} } },
      {
        name: "mode",
        selector: {
          select: {
            mode: "list",
            options: [
              { value: "auto", label: "Show everything automatically" },
              { value: "pick", label: "Let me pick what to show" },
            ],
          },
        },
      },
    ];
    if (!picking) {
      schema.push({
        name: "show",
        selector: {
          select: {
            multiple: true,
            mode: "list",
            options: [
              { value: "addons", label: "Add-ons that have a web page" },
              { value: "panels", label: "Custom panels (like Browser Mod)" },
              { value: "dashboards", label: "Dashboards" },
            ],
          },
        },
      });
    }
    schema.push({ name: "columns", selector: { number: { min: 1, max: 6, mode: "box" } } }, { name: "start_open", selector: { boolean: {} } });
    if (!picking) schema.push({ name: "only_running", selector: { boolean: {} } });
    schema.push({ name: "admin_only", selector: { boolean: {} } });
    add(
      this._form(
        schema,
        { title: cfg.title, icon: cfg.icon, mode: picking ? "pick" : "auto", show: cfg.show, columns: cfg.columns, start_open: cfg.start_open, only_running: cfg.only_running, admin_only: cfg.admin_only },
        (v) => {
          const cur = this._cfg; // always the latest, not the config from when this was drawn
          const { mode, ...rest } = v;
          const next = { ...cur, ...rest };
          if (mode !== undefined) next.auto = mode !== "pick";
          const modeChanged = mode !== undefined && (mode === "pick") !== (cur.auto === false);
          const refetch = modeChanged || (rest.only_running !== undefined && rest.only_running !== cur.only_running);
          this._cfg = next;
          if (refetch) this._loaded = false;
          this._emit(next, modeChanged || (rest.show !== undefined && JSON.stringify(rest.show) !== JSON.stringify(cur.show)));
          if (refetch) this._load();
        }
      )
    );

    if (picking) {
      this._renderPicker(root, add, el);
    } else {
      this._renderAuto(root, add, el);
    }

    // extra links
    this._renderExtras(add, el);
  }

  _renderPicker(root, add, el) {
    const cfg = this._cfg;
    add(el("h3", "", "Your shortcuts"));
    add(el("p", "help", "Pick from your add-ons below. They show in the order listed here."));
    if (this._loading) add(el("div", "note", "Looking for add-ons..."));
    if (this._error) add(el("div", "note", this._error));
    const everything = this._everything();
    const picked = new Set(cfg.pick);
    const left = everything.filter((c) => !picked.has(c.id));
    const GROUP = { addons: "Add-on", panels: "Panel", dashboards: "Dashboard" };
    if (left.length) {
      add(
        this._form(
          [{ name: "add", selector: { select: { mode: "dropdown", options: left.map((c) => ({ value: c.id, label: c.name + "  \u00b7  " + (GROUP[c.group] || "") })) } } }],
          { add: "" },
          (v) => {
            if (!v.add) return;
            const cur = this._cfg;
            if (cur.pick.includes(v.add)) return;
            this._emit({ ...cur, pick: [...cur.pick, v.add] }, true);
          }
        )
      );
      const all2 = el("button", "add", "+ Add all of them");
      all2.addEventListener("click", () => {
        const cur = this._cfg;
        this._emit({ ...cur, pick: [...cur.pick, ...this._everything().filter((c) => !cur.pick.includes(c.id)).map((c) => c.id)] }, true);
      });
      add(all2);
    } else if (!this._loading) {
      add(el("div", "note", everything.length ? "Everything is already added." : "No add-ons found. If you expected some, check that they are installed and have a web page."));
    }
    const now = new Map(buildItems(cfg, this._hass, this._addons).map((i) => [i.id, i]));
    cfg.pick.forEach((id, i) => {
      const base = everything.find((c) => c.id === id);
      const row = el("div", "row" + (base ? "" : " off"));
      const head = el("div", "rhead");
      const lft = el("div");
      lft.appendChild(el("div", "rname", base ? base.name : id));
      lft.appendChild(el("div", "rpath", base ? base.path : "Not found right now (stopped or uninstalled), so it is not shown"));
      head.appendChild(lft);
      const btns = el("div", "btns");
      const mk = (label, title, fn, disabled) => {
        const b = el("button", label === "Remove" ? "del" : "mv", label);
        b.title = title;
        if (disabled) b.disabled = true;
        b.addEventListener("click", fn);
        btns.appendChild(b);
      };
      const move = (d) => () => {
        const cur = this._cfg;
        const arr = [...cur.pick];
        [arr[i], arr[i + d]] = [arr[i + d], arr[i]];
        this._emit({ ...cur, pick: arr }, true);
      };
      mk("\u2191", "Move up", move(-1), i === 0);
      mk("\u2193", "Move down", move(1), i === cfg.pick.length - 1);
      mk("Remove", "Remove", () => {
        const cur = this._cfg;
        this._emit({ ...cur, pick: cur.pick.filter((x) => x !== id) }, true);
      });
      head.appendChild(btns);
      row.appendChild(head);
      if (base) {
        const cur = now.get(id) || base;
        row.appendChild(
          this._form(
            [{ type: "grid", name: "", schema: [{ name: "name", selector: { text: {} } }, { name: "icon", selector: { icon: {} } }] }],
            { name: cur.name, icon: cur.icon },
            (v) => this._editShortcut(base, new Set(), { ...v, show: true })
          )
        );
      }
      add(row);
    });
  }

  // Everything that could be picked: add-ons, panels and dashboards.
  _everything() {
    return buildItems({ ...this._cfg, auto: true, show: ["addons", "panels", "dashboards"], hide: [], names: {}, icons: {}, extra: [] }, this._hass, this._addons);
  }

  _renderAuto(root, add, el) {
    const cfg = this._cfg;
    // 2. the automatic shortcuts
    add(el("h3", "", "Your shortcuts"));
    add(el("p", "help", "These are found automatically. Switch one off to hide it, or change its name or icon."));
    if (this._loading) add(el("div", "note", "Looking for add-ons..."));
    if (this._error && cfg.show.includes("addons")) add(el("div", "note", this._error));
    const cands = this._candidates();
    if (!cands.length && !this._loading) add(el("div", "note", "Nothing found yet. Check what is ticked under “What to list automatically”."));
    const hiddenIds = new Set(cands.filter((c) => matches(c, cfg.hide)).map((c) => c.id));
    const eff = new Map(buildItems({ ...cfg, hide: [] }, this._hass, this._addons).map((i) => [i.path, i]));
    for (const base of cands) {
      const hidden = hiddenIds.has(base.id);
      const now = eff.get(base.path) || base;
      const row = el("div", "row" + (hidden ? " off" : ""));
      const head = el("div", "rhead");
      const left = el("div");
      left.appendChild(el("div", "rname", base.name));
      left.appendChild(el("div", "rpath", base.path));
      head.appendChild(left);
      row.appendChild(head);
      row.appendChild(
        this._form(
          [{ type: "grid", name: "", schema: [{ name: "show", selector: { boolean: {} } }, { name: "name", selector: { text: {} } }, { name: "icon", selector: { icon: {} } }] }],
          { show: !hidden, name: now.name, icon: now.icon },
          (v) => this._editShortcut(base, hiddenIds, v)
        )
      );
      add(row);
    }

  }

  _renderExtras(add, el) {
    const cfg = this._cfg;
    add(el("h3", "", "Extra links"));
    add(el("p", "help", "Anything else you want in the list, like another dashboard. They show first."));
    cfg.extra.forEach((e, i) => {
      const row = el("div", "row");
      const head = el("div", "rhead");
      head.appendChild(el("div", "rname", e.name || "New link"));
      const del = el("button", "del", "Remove");
      del.addEventListener("click", () => this._emit({ ...this._cfg, extra: this._cfg.extra.filter((_, j) => j !== i) }, true));
      head.appendChild(del);
      row.appendChild(head);
      row.appendChild(
        this._form(
          [{ type: "grid", name: "", schema: [{ name: "name", selector: { text: {} } }, { name: "icon", selector: { icon: {} } }] }, { name: "path", selector: { text: {} } }],
          { name: e.name || "", icon: e.icon || "", path: e.path || "" },
          (v) => {
            const cur = this._cfg;
            const extra = cur.extra.map((x, j) => (j === i ? { name: v.name || "", icon: v.icon || undefined, path: v.path || "" } : x));
            for (const x of extra) if (x.icon === undefined) delete x.icon;
            this._emit({ ...cur, extra }, false);
          }
        )
      );
      add(row);
    });
    const addBtn = el("button", "add", "+ Add a link");
    addBtn.addEventListener("click", () => this._emit({ ...this._cfg, extra: [...this._cfg.extra, { name: "", path: "" }] }, true));
    add(addBtn);
  }

  _editShortcut(base, hiddenIds, v) {
    const cfg = this._cfg;
    const names = { ...cfg.names };
    const icons = { ...cfg.icons };
    const hidden = new Set(hiddenIds);
    if (v.show === false) hidden.add(base.id);
    else hidden.delete(base.id);
    if (v.name && v.name !== base.name) names[base.id] = v.name;
    else delete names[base.id];
    if (v.icon && v.icon !== base.icon) icons[base.id] = v.icon;
    else delete icons[base.id];
    // Keep hide entries you typed by hand that match nothing in the list; turn the rest into exact entries.
    const cands = this._candidates();
    const keep = cfg.hide.filter((h) => !cands.some((c) => matches(c, [h])));
    const hide = [...keep, ...cands.filter((c) => hidden.has(c.id)).map((c) => c.id)];
    const redraw = (v.show === false) !== hiddenIds.has(base.id);
    this._emit({ ...cfg, names, icons, hide }, redraw);
  }
}

if (!customElements.get("addon-launcher-card-editor")) customElements.define("addon-launcher-card-editor", AddonLauncherCardEditor);
if (!customElements.get("addon-launcher-card")) customElements.define("addon-launcher-card", AddonLauncherCard);

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "addon-launcher-card")) {
  window.customCards.push({
    type: "addon-launcher-card",
    name: "Launcher Card",
    description: "A button that opens an automatic list of your add-ons, panels, dashboards and extra links.",
    preview: false,
  });
}
console.info("%c ADDON-LAUNCHER-CARD %c v" + VERSION, "color:#fff;background:#03a9f4;font-weight:700", "color:#03a9f4");
