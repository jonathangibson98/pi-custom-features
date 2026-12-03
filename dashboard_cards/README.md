# Launcher Card

A dashboard card that is one button. Tap it and it opens a tidy list of shortcuts that **builds itself**:

- every installed add-on that has a web page (install a new one and it shows up, uninstall one and it is gone),
- optionally your custom sidebar panels (Browser Mod and similar) and your dashboards,
- plus any extra links you add by hand.

It follows your theme (colours, rounded corners, glass effect) and only shows for admin users.

## Install

It comes with the **Pi Health Monitor** add-on, so there is nothing to set up by hand:

1. Install or update **Pi Health Monitor** (version 1.7.0 or newer) and start it. It adds the card to your dashboards for you.
2. Refresh the page (pull down on the phone app, or reload the browser).
3. Edit a dashboard, tap **Add card**, and search for **Add-on Launcher**. You do not need to write any YAML.

The add-on's log says "Launcher card installed" when it is done. To turn this off, untick **Install the Add-on Launcher dashboard card** in the add-on's Configuration tab. Updating the add-on updates the card.

If your dashboards are set up in YAML (not the normal editor), Home Assistant won't let the add-on add resources. Then add `/local/addon-launcher-card/addon-launcher-card.js` as a JavaScript module under `resources:` yourself.

## Setting it up without YAML

The card has a visual editor, so everything below can be done with taps:

- **How should the list be made?**
  - *Show everything automatically* lists every add-on, panel and dashboard it finds. Use the switches under **Shortcuts** to hide the ones you do not want, and rename them or change their icons.
  - *Let me pick what to show* starts with an empty list. Choose add-ons from the dropdown to add them, use the arrows to put them in order, and tap **Remove** to take one out. Stopped add-ons can be picked too.
- **Extra links** adds your own buttons (a name, an icon and a path such as `/dashboard-cast`).

The YAML below is only for people who prefer it.

## The simplest card

```yaml
type: custom:addon-launcher-card
title: Settings
icon: mdi:cog
```

## All the options

```yaml
type: custom:addon-launcher-card
title: Settings              # text on the button
icon: mdi:cog                # icon on the button
auto: true                   # false = only show what is listed under pick
pick:                        # (when auto is false) add-on slugs or panel paths, in the order to show
  - e15fb2fe_ai_builder
start_open: false            # true = the list is open when the page loads
columns: 2                   # buttons per row in the list (1-6)
show:                        # what to list automatically
  - addons                   #   installed add-ons that have a web page
  - panels                   #   custom sidebar panels (Browser Mod and similar)
  - dashboards               #   your dashboards
only_running: true           # false = also list add-ons that are stopped
admin_only: true             # false = show it to everyone (the add-on list still needs an admin)
hide:                        # hide anything whose name, slug or path contains one of these
  - tailscale
names:                       # rename (use the add-on slug, name or path)
  e15fb2fe_ai_builder: Creator + AI
icons:                       # change an icon (the card guesses one from the name otherwise)
  e15fb2fe_ai_builder: mdi:bullhorn-variant
extra:                       # links you add by hand; these come first
  - name: Cast Dashboard
    icon: mdi:cast
    path: /dashboard-cast
```

To find an add-on's slug, open it under **Settings > Add-ons**: the slug is the last part of the address. You can also match by its name or just part of it.

### Only show it to certain people

Use Home Assistant's own **visibility** option on the card (the same one other cards use):

```yaml
visibility:
  - condition: user
    users:
      - <user id>
```

## Notes

- Add-ons are looked up once and remembered for 5 minutes, so the list is quick. Reload the page to refresh it sooner.
- Add-ons open at `/app/<slug>`. If your Home Assistant uses a different address for add-on pages, add them under `extra:` with the right `path`.
- This needs Home Assistant OS or Supervised (that is where add-ons exist). On other installs the card still works for `extra` links, panels and dashboards.
