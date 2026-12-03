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

const VERSION = "1.0.0";

const DEFAULTS = {
  title: "Launcher",
  icon: "mdi:rocket-launch",
  start_open: false,
  columns: 2,
  show: ["addons"], // addons, panels, dashboards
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

  static getStubConfig() {
    return { type: "custom:addon-launcher-card", title: "Settings", show: ["addons", "panels", "dashboards"] };
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const cfg = { ...DEFAULTS, ...config };
    if (typeof cfg.show === "string") cfg.show = [cfg.show];
    cfg.show = (cfg.show || []).map(norm);
    for (const k of ["hide", "extra"]) if (!Array.isArray(cfg[k])) cfg[k] = cfg[k] ? [cfg[k]] : [];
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

  _cacheKey() {
    return "addon-launcher-card:" + VERSION;
  }

  _readCache() {
    try {
      const c = JSON.parse(sessionStorage.getItem(this._cacheKey()) || "null");
      if (c && Date.now() - c.t < (this._config.cache_minutes || 5) * 60000) return c.addons;
    } catch (e) {
      /* no storage, no cache */
    }
    return null;
  }

  _writeCache(addons) {
    try {
      sessionStorage.setItem(this._cacheKey(), JSON.stringify({ t: Date.now(), addons }));
    } catch (e) {
      /* ignore */
    }
  }

  async _maybeLoad() {
    const cfg = this._config;
    if (!cfg || !this._hass || this._loading) return;
    if (!cfg.show.includes("addons")) {
      this._addons = [];
      return;
    }
    if (cfg.admin_only && this._hass.user && !this._hass.user.is_admin) return;
    const cached = this._readCache();
    if (cached) {
      this._addons = cached;
      return;
    }
    this._loading = true;
    try {
      const list = await this._hass.callWS({ type: "supervisor/api", endpoint: "/addons", method: "get" });
      const all = (list && (list.addons || (list.data && list.data.addons))) || [];
      const wanted = all.filter((a) => !cfg.only_running || a.state === "started");
      const infos = await pool(wanted, 5, (a) =>
        this._hass.callWS({ type: "supervisor/api", endpoint: "/addons/" + a.slug + "/info", method: "get" })
      );
      const out = [];
      wanted.forEach((a, i) => {
        const info = infos[i] && (infos[i].data || infos[i]);
        if (info && info.ingress) out.push({ slug: a.slug, name: a.name });
      });
      out.sort((a, b) => a.name.localeCompare(b.name));
      this._addons = out;
      this._addonError = "";
      this._writeCache(out);
    } catch (e) {
      this._addons = [];
      this._addonError = "Add-ons are not available here (this needs Home Assistant OS or Supervised, and an admin user).";
    }
    this._loading = false;
    this._sig = "";
    this._render();
  }

  _items() {
    const cfg = this._config;
    const hass = this._hass;
    if (!cfg) return [];
    const items = [];
    const seen = new Set();
    const add = (item) => {
      if (!item.path || seen.has(item.path)) return;
      if (matches(item, cfg.hide)) return;
      seen.add(item.path);
      item.name = lookup(item, cfg.names) || item.name;
      item.icon = lookup(item, cfg.icons) || item.icon || guessIcon(item.name);
      items.push(item);
    };

    for (const e of cfg.extra) {
      if (e && e.path) add({ id: e.path, name: e.name || e.path, path: e.path, icon: e.icon, group: "extra", forced: true });
    }
    const auto = [];
    if (cfg.show.includes("addons")) {
      for (const a of this._addons || []) auto.push({ id: a.slug, name: a.name, path: "/app/" + a.slug, group: "addons" });
    }
    if (hass && hass.panels) {
      const panels = Object.values(hass.panels);
      if (cfg.show.includes("panels")) {
        for (const p of panels) {
          if (!p || !p.url_path || !p.title) continue;
          if (!["custom", "iframe"].includes(p.component_name)) continue;
          if (/^hassio|^app$/.test(p.url_path)) continue;
          const name = hass.localize ? hass.localize("panel." + p.title) || p.title : p.title;
          auto.push({ id: p.url_path, name, path: "/" + p.url_path, icon: p.icon, group: "panels" });
        }
      }
      if (cfg.show.includes("dashboards")) {
        for (const p of panels) {
          if (!p || !p.url_path || p.component_name !== "lovelace") continue;
          auto.push({ id: p.url_path, name: p.title || p.url_path, path: "/" + p.url_path, icon: p.icon, group: "dashboards" });
        }
      }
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
