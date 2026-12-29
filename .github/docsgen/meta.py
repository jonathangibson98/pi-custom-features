"""Hand-written summaries for each add-on. Everything else (versions, options, defaults) is read from config.yaml."""

REPO = "jonathangibson98/pi-custom-features"
RAW = "https://raw.githubusercontent.com/" + REPO + "/main"

ORDER = ["ai_builder", "photo_shuffle", "voice_chat", "personal_ai_speech", "pi_health_monitor",
         "team_tracker_lite", "zone_creator"]

CATEGORY = {
    "ai_builder": "Build & create", "photo_shuffle": "Build & create", 
    "voice_chat": "Voice & AI", "personal_ai_speech": "Voice & AI",
    "pi_health_monitor": "System", "team_tracker_lite": "Tracking",
    "zone_creator": "Build & create",
    
}

META = {
    "ai_builder": {
        "tagline": "Describe what you want in plain English and your Home Assistant AI builds it: automations, scripts, scenes, "
                   "helpers, template sensors, dashboards and cards. Also voice announcements, dashboard facts, text-file sensors and backups.",
        "features": [
            "**Build**: automations, scripts, scenes, helpers, template sensors, blueprints and more from a plain-English request, checked before anything is saved",
            "**Dashboards**: open any dashboard, ask for changes and see a live preview drawn with your real cards and theme at your screen's exact size (cast TV, Nest Hub, tablet, phone, or **My screens** read from Browser Mod sensors)",
            "**Does it fit?** measures the real page and **Make it fit** sends the overflow to the AI. Every save keeps the version before it",
            "**Cards**: make and edit single cards with a preview",
            "**Voice & facts**: AI announcements on a schedule or a dashboard switch, and rotating facts saved to sensors",
            "**Files** (formerly File Reader): text files as sensors over MQTT, updated from automations or the REST API",
            "**Backup**: one-click and scheduled backups of everything the add-on made",
        ],
        "needs": ["An `ai_task` entity (any AI integration that offers AI Task)", "MQTT (optional, for Files sensors)"],
    },
    "photo_shuffle": {
        "tagline": "Everything photos in one place: folder shuffles and Unsplash collections as image entities, one wallpaper for every "
                   "add-on page, a Photo Editor with AI tools, SVG Maker, and photo upload with AI analysis.",
        "features": [
            "**Folders** and **Unsplash** collections published as `image` entities over MQTT, shuffled on a timer",
            "**Wallpaper**: one background for every add-on page in this repository, with darken, lighten and blur",
            "**Photo Editor**: crop, adjust, filters and AI edits through your `ai_task` entity",
            "**SVG Maker**: trace photos into clean SVG icons, or have the AI draw a logo",
            "**Analyze**: upload one photo or a batch from your phone, let an AI describe each one (objects, scene, tags), and save it to a destination you tap",
            "Pictures move between tabs in one tap (edit a shuffle photo, set it as wallpaper, trace it as an icon)",
            "Resizes images for dashboards (default 1920 px, JPEG quality 85)",
        ],
        "needs": ["MQTT (Mosquitto add-on or your own broker)", "A free Unsplash access key (only for Unsplash)", "An `ai_task` entity (only for AI edits, logos and photo analysis)"],
    },
    "voice_chat": {
        "tagline": "Hands-free voice conversation with any Home Assistant conversation agent, answered out loud on the speakers you choose.",
        "features": [
            "Talk from any phone or browser; the reply plays on one or several speakers, or in the browser",
            "Works with any conversation agent (Assist, OpenAI, Google, Ollama, Personal AI…), switchable on the page",
            "Hands-free mode with silence detection",
            "Household info and live entity values given to the AI as context",
            "Runs as an add-on or as a plain Docker container",
        ],
        "needs": ["A conversation agent, an STT and a TTS engine in Home Assistant", "HTTPS for the microphone (built-in self-signed port 8443, or Home Assistant's own HTTPS)"],
        "docker": True,
    },
    "personal_ai_speech": {
        "tagline": "Natural text-to-speech with emotion tags and local speech-to-text, as an OpenAI-compatible server for the Personal AI integration.",
        "features": [
            "Local **Kokoro** text-to-speech with `[happy]`, `[whisper]`, `[sad]`… emotion tags",
            "Local **faster-whisper** speech-to-text",
            "OpenAI-compatible `/v1/audio/speech` and `/v1/audio/transcriptions` on port 8880",
            "Optional proxy to OpenAI or another compatible server",
            "Test page in the sidebar",
        ],
        "needs": ["A 64-bit system, 4 GB RAM or more recommended", "About 120 MB download on first start", "The Personal AI integration (to use it from Home Assistant)"],
    },
    "pi_health_monitor": {
        "tagline": "One page to keep Home Assistant healthy and in hand: health checks, recorder settings, add-on controls, backups, zones and logs. Runs in Docker as Device Health Manager.",
        "features": [
            "CPU, temperature, memory, disk, load and uptime, refreshed every 5 seconds",
            "Raspberry Pi under-voltage and throttling, now and since boot",
            "Per add-on CPU and RAM (or per container when run in Docker)",
            "Health checks: storage wear, updates, backups, repairs, log errors and unavailable entities",
            "**Database**: which entities fill your recorder database the most",
            "**Recorder settings**: choose what to stop recording and how long to keep history, edited in `recorder.yaml` with backups and a config check",
            "**Add-ons**: start, stop, restart and update add-ons (or update them all), restart Home Assistant after a config check, and back up now",
            "**Zones**: search an address or drop a pin, then create, list and delete Home Assistant zones, with optional AI name and icon",
            "**Logs**: read Home Assistant, Supervisor, OS and any add-on's log with a filter and auto refresh",
            "AI fix tips through your `ai_task` entity",
            "Runs as an add-on (Home Assistant Manager) or as a plain Docker container (Device Health Manager, Health and Recorder tabs only)",
        ],
        "needs": ["Nothing extra", "An `ai_task` entity (optional, for fix tips and zone names)"],
        "docker": True,
    },
    "team_tracker_lite": {
        "tagline": "One lightweight sports sensor: pick any team from a menu and switch whenever you like.",
        "features": [
            "Any team from ESPN's leagues, chosen in the sidebar panel",
            "One sensor (`sensor.team_tracker`) with game state, score, teams and colors",
            "Live game: follow any game that's on right now",
            "Optional calendar feed on port 8100 for your phone",
            "**Score lights**: flash lights in the team's colors when they score",
        ],
        "needs": ["MQTT (Mosquitto add-on or your own broker)"],
    },
    "zone_creator": {
        "tagline": "Search an address, drop a pin and create a Home Assistant zone, with optional AI name and icon suggestions.",
        "features": [
            "Searches three free geocoders at once (US Census, OpenStreetMap, Photon)",
            "Paste coordinates, drag the pin and set the radius on the map",
            "AI name and icon suggestions through your `ai_task` entity",
            "Zones appear immediately in Home Assistant",
        ],
        "needs": ["Nothing extra", "An `ai_task` entity (optional)"],
    },
}
