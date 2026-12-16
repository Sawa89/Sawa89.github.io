# Sensorfusion

Web-App für den iPhone-Home-Bildschirm: kombiniert Beschleunigungssensor, Gyroskop, Kompass und GPS zu Lage & Kurs, Strecke, Bewegung, Kräften (G-G-Diagramm), einem Fusionsvergleich und einem Vibrationsspektrum. Aufnahmen lassen sich speichern, abspielen und exportieren.

**Live:** https://sawa89.github.io/sensorfusion/

## Auf den Home-Bildschirm

1. Den Link in **Safari** öffnen.
2. Teilen → „Zum Home-Bildschirm“ → Hinzufügen.
3. App über das Icon öffnen, „Sensoren starten“ tippen, Bewegung & Ausrichtung sowie Standort erlauben.

## Strecke

Kalman-Filter mit konstanter Geschwindigkeit (Ost/Nord) in einer lokalen Tangentialebene:

- **Messungen:** GPS-Position (σ aus der gemeldeten Genauigkeit), GPS-Doppler-Tempo + Kurs als Geschwindigkeitsvektor, Stillstand aus den Bewegungssensoren als Nullgeschwindigkeit (ZUPT).
- **Prozessrauschen** passt sich dem erkannten Zustand an (abgelegt, gehen, laufen, Fahrzeug).
- **Ausreißer** werden über die Mahalanobis-Distanz verworfen; nach fünf in Folge setzt der Filter neu auf.
- **Ohne GPS** (> 3 s ohne Fix ≤ 30 m): Koppelnavigation mit Kadenz × Schrittlänge. Die Schrittlänge wird laufend aus GPS-Tempo / Kadenz kalibriert, die Richtung per Gyro-Gierrate nachgeführt. Im Fahrzeug bleibt das Tempo bis 120 s erhalten.
- **Strecke** = ∫|v| dt, nur wenn Schritte oder Doppler-Tempo die Bewegung bestätigen. So summiert GPS-Rauschen im Stand keine Phantommeter auf.
- **Anstieg** aus geglätteter GPS-Höhe mit 3 m Hysterese.

Synthetischer Test (300 s Gehen = 420 m, GPS-Rauschen 3 m, 30 s GPS-Ausfall): Filter 416 m, Summe der Roh-GPS-Abstände 1 732 m.

## Aufnahme und Wiedergabe

- Gespeichert werden die **Rohdaten** (Beschleunigung, Drehrate, lineare Beschleunigung, Lage aus deviceorientation, Kompass mit voller Abtastrate, dazu jeder GPS-Fix) in IndexedDB, in 5-s-Blöcken.
- Die Wiedergabe schickt die Rohdaten erneut durch die komplette Rechenkette. Filter τ und Bezugslage lassen sich währenddessen ändern.
- Spulen nutzt Zwischenstände alle 60 s, Tempo 1× bis 32×.
- Export: **CSV** (berechnete Werte mit 20 Hz), **Rohdaten-CSV** (wieder importierbar), **GPX** (gefilterter Weg).

## Ton aus dem Vibrationsspektrum

- Bis zu sechs Spektralspitzen (lokale Maxima ab 0,5 Hz, höchstens 24 dB unter der stärksten, Frequenz parabolisch interpoliert) steuern je einen Sinus-Oszillator (Web Audio).
- Tonhöhe = Schwingfrequenz × 64, × 128 oder × 256 (6, 7 oder 8 Oktaven). Die Intervalle zwischen den Teiltönen bleiben wie in der Messung.
- Lautstärke der Teiltöne nach relativer Amplitude; die Gesamtlautstärke folgt dem RMS und schnell der momentanen Beschleunigung, Schritte werden so als Puls hörbar. Unter 0,02 m/s² RMS bleibt es still.
- Funktioniert auch bei der Wiedergabe von Aufnahmen. `navigator.audioSession.type = 'playback'` lässt den Ton auch bei aktivem Stummschalter spielen (wo iOS das unterstützt).

## Weitere Technik

- Komplementärfilter auf dem Schwerevektor (Gyro-Prädiktion, Beschleunigungs-Korrektur mit adaptiver Gewichtung bei ≠ 1 g).
- Kurs aus Gierrate um die Hochachse, gestützt durch den Kompass; GPS-Kurs als Vergleich.
- Vorzeichen von Beschleunigung, Gyro und Gierrate werden zur Laufzeit geprüft (iOS/Android unterscheiden sich), Gyro-Bias im Stillstand nachgeführt.
- FFT (256 Punkte, Hann-Fenster) über alle drei Achsen der linearen Beschleunigung.
- Service Worker für den Offline-Betrieb.
- `?debug` an der Adresse legt `S` (Zustand), `A` (App) und `dbg` (Funktionen) in die Konsole.

Bezugslage: **Aufrecht** (Blick durch das Gerät, z. B. Autohalterung), **Flach** (Oberkante zeigt nach vorn) oder **Nullen** (aktuelle Lage = 0°).

Hinweis: iOS pausiert Web-Apps im Hintergrund. Die Messung läuft nur bei geöffneter App; das Display bleibt dafür an.
