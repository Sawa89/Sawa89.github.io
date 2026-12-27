/* Minutenprotokoll: je Sensor und Minute der höchste Messwert relativ zur Schwelle.
   Werte unter 1 bedeuten Ruhe. Dasselbe Format schreibt der Dienst auf dem Server. */

import { Locator, activity } from './locate.js';

const LEVELS = 35;         // Stufen von 0,1 bis zum 3,5-Fachen der Schwelle
const EMPTY = 255;
export const DAY = 1440;
export const NO_DATA = -2, QUIET = -1;
export const minuteOf = ms => Math.floor(ms / 60000);

export class MinuteLog {
  constructor(size = DAY) {
    this.size = size;
    this.end = null;
    this.series = new Map();
  }

  #row(id) {
    if (!this.series.has(id)) this.series.set(id, new Uint8Array(this.size).fill(EMPTY));
    return this.series.get(id);
  }

  #advance(minute) {
    if (this.end == null) { this.end = minute; return; }
    const step = minute - this.end;
    if (step <= 0) return;
    for (const row of this.series.values()) {
      row.copyWithin(0, Math.min(step, this.size));
      row.fill(EMPTY, Math.max(0, this.size - step));
    }
    this.end = minute;
  }

  /* Behält je Minute den höchsten Wert. */
  set(id, minute, ratio) {
    this.#advance(minute);
    const index = this.size - 1 - (this.end - minute);
    if (index < 0) return;
    const row = this.#row(id), level = Math.min(LEVELS, Math.max(0, Math.floor(ratio * 10 + 1e-6)));
    if (row[index] === EMPTY || level > row[index]) row[index] = level;
  }

  get(id, minute) {
    const row = this.series.get(id);
    const index = this.end == null ? -1 : this.size - 1 - (this.end - minute);
    return !row || index < 0 || index >= this.size || row[index] === EMPTY ? null : row[index] / 10;
  }

  /* Nachricht des Aufzeichnungsdienstes: {"ende":Minute,"werte":{"kueche":"0012a.."}} */
  merge(message) {
    if (!Number.isInteger(message?.ende) || typeof message.werte !== 'object' || !message.werte) return false;
    for (const [id, text] of Object.entries(message.werte)) {
      if (typeof text !== 'string') continue;
      for (let i = 0; i < text.length; i++) {
        const level = text[i] === '.' ? NaN : parseInt(text[i], 36);
        if (Number.isFinite(level)) this.set(id, message.ende - text.length + 1 + i, level / 10);
      }
    }
    return true;
  }
}

/* Ordnet jeder Minute einen Raum zu: Index im Plan, QUIET oder NO_DATA. */
export class RoomTimeline {
  constructor(plan, fingerprints) {
    this.plan = plan;
    this.locator = new Locator(plan, fingerprints);
    this.known = new Map();
  }

  assign(log, minute) {
    const ratios = this.plan.sensors.map(s => log.get(s.id, minute));
    if (ratios.every(r => r == null)) return NO_DATA;
    if (!ratios.some(r => r >= 1)) return QUIET;
    return this.locator.locateAlone(ratios.map(activity));
  }

  /* Minuten vor changedFrom gelten als unverändert und kommen aus dem Zwischenspeicher. */
  all(log, changedFrom = -Infinity) {
    const rooms = new Int8Array(log.size).fill(NO_DATA);
    if (log.end == null) return rooms;
    const known = new Map();
    for (let i = 0; i < log.size; i++) {
      const minute = log.end - log.size + 1 + i;
      rooms[i] = minute < changedFrom && this.known.has(minute) ? this.known.get(minute) : this.assign(log, minute);
      known.set(minute, rooms[i]);
    }
    this.known = known;
    return rooms;
  }
}

/* Aktive Minuten je Raum und Zeitfenster für die Darstellung */
export function binRooms(rooms, roomCount, width) {
  const bins = Array.from({length:roomCount}, () => new Uint8Array(Math.ceil(rooms.length / width)));
  rooms.forEach((room, minute) => { if (room >= 0) bins[room][Math.floor(minute / width)]++; });
  return bins;
}
