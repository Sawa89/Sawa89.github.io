/* Simulation: eine Person geht durch die Wohnung, die Funkstrecken reagieren mit Rauschen und
   mit Wandeinflüssen, die das Ortungsmodell nicht kennt. Liefert dieselben Werte wie echte Sensoren. */

import { linkResponse } from './locate.js';
import { centerOf, roomIdOf, route } from './plan.js';

const SPEED = 0.9;          // m/s
const THRESHOLD = 0.35;
const IDLE = 0.4;           // Ruhepegel relativ zur Schwelle
const WALL_SPREAD = 0.45;   // Streuung der Wandeinflüsse (logarithmisch)
const READ_NOISE = 0.35;
const OFF_HITS = 3;         // so viele ruhige Werte, bis ein Sensor wieder Ruhe meldet
export const WALKING = 2.6; // Stärke der Bewegung beim Gehen
const EDGE = 0.45;          // Abstand zur Wand in m

export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const normal = rng => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

const hash = text => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);

/* Fester Faktor je Raum und Strecke: Wände und Möbel dämpfen oder verstärken.
   Im eigenen Raum steht keine Wand dazwischen, dort wird nur verstärkt. */
function wallFactor(plan, p, sensor) {
  const room = roomIdOf(plan, p) ?? '-', spread = WALL_SPREAD * normal(random(hash(`${room}/${sensor.id}`)));
  return Math.exp(room === roomIdOf(plan, sensor) ? Math.abs(spread) : spread);
}

/* Verhältnis Messwert/Schwelle einer Strecke für eine Person an p. strength 0 = sie sitzt still. */
export function simulateRatio(plan, sensor, p, strength, rng) {
  const wall = wallFactor(plan, p, sensor);
  const response = strength * linkResponse(plan, sensor, p) * wall * Math.exp(READ_NOISE * normal(rng));
  return Math.max(0.05, IDLE * (1 + 0.12 * normal(rng)) + (1 - IDLE) * response);
}

export const randomSpot = (room, rng) => ({
  x:room.x + EDGE + rng() * Math.max(0, room.w - 2 * EDGE),
  y:room.y + EDGE + rng() * Math.max(0, room.h - 2 * EDGE)
});

export class Walker {
  constructor(plan, seed = 7) {
    this.plan = plan;
    this.rng = random(seed);
    const start = plan.rooms.find(room => /küche/i.test(room.name)) ?? plan.rooms[0];
    this.position = centerOf(start);
    this.path = [];
    this.rest = 1;
    this.stay = 26;
    this.hold = new Map();
  }

  sendTo(point) {
    this.path = route(this.plan, this.position, point);
    this.rest = 0;
    this.stay = 26;
  }

  #next() {
    const here = this.plan.rooms.find(room => room.id === roomIdOf(this.plan, this.position));
    if (here && this.stay > 0) { this.path = [randomSpot(here, this.rng)]; return; }
    const others = this.plan.rooms.filter(room => room !== here);
    const target = others.length ? others[Math.floor(this.rng() * others.length)] : here;
    if (!target) return;
    this.path = route(this.plan, this.position, randomSpot(target, this.rng));
    this.stay = 14 + this.rng() * 18;
  }

  step(dt) {
    this.stay -= dt;
    if (this.rest > 0) { this.rest -= dt; return; }
    if (!this.path.length) this.#next();
    let budget = SPEED * dt;
    while (budget > 0 && this.path.length) {
      const goal = this.path[0], dx = goal.x - this.position.x, dy = goal.y - this.position.y;
      const d = Math.hypot(dx, dy);
      if (d <= budget) {
        this.position = {...goal};
        this.path.shift();
        budget -= d;
        if (!this.path.length) this.rest = this.stay > 0 ? this.rng() * 5 : 0;
      } else {
        this.position = {x:this.position.x + dx / d * budget, y:this.position.y + dy / d * budget};
        budget = 0;
      }
    }
  }

  get moving() { return this.rest <= 0; }

  readings() {
    const strength = this.moving ? WALKING : 0;
    return new Map(this.plan.sensors.map(sensor => {
      const ratio = simulateRatio(this.plan, sensor, this.position, strength, this.rng);
      const hold = ratio >= 1 ? OFF_HITS : Math.max(0, (this.hold.get(sensor.id) ?? 0) - 1);
      this.hold.set(sensor.id, hold);
      return [sensor.id, {value:Math.min(1, ratio * THRESHOLD), threshold:THRESHOLD, moving:hold > 0}];
    }));
  }
}

/* Tagesablauf für den Beispielverlauf: Gewichte je Raumart und Stunde */
const HABITS = [
  [/küche|essen/i, h => h === 6 || h === 7 ? 5 : h === 12 || h === 13 ? 5 : h === 18 || h === 19 ? 6 : 1],
  [/bad|dusche|wc/i, h => h === 6 || h === 7 ? 4 : h === 22 ? 4 : .6],
  [/schlaf/i, h => h >= 23 || h < 6 ? 60 : h === 6 || h === 22 ? 3 : .2],
  [/arbeit|büro/i, h => h >= 8 && h < 17 && h !== 12 ? 9 : .5],
  [/wohn/i, h => h >= 19 && h < 23 ? 9 : 1],
  [/flur|diele/i, () => .5]
];
const habit = (room, hour) => (HABITS.find(([name]) => name.test(room.name))?.[1](hour)) ?? 1;

/* Schreibt simulierte Minutenwerte bis endMinute in das Protokoll. */
export function fillHistory(plan, log, endMinute, seed = 11) {
  const rng = random(seed), offset = new Date().getTimezoneOffset();
  let room = null, until = -1;
  for (let minute = endMinute - log.size + 1; minute <= endMinute; minute++) {
    const hour = Math.floor((((minute - offset) % 1440) + 1440) % 1440 / 60);
    if (minute >= until) {
      const weights = plan.rooms.map(r => habit(r, hour));
      let pick = rng() * weights.reduce((a, b) => a + b, 0);
      room = plan.rooms.find((r, i) => (pick -= weights[i]) <= 0) ?? plan.rooms.at(-1);
      until = minute + 2 + Math.floor(rng() * 28);
    }
    const asleep = /schlaf/i.test(room.name) && (hour >= 23 || hour < 6);
    const active = rng() < (asleep ? .025 : .5);
    const p = randomSpot(room, rng);
    for (const sensor of plan.sensors) {
      const ratio = simulateRatio(plan, sensor, p, active ? WALKING : 0, rng);
      log.set(sensor.id, minute, active ? ratio : Math.min(.9, ratio));
    }
  }
}
