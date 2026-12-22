<!-- docs:header (generated, edit .github/docsgen) -->
# Calendar Plus

![Version](https://img.shields.io/badge/dynamic/yaml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjonathangibson98%2Fpi-custom-features%2Fmain%2Fcalendar_plus%2Fconfig.yaml&query=%24.version&label=version&color=41BDF5&logo=homeassistant) ![Architectures](https://img.shields.io/badge/arch-aarch64%20%7C%20amd64-informational) ![Sidebar](https://img.shields.io/badge/sidebar-ingress-success) ![Prebuilt image](https://img.shields.io/badge/image-GHCR-2ea44f?logo=docker)

> Add calendar links (ICS or CalDAV) as real calendars, and add extra info like how old someone is turning on their birthday.

## At a glance

| | |
|---|---|
| Version | `0.2.0` |
| Slug | `calendar_plus` |
| Architectures | `aarch64`, `amd64` |
| Opens from | the sidebar (**Calendar Plus**, ingress) |
| Extra ports | none |
| Folders it can reach | `homeassistant_config` |
| API access | Home Assistant API |
| MQTT | not used |
| Takes commands via `hassio.addon_stdin` | no |
| Install | prebuilt image from GHCR |

**You'll need:**

- A calendar in Home Assistant (Google Calendar, Local Calendar, Birthdays, any)

## Contents

- [Adding a calendar link](#adding-a-calendar-link)
- [Using it](#using-it)
- [What the sensor gives you](#what-the-sensor-gives-you)
- [Where the age comes from](#where-the-age-comes-from)
- [Troubleshooting](#troubleshooting)
- [Privacy](#privacy)
- [Configuration reference](#configuration-reference)
- [Help and feedback](#help-and-feedback)
<!-- /docs:header -->

## Adding a calendar link

Calendar Plus includes the Live Calendar integration, so you don't need to install anything else.

1. Open **Calendar Plus** and tap **＋ Add a calendar link**.
2. Choose **A calendar link** and paste the `.ics` or `webcal://` address, or choose **A CalDAV server** (iCloud, Nextcloud, Fastmail and similar) and enter the server, username and app password. A server with several calendars asks which one.
3. Pick what kind of calendar it is (birthday, anniversary or plain) and tap **Add calendar**.

It shows up as a real `calendar.*` entity: it works in the Calendar panel, with `calendar.get_events` and with calendar triggers, and it checks for changes every 30 seconds (change it under **Settings** on the link). The same card shows a **push URL** you can call when your calendar changes so Home Assistant refreshes right away. Treat it like a password.

**First time only:** the add-on copies the integration into your Home Assistant config folder (`custom_components/live_calendar`), and Home Assistant has to restart once to load it. The page shows a **Restart Home Assistant** button when that is needed.

**Already using Live Calendar from HACS?** Calendar Plus won't touch a copy it didn't install. To switch: uninstall Live Calendar in HACS (your linked calendars stay), restart Home Assistant, then restart this add-on. It installs its own copy and your calendars come back on their own.

## Using it

1. Open **Calendar Plus** from the sidebar. Every calendar in Home Assistant is listed.
2. Turn on the ones you want and pick what kind each is: **Birthday**, **Anniversary** or **Just add days until and a sentence**.
3. For a birthday calendar, tap the names that show up and type each person's birth year (`1995`) or full birth date (`1995-06-14`). Tap **Save**.

**Sensors.** Each calendar you turn on gets a sensor (`sensor.calendar_plus_<name>`) with the extras, and the calendar itself is left alone (you can switch a linked calendar to put the extras inside its event titles instead). If MQTT is set up in Home Assistant, all the sensors sit under one **Calendar Plus** device.

**Pick where each calendar shows up.** Each calendar you turn on has a "Where does it show up?" choice: its own sensor and All events (the default), its own sensor only, or only in All events.

**One sensor for everything.** `sensor.calendar_plus_all_events` lists the upcoming events of every calendar you turned on, in its `events` attribute: your extras where you set them (like `Gabi's Birthday (turns 5)`) and plain calendar data for the rest. How many days ahead is the add-on option `combined_days` (30 by default). Example:

```
{% for e in state_attr('sensor.calendar_plus_all_events', 'events') or [] %}- {{ e.summary }}: {{ e.start }}
{% else %}(no events)
{% endfor %}
```

**Calendars from other integrations** (Holidays, Google, Local Calendar and so on) can't be changed from outside, so pick one under **Add a calendar that's already in Home Assistant** and Calendar Plus makes a **copy** of it, like `calendar.our_anniversary_plus`, with the extras inside. It then asks if you want to hide the original (deleting it would empty the copy). Older setups used a sensor named `sensor.calendar_plus_<calendar name>`, for example `sensor.calendar_plus_birthdays`. It updates every few minutes and again whenever you save here. It comes back by itself after Home Assistant restarts.

## What you get

The attributes below are on the calendar entity (linked calendars) or on the sensor (other calendars). A sensor's state is a sentence about the next event, like `Sam turns 36 on Monday`. The attributes hold the pieces:

| Attribute | Example |
|---|---|
| `message` | `Sam's Birthday` |
| `person` | `Sam` |
| `turning_age` | `36` (birthday calendars) |
| `current_age` | `35` before the birthday, `36` on the day |
| `years` | years since the start year (anniversary calendars) |
| `days_until` | `3` (`0` is today) |
| `next_date` | `2026-12-21` |
| `text` | `Sam turns 36 on Monday` |
| `today_text` | everything happening today, in one line |
| `today_count` | how many events are today |
| `upcoming` | a list of the next events, each with the same fields |
| `missing_years` | people whose birth year you haven't added yet |

Use it in a template, for example `{{ state_attr('sensor.calendar_plus_birthdays', 'turning_age') }}`, or on a card with `{{ states('sensor.calendar_plus_birthdays') }}`.

## Where the age comes from

In this order: the birth year or date you saved for that name, then a year in the event itself (`Sam (1990)`), then an age in the event (`turns 30`, `30th Birthday`). Names are matched without caring about capital letters, and extra words like `'s Birthday` are ignored. If no year is found, the sensor still works and lists the name under `missing_years`.

## Troubleshooting

- **No calendars listed:** add a calendar integration in Home Assistant first.
- **The age is missing:** add the person's birth year in the add-on, or check the name matches the event (see the **Coming up** list on the add-on page, which shows exactly what it reads).
- **Sensor not showing:** turn the calendar on in the add-on, then check the **Log** tab.

## Privacy

Names and birth years are saved in the add-on's own data folder. Calendar links and passwords are stored by Home Assistant itself, like any other integration. The add-on only writes to your config folder to install the Live Calendar files (`custom_components/live_calendar`).

<!-- docs:config (generated from config.yaml) -->
## Configuration reference

Every option on the add-on's **Configuration** tab, with its default. Change them there, then restart the add-on.

| Option | Default | Type | What it does |
|---|---|---|---|
| `lookahead_days` | `365` | whole number (30–730) | **Look ahead (days).** How far into the future to look for events. A year catches every birthday. |
| `upcoming_count` | `10` | whole number (1–50) | **Upcoming events to list.** How many events each sensor lists in its "upcoming" attribute. |
| `refresh_minutes` | `5` | whole number (1–60) | **Refresh every (minutes).** How often the sensors are updated. They also update when you change something here. |
<!-- /docs:config -->

<!-- docs:footer (generated) -->
## Help and feedback

- **Logs:** the add-on's **Log** tab shows what it's doing and most errors in plain words.
- **Changes:** see the [changelog](CHANGELOG.md) (also on the add-on's **Changelog** tab).
- **Problems or ideas:** [open an issue](https://github.com/jonathangibson98/pi-custom-features/issues) and include the add-on version and the log.
- **Pages follow your theme:** every page in this repository picks up your Home Assistant theme and wallpaper automatically.
- **On your phone:** the pages are built for the Home Assistant iPhone and Android apps. Turn on **Show in sidebar** to reach them from the app's menu.
<!-- /docs:footer -->

## Backups

Calendar Plus saves a backup by itself whenever something changes: which calendars are on, the people and dates you added, the kind of each calendar, where each shows up, and the events of your Local Calendars (the ones you made here). They go in `/config/calendar_plus_backups` and the newest 10 are kept (option `backup_keep`). The **Backups** section at the bottom of the page can make one now, download one, restore one, or restore from a file you uploaded. Restoring saves what you have first, so you can undo it, and it never overwrites events that are already in a Local Calendar (if events were put back, restart Home Assistant once). Links to iCloud and other servers are not included, Home Assistant's own backup covers those.
