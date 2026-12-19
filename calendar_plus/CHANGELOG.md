# Changelog

## 0.2.0 - 2026-12-18

- **Add calendar links right in the add-on.** Paste an .ics or webcal link, or a CalDAV server, and it becomes a real Home Assistant calendar. This bundles the Live Calendar integration, so you no longer need it as a separate install. Checks for changes every 30 seconds, with a push URL for instant refresh.
- The add-on installs the integration into `custom_components/live_calendar` itself (Home Assistant needs one restart to load it, with a button for that). A copy installed from HACS is left alone.
- A new calendar link is switched on for extra info straight away, with the kind you pick.

## 0.1.0 - 2026-12-18

- First release. Turn on any Home Assistant calendar, choose Birthday, Anniversary or plain, and get a sensor with extra info like how old someone is turning.
