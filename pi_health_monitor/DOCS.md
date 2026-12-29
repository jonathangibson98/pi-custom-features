<!-- docs:header (generated, edit .github/docsgen) -->
# Home Assistant Manager

![Version](https://img.shields.io/badge/dynamic/yaml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjonathangibson98%2Fpi-custom-features%2Fmain%2Fpi_health_monitor%2Fconfig.yaml&query=%24.version&label=version&color=41BDF5&logo=homeassistant) ![Architectures](https://img.shields.io/badge/arch-aarch64%20%7C%20amd64-informational) ![Sidebar](https://img.shields.io/badge/sidebar-ingress-success) ![Prebuilt image](https://img.shields.io/badge/image-GHCR-2ea44f?logo=docker) ![AI Task](https://img.shields.io/badge/AI-ai__task-8A2BE2?logo=googlegemini) ![Docker](https://img.shields.io/badge/also%20runs%20in-Docker-2496ED?logo=docker)

> One page to keep Home Assistant healthy and in hand: health checks, recorder settings, add-on controls, backups, zones and logs. Runs in Docker as Device Health Manager.

## At a glance

| | |
|---|---|
| Version | `2.0.0` |
| Slug | `pi_health_monitor` |
| Architectures | `aarch64`, `amd64` |
| Opens from | the sidebar (**HA Manager**, ingress) |
| Extra ports | none |
| Folders it can reach | `homeassistant_config` |
| API access | Home Assistant API, Supervisor API |
| MQTT | not used |
| Takes commands via `hassio.addon_stdin` | yes |
| Install | prebuilt image from GHCR |

**You'll need:**

- Nothing extra
- An `ai_task` entity (optional, for fix tips and zone names)

## Contents

- [What it shows](#what-it-shows)
- [Health checks](#health-checks)
- [Database](#database)
- [Recorder settings](#recorder-settings)
- [Add-ons](#add-ons)
- [Zones](#zones)
- [Logs](#logs)
- [Last 24 hours](#last-24-hours)
- [Use](#use)
- [Permissions](#permissions)
- [Running without Home Assistant](#running-without-home-assistant)
- [Junk cleanup](#junk-cleanup)
- [Add-on Launcher card](#add-on-launcher-card)
- [Core update download](#core-update-download)
- [Ignoring a repair you can't fix](#ignoring-a-repair-you-cant-fix)
- [Configuration reference](#configuration-reference)
- [Help and feedback](#help-and-feedback)
<!-- /docs:header -->

Lightweight dashboard for the health of the machine Home Assistant runs on.

## What it shows

- **CPU** use, core count and clock speed, **temperature** (°C and °F), **memory**, **disk**, **load average** and **uptime**.
- **Throttling / power:** Raspberry Pi under-voltage, frequency capping, throttling and soft temperature limit, both right now and since boot. Shows "Not exposed on this hardware" where the board doesn't report it.
- A table of **Home Assistant Core, the Supervisor and every started add-on**, sorted by CPU, with RAM and RAM %.

The page refreshes every 5 seconds.

## Health checks

A score out of 100 and a list of checks, worst first, each with what to do. They run every 10 minutes in the background (**Check again** runs them now):

- **Home Assistant health**: anything in Repairs, and whether the Supervisor calls the system unhealthy or unsupported.
- **Updates** waiting for Core, OS, Supervisor and add-ons, and **how old your newest backup is**.
- **Storage**: how full the disk is, SD card / eMMC wear when the card reports it, and a small write test (a dying SD card often turns read only).
- **Temperature, power and load**: hot CPU, under-voltage or throttling, memory or CPU running out.
- **Entities** that are unavailable (the full list is under *More detail*).
- **Log**: errors and warnings in `home-assistant.log` since the last restart, and which integrations cause most of them.
- **Network**: how fast the internet and DNS answer.
- **Database** size.

**Ask AI what to fix** sends the report to your Home Assistant AI Task and shows a short, ordered fix list. Set `ai_task_entity`, or leave it empty to use the first AI Task entity.

## Database

Shows which entities fill Home Assistant's recorder database (the default SQLite `home-assistant_v2.db`): rows, share of all rows and about how much space each takes, plus the busiest statistics and events and how many days of history it keeps. Under the table is a ready-to-paste `recorder: exclude:` block for the worst offenders. Excluded entities stop showing in history graphs, so only exclude what you don't need history for.

The scan only reads the database, runs twice a day (turn off with `database_scan`) or with **Scan now**, and gives up after 2 minutes so it never bogs the Pi down. MariaDB / PostgreSQL databases aren't scanned.

## Recorder settings

Open the **Recorder** tab to choose what Home Assistant saves to its database, without writing YAML. It edits `recorder.yaml` in your config folder.

- **Tell the AI what you don't want saved:** type it in plain words and press **Fill it in with AI**. It chooses from your real entities and adds them to the list as changes that are not saved yet. Look them over, remove any you want to keep, or press **Undo AI changes**. It needs the AI Task set up in the add-on options, and a warning appears if a pick covers a large part of your entities.
- **Not being saved** is the list of what is left out (`exclude`): whole kinds such as `weather`, patterns with `*` such as `sensor.example_*` (each shows how many entities it matches), single things, and events. The add box takes a name, a kind or a pattern. Left-out things stop showing in history graphs.
- **Biggest space hogs** appears after a database scan (see Database above) and offers the worst offenders as one-tap buttons.
- **Keep history for** is `purge_keep_days`. **More options** holds `commit_interval`, `auto_purge`, `auto_repack`, event types, **Show the file**, **Check configuration**, **Restart Home Assistant** and backups.

Press **Save changes**. The configuration check runs by itself, then a banner offers **Restart Home Assistant**. Home Assistant only reads recorder settings when it starts, so nothing changes until it restarts. The restart needs two taps and only goes ahead if Home Assistant says the configuration is valid.

Every save first keeps the old file as a backup (the last 10), and **Restore** puts one back; restoring is itself backed up. The editor only rewrites the settings it manages. Other keys such as `db_url`, an "only record these" (`include`) list and comments elsewhere in the file stay as they were. If it finds something in `include` or `exclude` it does not understand, it turns editing off and shows the file, so nothing is ever guessed at.

It needs `recorder: !include recorder.yaml` in `configuration.yaml`; if that line is missing or the recorder is set up elsewhere, the page says so. The AI, name search, configuration check and restart need the Home Assistant add-on; when this runs as a plain Docker container you can still edit the file by typing entries.

## Add-ons

Open the **Add-ons** tab (add-on only) to see every installed add-on with its state and version.

- **Start, Stop, Restart** one add-on. Stop and Update ask for a second tap. This add-on can't stop or update itself from here.
- **Update** one add-on, or **Update all** to go through every add-on with an update, one at a time. This add-on is left out of Update all.
- **Check configuration** and **Restart Home Assistant**: the restart checks the configuration first and refuses if it finds a problem.
- **Backups**: **Back up now** makes a full backup, and the newest ones are listed with a **Delete** button (asks first).

## Zones

Open the **Zones** tab to create a Home Assistant zone: search an address (US Census, OpenStreetMap and Photon together) or paste `lat, lon`, tap the map or drag the pin, then set name, icon, radius and passive. The AI button suggests a short name and icon that matches your existing zones (it uses `ai_task_entity`). Below the form is the list of your zones with **Show** and **Delete**. Only zones made in the UI can be deleted. Zone Creator used to be its own add-on and is now part of this one.

## Logs

Open the **Logs** tab and pick Home Assistant Core, the Supervisor, the operating system or any add-on. It shows the latest lines, with a filter box and an **Auto refresh** switch.

## Last 24 hours

Small charts of CPU, temperature and memory, one point a minute, kept in memory (they start over when the add-on restarts).

## Use

1. Install and start the add-on.
2. Turn on **Show in sidebar** and open **Pi Health**.

Options: `default_radius` (zone size in meters, default 100), `database_scan` (scan the database twice a day, default on), `ai_task_entity` (AI for fix tips, optional) and `wallpaper`.

## Permissions

The add-on uses the Supervisor API with the `manager` role to read system and add-on statistics, updates, backups and repairs, and the Home Assistant API to list entities and ask the AI Task. It reads the config folder for the log and the database. Beyond the optional junk cleanup and Core download, it starts, stops, restarts and updates add-ons, makes and deletes backups, and creates and deletes zones, only when you press those buttons. It also only changes `recorder.yaml` in your config folder when you press **Save changes** in Recorder settings (the old version is kept as a backup first), and it restarts Home Assistant only when you press **Restart Home Assistant**.

## Running without Home Assistant

The same `app.py` also runs as a plain Docker container called **Device Health Manager**. It shows your Docker containers instead of add-ons, and only the Health and Recorder tabs (Add-ons, Zones and Logs need Home Assistant). See the repository README for the `docker compose` setup and its environment variables (`PORT`, `DOCKER_HOST`, `DISK_PATH`).

## Junk cleanup

**Clean now** clears what piles up on a Pi: the Docker build cache from add-ons built on it, old add-on images left after updates, and Alexa voice clips (`/config/www/alexa_tts`) older than 30 days. It shows what it freed.

- For the Docker part, turn off **Protection mode** on this add-on's Info tab (Home Assistant only gives Docker access then).
- Run it monthly with an automation:

```yaml
triggers:
  - trigger: time
    at: "04:30:00"
conditions:
  - condition: template
    value_template: "{{ now().day == 1 }}"
actions:
  - action: hassio.addon_stdin
    data:
      addon: <your Pi Health Monitor add-on slug>
      input: cleanup
  - action: tts.clear_cache
```

## Add-on Launcher card

This add-on also installs a dashboard card, **Add-on Launcher**: one button that opens a list of your add-ons, panels and dashboards, which builds itself. At start the add-on copies the card into `/config/www/addon-launcher-card/` and adds it to your dashboard resources, then you refresh the page and find it under **Add card**. It has a visual editor, so no YAML is needed. Turn it off with the **Install the Add-on Launcher dashboard card** option.

## Core update download

Home Assistant installs a Core update by downloading its Docker image, and that download is most of the wait. **Download update now** (on the page, under Junk cleanup) fetches the newest Core image ahead of time. Later, when you press Update in Settings > Updates, the image is already on the Pi, so it only has to unpack and restart.

- The card shows your Core version and whether the newest one is already downloaded. The button only works when an update is waiting, and a progress bar shows while it downloads.
- It needs about 2.5 GB free. If there is less, it says so and does nothing. Run Junk cleanup first.
- Turn off **Protection mode** on this add-on's Info tab (Home Assistant only gives Docker access then). It is the same switch Junk cleanup uses.
- It only downloads. It never installs the update, and nothing restarts.
- To do it by itself, turn on **Download Core updates ahead of time** on the Configuration tab. Each time a new Core version comes out it downloads in the background (checked every 10 minutes). If a download fails it does not retry that version, but it tries the next one.
- Or start it from an automation:

```yaml
actions:
  - action: hassio.addon_stdin
    data:
      addon: <your Pi Health Monitor add-on slug>
      input: predownload
```

## Ignoring a repair you can't fix

If Home Assistant keeps listing a repair you cannot or do not want to deal with (for example `no_current_backup`), tap **Ignore** next to it on the "Home Assistant found problems" check. It stops showing, and so does its suggested fix. Undo it any time under Ignored, with **Stop ignoring**.

<!-- docs:config (generated from config.yaml) -->
## Configuration reference

Every option on the add-on's **Configuration** tab, with its default. Change them there, then restart the add-on.

| Option | Default | Type | What it does |
|---|---|---|---|
| `wallpaper` | *(empty)* | text, optional | **Wallpaper.** Background image for this add-on's web UI. Leave empty to use your Home Assistant theme's wallpaper, "none" for no wallpaper, or an image: put it in /config/www and enter its file name (pic.jpg) or /local/pic.jpg, or a full https:// link. |
| `database_scan` | `true` | true / false | **Scan the database twice a day.** Looks at which entities fill Home Assistant's recorder database. Read only, and stops after 2 minutes. Turn off on a very slow SD card; Scan now still works. |
| `predownload_core` | `false` | true / false | **Download Core updates ahead of time.** When a Home Assistant Core update comes out, download it in the background so installing it later is quick. Needs Protection mode off and about 2.5 GB free. You can also press Download update now on the page. |
| `launcher_card` | `true` | true / false | **Install the Add-on Launcher dashboard card.** Puts the "Add-on Launcher" card in your dashboards' card list (one button that opens a list of your add-ons, panels and dashboards). It is added for you at start and updated with this add-on. Turn off if you do not want it. |
| `ai_task_entity` | *(empty)* | text, optional | **AI for fix tips (optional).** The AI Task entity used by "Ask AI what to fix". Leave empty to use the first one Home Assistant has. |
| `default_radius` | `100` | whole number (10–5000) | **Default zone radius (meters).** Starting radius for new zones made on the Zones tab. You can change it for each zone. |
<!-- /docs:config -->

<!-- docs:footer (generated) -->
## Help and feedback

- **Logs:** the add-on's **Log** tab shows what it's doing and most errors in plain words.
- **Changes:** see the [changelog](CHANGELOG.md) (also on the add-on's **Changelog** tab).
- **Problems or ideas:** [open an issue](https://github.com/jonathangibson98/pi-custom-features/issues) and include the add-on version and the log.
- **Pages follow your theme:** every page in this repository picks up your Home Assistant theme and wallpaper automatically.
- **On your phone:** the pages are built for the Home Assistant iPhone and Android apps. Turn on **Show in sidebar** to reach them from the app's menu.
<!-- /docs:footer -->
