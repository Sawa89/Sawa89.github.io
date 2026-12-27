# WLAN-Radar

Zeigt auf dem Grundriss der Wohnung, in welchem Raum sich gerade etwas bewegt, und zeichnet die letzten 24 Stunden auf. Gemessen wird über das WLAN, ohne Kamera und ohne Mikrofon.

**Live:** https://sawa89.github.io/wlan-radar/

Ohne eigene Sensoren läuft eine Simulation mit einem Beispielgrundriss.

## So funktioniert es

Wer sich bewegt, verändert die Reflexionen des Funksignals. ESP32-Platinen können diese Veränderung messen (Channel State Information, CSI). Browser haben darauf keinen Zugriff, deshalb braucht es eigene Sensoren.

```
Router  ))))  ESP32 je Raum  ──wss──▶  Caddy ▶ Mosquitto (VPS)  ──wss──▶  WLAN-Radar im Browser
                                            └▶ verlauf.py (24 Stunden)
```

Jeder Sensor pingt den Router an und bewertet die Funkstrecke dazwischen mit [ESPectre](https://esphome.io/components/espectre/). Die Seite kombiniert alle Strecken zu einem Ort. Alle Verbindungen laufen verschlüsselt über Port 443. Eine HTTPS-Seite darf keine unverschlüsselte Verbindung ins Heimnetz öffnen, deshalb der Weg über den eigenen Server.

## Einrichten

1. **Sensoren:** eine Platine mit ESP32-C6 oder ESP32-S3 pro Raum, dazu je ein USB-Netzteil. ESP32-C3 und der ursprüngliche ESP32 gehen auch. Am besten liegt der Raum zwischen Sensor und Router. Ein Signal zwischen −40 und −70 dBm ist gut.
2. **Grundriss:** Räume, Türen, Router und Sensoren eintragen. Die Liste darunter schätzt, welche Räume sich mit diesen Plätzen unterscheiden lassen.
3. **Server:** [einrichtung/server](einrichtung/server/README.md) auf dem VPS starten und Caddy um einen Block ergänzen.
4. **Firmware:** [sensor.yaml](einrichtung/sensor.yaml) und [secrets.beispiel.yaml](einrichtung/secrets.beispiel.yaml) in einen Ordner kopieren, die zweite Datei in `secrets.yaml` umbenennen und ausfüllen.

   ```sh
   pip install esphome
   esphome run sensor.yaml                             # erster Sensor per USB
   esphome -s raum bad -s name Bad run sensor.yaml     # nächster Sensor
   ```

   Beim ersten Start darf sich kurz nichts bewegen, dann stellt sich die Schwelle ein.
5. **Verbinden:** unter „Einrichten“ Subdomain, Benutzer `app` und Passwort eingeben.
6. **Anlernen:** jeden Raum 30 Sekunden ablaufen. So lernt die Ortung, wie Wände und Möbel das Signal verändern.

Auf dem iPhone: Link in Safari öffnen, Teilen, „Zum Home-Bildschirm“.

## Grenzen

- Erkannt wird Bewegung, keine Anwesenheit. Wer still sitzt oder schläft, bleibt unsichtbar.
- Personen werden weder erkannt noch gezählt. Bewegen sich mehrere in verschiedenen Räumen, zeigt die Karte nur einen Ort.
- Die Ortung ist auf Räume ausgelegt. Der helle Fleck im Raum ist eine grobe Schätzung.
- Haustiere, Ventilatoren und Bewegung hinter dünnen Wänden können Fehlmeldungen auslösen.
- Nicht als Alarmanlage oder Notfallsystem geeignet.

## Datenschutz

Der Tagesverlauf zeigt, wann jemand zu Hause ist. Grundriss, Messwerte und Verlauf liegen deshalb nur auf dem eigenen Server und im Browser, nicht in diesem öffentlichen Repo. Zugangsdaten speichert der Browser unverschlüsselt für alle Seiten unter `sawa89.github.io`. Mitbewohner und Gäste sollten wissen, dass gemessen wird.

## Ortung

- **Modell:** Eine Strecke reagiert mit `exp(−Umweg / 0,9 m)` auf Bewegung. Der Umweg ist der Weg Router → Person → Sensor minus der direkten Strecke. Dazu kommt ein fester Anteil durch Reflexionen, am größten im Raum des Sensors.
- **Messwert:** Bewegungswert geteilt durch Schwelle, abzüglich Ruhepegel. 1 bedeutet genau Schwelle.
- **Filter:** Bayes-Filter auf einem 25-cm-Raster. Pro Zelle wird die unbekannte Bewegungsstärke geschätzt und das Muster aller Strecken verglichen. Zwischen zwei Messungen verteilt sich die Wahrscheinlichkeit mit Gehtempo. Ausgefallene Sensoren bleiben außen vor.
- **Angelernte Räume** korrigieren das Modell um einen Faktor je Strecke und Raum.
- **In der Simulation** (sechs Räume, fünf Sensoren, zufällige Wandeinflüsse) liegt eine gehende Person in 93 % der Messungen im richtigen Raum, angelernt in 96 %. Das Modell und die Simulation teilen dieselbe Physik, in einer echten Wohnung wird es schlechter sein.

## MQTT-Themen

| Thema | Inhalt |
|---|---|
| `radar/<raum>/wert` | Bewegungswert 0 bis 1, zweimal pro Sekunde |
| `radar/<raum>/schwelle` | Schwelle für Bewegung |
| `radar/<raum>/bewegt` | `ON` oder `OFF` |
| `radar/<raum>/status` | `online` oder `offline` |
| `radar/<raum>/rssi` | Signalstärke in dBm |
| `radar/<raum>/kalibriert_gerade` | `ON`, solange die Schwelle bestimmt wird |
| `radar/<raum>/kalibrieren` | Befehl `PRESS`: Schwelle neu bestimmen |
| `radar/plan` | Grundriss und angelernte Räume, gemeinsam für alle Geräte |
| `radar/verlauf` | Höchstwerte je Minute, Format in `verlauf.py` |

## Entwicklung

Kein Build und keine externen Bibliotheken. `python3 -m http.server 8000` im Repository-Stamm starten und [die Seite](http://localhost:8000/wlan-radar/?debug) öffnen. `?debug` legt den Zustand als `radar` in die Konsole.

- `node --test tests/wlan-radar.test.mjs`
- `plan.js` Grundriss, `locate.js` Ortung, `history.js` Tagesverlauf, `mqtt.js` Verbindung, `simulate.js` Simulation, `quality.js` Bewertung der Sensorplätze: ohne DOM.
- `sources.js` Datenquellen, `drawing.js`, `editor.js`, `timeline.js` Anzeige, `app.js` Ablauf.

Schrift: Barlow Semi Condensed, [SIL Open Font License](fonts/OFL-Barlow.txt).
