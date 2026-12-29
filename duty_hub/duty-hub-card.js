/* Duty Hub card for Home Assistant.
 *
 * Shows what is due and your buy list with tick boxes:
 *   type: custom:duty-hub-card
 *
 * It reads sensor.duty_hub_lists and sends ticks straight to the Duty Hub add-on, so no to-do lists are needed.
 * Older setups that only have to-do lists still work: it falls back to them when that sensor is missing (or set source: todo).
 * Which lists to use comes from sensor.duty_hub, so no setup is needed. Optional settings:
 *   title: Home                  # heading, default "Duty Hub"
 *   show: [bills, need, want]    # which sections to show, in this order
 *   bills: todo.my_bills         # use a different list for a section (also need: and want:)
 *   entity: sensor.duty_hub      # where to find the list names
 *
 * Ticking a bill marks it paid in Duty Hub, ticking a need or want marks it got. Items typed into the Need or Want
 * box are added to the buy list. Duty Hub picks changes up within about 15 seconds.
 */
(() => {
  const SECTIONS = {
    bills: {label: "Due", icon: "💵", empty: "Nothing due. 🎉", add: false},
    need: {label: "Need to buy", icon: "❗", empty: "Nothing needed.", add: true, ph: "Add something you need"},
    want: {label: "Want to buy", icon: "✨", empty: "Nothing on the wish list.", add: true, ph: "Add something you want"},
  };
  const DEFAULTS = {bills: "todo.duty_hub_bills", need: "todo.duty_hub_need_to_buy", want: "todo.duty_hub_want_to_buy"};
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const URL_RE = /https?:\/\/[^\s<>"']+/;
  const split = text => {
    const m = URL_RE.exec(text || "");
    if (!m) return {link: "", rest: String(text || "").trim()};
    return {link: m[0], rest: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/^[\s·-]+|[\s·-]+$/g, "")};
  };

  class DutyHubCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({mode: "open"});
      this._items = {};   // section -> [{uid, summary, description}]
      this._sig = {};     // section -> last seen state signature
      this._gone = new Set();  // uids ticked a moment ago, hidden straight away
      this._msg = "";
      this._busy = {};
    }

    setConfig(config) {
      this._config = Object.assign({title: "Duty Hub", show: ["bills", "need", "want"], entity: "sensor.duty_hub"}, config || {});
      if (!Array.isArray(this._config.show)) this._config.show = ["bills", "need", "want"];
      this._config.show = this._config.show.filter(k => SECTIONS[k]);
      this._draw();
    }

    static getStubConfig() { return {}; }

    getCardSize() {
      return 2 + this._config.show.reduce((n, k) => n + Math.min((this._items[k] || []).length, 8) + 1, 0);
    }

    _addon() {
      const c = this._config;
      if (c.source === "todo") return false;
      const h = this._hass;
      return !!(h && h.states[c.lists || "sensor.duty_hub_lists"]);
    }

    _addonItems(key) {
      const st = this._hass.states[this._config.lists || "sensor.duty_hub_lists"];
      return ((st && st.attributes && st.attributes[key]) || []).map(i => ({uid: i.uid, summary: i.summary, description: i.description, status: "needs_action"}));
    }

    _send(payload) {
      return this._hass.callService("mqtt", "publish", {topic: "duty_hub/cmd", payload: JSON.stringify(payload)});
    }

    _entity(key) {
      const c = this._config;
      if (c[key]) return c[key];
      const lists = ((this._hass && this._hass.states[c.entity]) || {attributes: {}}).attributes.todo_lists || {};
      return lists[key] || DEFAULTS[key];
    }

    set hass(h) {
      this._hass = h;
      if (!this._config) return;
      if (this._addon()) {
        const st = h.states[this._config.lists || "sensor.duty_hub_lists"];
        const sig = st.state + "|" + st.last_updated;
        if (sig !== this._asig) {
          this._asig = sig;
          for (const key of this._config.show) this._items[key] = this._addonItems(key);
          for (const u of [...this._gone]) if (!this._config.show.some(k => this._items[k].some(i => i.uid === u))) this._gone.delete(u);
          this._msg = "";
          this._draw();
        }
        return;
      }
      for (const key of this._config.show) {
        const st = h.states[this._entity(key)];
        const sig = st ? st.state + "|" + st.last_updated : "missing";
        if (sig !== this._sig[key]) {
          this._sig[key] = sig;
          if (st) this._load(key); else { this._items[key] = null; this._draw(); }
        }
      }
    }

    async _load(key) {
      const ent = this._entity(key);
      try {
        const r = await this._hass.callWS({type: "call_service", domain: "todo", service: "get_items", target: {entity_id: ent},
          service_data: {status: "needs_action"}, return_response: true});
        this._items[key] = ((r && r.response && r.response[ent] && r.response[ent].items) || []).filter(i => i.status !== "completed");
        for (const u of [...this._gone]) if (!this._items[key].some(i => i.uid === u)) this._gone.delete(u);
        this._msg = "";
      } catch (e) {
        this._msg = "Could not read " + ent + ".";
      }
      this._draw();
    }

    async _call(service, data, key) {
      try {
        await this._hass.callService("todo", service, data);
      } catch (e) {
        this._msg = "Home Assistant said no: " + (e && e.message ? e.message : "try again");
        this._draw();
      }
      clearTimeout(this._t);
      this._t = setTimeout(() => this._load(key), 1200);
    }

    _tick(key, uid) {
      this._gone.add(uid);
      this._draw();
      if (this._addon()) {
        this._send({action: "tick", list: key, id: uid}).catch(e => { this._gone.delete(uid); this._msg = "Could not reach Duty Hub: " + (e && e.message ? e.message : "try again"); this._draw(); });
        return;
      }
      this._call("update_item", {entity_id: this._entity(key), item: uid, status: "completed"}, key);
    }

    _add(key, text) {
      text = String(text || "").trim();
      if (!text) return;
      this._busy[key] = true;
      if (this._addon()) {
        this._send({action: "add", list: key, name: text.slice(0, 120)}).catch(e => { this._msg = "Could not reach Duty Hub: " + (e && e.message ? e.message : "try again"); this._draw(); }).then(() => { this._busy[key] = false; });
        return;
      }
      this._call("add_item", {entity_id: this._entity(key), item: text.slice(0, 120)}, key).then(() => { this._busy[key] = false; });
    }

    _draw() {
      if (!this._config) return;
      const root = this.shadowRoot;
      const keep = {};
      root.querySelectorAll("input[data-add]").forEach(i => { keep[i.dataset.add] = i.value; });
      const parts = this._config.show.map(key => this._section(key)).join("");
      root.innerHTML = `<style>
        :host{display:block}
        ha-card{padding:14px 16px 12px;overflow:hidden}
        h1{font-size:var(--ha-card-header-font-size,20px);font-weight:600;margin:0 0 6px;color:var(--primary-text-color)}
        h2{display:flex;justify-content:space-between;align-items:baseline;font-size:12px;letter-spacing:.07em;text-transform:uppercase;
           color:var(--secondary-text-color);margin:14px 0 4px;font-weight:700}
        h2 em{font-style:normal;text-transform:none;letter-spacing:0}
        .row{display:flex;align-items:center;gap:12px;padding:7px 0;border-bottom:1px solid var(--divider-color)}
        .row:last-of-type{border-bottom:0}
        .row.out{opacity:.35;text-decoration:line-through;transition:opacity .2s}
        button.box{flex:none;width:26px;height:26px;border-radius:8px;border:2px solid var(--secondary-text-color);background:none;cursor:pointer;padding:0;
                   color:var(--primary-color);font-size:16px;line-height:1}
        button.box:hover,button.box:focus-visible{border-color:var(--primary-color);outline:none}
        .mid{flex:1;min-width:0}
        .mid b{display:block;font-weight:500;color:var(--primary-text-color);overflow-wrap:anywhere}
        .mid small{display:block;color:var(--secondary-text-color);font-size:12px;overflow-wrap:anywhere}
        a.lnk{flex:none;font-size:12px;color:var(--primary-color);text-decoration:none;border:1px solid var(--divider-color);border-radius:10px;padding:4px 9px}
        .empty{color:var(--secondary-text-color);padding:8px 0;font-size:14px}
        .miss{color:var(--warning-color,#b26a00);padding:8px 0;font-size:13px}
        form{display:flex;gap:8px;margin-top:8px}
        input{flex:1;min-width:0;font:inherit;font-size:16px;padding:8px 10px;border-radius:10px;border:1px solid var(--divider-color);
              background:var(--secondary-background-color,transparent);color:var(--primary-text-color)}
        form button{flex:none;font:inherit;padding:0 14px;border-radius:10px;border:0;background:var(--primary-color);color:var(--text-primary-color,#fff);cursor:pointer}
        .msg{color:var(--error-color,#c00);font-size:13px;margin-top:8px}
      </style><ha-card>${this._config.title ? `<h1>${esc(this._config.title)}</h1>` : ""}${parts}${this._msg ? `<div class="msg">${esc(this._msg)}</div>` : ""}</ha-card>`;
      root.querySelectorAll("input[data-add]").forEach(i => { if (keep[i.dataset.add] != null) i.value = keep[i.dataset.add]; });
      root.querySelectorAll("button.box").forEach(b => { b.onclick = () => this._tick(b.dataset.key, b.dataset.uid); });
      root.querySelectorAll("form[data-key]").forEach(f => {
        f.onsubmit = ev => {
          ev.preventDefault();
          const inp = f.querySelector("input");
          const v = inp.value;
          inp.value = "";
          this._add(f.dataset.key, v);
        };
      });
    }

    _section(key) {
      const S = SECTIONS[key], items = this._items[key];
      const ent = this._entity(key);
      const head = (n) => `<h2><span>${S.icon} ${esc(S.label)}</span><em>${n == null ? "" : n}</em></h2>`;
      if (!this._addon() && (items === null || (this._hass && !this._hass.states[ent]))) {
        return head("") + `<div class="miss">The list ${esc(ent)} was not found. In Duty Hub open Settings → Dashboard to-do lists and tap Create the lists for me.</div>`;
      }
      if (!items) return head("") + `<div class="empty">Loading…</div>`;
      const shown = items.filter(i => !this._gone.has(i.uid));
      const rows = shown.map(i => {
        const {link, rest} = split(i.description);
        const when = key === "bills" ? (i.description || "") : rest;
        return `<div class="row"><button class="box" data-key="${key}" data-uid="${esc(i.uid)}" aria-label="Tick ${esc(i.summary)}"></button>
          <div class="mid"><b>${esc(i.summary)}</b>${when ? `<small>${esc(when)}</small>` : ""}</div>
          ${link ? `<a class="lnk" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Link ↗</a>` : ""}</div>`;
      }).join("");
      const add = S.add ? `<form data-key="${key}"><input data-add="${key}" maxlength="120" placeholder="${esc(S.ph)}" enterkeyhint="done" aria-label="${esc(S.ph)}"><button type="submit">Add</button></form>` : "";
      return head(shown.length || "") + (rows || `<div class="empty">${esc(S.empty)}</div>`) + add;
    }
  }

  if (!customElements.get("duty-hub-card")) customElements.define("duty-hub-card", DutyHubCard);
  window.customCards = window.customCards || [];
  if (!window.customCards.some(c => c.type === "duty-hub-card")) {
    window.customCards.push({type: "duty-hub-card", name: "Duty Hub", description: "Bills that are due and your buy list, with tick boxes.", preview: false});
  }
})();
