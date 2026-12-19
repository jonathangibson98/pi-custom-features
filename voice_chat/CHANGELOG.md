# Changelog

## 2.6.1 - 2026-12-18

- **The page no longer scrolls sideways on a phone.** Only up and down now.

## 2.6.0 - 2026-11-17

- **Better on phones** (built around the Home Assistant iPhone app): text fields no longer make iOS zoom in, buttons and switches are finger-sized, rows of tabs swipe sideways instead of getting cut off, and wide content or long error text no longer pushes the page sideways.
- **Phone header**: the title, AI and speaker pickers sit on their own rows, and the History, Live info and New chat buttons are one swipeable row, instead of everything squeezed into a corner.

## 2.5.2 - 2026-11-17

- **Easier to read over wallpapers.** When the page shows a wallpaper (your theme's, the shared one from Photo Hub, or your own), it now checks how bright the picture is and lays down just enough of a tint for the text to stay readable: bright wallpapers get more, dark ones barely any. Text also gets a soft shadow.

## 2.5.1 - 2026-11-17

- Uses the shared **add-on wallpaper** you pick in Photo Hub (new *Add-on wallpaper* tab). This add-on's own Wallpaper option still wins when set.

## 2.5.0 - 2026-11-16

- **Pick the web UI wallpaper.** New **Wallpaper** option on the Configuration tab. Leave it empty to use your Home Assistant theme's wallpaper, enter `none` for no wallpaper, or point it at your own image: drop it in `/config/www` and enter the file name (e.g. `wallpaper.jpg`), `/local/wallpaper.jpg`, or a full `https://` link.

## 2.4.0 - 2026-11-16

- **Follows your Home Assistant theme.** The web UI now uses the colors of whatever theme Home Assistant is showing, light or dark, and changes live when you switch. Themes with a dashboard wallpaper and frosted-glass cards (like Apple / Liquid Glass themes) carry over too: wallpaper behind, see-through blurred cards, matching corners. Opened outside Home Assistant it keeps its own look.

## 2.3.2

- Removed personal names, places and home-specific entity IDs from the defaults, examples and docs, so new installs start clean.

## 2.3.1

- **Back up from Home Assistant.** The add-on now listens on stdin, so the `hassio.addon_stdin` action with `input: backup` makes a backup right away. One script can back up every add-on at once (see the repository README, "Back up all add-ons with one action")

## 2.3.0

- **Backups.** New **Backups** page (link at the top, next to History) to back up now, download, restore, or restore from an uploaded file. Backups go to `backup_path` (a folder, or one `.zip` file) automatically on the `backup_every` schedule, and the newest `backup_keep` are kept
- A backup holds your live info entities and chat history (the self-signed certificate is left out, a new one is made), plus the Configuration tab settings. Restoring saves a safety copy first, puts the settings back and restarts the add-on to put the data back
- The add-on now has Supervisor access (`hassio_api`, to restore its settings and restart itself) and `/share` access for the backup folder

## 2.2.1

- Fix: the standalone Docker setup now ships the `.env.example` that the docs and `docker-compose.yml` tell you to copy. Without it `docker compose up` failed on the missing `.env`.
- `docker-compose.yml` now names the prebuilt image (`ghcr.io/jonathangibson98/voice-chat`) published by the GitHub workflow.
- The add-on Dockerfile has a default base image, so it also builds outside the Supervisor.
- Health check uses the exec form, which the Dockerfile linter requires.

## 2.2.0

- **Live info.** New **Live info** button on the page. Search for any Home Assistant entity (for example `sensor.everybodys_locations`), give it a name, optionally pick which attributes to send, and save. The AI reads their current values fresh from Home Assistant, so it knows where everyone is right now.
- Live values go along with your message only when they changed since the AI last saw them, and always with the first message of a conversation. Nothing is repeated every turn, and none of it shows up in the chat or the saved history.
- **Preview** button shows exactly what the AI is being sent.
- The list is saved in `/data/live_entities.json` and starts with `sensor.everybodys_locations`.
- The page switch is now "Give the AI my household & live info" and turns off both.

## 2.1.0

- **The AI now knows your household.** Voice Chat reads your combined info sensor (`sensor.combined_info`) and gives it to the AI with the first message of every conversation, so when you say "Chris", "Guapo" or "Sam's sister" it knows who you mean. It is sent again automatically if Home Assistant forgets the conversation after a few quiet minutes. The background never shows up in the chat or the saved history.
- New options: `context_enabled`, `context_entity`, `context_attributes`, `context_skip_agents`, `context_max_chars`, `speaker_name`.
- "AI knows my household info" switch on the page (remembered per browser). Hidden for the built-in Home Assistant agent, which only matches fixed sentences.
- A banner appears if `context_entity` doesn't exist.

## 2.0.0

- **Standalone Docker version.** `docker-compose.yml` + `Dockerfile.standalone` run Voice Chat anywhere, against any Home Assistant, using a long-lived access token. Settings come from `VC_*` environment variables. A password is always required (one is generated if you don't set it).
- **"This device" playback.** Replies can play in the phone or PC browser itself, no media player needed.
- **Several speakers at once.** Tick as many media players as you like (plus this device); they all speak together.
- **Pick the AI on the page.** A menu lists every conversation agent in Home Assistant; your choice is remembered.
- **Wake word.** Optional phrase (for example "hey jarvis") so hands-free mode ignores room chatter. After a reply you can keep talking for 20 seconds without repeating it.
- **Stop phrases.** Say "stop listening", "goodbye", "never mind" or "cancel" to end the hands-free session.
- **Chat history.** Past chats are saved; reopen, export as Markdown, or delete them from the History button. Opening one continues the same conversation.
- **Sound cues** for listening, sent, wake word, and errors.
- **Quiet-spell timeout** ends a forgotten hands-free session by itself.
- **Microphone sensitivity** low / normal / high.
- Space bar toggles the mic on desktop, Escape ends the session.
- `media_player` is now optional when browser playback is on.

## 1.2.0

- Type to the AI as well as talk: a message box under the chat. Replies to typed messages are spoken on the chosen speaker by default; untick "Speak replies to typed messages" to read them silently. Typing and talking share the same conversation.

## 1.1.0

- Speaker picker on the page: switch between any of your media players (Google, Sonos, Alexa and others) without touching the add-on configuration. Your choice is remembered per browser; the `media_player` option is the default.

## 1.0.0

- First release.
- Hands-free voice conversation with any Home Assistant conversation agent.
- Replies are spoken on the media player chosen in the add-on configuration.
- Speech-to-text through a Home Assistant STT entity, or the browser's built-in recognition when none is set.
- Automatic silence detection, with push-to-talk style single turns when `hands_free` is off.
- Tap the orb to send early, cancel, or stop the speaker; New chat resets the conversation.
- Optional direct HTTPS page (port 8443, password protected, self-signed certificate generated if none is in `/ssl`).
- Config check: wrong or missing entity IDs are listed in the page and the add-on log, with the IDs that do exist.
