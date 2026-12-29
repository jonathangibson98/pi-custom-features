# Changelog

## 2.0.0

- **Renamed to Home Assistant Manager** (the plain Docker version is now **Device Health Manager**). The add-on keeps its slug, so nothing breaks when you update.
- **Zones tab** (was the Zone Creator add-on): search an address, tap or drag a pin, and create a zone with an optional AI name and icon. It also lists your zones with **Show** and **Delete**. New option `default_radius`.
- **Add-ons tab**: start, stop, restart and update any add-on, or **Update all**. Restart Home Assistant (after a config check) and **Back up now**, with your newest backups listed.
- **Logs tab**: Home Assistant, Supervisor, OS or any add-on log, with a filter and auto refresh.
- The sidebar entry is now **HA Manager**. The new tabs only show when running as a Home Assistant add-on.

## 1.11.0

- **Ignore a repair you can't fix.** On the "Home Assistant found problems" check there is now an **Ignore <type>** button for each repair it lists (for example no_current_backup). Tap it and that repair stops showing, along with its suggested fix, and the check goes green if nothing else is wrong. Ignored repairs are listed under "Ignored" at the bottom with a **Stop ignoring** button, so it is never lost for good.

## 1.10.3 - 2026-12-24

- **Launcher card: an icon you pick on your own link always shows.** The `icons:` list used to override the icon set on a link under `extra` (a leftover `icons:` line matching its path replaced it, and if that icon set wasn't loaded the icon was blank). Now the icon on the link itself wins over everything. Card version 1.2.2.

## 1.10.2 - 2026-12-22

- **Launcher card: links you add under `extra` are never hidden.** A `hide` entry like `browser-mod` matches part of a name, so it also hid your own link to `/browser-mod-config`. Now `hide` only hides the automatic items, so you can hide the automatic one and keep your own. Card version 1.2.1.

## 1.10.1 - 2026-12-18

- **The page no longer scrolls sideways on a phone.** Only up and down now.

## 1.10.0 - 2026-12-16

- **Ignore entities.** Open **Unavailable entities** and tap **Ignore** next to one, or add any entity (or a pattern with `*`) for things that only show up while in use. Ignored ones are not counted or scored.
- **Raspberry Pi firmware notices are left out**, since there is nothing to do about them from here.

## 1.9.0 - 2026-12-09

- **Recorder is now its own tab, and much simpler.** The page has **Health** and **Recorder** tabs. The Recorder tab shows one list called **Not being saved**, in plain groups (whole kinds, patterns, single things), one box to add anything (type a name, a kind like `weather`, or a pattern with `*`), and one setting up front: how many days of history to keep. Everything else (save interval, purge and repack, event types, the file itself, backups, check and restart) is under **More options**.
- **Tell the AI what you don't want saved.** Type it in plain words, for example "drive time sensors and weather", and press **Fill it in with AI**. It picks from your real entities (anything it makes up is thrown away), warns you if a pick is very broad, and adds the result as unsaved changes you can look over, trim, or undo with one tap. It uses the AI Task set up for this add-on.
- After saving, a banner offers **Restart Home Assistant** (two taps), and the configuration check runs by itself.
- An existing "only record these" list is kept exactly as it is and is no longer editable here.

## 1.8.0 - 2026-12-09

- **Edit your recorder settings from the page.** The new **Recorder settings** section edits `recorder.yaml` for you: how many days of history to keep, how often to save, automatic purge and repack, and what to stop recording. Pick whole **domains**, **patterns** with wildcards (each shows how many entities it matches), single **entities** (search by name) and **event types**, with a live count of how many entities you are leaving out. The busiest entities from the **Database** scan are one tap away.
- **Safe by design.** Every save keeps the old file as a backup (the last 10) and you can restore one from the page. Other keys and comments in the file are left alone, and a setting that did not change keeps its original lines. If the file contains something the editor does not understand, it turns editing off and shows the file instead of guessing.
- **Check configuration** and **Restart Home Assistant** buttons. The restart only goes through if Home Assistant says the configuration is valid, and needs a second tap so it can't happen by accident. Home Assistant reads recorder settings at start, so a restart is needed after saving.
- This needs `recorder: !include recorder.yaml` in your `configuration.yaml`. The page tells you if it can't find it.

## 1.7.0 - 2026-12-03

- **The Add-on Launcher dashboard card now comes with this add-on.** At start it copies the card into your `www` folder and adds it to your dashboard resources, so you no longer set it up by hand. After the first start, refresh the page and look for **Add-on Launcher** under **Add card**. Updating the add-on updates the card.
- New option **Install the Add-on Launcher dashboard card** (on by default). Turn it off if you do not want it. The add-on's log says what happened.

## 1.6.0 - 2026-12-02

- **Download Home Assistant Core updates ahead of time.** A new card on the page downloads the newest Core image now, with a progress bar, so installing the update later takes much less time. It only downloads; you still press Update yourself.
  - Optional: turn on *Download Core updates ahead of time* and it does this by itself whenever a new Core version comes out.
  - Needs Protection mode off (same as Junk cleanup) and about 2.5 GB free.
  - From automations: `hassio.addon_stdin` with input `predownload`.

## 1.5.2 - 2026-11-17

- **Better on phones** (built around the Home Assistant iPhone app): text fields no longer make iOS zoom in, buttons and switches are finger-sized, rows of tabs swipe sideways instead of getting cut off, and wide content or long error text no longer pushes the page sideways.

## 1.5.1 - 2026-11-17

- With `ai_task_entity` empty, the AI uses your **default AI**, picked at the top of Personalized Info (`select.default_ai_task`), then the first AI Task.

## 1.5.0 - 2026-11-17

- **Health checks** with a score out of 100, re-run every 10 minutes (or **Check again**), each with what to do about it:
  - Home Assistant repairs, unhealthy or unsupported warnings
  - updates waiting (Core, OS, Supervisor, add-ons) and how old your newest backup is
  - disk space, SD card / eMMC wear (when the card reports it), and a write test that catches a card gone read only
  - CPU temperature, under-voltage / throttling, tight memory, heavy load
  - unavailable entities, errors and warnings in the log (and which integrations cause them), internet and DNS response time
  - database size
- **Database**: which entities fill the recorder database (rows, share and about how much space each), the busiest statistics and events, how many days it keeps, and a ready-to-paste `recorder: exclude:` for the worst ones. Read only, scanned twice a day (`database_scan`) or with **Scan now**, and it gives up after 2 minutes.
- **Last 24 hours** charts for CPU, temperature and memory.
- **Ask AI what to fix**: your Home Assistant AI Task reads the report and gives a short, ordered fix list (`ai_task_entity`, empty picks one).
- Easier to read over wallpapers (tints behind the text when the wallpaper is bright).
- Stays light: standard library only, slow checks run every 10 minutes in the background. Needs Home Assistant API access now (restart after updating).

## 1.4.0 - 2026-11-17

- **Junk cleanup.** New card with **Clean now**: clears Docker build leftovers (from add-ons built on the Pi), old add-on images left after updates, and Alexa voice clips older than 30 days, and shows what it freed. Home Assistant can run it too: `hassio.addon_stdin` with `input: cleanup` (e.g. a monthly automation).
- Clearing Docker leftovers needs Docker access: turn off **Protection mode** on this add-on's Info tab. Without it the cleanup still clears old voice clips and says it skipped Docker.

## 1.3.1 - 2026-11-17

- Uses the shared **add-on wallpaper** you pick in Photo Hub (new *Add-on wallpaper* tab). This add-on's own Wallpaper option still wins when set.

## 1.3.0 - 2026-11-16

- **Pick the web UI wallpaper.** New **Wallpaper** option on the Configuration tab. Leave it empty to use your Home Assistant theme's wallpaper, enter `none` for no wallpaper, or point it at your own image: drop it in `/config/www` and enter the file name (e.g. `wallpaper.jpg`), `/local/wallpaper.jpg`, or a full `https://` link.

## 1.2.0 - 2026-11-16

- **Follows your Home Assistant theme.** The web UI now uses the colors of whatever theme Home Assistant is showing, light or dark, and changes live when you switch. Themes with a dashboard wallpaper and frosted-glass cards (like Apple / Liquid Glass themes) carry over too: wallpaper behind, see-through blurred cards, matching corners. Opened outside Home Assistant it keeps its own look.

## [1.1.1] - 13-11-2026

- Now published as a prebuilt image (`ghcr.io/jonathangibson98/{arch}-addon-pi_health_monitor`), so it installs without building on the Pi.
- Fix: serving the stats no longer races with the background sampler, and an old error message clears once sampling works again.
- Added `DOCS.md` for the Documentation tab; `docker-compose.yml` names the prebuilt image; the standalone health check uses the exec form.

## [1.1.0] - 02-11-2026

- Run as a standalone Docker / docker compose container (per-container stats via the Docker API)
- New `PORT`, `DOCKER_HOST` and `DISK_PATH` environment variables

## [1.0.0] - 10-05-2026

### Initial Release
