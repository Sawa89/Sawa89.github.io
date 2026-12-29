/* Oberfläche: zeigt, was die Sitzung über den Handheld weiß, und gibt Eingaben weiter. */

import { drawBore } from './bore.js';
import { BluetoothLink, hasBluetooth } from './link.js';
import { PhoneMotion } from './motion.js';
import { Session } from './session.js';
import { SimulatedLink } from './simulate.js';

const TICK = 100;
const EASE = .22;          // Anteil je Bild, mit dem der Ring den Messwerten folgt
const $ = id => document.getElementById(id);
const isCalm = matchMedia('(prefers-reduced-motion:reduce)');

const IDLE = ['Handheld steuern', 'Starte und stoppe Messungen und nutze das iPhone auf Wunsch als zweiten Lagesensor.'];
const HEADLINES = {
  connecting:['Verbinde …', 'Wähle in der Liste „GMS-Handheld“ aus.'],
  waiting:['Am Handheld erlauben', ''],
  refused:['Abgelehnt', 'Am Handheld wurde die Steuerung nicht erlaubt.'],
  busy:['Handheld belegt', 'Ein anderes Gerät steuert ihn gerade. Sobald es getrennt ist, geht es hier weiter.']
};

let session = null;
let idleText = IDLE;
let wakeLock = null;
let shownTilt = {pitch:2.4, yaw:-1.7};

const motion = new PhoneMotion(angles => session?.setAngles(angles));

const text = (element, value) => { if (element.textContent !== value) element.textContent = value; };
const degrees = value => value.toLocaleString('de-DE', {minimumFractionDigits:1, maximumFractionDigits:1, signDisplay:'exceptZero'}).replace('-', '−') + '°';
const isAligned = ({pitch, yaw, pitchTolerance, yawTolerance}) =>
  pitch !== null && yaw !== null && Math.abs(pitch) <= pitchTolerance && Math.abs(yaw) <= yawTolerance;

/* ---------- Verbinden und trennen ---------- */

async function connect(Link) {
  const mine = session = new Session(Link, {onEnd:() => { if (session === mine) leave(['Verbindung beendet', 'Der Handheld war 25 Sekunden lang nicht erreichbar.']); }});
  $('simulated').hidden = Link !== SimulatedLink;
  render();
  try {
    await mine.open();
    keepAwake();
  } catch (error) {
    mine.close();
    if (session === mine) leave(explain(error));
  }
}

function explain({name, message}) {
  console.warn('Verbinden fehlgeschlagen', name, message);
  if (/not enabled Web Bluetooth/i.test(message)) {
    $('setup').open = true;
    return ['Bluetooth ist hier noch gesperrt', 'Tippe auf das Seitenmenü neben der Adresse, wähle beacio und dann „Enable Web Bluetooth“.'];
  }
  if (/reload this page|activation timed out/i.test(message)) return ['Seite neu laden', 'Danach noch einmal auf „Handheld verbinden“ tippen.'];
  // So melden Browser auch, wenn die Auswahl einfach geschlossen wurde.
  if (name === 'NotFoundError') return ['Kein Handheld gewählt', 'Fehlt er in der Liste, prüfe, ob er eingeschaltet und in der Nähe ist.'];
  if (name === 'NotAllowedError' || name === 'SecurityError') return ['Bluetooth ist nicht erlaubt', 'Prüfe Bluetooth und die Berechtigungen dieser Seite in den Einstellungen.'];
  return ['Verbinden hat nicht geklappt', 'Geh näher an den Handheld und versuche es noch einmal.'];
}

function leave(reason = IDLE) {
  const left = session;
  session = null;
  idleText = reason;
  left?.close();
  motion.stop();
  $('reference').checked = false;
  $('simulated').hidden = true;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  render();
}

// Geht das Display aus, hält iOS die Seite an, und der Handheld beendet die Messung.
async function keepAwake() {
  if (!session || document.hidden || !navigator.wakeLock) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch { /* Im Stromsparmodus erlaubt iOS es nicht. */ }
}

/* ---------- Anzeige ---------- */

function headline(status) {
  if (session.isLost) return ['Verbindung unterbrochen', 'Neuer Versuch läuft. Eine kontinuierliche Messung beendet der Handheld von selbst.', ''];
  if (session.isStale) return ['Keine Antwort', 'Der Handheld meldet sich gerade nicht.', ''];
  if (status.laser) return ['Laser ist an', isAligned(status) ? 'Der Handheld ist ausgerichtet.' : 'Der Handheld ist nicht ausgerichtet.', 'laser'];
  if (status.measuring) return ['Messung läuft', '', 'laser'];
  if (!status.ready) return ['Nicht messbereit', 'Kameras oder Datenbank fehlen. Die Statusleiste am Handheld zeigt, was es ist.', ''];
  if (status.pitch === null || status.yaw === null) return ['Keine Winkeldaten', 'Der Lagesensor im Handheld antwortet nicht.', ''];
  if (isAligned(status)) return ['Ausgerichtet', status.reference ? 'Bezogen auf das iPhone.' : 'Bezogen auf das letzte Nullen.', 'ok'];
  return ['Nicht ausgerichtet', status.blocked ? 'Der Handheld sperrt Messungen, bis er ausgerichtet ist.' : 'Bring den Laserring in das Band.', ''];
}

function renderAxis(id, value, tolerance) {
  const axis = $(id), isKnown = value !== null && !session.isStale;
  axis.classList.toggle('none', !isKnown);
  axis.classList.toggle('off', isKnown && Math.abs(value) > tolerance);
  text(axis.querySelector('output'), isKnown ? degrees(value) : '–');
  if (isKnown) axis.querySelector('i').style.left = `${50 + 50 * Math.max(-1, Math.min(1, value / tolerance / 3))}%`;
}

function referenceState() {
  if (!$('reference').checked) return 'Gleicht aus, wenn sich das Rohr bewegt.';
  if (session.isTaring) return 'Warte, bis das iPhone ruhig liegt …';
  return session.hasTared ? 'Aktiv. Die Vertikalachse driftet, also alle paar Minuten neu nullen.' : 'Noch nicht genullt.';
}

function render() {
  const view = session?.view ?? 'idle';
  document.body.dataset.view = view;
  $('leave').hidden = !session;

  const isControl = view === 'control';
  let [title, detail, tone] = isControl ? headline(session.status) : session ? HEADLINES[view] : idleText;
  if (session?.getsNoAnswer && view === 'connecting') [title, detail] = ['Keine Antwort', 'Der Handheld ist verbunden, meldet sich aber nicht. Läuft dort die App?'];
  else if (session?.isLost && !isControl) [title, detail] = ['Verbindung unterbrochen', 'Neuer Versuch läuft.'];
  text($('headline'), title);
  text($('subline'), detail);
  $('lead').className = tone ?? '';

  if (view === 'waiting') text($('code'), session.code);
  if (!isControl) return;

  const {status, isStale} = session, {pitch, yaw, pitchTolerance, yawTolerance} = status;
  renderAxis('pitch', pitch, pitchTolerance);
  renderAxis('yaw', yaw, yawTolerance);
  text($('tolerance'), pitchTolerance === yawTolerance
    ? `Erlaubt sind ±${pitchTolerance.toLocaleString('de-DE')}°.`
    : `Erlaubt sind quer ±${pitchTolerance.toLocaleString('de-DE')}° und vertikal ±${yawTolerance.toLocaleString('de-DE')}°.`);

  text($('referenceState'), referenceState());
  $('guide').hidden = !$('reference').checked || session.hasTared;
  $('tare').disabled = isStale || session.isTaring || pitch === null;

  const isRunning = status.measuring || session.isStarting;
  $('starts').hidden = isRunning;
  $('stop').hidden = !isRunning;
  $('stop').disabled = session.isLost;
  $('snapshot').disabled = $('start').disabled = isStale || !status.ready;
  text($('notice'), session.notice);
}

function draw() {
  const status = session?.view === 'control' ? session.status : null;
  const isKnown = status && !session.isStale && status.pitch !== null && status.yaw !== null;
  // Ohne Gerät richtet sich der Ring einmal aus und zeigt so, worum es geht.
  const target = !session ? {pitch:0, yaw:0}
    : isKnown ? {pitch:status.pitch / status.pitchTolerance, yaw:status.yaw / status.yawTolerance} : null;

  if (target) {
    const ease = isCalm.matches ? 1 : session ? EASE : .035;
    for (const axis of ['pitch', 'yaw']) shownTilt[axis] += (target[axis] - shownTilt[axis]) * ease;
  }
  const isInside = Math.abs(shownTilt.pitch) <= 1 && Math.abs(shownTilt.yaw) <= 1;
  drawBore($('bore'), {tilt:target && shownTilt, laser:Boolean(isKnown && status.laser), aligned:session ? Boolean(isKnown && isAligned(status)) : isInside});
  requestAnimationFrame(draw);
}

/* ---------- Eingaben ---------- */

$('connect').onclick = () => {
  if (hasBluetooth()) { connect(BluetoothLink); return; }
  idleText = ['Hier fehlt Bluetooth', 'Dieser Browser kann den Handheld noch nicht erreichen. So geht es:'];
  $('setup').open = true;
  render();
  $('lead').scrollIntoView({block:'start', behavior:isCalm.matches ? 'auto' : 'smooth'});
};
$('simulate').onclick = () => connect(SimulatedLink);
$('leave').onclick = () => leave();
$('reload').onclick = () => location.reload();
$('again').onclick = () => { session.askAgain(); render(); };
$('snapshot').onclick = () => { session.snapshot(); render(); };
$('start').onclick = () => { session.start(); render(); };
$('stop').onclick = () => { session.stop(); render(); };
$('tare').onclick = () => { session.tare(); render(); };

$('reference').onchange = async ({target}) => {
  if (!target.checked) { motion.stop(); session.setAngles(null); render(); return; }
  const mine = session;
  target.disabled = true;
  try {
    await motion.start();
    if (session !== mine) motion.stop();
  } catch (error) {
    target.checked = false;
    mine.say(error.message);
  }
  target.disabled = false;
  render();
};

document.addEventListener('visibilitychange', keepAwake);
addEventListener('pagehide', () => { if (session) leave(); });

setInterval(() => { if (session) { session.tick(); render(); } }, TICK);
render();
draw();
