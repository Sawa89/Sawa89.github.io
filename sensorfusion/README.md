# Sensorfusion

Web-App für den iPhone-Home-Bildschirm: kombiniert Beschleunigungssensor, Gyroskop, Kompass und GPS zu Lage & Kurs, Strecke, Bewegung, Kräften (G-G-Diagramm), einem Fusionsvergleich und einem Vibrationsspektrum. Aufnahmen lassen sich speichern, abspielen und exportieren.

**Live:** https://sawa89.github.io/sensorfusion/

## Auf den Home-Bildschirm

1. Den Link in **Safari** öffnen.
2. Teilen → „Zum Home-Bildschirm“ → Hinzufügen.
3. App über das Icon öffnen. Für Messungen ohne Ort „GPS für die Strecke nutzen“ abwählen. „Sensoren starten“ antippen und die Sensoren freigeben.

## Ausprobieren

Die **Vorschau** zeigt drei Minuten simulierte Daten. **Demo** setzt die Simulation fort, ohne Standort oder Bewegungssensoren anzufragen. **Beenden** kehrt zur Vorschau zurück. Während einer Aufnahme zuerst **Stopp** drücken. Nur Aufnahmen lassen sich nach dem Beenden wieder öffnen.

- **Spur** zeigt die gefilterte Strecke. Ziehe waagerecht zum Drehen, wechsle zu 2D für die Nordansicht oder tippe einen Punkt an. Die Grundfläche der 3D-Spur zeigt den Weg. Farbe und Profilhöhe stehen für den gewählten Messwert. Nur bei „Höhe“ stellt das Profil die geglättete GPS-Höhe dar. Die Skala passt sich der Messung an. Ohne Position oder bei weniger als 3 m Abstand vom ersten Punkt zeigt die App ein Zeitprofil.
- **Kräfte** zeigt den Betrag der linearen Beschleunigung ohne Schwerkraft in g. „Drehung“ misst die Drehrate um alle drei Geräteachsen in °/s. „Takt“ zeigt die geschätzten Schritte pro Minute. Vibrationen und einzelne Stöße können die Schritterkennung beeinflussen.
- **Highlights** springen zu den Spitzen der einzelnen Messgrößen. Bewege den Zeiger im Verlauf zum Erkunden. Bei laufender Messung lassen sich frühere Werte der Spur ansehen, während die übrigen Instrumente weiterlaufen. Bei einer Wiedergabe pausiert die Auswahl alle Anzeigen am gewählten Zeitpunkt.
- **Instrumente** enthält den Horizont, die klassische Streckendarstellung mit Rohpunkten und gekoppelten Abschnitten, die Bewegungserkennung, das G-G-Diagramm und den Filtervergleich.
- **Spektrum** zeigt den Frequenzverlauf der letzten 24 Sekunden über dem bisherigen FFT-Diagramm. Eine waagerechte Linie steht für eine gleichbleibende Frequenz. Die Farbe zeigt die Amplitude auf einer logarithmischen Skala. Tippen oder Ziehen liest den Messwert an einer relativen Zeit und Frequenz aus. Das erste Spektrum braucht 256 Messwerte, bei 60 Hz etwa 4,3 Sekunden.
- **Aufnahmen** öffnet lokal gespeicherte Messungen und den Rohdatenimport. Beim Teilen eines Exports können Standort und Zeit enthalten sein.

### Experiment mit drei Marken

1. Starte die Sensoren und bei Bedarf eine Aufnahme. Trage das Gerät für beide Abschnitte an derselben Stelle.
2. Tippe auf **Marke**, gehe 20 Sekunden auf ebenem Boden und tippe erneut. Gehe anschließend 20 Sekunden auf einem anderen Untergrund und setze die dritte Marke.
3. Unter **Highlights → Abschnitte vergleichen** stehen Dauer, Schritte, Beschleunigungsspitze, Effektivwert (RMS) und bei vorhandener Position die Strecke. Der RMS misst die mittlere Stärke der Bewegung am Gerät. Halterung und Tempo beeinflussen die Messung ebenfalls.

Die Übersicht behält pro 0,25 Sekunden den stärksten Impuls mit seinen Begleitwerten. Bei über 7 200 Punkten verdoppelt sich die Fensterbreite. Die Extremwerte aller Kanäle und der zeitgewichtete RMS der Abschnitte werden vor der Verdichtung aus einzelnen Messwerten ermittelt. Die vollständigen Rohdaten einer Aufnahme bleiben davon unberührt.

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
- Spulen nutzt Zwischenstände alle 60 s und berechnet die jüngste Spektrogrammhistorie neu. Tempo 1× bis 32×.
- Export: **CSV** (berechnete Werte mit 20 Hz), **Rohdaten-CSV** (wieder importierbar, mit Marken und Demo-Kennung in der Kommentarzeile, ältere Dateien ohne Marken bleiben lesbar), **GPX** (gefilterter Weg).

## Ton aus dem Vibrationsspektrum

- Bis zu sechs Spektralspitzen (lokale Maxima ab 0,5 Hz, höchstens 24 dB unter der stärksten, Frequenz parabolisch interpoliert) steuern je einen Sinus-Oszillator (Web Audio).
- Tonhöhe = Schwingfrequenz × 64, × 128 oder × 256 (6, 7 oder 8 Oktaven). Die Intervalle zwischen den Teiltönen bleiben wie in der Messung.
- Lautstärke der Teiltöne nach relativer Amplitude; die Gesamtlautstärke folgt dem RMS und schnell der momentanen Beschleunigung, Schritte werden so als Puls hörbar. Unter 0,02 m/s² RMS bleibt es still.
- Funktioniert auch bei der Wiedergabe von Aufnahmen. `navigator.audioSession.type = 'playback'` lässt den Ton auch bei aktivem Stummschalter spielen (wo iOS das unterstützt).

## Musik: Lautstärke per Bewegung

Der Reiter **Musik** spielt den Beispiel-Track (`beispiel.mp3`, eigenes Stück, 77 s, Endlosschleife) oder eine eigene Audiodatei über die aktuelle Ausgabe, also auch über einen verbundenen Bluetooth-Lautsprecher. Die Bewegung regelt die Lautstärke:

- **Drehen:** Das iPhone flach halten und wie einen Drehknopf drehen. Der Gierwinkel aus dem Gyroskop wirkt nur bei flacher Lage, 270° entsprechen dem ganzen Bereich bis zur Obergrenze.
- **Neigen:** Nach vorn kippen macht lauter, nach hinten leiser, bis zu 40 % pro Sekunde. Bezug ist die Lage unter **Instrumente** (aufrecht, flach oder genullt), mit ±8° Totzone.
- **Tempo:** Grundlautstärke plus einem Anteil aus GPS-Tempo (bis 120 km/h) oder Schrittfrequenz, dazu etwas Vibration (RMS). Geglättet über etwa 1,5 s.
- **Schütteln:** Drei kräftige Ausschläge über 1,4 g innerhalb einer Sekunde schalten stumm und wieder laut. Beim Gehen oder Laufen ist das abgeschaltet.
- Die **Obergrenze** begrenzt jeden Modus. Die Verstärkung folgt dem Quadrat des Reglerwerts, damit die Skala sich gleichmäßiger anhört.

Grenzen: Eine Web-App kann unter iOS nur ihre eigene Wiedergabe regeln. Die Systemlautstärke und Musik aus anderen Apps (Spotify, Apple Music) bleiben unberührt. Die Datei wird zum Abspielen vollständig dekodiert, deshalb gilt eine Grenze von 80 MB. Im Hintergrund oder bei gesperrtem Display pausiert iOS Ton und Sensoren.

## Weitere Technik

- Komplementärfilter auf dem Schwerevektor (Gyro-Prädiktion, Beschleunigungs-Korrektur mit adaptiver Gewichtung bei ≠ 1 g).
- Kurs aus Gierrate um die Hochachse, gestützt durch den Kompass; GPS-Kurs als Vergleich.
- Vorzeichen von Beschleunigung, Gyro und Gierrate werden zur Laufzeit geprüft (iOS/Android unterscheiden sich), Gyro-Bias im Stillstand nachgeführt.
- FFT (256 Punkte, Hann-Fenster) über alle drei Achsen der linearen Beschleunigung.
- Service Worker für den Offline-Betrieb.
- `?debug` an der Adresse legt `S` (Zustand), `A` (App) und `dbg` (Funktionen) in die Konsole.

Bezugslage: **Aufrecht** (Blick durch das Gerät, z. B. Autohalterung), **Flach** (Oberkante zeigt nach vorn) oder **Nullen** (aktuelle Lage = 0°).

Lass die App im Vordergrund. Wenn der Browser es unterstützt, hält die App das Display während der Messung wach. Bei gesperrtem Display oder im Hintergrund können Daten fehlen.

## Entwicklung

Kein Build und keine externen Laufzeitbibliotheken. Im Repository-Stamm startet `python3 -m http.server 8000` den lokalen Server. Öffne anschließend [die Vorschau](http://localhost:8000/sensorfusion/?debug). Für eigene Sensoren auf dem iPhone die HTTPS-Adresse verwenden.

- `node --test tests/telemetry.test.js` prüft Spitzen, Datenlücken, Verdichtung, Markenauswertung und den Spektrogrammpuffer.
- `telemetry.js` sammelt die Zeitreihe unabhängig von der Wiedergabeposition. `studio.js` zeichnet Spur, Verlauf und Spektrogramm. Die bestehende Rechenkette, Geräteanbindung und Aufnahmen stehen in `index.html`.
- Nach Änderungen an den ausgelieferten Dateien die Cache-Version in `sw.js` erhöhen und neue statische Dateien in die Liste aufnehmen. Aufnahmen liegen separat in IndexedDB.
