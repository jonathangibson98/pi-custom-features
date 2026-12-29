"""Speech time without helpers. Every announcement script fires an `ai_builder_speech` event when it finishes talking
(name, seconds, characters). This listens for it and keeps two sensors up to date:

  sensor.ai_builder_speech_time_last   seconds the most recent announcement spoke
  sensor.ai_builder_speech_time_total  running total of seconds

The numbers are saved in the add-on's own data folder, so they survive restarts, and put back into Home Assistant whenever
it (re)connects. The sensors are plain states, so there is nothing to create or pick."""
import asyncio
import json
import logging
import time

log = logging.getLogger("speech_time")
LAST = "sensor.ai_builder_speech_time_last"
TOTAL = "sensor.ai_builder_speech_time_total"
MAX_SECS = 3600


class SpeechTime:
    def __init__(self, path):
        self.path = path
        self.data = {"last": 0.0, "total": 0.0, "count": 0, "name": "", "characters": 0, "measured": False, "at": ""}
        try:
            self.data.update(json.loads(open(path).read()))
        except (OSError, ValueError):
            pass

    def add(self, ev):
        """Take one event's data. Returns False when it is not usable."""
        try:
            secs = round(max(0.0, min(float(ev.get("seconds")), MAX_SECS)), 1)
        except (TypeError, ValueError):
            return False
        d = self.data
        d.update(last=secs, total=round(float(d.get("total") or 0) + secs, 1), count=int(d.get("count") or 0) + 1,
                 name=str(ev.get("name") or "")[:80], characters=int(float(ev.get("characters") or 0)),
                 measured=str(ev.get("measured")).lower() == "true", at=time.strftime("%Y-%m-%dT%H:%M:%S%z"))
        try:
            with open(self.path, "w") as f:
                json.dump(d, f)
        except OSError as e:
            log.warning("Could not save speech time: %s", e)
        return True

    def states(self):
        d = self.data
        base = {"unit_of_measurement": "s", "device_class": "duration", "icon": "mdi:account-voice"}
        return {
            LAST: (d["last"], dict(base, friendly_name="Speech time last", announcement=d["name"], characters=d["characters"],
                                   measured=d["measured"], finished=d["at"], state_class="measurement")),
            TOTAL: (d["total"], dict(base, friendly_name="Speech time total", announcements=d["count"], state_class="total_increasing")),
        }


async def publish(app, ha, st):
    for ent, (val, attrs) in st.states().items():
        await ha(app, "POST", "/states/" + ent, {"state": val, "attributes": attrs}, timeout=10)


async def listen(app, ha, ws_url, token, st):
    """Stays connected to Home Assistant's event stream for good, and puts the sensors back each time it connects."""
    while True:
        try:
            async with app["http"].ws_connect(ws_url, heartbeat=30) as ws:
                await ws.receive_json()
                await ws.send_json({"type": "auth", "access_token": token})
                if (await ws.receive_json()).get("type") != "auth_ok":
                    raise RuntimeError("WebSocket auth failed")
                await ws.send_json({"id": 1, "type": "subscribe_events", "event_type": "ai_builder_speech"})
                await publish(app, ha, st)
                async for m in ws:
                    try:
                        msg = json.loads(m.data)
                    except (TypeError, ValueError):
                        continue
                    if msg.get("type") == "event" and st.add((msg.get("event") or {}).get("data") or {}):
                        await publish(app, ha, st)
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 - Home Assistant restarting is normal; try again
            log.info("Speech time: waiting for Home Assistant (%s)", e)
        await asyncio.sleep(15)
