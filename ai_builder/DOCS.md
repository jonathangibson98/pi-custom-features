<!-- docs:header (generated, edit .github/docsgen) -->
# Creator & AI Builder

![Version](https://img.shields.io/badge/dynamic/yaml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjonathangibson98%2Fpi-custom-features%2Fmain%2Fai_builder%2Fconfig.yaml&query=%24.version&label=version&color=41BDF5&logo=homeassistant) ![Architectures](https://img.shields.io/badge/arch-aarch64%20%7C%20amd64-informational) ![Sidebar](https://img.shields.io/badge/sidebar-ingress-success) ![Prebuilt image](https://img.shields.io/badge/image-GHCR-2ea44f?logo=docker) ![MQTT](https://img.shields.io/badge/MQTT-optional-660066?logo=mqtt) ![AI Task](https://img.shields.io/badge/AI-ai__task-8A2BE2?logo=googlegemini)

> Describe what you want in plain English and your Home Assistant AI builds it: automations, scripts, scenes, helpers, template entities, dashboards and cards. Also voice announcements, dashboard facts, text-file sensors and backups.


## Home Assistant Hub home page

The sidebar entry opens a home page of tiles, grouped as **AI Builder**, **Health & manager**, **Location** and **My links**. Tap a tile to open that page. Tap the ⚙ button to edit: ✎ changes a tile's name and picture (upload one or paste a picture address), ↑ and ↓ reorder it, and a built-in tile can be hidden (and shown again with **Show hidden tiles**). **+ Add a link** makes your own tile for any address: a web address like `http://192.168.1.150:5001`, or a Home Assistant path like `/config/dashboard`. You can also set a background picture and the page title.

The Health & manager and Location pages are the old Pi Health Monitor / Home Assistant Manager add-on, built in: Health, Recorder, Add-ons (start, stop, update, restart Home Assistant, back up), Logs and Zones. They need the add-on's `manager` role and Docker access (already in its configuration). The options `database_scan`, `predownload_core`, `launcher_card` and `default_radius` belong to them. On first start the add-on copies the old add-on's settings and ignore lists over, and **Copy settings from the old Health Monitor** (⚙ menu) does it again. Uninstall the old add-on once you are happy.

## Household sensor

In **Settings, General**, pick **Household sensor**: the one sensor that describes your people, such as the Personalized Info sensor. The AI is told how it is laid out (attribute names and person keys, not their values), and announcements and facts get their own **Include everyone's info** tick (it sends `everyone_text`). **Include music preferences** sends its `music_text` (Personalized Info 2.2.0 or newer). You do not need data sources for these. Push announcements again afterwards.

## At a glance

| | |
|---|---|
| Version | `3.2.0` |
| Slug | `ai_builder` |
| Architectures | `aarch64`, `amd64` |
| Opens from | the sidebar (**Creator & AI Builder**, ingress) |
| Network | host network (needed for Tuya discovery and Bluetooth) |
| Folders it can reach | `homeassistant_config`, `all_addon_configs`, `addons`, `addon_config`, `share`, `media`, `backup`, `ssl` |
| API access | Home Assistant API, Supervisor API |
| MQTT | optional (used when available) |
| Takes commands via `hassio.addon_stdin` | yes |
| Install | prebuilt image from GHCR |

**You'll need:**

- An `ai_task` entity (any AI integration that offers AI Task)
- MQTT (optional, for Files sensors)

## Contents

- [Build](#build)
- [How to use it](#how-to-use-it)
    - [Example requests](#example-requests)
    - [What each type does](#what-each-type-does)
    - [Add-on auto-fixes](#add-on-auto-fixes)
    - [Safety for files and code](#safety-for-files-and-code)
    - [Made so far, and how the tabs work together](#made-so-far-and-how-the-tabs-work-together)
- [Changing something that exists](#changing-something-that-exists)
- [Configuration (applies to the whole add-on)](#configuration-applies-to-the-whole-add-on)
- [One-time setup for template entities](#one-time-setup-for-template-entities)
- [Where things go](#where-things-go)
- [Checks the add-on does for you](#checks-the-add-on-does-for-you)
- [Troubleshooting](#troubleshooting)
- [Privacy](#privacy)
- [Announcements](#announcements)
- [My announcements](#my-announcements)
    - [Import your own script or automation](#import-your-own-script-or-automation)
- [Announcement tabs](#announcement-tabs)
- [Run an announcement on a schedule](#run-an-announcement-on-a-schedule)
- [Dashboard card switch](#dashboard-card-switch)
- [Save to a file and show it on a card](#save-to-a-file-and-show-it-on-a-card)
- [Renaming](#renaming)
- [Announcement troubleshooting](#announcement-troubleshooting)
- [Security](#security)
- [Facts](#facts)
- [My facts](#my-facts)
- [The editor](#the-editor)
- [Facts settings](#facts-settings)
- [Facts troubleshooting](#facts-troubleshooting)
- [Cards](#cards)
- [Making a card](#making-a-card)
- [Changing it](#changing-it)
- [Preview](#preview)
- [Notes](#notes)
- [Start from an announcement or fact](#start-from-an-announcement-or-fact)
- [Check & ask AI](#check--ask-ai)
- [Test](#test)
- [Backup](#backup)
- [Choosing where backups go](#choosing-where-backups-go)
- [Importing](#importing)
- [Dashboards](#dashboards)
- [Files](#files)
    - [Sending updates from automations and scripts](#sending-updates-from-automations-and-scripts)
- [Configuration reference](#configuration-reference)
- [Help and feedback](#help-and-feedback)
<!-- /docs:header -->

Builds Home Assistant things from plain English (automations, scenes, scripts, template entities, helpers, AppDaemon apps, pyscripts, blueprints, whole add-ons), makes AI voice announcements, makes AI facts and AI-written dashboard cards, and backs up its own data. Use the tab bar at the top of the panel: **Build / Announcements / Facts / Cards / Backup**.

# Build

## How to use it

1. Open **Creator & AI Builder** from the sidebar.
2. Type what you want. Be specific about devices, times, and conditions.
3. Pick a type, or leave it on **Let AI decide**.
4. Tap **Build it**. Gemini-style backends can take a minute or two.
5. Read the result. Tap **See the config** to view it.
6. Tap **Create**. Use **Create all** if there are several items.

Not right? Type a change in the box under the results and tap **Revise**.

### Example requests

- "When the entry temperature is over 76 and someone is home, run the fans for 20 minutes, then stop. Add a switch to override it."
- "Template sensor that shows how many lights are on in the house."
- "Script that turns off all lights and locks the front door, called Goodnight."
- "Helper to hold a target temperature between 65 and 80."

### What each type does

| Type | What it makes | Where it goes |
|---|---|---|
| Automation | Automation | HA, Settings -> Automations |
| Scene | Scene | HA, Settings -> Scenes |
| Script | Script | HA, Settings -> Scripts |
| Template entity | Sensor, binary sensor, switch, button, number, dropdown, light, fan, cover or lock | The `template_file` path |
| Helper | input_boolean, input_number, input_select, input_text, input_datetime, counter, timer | HA, Settings -> Helpers |
| AppDaemon app | A Python app plus its config | `apps/ai_builder/<name>.py` and `.yaml` under `appdaemon_apps_dir` |
| Pyscript | A pyscript file | `/config/pyscript/<name>.py` |
| Blueprint | An automation or script blueprint | `/config/blueprints/<domain>/ai_builder/` |
| Add-on | A full local add-on (config, Dockerfile, run.sh, docs) | `/addons/<slug>/` |

**AppDaemon**: new apps go in an `ai_builder` subfolder with their own `.yaml`, so your existing `apps.yaml` is never touched. AppDaemon reloads on its own. Check the AppDaemon log afterward.

**Pyscript**: needs the Pyscript integration installed (the `/config/pyscript` folder must exist). The add-on calls `pyscript.reload` after writing.

**Add-ons**: after creating one, go to Settings -> Add-ons -> Add-on Store -> menu -> Check for updates, then open it under Local add-ons. The add-on checks that `config.yaml` is valid, Python files parse, and warns if `run.sh` uses `with-contenv` without `init: false`.

### Add-on auto-fixes

AI-written add-ons break in predictable ways, so the add-on knows what works on your system and repairs these before you create anything. Each fix is shown on the card as "Fixed automatically".

- Per-architecture base images like `amd64-base` (fail with "no match for platform") are replaced with `ghcr.io/home-assistant/base:latest`
- A leftover `build.yaml` is removed
- `run.sh` gets the `#!/usr/bin/with-contenv bashio` first line, and `config.yaml` gets `init: false`
- `pip install` gets `--break-system-packages`, and a missing `chmod` on `run.sh` is added
- Unquoted versions are quoted, old 32-bit architectures are dropped, and old folder-map names are corrected

It also blocks creation when `config.yaml` has bad schema types, options missing from the schema, invalid `map` entries, or a bad `startup`/`boot` value.

If an add-on you already have fails to build, pick it under **Change something that already exists**, paste the build error from the Supervisor log into your request, and create the fix.

### Safety for files and code

AppDaemon apps, pyscripts and add-ons are real code that runs on your system. Read it before you tap Create. The add-on also:

- Checks Python for syntax errors and blocks creating broken code
- Refuses to write outside its allowed folders
- Never overwrites a file without asking. If it exists, you get an **Overwrite it** button
- Keeps a backup of every file it overwrites, in the add-on's own `/data/backups` folder

### Made so far, and how the tabs work together

The **Made so far** tab lists the template entities the add-on manages, everything made in the Announcements, Facts and Cards tabs, and what the Builder created recently, with the names Home Assistant shows now. **Rename** works on all of them (scripts, automations, scenes, helpers and template entities) and changes the name in Home Assistant and in the add-on at the same time.

The Builder's AI is also told about your announcements and facts, so you can ask for things like *"when Sam gets home, run my Birthdays announcement"* and it uses the right script.

When you rename, push or save in one tab, the other tabs refresh their lists by themselves.

## Editor tab

Open **Editor** (under Build), choose **Automations** or **Scripts**, and tap one. Every trigger, condition and step is a card you can open: pick entities, areas and devices from search lists, pick a service and fill its fields (numbers, on/off, dropdowns come from the service itself), set waits with hours, minutes and seconds, and nest if/then/else, choose, repeat and parallel blocks. Use the arrows to reorder, the copy button to duplicate, the power button to switch a step off without deleting it, and **Edit as YAML** on any card (or **Whole thing as YAML** at the bottom) for anything the pickers don't cover. It understands both the classic format and the newer one (`zone.entered`, `lock.is_locked` and similar).

Nothing changes until you tap **Save**. Saving keeps the last 8 versions, which you can load from **Earlier versions**. Only automations and scripts made in the Home Assistant editor can be saved this way; ones written in YAML files can't.

## Changing something that exists

Open **Change something that already exists**, search by name or tap a filter (Automations, Scripts, Scenes, Template entities, Helpers, AppDaemon, Pyscript, Add-ons), and pick one. It lists your UI-created automations, scenes and scripts, **all your template entities** (made in Helpers, written in a YAML file, or made by this add-on), your helpers, your AppDaemon `.py` files, your pyscript files, and your local add-ons. Describe the change and the AI gets the current settings to edit. The result overwrites the original when you tap **Save changes**. Template helpers go through Home Assistant's own edit form. Templates written in YAML are read straight from your files (`templates.yaml`, `template:` in `configuration.yaml`, packages), with or without a `unique_id`. Only that entity's block is replaced (the file is backed up first, and the change is put back if Home Assistant's config check fails).

Scripts, scenes and automations written directly in YAML can't be loaded this way. For AppDaemon and pyscript, only the code is changed. For add-ons, it only rewrites the files the AI changed and asks it to bump the version.

## Configuration (applies to the whole add-on)

Every option is listed with its default in the [Configuration reference](#configuration-reference) at the end of this page.

Restart the add-on after changing options.

## One-time setup for template entities

By default the file is `ai_builder/package.yaml`. You can change it with the `template_file` option. The add-on creates the folder if it doesn't exist.

Automations, scripts, and helpers work immediately. Template entities are written to the `template_file` path, which Home Assistant has to be told to load. Add this to `configuration.yaml`:

```yaml
homeassistant:
  packages:
    ai_builder: !include ai_builder/package.yaml
```

If you already have a `homeassistant:` section with `packages:`, add only the `ai_builder:` line under it. Do not create a second `homeassistant:` key.

**If you load a whole packages folder** with `packages: !include_dir_named packages`, don't add the line above. Instead set `template_file` to a file inside that folder, for example `packages/ai_builder.yaml`. The add-on notices the folder include and stops showing the banner. Don't put both a folder include and an explicit `ai_builder:` entry under `packages:`, because that breaks the folder include.

If you change `template_file` later, move or delete the old file yourself, then restart Home Assistant once.

Restart Home Assistant once. After that, new or changed template entities apply instantly with no restart.

The add-on shows a yellow banner until this is detected.

## Where things go

| Type | Where it is stored | Where you manage it later |
|---|---|---|
| Automation | Home Assistant's automations | Settings -> Automations |
| Script | Home Assistant's scripts | Settings -> Scripts |
| Helper | Home Assistant helpers | Settings -> Helpers |
| Template entity | The `template_file` path (default `/config/ai_builder/package.yaml`) | This add-on, "Made so far" tab |

Don't hand-edit the template file. The add-on rewrites it.

## Checks the add-on does for you

- **Unknown entities**: any entity ID in the config that Home Assistant doesn't have is flagged.
- **Template preview**: the state template is rendered against live data. Errors show in red.
- **Home Assistant validation**: if HA rejects the config when you create it, the error is shown with an **Ask AI to fix it** button.

None of this guarantees the automation does what you meant. Read the config before creating anything that controls many devices, locks, or heating and cooling.

## Troubleshooting

**"I can't find ai_task.xxx"**: fix `ai_task_entity` in the Configuration tab to match your entity ID.

**"The AI answered, but not in a usable format"**: the model didn't return clean JSON. Tap Build again or reword. Unofficial or cookie-based AI backends do this more often.

**Request times out**: raise `request_timeout`.

**Template sensor doesn't appear**: check the one-time setup above, then restart Home Assistant.

**Create fails with a validation message**: tap **Ask AI to fix it**, or edit the request and revise.

**"AppDaemon folder not found"**: set `appdaemon_apps_dir` to your apps folder. If AppDaemon's files are in your config folder, use something like `/config/appdaemon/apps`.

**Long code gets cut off or isn't valid JSON**: add-ons are big outputs. Raise `request_timeout`, and consider asking for one add-on at a time.

**Add-on log**: Settings -> Add-ons -> Creator & AI Builder -> Log.

## Privacy

Your request, plus a trimmed list of entity IDs, names, and states relevant to it, is sent to your configured `ai_task` entity. If that entity uses a cloud model, that data goes to that provider. The add-on itself sends nothing anywhere else.

---

# Announcements

All announcement setup happens inside the app, on the **Settings** tab of Announcements, not in this Configuration tab.

- Each field is a search box limited to the right entity type. Tap one, pick an entity, it becomes a chip. Tap the chip to remove it.
- **Auto-fill empty** fills single-choice fields that only have one match.
- **Info sources** cover anything else: label, entity, optional attribute (concerts, sports, PS5...), or a custom template.
- **Export / Import** moves your settings as JSON. `examples/announcement-settings.json` is a filled-in example.
- Required to generate: AI Task, text-to-speech engine, main speaker. The AI Task defaults to this add-on's `ai_task_entity`. In the editor, **AI Task that writes it** lets each announcement use **Use my default** or **Pick one**.
- **Actions** (announcement editor, card 5): extra things Home Assistant does with the announcement, each set to run before or after it talks. Types: **Shuffle / play music** (player, shuffle on / off / leave, optional playlist, album or track ID), **Turn on or off** (any entity), **Run a script or scene** (scenes turned on, scripts started, automations triggered) and **Custom action** (YAML, one or several steps). On a music action that runs before, **Let the announcement say what is playing** starts the music, waits, reads the song and artist from the player and tells the AI, then pauses the music while it talks and resumes it. Music players that can't report a song title (some TVs) leave the AI with nothing to say about it. Shuffle needs a player that supports it, like Spotify, and Spotify needs an active device to play on. Try it first never runs actions.
- **Personalities** (Settings -> Personalities): a list of voices. Add, rename, edit or remove them. `Default` has no special personality, is always first and can't be removed. New announcements start on it.
- **Personality dropdown** (optional): an `input_select` that picks the personality from Home Assistant. Press **Create the dropdown for me** to have the add-on make one. Once one is set, saving settings keeps its options in step with your list. Only dropdowns made in Settings -> Helpers can be edited this way; for one in `configuration.yaml`, set its `options` by hand to match your list.
- When you save your personalities, every announcement that has **Use my personalities from Settings** ticked is updated and, if it was already pushed, pushed again. Announcements with that box unticked keep their own wording. **Update my announcements now** does the same without changing anything. Each script still carries its own copy of the list, and falls back to Default if the dropdown is on a name it doesn't know.
- In an announcement, **Use my personalities from Settings** (Personality card) locks the wording to what Settings says. Untick it to edit the wording for that announcement only.

## My announcements

The **My announcements** tab lists every announcement you have made. It is stored in the add-on's own data (so it is included in Backup), not in the Configuration tab.

- **Edit** opens the editor. **Save** keeps your changes here; **Save and push** also updates the script in Home Assistant. The script id never changes after the first push.
- **Run now**, **Duplicate** and **Delete** (a second tap is needed; deleting one that is in Home Assistant also removes its script).
- **Update all in Home Assistant** pushes every announcement again using your current Settings.
- **Made earlier, in Home Assistant** lists scripts this add-on pushed before saving existed. Open one to rebuild the form from the script. Pushing rebuilds the script from the form, so hand edits made in Home Assistant are replaced.

### Import your own script or automation

Already have an announcement script or automation? Tap **Import my script or automation** on **My announcements** and paste it (YAML). It can be just the script, the script with its id on top like in `scripts.yaml`, only the steps, or an automation. You can also pick a script that already exists in Home Assistant and press **Load**.

**How to bring it in** has two choices:

- **Turn it into a normal announcement I edit with the form** (the default). The add-on reads your steps and fills in the form:
  - Whatever the prompt reads (`states(...)`, `state_attr(...)`, weather forecasts, calendars, to-do lists, other templates) becomes data sources. They are added to Settings under **Made by AI** (only for what imported them), and a source that already reads the same thing is reused.
  - `tts.speak`, Alexa and phone notifications become **Where it plays**, and Alexa or phone targets you don't have yet are added to Settings. Volume, pausing music, a card switch and MQTT file saving are filled in too.
  - Triggers (every N minutes or hours, a time of day, an entity changing) and "someone is home" conditions become **Run it automatically**.
  - Your AI Task splits the prompt into **What should it do?** and the personality's voice, and spots a max length or JSON fields. A prompt per personality (a `choose` on your personality dropdown) becomes one style per personality. If the AI Task fails, your prompt is kept as the instructions.
  - Anything that doesn't fit is listed at the top of the editor. Read it, then push. **Use my original instead** (tap twice) switches back to the script exactly as written.
  - Importing an automation that only runs a script reads that script. If its schedule fits the form, pushing turns the old automation **off** (a copy is saved in the backup folder) so it doesn't run twice.
- **Keep it exactly as written**, as before:

- Leave **Script id** blank to create a new script, or type the id of an existing script to take it over. Pushing then replaces it, and automations that call it keep working.
- The editor shows your YAML exactly as written. Change the name and the `alias:` line follows. **Check YAML** tests it, **Save** keeps it here, **Save and push** sends it to Home Assistant.
- **Switch to the form tools** (tap twice) reads the script into the form so you get the data-source picker, personalities, speakers, volume, helper and test panel. Your own prompt is kept word for word as the instructions. The form rebuilds the script when you push, so steps it does not cover are dropped. Leave without saving to keep your original.

## Announcement tabs

- **Check & ask AI:** the box under it adds **Suggest improvements** and a question box (see [Check & ask AI](#check--ask-ai)).
- **Check with AI:** the button above **Try it first** checks the script and its schedule (entities exist, nothing left unfilled), then asks your AI Task to point out problems and tips. Facts has the same button. Tick items and press **Fix selected with AI** to have the AI change the editor's settings for them; review the Was/Now list, then Save (or **Undo these changes**).
- **Editor:** pick data, personality, then type **What should it do?** in plain words. Every data source is loaded into a variable (`src_<name>`) in the script, and the AI Task reads those variables.
- **Test before saving:** runs a temporary copy of the script and deletes it afterward, so nothing lands in your Scripts list. *Preview data only* skips the AI and speaking, and shows what each source rendered. *Test (text only)* also runs the AI and shows what it would say. *Test with sound* speaks it too. If a step fails, the error from Home Assistant is shown.
- **Push to Home Assistant** writes the script (it then appears in Settings -> Scripts and in Build's history).
- **Helper:** (1) describe what you want and the AI writes the instructions and ticks the data it needs; (2) test an entity and add it as an info source.
- **Settings:** your entities and notify targets, plus info sources. Each source has a template you can edit to fix it, and a reset button to go back to the auto-generated one.

Phone notifications: entities (`notify.alex`) and services (`notify.mobile_app_*`, shown as "service") both work, and you can type an id that isn't listed.

Setups you saved in your browser with an older version can be moved into My announcements from that tab.

## Run an announcement on a schedule

Each announcement has an optional **Run it automatically** section (step 6, or step 3 for an imported script). Tick **Run on a schedule**, then choose any of:

- **Every** N minutes (up to 59) or hours (up to 23). `0` turns the repeat off.
- **At this time every day.**
- **When this entity changes**, optionally for one attribute and only after it has held for some seconds.
- **Only if** (second tab): the conditions that must be true when it triggers.
  - **Who is home**: tap the people, then pick **Any of them**, **All of them** or **None of them**. Add a zone, device tracker or on/off entity under the people. A zone counts when it has someone in it. **Use my defaults** fills the people and the Any/All/None choice from Facts -> Settings -> Who is home (default).
  - **Time of day and days**: only between two times, and/or only on the days you tick.
  - **Daylight**: daytime only or after dark only.
  - **Other things that must be true**: any entity that is, or is not, a state you type.
- **Limits** (third tab): at most once every N minutes.

**Save and push** then makes the announcement **one automation** and removes its script. Switch the schedule off and push to turn it back into a script. If another automation or script runs it, it stays a script and a second automation, `<script id>_auto`, calls it. Dashboard buttons are not checked: point any that run the script at the automation.

- If the announcement is still talking when the next trigger comes, the new trigger is skipped.

### Speech time

Every announcement reports how long it spoke, and the add-on keeps two sensors for you: `sensor.ai_builder_speech_time_last` (seconds the most recent announcement spoke) and `sensor.ai_builder_speech_time_total` (running total, kept across restarts). There is nothing to create or pick; push your announcements again so they start reporting. Each one also fires an `ai_builder_speech` event with `name`, `seconds`, `characters` and `measured`, which you can use as an automation trigger.

It times the speaker's text-to-speech audio, not the media player's playing state, so music on the same speaker is not counted. If the speaker does not say what it is playing, or it is an Alexa speaker, the time is worked out from the text length (about 16 characters a second) and `measured` is false. Phone notifications are not timed.

If you set up the two number helpers in an older version, they keep being filled in until you press **Stop using the number helpers** in Settings and save.

## Dashboard card switch

Each announcement has an optional **Dashboard card** section. Pick an `input_boolean` (or press **Create a switch for me**) and the announcement controls it:

- **Turn it on**: *When it starts talking* (default: right after the AI has written the text, just before it is spoken) or *Right away, before the AI writes it*. The second one shows the card sooner, but if the AI step fails the card stays on.
- **Turn it off again when it finishes**: waits for the speech to end (and the music to resume), then turns the switch off.
- **Keep the card up this many extra seconds**: delay before it turns off.
- If nothing speaks (a notification-only announcement) there is no finish to wait for, so it only turns off when you set extra seconds. Otherwise it stays on.
- Wrap your dashboard card in a conditional on the same `input_boolean`. The **Cards** and **Facts** tabs do that for you when you pick a show / hide switch.
- Preview and text-only tests never flip the switch. **Test with sound** does, so you can see the card.
- When you import a hand-written script and switch to the form tools, an `input_boolean` it turns on (other than your talking flag) is filled in as the card switch.

The steps are named *Show dashboard card*, *Keep dashboard card up* and *Hide dashboard card* in the script, so the editor can read them back.

## Save to a file and show it on a card

Optional. Turn on **Save it to a file** and the script also publishes the announcement over MQTT (same topic prefix as Facts), so a `file_reader` sensor and a dashboard card can show it. Pick **What goes in the file**:

- **Just what it says (plain text)**: the spoken text is saved as it is.
- **Separate fields (JSON), like a Facts data list**: the AI answers with a JSON object made of the fields you set up. Give each field a name, a short description of what the AI writes there, and where it goes on the card: **Title (top)**, **Text (middle)**, **Bottom line (small)** or **Don't show**. Then pick **Announce this field**: that one is spoken (and follows your instructions, the personality and the max length), the rest are only for the card.

**Use the birthday example** fills in `name` (title, whose birthday it is), `message` (text, the part that is spoken) and `detail` (bottom line, age and what they are known for).

In fields mode the script strips code fences from the AI's answer and reads it safely. If the answer is not usable JSON, nothing is spoken or saved (and a card switch turned on early is turned off again). **Test, text only** shows each field under *What goes on the card*.

The editor writes a glass card for the file (title, text, bottom line), with **Copy card YAML**, **Preview it**, and **Design a custom card in Cards**, which opens the Cards tab already set up from this announcement.

The file name is fixed the first time you save, so renaming the announcement later keeps the same file and sensor.

## Renaming

Press **Rename** on any saved announcement (or fact, or card). If it is in Home Assistant, its name there changes too, and so does its schedule automation (`<name> (auto)`). The script id never changes, so automations that call it keep working.

It works the other way as well: rename the script in Home Assistant and the add-on picks up the new name the next time you open the list (it says so at the top). A name you changed here but haven't pushed yet is never overwritten. A name typed in the entity's own settings in Home Assistant is cleared when you rename from here, so the new name shows.

## Announcement troubleshooting

**Push to Home Assistant fails**: check the Log tab. If Home Assistant refuses the default Supervisor access, set `ha_token`.

**No entities in the pickers**: you can still type an entity id into any field.

## Security

Only the Home Assistant ingress gateway can reach this add-on's web server, so other add-ons and devices on your network can't call it directly.

---

# Facts

AI-written facts for a dashboard. Each fact is one Home Assistant automation (triggers, then the steps) that asks your AI Task for one fact and saves it to a text file over MQTT (by default under `file_reader/overwrite/`). It works like Announcements: a library, an editor, a test panel and a helper. The AI Task, data sources and entity list are shared with Announcements. Each fact can use that default or **Pick one** under **AI Task that writes it**.

## My facts

- **New fact** starts the editor. **Start from** has presets modeled on a random trivia fact, a dark history fact, a music fact (random artist, or titled "Artist ||| fact") and a city fact.
- Each saved fact shows its status, its file, and whether its schedule is on. **Edit, Run now, Duplicate, Delete** work like Announcements. **Save** keeps changes here only, **Save and push** creates or updates the automation in Home Assistant. Its id stays the same. Facts made before 2.10.0 are a script plus a schedule automation; open one and tap **Switch to a single automation**, then push.
- Facts and announcements imported before 2.16 (shown as "Your own automation/script, kept exactly as you wrote it") have **Convert to the normal form** at the top of the editor. It keeps the same id, so pushing updates what's in Home Assistant.
- **Import my script or automation** takes a script or automation you wrote by hand. Paste it, or pick an automation from the list. By default it is converted into a normal fact like Announcements does: random lists (`[...] | random`) become **Random picks**, the "don't repeat the last fact" sensor becomes **Avoid the last fact**, the MQTT topic becomes the file, triggers become the schedule, and your AI Task fills in the format and rules. Converting an automation keeps its id, so pushing replaces it in place (a copy is saved first). Pick **Keep it exactly as written** for the old behaviour.

## The editor

1. **Name**, plus presets.
2. **What it's about**: optional data sources (shared ones, ones for facts only, and ones the AI made), what the fact should be, and **random lists**. Each run picks one option from every list and tells the AI (for example `TOPIC FOR THIS RUN`). A random number is added so repeats are less likely.
3. **How it reads**: just the fact, a title and the fact, a short list, or a **data list (JSON)** (name the list, say how many items, add fields, optionally sort and drop items that fail a test, for example birthdays: `{"birthdays": [{"name": ..., "year": ...}]}`); a heading line saved above it (can use `{{ fact_title }}` and your list names); length; language (clean, light, profanity as needed); rules (real and verifiable, go obscure, keep the household out, don't repeat the last fact); extra rules.
4. **Where it goes**: the file name, added to the MQTT topic prefix from Settings. A name with a slash is used as the full topic.
5. **Run it automatically** (optional): every N minutes or hours, and/or when an entity or attribute changes, only when someone is home. These become the triggers and conditions of the fact's automation. With the schedule off the automation has no triggers and you start it with **Run now**.

**Try it first** runs a temporary copy of the script and deletes it: **Preview what it picks** (no AI call), **Test, don't publish**, **Test and publish**.

## Facts settings

MQTT topic prefix, the sensor that reads your fact file (so the AI can avoid repeating the last fact), the default **Who is home** list and its Any/All/None mode (same picker as in a schedule), default length and rules added to every fact.

## Facts troubleshooting

- **Nothing shows on the dashboard**: use **Test and publish**, then check the topic under **Where it goes** against your file_reader setup.
- **Empty result**: open **Test, don't publish** and read "What the AI answered, raw". With the title format, the AI must answer as `Title ||| fact`.
- **Schedule says "not pushed"**: press **Save and push**.

---

# Cards

An AI dashboard card creator. It sits beside Facts and uses the same AI Task as Announcements.

### Size, look and dashboard preview

**Size & look** changes the card with buttons and sliders instead of the AI. HTML template cards keep the choices in their own style block; other card types use `card_mod` (from HACS), and "As is" leaves a setting alone. Width applies to grid-layout and sections views. Parts of a card with their own fixed height do not grow with the card.

**Live preview** shows the real card, drawn by Home Assistant, and follows your changes. If it says to open a dashboard first, do that once and come back. **See it on my dashboard** opens the hidden *Creator preview* copy of a view with your card in it. Show / hide cards are previewed as if switched on.

### Adding other cards

**Add from a dashboard** lists the cards on a view so you can add any of them. A rotating card whose items pile up on each other shares an animation name with another card on that view: open it and tap **Fix overlapping text**, then Save.

### Cards synced with your dashboards

Cards on your dashboards that read a fact or announcement sensor are listed in **Cards** automatically and marked **Synced**. Dashboard changes arrive within about a minute, or when you open the tab. Pressing **Save** on a synced card replaces only that card on the dashboard, and keeps the previous version. If the card changed on the dashboard while you had it open, nothing is sent. A synced card has to stay a single card (not a stack). Deleting it in Cards leaves the dashboard alone. YAML-mode and automatic dashboards are not read.

## Making a card

1. **New card**, then give it a name.
2. **What should it show?** Describe it in plain words: rotating or scrolling, sizes, emoji, what goes big and what goes small.
3. **Data the card reads**: pick the sensors, helpers or entities. The AI is shown their live state and attributes, so it uses the real field names. For a fact or list saved with Facts, pick its file_reader sensor (for example `sensor.read_new_songs`).
4. **Show / hide switch** (optional): the card is wrapped in a conditional that only shows it while this `input_boolean` is on. **Create a switch for me** makes one. Pick the same switch in an announcement's Dashboard card section and the announcement turns the card on and off.
5. **Look**: Glass matches your other cards (the blurred, rounded style), Plain is normal Home Assistant, or let the AI choose.
6. **Build the card**, read the YAML, and use **Copy card YAML**. In your dashboard add a **Manual** card and paste.

## Changing it

- Edit the YAML by hand and press **Check my edits**, or type a change under **Change something** and press **Revise with AI**. It gets your current YAML and returns the whole card.
- **Build it again from scratch** replaces the card in the box (it asks you to tap twice).
- Picking a show / hide switch after the card is built wraps the YAML for you, or points an existing wrapper at the new switch.

## Preview

**Preview it** asks Home Assistant to render the card's templates (`custom:html-template-card` and markdown) with your live entities, so a template error shows up here instead of on your dashboard. The preview is sandboxed and approximate: your theme, card height and animations can look a little different. Cards made only from built-in card settings have no template to preview.

## Notes

- Custom cards the YAML uses (for example `custom:html-template-card`, `card_mod`) come from HACS. The card shows what it needs.
- Entity ids in the YAML that Home Assistant doesn't have are listed as a warning. The AI is told to use only the entities you picked or typed.
- AI output can be wrong. Read the card, and preview it, before you paste it into a dashboard.
- Saved cards live in the add-on and are included in Backup. The add-on does not edit your dashboards: you paste the card yourself.

## Start from an announcement or fact

**Start from something made here** lists every announcement and fact that saves to a file. Picking one fills in its sensor and its show / hide switch, writes a starting description, and tells the AI exactly what is in the file (each field and what it is for), so it can build the card before the file has anything in it. The **Design a custom card in Cards** buttons in Announcements and Facts do the same thing from there.

When you open a saved card later and the announcement or fact it came from now writes a different sensor, uses a different switch, or has different fields, the card tells you and offers **Update this card's setup**.

# Check & ask AI

Build, Announcements, Facts, Cards, Dashboards and Files each have a **Check & ask AI** box. It reads what is on that page right now and never saves, pushes or runs anything. Only **Make these changes** touches the editor, and it can be undone.

- **Check for errors:** a quick check with no AI first (the YAML parses, no `SET_ME` placeholder is left, every entity id it uses exists in Home Assistant right now), then your AI Task looks for things that are wrong or will not work. Items marked **Fix** are real errors; **Tip** items are smaller.
- **Suggest improvements:** up to 6 specific ideas. Type something in the question box first to point it at what you care about.
- **Ask a question:** type anything about what is on the page and press **Ask** (or Ctrl/Cmd+Enter). It answers in plain words. Follow-ups remember the earlier questions until you press **Clear chat**.
- **Changes I want:** every error and suggestion has a tick box, and you can type your own changes and press **Add to my list**. **Make these changes** has the AI do everything ticked in one go. After a check with errors, **Fix all with AI** does just the errors. Check, Suggest and Ask never change anything; Make these changes changes the editor, and **Undo these changes** puts it back.

What a change does on each page:

| Page | The AI changes |
|------|----------------|
| Announcements, Facts | the editor's settings (you get a Was / Now list) |
| Cards | the card YAML |
| Dashboards | the draft (use its Undo, preview, then Save) |
| Build | what it built (or your request, if nothing is built yet) |
| Files | the text in the editor (not for files over about 11,000 characters) |

Nothing is saved, pushed or created until you do it yourself.

On Announcements and Facts the AI is also told how this add-on builds them, so it talks about the real settings. The existing **Check with AI** button there still has the tick boxes and **Fix selected with AI**.

It uses the AI Task picked for the item, otherwise the helper AI Task, otherwise the default one. If none is set, **Check for errors** still runs the basic checks and tells you the AI part was skipped.

# Test

Tests something that already exists in Home Assistant, so you find out it is broken before you rely on it.

## How to use it

1. Pick it. Filter by Automations, Scripts, Scenes, Templates, Helpers or Other, or search by name or entity id.
2. Type what it is supposed to do (optional), for example "turn the fans on when it is over 76 and someone is home" or "tell me who is home".
3. Press **Test it**.

## What it checks

- Every entity it uses exists and is not unavailable or unknown.
- Every service it calls exists.
- Every template, rendered with your live data. A template that needs a value that only exists when it runs (like `trigger`) is marked **Not tested**.
- Its conditions, worked out as of right now (state, numeric state, template, and/or/not). Time, sun and zone conditions say they cannot be worked out from states alone.
- Its recent runs and the steps of the latest one, from Home Assistant's own traces, including any step that errored.
- If you typed what it should do: which entity or attribute gives the information, what it shows right now, and whether that matches. The answer is **Yes**, **No** or **Not sure**.

The result is **Looks like it works**, **Partly works**, **It has problems** or **Could not tell**. **What I checked** shows every value behind it.

## Running it for real

Only automations, scripts and scenes have **Also run it for real**. It does what it does (turns things on, sends notifications), so the button asks you to tap twice. Scripts are waited for (up to 30 seconds); then the new trace and the Home Assistant log are read for errors. For automations, **Run its actions even if its conditions are not true right now** skips the conditions. Without the tick box, nothing is run and nothing is changed.

## Fixing what it finds

**Fix it in Build** opens the Build page with that item already picked as the thing to change and the problems written into the request. Pick what to build, read it, then Create. Nothing in Home Assistant changes from the Test page.

## Limits

- Things defined in your YAML files or as template helpers cannot be read by the add-on, so they are judged from their live state and attributes.
- An automation's condition list is read from its saved config; a condition type it cannot work out is listed as such.
- A test uses your AI Task (the helper one, else the default). If none is set, the basic tests still run.

# Backup

The **Backup** tab saves and restores this add-on's own data:

- the template entities it manages (and so the template file it writes)
- the "Made so far" history
- your Announcements settings
- your saved announcements, facts and dashboard cards

It does not back up your Home Assistant automations, scripts or helpers (use Home Assistant's own backups for those), or the `/data/backups` copies of files the Builder overwrote.

## Choosing where backups go
Set `backup_path` in the Configuration tab and restart the add-on.

- **A folder** (default `/share/ai_builder_backups`): each **Save backup now** creates `ai_builder_backup_YYYYMMDD-HHMMSS.json`. The newest `backup_keep` of those are kept. The Import list shows every valid backup file in the folder, so you can also copy a backup in from elsewhere.
- **A single file** ending in `.json`, for example `/share/creator_backup.json`: each save overwrites that file, and Import reads it.

Use a path under `/share`, `/media`, `/backup` or `/homeassistant`. Anything stored only inside the add-on is deleted if you uninstall it. Protected system paths are refused and the default is used instead.

## Importing
Tap **Import** next to a backup, then tap again to confirm. Import **replaces** the current template entities, history and announcement settings with the backup's. Before it changes anything it saves a safety copy named `ai_builder_backup_pre-import_...json` in the same place, so you can import that one to undo. Damaged or non-backup files are rejected without changing anything. Template entities are rewritten to the template file and reloaded straight away.

Moving to a new Home Assistant: install the add-on, set the same `backup_path` (or copy the file there), and import. Announcement Maker settings from the old standalone add-on are a different format; use its Export and the Announcements Import for those.

# Dashboards

**Build → Dashboards.** Open any dashboard, ask the AI for changes, see the result at the real screen size, then save.

1. Pick the **Dashboard** and what it's **Shown on**: TV 1080p (cast), TV / Chromecast 720p, Nest Hub, Nest Hub Max, wall tablet, phone, desktop, or a custom size. A dashboard with "cast" or "TV" in its name starts on the TV size.
   - **My screens**: choose **➕ Add my screen** under **Shown on** to save your real screens.
     - Type the size in, or link entities that report it. For a cast TV, install Browser Mod and open the dashboard on the TV once. It makes `sensor.<browser>_browser_width` and `_browser_height`, which give the size the dashboard really gets, after the TV's zoom.
     - **🔎 Find screens that report their size** pairs them up.
     - A linked screen follows the live size. While the screen is off it uses the fallback size you set.
     - Most cast TVs draw dashboards at 1280×720, even 4K ones.
2. Pick **Work on**: the whole dashboard or one view (faster and safer on big dashboards).
3. Type what you want, or tap a quick idea: *Fit the screen*, *TV friendly*, *Tidy up*, *Group by room*, *Sections layout*, *Fix broken*, *Clock & weather header*, *Mobile friendly*, *Dark glass look*.
4. **Preview** shows the draft live, scaled to the screen. Tick **No top bar** to see it like a cast screen. **Does it fit?** measures the real page; if it's too tall, **Make it fit** sends the exact overflow to the AI.
5. **Save to this dashboard** (tap twice). The version before is kept under **Earlier versions** (last 25), so **Load** + Save undoes it. **Save as a new dashboard** keeps the original untouched.

- **+ New dashboard** builds one from a description for the screen you picked (or an empty one).
- **Health check** lists entities that don't exist and custom cards that aren't installed, and counts cards per view.
- **Undo / Redo** step through the AI's and your edits before you save. **YAML** lets you edit by hand.
- The draft lives on a hidden dashboard called **Creator preview** (`/creator-preview`, admins only, not in the sidebar). It's safe to delete; it comes back when needed.
- Dashboards kept in YAML files (`mode: yaml`) are read only here: save them as a new dashboard or copy the YAML.
- The AI only gets the entities the dashboard already uses plus ones matching your request, so big setups stay fast.

# Files

**Spotify playlist to a file:** put a playlist's share link in the `spotify_playlist` option on the Configuration tab and restart. The songs are saved as `spotify_<playlist name>.txt` and checked every 6 hours. Set `spotify_friday_refresh` (default `00:03`) to also refresh it at that time every Friday, for playlists that change at midnight Friday. This uses Spotify's embedded player, so it may show only the first 50 to 100 songs and can stop working if Spotify changes it.

**Files** is the old **File Reader** add-on, built in. Create and edit text files from the page; every text file in the folder (and its subfolders) is a Home Assistant sensor over MQTT. The sensor's state is the time the file last changed; the text is in the `content` attribute (last 8000 characters), plus `last_line`, `path`, `line_count` and `truncated`. If the file is a list (entries separated by blank lines, optionally a first line ending in a colon as its title), the sensor also has `title`, `item_count` and `items`: each item has `text`, and `setup` and `answer` when an entry is a question line followed by `- ` answer lines. Files changed outside the add-on (Samba, File editor) are picked up within the scan interval.

**Coming from File Reader:** your sensors keep working with the same entity IDs. Files uses the same MQTT topics, unique IDs and device. If File Reader used a folder this add-on can see (`/share`, `/media`, `/homeassistant`), that folder is used. If it used its private `/data/files`, the files are copied over from File Reader's newest backup (`/share/addon_backups/file_reader`) on first start, or with the button on the Files page. Then uninstall File Reader.

**✨ AI help** works on the open file: *Summarize it*, *Ask a question* about it, *Write / rewrite it* (puts the text in the editor for you to save), or *Make an automation that writes to it*.

| Option | Default | What it does |
| --- | --- | --- |
| `files_path` | `/share/file_reader` | Folder for your files. Every text file in it becomes a sensor. Binary, hidden, `secrets.yaml` and key/database files are ignored. Max 500 files. |
| `files_scan_interval` | `30` | Seconds between checks for outside changes. |
| `files_api_token` | empty | Turns on the REST API on port 8100. |
| `mqtt_host`, `mqtt_port`, `mqtt_user`, `mqtt_password` | empty | Only for your own broker. Empty uses the Mosquitto add-on automatically. |

### Sending updates from automations and scripts

#### Option 1: MQTT (easiest, no token)

Add a line to a file (a new line is added only if the file already has content):

```yaml
action: mqtt.publish
data:
  topic: file_reader/append/logs/door.txt
  payload: "Front door opened at {{ now().strftime('%H:%M') }}"
```

Replace the whole file:

```yaml
action: mqtt.publish
data:
  topic: file_reader/overwrite/status/house.txt
  payload: "{{ states('alarm_control_panel.home') }}"
```

JSON version (file name, text and mode in one message):

```yaml
action: mqtt.publish
data:
  topic: file_reader/write
  payload: >-
    {{ {"file": "logs/door.txt", "text": "Door opened", "mode": "append"} | tojson }}
```

Do **not** turn on `retain` for these. Retained messages are ignored on purpose.

#### Option 2: REST API (rest_command, curl, scripts)

1. Set **files_api_token** on the Configuration tab, restart. Port 8100 is open on your network automatically (host network).
2. Put the token in your `secrets.yaml` and add this to `configuration.yaml`:

```yaml
rest_command:
  file_reader_append:
    url: "http://YOUR_HA_IP:8100/api/file/{{ file }}"
    method: post
    headers:
      Authorization: "Bearer YOUR_TOKEN"
      Content-Type: application/json
    payload: '{"text": {{ text | tojson }}, "mode": "append"}'
```

3. Call it from an automation or script:

```yaml
action: rest_command.file_reader_append
data:
  file: logs/door.txt
  text: "Front door opened"
```


From a computer or script:

```
curl -X POST -H "Authorization: Bearer YOUR_TOKEN" \
  --data "hello" "http://HA_IP:8100/api/file/logs/door.txt?mode=append"
```

| Request | What it does |
| --- | --- |
| `GET /api/files` | List every file (with folders). |
| `GET /api/file/<path>` | Read a file. |
| `POST /api/file/<path>` | Write. JSON `{"text": "...", "mode": "append" or "overwrite"}`, or a plain text body with `?mode=`. |
| `DELETE /api/file/<path>` | Delete a file. |


- Folders are created automatically when you write to `folder/sub/file.txt`.
- The editor opens files up to 2 MB.

<!-- docs:config (generated from config.yaml) -->
## Configuration reference

Every option on the add-on's **Configuration** tab, with its default. Change them there, then restart the add-on.

| Option | Default | Type | What it does |
|---|---|---|---|
| `log_level` | `info` | one of: `debug`, `info`, `warning`, `error` | **Log level.** How chatty the add-on log is. Use debug when troubleshooting, warning or error to keep it quiet. |
| `ai_task_entity` | `ai_task.google_ai_task` | text | **AI task entity.** The Home Assistant ai_task entity used to write configs and announcements, for example ai_task.google_ai_task. |
| `request_timeout` | `180` | whole number (30–600) | **AI request timeout (seconds).** How long to wait for the AI before giving up (30 to 600). |
| `match_entity_id` | `false` | true / false | **Change the entity id when a name changes.** When an announcement, fact or other item is renamed here, also change its entity id to match (script.my_old_name becomes script.my_new_name). Anything in Home Assistant that used the old entity id must then be updated by you. You can also tick this per rename. |
| `template_file` | `ai_builder/package.yaml` | text | **Template sensor file.** Where template entities are written, relative to your Home Assistant config folder. Must end in .yaml. |
| `appdaemon_apps_dir` | `/addon_configs/a0d7b954_appdaemon/apps` | text | **AppDaemon apps folder.** Your AppDaemon apps folder. Must be under /addon_configs or your Home Assistant config folder. |
| `ha_token` | *(empty)* | secret, optional | **Long-lived access token (optional).** Leave blank unless the default Supervisor access to Home Assistant fails. |
| `ha_url` | `http://homeassistant:8123` | text, optional | **Home Assistant URL.** Only used when a long-lived access token is set. |
| `helper_ai_task_entity` | *(empty)* | text, optional | **Announcement helper AI task (optional).** A separate ai_task entity for the Announcements helper tab. Blank uses the Announcements AI task. |
| `backup_path` | `/share/ai_builder_backups` | text | **Backup path.** Where Backup saves to and imports from. A folder (each save makes a new dated file, for example /share/ai_builder_backups) or a single .json file (each save overwrites it). Use a folder under /share, /media, /backup or /homeassistant so it survives an uninstall. |
| `backup_keep` | `20` | whole number (1–200) | **Backups to keep.** When backup_path is a folder, the newest this many ai_builder_backup_*.json files are kept and older ones are deleted. |
| `facts_file_path` | *(empty)* | text, optional | **Facts file path.** The MQTT topic folder where Facts saves its text files, for example file_reader/overwrite/ (a fact named random_fact.txt is saved as file_reader/overwrite/random_fact.txt). When set here it wins over the Facts settings page. Letters, numbers, underscores, dashes, dots and slashes only. |
| `wallpaper` | *(empty)* | text, optional | **Wallpaper.** Background image for this add-on's web UI. Leave empty to use your Home Assistant theme's wallpaper, "none" for no wallpaper, or an image: put it in /config/www and enter its file name (pic.jpg) or /local/pic.jpg, or a full https:// link. |
| `files_path` | `/share/file_reader` | path | **Files folder.** Folder for the Files section (the old File Reader). Every text file in it becomes an MQTT sensor. Must start with /share, /media, /homeassistant, /config, /addon_configs or /data. If you used File Reader with a folder this add-on can see, it is picked up by itself; its private files are copied over from its newest backup. |
| `files_scan_interval` | `30` | whole number (5–3600) | **Files scan interval (seconds).** How often the Files folder is checked for changes made outside the add-on (Samba, File editor). Default 30. |
| `files_api_token` | *(empty)* | secret, optional | **Files REST API token.** Password for the Files REST API on port 8100 (rest_command, curl, scripts). Leave empty to keep it off. MQTT updates don't need it. |
| `mqtt_host` | *(empty)* | text, optional | **MQTT host (optional).** Leave empty to use the Mosquitto add-on automatically. |
| `mqtt_port` | *(empty)* | port, optional | **MQTT port (optional).** Usually 1883. |
| `mqtt_user` | *(empty)* | text, optional | **MQTT username (optional).** Leave empty to use the Mosquitto add-on login from Home Assistant automatically. |
| `mqtt_password` | *(empty)* | secret, optional | **MQTT password (optional).** Only for your own broker. |
<!-- /docs:config -->

<!-- docs:footer (generated) -->
## Help and feedback

- **Logs:** the add-on's **Log** tab shows what it's doing and most errors in plain words.
- **Changes:** see the [changelog](CHANGELOG.md) (also on the add-on's **Changelog** tab).
- **Problems or ideas:** [open an issue](https://github.com/jonathangibson98/pi-custom-features/issues) and include the add-on version and the log.
- **Pages follow your theme:** every page in this repository picks up your Home Assistant theme and wallpaper automatically.
- **On your phone:** the pages are built for the Home Assistant iPhone and Android apps. Turn on **Show in sidebar** to reach them from the app's menu.
<!-- /docs:footer -->

## Data sources: shared, your own, and made by AI
Need some data for only one automation or script? Use **Add data for just this one** in its editor (under the data ticks). That source is private to it: no other automation or script sees it, it is removed when the automation is deleted, and it shows in Settings, Data sources under **Just one**.

Each data source is **Shared** (announcements and facts both can use it), **Announcements only** or **Facts only**. Set it when you add the source, or under **Used by** while editing it. Settings on each page lists what that page can use in three groups: Shared, that page's own, and **Made by AI**. Sources the helper or an import creates go in **Made by AI** and only for the kind that made them (tap **Keep** to move one into your own list). A source that reads the same thing as one you already have is reused instead of duplicated. Existing sources stay shared.


## Settings menu
The last item in the top menu. **General** holds the AI Task, text-to-speech engine, speakers, phones, personalities (and the optional Home Assistant dropdown), defaults, and move settings to another install. **Data sources** lists every source the AI can be told about. Search or filter it, and use **Used by** on a source to make it shared (announcements and facts) or only for one of them. **Preview** shows the text the AI is told for that source, read live from Home Assistant. **Edit** opens it, with a **Change it with AI** box: describe the change and it edits that source for you, shows what changed, and has Undo. **Facts** holds the fact-only settings. Press **Save settings** to keep changes; the other pages pick them up on their own.


## Local Devices, Home Features and Daily Facts (the old Local Hub)

Local Hub now lives inside the Hub as three home page tiles: **Local Devices** (Tuya, plugs, Bluetooth lights), **Home Features** (Party Lights, Sleep Tracker, Calendar Plus) and **Daily Facts** (birthdays and deaths). Each has a switch in the Configuration tab (`app_local_devices`, `app_home_features`, `app_daily_facts`).

- **Move your data:** update the Hub, open any of the three tiles and press **Copy my data**. The Hub stops the old Local Hub add-on, copies its devices, Party Lights, Sleep Tracker and Calendar Plus data and its settings, and sets the old add-on to not start at boot. It is **not uninstalled**. Uninstall it yourself when everything works. The old and new never run together (they would fight over the same devices).
- **Start fresh instead** skips the copy.
- **Host network:** the Hub now uses host network so Tuya discovery and Bluetooth work. That also puts **Samba (139/445), SSH (22) and the Files API (8100)** on your home network. Use strong Samba passwords or SSH keys and a long Files API token. Everything internal is locked to the add-on itself.
- **Settings** moved to the Configuration tab (`lh_*` options). MQTT login and wallpaper are copied from the old add-on if yours are empty.

## Files & Samba (the old Mobile Files & Samba add-on)

The **Files & Samba** section on the home page has the phone file manager and the web terminal. Samba and SSH run in the background.

- **Move over:** press **⚙ > Copy settings from the old Mobile Files & Samba** while the old add-on is still running, restart this add-on, then stop the old one. Ports 445, 139 and 22 are open on your network automatically (host network). Samba passwords must be set again (Files > Samba).
- **Turn parts off:** `app_ai_builder`, `app_manager`, `app_location`, `app_files` and `app_icons` in the Configuration tab (all on by default). `samba_enabled`, `terminal_enabled` and the SSH options control the parts inside Files.
- Home Assistant's config folder is at `/homeassistant` (also linked as `/config`). Sign-in outside Home Assistant is not available; use Home Assistant itself.


## Where settings live

Only a few switches are in the Configuration tab: the four apps, Samba, the terminal and the log level. Everything else is on the Hub's own settings pages (each section's 🔧 tile) and is stored in `/data/settings.json` inside the add-on.

**Backups:** the Backup page saves a file with your AI Builder data, the Hub settings (no passwords or tokens), home page tiles and pictures, Files & Samba shares, users and favourites, and manager ignore lists. A normal Home Assistant backup of this add-on includes the whole `/data` folder, so it also keeps passwords, tokens, the Samba password database and SSH keys. Your own files in `/share`, `/media` and the config folder are not part of either; back those up with Home Assistant's full backup.


## Alerts

AI Builder → **Voice & facts → Alerts**. An alert sends a short AI-written notification to phones when something happens.

- **When**: an event fires, a person leaves or arrives at a zone, something changes state, a number crosses a value, a time of day, sunrise or sunset, a calendar event, a template, or custom trigger YAML. Any one starts it.
- **Only when**: hours, days of the week, or something being in a certain state. All of them must be true.
- **Start from an idea** fills in the trigger and wording for common alerts.
- **Where it goes**: any phone (`notify.mobile_app_*`) or notify entity, speakers (needs a voice in AI settings), and/or the Home Assistant notifications.
- **What it says**: either the AI writes it from your instructions, or you type an exact message (templates allowed, `{{ what_happened }}` describes the trigger). The AI is always told what just happened. It also gets plus (optionally) your household info and a personality from AI settings.
- **Live data**: entities (a person adds their zone and coordinates) and how far apart two people are.
- **More options**: longest message, what to send if the AI fails, and a pause between alerts.

Each alert is written to Home Assistant as its own automation named `alert_<name>`. Edit it on this page, not in Home Assistant, or the next Save overwrites your changes. Deleting an alert here removes the automation (a copy is kept in the add-on's backups folder).

**Move one over from an automation** reads an automation that has an AI Task and a notification (one branch per trigger id works too) and makes one alert per branch. Afterwards you can turn the old automation off. A copy of it is saved first.

**AI help.** Type what you want in "Describe what you want" at the top of the Alerts page and press *Build it with AI*. The AI (your AI Task from AI settings) chooses the trigger, the limits, where it goes and the wording, using only entities that exist in your Home Assistant. Anything it can't find is left empty and listed under "Still to do". Inside the editor, *Ask the AI to change this* edits the alert you have open. Nothing is saved until you press Save.

**Data sources.** The *Data sources* button on the Alerts page makes reusable pieces of information you can tick inside any alert. Kinds: a device or sensor (its state, plus any attributes you list), a template, upcoming calendar events, a weather forecast, a to-do list, and a web page or JSON feed (with an optional dotted path like `main.temp` or `items.0.title` to pick one part). Calendars, weather and to-do lists are looked up by the alert's own automation each time it goes off. Web pages are fetched by this add-on every 5 minutes to a day and kept in `sensor.alert_src_<name>`; Home Assistant forgets that sensor when it restarts, and the add-on puts it back within a minute. In an exact-text alert, use a ticked source as `{{ src_<name> }}`. *Show me what the AI would see* tries a source out before you use it.

## Search my icons
The *My icons* tile on the home page opens a search of your SVG icons. **Copy** copies the icon name, like `local:garage-door`, to paste into any Home Assistant icon box (needs the Custom Icons integration with its Local collection, as described in Photo Hub's docs). Change the part before the colon in the box under the icons if your collection has another name.

Which folders it reads: the *Icon folders for My icons* option (Hub options page), one folder per line, under `/homeassistant`, `/share`, `/media` or `/addon_configs`. Empty means the SVG maker's save folder from Photo Hub. The page lists each folder with how many icons it found; a folder that is missing or not allowed shows a warning. Only SVG files count, because only they work as icon names. Turn the whole tile off with `app_icons`.

### People

The *People* link in the home page's ⚙ bar lists everyone who has a Home Assistant login. For each person you pick which sections and tiles show for them on the Hub home page, and a **default dashboard**. The dashboard is saved in Browser Mod (its per-user *default dashboard* setting), so Home Assistant opens it for that person on any device where they are signed in. Pick *Leave it as Home Assistant normally does* to clear it. If Browser Mod isn't installed the page tells you.

The Hub tells people apart by the login Home Assistant passes to the add-on. Only admins see the Hub in the sidebar unless you change that, so a non-admin like a partner may never open the Hub itself; you can still set their dashboard and it will apply when they open Home Assistant. Hidden tiles are only tidied away, not locked.
