"""Calendar platform for Live Calendar."""

from __future__ import annotations

from datetime import date, datetime, timedelta
import json
import logging
import os
from typing import Any

from homeassistant.components.calendar import CalendarEntity, CalendarEvent
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .coordinator import LiveCalendarCoordinator
from .plus import clean, enrich, key, label_of, note_lines

_LOGGER = logging.getLogger(__name__)
RULES_FILE = "calendar_plus_rules.json"


class Rules:
    """Settings written by the Calendar Plus add-on (kind of calendar, birth years). Read again when the file changes."""

    def __init__(self, path: str) -> None:
        self.path = path
        self._mtime: float | None = None
        self.data: dict[str, Any] = {}

    def _load(self) -> None:
        try:
            mtime = os.stat(self.path).st_mtime
        except OSError:
            self._mtime, self.data = None, {}
            return
        if mtime == self._mtime:
            return
        try:
            with open(self.path, encoding="utf-8") as fh:
                data = json.load(fh)
            self.data = data if isinstance(data, dict) else {}
        except (OSError, ValueError) as err:
            _LOGGER.warning("Could not read %s: %s", self.path, err)
            self.data = {}
        self._mtime = mtime

    async def async_refresh(self, hass: HomeAssistant) -> None:
        await hass.async_add_executor_job(self._load)

    def for_entity(self, entity_id: str | None) -> tuple[str, dict, str] | None:
        cal = (self.data.get("calendars") or {}).get(entity_id or "")
        if not cal:
            return None
        people = {}
        for p in cal.get("people") or []:
            if p.get("name"):
                people[key(p["name"])] = p
        return cal.get("kind") or "plain", people, self.data.get("tz") or "UTC"


def _as_dict(event: CalendarEvent) -> dict[str, Any]:
    def part(v: date | datetime) -> dict[str, str]:
        return {"dateTime": v.isoformat()} if isinstance(v, datetime) else {"date": v.isoformat()}

    return {
        "summary": event.summary,
        "description": event.description or "",
        "location": event.location or "",
        "start": part(event.start),
        "end": part(event.end),
    }


def plus_event(event: CalendarEvent, rule: tuple[str, dict, str] | None, today: date) -> tuple[CalendarEvent, dict | None]:
    """Add the extras to the event's title and description. Returns the event and the facts it worked out."""
    if not rule:
        return event, None
    kind, people, tz = rule
    try:
        facts = enrich(kind, people, _as_dict(event), today, tz)
    except Exception:  # noqa: BLE001
        _LOGGER.exception("Could not work out extras for %s", event.summary)
        return event, None
    if not facts:
        return event, None
    clean_ev = clean(_as_dict(event))
    label = label_of(facts)
    summary = f"{clean_ev['summary']} ({label})" if label else clean_ev["summary"]
    lines = note_lines(facts)
    description = "\n".join(lines + ([""] if lines and clean_ev["description"] else []) + ([clean_ev["description"]] if clean_ev["description"] else []))
    return (
        CalendarEvent(
            summary=summary,
            start=event.start,
            end=event.end,
            description=description or None,
            location=event.location,
            uid=event.uid,
            recurrence_id=event.recurrence_id,
            rrule=event.rrule,
        ),
        facts,
    )


def _rrule(event: Any) -> str | None:
    rrule = getattr(event, "rrule", None)
    if not rrule:
        return None
    try:
        return rrule.as_rrule_str()
    except AttributeError:
        return None


def to_calendar_event(event: Any) -> CalendarEvent:
    """Convert an ``ical`` event into a Home Assistant CalendarEvent."""
    start, end = event.start, event.end
    if isinstance(start, datetime):
        start = dt_util.as_local(start)
    if isinstance(end, datetime):
        end = dt_util.as_local(end)
    return CalendarEvent(
        summary=event.summary or "",
        start=start,
        end=end,
        description=getattr(event, "description", None),
        location=getattr(event, "location", None),
        uid=getattr(event, "uid", None),
        recurrence_id=getattr(event, "recurrence_id", None),
        rrule=_rrule(event),
    )


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Set up the calendar entity."""
    async_add_entities([LiveCalendarEntity(entry.runtime_data, entry)])


class LiveCalendarEntity(CoordinatorEntity[LiveCalendarCoordinator], CalendarEntity):
    """A read-only calendar that updates as soon as the source changes."""

    _attr_has_entity_name = True
    _attr_name = None

    def __init__(self, coordinator: LiveCalendarCoordinator, entry: ConfigEntry) -> None:
        super().__init__(coordinator)
        self._rules = Rules(coordinator.hass.config.path(RULES_FILE))
        self._attr_unique_id = entry.entry_id
        self._attr_device_info = DeviceInfo(
            entry_type=DeviceEntryType.SERVICE,
            identifiers={(DOMAIN, entry.entry_id)},
            name=entry.title,
            manufacturer="Live Calendar",
        )

    @property
    def _rule(self):
        return self._rules.for_entity(self.entity_id)

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        await self._rules.async_refresh(self.hass)
        self.async_write_ha_state()

    async def async_update(self) -> None:
        """Also runs when the add-on asks for an update after you change something there."""
        await self._rules.async_refresh(self.hass)
        await super().async_update()

    @property
    def event(self) -> CalendarEvent | None:
        """Return the current or next event (computed live, never stale), with the Calendar Plus extras."""
        found = self.coordinator.next_event(dt_util.now())
        if not found:
            return None
        return plus_event(to_calendar_event(found), self._rule, dt_util.now().date())[0]

    async def async_get_events(
        self, hass: HomeAssistant, start_date: datetime, end_date: datetime
    ) -> list[CalendarEvent]:
        """Return events in a date range."""
        await self._rules.async_refresh(hass)
        rule, today = self._rule, dt_util.now().date()
        return [
            plus_event(to_calendar_event(e), rule, today)[0]
            for e in self.coordinator.get_events(start_date, end_date)
        ]

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """When the calendar last changed, plus the Calendar Plus facts about the current or next event."""
        last = self.coordinator.last_change
        attrs: dict[str, Any] = {"last_change": last.isoformat() if last else None}
        rule = self._rule
        if not rule:
            return attrs
        now = dt_util.now()
        today = now.date()
        found = self.coordinator.next_event(now)
        if found:
            _, facts = plus_event(to_calendar_event(found), rule, today)
            if facts:
                for k in ("person", "text", "turning_age", "current_age", "years", "months", "duration", "born", "note", "days_until", "needs_year"):
                    if k in facts:
                        attrs[k] = facts[k]
        todays, upcoming, missing = [], [], set()
        limit = int(self._rules.data.get("upcoming") or 10)
        window = int(self._rules.data.get("lookahead") or 365)
        for e in self.coordinator.get_events(now, now + timedelta(days=window)):
            _, f = plus_event(to_calendar_event(e), rule, today)
            if not f or f["days_until"] < 0:
                continue
            if f.get("needs_year") and f.get("person"):
                missing.add(f["person"])
            if f["days_until"] == 0:
                todays.append(f["text"])
            if len(upcoming) < limit:
                upcoming.append({k: f[k] for k in ("message", "person", "date", "days_until", "text", "turning_age", "years") if k in f})
        attrs.update(kind=rule[0], today_text=", ".join(todays), upcoming=upcoming, missing_years=sorted(missing))
        return attrs
