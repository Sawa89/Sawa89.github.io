# Server für das WLAN-Radar

Zwei kleine Container auf dem VPS: Mosquitto als MQTT-Broker und ein Dienst, der den Tagesverlauf aufzeichnet. Das nativ installierte Caddy nimmt Verbindungen über HTTPS an und reicht sie weiter. Kein zusätzlicher Port muss geöffnet werden.

## 1. Subdomain anlegen

Bei Ionos einen A-Eintrag (und AAAA, falls der Server IPv6 hat) für zum Beispiel `radar.meine-domain.de` auf die Adresse des VPS setzen.

## 2. Ordner auf den Server holen

```sh
git clone --depth 1 https://github.com/Sawa89/Sawa89.github.io /tmp/radar
sudo cp -r /tmp/radar/wlan-radar/einrichtung/server /opt/wlan-radar
cd /opt/wlan-radar
```

## 3. Passwörter vergeben

Drei Benutzer mit getrennten Rechten: `sensor`, `app` und `verlauf`. Jeder Befehl fragt nach einem Passwort.

```sh
sudo touch mosquitto/passwoerter
mp() { sudo docker run --rm -it -v "$PWD/mosquitto:/mosquitto/config" eclipse-mosquitto:2 mosquitto_passwd "$@"; }
mp /mosquitto/config/passwoerter sensor
mp /mosquitto/config/passwoerter app
mp /mosquitto/config/passwoerter verlauf
sudo chown 1883:1883 mosquitto/passwoerter mosquitto/rechte
sudo chmod 600 mosquitto/passwoerter mosquitto/rechte
```

Das Passwort von `verlauf` zusätzlich in die Datei `.env` schreiben:

```sh
echo 'VERLAUF_PASSWORT=...' | sudo tee .env >/dev/null && sudo chmod 600 .env
```

## 4. Starten

```sh
sudo docker compose up -d --build
sudo docker compose logs -f
```

## 5. Caddy erweitern

Den Block aus `Caddyfile.beispiel` mit der eigenen Subdomain in `/etc/caddy/Caddyfile` ergänzen und neu laden:

```sh
sudo systemctl reload caddy
```

## Prüfen

Im WLAN-Radar unter **Einrichten** die Subdomain, den Benutzer `app` und sein Passwort eintragen. Steht dort „Verbunden“, funktioniert der Weg vom Browser bis zum Broker. Danach die Sensoren flashen.

Auf dem Server zeigt dieser Befehl alle eingehenden Werte:

```sh
sudo docker compose exec mosquitto mosquitto_sub -u app -P 'PASSWORT' -t 'radar/#' -v
```

## Daten löschen

```sh
sudo docker compose down --volumes
```

Das entfernt den Verlauf und den auf dem Server gespeicherten Grundriss.
