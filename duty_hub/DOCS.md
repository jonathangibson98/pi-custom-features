# Duty Hub

Keep track of what you have to pay, collect or do. Open it from the sidebar; it works well on a phone.

## Adding things

Tap **+**. Pick what it is:

- **Bill**: a name, an amount, the date it is due and how often it repeats. Tick *Paid automatically* if it comes out by itself so you know you do not have to act.
- **I owe**: money you owe someone. Enter who, the total, and anything already paid. Optionally a due date, and a repeat for a payment plan.
- **Owed to me**: the same, for money someone owes you. The due date is when you expect it.
- **Other**: anything without money, like renewing a registration. It has a date and a repeat like the rest.

Optional on any of them: a category, notes, and *remind me this many days ahead* (otherwise the default from Settings).

## The screens

- **Due**: everything that is waiting, grouped as Overdue, Today, Coming up, Later and No date.
- **Money**: what you owe and what you are owed, grouped by person, with the totals and how much of each is paid.
- **All**: search everything, filter by kind, and show finished items.
- **Duties and Buy list**: the switch under the title flips between the two. **Duties** has the Due, Money and All tabs. **Buy list** has Need, Want and Got. Settings is shared.
- **Settle up**: on the Money tab, tap **Settle up** next to a person to mark everything open with them as paid in one go (tap twice to confirm).
- **Settings**: reminders, calendars, dashboard to-do lists and the currency symbol.

Tap a row to edit it. Delete asks you to tap twice.

## Paying, skipping and repeating

Tap **Paid** (or **Payment** / **Done**) on a row.

- A repeating bill or other item moves to its next date. Monthly items keep their day: a bill due on the 31st goes to Feb 28 and then back to Mar 31.
- A bill or other item that does not repeat is finished and moves out of the lists (find it under **All → Show finished**; **Reopen** brings it back).
- For money you owe or are owed, enter how much. A partial payment keeps it open with the rest still due. When the total is reached it is settled. A payment plan that repeats also moves to its next date after each payment.
- **Skip this one** (in the edit sheet of something that repeats) moves it on without recording a payment.

Every payment is kept in the item's history.

## Calendars

If your bills are already on a Home Assistant calendar (Google, CalDAV, Local Calendar...), add it in **Settings → Calendars**. Type its entity ID (`calendar.bills`) or pick it from the list, press **Add**, then **Save settings**.

- Each event becomes a bill on its date. Repeating events give one bill per date, so you pay (and mark) each one separately.
- **The amount**: tap a bill and type its **Amount**. It applies to every event with that name on that calendar, so set "Electric" once and every month's bill has it. Tick *Only for this date* to change just one, or clear it to remove it. When you mark a bill paid you can type what you actually paid. Or skip all that and write the amount in the event title or notes with a currency sign, like `Electric $82.50`; an amount you set in Duty Hub wins over the title.
- **Bills or Other**: choose per calendar. Use *Other* for a calendar of chores or renewals that have no amount.
- Tap one to see its notes, mark it **Paid**, or **Hide this one**. Hidden ones come back with *Show hidden* in Settings. Events are never changed on the calendar; change them there.
- **Overdue for (days)**: an unpaid event stays overdue for this long after its date (default 7), then drops off the lists. **Read ahead (days)** is how far ahead it looks (default 90).
- Duty Hub reads the calendars every 10 minutes and when you save changes. **Check now** reads them immediately, and says if a calendar could not be read.
- Calendar items are included in the reminders and the sensor like any other bill.
- Paid marks are kept in Duty Hub (and its backups) for about four months, then forgotten once the events are long past.

## Reminders

In Settings choose a notify service (the list is filled from Home Assistant, or type one like `notify.mobile_app_your_phone`) and a time. Once a day, at that time, you get one message listing what is overdue, due today and coming up. Nothing due means no message. Overdue items are listed every day until you pay them; turn that off with *Keep reminding about overdue items*. *Include money owed to me* controls whether people who owe you show up too.

**Send a test reminder** checks that it reaches you. If sending fails the add-on tries again after five minutes.

## Sensor

With an MQTT broker, Duty Hub makes one entity, **`sensor.duty_hub`**, on a **Duty Hub** device. Its state is a short headline such as `1 overdue, 2 coming up` (or `All clear`). Everything else is in its attributes, written in plain words so it reads well out loud:

| Attribute | Example |
|---|---|
| `summary` | `Overdue: Rent $1,000.00, 2 days overdue. Coming up: Water $30.00, tomorrow. You owe $80.00 in total: Sam $80.00 (Lunch, Concert).` The whole picture in a few sentences. |
| `overdue` | `Phone $45.00 (autopay), 3 days overdue; Rent $1,000.00, 2 days overdue` |
| `due_today` | `Change filter, today` |
| `coming_up` | `Water $30.00, tomorrow; Electric $82.50 (autopay), in 3 days (Sat, Dec 5)` (items inside their reminder window) |
| `next_due` | `Water $30.00, tomorrow` |
| `you_owe` | `Sam $80.00 (Lunch, Concert)`, or `Nobody` |
| `owed_to_you` | `Alex $60.00 (Dinner)`, or `Nobody` |

For templates and automations there are also numbers (`overdue_count`, `due_today_count`, `coming_up_count`, `you_owe_total`, `owed_to_you_total`, `net_owed_to_you`, `going_out_next_7_days`, `next_due_date`) and lists of items (`overdue_items`, `due_today_items`, `coming_up_items`), each item with `name`, `amount`, `person`, `due` and `when`.

For an AI announcement, hand it the summary:

```yaml
{{ state_attr('sensor.duty_hub', 'summary') }}
```

The sensor updates when you change something and at midnight. Older versions made eight separate entities; they are removed automatically when the add-on starts, so delete any dashboard cards or automations that used them.

## Stuff to buy

The **Buy list** section is a simple shopping list kept apart from your bills.

- Tap **+**, choose **Need** or **Want**, give it a name, and optionally paste a link and a price. The link shows as a button on the row that opens the page in a new tab.
- Tap **Got it** when you have bought it. It moves to a Got section; **Clear these** removes everything you have ticked off.
- Tap a row to change or delete it.
- **Copy the whole list** (on the Need and Want tabs) puts your needs and wants on the clipboard as text with the links, ready to paste into a message.

With MQTT the buy list is part of the one sensor, **`sensor.duty_hub`**, next to your bills. The headline ends with the counts (for example `1 overdue, 2 needs, 1 want`) and these attributes keep needs and wants apart:

| Attribute | Example |
|---|---|
| `shopping` | `You need to buy: Air filters ($24.99), Dog food. You want to buy: Headphones ($199.00).` (or `Nothing to buy.`) |
| `needs` | `Air filters ($24.99), Dog food` (or `Nothing`) |
| `wants` | `Headphones ($199.00)` (or `Nothing`) |
| `need_count`, `want_count`, `need_total`, `want_total` | numbers |
| `need_items`, `want_items` | lists of `name`, `price`, `link` and `notes` for dashboards and templates |
| `summary_all` | bills first, then shopping, in one block of plain sentences |

`summary` is still bills only, so existing announcements do not change. For one announcement that covers everything use `{{ state_attr('sensor.duty_hub', 'summary_all') }}`. Items you have ticked off are left out. Links are in the item lists rather than the spoken text, so they do not get read aloud.

If you used `sensor.stuff_to_buy` before 1.8.0, it is removed automatically. Point any card or automation at `sensor.duty_hub` and the same attribute names (`needs`, `wants`, `need_items` and so on).

## Dashboard card (no to-do lists needed)

The card saves ticks and new items straight through Duty Hub over MQTT and reads them from `sensor.duty_hub_lists`. You do not need any to-do lists. If you set some up earlier, tap **Stop using to-do lists** in Settings, then delete them in Home Assistant under Settings > Devices & services > Local To-do. To keep a card on the old to-do lists, add `source: todo` to it.

## Dashboard to-do lists and card (optional)

Duty Hub keeps up to three Home Assistant **to-do lists** in step with your bills and buy list, and comes with its own **dashboard card** that shows them with tick boxes.

**Set up the lists.** In Duty Hub open **Settings → Dashboard to-do lists** and tap **Create the lists for me**. It makes three Local To-do lists (*Duty Hub Bills*, *Duty Hub Need To Buy*, *Duty Hub Want To Buy*) if they do not exist yet, and fills the three boxes. You can also type the name of a list that does not exist (for example `todo.groceries`) and Duty Hub makes it for you. Or pick lists you already have. Leave a box empty to skip it. The status line under each box says how it went.

**Add the card.** Duty Hub copies the card (`duty-hub-card.js`) into your Home Assistant `www` folder and adds it as a dashboard resource by itself when it starts. On a dashboard choose **Add card → Manual** and paste:

```yaml
type: custom:duty-hub-card
```

That is all it needs. It finds your lists from `sensor.duty_hub`. Optional settings:

```yaml
type: custom:duty-hub-card
title: Home                  # heading (empty = none)
show: [need, want, bills]    # which sections, in this order
bills: todo.my_bills         # use another list for a section (also need: and want:)
```

If the card is not offered, refresh the page or tap **Install or repair the card** in Settings. Two cases need a hand: if your dashboards are in YAML mode, add `/local/duty-hub-card.js` as a JavaScript module resource yourself (Settings shows the exact line), and if there was no `www` folder before, restart Home Assistant once so it can serve the card.

You can also use the stock **To-do list** card on any of the lists.

**What the tick boxes do:**

| On the dashboard | In Duty Hub |
|---|---|
| Tick a bill | It is marked paid (for the full amount), and a repeating bill moves to its next date. Money you owe or are owed is settled in full. |
| Tick a need or want | It is marked **Got**. |
| Type a new item into the need or want box (or say "add batteries to the need to buy list") | It is added to your buy list as a need or a want. Put a web link in the item's description and it becomes the item's link. |
| Delete a need or want item | It is deleted in Duty Hub too. |
| Delete a bill from the list | The bill is not deleted. It comes back. |

The bills list shows what is overdue, due today or due soon (your reminder days), with the due date set. Bills from your calendar are included. When the amount or date changes in Duty Hub, the list item changes with it. The need and want lists show the link and price in each item's description.

Changes show up within about 15 seconds. Ticking in Home Assistant while Duty Hub is stopped is picked up when it starts again. Turning a list off leaves its items in Home Assistant, and Duty Hub never touches other lists. Making a list needs Home Assistant's built-in **Local To-do** integration, which every Home Assistant has.

## Backups

Open **Backups** at the bottom of Settings (or the `/backups` page). Backups are saved to the folder in the add-on's **backup_path** option on the schedule in **backup_every**, and the newest **backup_keep** are kept. You can also back up, download and restore by hand. Home Assistant's own backups include the add-on's data too. Send `backup` to the add-on with the `hassio.addon_stdin` action to back up from an automation.

## Privacy and access

Your bills stay on your Home Assistant. Only Home Assistant's own sidebar connection can reach the add-on, and it opens for administrators. Reminders and sensors contain item names and amounts, so only send reminders to a service you trust.

## Adding more kinds later

Every kind of responsibility shares one engine (a name, a due date, a repeat, history). The kinds are listed in `engine.py`; a new one (chores, subscriptions to cancel, pet vaccinations) is one more entry there, plus its label in the page.

## Troubleshooting

- **No sensors**: check the add-on log for "MQTT connected". Install the Mosquitto add-on or fill in the MQTT options on the Configuration tab.
- **No reminder**: pick a service in Settings and press **Send a test reminder**. The reminder goes out once a day after the chosen time, only when something qualifies.
- **A calendar shows an error or no events**: check the entity ID in Developer tools → States, and that the calendar integration has events in the next 90 days. Settings shows which calendar failed.
- **Dates are a day off**: the add-on uses Home Assistant's time zone (Settings → System → General).
