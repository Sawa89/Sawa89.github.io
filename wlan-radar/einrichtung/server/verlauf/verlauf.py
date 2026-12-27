"""Zeichnet pro Sensor und Minute den höchsten Bewegungswert der letzten 24 Stunden auf.

Der Verlauf liegt als gespeicherte MQTT-Nachricht (retained) auf radar/verlauf, damit die
Web-App ihn beim Öffnen sofort erhält. Format:

    {"ende": 29712345, "werte": {"kueche": "04c.."}}

"ende" ist die letzte Minute (Unixzeit / 60). Jedes Zeichen steht für eine Minute: Messwert
geteilt durch Schwelle, mal zehn, zur Basis 36. Ab "a" (10) gab es Bewegung, "." heißt keine Daten.
"""

import json
import os
import threading
import time
from pathlib import Path

import paho.mqtt.client as mqtt

PREFIX = "radar"
MINUTES = 24 * 60
MAX_LEVEL = 35
MAX_QUIET_LEVEL = 9
MOTION_LEVEL = 10
MAX_SENSORS = 32
DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"
NO_DATA = "."


def current_minute() -> int:
    return int(time.time() // 60)


class History:
    """Ringpuffer mit einem Zeichen pro Minute und Sensor."""

    def __init__(self, end: int):
        self.end = end
        self.rows: dict[str, list[str]] = {}

    def advance(self, minute: int) -> None:
        step = min(minute - self.end, MINUTES)
        if step <= 0:
            return
        for sensor, row in list(self.rows.items()):
            self.rows[sensor] = row[step:] + [NO_DATA] * step
            if all(c == NO_DATA for c in self.rows[sensor]):
                del self.rows[sensor]
        self.end = minute

    def record(self, sensor: str, level: int) -> None:
        if sensor not in self.rows:
            if len(self.rows) >= MAX_SENSORS:
                return
            self.rows[sensor] = [NO_DATA] * MINUTES
        row = self.rows[sensor]
        if row[-1] == NO_DATA or level > DIGITS.index(row[-1]):
            row[-1] = DIGITS[level]

    def to_json(self) -> str:
        return json.dumps({"ende": self.end, "werte": {s: "".join(r) for s, r in self.rows.items()}})

    @classmethod
    def from_json(cls, text: str) -> "History":
        data = json.loads(text)
        history = cls(int(data["ende"]))
        for sensor, row in data["werte"].items():
            if len(row) == MINUTES:
                history.rows[sensor] = list(row)
        return history


class Recorder:
    def __init__(self, file: Path):
        self.file = file
        self.lock = threading.Lock()
        self.thresholds: dict[str, float] = {}
        self.moving: dict[str, bool] = {}
        self.history = self._load()

    def _load(self) -> History:
        try:
            return History.from_json(self.file.read_text())
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return History(current_minute())

    def handle(self, topic: str, payload: str) -> None:
        parts = topic.split("/")
        if len(parts) != 3:
            return
        _, sensor, key = parts
        with self.lock:
            if key == "bewegt":
                self.moving[sensor] = payload == "ON"
            elif key == "status" and payload != "online":
                self.moving[sensor] = False
            elif key == "schwelle":
                self._store_threshold(sensor, payload)
            elif key == "wert":
                self._store_value(sensor, payload)

    def _store_threshold(self, sensor: str, payload: str) -> None:
        value = parse_number(payload)
        if value is not None and value > 0:
            self.thresholds[sensor] = value

    def _store_value(self, sensor: str, payload: str) -> None:
        value = parse_number(payload)
        if value is None:
            return
        moving = self.moving.get(sensor, False)
        threshold = self.thresholds.get(sensor)
        ratio = value / threshold if threshold else float(moving)
        level = min(MAX_LEVEL, max(0, int(ratio * 10 + 1e-6)))
        level = max(MOTION_LEVEL, level) if moving else min(MAX_QUIET_LEVEL, level)
        self.history.advance(current_minute())
        self.history.record(sensor, level)

    def snapshot(self) -> str:
        with self.lock:
            self.history.advance(current_minute())
            return self.history.to_json()

    def save(self, text: str) -> None:
        self.file.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.file.with_suffix(".neu")
        temporary.write_text(text)
        temporary.replace(self.file)


def parse_number(text: str) -> float | None:
    try:
        value = float(text)
    except ValueError:
        return None
    return value if value == value and abs(value) != float("inf") else None


def main() -> None:
    recorder = Recorder(Path(os.environ.get("DATEI", "/daten/verlauf.json")))
    interval = float(os.environ.get("INTERVALL", "60"))

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="radar-verlauf")
    client.username_pw_set(os.environ["MQTT_USER"], os.environ["MQTT_PASSWORD"])
    client.on_connect = lambda c, *_: c.subscribe(f"{PREFIX}/+/+")
    client.on_message = lambda _c, _u, m: recorder.handle(m.topic, m.payload.decode("utf-8", "replace"))
    client.connect_async(os.environ.get("MQTT_HOST", "localhost"), int(os.environ.get("MQTT_PORT", "1883")))
    client.loop_start()

    while True:
        time.sleep(interval)
        text = recorder.snapshot()
        recorder.save(text)
        if client.is_connected():
            client.publish(f"{PREFIX}/verlauf", text, retain=True)


if __name__ == "__main__":
    main()
