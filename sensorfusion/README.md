# Sensorfusion

Web-App für den iPhone-Home-Bildschirm: kombiniert Beschleunigungssensor, Gyroskop, Kompass und GPS zu Lage & Kurs, Bewegung, Kräften (G-G-Diagramm), einem Fusionsvergleich und einem Vibrationsspektrum.

**Live:** https://sawa89.github.io/sensorfusion/

## Auf den Home-Bildschirm

1. Den Link in **Safari** öffnen.
2. Teilen → „Zum Home-Bildschirm“ → Hinzufügen.
3. App über das Icon öffnen, „Sensoren starten“ tippen, Bewegung & Ausrichtung sowie Standort erlauben.

## Technik

- Komplementärfilter auf dem Schwerevektor (Gyro-Prädiktion, Beschleunigungs-Korrektur mit adaptiver Gewichtung bei ≠ 1 g), Zeitkonstante τ live einstellbar.
- Kurs aus Gierrate um die Hochachse, gestützt durch den Kompass; GPS-Kurs als Vergleich.
- Vorzeichen von Beschleunigung, Gyro und Gierrate werden zur Laufzeit geprüft (iOS/Android unterscheiden sich), Gyro-Bias im Stillstand nachgeführt.
- Schritte aus der vertikalen Beschleunigung im Erdrahmen, Schrittlänge = GPS-Tempo / Kadenz.
- FFT (256 Punkte, Hann-Fenster) über alle drei Achsen der linearen Beschleunigung.
- Aufnahme mit 20 Hz, Export als CSV. Service Worker für den Offline-Betrieb.
- `?debug` an der Adresse legt den internen Zustand als `window.S` in die Konsole.

Bezugslage: **Aufrecht** (Blick durch das Gerät, z. B. Autohalterung), **Flach** (Oberkante zeigt nach vorn) oder **Nullen** (aktuelle Lage = 0°).
