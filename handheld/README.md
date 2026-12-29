# Handheld

Steuert den Laser-Handheld über Bluetooth: Snapshot und kontinuierliche Messung starten und stoppen, Ausrichtung ablesen und das iPhone als zweiten Lagesensor nutzen.

**Live:** https://sawa89.github.io/handheld/

„Ohne Gerät ausprobieren“ startet eine Simulation.

## Voraussetzungen

- **Am Handheld** läuft GMS_P Handheld mit eingerichtetem Bluetooth, und eine Messseite ist geöffnet.
- **Auf dem iPhone** kann Safari von sich aus kein Bluetooth. Die kostenlose Erweiterung [beacio](https://apps.apple.com/de/app/beacio/id6761301368) ergänzt es ab iOS 18:
  1. beacio installieren.
  2. Einstellungen, Apps, Safari, Erweiterungen, beacio: Erweiterung erlauben, „Andere Websites“ auf „Erlauben“.
  3. Die Seite in einem normalen Safari-Tab neu laden. Vom Home-Bildschirm aus geht es nicht, dort laufen keine Erweiterungen.
- **Alternativen:** der Browser [Bluefy](https://apps.apple.com/de/app/bluenet-web-ble-browser/id1492822055), auf Android und am PC Chrome oder Edge.

## Bedienung

1. „Handheld verbinden“ antippen und „GMS-Handheld“ auswählen.
2. Beide Geräte zeigen dieselbe Zahl. Am Handheld auf „Erlauben“ tippen.
3. Messen: „Snapshot“ für eine einzelne Messung, „Kontinuierlich starten“ für eine laufende. Der Handheld begrenzt sie auf die erlaubte Laserzeit.

**iPhone als Referenz:** Das iPhone flach auf das Rohr legen, die Oberkante in Blickrichtung des Handhelds. Handheld ausrichten, „Nullen“ antippen, beide kurz ruhig lassen. Ab dann zählt die Ausrichtung relativ zum iPhone, auch wenn sich das Rohr bewegt. Die Vertikalachse driftet, weil beide Sensoren ohne Kompass arbeiten. Deshalb alle paar Minuten neu nullen.

## Sicherheit

Der Laser hat die Klasse 3B. Alle am Rohr brauchen eine Schutzbrille.

- Ohne Freigabe am Handheld nimmt er keinen Befehl an.
- Die Seite meldet sich mehrmals pro Sekunde. Bleibt das 1,5 s aus, etwa weil die Verbindung abreißt oder das Display ausgeht, beendet der Handheld die kontinuierliche Messung.
- Ein Start wird nie wiederholt und nach 5 s ohne Bestätigung zurückgenommen. Ein Stopp wird wiederholt, bis er ankommt.
- „Stoppen“ auf dem iPhone ersetzt keinen Not-Halt.

## Technik

Die Seite kommt ohne Bibliotheken und ohne Build aus. Es werden keine Daten gespeichert oder ins Internet gesendet.

| Datei | Aufgabe |
|---|---|
| `protocol.js` | Nachrichten, Winkelumrechnung, Sendereihenfolge |
| `session.js` | Ablauf: anmelden, in Verbindung bleiben, Status deuten, Befehle |
| `link.js` | Verbindung über Web Bluetooth, verbindet sich 25 s lang selbst neu |
| `motion.js` | Lagesensor des iPhones |
| `bore.js` | Blick ins Rohr |
| `simulate.js` | Handheld zum Ausprobieren |
| `app.js` | Oberfläche |

Der Handheld bietet den Dienst `9d3a0001-5c1e-4b7a-8f26-2e6b7c14d9a5` an. Beide Richtungen übertragen Textzeilen, die mit `\n` enden und beliebig zerteilt ankommen können.

| Zum Handheld (`9d3a0002-…`) | Bedeutung |
|---|---|
| `HELLO;1234` | Anmelden mit einem Code, den die Seite würfelt |
| `ALIVE` | Noch da, keine Referenz |
| `Roll;Pitch;Yaw;-1;-1;-1;-1;-1` | Noch da, Lage als Referenz in Grad. Format des IMU-Dongles der stationären GMS_P |
| `SNAPSHOT`, `START`, `STOP`, `TARE` | Messen, stoppen, nullen |
| `BYE` | Abmelden |

| Vom Handheld (`9d3a0003-…`) | Bedeutung |
|---|---|
| `{"code", "access", "ready", "measuring", "laser", "blocked", "reference", "pitch", "yaw", "pitchTolerance", "yawTolerance"}` | Status, alle 200 ms. `access` ist `waiting`, `granted` oder `refused` |
| `{"code", "notice"}` | Hinweis zum Anzeigen |

Trägt ein Status einen fremden Code, ist der Handheld gerade mit einem anderen Gerät verbunden.

## Tests

```sh
node --test
```
