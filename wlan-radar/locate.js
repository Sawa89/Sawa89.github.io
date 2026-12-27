/* Ortung: Jede Funkstrecke Router–Sensor reagiert am stärksten auf Bewegung nahe ihrer
   Verbindungslinie. Ein Rasterfilter vergleicht das Muster aller Strecken mit dem erwarteten
   Muster jeder Zelle und liefert daraus eine Aufenthaltswahrscheinlichkeit. */

import { roomAt } from './plan.js';

const CELL = 0.25;                 // Rasterweite in m
const RANGE = 0.9;                 // Umweg in m, nach dem die Reaktion auf 1/e fällt
const REVERB = 0.08;               // Reaktion über Reflexionen, unabhängig vom Ort
const REVERB_ROUTER = 0.18;        // im Raum des Routers
const REVERB_SENSOR = 0.35;        // im Raum des Sensors: Wände werfen das Signal zurück
const GAIN_LOW = 0.9, GAIN_HIGH = 4; // Bewegungsstärke, 1 = Schwelle auf der Linie
const NOISE_FLOOR = 0.3, NOISE_SHARE = 0.35;
const CORRELATION = 0.5;           // aufeinanderfolgende Messungen sind nicht unabhängig
const ALONE_WEIGHT = 3;            // Gewicht einer Minute, in einzelnen Messungen
const WALK_SPEED = 1.2;            // m/s
const RESTART = 0.004;             // kleiner Gleichanteil pro Schritt gegen Festhängen
const IDLE_RATIO = 0.4;            // Messwert/Schwelle im Ruhezustand

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const pathExcess = (p, a, b) => Math.max(0, distance(p, a) + distance(p, b) - distance(a, b));

/* Reaktion der Strecke Router–Sensor auf Bewegung an p, 1 = auf der Verbindungslinie */
export function linkResponse(plan, sensor, p, room = roomAt(plan, p)) {
  const near = room && room === roomAt(plan, sensor) ? REVERB_SENSOR
    : room && room === roomAt(plan, plan.router) ? REVERB_ROUTER : REVERB;
  return near + (1 - near) * Math.exp(-pathExcess(p, sensor, plan.router) / RANGE);
}

/* Messwert relativ zur Schwelle, Ruhepegel abgezogen. 1 bedeutet genau Schwelle. */
export const activity = ratio => ratio == null ? null : clamp((ratio - IDLE_RATIO) / (1 - IDLE_RATIO), 0, 4);

export function buildGrid(plan) {
  const left = Math.min(...plan.rooms.map(r => r.x)), top = Math.min(...plan.rooms.map(r => r.y));
  const nx = Math.ceil((Math.max(...plan.rooms.map(r => r.x + r.w)) - left) / CELL);
  const ny = Math.ceil((Math.max(...plan.rooms.map(r => r.y + r.h)) - top) / CELL);
  const room = new Int16Array(nx * ny).fill(-1);
  const counts = new Array(plan.rooms.length).fill(0);
  let inside = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const found = roomAt(plan, {x:left + (i + .5) * CELL, y:top + (j + .5) * CELL});
    if (!found) continue;
    const k = plan.rooms.indexOf(found);
    room[j * nx + i] = k;
    counts[k]++;
    inside++;
  }
  return {left, top, nx, ny, cell:CELL, room, counts, inside};
}

const cellCenter = (grid, k) => ({
  x:grid.left + (k % grid.nx + .5) * grid.cell, y:grid.top + (Math.floor(k / grid.nx) + .5) * grid.cell
});

/* Erwartete Reaktion jeder Strecke in jeder Zelle. Angelernte Räume korrigieren das Modell
   um einen Faktor je Strecke. Der Verlauf innerhalb des Raums bleibt geometrisch. */
export function buildResponses(grid, plan, fingerprints = {}) {
  const maps = plan.sensors.map(sensor => {
    const map = new Float32Array(grid.room.length);
    for (let k = 0; k < map.length; k++) {
      if (grid.room[k] >= 0) map[k] = linkResponse(plan, sensor, cellCenter(grid, k), plan.rooms[grid.room[k]]);
    }
    return map;
  });
  plan.rooms.forEach((room, r) => {
    const print = fingerprints[room.id];
    if (!print || !grid.counts[r]) return;
    const known = plan.sensors.map((s, i) => i).filter(i => Number.isFinite(print[plan.sensors[i].id]));
    if (known.length < 2) return;
    const mean = known.map(i => maps[i].reduce((sum, v, k) => grid.room[k] === r ? sum + v : sum, 0) / grid.counts[r]);
    const value = known.map(i => print[plan.sensors[i].id]);
    const gain = value.reduce((s, v, n) => s + v * mean[n], 0) / mean.reduce((s, m) => s + m * m, 0);
    if (!(gain > 0)) return;
    known.forEach((i, n) => {
      const factor = clamp(value[n] / (gain * mean[n]), 0.25, 4);
      for (let k = 0; k < maps[i].length; k++) if (grid.room[k] === r) maps[i][k] *= factor;
    });
  });
  return maps;
}

export class Locator {
  constructor(plan, fingerprints) {
    this.plan = plan;
    this.grid = buildGrid(plan);
    this.responses = buildResponses(this.grid, plan, fingerprints);
    this.reset();
  }

  reset() {
    this.belief = this.#uniform();
    this.scratch = new Float32Array(this.belief.length);
  }

  #uniform() {
    const share = this.grid.inside ? 1 / this.grid.inside : 0;
    return Float32Array.from(this.grid.room, room => room >= 0 ? share : 0);
  }

  /* values: Aktivität je Sensor in der Reihenfolge des Plans, null = keine Daten */
  update(values, dt) {
    const used = values.map((v, i) => v == null ? -1 : i).filter(i => i >= 0);
    if (!used.length || !this.grid.inside) return;
    this.#spread(dt);
    this.#weigh(values, used);
  }

  #spread(dt) {
    const {nx, ny, room, inside} = this.grid;
    const passes = clamp(Math.round((WALK_SPEED * Math.min(dt, 5) / CELL) ** 2 * 2), 1, 24);
    let from = this.belief, to = this.scratch;
    for (let pass = 0; pass < passes; pass++) {
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (room[k] < 0) { to[k] = 0; continue; }
        const side = (ok, n) => ok && room[n] >= 0 ? from[n] : from[k];
        to[k] = from[k] * .5 + (side(i > 0, k - 1) + side(i < nx - 1, k + 1)
          + side(j > 0, k - nx) + side(j < ny - 1, k + nx)) * .125;
      }
      [from, to] = [to, from];
    }
    for (let k = 0; k < from.length; k++) if (room[k] >= 0) from[k] = from[k] * (1 - RESTART) + RESTART / inside;
    this.belief = from;
    this.scratch = to;
  }

  #weigh(values, used) {
    const {room} = this.grid, {belief, responses} = this;
    const logs = this.scratch;
    let best = -Infinity;
    for (let k = 0; k < belief.length; k++) {
      if (room[k] < 0) continue;
      let yh = 0, hh = 0;
      for (const i of used) { yh += values[i] * responses[i][k]; hh += responses[i][k] ** 2; }
      const gain = clamp(yh / hh, GAIN_LOW, GAIN_HIGH);
      let cost = 0;
      for (const i of used) {
        const expected = gain * responses[i][k];
        const variance = NOISE_FLOOR ** 2 + (NOISE_SHARE * expected) ** 2;
        cost += (values[i] - expected) ** 2 / variance + Math.log(variance);
      }
      logs[k] = Math.log(belief[k]) - CORRELATION * cost / 2;
      if (logs[k] > best) best = logs[k];
    }
    let sum = 0;
    for (let k = 0; k < belief.length; k++) {
      belief[k] = room[k] < 0 ? 0 : Math.exp(logs[k] - best);
      sum += belief[k];
    }
    for (let k = 0; k < belief.length; k++) belief[k] /= sum;
  }

  /* Einzelne Zeitfenster ohne Vorgeschichte, etwa eine Minute im Tagesverlauf */
  locateAlone(values) {
    this.reset();
    for (let n = 0; n < ALONE_WEIGHT; n++) this.update(values, 0);
    return this.estimate().room;
  }

  /* Wahrscheinlichkeit je Raum in Planreihenfolge */
  shares() {
    const shares = new Array(this.plan.rooms.length).fill(0);
    for (let k = 0; k < this.belief.length; k++) if (this.grid.room[k] >= 0) shares[this.grid.room[k]] += this.belief[k];
    return shares;
  }

  estimate() {
    const shares = this.shares();
    const top = shares.indexOf(Math.max(...shares));
    let x = 0, y = 0;
    for (let k = 0; k < this.belief.length; k++) {
      if (this.grid.room[k] !== top) continue;
      const c = cellCenter(this.grid, k);
      x += c.x * this.belief[k];
      y += c.y * this.belief[k];
    }
    return {room:top, share:shares[top], x:x / shares[top], y:y / shares[top]};
  }
}

/* Bewegung oder Ruhe. Die Entprellung steckt schon im Sensor, hier zählt nur,
   ob mindestens einer anschlägt. HOLD überbrückt kurze Pausen. */
export class MotionState {
  static HOLD = 4;
  constructor() { this.moving = false; this.since = null; this.lastMotion = null; }
  update(anyMoving, t) {
    if (anyMoving) this.lastMotion = t;
    const moving = this.lastMotion != null && t - this.lastMotion <= MotionState.HOLD;
    if (moving === this.moving && this.since != null) return false;
    this.moving = moving;
    this.since = t;
    return true;
  }
}
