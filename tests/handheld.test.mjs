import test from 'node:test';
import assert from 'node:assert/strict';
import { LineReader, Outbox, Stillness, angleRecord, newCode, normalize, phoneAngles } from '../handheld/protocol.js';
import { BluetoothLink } from '../handheld/link.js';
import { Session } from '../handheld/session.js';
import { SimulatedLink } from '../handheld/simulate.js';
import { BAND, ringRadius } from '../handheld/bore.js';

const near = (actual, expected, tolerance = .01) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} statt ${expected}`);

/** Sitzung mit einer Uhr und einer Verbindung, die beide der Test steuert. */
function setup() {
  let now = 100000;
  const sent = [];
  let link;
  class Link {
    constructor(handlers) { Object.assign(this, handlers); link = this; }
    async open() { this.onState('open'); }
    command(line) { sent.push(line); }
    state(line) { sent.push(line); }
    async close() { sent.push('BYE'); }
  }
  const session = new Session(Link, {now:() => now});
  const status = values => link.onLine(JSON.stringify({
    code:session.code, access:'granted', ready:true, measuring:false, laser:false, blocked:false, reference:false,
    pitch:0, yaw:0, pitchTolerance:3, yawTolerance:3, ...values
  }));
  /** Lässt Zeit vergehen, in der sich der Handheld wie am Gerät regelmäßig meldet. */
  const pass = (ms, {answer = {}, angles} = {}) => {
    for (const end = now + ms; now < end;) {
      now += 100;
      if (angles) session.setAngles(typeof angles === 'function' ? angles(now) : angles);
      if (answer) status(answer);
      session.tick();
    }
  };
  return {session, sent, status, pass, get link() { return link; }, take:() => sent.splice(0)};
}

test('Zeilen kommen heil an, auch wenn Bluetooth einen Umlaut zerschneidet', () => {
  const bytes = new TextEncoder().encode('{"notice":"Prüfen"}\r\n{"code":"1"}\nRest'), reader = new LineReader(), lines = [];
  for (const byte of bytes) lines.push(...reader.push(Uint8Array.of(byte)));
  assert.deepEqual(lines, ['{"notice":"Prüfen"}', '{"code":"1"}']);
});

test('Winkel haben das Format des IMU-Dongles', () => {
  assert.equal(angleRecord({roll:1, pitch:-2.345, yaw:180}), '1.00;-2.35;180.00;-1;-1;-1;-1;-1');
  assert.match(newCode(), /^\d{4}$/);
});

test('Lage des iPhones: Oberkante hoch ist positiv, Drehung im Uhrzeigersinn auch', () => {
  near(phoneAngles(0, 10, 0).pitch, 10);
  near(phoneAngles(350, 0, 0).yaw, 10);
  near(phoneAngles(90, 0, 0).yaw, -90);
  // Liegt das iPhone in Rohrrichtung geneigt, ändert Rollen um die Längsachse weder Quer- noch Vertikalachse.
  const rolled = phoneAngles(20, 5, 30);
  near(rolled.pitch, 5);
  near(rolled.yaw, -20);
  near(normalize(-179 - 179), 2);
  assert.equal(normalize(180), 180);
});

test('Stoppen überholt einen Start, der noch wartet, Winkel stauen sich nicht', () => {
  const box = new Outbox();
  box.state('alt');
  box.state('neu');
  ['TARE', 'START', 'SNAPSHOT', 'STOP', 'STOP'].forEach(line => box.command(line));
  const order = [];
  for (let next; (next = box.next());) order.push(next.line);
  assert.deepEqual(order, ['TARE', 'STOP', 'neu']);
});

test('Anmelden: Die Seite fragt, bis der Handheld antwortet, und zeigt dessen Entscheidung', async () => {
  const {session, status, pass, take} = setup();
  assert.equal(session.view, 'connecting');
  await session.open();
  pass(2000, {answer:null});
  assert.deepEqual(take().filter(line => line.startsWith('HELLO')), Array(3).fill(`HELLO;${session.code}`));

  status({access:'waiting'});
  assert.equal(session.view, 'waiting');
  take();
  pass(2000, {answer:{access:'waiting'}});
  assert.ok(take().every(line => line === 'ALIVE'));

  status({access:'refused'});
  assert.equal(session.view, 'refused');
  session.askAgain();
  assert.equal(session.view, 'connecting');
  assert.deepEqual(take(), [`HELLO;${session.code}`]);

  status({access:'granted'});
  assert.equal(session.view, 'control');
});

test('Meldungen für ein anderes iPhone heißen: Der Handheld ist belegt', async () => {
  const {session, link, pass} = setup();
  await session.open();
  link.onLine(JSON.stringify({code:'anders', access:'granted', measuring:true}));
  assert.equal(session.view, 'busy');
  assert.equal(session.status, null);
  pass(5200, {answer:null});
  assert.equal(session.view, 'connecting');
  assert.equal(session.getsNoAnswer, true);
});

test('Die Seite meldet sich oft genug, dass der Handheld nie abbricht', async () => {
  const {session, pass, take} = setup();
  await session.open();
  pass(1000);
  for (const angles of [undefined, {roll:0, pitch:1, yaw:2}]) {
    take();
    pass(6000, {angles});
    // Der Handheld bricht nach 1,5 s Stille ab. Drei Meldungen in dieser Zeit lassen Luft für verlorene.
    assert.ok(take().length >= 12);
  }
});

test('Start wird einmal gesendet, bis der Handheld misst oder die Geduld endet', async () => {
  const {session, status, pass, take} = setup();
  await session.open();
  status();
  take();
  session.start();
  session.start();
  session.snapshot();
  assert.deepEqual(take(), ['START']);
  assert.equal(session.isStarting, true);
  status({measuring:true});
  assert.equal(session.isStarting, false);
  session.start();
  assert.deepEqual(take(), []);

  status();
  session.snapshot();
  pass(5200);
  assert.equal(session.isStarting, false);
  assert.equal(take().filter(line => line === 'STOP').length, 1);
  assert.match(session.notice, /keine Messung/);
});

test('Ohne frischen Status startet nichts, Stoppen geht trotzdem', async () => {
  const {session, status, pass, take} = setup();
  await session.open();
  status();
  pass(1700, {answer:null});
  take();
  session.start();
  assert.deepEqual(take(), []);
  session.stop();
  assert.deepEqual(take(), ['STOP']);
});

test('Ein abgelehnter Start zeigt den Grund vom Handheld', async () => {
  const {session, link, status} = setup();
  await session.open();
  status();
  session.start();
  link.onLine(JSON.stringify({code:session.code, notice:'Am Handheld ist keine Messseite geöffnet.'}));
  assert.equal(session.isStarting, false);
  assert.equal(session.notice, 'Am Handheld ist keine Messseite geöffnet.');
});

test('Nullen wartet, bis das iPhone nach dem Antippen wieder ruhig liegt', async () => {
  const {session, status, pass, take} = setup();
  await session.open();
  status();
  const wobble = now => ({roll:0, pitch:Math.sin(now / 90), yaw:0}), still = {roll:0, pitch:.4, yaw:12};
  pass(1000, {angles:wobble});
  take();
  session.tare();
  pass(1500, {angles:wobble});
  assert.ok(!take().includes('TARE'));
  assert.equal(session.isTaring, true);
  pass(1500, {angles:still});
  assert.equal(take().filter(line => line === 'TARE').length, 1);
  assert.equal(session.hasTared, true);

  session.tare();
  pass(8500, {angles:wobble});
  assert.ok(!take().includes('TARE'));
  assert.match(session.notice, /nicht ruhig/);
});

test('Ohne Referenz wird sofort genullt, und eine unterbrochene Referenz gilt als nicht genullt', async () => {
  const {session, status, pass, take} = setup();
  await session.open();
  status();
  take();
  session.tare();
  assert.deepEqual(take(), ['TARE']);

  const still = {roll:0, pitch:0, yaw:0};
  pass(200, {angles:still});
  assert.equal(session.hasTared, false);
  session.tare();
  pass(1500, {angles:still});
  assert.equal(session.hasTared, true);
  pass(1000);
  assert.equal(session.hasTared, false);
});

test('Nach einem Abbruch bleibt die Steuerung sichtbar, sendet aber nichts und meldet sich danach neu an', async () => {
  const {session, link, status, pass, take} = setup();
  await session.open();
  status();
  link.onState('lost');
  take();
  assert.equal(session.view, 'control');
  assert.equal(session.isStale, true);
  session.start();
  pass(2000, {answer:null});
  assert.deepEqual(take(), []);
  link.onState('open');
  assert.ok(take().includes(`HELLO;${session.code}`));
});

test('Ruhe zählt erst ab dem Antippen und auch über den Sprung bei 180 Grad', () => {
  const stillness = new Stillness();
  for (let now = 0; now <= 3000; now += 50) stillness.push({pitch:0, yaw:now % 100 ? 179.98 : -179.98}, now);
  assert.equal(stillness.isStill(2500, 3000), false);
  assert.equal(stillness.isStill(1900, 3000), true);
});

test('Der Ring liegt bei erlaubter Abweichung im Band und verlässt es darüber', () => {
  const inBand = (pitch, yaw) => [0, 1, 2, 3].every(quarter => {
    const radius = ringRadius(quarter * Math.PI / 2, pitch, yaw);
    return radius >= BAND[0] - 1e-9 && radius <= BAND[1] + 1e-9;
  });
  assert.ok(inBand(0, 0) && inBand(1, 0) && inBand(0, -1));
  assert.ok(!inBand(1.1, 0) && !inBand(0, 1.1));
});

test('Simulation: erlauben, messen, stoppen', async context => {
  context.mock.timers.enable({apis:['setInterval', 'setTimeout', 'Date'], now:100000});
  const session = new Session(SimulatedLink);
  await session.open();
  const pass = ms => { for (let t = 0; t < ms; t += 100) { context.mock.timers.tick(100); session.tick(); } };
  pass(500);
  assert.equal(session.view, 'waiting');
  pass(2500);
  assert.equal(session.view, 'control');
  session.start();
  pass(500);
  assert.equal(session.status.laser, true);
  session.stop();
  pass(500);
  assert.equal(session.status.laser, false);
  session.start();
  pass(15500);
  assert.equal(session.status.laser, false);
  assert.match(session.notice, /abgeschaltet/);
  await session.close();
});

/** Web Bluetooth zum Nachstellen: Schreibvorgänge dauern, dürfen sich nicht überlappen und scheitern auf Wunsch. */
function fakeBluetooth(context) {
  const written = [], failing = new Set();
  let busy = false;
  const channel = Object.assign(new EventTarget(), {
    startNotifications:async () => {},
    async writeValueWithResponse(bytes) {
      if (busy) throw new Error('GATT operation already in progress.');
      busy = true;
      await new Promise(done => setTimeout(done, 5));
      busy = false;
      const line = new TextDecoder().decode(bytes).trim();
      if (failing.delete(line)) throw new Error('gestört');
      written.push(line);
    }
  });
  const device = Object.assign(new EventTarget(), {gatt:{
    connect:async () => ({getPrimaryService:async () => ({getCharacteristic:async () => channel})}),
    disconnect:() => written.push('getrennt')
  }});
  Object.defineProperty(navigator, 'bluetooth', {configurable:true, value:{requestDevice:async () => device}});
  context.after(() => { delete navigator.bluetooth; });
  context.mock.method(console, 'warn', () => {});
  return {written, failing};
}

test('Trennen meldet sich auch dann ab, wenn gerade noch gesendet wird', async context => {
  const {written} = fakeBluetooth(context);
  const link = new BluetoothLink({onLine() {}, onState() {}});
  await link.open();
  link.state('ALIVE');
  await link.close();
  assert.deepEqual(written, ['ALIVE', 'BYE', 'getrennt']);
});

test('Ein Stopp, der nicht ankommt, wird wiederholt, ein Start nie', async context => {
  const {written, failing} = fakeBluetooth(context);
  const link = new BluetoothLink({onLine() {}, onState() {}});
  await link.open();
  failing.add('START').add('STOP');
  link.command('START');
  await new Promise(done => setTimeout(done, 20));
  link.command('STOP');
  await new Promise(done => setTimeout(done, 20));
  assert.deepEqual(written, []);
  link.state('ALIVE');
  await link.close();
  assert.equal(written[0], 'STOP');
  assert.ok(!written.includes('START'));
});
