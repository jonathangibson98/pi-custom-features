"use strict";
// Fields per section: [key, label, type, help]. type: text | num | bool | pass | list:a|b|c
const GROUPS = {
  ai: ["AI Builder", [
    ["ai_task_entity", "AI task entity", "text", "The ai_task entity that writes your automations."],
    ["helper_ai_task_entity", "Helper AI task entity", "text", "Optional second one for small jobs. Empty = use the main one."],
    ["request_timeout", "AI request timeout (seconds)", "num", "30 to 600."],
    ["match_entity_id", "Match entity ids", "bool", "Let the AI fix entity ids that do not exist."],
    ["template_file", "Package file", "text", "Where AI Builder writes its package, relative to /config."],
    ["appdaemon_apps_dir", "AppDaemon apps folder", "text", ""],
    ["backup_path", "Backup folder", "text", ""],
    ["backup_keep", "Backups to keep", "num", "1 to 200."],
    ["files_path", "File reader folder", "text", ""],
    ["files_scan_interval", "File scan every (seconds)", "num", "5 to 3600."],
    ["files_api_token", "File API token", "pass", ""],
    ["spotify_playlist", "Spotify playlist", "text", ""],
    ["spotify_friday_refresh", "Spotify Friday refresh time", "text", "HH:MM"],
    ["facts_file_path", "Facts file path", "text", "Empty = default place."],
  ]],
  health: ["Health & manager", [
    ["database_scan", "Scan the database for problems", "bool", ""],
    ["predownload_core", "Pre-download the next Core update", "bool", ""],
    ["launcher_card", "Add-on launcher card", "bool", "Keeps the dashboard launcher card up to date."],
  ]],
  location: ["Location", [
    ["default_radius", "Default zone radius (metres)", "num", "10 to 5000."],
  ]],
  files: ["Files & Samba", [
    ["samba_enabled", "Samba file sharing", "bool", "Set ports 445 and 139 in the add-on's Network section to reach it from other devices."],
    ["terminal_enabled", "Web terminal", "bool", ""],
    ["root_path", "Root folder", "text", "/ means everything the add-on can see."],
    ["trash_path", "Trash folder", "text", "Empty = delete straight away."],
    ["admin_user", "Admin user (sign-in outside Home Assistant)", "text", ""],
    ["admin_password", "Admin password", "pass", ""],
    ["hide_from_web", "Hide from the file manager", "list", "One name per line."],
    ["hide_from_samba", "Hide from Samba", "list", "One name per line."],
    ["puid", "Samba user id", "num", ""],
    ["pgid", "Samba group id", "num", ""],
    ["ssh_username", "SSH user name", "text", ""],
    ["ssh_password", "SSH password", "pass", "SSH turns on when a password or key is set. Set port 22 in Network."],
    ["ssh_authorized_keys", "SSH public keys", "list", "One key per line."],
    ["ssh_sftp", "Allow SFTP", "bool", ""],
    ["ssh_allow_tcp_forwarding", "Allow SSH port forwarding", "bool", ""],
    ["packages", "Extra terminal packages", "list", "One Alpine package per line."],
    ["init_commands", "Commands to run on start", "list", "One command per line."],
  ]],
  hub: ["Hub", [
    ["app_ai_builder", "App: AI Builder", "bool", "Automations, dashboards, cards, announcements, facts."],
    ["app_manager", "App: Health & manager", "bool", "Health, Recorder, Add-ons, Logs."],
    ["app_location", "App: Location (Zones)", "bool", ""],
    ["app_files", "App: Files, Samba, terminal & SSH", "bool", "The old Mobile Files & Samba add-on."],
    ["app_icons", "App: My icons", "bool", "Search your saved SVG icons and copy their names."],
    ["app_local_devices", "App: Local Devices", "bool", "Tuya devices, Cloud Intelligence plugs and Bluetooth lights (the old Local Hub add-on)."],
    ["app_home_features", "App: Home Features", "bool", "Party Lights, Sleep Tracker and Calendar Plus."],
    ["app_daily_facts", "App: Daily Facts", "bool", "Birthdays and Deaths."],
    ["lh_party_port", "Party page port for dashboards", "num", "0 = off. A free port number turns on a Party-only page for wall tablets (no settings)."],
    ["lh_check_seconds", "Sleep Tracker: check every (seconds)", "num", ""],
    ["lh_keep_days", "Sleep Tracker: keep history (days, 0 = forever)", "num", ""],
    ["lh_backup_path", "Sleep Tracker: backup folder", "text", ""],
    ["lh_backup_every", "Sleep Tracker: backup", "list:off|daily|weekly", ""],
    ["lh_backup_keep", "Sleep Tracker: backups to keep", "num", ""],
    ["lh_lookahead_days", "Calendar Plus: look ahead (days)", "num", ""],
    ["lh_upcoming_count", "Calendar Plus: upcoming events shown", "num", ""],
    ["lh_refresh_minutes", "Calendar Plus: refresh (minutes)", "num", ""],
    ["lh_combined_days", "Calendar Plus: combined view (days)", "num", ""],
    ["icon_paths", "Icon folders for My icons", "list", "One folder per line, under /homeassistant, /share, /media or /addon_configs. Empty = the SVG maker's save folder from Photo Hub."],
    ["wallpaper", "Wallpaper", "text", "Empty = your theme's wallpaper, none = no wallpaper, or an image path like /local/wall.jpg."],
    ["log_level", "Log level", "list:debug|info|warning|error", ""],
    ["ha_url", "Home Assistant address", "text", "Only needed if the default does not work."],
    ["ha_token", "Home Assistant token", "pass", "Only needed if the default does not work."],
    ["mqtt_host", "MQTT host", "text", ""],
    ["mqtt_port", "MQTT port", "num", ""],
    ["mqtt_user", "MQTT user", "text", ""],
    ["mqtt_password", "MQTT password", "pass", ""],
  ]],
};
const $ = id => document.getElementById(id);
const g = (new URLSearchParams(location.search).get("g")) in GROUPS ? new URLSearchParams(location.search).get("g") : "ai";
let OPT = {}, SET = {};
function say(t, err) { const m = $("msg"); m.hidden = !t; m.textContent = t || ""; m.className = "msg" + (err ? " err" : ""); }
async function api(p, body) {
  try {
    const r = await fetch(p, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await r.json();
  } catch (e) { return { ok: false, error: String(e) }; }
}
function draw() {
  $("h").textContent = GROUPS[g][0] + " options";
  $("tabs").remove();
  const f = $("form"); f.replaceChildren();
  GROUPS[g][1].forEach(([k, label, type, help]) => {
    if (!(k in OPT) && !["database_scan", "predownload_core", "launcher_card", "default_radius"].includes(k) && !type.startsWith("pass")) { /* option not in this version */ }
    const d = document.createElement("div"); d.className = "f" + (type === "bool" ? " chk" : "");
    const l = document.createElement("label"); const id = "o_" + k; l.htmlFor = id;
    let inp;
    if (type === "bool") { inp = document.createElement("input"); inp.type = "checkbox"; inp.checked = k.startsWith("app_") ? OPT[k] !== false : !!OPT[k]; l.prepend(inp); l.append(document.createTextNode(label)); d.append(l); }
    else {
      l.textContent = label; d.append(l);
      if (type === "list") { inp = document.createElement("textarea"); inp.rows = 3; inp.value = (Array.isArray(OPT[k]) ? OPT[k] : []).join("\n"); }
      else if (type.startsWith("list:")) { inp = document.createElement("select"); type.slice(5).split("|").forEach(o => { const op = new Option(o, o); inp.append(op); }); inp.value = OPT[k] || "info"; }
      else { inp = document.createElement("input"); inp.type = type === "num" ? "number" : type === "pass" ? "password" : "text";
        if (type === "pass") { inp.placeholder = (OPT[k] && OPT[k].secret_set) ? "Set. Type to change." : "Not set"; inp.autocomplete = "new-password"; }
        else inp.value = OPT[k] == null ? "" : OPT[k]; }
      d.append(inp);
    }
    inp.id = id; inp.dataset.k = k; inp.dataset.t = type;
    if (help) { const s = document.createElement("small"); s.textContent = help; d.append(s); }
    if (type === "pass" && OPT[k] && OPT[k].secret_set) {
      const c = document.createElement("label"); const cb = document.createElement("input"); cb.type = "checkbox"; cb.dataset.clear = k;
      c.append(cb, document.createTextNode(" Clear it")); c.style.fontWeight = "400"; d.append(c);
    }
    f.append(d);
  });
}
$("save").onclick = async () => {
  const changes = {}, clear = [];
  document.querySelectorAll("#form [data-k]").forEach(e => {
    const k = e.dataset.k, t = e.dataset.t;
    if (t === "bool") changes[k] = e.checked;
    else if (t === "pass") { if (e.value) changes[k] = e.value; }
    else if (t === "list") changes[k] = e.value.split("\n").map(x => x.trim()).filter(Boolean);
    else if (t === "num") { if (e.value !== "") changes[k] = Number(e.value); }
    else changes[k] = e.value;
  });
  document.querySelectorAll("#form [data-clear]").forEach(e => { if (e.checked) clear.push(e.dataset.clear); });
  say("Saving…");
  const r = await api("api/opt", { changes, clear });
  if (!r.ok) return say(r.error || "Save failed", true);
  say("Saved. Most options only apply after the add-on restarts.");
  const b = document.createElement("button"); b.type = "button"; b.textContent = "Restart add-on now";
  b.onclick = async () => { say("Restarting… this page will stop answering for a few seconds."); await api("api/opt/restart", {}); };
  $("msg").append(document.createElement("br"), b);
};
(async () => {
  const r = await api("api/opt");
  if (!r.ok) { $("form").textContent = "Could not read the options."; return; }
  OPT = r.options; draw();
})();
