# Changelog

## 5.1.6

- **Daily Facts: *how many each* can go up to 100.** It was quietly capped at 40, so typing 60 and saving brought it back to 40. The limit is now 100. Bigger numbers take the AI longer to make the lists.

## 5.1.5

- **Daily Facts: Save settings now tells you what happened.** The button shows *Saving…*, then *Saved ✓* next to it, or the error in red if it could not save (before, it only showed an alert that a phone page can hide, and the page could refuse to redraw while a box still had the keyboard focus, so it looked like nothing happened).

## 5.1.4

- **Fix: "fact_title is undefined" warnings in the Home Assistant log.** If `{{ fact_title }}` had been typed into the *What is the title?* box, it ended up inside the AI's instructions, where it has no value. The builder now drops any `{{ }}` from that box when it writes the instructions, and the box's help text says to type plain words there. Open the fact and push it again to update the automation.

## 5.1.3

- **Text card: the bold title stays still.** The bold title now sits under the heading and does not move. Only the fact text scrolls (when *Scroll when it doesn't fit* is on). Copy the card again to get this.

## 5.1.2

- **Text cards show the bold title properly.** A dashboard card made with *Copy dashboard card* now turns `**title**` into real bold, puts it under the heading, and shows the fact on the next line instead of squashing them together with stars showing. Copy the card again to get this.

## 5.1.1

- **Facts: title on its own line.** In a fact with *A title and the fact*, there is a new tick box, *Title on its own line under the heading*. The heading stays as you type it (for example `## 🎱Random Fact🎱`), the title goes under it in bold, then the fact. Editing an automation that already looks like that turns the box on by itself.

## 5.1.0

- **Removed every "copy from the old add-on" feature**, since the move is done: the two *Copy settings from the old…* buttons on the home page (Health Monitor, Mobile Files & Samba), *Copy my data* for Local Hub, the automatic first-start import from Health Monitor, the File Reader backup import on the Files page, and the Sleep Tracker import from its old backup.
- **Configuration tab is down to the essentials** (the app switches, Samba, terminal and log level). The 40 old options marked *(moved)* are gone from it. Everything they held lives on the Hub's own pages (Hub options). Home Assistant just ignores any leftover saved values.
- The Local Hub part now simply starts. It still refuses to run while the old Local Hub add-on is running, and says so on the page.

## 5.0.5

- **Fixed Calendar Plus crashing on start** ("paho.mqtt.client has no attribute CallbackAPIVersion"). The Hub ships the older MQTT library, and Calendar Plus now works with it, as Party Lights and Sleep Tracker already did.

## 5.0.4

- **When Party Lights, Sleep Tracker or Calendar Plus crashes, the page now says why** (the last lines it printed), instead of only "stopped (exit 1)". The same lines go in the add-on log.

## 5.0.3

- **Fixed Home Features and Daily Facts opening the Local Devices page.** Each tile now opens its own section.

## 5.0.2

- **Copy my data now finds the old Local Hub's container by looking at what Docker really has**, instead of guessing its name. If it still can't find it, the error lists the add-on containers it can see.

## 5.0.1

- **Fixed Copy my data** failing with "No such container". Home Assistant deletes an add-on's container when it stops, so the Hub now copies from the old Local Hub while it is running, then stops it. If the old one was already stopped, the Hub starts it, copies, and stops it again.

## 5.0.0

- **Local Hub is now part of the Hub.** Three new home page tiles: **Local Devices**, **Home Features** and **Daily Facts**. Each opens its own page with just that section.
- **Copy my data:** a one-press copy of your devices, Party Lights, Sleep Tracker and Calendar Plus data and settings from the old Local Hub. The old add-on is stopped and set to not start at boot, but left installed. The Hub refuses to run the new copy while the old one is running.
- **Host network is now on** (needed for Tuya discovery and Bluetooth). This puts Samba, SSH and the Files API on your home network, so use strong passwords, keys and token. The extra-ports setting is gone (not needed).
- New on/off switches for the three tiles and `lh_*` settings on the Configuration tab.
- Home Assistant's `hassio.addon_stdin` commands for Party Lights still work (the Hub passes them on).

## 4.10.2

- **Your own links are now full-size tiles** on the home page, the same size and look as the big section tiles, in the same grid (no *My links* heading, no small strip).

## 4.10.1

- **Your own links now sit right on the home page** under the big section tiles, instead of inside a *My links* folder tile. Add and edit them the same way (⚙ settings bar). A person with *My links* unticked on the People page doesn't see them.
- **Fixed saving the on/off switches (and Log level) on the Hub options page.** It failed with "Missing option 'ssh_authorized_keys'" because Home Assistant wants every list option sent along, even empty ones, and the Hub left them out.

## 4.10.0

- **People page** (new *People* link in the home page's ⚙ settings bar). For each person who uses Home Assistant you choose which sections and tiles they see on the Hub home page, and which dashboard Home Assistant opens for them.
- The dashboard choice is **written into Browser Mod** (its per-user *default dashboard* setting), so it applies whenever that person opens Home Assistant, not only the Hub. Needs Browser Mod. The page says whether Browser Mod confirmed the change.
- The Hub knows who is looking from the login Home Assistant passes to the add-on. Anyone who opens the Hub appears on the People page. This tidies the page for each person; it is not a security lock.
- The list of sections and built-in tiles now lives in one shared file (`tiles-list.js`).

## 4.9.0

- **My icons is now a proper app you can turn on and off**, like the other four: `app_icons` in the add-on's Configuration tab (and on the Hub options page). Off hides the tile.
- **Choose which folders it reads icons from.** New *Icon folders for My icons* option on the Hub options page, one folder per line. Folders must be under `/homeassistant`, `/share`, `/media` or `/addon_configs`. Empty keeps the old behaviour (the SVG maker's save folder from Photo Hub, or `/homeassistant/custom_icons`).
- The My icons page now lists every folder it reads, how many icons it found, any pictures it skipped because they are not SVG, and a warning for a folder that is missing or not allowed. An icon whose preview can't load says so instead of showing blank.
- Icons in sub-folders (up to six levels down) are found too, and up to 2000 icons are listed.

## 4.8.1

- **My icons is now its own big tile** on the Hub home page (it was missing from 4.8.0, which showed the icon search under the tiles by mistake). Tap the tile to open the search and copy icon names.

## 4.8.0

- **Search my icons** on the Hub home page, under the big section icons. Type part of a name and it filters your saved SVG icons (the SVG maker's folder, wherever you set it in Photo Hub). Each one has a **Copy** button that copies the icon name ready to paste into any icon box, like `local:garage-door`.
- The part before the colon is the Custom Icons collection name. It starts as `local`; change it in the box under the icons if yours is different. It is remembered on that device.

## 4.7.0

- **Data sources for Alerts.** New **Data sources** button on the Alerts page. Make a source once, then tick it inside any alert and the AI gets that information every time the alert goes off. Kinds: a device or sensor (state plus any extra details), a template, upcoming calendar events, a weather forecast, a to-do or shopping list, and a web page or JSON feed.
- Every source has **Show me what the AI would see**, so you can check it before an alert uses it.
- Web pages are fetched by this add-on on a timer (5 minutes to a day) and kept in `sensor.alert_src_<name>` for Home Assistant to read. If a fetch fails, the last good text is kept and the error is shown. Pages that need a login or build themselves with JavaScript won't work.
- In an exact-text alert, a ticked source is available as `{{ src_<name> }}` (the editor shows the code).
- Changing a source rewrites every alert that uses it in Home Assistant. A source that an alert still uses can't be deleted.
- The AI builder knows your data sources and ticks the useful ones. If an alert needs information none of them covers, it says so under "Still to do".
- Data sources are included in the Hub backup.
- Fixed a stray word "null" showing on the alert editor (under the title, and under the message box in exact-text mode).

## 4.6.0

- **AI-assisted Alerts.** At the top of the Alerts page, describe what you want in plain words ("tell me if the garage door has been open for more than 10 minutes at night") and the AI fills in the trigger, the limits, who gets it and the wording. You check it, change anything, then press Save. Nothing is saved or sent until you do.
- **Ask the AI to change an alert** from inside the editor ("only on weekdays", "make it funnier", "also say it in the kitchen"). It works on new drafts and on saved alerts.
- The AI only picks entities that exist in your Home Assistant. If it can't find the right one it leaves it empty and lists what you still have to pick.

## 4.5.0

- **Alerts work for anything, not just "someone is driving".**
  - More triggers: a number goes above or below a value, a time of day, sunrise or sunset (with an offset), a calendar event starting or ending (with an offset), and a template becoming true, on top of event, zone, state and custom YAML.
  - **Only when…** limits: during certain hours (can cross midnight), on certain days, or when something is a certain state.
  - **Start from an idea** (door left open, someone arrives or leaves, low battery, too hot or cold, laundry done, morning briefing, calendar reminder, sunset reminder).
  - Send an exact message with no AI, if you don't want one.
  - Send to phones, say it on speakers, and/or add it to the Home Assistant notifications. Optional Time Sensitive priority on iPhone.
  - The AI is now always told what just happened (which sensor changed to what, who left which zone, which event fired), so a short prompt works for any trigger.

## 4.4.1

- **Every import dropdown now matches the Alerts one:** full width, plain names A to Z (an id is added only when two share a name). Changed in Announcements (scripts and automations), Facts (scripts, automations, your own automation) and Cards (start from an announcement or fact).

## 4.4.0

- **New Alerts page** (AI Builder → Voice & facts → Alerts, and a tile on the home page). An alert is "when this happens, the AI writes a short message and sends it to these phones". Each alert is its own Home Assistant automation (`alert_<name>`), so it keeps working when the add-on is stopped.
- Triggers: an event fires, a person leaves or arrives at a zone, something changes state, or any other trigger as YAML.
- Better than one big automation: alerts run one after another instead of being dropped when two fire together, send a fallback message if the AI fails, can have a pause between alerts and a length limit, and one failing phone doesn't stop the others.
- Live data for the AI: any entity (people include their coordinates) and "how far apart two people are", worked out by Home Assistant instead of guessed by the AI.
- **Move one over from an automation:** reads an automation that has an AI Task and a phone notification per trigger id, turns each branch into its own alert, and can turn the old automation off (a copy is saved first).
- Alerts are included in the Hub backup.

## 4.3.4

- Fixed Files & Samba asking for a password (and saying "wrong password") inside the Hub. The add-on's internal web server was overwriting the "this came through Home Assistant" marker, so the file manager never recognised you. Only the Hub itself can set that marker now.

## 4.3.3

- Fixed the picture picker: icons were piling on top of each other. Each one now gets its own square.

## 4.3.2

- **Use your own icons for the big section icons.** In edit mode (⚙) there is a new **Section pictures** row: pick a saved icon or a Home Assistant picture for AI Builder, Health & manager, Location and Files & Samba.
- **"My saved icons" now follows the SVG save folder you set in Photo Hub** (the SVG maker's `svg_output_path`), not only `/config/custom_icons`.

## 4.3.1

- **Home page shows one big icon per section** (AI Builder, Health & manager, Location, Files & Samba). Tap one to open that section's pages; **← All sections** goes back, and **← Home** from a page returns to the section you were in. Edit mode (⚙) still shows every tile.
- **Pages line up better on a phone:** the extra empty space above each page's title is gone.

## 4.3.0

- **Most settings moved out of the Configuration tab** into the Hub's own settings pages (the 🔧 tile in each section). The Configuration tab now holds only the on/off switches for the apps, Samba, the terminal and the log level. Tokens, passwords, entity ids, paths and SSH keys are kept in the add-on's own data (`/data/settings.json`).
- **Your current values are copied over automatically** on the first start. The old fields still show in Configuration marked "(moved)" for this one version; leave them empty. They will be removed in the next version.
- **Backup now covers everything the Hub uses.** The Backup page's file also holds the Hub settings (without passwords and tokens), the home page tiles and their pictures, the Files & Samba shares, users and favourites, and the manager ignore lists. Importing it puts them back. Home Assistant's own backup of this add-on covers the whole `/data` folder, including passwords, the Samba password database and SSH keys.

## 4.2.1

- **Fix: the Mobile Files & Samba options were missing from the add-on's settings**, so copying the old settings and saving them failed. They are in the schema now. Press **Copy settings from the old Mobile Files & Samba** again after updating.
- Fixed the option names and descriptions not showing in the Configuration tab (they were filed in the wrong section).

## 4.2.0

- **Mobile Files & Samba now lives inside this add-on.** New **Files & Samba** section on the home page: the phone file manager, the web terminal, plus Samba sharing and SSH (same program as the old add-on, version 2.4.2). Everything stays inside Home Assistant sign-in; the files part is only reachable through this add-on's page.
- **Switch each app on or off** in the add-on Configuration (or in the Hub options page): AI Builder, Health & manager, Location, Files. All are on by default. Off hides the tiles and stops that part.
- **Copy your old Mobile Files & Samba settings** with one button (⚙ on the home page). It copies the options, Samba shares, favourites and Samba user names. Samba passwords cannot be copied, so set them again. Then restart the add-on.
- **Network ports 22, 139 and 445 are off by default** so this update cannot clash with the old add-on while it is still running. After copying, stop the old add-on and switch these on in this add-on's Network section.
- **Your Photo Hub wallpaper is now the home page and options page background** (the shared add-on wallpaper).

## 4.1.0

- **The add-on's official name is now Home Assistant Hub.**
- **Your wallpaper is the home page background.** It uses your Home Assistant theme wallpaper (or the add-on's Wallpaper option) by default. **⚙ > Background picture** can pick one of your pictures from `/config/www`, upload one, or go back to the theme wallpaper.
- **Pick saved pictures for tiles.** The tile picture dialog has **My saved icons** (your SVG maker folder, `/config/custom_icons`) and **My Home Assistant pictures** (`/config/www`).
- **Options inside the add-on.** New options page with separate tabs for AI Builder, Health & manager, Location and Hub, so you no longer need the Configuration tab. Passwords show only "Set / Not set". Saving asks you to restart the add-on.

## 4.0.1

- **The home page is now the main page.** The top menu is gone: tap a tile to open that page, and tap **← Home** (top left) to come back and pick another. The page name shows at the top right.
- New tiles for **Data sources** and **Facts settings** (they used to be under Settings tabs).

## 4.0.0

**AI Builder and the Health Monitor / Home Assistant Manager are now one add-on, "Home Assistant Hub".** Same slug, so every setting, script, fact, file and backup you have in AI Builder is exactly where it was.

- **New home page** like Heimdall: tiles for the AI Builder pages, Health & manager pages (Health, Recorder, Add-ons, Logs) and Location (Zones). The ⚙ button lets you change each tile's picture (upload one or paste an address), rename, reorder or hide tiles, add your own links (Dockge, Portainer, anything), set a background picture and a page title.
- **Health, Recorder, Add-ons, Zones and Logs** now live inside this add-on as extra menu groups. The tools are the ones from Home Assistant Manager 2.0.0.
- **Nothing to fill in again.** On first start the add-on looks for the old Health Monitor / Home Assistant Manager add-on and copies its settings and ignore lists over. **Copy settings from the old Health Monitor** on the home page's ⚙ menu does it again (start the old add-on first so its ignore lists can be read).
- The add-on now has the `manager` role and Docker access (it needs them for the add-on controls, junk cleanup and Core pre-download). New options: `database_scan`, `predownload_core`, `launcher_card`, `default_radius`.
- Faster to open Settings than ever: the old menu is at `/app` and the home page at `/`. The logo in the menu takes you home.
- After checking it all works, uninstall the old Health Monitor / Home Assistant Manager add-on.

## 3.46.0

- **Speech time needs no helpers now.** Announcements report how long they spoke by themselves, and the add-on keeps `sensor.ai_builder_speech_time_last` and `sensor.ai_builder_speech_time_total` (seconds). Nothing to create or pick; push your announcements again to start. The numbers survive restarts.
- **Better numbers.** If the speaker never shows the speech (or it is an Alexa speaker), the time is now worked out from the text length (about 16 characters a second) instead of counting the whole wait. Alexa announcements are counted too.
- Each announcement also fires an `ai_builder_speech` event (`name`, `seconds`, `characters`, `measured`) if you want to use it in an automation.
- Already using the two number helpers? They keep working. **Stop using the number helpers** in Settings turns that off.

## 3.45.0 - 2026-12-28

- **File sensors read lists.** A file written as entries separated by blank lines now gets `items`, `item_count` and `title` attributes on its sensor, next to `content`. A first line ending in a colon (like `Jokes:`) is the title. An entry is one line (a leading `- ` is dropped), or a question line followed by `- ` answer lines, which also gives `setup` and `answer`. Plain files and logs (fewer than two entries) get an empty `items`. Up to 300 entries.
- Pick a random one in a template: `{{ (state_attr('sensor.file_reader_jokes_txt', 'items') | random).text }}`

## 3.44.0 - 2026-12-28

- **Facts and Announcements: use a file from the Files tab.** "Where it goes" (Facts) and the file section of Announcements get a dropdown of your Files-tab files. Picking one fills in its MQTT topic and the sensor that reads it (in Facts that is also where the last fact is read from). The file itself isn't changed.

## 3.43.0 - 2026-12-28

- **Files: Copy automation.** New button next to Save and New file copies an automation that publishes the open file's text over MQTT. It has a time trigger to change, and is ready to paste into Automations > Edit in YAML.
- New **Script** dropdown under the buttons shows the file's MQTT topic (it follows the "When saving" choice, so overwrite or append) and a script that publishes it, with a Copy script button.

## 3.42.0 - 2026-12-26

- **Fact Maker: Random topic.** If Personalized Info's `sensor.random_interest` exists, facts get a new tick, "Use the random topic from Personalized Info", under People. The AI is told to write about that one topic and not to default to music.
- With it ticked, Music preferences only come along about 1 run in 10, and in your own template sources the genre lines are dropped and the artist lines come along about 1 run in 10. Sports, hobbies and everything else stay.
- Facts that are already triggered by `sensor.random_interest` are switched over once, automatically, and pushed again if they were already in Home Assistant. Facts you wrote by hand (script or automation kept as written) and list facts are left alone.

## 3.41.0 - 2026-12-26

- **Put a card on a dashboard from the Cards editor.** New box **🚀 Put it on my dashboard**: pick a dashboard and view, tap the button, and the card is saved and added to the end of that view (the last section in a sections view). It is then linked, so every later Save updates the dashboard card. A copy of the dashboard is kept first. Cards already on a dashboard just say where they are.

## 3.40.0 - 2026-12-26

- **Cards can receive a finished card from another add-on.** Local Hub's Party Lights page has a **Send to AI Builder** button that opens this Cards tab with its dashboard card already in the editor, ready to check and save.

## 3.39.1 - 2026-12-26

- **Cards sliders line up.** The − and + buttons and the typeable value are now the same height as the slider, with the symbols centered.

## 3.39.0 - 2026-12-26

- **Cards sliders have − and + buttons and a typeable value.** Every slider in the Cards design controls (Height, Inside cushion, Outside gap, Corner roundness, Content size, Background strength, Background blur, Border thickness) now has a **−** and a **+** on each side that move the value by 5. From "As is" the first + goes to the smallest value, and − at the smallest value goes back to "As is". Tap the value (like 200px) to type a number; it is kept between the smallest and largest value, and an empty box means "As is".

## 3.38.0 - 2026-12-24

- **See whether the conditions pass right now.** Under "Runs ... / Only if ..." in the schedule panel (Announcements and Facts) there is now a live check. It asks Home Assistant about each condition at this moment and shows a tick or cross for each one, plus one line saying whether it is passing (it would run) or blocked (it would not). Groups like "any one of these" show which part passed. It checks what is on screen even if you have not saved yet, and re-checks when you change something or tap Check again. A condition it cannot judge (what started it, or one that depends on the automation itself) shows a question mark with the reason.

## 3.37.3 - 2026-12-24

- **Fix: "just this one" data sources went missing from the announcement.** The page drew its data source tick boxes before it knew which announcement was being opened, so a source owned by that announcement had no box, was left out when you saved, and the script lost its data. Opening an item now redraws the boxes for that item, always shows the sources it already uses, and keeps any it uses even if a box could not be drawn.
- **It tells you if one is really gone.** If an announcement uses a data source that no longer exists, a red note under the sources lists it instead of dropping it silently.

## 3.37.2 - 2026-12-24

- **Fix: a script crashing with "from_json got invalid input".** When an announcement sends notifications, the AI is asked for JSON. If its answer came back cut off, or with a raw line break or quote inside the text, Home Assistant could not read it and the whole script stopped. The generated script now reads the JSON if it can and otherwise pulls the spoken text out by hand, so it still speaks and notifies. The notification falls back to the first 100 characters of the text. Push the announcement again to get this.

## 3.37.1 - 2026-12-24

- **Fix: importing a script or automation this tool wrote no longer loses its data.** The importer skipped every `src_...` variable, assuming the source still existed, so when it didn't (for example you deleted and re-imported) the data was dropped and the prompt kept a dangling placeholder. Now a source that still exists is reused, and one that is gone is rebuilt from the variable's own text, named from its heading.
- **Cleaner instructions on import.** The tool's own scaffolding (the time line, the one block per data source, the style tail) is stripped, and the "Your task" text is taken exactly as written, so the instructions no longer come out duplicated or mangled.
- If a script's prompt uses a `src_` placeholder it never defines, the import now says so.

## 3.37.0 - 2026-12-24

- **Send the whole answer to Discord.** New tick box under "Where it plays": Send the whole answer to Discord and other non-phone notifications. Before, every notification only got the AI's one-line banner. With it on, Discord (and any notifier that isn't a phone app) gets the full text, split into messages under 1,900 characters so Discord's 2,000 limit can't cut it off. Phone apps still get the short banner.

## 3.36.2 - 2026-12-24

- **Fix: "this one only" data sources no longer vanish.** Sources made by an import were only handed to their automation by a background step after the first Save, so if that didn't finish (or you left before saving) they became invisible and the automation lost them. They now belong to the automation the moment the import finishes, and Save waits for the hand-off. Opening a saved announcement or fact also repairs any source an older version left stranded.

## 3.36.1 - 2026-12-24

- **Real two-button question after an import.** The share prompt is now a proper box with "Keep just for this one" and "Add to all data sources" (the browser's own prompt hid Cancel on phones). Tapping a button is the only way to close it.
- **Local sources say so.** Data sources made for just one automation or script now end with "(this one only)" in their name, so they are easy to spot in every list. The tag is removed if you share the source.

## 3.36.0 - 2026-12-24

- **Imports keep their data sources private by default.** When importing a script or automation has to create data sources, they are now set to just that announcement or fact, so they don't clutter your shared list. You are asked once: OK adds them to all data sources too, Cancel keeps them just for this one. Sources you already had are reused as before.

## 3.35.0 - 2026-12-24

- **Import an automation you already have.** The Announcements import box now has a second list, **Or load an automation you already have**, next to the script list. Load one, press Import, and it is converted into an announcement (leftover steps go to the Actions tab). When you push, the old automation is replaced and a copy is kept. Pasting an automation works too.

## 3.34.0 - 2026-12-24

- **Paste an automation into Announcements and it converts.** An automation used to be refused as "not a valid script". Now it is converted for you, even if "keep it as written" was picked.
- **Leftover steps go to the Actions tab.** Steps the form has no setting for (a persistent notification, a custom service, a helper reset, anything else) are added as actions that run after it talks, in their original order, instead of being dropped. References to the AI's answer (like `ai_search.data.body`) now read the announcement text, and variables they use are carried along.
- **New action: Clear a text helper.** Sets an `input_text` (or `text`) back to empty after it talks, so the box is blank and ready to fill in again. A converted automation that ended with `input_text.set_value` to an empty value gets this action automatically.

## 3.33.0 - 2026-12-24

- **Data for just one automation or script.** Announcement and fact editors have a new **Add data for just this one** box: pick an entity (and an attribute if you want one) or type a custom template, and it is saved as a data source that only that automation or script can use. It never shows up in the others or in your shared list, so you don't have to add it to all data sources. It is ticked for you straight away. If the automation is new, it is handed the data when you first save it. Deleting the automation deletes its own data too. Settings, Data sources lists them under a new **Just one** filter with the name of the automation they belong to.

## 3.32.1 - 2026-12-24

- **The AI now knows your real rooms.** When you ask it to build something, it is given the actual areas set up in Home Assistant (Settings > Areas), how many things are in each, and which area every matching entity belongs to (an entity's own area, or its device's). Ask for "the living room lights" and it picks from what is really in that area instead of guessing from names. Areas are read live, so renaming a room or moving a device is picked up within a minute.

## 3.32.0 - 2026-12-24

- **More kinds of trigger in "When it runs"** (Announcements and Facts). On the When tab, under *More kinds of trigger*: a button is pressed (the new Home Assistant Button pressed trigger, with single, double or triple press for remote buttons), a number goes above or below a value, someone enters or leaves a zone, an event fires, a webhook is called, a template becomes true, an MQTT message arrives, a tag is scanned, a sentence is said to Assist, and Home Assistant shuts down. Add as many as you like.
- **"No trigger" checkbox.** Tick *No trigger: I'll add it myself in the automation* and the automation is created with an empty trigger list, so you can add whatever trigger you want in Settings > Automations. Run now still works, and the Only if conditions are still added.

## 3.31.3 - 2026-12-24

- **Personality no longer jumps back to an old pick (like Roast) after a restart.** The restart protection only fixed a reset to the first choice (Default), so when Home Assistant brought the dropdown back on an older pick it counted that as your choice and saved it. Now, for about a minute after a restart, anything that isn't a pick made by a person is put back to what you last chose. Picks you make yourself are always kept.

## 3.31.2 - 2026-12-22

- **The personality you picked now survives more.** Saving the dropdown (when you change your personality list, or when the add-on starts and tidies the helper) makes Home Assistant rebuild it, and it could come back on an old pick or the first one. The add-on now remembers your pick before saving and puts it back afterwards. The same goes for the speech time helpers. The existing restart protection stays.

## 3.31.1 - 2026-12-18

- **Make new automations and scripts in the Editor.** Tap "New automation" or "New script", give it a name, then add triggers, conditions and steps with the pickers and press Save.
- **The page no longer scrolls sideways on a phone.** The buttons on each Editor card wrap instead of running off the screen, and every page in every add-on is now locked to up and down scrolling.

## 3.31.0 - 2026-12-18

- **New Editor tab.** Pick any automation or script and edit every trigger, condition and step with pickers: entity, area and device search, service fields, durations, and nested if/then/else, choose, repeat and parallel. Works with the classic and the newer trigger and condition formats. Each card can also be edited as YAML, steps can be reordered, copied or switched off, and the last 8 saved versions can be brought back.

## 3.30.2 - 2026-12-18

- **The music comes back up sooner after an announcement.** The wait for Alexa to finish is now timed at about 16 characters a second plus 3 seconds (it was 12 plus 6), and the extra pause after the speech is 2 seconds instead of 5. Push your announcements again to get it.

## 3.30.1 - 2026-12-18

- **Spotify playlist refreshes at a set time on Fridays.** New `spotify_friday_refresh` option (default `00:03`, empty turns it off): on top of the 6 hour check, the playlist is fetched at that time every Friday, trying again a minute later (up to 3 times) if Spotify can't be reached. The file is still only rewritten when the songs change.

## 3.30.0 - 2026-12-17

- **Save a Spotify playlist to a file.** Paste a playlist link in the new `spotify_playlist` option (New Music Friday works): the songs go to `spotify_<name>.txt`, which is a sensor. Checked every 6 hours. It reads Spotify's embedded player, not the official API, so Spotify can break it.

## 3.29.0 - 2026-12-17

- **Announcements are one thing in Home Assistant.** With a schedule, pushing makes a single automation and removes the script and the `_auto` helper. Turn the schedule off and push: it becomes a script and the automation is removed. Copies are saved.
- One that other automations or scripts run stays a script (with its schedule helper), and it says so.
- Already pushed announcements change over the next time you push them.

## 3.28.0 - 2026-12-17

- **File sensors put the whole file in `content`** (it stopped at 8,000 characters). Only files over 2 MB are cut. Home Assistant does not save attributes over 16 KB to history, so a big file shows live but has no past values.
- **The AI in Files reads the whole file** for summaries, questions and Check / Suggest (it saw only part of a big one). It can rewrite files up to 60,000 characters (was 11,000).

## 3.27.0 - 2026-12-17

- **Converting a script to an automation (or back) in Build now removes the old one**, with a tick to keep it. A copy is saved. A script that other things still run is left alone.
- Converting an automation into an announcement removes the old automation once the new schedule is pushed (it was only turned off).
- **The personality dropdown keeps its pick over restarts:** the add-on remembers it and puts it back if a restart reset it.

## 3.26.0 - 2026-12-17

- **New in Build: Template to copy.** Ask for a template and get just the code, a Copy button and what it shows right now. Nothing is created.

## 3.25.0 - 2026-12-17

- **New: Which players to turn down.** Pick them per announcement; leave it empty to use the music players in Settings.

## 3.24.0 - 2026-12-17

- **New: Music while it talks** can pause it, turn it down and back up to where it was, or leave it alone.
- **Less silence:** music is now paused right before the speech, after the wait and volume steps.
- Push your announcements again (Update all in Home Assistant) to get these.

## 3.23.0 - 2026-12-17

- **Schedules: each time can have its own days** (every day, weekdays, weekends or picked days), with a button that adds a weekday and a weekend time.
- **New ways to start:** someone gets home or leaves, before or after a calendar event, a time held in an entity (such as your phone alarm), and Home Assistant starting.
- **New limits:** days of the month, and every other week.

## 3.22.2 - 2026-12-17

- **Fixed: a calendar picked as a single entity only gave its one next event.** Scripts now read the calendar's events for the coming days.
- **Fixed: music you had paused yourself could start again** after an announcement. Only music the announcement paused is resumed, and a failed pause or resume no longer stops the script.
- Push your announcements again (Update all in Home Assistant) to get these.

## 3.22.1 - 2026-12-16

- **New tick: Include music preferences**, beside Include everyone's info, when a Household sensor is picked. It reads `music_text` (Personalized Info 2.2.0 or newer) and is off until you tick it.

## 3.22.0 - 2026-12-16

- **New setting: Household sensor** (Settings, General). Pick the sensor about your people. Build, Cards and the AI helpers are told its attributes and person keys, and Household info reads everyone from it.
- **People are built in:** with a Household sensor picked, announcements and facts have their own **Include everyone's info** tick, and it no longer shows up in your data sources.
- **Cleaner announcement scripts:** one AI step, with the personality dropdown choosing the voice, instead of a copy of the whole prompt for each personality.
- **Less junk in the prompt:** a music player now gives only the title and artist while playing, and other entities are listed as plain "name: value".
- Push your announcements again (Update all in Home Assistant) to get these.

## 3.21.2 - 2026-12-15

- **Fixed: announcements no longer end while Alexa is still talking.** The script only waited for the main speaker, so the talking flag turned off and the music carried on while the Alexa speakers were still reading the text. It now also waits out the time the text needs on Alexa (about 12 characters a second, counted from when it was sent). Alexa-only announcements used a fixed 40 seconds, which cut off long ones. Push your announcements again to get the fix.

## 3.21.1 - 2026-12-13

- **The Personality dropdown keeps your pick after a restart** instead of jumping back to Default. Existing dropdowns are fixed when the add-on starts.
- The speech time helpers no longer reset to 0 after a restart.
- Fixed: saving your personality list updates the existing dropdown properly.

## 3.21.0 - 2026-12-08

- **Build now makes more template entities:** switches, buttons, numbers, dropdowns, lights, fans, covers and locks, as well as sensors and binary sensors. Pick one under **Make it as**, or let the AI decide.
- Backups include them.

## 3.20.0 - 2026-12-05

- **Check for errors now tests an automation or script by reading it the way Home Assistant will, without running it.** It asks Home Assistant to validate the triggers, conditions and actions (the same check the editor does), then goes through every step: the service exists and has everything it needs, devices and areas still exist, the states it waits for can really happen (for example a select that has no "vacation" option), numeric triggers sit on numbers, and every template reads correctly.
- Results show a **What I tested** list (nothing is run or changed), and the AI now gives a plain verdict on whether it will run correctly after reading the logic, instead of saying it can't tell unless it is run.

## 3.19.1 - 2026-12-05

- **Build: Check & ask AI now works on something that already exists.** After you pick an automation, script, scene, helper or other existing item under "Or change something that already exists", Check for errors, Suggest improvements and Ask read that item as it is now. Before, they said nothing was created until you had built a change first.
- Under "Changes I want", ticking suggestions and pressing the button now works on a picked item even if the top box is empty.

## 3.19.0 - 2026-12-03

- **Add from a dashboard:** bring any card (a ticker, a list, anything) into Cards, edit it with the buttons, and Save sends it back.
- **Scroll speed:** the seconds-per-item slider also works on tickers and scrolling lists.
- **Names and places in 2 columns:** one tap on a "name - place" list.
- **Fix overlapping text:** rotating cards that shared an animation name on the same view piled their items on top of each other. One tap fixes a card, and new fact cards get their own names.

## 3.18.0 - 2026-12-03

- **Cards are grouped by where they are:** one folding section for each dashboard and view, then **Not on a dashboard**.
- Resizing an HTML template card no longer risks restyling the other cards on the same view.

## 3.17.2 - 2026-12-03

- **Fixed: Size & look sliders did nothing on HTML template cards** (the fact cards). The styling now goes into the card's own style block instead of card_mod.
- **Height also resizes the text box inside fact cards**, so a taller card really shows more.
- **Seconds each item stays up** slider on rotating cards.

## 3.17.1 - 2026-12-03

- **Fixed: the card preview not loading.** The dashboard-in-a-box preview could not sign in inside the Home Assistant app. It is replaced by a **Live preview** drawn by Home Assistant itself: the real card, updating as you move the sliders, staying on screen while you scroll. Pick phone, TV column or full TV width.
- **Open full screen** is still there to see it on your dashboard.

## 3.17.0 - 2026-12-03

- **Size & look buttons in Cards.** Height, width, inside cushion, outside gap, corner roundness, content size, text alignment, colours, background strength and blur, border, shadow, scroll or cut off, and the title. Quick presets and Reset all. Needs card_mod (HACS).
- **Preview on my dashboard.** See the card, with your theme and custom cards, on a hidden copy of the dashboard view you pick, sized for phone, tablet or TV. Your real dashboard is not changed.
- **Start without AI** with a text, big value, entity list or tile card.

## 3.16.0 - 2026-12-03

- **Your dashboard cards show up in Cards by themselves.** Any card on a dashboard that reads a sensor written by one of your facts or announcements is listed, marked **Synced**.
- **They stay in step.** Change or remove a card on the dashboard and Cards follows within about a minute. Change a synced card in Cards and press **Save**, and that one card is updated on the dashboard. The previous dashboard version is kept (Dashboards tab).
- Deleting a card in Cards never removes it from your dashboard, and it is not brought back.
- Dashboards set up in YAML files, and automatic dashboards, are not read.

## 3.15.1 - 2026-12-03

- **Dashboards: building and AI edits no longer hang or time out.** They now run in the background and the page shows how many seconds it has been working, instead of waiting on one long request that Home Assistant could drop. If the connection blips, the page keeps checking.
- **Clear reasons when it fails.** If the AI account is out of usage (with when it resets), the AI took too long, or the AI Task is missing, it says exactly that instead of "Timed out waiting for Home Assistant". It also no longer retries in those cases, which used to double the wait.
- Building a brand-new dashboard sends the AI a smaller list of entities, so the request is lighter and faster.

## 3.15.0 - 2026-12-02

- **Speech time.** Announcements can now record how long the speaker spends *speaking*, instead of you watching the media player's playing state (which also counts music). In **Settings → Speech time**, tap **Create them for me** (or pick your own number helpers). Every announcement then saves the seconds it spoke to **Speech time last**, and adds them to **Speech time total**. Push your announcements again to start counting; ones already in Home Assistant keep working the old way until you do.
- It times the speaker's text-to-speech audio only, so music on the same speaker is not counted. If a speaker does not report what it is playing, it falls back to its playing state while the announcement speaks.
- The announcement now moves on as soon as the speech ends, instead of always waiting at least 15 seconds first. Alexa and phone outputs are not timed.

## 3.14.0 - 2026-12-02

- **New Settings menu.** Everything that was tucked into the Settings tab of Announcements and Facts now has its own place at the end of the top menu: **General** (AI Task, speakers, phones, personalities, defaults, move settings), **Data sources** and **Facts** (where facts are saved, who is home, default rules). The Settings tab is gone from Announcements and Facts; changes made in Settings show up in the other pages by themselves.
- **Data sources page.** Every source in one list with a search box and filters (Both, Announcements, Facts, Made by AI). **Used by** is a three-way switch right on each source, so you can move one between shared and separate with one tap.
- **Preview** on every source shows exactly what the AI is told, read live from Home Assistant, so you can tell if it needs editing. It says when you have changed the source since the preview.
- **Change it with AI.** Open a source, say what you want ("only the next 3 days", "use the kitchen sensor", "make it shorter") and the AI edits the existing source instead of you making a new one. It shows Was / Now, refreshes the preview, has Undo, and only uses entities that really exist. Nothing is kept until you press Save settings.
- **Smoother, more app-like feel everywhere.** Pages and sections fade in, buttons respond to taps, cards fold smoothly, loading shows placeholders instead of blank space, quick confirmations pop up as a small message at the bottom, inputs no longer make iPhone zoom in, and it respects the Reduce Motion setting.

## 3.13.0 - 2026-12-02

- **Build mode can edit all your template entities.** That now includes template helpers made in Settings, Devices & services, Helpers (changed through Home Assistant's own edit form, so Home Assistant checks them), and template entities written in your YAML files (it reads `templates.yaml`, `template:` in `configuration.yaml` and your packages, with or without a `unique_id`. Only that entity's block is replaced, the rest of the file and its comments stay, the old file is backed up, and if Home Assistant's config check fails the change is put back). Template sensors made by this add-on still work as before.
- **Build mode can edit helpers** made in Home Assistant (toggle, number, dropdown, text, date and time, counter, timer).
- **The giant dropdown is gone.** Under "Or change something that already exists" you now get a search box, filter chips (Automations, Scripts, Scenes, Template entities, Helpers, AppDaemon, Pyscript, Add-ons with counts) and a short list with "Show more". Each row says what it is and where it is defined. Pick one and it shows as "Changing: ..." with a button to go back to making something new.
- Template helpers made in the Helpers page are harder to reach and are the least tested part. Entities in YAML files are the main path.

## 3.12.0 - 2026-12-01

- **Tidier pages on your phone.** The optional sections now fold shut and show a one-line summary (for example "2 actions: music", "Off", or the schedule). Tap a heading to open it. On Announcements the Actions, Dashboard card, Save to a file, Run it automatically and The script cards start closed, and the Check with AI, Ask AI and Try it first cards fold on every page. Facts, Cards, Dashboards and Files fold their extras the same way. The cards you always need (name, what it says, personality, where it plays) stay open.
- **Music actions can shuffle an artist by name**, the way your Pick Random Artist automation does. Read the artist from a helper or sensor (like `sensor.random_artist` or `input_text.shuffle_artist`) or type one, and it sends your play request ("Shuffle {artist} radio on spotify in everywhere group", type SPOTIFY) to the player, with an optional script run first for the volume. Or tick **Let my own automation play it** and it just puts the artist into your text helper and your automation does the rest. The announcement can say the artist (or the song, if the player reports one).

## 3.11.0 - 2026-12-01

- **New Actions card on announcements.** Add things Home Assistant does as part of the announcement, each one set to run before or after it talks: **Shuffle / play music** (pick a player, shuffle on, off or as it is, optionally a playlist, album or track to start), **Turn on or off** any entity, **Run a script or scene** (or trigger an automation), or a **Custom action** written in YAML.
- **The announcement can say what is about to play.** On a music action set to run before, tick **Let the announcement say what is playing**. The music starts, the add-on waits a few seconds, reads the song and artist from the player, and gives it to the AI. The music pauses while it talks and carries on afterwards. Try it first never starts music; it uses an example song.
- The Dashboard card and Run it automatically cards moved down one number.

## 3.10.1 - 2026-11-29

- **The AI box no longer piles up long lists.** A new Check for errors or Suggest improvements replaces the old list instead of adding another one under it. Once you press Make these changes (or Fix all), the old error and idea lists are cleared and just the Done / Was / Now summary stays. Your questions and answers still stack like a chat. The button is now **Clear results** and wipes everything.

## 3.10.0 - 2026-11-29

- **Announcements now follow your personalities from Settings.** Each announcement has a **Use my personalities from Settings** box (on by default). While it is ticked, the personality wording inside the announcement is locked and shows what is in Settings. Untick it to edit that announcement's wording on its own.
- **Saving your personalities in Settings updates your announcements by itself.** Every saved announcement that follows Settings gets the new wording, and the ones already pushed to Home Assistant are pushed again. A personality you renamed keeps being used by the announcements that picked it. Announcements with their own wording are left alone. There is also an **Update my announcements now** button in Settings.
- Announcements saved before this version follow Settings only if their wording matched your list; if you had changed it there, it is treated as your own and left alone.

## 3.9.1 - 2026-11-29

- **Test page spacing and fonts fixed.** The section headings showed "1Pick what to test" with the number jammed against the words; the number now sits in its own round badge like on the other pages. The list of things to test has roomy rows with normal text colours (they were tight and link-blue), a clear highlight on the one you picked, and a bit more space in the results.

## 3.9.0 - 2026-11-29

- **New Test section.** Pick any automation, script, scene, template, helper or entity that already exists in Home Assistant and have your AI Task test whether it works. Type what it is supposed to do (optional) and it also checks that the information it needs can really be read right now, from which entity, and whether it matches.
- What it tests, without running anything: every entity it uses exists and is not unavailable; every service it calls exists; every template is rendered with your live data (templates that need a trigger are marked as not testable); its conditions are worked out as of right now; and its recent runs and the steps of the latest one are read from Home Assistant's own traces.
- **Run it for real** is an extra tick box for automations, scripts and scenes. It asks you to tap twice, really runs it, waits for scripts to finish, then reads the new trace and the Home Assistant log for errors. For automations there is also an option to run the actions even when the conditions are not true.
- The result says **Works / Partly works / Has problems / Could not tell**, lists what to fix, and has a **What I checked** section with every value it looked at.
- **Fix it in Build** sends the problems to the Build page with that item already picked as the thing to change.
- The Check & ask AI box on the Test page answers follow-up questions about the result.
- New routes `GET /api/test/list` and `POST /api/test/run`, new page `www/test.html`.

## 3.8.0 - 2026-11-28

- **The AI can now make the changes for you.** The Check & ask AI box on Build, Announcements, Facts, Cards, Dashboards and Files has a new **Changes I want** section:
  - Every error and suggestion has a **tick box**. Tick the ones you want done.
  - **Type your own changes** (for example "only run when I'm home" or "make it funnier") and press **Add to my list**. They sit in the same list as the AI's suggestions.
  - Press **Make these changes** and your AI Task does them all in one go, in the editor. After a check with errors there is also **Fix all with AI**.
  - Every change can be undone with **Undo these changes**, and nothing is saved, pushed or created until you do that yourself.
- How each page applies them: Announcements and Facts change the editor's settings (you see a Was / Now list); Cards rewrite the card YAML; Dashboards update the draft (its own Undo and preview still work); Build rebuilds what it made, or adds your changes to the request if nothing is built yet; Files put the new text in the editor.
- Files refuses to rewrite a file over about 11,000 characters (the AI would only see part of it).
- New `askFixText()` helper in `www/ask-ai.js`.

## 3.7.0 - 2026-11-28

- **A "Check & ask AI" box on every page that makes something: Build, Announcements, Facts, Cards, Dashboards and Files.** Your AI Task reads what is on the page and you pick what you want from it:
  - **Check for errors**: first a quick check with no AI (the YAML parses, no placeholder is left in, every entity it uses really exists in Home Assistant), then the AI looks for things that are wrong or will not work.
  - **Suggest improvements**: up to 6 specific ideas to make it simpler, more reliable or better.
  - **Ask a question**: type anything about what is on screen (\"why would this never run?\", \"will this fit my TV?\") and get a plain answer. Follow-up questions remember the earlier ones until you press **Clear chat**.
- Announcements and Facts keep their **Check with AI** button (with tick boxes and **Fix selected with AI**). The new box sits under it and also knows the editor's settings, so its answers use the real setting names.
- Nothing is changed, saved or run by this box. It only reads and answers.
- Uses the same AI Task as the rest of the add-on (the one picked for the item, else the helper AI Task, else the default).
- New route `POST /api/ask` and a new shared file `www/ask-ai.js`.

## 3.6.1 - 2026-11-25

- **Music keeps playing while the AI writes.** The script now asks the AI Task for the text first, and only pauses your music (and sets the talking flag and speaker volume) once the answer is ready, right before it speaks. No more silence while it thinks. If the AI answer is unusable, the music is never paused. Scripts you already pushed keep the old order until you push them again.

## 3.6.0 - 2026-11-25

- **Data sources can be shared or belong to one side.** Each source is now **Shared** (announcements and facts both use it), **Announcements only** or **Facts only**. Pick it when you add a source, or change it under **Used by** when you edit one. Facts has its own **Data sources** section in Settings now, so it no longer has to send you to the Announcements settings. Everything you already have stays shared.
- **A "Made by AI" section.** When the helper (Add something to talk about) or an import makes a data source for you, it goes in its own **Made by AI** section instead of mixing into your own list, and only for the kind of thing that made it. Tap **Keep** on one to move it into your own list. A source that reads the same thing as one you already have is reused instead of copied, so making a new announcement or fact no longer piles up near-duplicates.
- In the editor, sources the AI made show **(AI)** after their name.

## 3.5.0 - 2026-11-25

- **Many more schedule options.** On the When tab: extra times every day, sunrise or sunset with minutes before or after, and an entity trigger that can wait for a specific new state. On the Only if tab: a second time window (morning and evening), months of the year, and the extra entity checks can now be "is", "is not", "is above" or "is below" a number, on an attribute, and held for some minutes. Old schedules keep working as they were.
- **Fixes the "nothing works any more" case.** If any announcement or fact points at an AI Task that no longer exists in Home Assistant (for example after you renamed or removed one), a banner at the top of the library lists them and switches them all to an AI Task you pick, then updates Home Assistant. A missing default AI Task in Settings gets switched too.

## 3.4.1 - 2026-11-25

- **Check with AI and Fix selected with AI now know how this add-on works.** Before it reviewed your YAML like any Home Assistant script. Now the AI is first told how announcements and facts are built and run: the order of the steps, what each setting does and which values are allowed, how the schedule and its "only if" conditions are checked, what the add-on adds on purpose (delays, pausing music, the talking flag), and what you have set up (your data sources, speaker, text-to-speech, Alexa and phone targets, personalities). So it stops flagging the add-on's own steps as problems and its fixes use the right setting names and real values.
- The briefing lives in a new file, `knowledge.py`, so it can be kept in step with the editors.

## 3.4.0 - 2026-11-25

- **Tick what you want fixed and let the AI do it.** Every item in **Check with AI** now has a tick box (and a **Tick all** button). Tap **Fix selected with AI** and your AI Task changes the editor's settings (the instructions, length, schedule, who must be home and so on) to solve just those items. You see each change as "Was / Now" and nothing is saved or pushed until you press Save. **Undo these changes** puts everything back.
- It only uses entities that exist in your Home Assistant and data sources you already have, and it ignores any change to the name, id or the kind of a setting. For a pasted script it returns corrected YAML, which is checked before it is used.
- Some problems cannot be fixed this way, for example an entity that lives inside a data source in Settings. The AI says so next to that item instead of guessing.

## 3.3.0 - 2026-11-25

- **New "Check with AI" button in Announcements and Facts.** It sits above "Try it first". Tap **Check it** and two things happen: a quick check confirms the YAML parses, no placeholders like `SET_ME` are left, the schedule has a trigger, and every entity it uses really exists in your Home Assistant. Then your AI Task (the one picked for that announcement or fact, else your default) reads the whole thing and lists what is wrong (**Fix**) or could be better (**Tip**), with a plain-words fix for each. Nothing is changed or run.
- If no AI Task is set, the quick checks still run and the result says so.

## 3.2.2 - 2026-11-24

- **Pick the AI Task for each announcement or fact, or use your default.** Both editors now have an **AI Task that writes it** box with two buttons: **Use my default** (the one set in Announcements > Settings, shown by name) or **Pick one** (search and choose any AI Task). Facts had this hidden under "Use a different AI Task for this one"; it is now in section 2 where you can see it. Announcements could only use the default before.
- The setup warning now says a fact can also pick its own AI Task when no default is set.
- Fixed the word "null" showing under the who-is-home picker in 3.2.1.

## 3.2.1 - 2026-11-24

- **Facts -> Settings now uses the same people picker as a schedule.** The old "Someone is home" card is now **Who is home (default)**: tap the people, pick **Any of them**, **All of them** or **None of them**, and add zones or trackers underneath. The mode is saved with the list.
- **Use my defaults** on a schedule's **Only if** tab loads both the people and the mode (it shows while that schedule's list is empty). The button says what it will load.

## 3.2.0 - 2026-11-23

- **The schedule section is rebuilt, and it is the same in Announcements and Facts.** One summary at the top says in plain words what it does ("Runs every 2 h. Only if all of Jon, MJ home, 08:00 to 22:00, Mon Tue"), and three tabs hold the options: **When**, **Only if** and **Limits**. The number on a tab shows how many things are set in it.
- **Pick exactly who has to be home.** Tap the people you want, then choose **Any of them**, **All of them** or **None of them** (for example "only run when nobody is home"). Zones, device trackers and on/off entities can be added under the people. Your old "someone is home" lists keep working as **Any of them**.
- **More conditions:** a time window and the days of the week, daytime only or after dark only, and as many "this entity is / is not this state" checks as you want. All of them must be true.
- **Limits:** run at most once every N minutes, so a busy trigger can't spam you.

## 3.1.5 - 2026-11-22

- **The "Also change the entity ID" box is now on the Announcements and Facts editors too**, right under the name field, so you can tick it while editing instead of only under Rename. It applies to both **Save** and **Save and push**, and it also works with the name left unchanged (it just fixes the entity ID). It remembers your choice, and the first time it starts from the add-on option **Change the entity id when a name changes**. The result is shown in the message after saving.

## 3.1.4 - 2026-11-22

- **Change the entity ID when you rename.** Renaming used to leave the old entity ID (`script.old_name`). Now:
  - The **Rename** box has a checkbox, **Also change the entity ID to match**. Tick it and the entity ID follows the new name (`script.new_name`). If that ID is taken it adds `_2`, `_3`...
  - **Fix an old one:** tick the box and press Save without changing the name, and only the entity ID is updated.
  - New option **Change the entity id when a name changes** (Configuration tab) does the same automatically whenever a name changes here, including when you just press Save in the editor.
  - Anything in Home Assistant that used the old entity ID (dashboards, other automations) has to be updated by you; Home Assistant doesn't do that. The add-on itself keeps finding and running the item under its new ID.

## 3.1.3 - 2026-11-21

- **Fixed: Dashboards AI often failed to send back a dashboard.** It used to ask the AI to retype your whole dashboard, which on a big one gets cut off or runs out of time.
  - The AI now sends back **only the views it changed**, and they are merged into your dashboard. Much shorter replies, much less to go wrong.
  - If the reply is cut off or isn't readable, it **asks once more automatically** before giving up.
  - When it still fails, the message now says **why** (nothing came back, cut off, or the AI call itself failed) and suggests picking one view. The start and end of the bad reply are written to the add-on log.

## 3.1.2 - 2026-11-21

- **Names now stay in sync with Home Assistant, both ways.**
  - **Rename here, it changes in Home Assistant.** Changing the name of an announcement or fact and pressing **Save** (not just Push) now renames its script, or its automation, and its "(auto)" schedule in Home Assistant right away. Before, the new name only reached Home Assistant when you pushed.
  - **Rename in Home Assistant, it changes here.** The add-on checks every 30 seconds and the Announcements and Facts lists refresh by themselves, so you no longer have to reopen the list to see the new name.
  - A name you changed here but haven't saved yet is never overwritten. If Home Assistant can't be renamed (a script written in a YAML file, say), Save still works and tells you why.

## 3.1.1 - 2026-11-17

- **Better on phones** (built around the Home Assistant iPhone app): text fields no longer make iOS zoom in, buttons and switches are finger-sized, rows of tabs swipe sideways instead of getting cut off, and wide content or long error text no longer pushes the page sideways.

## 3.1.0 - 2026-11-17

- **My screens** (Dashboards): save your real screens and pick them under **Shown on**. The preview, **Does it fit?** and the AI then use their exact size.
  - **Type the size in**, with quick picks for common sizes, or **💾 Save as my screen** from Custom size.
  - **Or link entities that report the size**: a width and a height sensor (Browser Mod's browser width/height, Fully Kiosk…), or one entity with both (a `1280x720` state or width/height attributes).
  - **🔎 Find screens that report their size** pairs them up for you.
  - Linked screens follow the live size, and use a fallback size while the screen is off.
  - Each screen says what it is (TV, touch screen, or scrolling is fine), so the AI builds for it.

## 3.0.3 - 2026-11-17

- **Fixed: the Dashboards preview didn't match the real screen** for layout-card views. `custom:vertical-layout`, `masonry-layout`, `horizontal-layout` and `grid-layout` are now laid out like layout-card does it: `width`, `max_cols`, `min_cols`, `max_width`, `margin`, `padding` and `card_margin`, cards pinned with `view_layout: column`, and `layout-break`. A cast view with `max_cols: 2` now shows 2 columns with every card in its own column, not 3.
- **Fixed: the view's background** is used in the preview. That includes an image entity picked in the editor (`media-source://image/image.…`), plus its opacity, size and position, instead of the theme's wallpaper.
- Home Assistant's own masonry view now uses Home Assistant's column breakpoints, so the column count matches it.

## 3.0.2 - 2026-11-17

- **Fixed: the Dashboards preview was blank** (in the phone app it can't sign in to a dashboard shown inside the page). The preview is now drawn by the Home Assistant page itself, with your real cards, custom cards, card-mod, theme and live states, sized to the screen you picked. It follows the view's layout (sections, masonry or panel) closely but not pixel-perfect; **open the real thing** shows the exact dashboard in a new tab. **Does it fit?** now also says how much room is left.

## 3.0.1 - 2026-11-17

- The AI uses your **default AI**, picked at the top of Personalized Info (`select.default_ai_task`), when `ai_task_entity` points at an AI Task you don't have. Before, the built-in default (`ai_task.google_ai_task`) failed if you didn't have that one.

## 3.0.0 - 2026-11-17

- **New: Dashboards.** Open any of your dashboards, tell the AI what to change, and preview the draft live at the real screen size before saving: TV 1080p / 720p (cast), Nest Hub, Hub Max, wall tablet, phone, desktop or a custom size. **Does it fit?** measures the real page and **Make it fit** fixes overflow. Quick ideas (fit the screen, TV friendly, tidy up, group by room, sections layout, fix broken, clock & weather header, mobile friendly, dark glass), a health check (missing entities, custom cards that aren't installed), undo/redo, a YAML editor, **Save as a new dashboard**, building a new dashboard from a description, and the last 25 versions kept for every dashboard you save.
- **File Reader is now built in** as the **Files** section, with the same MQTT topics, sensors and entity IDs, plus AI help (summarize, ask, write, make an automation). Files from File Reader's private folder are copied from its newest backup on first start. New options: `files_path`, `files_scan_interval`, `files_api_token` and optional `mqtt_*`. After updating, uninstall the File Reader add-on.
- **New menu.** Sections are grouped: **Build** (Automations & more, Dashboards, Cards), **Voice & facts** (Announcements, Facts), **Files** and **Backup**. It remembers the last page in each group.
- New icon and logo, because it's a lot more than AI now.
- Needs MQTT (the Mosquitto add-on) for Files sensors and Supervisor access to find it. Restart once after updating.

## 2.19.2 - 2026-11-17

- **Easier to read over wallpapers.** When the page shows a wallpaper (your theme's, the shared one from Photo Hub, or your own), it now checks how bright the picture is and lays down just enough of a tint for the text to stay readable: bright wallpapers get more, dark ones barely any. Text also gets a soft shadow.

## 2.19.1 - 2026-11-17

- Uses the shared **add-on wallpaper** you pick in Photo Hub (new *Add-on wallpaper* tab). This add-on's own Wallpaper option still wins when set.

## 2.19.0 - 2026-11-16

- **Pick the web UI wallpaper.** New **Wallpaper** option on the Configuration tab. Leave it empty to use your Home Assistant theme's wallpaper, enter `none` for no wallpaper, or point it at your own image: drop it in `/config/www` and enter the file name (e.g. `wallpaper.jpg`), `/local/wallpaper.jpg`, or a full `https://` link.

## 2.18.0 - 2026-11-16

- **Follows your Home Assistant theme.** The web UI now uses the colors of whatever theme Home Assistant is showing, light or dark, and changes live when you switch. Themes with a dashboard wallpaper and frosted-glass cards (like Apple / Liquid Glass themes) carry over too: wallpaper behind, see-through blurred cards, matching corners. Opened outside Home Assistant it keeps its own look.

## 2.17.1

- Removed personal names, places and home-specific entity IDs from the defaults, examples and docs, so new installs start clean.

## 2.17.0 - 2026-11-15

- **Convert what's already here.** Facts and announcements you imported before converting existed (the "kept exactly as you wrote it" step editor) now have a **Convert to the normal form** button at the top of the editor. It runs the same converter as a new import: data sources, format and rules, fields, random picks, the file, speakers and the schedule are filled in, and your AI Task splits the prompt. The id stays the same, so pushing updates the same automation or script in Home Assistant (a copy of an automation it replaces is saved first). **Use my original instead** goes back until you push
- Announcements' old **Switch to the form tools** now uses the full converter too, and falls back to the old way if your AI Task can't help
- **Facts can run at a time of day.** **When it runs** has **And at this time every day**, so converted facts keep a daily time trigger (like Daily Birthdays at 6:00) instead of dropping it

## 2.16.1 - 2026-11-15

- **Back up from Home Assistant.** The add-on now listens on stdin, so the `hassio.addon_stdin` action with `input: backup` makes a backup right away. One script can back up every add-on at once (see the repository README, "Back up all add-ons with one action")

## 2.16.0 - 2026-11-15

- **Importing converts into the form.** **Import my script or automation** on Announcements and Facts now turns a hand-made script or automation into a normal announcement or fact you edit with the form, instead of raw YAML. Data the prompt reads becomes data sources (added to Settings, reusing ones you already have), speakers, Alexa and phones become outputs, volume, pause, card switch and MQTT file are filled in, and triggers and "is home" conditions become the schedule. Your AI Task splits the prompt into the instructions and the voice (per personality too), and for facts fills in the format and rules. Random lists become Random picks and the last-fact sensor becomes Avoid the last fact
- What couldn't be converted is listed in the editor. **Use my original instead** goes back to the YAML exactly as written, and **Keep it exactly as written** is still a choice in the import box
- An automation that only runs a script is read through to the script. When the converted announcement takes over its schedule, pushing turns the old automation off (a copy is backed up) so it doesn't run twice. A converted fact automation keeps its id and is replaced in place, with a backup

## 2.15.0 - 2026-11-15

- **Announcements can answer in JSON fields, like a Facts data list.** In **Save to a file and show it on a card**, pick **Separate fields (JSON)**. Set up the fields (name, what the AI writes there, and whether it is the card's title, text or small bottom line) and pick **Announce this field**: that one is spoken, the others are saved for the card. **Use the birthday example** sets up `name` as the title, `message` as the spoken text and `detail` at the bottom
- The script reads the answer safely (code fences stripped). If it is not usable JSON nothing is spoken or saved. **Test, text only** shows each field. The card the editor writes now has a title, the text and a bottom line, and still shows an older plain-text file
- The file name is now fixed when you first save, so renaming an announcement or fact keeps the same file and sensor
- **The tabs work together.** Cards has **Start from something made here**: pick an announcement or fact and its sensor, switch and file layout are filled in and told to the AI. Announcements and Facts have a **Design a custom card in Cards** button that does the same. A saved card notices when its announcement or fact changed and offers to update. The Builder's AI knows your announcements and facts, so you can ask it to run one. Saving, pushing or renaming in one tab refreshes the others
- **Rename from the web UI, kept in step with Home Assistant.** **Rename** on saved announcements, facts and cards, and in Build -> Made so far for scripts, automations, scenes, helpers and template sensors. It changes the name in Home Assistant (and the schedule automation) and in the add-on together. Rename something in Home Assistant and the add-on picks it up when you open the list. Ids never change, so nothing that calls them breaks
- Scripts whose entity id you changed in Home Assistant are still found (the add-on looks them up in the entity registry)

## 2.14.0 - 2026-11-15

- **Facts now have a card preview, like the Cards tab.** The **Dashboard card** section in the fact editor has a new **Preview with live data** button. Home Assistant renders the card's template with your real entities and shows it right there, so you can see the text card or rotating list before you paste it into a Manual card
- The preview ignores the show / hide switch, so you always see the card. It reads the sensor you picked, so if it looks empty, push the fact and run it once first
- **Announcements can now save their text to a file and make a card for it (optional).** New **Save the text to a file** section in the announcement editor. Turn it on and the script also publishes what it says over MQTT (same topic prefix as Facts, file name and sensor are yours to change). The editor then writes a glass-style dashboard card for that file, with **Copy card YAML** and **Preview it**. If you picked a show / hide switch in the Dashboard card section, the copied card is wrapped in it
- It is off by default. Existing announcements are unchanged until you turn it on and push. Tests without sound never write the file, and scripts you imported as your own are left exactly as written

## 2.13.0 - 2026-11-14

- **Announcements can now run on their own, the same way Facts can.** New **Run it automatically** section in the announcement editor: run every N minutes or hours, at a time of day, and/or when an entity (or one of its attributes) changes, and only when someone is home. Pushing makes a Home Assistant automation (`<script id>_auto`) that calls the announcement's script. The script itself is unchanged, so automations of your own that call it keep working
- Works for announcements built with the form and for ones you imported as your own script. A **Show schedule YAML** box beside the script shows exactly what will be pushed
- If the announcement is still talking when the next trigger arrives, that trigger is skipped instead of cutting it off
- Turning the schedule off and pushing removes the automation, but only one this add-on made. Deleting an announcement removes its schedule too. **Update all in Home Assistant** pushes schedules as well
- Each saved announcement shows whether its schedule is on, off in Home Assistant, or not pushed yet. **Duplicate** copies the schedule settings with the schedule switched off, so you don't get two copies firing at once
- "Only when someone is home" can start from the default list you set in Facts -> Settings
- Existing announcements have no schedule until you turn one on and push

## 2.12.0 - 2026-11-13

- **Announcements can now turn a dashboard card on and off.** New **Dashboard card** section in the announcement editor: pick an `input_boolean` (or press **Create a switch for me**) and the script turns it on when the announcement starts talking, then off when it finishes. Choose to turn it on right away (before the AI writes) instead, keep the card up for some extra seconds, or leave it on afterwards. Test runs without sound never flip the switch
- Importing a hand-written script (like a New Music Friday one) and switching to the form tools now picks up the card switch: an `input_boolean` it turns on that isn't your talking flag is filled in for you
- **New Cards tab, beside Facts: an AI dashboard card creator.** Describe a card in plain English, pick the entities it reads (the AI sees their live attributes), and get Lovelace YAML in your glass style. Optional show / hide switch wrapper, **Revise with AI**, hand-editing with **Check my edits**, and **Preview with live data**, where Home Assistant renders the template so errors show before you paste. Flags missing entities and says which HACS cards it needs. Copy into a Manual card
- Saved cards are included in Backup and restored with Import (older backups leave your cards alone)
- Push your announcements again to use the new switch steps. Existing scripts are unchanged until you do

## 2.11.1 - 2026-11-12

- **No more "it was written in configuration.yaml so I can't edit it" error.** The Personality dropdown now fixes itself. If the dropdown you picked is written in `configuration.yaml` (or was deleted), the add-on makes its own editable dropdown (`input_select.ai_builder_personality`) through Home Assistant, switches your settings to it and keeps its options matched from then on. If that one already exists it is reused instead of making a copy
- After it switches, push your announcements again so their scripts use the new dropdown, and point any dashboard card that used the old one at the new one

## 2.11.0 - 2026-11-12

- **Personalities are now a list you control.** In Announcements -> Settings -> Personalities you can add your own, edit the wording of any of them, and remove the ones you don't want. Hype, Roast and Sweetie Pie are still there to start with, and any wording you had already changed is kept
- **New "Default" personality with no special voice.** It is always first in the list, can't be removed or renamed (you can still edit its wording), and is what new announcements start with
- **The Home Assistant dropdown is made and kept up to date for you.** Press **Create the dropdown for me** and the add-on makes an `input_select` with your personalities and picks it. After that, saving settings keeps its options matched to your list. Only dropdowns made in Settings -> Helpers can be edited this way. One written in `configuration.yaml` shows you the options to type in by hand
- Generated scripts now have a fallback: if the dropdown is ever on something the script doesn't know (a renamed or removed personality), it uses Default instead of saying nothing
- A saved announcement that used a personality you later removed opens on Default instead of breaking
- Push your announcements again after changing the list. Each script carries its own copy of the personalities

## 2.10.3 - 2026-11-07

- **Scrolling is now a checkbox, not a style.** Style is back to Text or Rotating list, with **Scroll when it doesn't fit the box** underneath. On a rotating list, each item still fades in and out, and an item taller than the card scrolls while it is showing. On a text card, long text scrolls instead of shrinking. A "characters that fit on one line" setting tunes when it kicks in
- The separate Scrolling style from 2.10.2 is removed; a card saved with it becomes a rotating list with scrolling on. The show / hide switch is unchanged

## 2.10.2 - 2026-11-07

- **Scrolling dashboard card.** A new card style that scrolls a long list (or plain text) upward, like a news roundup. It uses the same field picker as the rotating list (title, text, small), plus scroll speed, card height and item height. It only scrolls when the content is taller than the card
- **Show / hide switch for any card.** Pick an `input_boolean` and the card (text, rotating or scrolling) is wrapped in a conditional card so it only shows while that switch is on. Works with Copy card and Copy all cards

## 2.10.1 - 2026-11-07

- **Rotating list dashboard card: pick what it shows.** Each field of your items can be shown as a Title (bold), Text, Small (dim) or not at all, with seconds per item and card height. It starts from the fact's own fields (for example name and info) instead of the old birthdays-only layout
- Fixed the list card reading nothing when the list was named `items` (it clashed with a built-in name). It now reads the list by key and survives a bad file

## 2.10.0 - 2026-11-07

- **Facts are now ONE automation, not a script plus an automation.** A new fact is pushed as a single Home Assistant automation: its triggers (every N minutes or hours, when an entity changes, only when someone is home), then the steps that ask the AI and publish to MQTT. No script is created. With no schedule it has no triggers, and **Run now** starts it
- **New format: A data list (JSON).** For lists like notable birthdays. Name the list (for example `birthdays`), say how many items, and add the fields each item has (text, number or yes / no). The automation reads the AI's JSON safely (code fences are stripped, a bad answer publishes nothing), drops items that fail an optional **Only keep items where** test, sorts them, trims to your count and publishes `{"birthdays": [...]}`
- New presets **Daily birthdays (JSON list)** and **Blank list (JSON)**. The Helper can also suggest the JSON format and its fields
- **Test** shows how many items came back and the JSON that would be published
- Older facts made as a script plus a schedule keep working. Open one and tap **Switch to a single automation**, then push: the old script and its `_auto` schedule are removed (only ones this add-on made)
- Deleting a single-automation fact removes its automation from Home Assistant (only if this add-on made it). Pushing over an automation this add-on made no longer saves a backup copy each time
- Announcements are unchanged

## 2.9.0 - 2026-11-07

- **Edit imported automations and scripts with fields, no YAML needed.** An imported automation now opens as cards: Settings, When it runs (every so often, at a time, when something changes and more), Only if, and What it does. The steps have their own fields: Ask the AI (task name, AI entity, instructions, answer name), Save to a file (path and what to save, with a Use my folder button) and Set variables. Add, remove and reorder anything. Imported scripts get the same editor
- Anything without a field (for example `to: null` on a trigger, or an `if` step) stays in a **More settings** YAML box on that item, so nothing is lost
- A **Full YAML (advanced)** box stays below, and the fields and the YAML always match. Editing with the fields tidies the YAML layout, and what it does stays the same
- **Copy dashboard card.** Every fact has a Dashboard card section and a **Copy card** button in the list, and **Copy all cards** makes one vertical stack. It writes the glass-style card (title from the first `#` line, font size by length) for the sensor that reads the fact's file. A Rotating list style fades through a JSON list, like birthdays. The sensor defaults to `sensor.read_<file name>` and you can change it
- Ships its own copy of js-yaml (MIT licence) so the fields work without internet

## 2.8.0 - 2026-11-07

- **Import a whole automation as a fact.** Import my script now also takes an automation that does everything itself (asks the AI, then saves the result), like a daily birthdays automation. Paste the YAML (a single automation, a `- id:` item from `automations.yaml`, or one under `automation:`), or leave the box empty and pick one from the **Automation** dropdown. It is kept exactly as written and you edit the YAML in the editor
- If a pasted automation has the same name as one already in Home Assistant, it takes that one over, so pushing updates it instead of making a duplicate. A copy of the old one is saved first
- **Choose where the text file goes.** The editor lists every `topic:` in your automation as a field you can change, with a **Use my folder** button
- **New add-on option: Facts file path** (Configuration tab). Sets the MQTT folder for all facts, for example `file_reader/overwrite/`. When set, it wins over Facts > Settings, which then shows it as locked. Blank keeps the old behavior
- Automation-only facts have **Run now** (triggers the automation, skipping its conditions) and show whether the automation is on. Deleting one only forgets it here and never deletes it from Home Assistant

## 2.7.0 - 2026-11-07

- **Facts can keep your own automations.** Each fact now has a **Your own automation** card. Load an automation you already have from a dropdown (or paste YAML) and it is kept exactly as written and pushed with the fact's script. It works for generated facts and for imported scripts
- **Import my script** has a new **Automation that runs it** dropdown, so a script and its automation come in together
- Pushing over an automation that already exists saves a copy of the old one first, in `/data/automation_backups` inside the add-on
- Your own automations are never deleted by this add-on. Only the generated `<script id>_auto` schedule is removed when you turn the schedule off
- Library cards show whether your automation is in Home Assistant and on or off. Automations defined only in YAML files (no UI id) cannot be loaded, because Home Assistant cannot edit them from here

## 2.6.0 - 2026-11-07

- **New Facts tab**, next to Announcements. Make AI-written facts that are saved to a text file over MQTT (default topic prefix `file_reader/overwrite/`), such as a random trivia fact, a dark history fact, a music fact about an artist, or a fact about a city
- Same workflow as Announcements: **My facts** library (Edit, Run now, Duplicate, Delete, Update all), an editor with a test panel, a Helper tab that writes the instructions and random lists for you, Settings, and Import my script
- **Random lists** (topic, angle, genre, decade, anything you name) are picked on every run and told to the AI, with an optional random seed. Formats: just the fact, a title and the fact (`Title ||| fact`, split by the script), or a short list. Optional heading above the fact
- Rules you can switch on or off: real and verifiable, go obscure, keep the household out, don't repeat the last fact (reads your file sensor)
- **Optional schedule**: every N minutes or hours, and/or when an entity or attribute changes, only when someone is home. It is a separate automation (`<script id>_auto`) that this add-on creates, updates and removes
- Facts share the AI Task and data sources with Announcements, and are included in Backup and Restore
- Shared data-source code moved into `sources.js`; Announcements behaves the same

## 2.5.0 - 2026-11-06

- **Import your own script.** On **My announcements**, tap **Import my script** and paste any Home Assistant script (YAML). It works with just the script, the script with its id on top (as in `scripts.yaml`), or only the list of steps. You can also load a script that already exists in Home Assistant from a dropdown
- Imported scripts are kept **exactly as you wrote them** and get their own editor with the YAML, a name field (it keeps the `alias:` line in step), **Check YAML**, Save, **Save and push**, Run saved script and Copy YAML. They also work with Duplicate, Delete, Update all and Backup
- Type the id of a script you already have to **take it over**: pushing replaces it and automations that call it keep working
- **Switch to the form tools** reads an imported script into the form (instructions, speakers, volume, personalities) so you can use the helper and the test panel. Your own prompt is kept word for word. Anything the form does not cover is dropped when you push, so leave without saving to keep the original

## 2.4.0 - 2026-11-06

- **Announcements are now a library.** Every announcement you make is saved inside the add-on (not in the Configuration tab, which is for options like paths and entities) and listed under **My announcements** with status, Edit, Run now, Duplicate and Delete
- Edit any announcement and push it again. The script id stays the same, so automations that call it keep working. **Save** keeps changes here only, **Save and push** updates Home Assistant
- Scripts this tool made before this version show under **Made earlier, in Home Assistant**. Open one and the form is rebuilt from the script
- **Update all in Home Assistant** re-pushes every announcement with your current Settings (for example after you change the speaker)
- Setups saved in your browser can be moved into the library with one tap
- Saved announcements are included in Backup and Restore
- Web UI redesigned: one look across Build, Announcements and Backup (light and dark), an editor with four clear steps and a test panel beside it, Settings grouped into cards with a save bar, and consistent buttons, status pills and messages
- Delete buttons now need a second tap, and a delete from Announcements can also remove the script in Home Assistant (only scripts made by this add-on)

## 2.2.1 - 2026-11-06

- Fix: updating from 2.1.1 failed with "unauthorized" because Home Assistant tried to download a prebuilt image that is not available. The add-on now builds on your Home Assistant instead, like SVG Maker

## 2.2.0 - 2026-11-05

- **SVG Maker is now its own add-on** (`svg_maker`) and its tab and `svg_*` options are removed here. Photo-to-SVG conversion crashed the tracer inside this add-on, so it now runs on its own Debian-based image
- This add-on no longer installs Pillow or vtracer, so it builds faster and is smaller
- Everything else (Build, Announcements, Backup) is unchanged

## 2.1.1 - 2026-11-03

- Fix: converting a photo to SVG could crash the whole add-on (the panel then showed 503 Bad Gateway). Tracing now runs in a separate process, so a crash only fails that one conversion and shows a clear error

## 2.1.0 - 2026-11-03

The add-on is now **Creator & AI Builder** (same slug, so upgrading in place keeps everything).

- New **SVG Maker** tab with everything from SVG Maker 1.4.0: crop editor (drag, pinch, zoom; circle, rounded, square, full), auto-crop suggestion, auto-enhance, color or black and white tracing, detail slider, Save locally / Download / Both, icon-friendly names, black and white icons that follow Home Assistant colors, unique clip ids, temp-folder auto-save with optional auto-delete, name-conflict handling and HA `/local/` URLs
- SVG Maker options are now `svg_*` options (`svg_output_path`, `svg_temp_path`, `svg_auto_delete_temp`, `svg_auto_delete_after_days`, `svg_filename_style`, `svg_on_name_conflict`, `svg_default_mode`, `svg_default_detail`, `svg_path_style`, `svg_max_image_dimension`, `svg_max_upload_mb`, `svg_icon_names`, `svg_bw_follow_theme`, `svg_crop_editor`, `svg_auto_crop`, `svg_crop_shape`, `svg_crop_padding`, `svg_output_size`, `svg_auto_enhance`) with the same defaults. Copy over any you changed in the old add-on
- New **Backup** tab: save a backup to, and import a backup from, the new `backup_path` option (a folder or a single `.json` file). Imports save a safety copy first. New `backup_keep` option
- New `log_level` option (from SVG Maker) now applies to the whole add-on
- The add-on now maps `/share`, `/media`, `/backup`, `/ssl` and its own config folder as well, so SVG and backup paths can point there
- Option names and descriptions now show in the Configuration tab (new `translations/en.yaml`)
- Tab bar scrolls sideways on narrow screens

## 2.0.0 - 2026-11-03

AI Builder and Announcement Maker are now one add-on.

- New **Announcements** section with everything from Announcement Maker 0.4.0: info sources, personalities, TTS / Alexa / phone output, test before saving, helper tab, settings with entity pickers, export/import
- New Build / Announcements switch at the top of the panel; each page stays loaded while you switch
- One shared AI task entity, one Home Assistant connection, one sidebar entry
- Pushed announcements show in "Made so far"
- New options `ha_token`, `ha_url` and `helper_ai_task_entity` (all optional, from Announcement Maker)
- Only the Home Assistant ingress gateway can reach the web server (Builder previously accepted any caller on the add-on network)
- Same slug (`ai_builder`), so upgrading in place keeps your template entities and history. Announcement Maker settings do not carry over; use Export in the old add-on and Import here

## 1.1.1 - 2026-11-01

- Fix: generated add-ons failed to build on aarch64 ("no match for platform in manifest") because the AI used an amd64 base image
- The AI is now told what works on this system (base image, run.sh, config.yaml rules, valid folder maps, template and code gotchas)
- Add-ons are auto-repaired before creation, with each fix shown; stricter config.yaml checks
- Fix: the add-on's own config used an invalid map name; it is now `all_addon_configs`

## 1.1.0 - 2026-11-01

- New types: scenes, AppDaemon apps, pyscripts, blueprints and full add-ons
- Edit existing scenes, AppDaemon `.py` files, pyscript files and local add-ons
- Python syntax checks and add-on `config.yaml` checks before anything is written; warns about the missing `init: false` crash
- Existing files are never overwritten without confirmation, and overwritten files are backed up to `/data/backups`
- New `appdaemon_apps_dir` option
- The add-on now maps `/addon_configs` and `/addons`

## 1.0.2 - 2026-10-20

- New `template_file` option: choose where template sensors are written (default stays `ai_builder/package.yaml`)
- Setup banner now recognizes `!include_dir_named`-style folder includes and shows your configured path

## 1.0.1 - 2026-10-20

- Fix: add-on failed to start with "s6-overlay-suexec: fatal: can only run as pid 1" (set `init: false`)

## 1.0.0 - 2026-10-20

First release.

- Sidebar web UI: describe what you want, review it, create it
- Builds automations, scripts, template sensors and binary sensors, and helpers
- Multiple items from a single request, with a "Create everything" button
- Edit existing automations, scripts, and the template entities it manages
- Live preview of template sensor values
- Flags entity IDs that don't exist in your Home Assistant
- Revise box and "Ask AI to fix it" after a failed create
- "Made so far" tab with history and template entity deletion
- Options for the AI task entity and request timeout
