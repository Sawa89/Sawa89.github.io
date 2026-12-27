/* Zwei Datenquellen mit derselben Schnittstelle: Simulation und MQTT-Server.
   readings: Map Kennung → {ratio, moving, online, rssi, calibrating}, ratio null = keine Daten */

import { MqttClient } from './mqtt.js';
import { Walker } from './simulate.js';

const PREFIX = 'radar';
const STALE = 15000;        // ms ohne Messwert, danach gilt ein Sensor als stumm
const FLAG_RATIO = 1.5;     // Ersatzwert, solange die Schwelle unbekannt ist

export class DemoSource {
  constructor(plan) { this.setPlan(plan); }
  setPlan(plan) {
    const position = this.walker?.position;
    this.walker = new Walker(plan);
    if (position) this.walker.position = position;
  }
  step(dt) { this.walker.step(dt); }
  sendTo(point) { this.walker.sendTo(point); }
  get person() { return this.walker.position; }
  get readings() {
    return new Map([...this.walker.readings()].map(([id, r]) =>
      [id, {ratio:r.value / r.threshold, moving:r.moving, online:true, rssi:null, calibrating:false}]));
  }
  close() {}
}

export class LiveSource {
  #devices = new Map();

  constructor({url, user, password, onState, onPlan, onHistory, onDevice}) {
    Object.assign(this, {onPlan, onHistory, onDevice});
    this.client = new MqttClient({url, user, password, topic:`${PREFIX}/#`, onState,
      onMessage:(topic, payload) => this.#receive(topic, payload)});
  }

  open() { this.client.connect(); }

  step() {}
  get person() { return null; }
  get ids() { return [...this.#devices.keys()]; }
  get connected() { return Boolean(this.client.ready); }
  close() { this.client.close(); }
  calibrate(id) { return this.client.publish(`${PREFIX}/${id}/kalibrieren`, 'PRESS'); }
  savePlan(message) { return this.client.publish(`${PREFIX}/plan`, JSON.stringify(message), true); }

  get readings() {
    const now = Date.now();
    return new Map([...this.#devices].map(([id, d]) => {
      const fresh = this.connected && d.online !== false && now - d.seen < STALE;
      const ratio = !fresh ? null : d.threshold > 0 ? d.value / d.threshold : d.moving ? FLAG_RATIO : 0;
      return [id, {ratio, moving:fresh && Boolean(d.moving), online:fresh, rssi:d.rssi ?? null, calibrating:Boolean(d.calibrating)}];
    }));
  }

  #receive(topic, payload) {
    const parts = topic.split('/');
    if (parts[0] !== PREFIX) return;
    if (parts.length === 2) { this.#shared(parts[1], payload); return; }
    if (parts.length !== 3) return;
    const [, id, key] = parts;
    const apply = {
      wert:d => { const v = parseFloat(payload); if (Number.isFinite(v)) { d.value = v; d.seen = Date.now(); } },
      schwelle:d => { const v = parseFloat(payload); if (v > 0) d.threshold = v; },
      bewegt:d => { d.moving = payload === 'ON'; },
      status:d => { d.online = payload === 'online'; if (!d.online) d.moving = false; },
      rssi:d => { const v = parseFloat(payload); d.rssi = Number.isFinite(v) ? v : null; },
      kalibriert_gerade:d => { d.calibrating = payload === 'ON'; }
    }[key];
    if (!apply) return;
    if (!this.#devices.has(id)) { this.#devices.set(id, {value:0, seen:0}); this.onDevice(); }
    apply(this.#devices.get(id));
  }

  #shared(key, payload) {
    let message;
    try { message = JSON.parse(payload); } catch { return; }
    if (key === 'plan') this.onPlan(message);
    else if (key === 'verlauf') this.onHistory(message);
  }
}
