<img src="icon.png" alt="" width="96" align="right">

# Calendar Plus

![Version](https://img.shields.io/badge/dynamic/yaml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjonathangibson98%2Fpi-custom-features%2Fmain%2Fcalendar_plus%2Fconfig.yaml&query=%24.version&label=version&color=41BDF5&logo=homeassistant) ![Architectures](https://img.shields.io/badge/arch-aarch64%20%7C%20amd64-informational) ![Sidebar](https://img.shields.io/badge/sidebar-ingress-success) ![Prebuilt image](https://img.shields.io/badge/image-GHCR-2ea44f?logo=docker)

Add calendar links (ICS or CalDAV) as real calendars, and add extra info like how old someone is turning on their birthday.

## Features

- Paste a calendar link or CalDAV server and it becomes a real calendar, checked every 30 seconds (includes the Live Calendar integration)
- Or pick any calendar already in Home Assistant and turn it on
- Birthday calendars: add each person's birth year and the sensor says how old they are turning
- Anniversary calendars: counts the years
- Reads a year or an age written in the event too, like “Sam (1990)” or “30th Birthday”
- One sensor per calendar with the next event, a ready-made sentence, days until, and an upcoming list

## What you need

- Home Assistant OS or Supervised (add-ons need the Supervisor)
- A calendar in Home Assistant (Google Calendar, Local Calendar, Birthdays, any)

## Install

[![Add this repository to your Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fjonathangibson98%2Fpi-custom-features)

1. Click the button above, or go to **Settings → Add-ons → Add-on Store → ⋮ → Repositories** and add `https://github.com/jonathangibson98/pi-custom-features`.
2. Find **Calendar Plus** in the store and click **Install**.
3. Check the **Configuration** tab, then **Start**. Turn on **Show in sidebar** to open it from the sidebar.

## Documentation

- [Full documentation](DOCS.md), also on the add-on's **Documentation** tab
- [Changelog](CHANGELOG.md)
- [All add-ons in this repository](../README.md)
