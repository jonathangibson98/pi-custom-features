# Changelog

## 1.11.0 - 2026-12-28

- **No to-do lists needed.** The dashboard card now saves ticks and new items straight through Duty Hub, over MQTT. It reads a new sensor, `sensor.duty_hub_lists` (bills due, need, want), and sends ticks and additions to the add-on. The card switches over by itself when that sensor exists; set `source: todo` on a card to keep the old way.
- Settings: the to-do lists section is now marked optional, with a **Stop using to-do lists** button that turns the sync off. Duty Hub does not delete the lists in Home Assistant for you (Settings > Devices & services > Local To-do).
- Needs the MQTT broker, same as the other Duty Hub sensors.

## 1.10.1 - 2026-12-18

- **The page no longer scrolls sideways on a phone.** Only up and down now.

## 1.10.0 - 2026-12-16

- **Pick whose debt it is.** Money you add as I owe or Owed to me now has a **Who owes** / **Who is owed** dropdown: Me, or anyone in your Personalized Info sensor (found automatically, no setup; Home Assistant's People if you don't use it). The same names are suggested for the other side of the debt. Someone else's debt is shown as theirs ("MJ owes Jill $300"), stays out of your totals, and the sensor lists it under `other_peoples_debts`.

## 1.9.0 - 2026-12-03

- **Much lighter on the Pi.** Duty Hub used to read every to-do list from Home Assistant every 15 seconds, all day and night. Now it takes a quick look every 20 seconds (one tiny request per list) and only does the full sync when something changed:
  - you edited something in Duty Hub,
  - a list's open count changed in Home Assistant (a box ticked, an item added or deleted),
  - the day rolled over, or the last sync failed (retried after a minute),
  - or it has been 5 minutes (this catches a rename made in Home Assistant).
- The sensor is rebuilt right after an edit and otherwise once a minute (so it still changes at midnight). Calendars are read every 20 minutes instead of 10; the Refresh button still does it on demand.
- Nothing else changes: same sensor, lists and settings.

## 1.8.0 - 2026-12-03

- **One sensor for everything.** The shopping list now lives on `sensor.duty_hub` instead of a second sensor. The headline ends with your counts (like `1 overdue, 2 needs, 1 want`), and the attributes `shopping`, `needs`, `wants`, `need_count`, `want_count`, `need_total`, `want_total`, `need_items` and `want_items` carry the list.
- **`summary_all`** reads bills and shopping together, ready for an announcement. `summary` is still bills only.
- `sensor.stuff_to_buy` is removed automatically when the add-on starts. If a card or automation used it, point it at `sensor.duty_hub` (same attribute names).

## 1.7.0 - 2026-12-02

- **Duty Hub makes the to-do lists for you.** Tap *Create the lists for me* in Settings, or type the name of a list that does not exist yet, and Duty Hub creates it with Home Assistant's Local To-do integration. If it cannot, the status line under the box says why.
- **Its own dashboard card.** `type: custom:duty-hub-card` shows what is due, what you need and what you want, with tick boxes, a link button for items that have one, and a box to add things to the need and want lists. It installs itself (copied to your `www` folder and added as a dashboard resource) and finds your lists by itself. Settings has a Copy button for the card and an *Install or repair the card* button.
- The add-on now has access to your Home Assistant config folder (to place the card file).
- `sensor.duty_hub` has a new `todo_lists` attribute naming the three lists.

## 1.6.0 - 2026-12-02

- **Dashboard to-do lists with tick boxes.** In Settings, pick up to three Home Assistant to-do lists (make them with the Local To-do integration): one for bills that are due, one for things you need to buy, one for things you want. Use the stock To-do list card on a dashboard.
  - Tick a bill and it is marked paid. Tick a need or want and it is marked Got.
  - Add an item to a need or want list in Home Assistant (typing, or by voice with Assist) and it is added to your buy list. A web link in the description becomes its link.
  - Deleting a need or want item there deletes it in Duty Hub. Deleting a bill there does not delete the bill.
  - Calendar bills are included. Changes show up within about 15 seconds.

## 1.5.0 - 2026-12-02

- **Two sections.** A switch under the title flips between **Duties** (Due, Money, All) and **Buy list** (Need, Want, Got). Each has its own bottom tabs, its own numbers at the top and its own add button. Settings is shared. The app remembers which section you were in.
- **Need, Want and Got are separate tabs** instead of one long list.
- **Settle up.** On the Money tab, tap Settle up next to a person to mark everything open with them as paid in one tap (it asks you to tap twice).
- **Copy the whole list.** One tap copies your needs and wants as text, with links, to paste into a message.

## 1.4.0 - 2026-12-02

- **Stuff to buy.** A new **Buy** tab for things you need and things you want. Add a name, an optional link (opens in a new tab) and an optional price. Tap **Got it** to tick one off, **Clear these** to tidy up.
- **`sensor.stuff_to_buy`.** A second sensor whose state is a headline like `2 needs, 1 want`. The attributes keep them apart: `summary`, `needs`, `wants`, counts, totals, and `need_items` / `want_items` with the links. Ticked-off items are left out.
- Links must be web addresses (`https://`). Anything else, like `javascript:`, is refused.

## 1.3.0 - 2026-12-02

- **One sensor instead of eight.** Everything now lives on `sensor.duty_hub`: the state is a short headline (`1 overdue, 2 coming up`, or `All clear`) and the attributes hold the details.
  - The attributes are written in plain words: `summary` is a few ready-to-read sentences, and `overdue`, `due_today`, `coming_up`, `next_due`, `you_owe` and `owed_to_you` each say one thing. Good for AI announcements.
  - Numbers (counts, totals, net, going out in 7 days) and item lists are there too, for templates.
  - The eight old entities are removed automatically. Update any cards or automations that used them.
  - The Currency code setting is gone, since the sensor no longer has a money unit. The symbol setting stays.

## 1.2.0 - 2026-12-02

- **Set the amount of a calendar bill in Duty Hub.** Tap a bill that came from a calendar and type its Amount, so your calendar doesn't need the amounts in the titles.
  - It applies to every event with that name on that calendar, so set "Electric" once and every month's Electric bill has it.
  - Tick *Only for this date* to change just one. Clear the box to go back to the amount in the title (if any).
  - Marking a bill paid uses this amount unless you type a different one, so a bill that changes each month can be paid for what it really cost.

## 1.1.0 - 2026-12-02

- **Add your bills calendar.** In Settings, under Calendars, pick any Home Assistant calendar entity (the list is filled in for you). Its events show up as bills in Due and All, count in the reminders and the sensors, and can be marked paid.
  - Put the amount in the event title or notes with a currency sign, like `Electric $82.50`, and Duty Hub reads it. A bare number is ignored.
  - Repeating events (a bill every month) work as they are: each date is its own bill, paid separately. Nothing is ever changed on the calendar.
  - Choose per calendar whether events are shown as bills or as other responsibilities. Hide an event you don't want. Unpaid events stay overdue for a set number of days, then drop off.
  - Calendars are read every 10 minutes and when you change them; **Check now** reads them straight away.
- The Settings page no longer loses what you are typing when it refreshes in the background.

## 1.0.0 - 2026-12-02

- First release. Bills with due dates and repeats, money you owe and money owed to you with partial payments, and other responsibilities, in a phone-friendly sidebar page.
- Daily reminder to a notify service, with a test button.
- MQTT sensors: next due, due soon, overdue, due in 7 days, I owe, owed to me, net owed to me and an overdue flag.
- Backups page and scheduled backups, like the other add-ons here.
