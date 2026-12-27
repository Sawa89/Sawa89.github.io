/* Tagesverlauf: eine Zeile je Raum, hell = Bewegung. Mit Zeiger oder Tastatur ablesbar. */

import { binRooms, NO_DATA, QUIET } from './history.js';

const BIN = 10;                         // Minuten je Kästchen
const LAMP = '255 206 107', FLOOR = '#2b3b62';
const clock = minute => new Date(minute * 60000).toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit'});
export const duration = minutes => minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;

export class Timeline {
  constructor({rows, hours, cursor, slider, readout}) {
    Object.assign(this, {rows, hours, cursor, slider, readout, picked:null});
    slider.addEventListener('input', () => this.#pick(Number(slider.value)));
    slider.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const box = slider.getBoundingClientRect();
      this.#pick(Math.round((e.clientX - box.left) / box.width * (this.rooms.length - 1)));
    });
    slider.addEventListener('pointerleave', () => this.#pick(null));
    slider.addEventListener('blur', () => this.#pick(null));
    new ResizeObserver(() => this.rooms && this.#paint()).observe(rows);
  }

  show(plan, rooms, end) {
    Object.assign(this, {plan, rooms, end});
    this.bins = binRooms(rooms, plan.rooms.length, BIN);
    this.rows.replaceChildren(...plan.rooms.map((room, i) => {
      const row = document.createElement('div'), name = document.createElement('span');
      const canvas = document.createElement('canvas'), sum = document.createElement('b');
      name.textContent = room.name;
      const total = this.bins[i].reduce((a, b) => a + b, 0);
      sum.textContent = total ? duration(total) : '–';
      canvas.setAttribute('aria-hidden', 'true');
      row.append(name, canvas, sum);
      return row;
    }));
    this.#axis();
    this.#paint();
    this.#pick(this.picked);
  }

  #axis() {
    this.hours.replaceChildren();
    const start = this.end - this.rooms.length + 1;
    for (let minute = start; minute <= this.end; minute++) {
      const date = minute % 15 === 0 ? new Date(minute * 60000) : null;
      if (!date || date.getMinutes() || date.getHours() % 6) continue;
      const label = document.createElement('span'), at = (minute - start) / this.rooms.length;
      if (at < .04 || at > .96) continue;
      label.textContent = `${date.getHours()}:00`;
      label.style.left = `${at * 100}%`;
      this.hours.append(label);
    }
  }

  #paint() {
    const ratio = Math.min(devicePixelRatio || 1, 3), count = this.bins[0]?.length ?? 0;
    [...this.rows.children].forEach((row, i) => {
      const canvas = row.children[1], width = Math.round(canvas.clientWidth * ratio), height = 18 * ratio;
      if (!width) return;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d'), step = width / count;
      for (let b = 0; b < count; b++) {
        const known = this.rooms.subarray(b * BIN, (b + 1) * BIN).some(room => room !== NO_DATA);
        const x = Math.round(b * step), w = Math.round((b + 1) * step) - x;
        if (!known) continue;
        ctx.fillStyle = FLOOR;
        ctx.fillRect(x, 0, w, height);
        if (!this.bins[i][b]) continue;
        ctx.fillStyle = `rgb(${LAMP} / ${Math.min(1, .4 + this.bins[i][b] / BIN)})`;
        ctx.fillRect(x, 0, w, height);
      }
    });
  }

  #pick(index) {
    this.picked = index;
    this.cursor.hidden = index == null;
    if (!this.rooms) return;
    if (index == null) { this.readout.textContent = this.#summary(); return; }
    const bin = Math.min(this.bins[0].length - 1, Math.max(0, Math.floor(index / BIN)));
    this.cursor.style.left = `${(bin + .5) / this.bins[0].length * 100}%`;
    const start = this.end - this.rooms.length + 1 + bin * BIN;
    const active = this.plan.rooms.map((room, i) => [room.name, this.bins[i][bin]]).filter(([, n]) => n)
      .sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n} min`);
    const known = this.rooms.subarray(bin * BIN, (bin + 1) * BIN).some(room => room !== NO_DATA);
    const text = `${clock(start)} bis ${clock(start + BIN)}: ${active.join(', ') || (known ? 'ruhig' : 'keine Daten')}`;
    this.readout.textContent = text;
    this.slider.setAttribute('aria-valuetext', text);
  }

  #summary() {
    const moving = this.rooms.reduce((n, room) => n + (room > QUIET ? 1 : 0), 0);
    if (!moving) return this.rooms.some(room => room === QUIET) ? 'Keine Bewegung aufgezeichnet' : 'Noch keine Aufzeichnung';
    const last = this.rooms.findLastIndex(room => room >= 0);
    return `Insgesamt ${duration(moving)} Bewegung, zuletzt um ${clock(this.end - this.rooms.length + 1 + last)}`;
  }
}
