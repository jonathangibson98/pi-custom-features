<img src="icon.png" alt="" width="96" align="right">

# Duty Hub

![Version](https://img.shields.io/badge/dynamic/yaml?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjonathangibson98%2Fpi-custom-features%2Fmain%2Fduty_hub%2Fconfig.yaml&query=%24.version&label=version&color=41BDF5&logo=homeassistant) ![Architectures](https://img.shields.io/badge/arch-aarch64%20%7C%20amd64-informational) ![Sidebar](https://img.shields.io/badge/sidebar-ingress-success) ![Prebuilt image](https://img.shields.io/badge/image-GHCR-2ea44f?logo=docker) ![MQTT](https://img.shields.io/badge/MQTT-optional-660066?logo=mqtt)

Everything you have to pay, collect or do, in one place: bills with due dates and repeats, money you owe, money people owe you, and anything else you want to keep on top of.

## Features

- **Bills** with a due date and a repeat (weekly, every 2 weeks, monthly, every 3 months, yearly or your own). Mark one paid and it moves to its next date. Skip a month without paying.
- **Money you owe and money owed to you**, per person, with partial payments and a progress bar. Add what is already paid, record each payment and it settles itself when it reaches the total.
- **Your bills calendar**: add any Home Assistant calendar and its events show up as bills. Set each bill's amount in Duty Hub (once per name), or put it in the title (`Electric $82.50`).
- **Other responsibilities** (renew a registration, change a filter) use the same dates and repeats. More kinds can be added later without changing the rest.
- **Daily reminder** to your phone through any notify service: what is overdue, due today and coming up.
- **Stuff to buy**: a shopping list split into needs and wants, each with an optional link and price, and its own sensor (`sensor.stuff_to_buy`).
- **One Home Assistant sensor** over MQTT (`sensor.duty_hub`): a short headline, with everything else in plain-words attributes (`summary`, `overdue`, `coming_up`, `you_owe`...) that an AI announcement can read as is.
- Built for a phone: big tap targets, bottom tabs, sheets for adding and paying.
- Backups page with scheduled backups, shared with the other add-ons here.

## What you need

- Home Assistant OS or Supervised (add-ons need the Supervisor)
- MQTT (Mosquitto add-on or your own broker) for the sensor; the app and reminders work without it
- A `notify` service for reminders, for example your phone's `notify.mobile_app_...`

## Install

[![Add this repository to your Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fjonathangibson98%2Fpi-custom-features)

1. Click the button above, or go to **Settings → Add-ons → Add-on Store → ⋮ → Repositories** and add `https://github.com/jonathangibson98/pi-custom-features`.
2. Find **Duty Hub** in the store and click **Install**.
3. **Start** it and turn on **Show in sidebar**.

## Documentation

- [Full documentation](DOCS.md), also on the add-on's **Documentation** tab
- [Changelog](CHANGELOG.md)
- [All add-ons in this repository](../README.md)
