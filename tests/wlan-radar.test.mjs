import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PLAN, clonePlan, moveRoom, readPlan, roomIdOf, route, slug, snapDoor } from '../wlan-radar/plan.js';
import { Locator, MotionState, activity, linkResponse, pathExcess } from '../wlan-radar/locate.js';
import { MinuteLog, NO_DATA, QUIET, RoomTimeline, binRooms } from '../wlan-radar/history.js';
import { PacketReader, brokerUrl, connectPacket, publishPacket } from '../wlan-radar/mqtt.js';
import { WALKING, Walker, fillHistory, random, randomSpot, simulateRatio } from '../wlan-radar/simulate.js';
import { roomQuality } from '../wlan-radar/quality.js';

const plan = () => clonePlan(DEFAULT_PLAN);

test('Funkstrecke reagiert auf der Linie am stärksten und fällt mit dem Umweg', () => {
  const p = plan(), sensor = p.sensors[4];
  assert.equal(pathExcess({x:3, y:0}, {x:0, y:0}, {x:6, y:0}), 0);
  assert.equal(linkResponse(p, sensor, p.router), 1);
  assert.ok(linkResponse(p, sensor, {x:8, y:5.4}) > linkResponse(p, sensor, {x:6, y:7}));
  assert.ok(linkResponse(p, sensor, {x:6, y:7}) > linkResponse(p, sensor, {x:5, y:7}));
  assert.equal(activity(1), 1);
  assert.equal(activity(.3), 0);
  assert.equal(activity(null), null);
});

test('Ortung trifft gehende Personen meist im richtigen Raum', () => {
  const p = plan(), walker = new Walker(p), locator = new Locator(p);
  let hits = 0, count = 0;
  for (let i = 0; i < 4000; i++) {
    walker.step(.5);
    if (!walker.moving) continue;
    locator.update([...walker.readings().values()].map(r => activity(r.value / r.threshold)), .5);
    const sum = locator.belief.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-3);
    count++;
    if (p.rooms[locator.estimate().room].id === roomIdOf(p, walker.position)) hits++;
  }
  assert.ok(hits / count > .7, `Trefferquote ${hits / count}`);
});

test('Ausgefallene Sensoren verfälschen die Ortung nicht mit Nullen', () => {
  const p = plan(), locator = new Locator(p), before = [...locator.belief];
  locator.update(p.sensors.map(() => null), .5);
  assert.deepEqual([...locator.belief], before);
  for (let i = 0; i < 6; i++) locator.update([null, 2, .1, .1, null], .5);
  assert.equal(p.rooms[locator.estimate().room].id, 'kueche');
});

test('Anlernen verbessert die Trennung und bleibt bei unbrauchbaren Daten wirkungslos', () => {
  const p = plan(), rng = random(99), prints = {};
  for (const room of p.rooms) {
    prints[room.id] = Object.fromEntries(p.sensors.map(s => {
      let sum = 0;
      for (let n = 0; n < 60; n++) sum += activity(simulateRatio(p, s, randomSpot(room, rng), WALKING, rng));
      return [s.id, sum / 60];
    }));
  }
  const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
  assert.ok(mean(roomQuality(p, prints)) > mean(roomQuality(p)));
  assert.deepEqual([...new Locator(p, {kueche:{kueche:0, bad:0}}).responses[0]], [...new Locator(p).responses[0]]);
});

test('Ein Sensor mehr hilft: ohne Schlafzimmersensor bleibt der Raum unsicher', () => {
  const p = plan(), index = p.rooms.findIndex(r => r.id === 'schlafzimmer');
  const full = roomQuality(p)[index];
  p.sensors = p.sensors.filter(s => s.id !== 'schlafzimmer');
  assert.ok(roomQuality(p)[index] < full - .3);
});

test('Bewegungszustand überbrückt kurze Pausen', () => {
  const m = new MotionState();
  m.update(false, 0);
  assert.equal(m.update(true, 10), true);
  assert.equal(m.update(false, 13), false);
  assert.equal(m.moving, true);
  assert.equal(m.update(false, 15), true);
  assert.equal(m.moving, false);
  assert.equal(m.since, 15);
});

test('Minutenprotokoll: Höchstwert, Verschieben, Lücken und Serverformat', () => {
  const log = new MinuteLog(10);
  log.set('a', 100, .5);
  log.set('a', 100, 1.2);
  log.set('a', 100, .3);
  assert.equal(log.get('a', 100), 1.2);
  log.set('a', 103, .9);
  assert.equal(log.get('a', 100), 1.2);
  assert.equal(log.get('a', 101), null);
  assert.ok(log.merge({ende:102, werte:{a:'z.5', b:'a0.'}}));
  assert.equal(log.get('a', 100), 3.5);
  assert.equal(log.get('a', 102), .5);
  assert.equal(log.get('b', 100), 1);
  log.set('a', 200, 1);
  assert.equal(log.get('a', 103), null);
  for (const bad of [null, {}, {ende:'x', werte:{}}, {ende:5, werte:null}]) assert.equal(log.merge(bad), false);
});

test('Tagesverlauf ordnet Minuten Räumen zu und kennzeichnet Datenlücken', () => {
  const p = plan(), log = new MinuteLog(60);
  for (const s of p.sensors) log.set(s.id, 1000, s.id === 'bad' ? 2 : .4);
  for (const s of p.sensors) log.set(s.id, 1002, .4);
  const rooms = new RoomTimeline(p).all(log);
  assert.equal(p.rooms[rooms.at(-3)].id, 'bad');
  assert.equal(rooms.at(-2), NO_DATA);
  assert.equal(rooms.at(-1), QUIET);
  const bins = binRooms(rooms, p.rooms.length, 10);
  assert.equal(bins[2].reduce((a, b) => a + b, 0), 1);
  // Ein Raumwechsel wirkt sofort, die Minute davor zieht nicht nach.
  const change = new MinuteLog(20), rng = random(4);
  const stays = ['flur', 'flur', 'wohnzimmer', 'wohnzimmer', 'schlafzimmer', 'kueche'];
  stays.forEach((id, i) => {
    const room = p.rooms.find(r => r.id === id);
    for (let n = 0; n < 60; n++) {
      const at = randomSpot(room, rng);
      for (const s of p.sensors) change.set(s.id, 2000 + i, simulateRatio(p, s, at, WALKING, rng));
    }
  });
  assert.deepEqual([...new RoomTimeline(p).all(change)].slice(-stays.length).map(r => p.rooms[r].id), stays);
  const day = new MinuteLog();
  fillHistory(p, day, 5000);
  assert.ok(new RoomTimeline(p).all(day).every(room => room !== NO_DATA));
});

test('MQTT-Pakete: Länge, geteilte Nachrichten und Umlaute', () => {
  const packet = connectPacket({clientId:'x', user:'app', password:'ü'});
  assert.equal(packet[0], 0x10);
  assert.equal(packet[1], packet.length - 2);
  const long = 'ä'.repeat(5000);
  const bytes = new Uint8Array([...publishPacket('radar/plan', long), 0xD0, 0, ...publishPacket('radar/kueche/wert', '0.4')]);
  const reader = new PacketReader(), out = [];
  for (let i = 0; i < bytes.length; i += 777) out.push(...reader.push(bytes.subarray(i, i + 777)));
  assert.deepEqual(out.map(p => p.type), [3, 13, 3]);
  assert.equal(out[0].payload, long);
  assert.deepEqual([out[2].topic, out[2].payload], ['radar/kueche/wert', '0.4']);
  assert.throws(() => [...new PacketReader().push(Uint8Array.of(0x30, 255, 255, 255, 255, 255, 1))]);
});

test('Serveradresse wird ergänzt, unverschlüsselt geht nur lokal', () => {
  assert.equal(brokerUrl('radar.beispiel.de'), 'wss://radar.beispiel.de/mqtt');
  assert.equal(brokerUrl(' https://radar.beispiel.de '), 'wss://radar.beispiel.de/mqtt');
  assert.equal(brokerUrl('wss://x.de:8884/ws'), 'wss://x.de:8884/ws');
  assert.equal(brokerUrl('localhost:9001'), 'ws://localhost:9001/mqtt');
  assert.equal(brokerUrl('ws://192.168.1.5:9001'), null);
  assert.equal(brokerUrl(''), null);
});

test('Grundriss: Prüfung, Türen, Wege und Einrasten', () => {
  const p = plan();
  assert.deepEqual(readPlan(JSON.parse(JSON.stringify(p))), p);
  for (const bad of [null, {}, {rooms:[]}, {rooms:[{name:'x', x:0, y:0, w:NaN, h:1}], router:{x:0, y:0}}]) assert.equal(readPlan(bad), null);
  assert.equal(slug('Gästezimmer Süd!'), 'gaestezimmer-sued');
  assert.deepEqual(snapDoor(p, {x:4.3, y:3.4}), {distance:snapDoor(p, {x:4.3, y:3.4}).distance, vertical:true, x:4.2, y:3.4});
  const way = route(p, {x:1, y:1}, {x:8, y:6});
  assert.equal(way.length, 3);
  const room = p.rooms[1];
  moveRoom(p, room, 4.35, .1);
  assert.deepEqual([room.x, room.y], [4.2, 0]);
});
