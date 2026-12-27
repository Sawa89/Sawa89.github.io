import { DEFAULT_PLAN, clonePlan, readPlan, roomAt, sensorName } from './plan.js';
import { Locator, MotionState, activity } from './locate.js';
import { MinuteLog, QUIET, RoomTimeline, minuteOf } from './history.js';
import { fillHistory } from './simulate.js';
import { roomQuality } from './quality.js';
import { brokerUrl } from './mqtt.js';
import { DemoSource, LiveSource } from './sources.js';
import { Drawing } from './drawing.js';
import { Editor } from './editor.js';
import { Timeline } from './timeline.js';

const $ = id => document.getElementById(id);
const TICK = 0.5;                       // s zwischen zwei Auswertungen
const FADE_IN = 0.35, FADE_OUT = 4;     // s, bis das Licht an- und ausgeht
const SURE = 0.55;                      // darunter nennt die Überschrift zwei Räume
const SWITCH_DELAY = 1;                 // s, bis die Überschrift den Raum wechselt
const LEARN_TIME = 30, LEARN_MINIMUM = 15;
const PLAN_KEY = 'wlan-radar-plan', LOGIN_KEY = 'wlan-radar-verbindung';

/* ---------- Speicher ---------- */
const load = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const save = (key, value) => {
  try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch { /* privater Modus */ }
};

const stored = load(PLAN_KEY);
let plan = readPlan(stored?.plan) ?? clonePlan(DEFAULT_PLAN);
let prints = stored?.prints ?? {};
let revision = stored?.stand ?? 0;      // Zeitstempel der letzten eigenen Änderung, 0 = Beispielplan

/* ---------- Zustand ---------- */
let source, locator, timelineModel, log, motion, rooms = null;
let live = false, link = {state:'demo', detail:null};
let tab = 'live', readings = new Map(), activities = [], glow = [], person = null;
let shown = {room:-1, pending:-1, since:0}, lastRoom = null, lastTick = 0, learning = null, learnMessage = '';

const drawing = new Drawing($('stage'), $('drawing'), $('light'));
const timeline = new Timeline({rows:$('rows'), hours:$('hours'), cursor:$('cursor'), slider:$('time'), readout:$('readout')});
const editor = new Editor({drawing, svg:$('drawing'), inspector:$('inspector'), undoButton:$('undo'),
  getPlan:() => plan, onChange:changePlan});

/* ---------- Grundriss ---------- */
function applyPlan() {
  locator = new Locator(plan, prints);
  timelineModel = new RoomTimeline(plan, prints);
  glow = plan.rooms.map((_, i) => glow[i] ?? 0);
  activities = plan.sensors.map(() => null);
  shown = {room:-1, pending:-1, since:0};
  lastRoom = null;
  if (!live) { source.setPlan(plan); log = new MinuteLog(); fillHistory(plan, log, minuteOf(Date.now())); }
  drawing.draw(plan);
  refreshHistory();
  showSensors();
  showFound();
  showLearning();
  showQuality();
}

function changePlan(next, dragging = false) {
  plan = next;
  if (dragging) {
    drawing.draw(plan, true);
    glow = plan.rooms.map(() => 0);
    return;
  }
  const kept = new Set(plan.rooms.map(room => room.id));
  prints = Object.fromEntries(Object.entries(prints).filter(([id]) => kept.has(id)));
  storePlan();
  applyPlan();
}

function storePlan() {
  revision = Date.now();
  const message = {stand:revision, plan, prints};
  save(PLAN_KEY, message);
  if (live) source.savePlan(message);
}

/* Der Grundriss liegt auch auf dem eigenen Server, damit alle Geräte denselben zeigen. */
function receivePlan(message) {
  const remote = readPlan(message?.plan);
  if (!remote || !(message.stand > revision)) return;
  plan = remote;
  prints = message.prints ?? {};
  revision = message.stand;
  save(PLAN_KEY, {stand:revision, plan, prints});
  drawing.selected = null;
  applyPlan();
}

/* ---------- Quelle ---------- */
function startDemo() {
  source?.close();
  live = false;
  link = {state:'demo', detail:null};
  source = new DemoSource(plan);
  restart();
}

function startLive(login) {
  source?.close();
  live = true;
  link = {state:'verbindet', detail:null};
  let planSeen = false;
  source = new LiveSource({...login,
    onState:(state, detail) => {
      link = {state, detail, at:Date.now()};
      showConnection();
      if (state === 'verbunden') setTimeout(() => { if (live && revision && !planSeen) storePlan(); }, 2500);
    },
    onPlan:message => { planSeen = message?.stand >= revision; receivePlan(message); },
    onHistory:message => { if (log.merge(message)) refreshHistory(); },
    onDevice:() => showFound()
  });
  restart();
  source.open();
}

function restart() {
  log = new MinuteLog();
  motion = new MotionState();
  glow = [];
  learning = null;
  learnMessage = '';
  $('demoNote').hidden = $('personKey').hidden = live;
  applyPlan();
  showConnection();
  tick();
}

/* ---------- Auswertung ---------- */
const seconds = () => performance.now() / 1000;

function tick() {
  const now = seconds(), dt = Math.min(5, now - lastTick || TICK);
  lastTick = now;
  source.step(0);
  readings = source.readings;
  activities = plan.sensors.map(s => activity(readings.get(s.id)?.ratio ?? null));
  const moving = plan.sensors.some(s => readings.get(s.id)?.moving);
  motion.update(moving, now);
  if (moving) locator.update(activities, dt);
  record();
  if (learning) learn(moving);
  settleRoom(now);
  showHeadline(now);
  if (tab === 'live') updateSensors();
}

function record() {
  const minute = minuteOf(Date.now()), before = log.end;
  for (const s of plan.sensors) {
    const r = readings.get(s.id);
    if (r?.ratio == null) continue;
    log.set(s.id, minute, r.moving ? Math.max(1, r.ratio) : Math.min(.9, r.ratio));
  }
  if (rooms && before != null && log.end > before) refreshHistory(before);
}

function refreshHistory(changedFrom) {
  if (!log) return;
  rooms = timelineModel.all(log, changedFrom);
  timeline.show(plan, rooms, log.end ?? minuteOf(Date.now()));
  $('dayHint').textContent = !live ? 'Beispielverlauf aus simulierten Daten.'
    : rooms.some(room => room >= QUIET) ? 'Die Zeiten zählen Minuten mit Bewegung. Wo nichts eingezeichnet ist, fehlen Daten.'
    : 'Der Dienst auf deinem Server zeichnet auch auf, wenn diese Seite geschlossen ist.';
}

function settleRoom(now) {
  if (!motion.moving) { shown.pending = shown.room; return; }
  const top = locator.estimate().room;
  if (top !== shown.pending) { shown.pending = top; shown.since = now; }
  if (shown.room < 0 || now - shown.since >= SWITCH_DELAY) shown.room = shown.pending;
  lastRoom = {room:shown.room, at:now};
}

/* ---------- Räume anlernen ---------- */
function learn(moving) {
  if (moving) { learning.count++; activities.forEach((v, i) => { if (v != null) { learning.sum[i] += v; learning.n[i]++; } }); }
  if (seconds() - learning.start < LEARN_TIME) { showLearning(); return; }
  const {room, sum, n, count} = learning;
  learning = null;
  if (count < LEARN_MINIMUM) {
    learnMessage = `${room.name}: zu wenig Bewegung gemessen. Geh beim nächsten Versuch durch den ganzen Raum und bleib nicht stehen.`;
  } else {
    prints = {...prints, [room.id]:Object.fromEntries(plan.sensors.flatMap((s, i) => n[i] ? [[s.id, Number((sum[i] / n[i]).toFixed(3))]] : []))};
    learnMessage = `${room.name} ist angelernt.`;
    storePlan();
    applyPlan();
  }
  showLearning();
}

/* ---------- Anzeige ---------- */
function ago(s) {
  if (s < 60) return `${Math.max(1, Math.round(s))} ${Math.round(s) <= 1 ? 'Sekunde' : 'Sekunden'}`;
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'}`;
  const hours = Math.round(minutes / 60);
  return `${hours} ${hours === 1 ? 'Stunde' : 'Stunden'}`;
}

function headline(now) {
  if (live && link.state === 'verbindet') return ['Verbinde …', 'Der Server wird angefragt.'];
  if (live && link.state === 'getrennt') return ['Keine Verbindung', 'Neuer Versuch folgt von selbst. Läuft dein Server?'];
  if (live && link.state === 'abgelehnt') return ['Zugang abgelehnt', link.detail];
  if (live && !plan.sensors.some(s => readings.get(s.id)?.online)) {
    return unknownSensors().length ? ['Sensor gefunden', 'Setz ihn unten in den Grundriss.'] : ['Kein Sensor sendet', 'Sobald sich ein Sensor meldet, erscheint er hier.'];
  }
  if (motion.moving && shown.room >= 0) {
    const shares = locator.shares(), second = shares.map((s, i) => [s, i]).filter(([, i]) => i !== shown.room).sort((a, b) => b[0] - a[0])[0];
    const name = plan.rooms[shown.room].name;
    const both = shares[shown.room] < SURE && second && second[0] > .2;
    return [both ? `${name} oder ${plan.rooms[second[1]].name}` : name, `Bewegung seit ${ago(now - motion.since)}`];
  }
  if (lastRoom && lastRoom.room >= 0) return ['Alles ruhig', `Zuletzt ${plan.rooms[lastRoom.room].name}, vor ${ago(now - lastRoom.at)}`];
  return ['Alles ruhig', 'Noch keine Bewegung seit dem Öffnen'];
}

const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function showHeadline(now) {
  const [title, detail] = headline(now);
  setText($('headline'), title);
  setText($('subline'), detail);
}

function showSensors() {
  $('sensors').replaceChildren(...plan.sensors.map(sensor => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><div class="bar"><i></i><u></u></div><div class="state"><span></span></div>';
    li.firstChild.textContent = sensorName(plan, sensor);
    if (live) {
      const button = document.createElement('button');
      button.textContent = 'Kalibrieren';
      button.title = 'Schwelle neu bestimmen. Dabei darf sich in der Wohnung nichts bewegen.';
      button.addEventListener('click', () => { if (source.calibrate(sensor.id)) button.textContent = 'Angefragt'; setTimeout(() => { button.textContent = 'Kalibrieren'; }, 4000); });
      li.lastChild.append(button);
    }
    return li;
  }));
  updateSensors();
}

function sensorState(r) {
  if (!r?.online) return 'sendet nicht';
  if (r.calibrating) return 'kalibriert, bitte ruhig bleiben';
  const signal = r.rssi == null ? '' : `, −${Math.abs(Math.round(r.rssi))}\u00a0dBm${r.rssi < -70 ? ', schwacher Empfang' : ''}`;
  return (r.moving ? 'Bewegung' : 'Ruhe') + signal;
}

function updateSensors() {
  plan.sensors.forEach((sensor, i) => {
    const li = $('sensors').children[i], r = readings.get(sensor.id);
    if (!li) return;
    const fill = li.querySelector('i');
    fill.style.width = `${Math.min(100, (r?.ratio ?? 0) * 40)}%`;
    fill.classList.toggle('hot', Boolean(r?.moving));
    setText(li.querySelector('.state span'), sensorState(r));
  });
}

/* Sensoren, die senden, aber im Grundriss fehlen */
const unknownSensors = () => live ? source.ids.filter(id => !plan.sensors.some(s => s.id === id)) : [];

function showFound() {
  const box = $('found'), missing = unknownSensors();
  box.hidden = !missing.length;
  box.replaceChildren(...missing.map(id => {
    const row = document.createElement('div'), text = document.createElement('p'), button = document.createElement('button');
    text.textContent = `Der Sensor „${id}“ sendet, fehlt aber im Grundriss.`;
    button.textContent = 'In den Grundriss setzen';
    button.className = 'solid';
    button.addEventListener('click', () => { showTab('plan'); editor.placeSensor(id); });
    row.append(text, button);
    return row;
  }));
}

let qualityTimer;
function showQuality() {
  clearTimeout(qualityTimer);
  if (tab !== 'plan') return;
  qualityTimer = setTimeout(() => {
    const values = roomQuality(plan, prints);
    $('quality').replaceChildren(...plan.rooms.map((room, i) => {
      const li = document.createElement('li'), name = document.createElement('span'), rating = document.createElement('span');
      name.textContent = room.name;
      rating.textContent = values[i] >= .8 ? 'gut' : values[i] >= .55 ? 'mittel' : 'schlecht';
      rating.classList.toggle('weak', values[i] < .55);
      li.append(name, rating);
      return li;
    }));
  }, 150);
}

function showConnection() {
  const text = {
    demo:'Gerade läuft die Simulation.', verbindet:'Verbindung wird aufgebaut …',
    verbunden:'Verbunden. Neue Messwerte erscheinen sofort.',
    getrennt:`Server nicht erreichbar. Nächster Versuch in ${link.detail} s. Prüfe Adresse, Caddy und den MQTT-Dienst.`,
    abgelehnt:link.detail
  }[link.state];
  setText($('connection'), text);
  $('connection').classList.toggle('bad', link.state === 'getrennt' || link.state === 'abgelehnt');
  $('disconnect').hidden = !live;
  showLearning();
}

function showLearning() {
  $('learnText').textContent = learning
    ? `Geh jetzt durch den Raum ${learning.room.name}, noch ${Math.max(0, Math.ceil(LEARN_TIME - (seconds() - learning.start)))} Sekunden.`
    : learnMessage || (live ? 'Geh in einen Raum, tippe auf „Anlernen“ und lauf 30 Sekunden darin umher. In den anderen Räumen sollte sich nichts bewegen.'
      : 'Das geht, sobald deine Sensoren verbunden sind.');
  const ready = live && source.connected && !learning;
  $('learnRooms').replaceChildren(...(live ? plan.rooms : []).map(room => {
    const li = document.createElement('li'), name = document.createElement('span'), button = document.createElement('button');
    name.textContent = room.name;
    button.textContent = prints[room.id] ? 'Neu anlernen' : 'Anlernen';
    button.disabled = !ready;
    button.addEventListener('click', () => {
      learnMessage = '';
      learning = {room, start:seconds(), count:0, sum:plan.sensors.map(() => 0), n:plan.sensors.map(() => 0)};
      showLearning();
    });
    li.append(name, button);
    return li;
  }));
}

function showTab(next) {
  tab = next;
  document.body.dataset.tab = tab;
  for (const button of document.querySelectorAll('nav [data-tab]')) {
    if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  }
  for (const node of document.querySelectorAll('[data-for]')) node.hidden = !node.dataset.for.split(' ').includes(tab);
  $('demoNote').hidden = live;
  editor.enable(tab === 'plan');
  drawing.draw(plan);
  if (tab === 'plan') showQuality();
  scrollTo(0, 0);
}

/* ---------- Bild ---------- */
let lastFrame = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  const dt = Math.min(.1, (ms - lastFrame) / 1000);
  lastFrame = ms;
  source.step(dt);
  if (tab === 'setup') return;
  const shares = motion.moving && tab === 'live' ? locator.shares() : null;
  const top = shares ? Math.max(...shares) : 1;
  glow = plan.rooms.map((_, i) => {
    const target = shares && shares[i] > .12 ? shares[i] / top : 0, now = glow[i] ?? 0;
    return now + (target - now) * (1 - Math.exp(-dt / (target > now ? FADE_IN : FADE_OUT)));
  });
  const p = source.person;
  if (p) person = person && Math.hypot(p.x - person.x, p.y - person.y) < 1.5 ? {x:person.x + (p.x - person.x) * .3, y:person.y + (p.y - person.y) * .3} : p;
  drawing.light({glow:tab === 'plan' ? glow.map(() => 0) : glow, locator, activities, person:p && tab === 'live' ? person : null});
}

/* ---------- Bedienung ---------- */
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-tab]');
  if (button) showTab(button.dataset.tab);
});
for (const button of document.querySelectorAll('[data-add]')) button.addEventListener('click', () => editor.add(button.dataset.add));
$('drawing').addEventListener('click', event => {
  const point = drawing.toPlan(event);
  if (tab === 'live' && !live && roomAt(plan, point)) source.sendTo(point);
});
$('form').addEventListener('submit', event => {
  event.preventDefault();
  const url = brokerUrl($('server').value);
  if (!url) {
    link = {...link};
    $('connection').textContent = 'Diese Adresse passt nicht. Erwartet wird zum Beispiel radar.meine-domain.de. Unverschlüsselte Verbindungen (ws://) blockiert der Browser.';
    $('connection').classList.add('bad');
    return;
  }
  const login = {url, user:$('user').value.trim(), password:$('password').value};
  save(LOGIN_KEY, login);
  startLive(login);
});
$('disconnect').addEventListener('click', () => { save(LOGIN_KEY, null); $('password').value = ''; startDemo(); });

let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  // iOS trennt Verbindungen im Hintergrund, ohne es zu melden.
  if (live && link.state !== 'abgelehnt' && Date.now() - hiddenAt > 10000) source.open();
});

/* ---------- Start ---------- */
const login = load(LOGIN_KEY);
if (login?.url) {
  $('server').value = login.url;
  $('user').value = login.user ?? '';
  $('password').value = login.password ?? '';
  startLive(login);
} else startDemo();
showTab('live');
setInterval(tick, TICK * 1000);
requestAnimationFrame(frame);
if (new URLSearchParams(location.search).has('debug')) {
  window.radar = {get plan() { return plan; }, get source() { return source; }, get locator() { return locator; }, get log() { return log; }, get prints() { return prints; }, get readings() { return readings; }};
}
