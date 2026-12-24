# Changelog

## 0.10.1

- **Anniversaries now count years and months.** It used to work out the length on the anniversary day itself, which is always whole years, so you only ever saw "4 years". It now counts up to today: "Jon & MJ: 3 years 4 months so far (4 years on August 19)". On the day itself it says the years, and a start date is still needed for months (a year alone, like 2022, only gives whole years).
- **The people list is organized.** Each person is now a card (name, date with a live "age 27" or "3 years 4 months" next to it, note on request). With more than 4 people there is a search box and A–Z, Next up and Oldest buttons.

## 0.10.0 - 2026-12-22

- **Backups.** Calendar Plus now saves your settings (which calendars are on, the people and dates you added, kinds, where each shows up) and the events of your Local Calendars, automatically whenever something changes. The newest 10 are kept (change it with `backup_keep`) in `/config/calendar_plus_backups`, which is also in Home Assistant's own backups.
- A new **Backups** section at the bottom of the page: Back up now, Download, Restore, and Restore from a file. A restore saves what you have first so it can be undone, and never overwrites events already in a Local Calendar.
- Links to iCloud and other servers aren't in these backups; Home Assistant's own backup has them.

## 0.9.1 - 2026-12-21

- **Pick where each calendar shows up.** Every calendar you turn on has a new "Where does it show up?" choice: its own sensor and All events (what it did before), its own sensor only, or only in All events. Pick "only in All events" and its own sensor is removed. Nothing changes until you pick.

## 0.9.0 - 2026-12-21

- **The sensors now live under one "Calendar Plus" device** in Home Assistant (made through MQTT, which you already have), so they're easy to find.
- **New combined sensor: `sensor.calendar_plus_all_events`.** Its `events` attribute lists the upcoming events of every calendar you turned on: your birthdays, anniversaries and other extras where you set them (like "Gabi's Birthday (turns 5)"), and the plain calendar data for the rest. Each event has `summary`, `start`, `end`, `calendar_name` and more. How many days ahead it looks is the add-on option `combined_days` (30 by default).
- If MQTT isn't set up, everything works as before with plain sensors (no device). The add-on page says which one you have.
- After updating, the old plain sensors are replaced by the device ones with the same names. No Home Assistant restart is needed.

## 0.8.2 - 2026-12-20

- **Fix:** iCloud calendar links failed with "HTTP 503" (Bills, Our Calendar). Version 0.7.3 had made the link check introduce itself with a browser-style name; your original Live Calendar never did that. It's back to asking exactly the way the original did.
- If a server answers 503 or 429 after a calendar has loaded once, the calendar keeps showing its last events instead of going unavailable.
- Restart Home Assistant once after updating so the calendars pick up the change.

## 0.8.1 - 2026-12-20

- **The copy feature is gone from the screen.** "Add a calendar that's already in Home Assistant" now just adds it (extras go on a sensor, the calendar isn't changed), with no copy and no "delete the original?" question. **Create a new calendar**, and calendars you already made, work as before.

## 0.8.0 - 2026-12-20

- **Linked calendars now put birthdays, anniversaries and the other extras on a sensor by default,** and the calendar itself is left alone. Each linked calendar has a switch ("Where do the birthdays, years and ages go?") if you want them inside the event titles again. Copies you already made, and **Create a new calendar**, work as before.
- Calendars that were set up before this update move to the sensor. Choose "Inside the calendar's event titles" on a calendar to put it back.

## 0.7.3 - 2026-12-20

- **Adding a calendar link now says why it failed.** "Couldn't reach that address" now ends with the reason (like "HTTP 403" or "The URL did not return an iCalendar"), and the reason is written to the Home Assistant log.
- iCloud shared-calendar links that answer with a redirect to another iCloud server (HTTP 330) are followed, and links are fetched with a normal browser-style user agent.

## 0.7.2 - 2026-12-19

- **Fix:** "Add event" (and Delete) said "Home Assistant didn't accept that event" even though Home Assistant had saved it. Home Assistant answers a good add or delete with an empty reply, and the add-on read that as a failure. If it really fails now, the message includes Home Assistant's reason.

## 0.7.1 - 2026-12-19

- **Fix:** cards for calendars that no longer exist in Home Assistant (a copy you deleted in Home Assistant, or leftovers of a failed copy) kept showing in the add-on. They're hidden now.

## 0.7.0 - 2026-12-19

- **Create a new calendar from the add-on.** The new **Create a new calendar** box makes an empty calendar of its own (type a name, tap Create). It opens with the **Add or remove events** panel ready, and the ages, years and months get added like on any other Plus calendar. **Remove this calendar** takes it out of Calendar Plus and keeps its events calendar.

## 0.6.2 - 2026-12-19

- **Fix:** "Home Assistant answered 400 for calendar…" on the card of a copy whose original was deleted. The Coming up list and the people suggestions now read from the copy's own calendar.

## 0.6.1 - 2026-12-19

- **Fix:** after deleting the original calendar, its copy disappeared from the add-on. The copy now keeps its own card (marked "original deleted") with the events editor, people and settings.

## 0.6.0 - 2026-12-19

- **Add and remove events right in the add-on.** Calendars Calendar Plus made a copy of (and Home Assistant Local Calendars) get an **Add or remove events** button. It lists events from a month back to a year ahead with a Delete button, and an Add form: title, date (with the date popup), all day or from/to times, repeat (never, every day, week, month, year) and notes. Changes show up in the Plus calendar right away.

## 0.5.2 - 2026-12-19

- **Fix:** making a copy of a calendar you had never switched on crashed after creating the new calendars (`KeyError`), leaving half a copy behind. It works now. A copy that fails for any reason now removes everything it made, and the next try also clears leftovers from an earlier failed one.

## 0.5.1 - 2026-12-19

- **Fix:** the calendar links list and the page failed to load ("Waiting for Home Assistant…") after making a copy, because Home Assistant gives the new entry back as a description instead of a plain id. Copies now save the right id, and copies made by older versions repair themselves.
- Older copies (which read straight from the original) get a **Move its events into their own calendar** button.

## 0.5.0 - 2026-12-19

- **A copy now has its own calendar.** Making a copy creates a new Local Calendar (hidden, named like "Our Anniversary Plus (events)") and copies every event into it. Calendars that are already local are copied file-for-file, so repeating events (yearly anniversaries) and their ids stay intact; other calendars like Holidays get their recent and coming events added one by one. The Plus calendar reads from that new one, so you can **hide or delete the original and nothing is lost**.
- **You can edit the copy.** Add, change or delete an event on the Plus calendar and it is saved to the new calendar. The "(turns 28)" ending and the ✦ lines are taken back off before saving.
- **Date popup.** Birthday and start-date boxes now open a calendar popup (month and year pickers, today circled, OK/Cancel, "Just the year" and "Clear") instead of typing.
- Removing a copy keeps the events calendar and un-hides it.
- Making a copy before restarting Home Assistant now says to restart instead of crashing with a confusing error.

## 0.4.1 - 2026-12-18

- Fixed: making a copy before Home Assistant was restarted crashed with a confusing "string did not match the expected pattern" error. It now says to restart Home Assistant first.
- **Rename a calendar.** Open **Settings** on any calendar link (or look at a copy's card) and there is now a Name box. Saving it changes the calendar's name in Home Assistant (the calendar panel, dashboards, the device). The entity id, like `calendar.our_calendar`, stays the same so your automations keep working.

## 0.4.0 - 2026-12-18

- **Copies of calendars that can't be changed.** Local calendars, Holidays and other integrations' calendars can't take the extras themselves, so Calendar Plus now makes a real calendar copy of them (for example `calendar.our_anniversary_plus`) that shows the same events with the ages, years and months in the title, description and attributes. The original is never changed.
- After making a copy it asks whether to **hide** the original (safe), keep both, or delete it. Deleting empties the copy, because the copy reads from the original, so that takes a second tap.
- **Needs one Home Assistant restart** (the calendar part gained the copy feature).

## 0.3.2 - 2026-12-18

- **Anniversaries count years and months**, like "3 years 4 months", when you give the full start date (`2022-08-19`). A year alone (`2022`) still counts whole years. New `months` and `duration` attributes; the event title and description show it too.

## 0.3.1 - 2026-12-18

- The "Restart Home Assistant" box now also shows after an update, whenever Home Assistant is still running an older copy of the calendar part. (After 0.3.0 the ages didn't show in the calendar until Home Assistant restarted, and nothing said so.)

## 0.3.0 - 2026-12-18

- **The extra info now lives in the calendar itself**, not in a sensor, for calendars added with a link here. The Calendar panel shows `Gabi's Birthday (turns 28)`, the event description has the details, and the calendar entity gets `turning_age`, `current_age`, `years`, `days_until`, `text`, `today_text`, `upcoming` and `missing_years` attributes. Old sensors for those calendars are removed. Calendars from other integrations still get a sensor, because they can't be changed from outside.
- Needs the updated Live Calendar part: Home Assistant restarts once after the update.
- Fixed: "Home Assistant answered 400" when reading a calendar. The dates sent to Home Assistant are now UTC, with no `+` that could get lost.
- **Only your calendars are listed.** Calendars you didn't add (Holidays, local calendars, Trash...) no longer show up. A new "Add a calendar that's already in Home Assistant" box lets you pick one when you want it.
- Fixed: a stray "null" line in the calendar links box.

## 0.2.0 - 2026-12-18

- **Add calendar links right in the add-on.** Paste an .ics or webcal link, or a CalDAV server, and it becomes a real Home Assistant calendar. This bundles the Live Calendar integration, so you no longer need it as a separate install. Checks for changes every 30 seconds, with a push URL for instant refresh.
- The add-on installs the integration into `custom_components/live_calendar` itself (Home Assistant needs one restart to load it, with a button for that). A copy installed from HACS is left alone.
- A new calendar link is switched on for extra info straight away, with the kind you pick.

## 0.1.0 - 2026-12-18

- First release. Turn on any Home Assistant calendar, choose Birthday, Anniversary or plain, and get a sensor with extra info like how old someone is turning.
