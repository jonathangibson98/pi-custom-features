/* The Hub's sections and built-in tiles, shared by the home page and the People page. */
const SECTIONS = [["ai", "AI Builder"], ["health", "Health & manager"], ["location", "Location"], ["files", "Files & Samba"], ["icons", "My icons"], ["localdev", "Local Devices"], ["features", "Home Features"], ["daily", "Daily Facts"], ["links", "My links"]];
/* these three open a page of the old Local Hub part directly, instead of a folder of tiles */
const PAGES = {localdev: ["lh/?s=devices", "Tuya, plugs, Bluetooth"], features: ["lh/?s=features", "Party, Sleep, Calendar"], daily: ["lh/?s=daily", "Birthdays & Deaths"]};
const SECMETA = {ai: ["🛠", "#5b6cff"], health: ["❤️", "#ff4d6d"], location: ["📍", "#ef476f"], files: ["📂", "#4cc9f0"], icons: ["🎨", "#a855f7"], localdev: ["📡", "#14b8a6"], features: ["🎉", "#f59e0b"], daily: ["🗓", "#22c55e"], links: ["🔗", "#6c8cff"]};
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
