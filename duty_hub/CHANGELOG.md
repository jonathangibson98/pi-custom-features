# Changelog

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
