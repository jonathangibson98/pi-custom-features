# Launcher Card

A dashboard card that is one button. Tap it and it opens a tidy list of shortcuts that **builds itself**:

- every installed add-on that has a web page (install a new one and it shows up, uninstall one and it is gone),
- optionally your custom sidebar panels (Browser Mod and similar) and your dashboards,
- plus any extra links you add by hand.

It follows your theme (colours, rounded corners, glass effect) and only shows for admin users.

## Install

1. In Home Assistant open **Settings > Dashboards**, tap the **three dots** (top right) and choose **Resources**. If you don't see Resources, turn on **Advanced mode** in your user profile first.
2. Tap **Add resource**, paste this address, set the type to **JavaScript module**, and save:

   ```
   https://cdn.jsdelivr.net/gh/jonathangibson98/pi-custom-features@main/dashboard_cards/addon-launcher-card.js
   ```
3. Refresh the page (pull down on the phone app, or reload the browser).
4. Edit a dashboard, tap **Add card**, pick **Manual**, and paste the YAML below.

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
