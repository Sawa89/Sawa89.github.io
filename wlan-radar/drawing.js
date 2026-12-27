/* Zeichnet den Grundriss: Licht auf einem Canvas, Wände und Symbole als SVG darüber. */

import { bounds, contains, snapDoor } from './plan.js';

const NS = 'http://www.w3.org/2000/svg';
const MARGIN = 0.35, DOOR = 0.86, WALL = 0.11;
const FLOOR = [43, 59, 98], EMBER = [148, 98, 66], LAMP = [255, 206, 107], CORE = [255, 246, 222];
const MAX_HEIGHT = 0.72;        // Anteil der Fensterhöhe
const LIT = 0.5;

const el = (name, attributes, parent) => {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  parent?.append(node);
  return node;
};
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = color => `rgb(${color.join(' ')})`;
/* Blau und Gelb mischen sich zu Grau. Der Umweg über Glut hält das Licht warm. */
const lamplight = t => t < .4 ? mix(FLOOR, EMBER, t / .4) : mix(EMBER, LAMP, (t - .4) / .6);

export class Drawing {
  constructor(stage, svg, canvas) {
    Object.assign(this, {stage, svg, canvas, scale:40, plan:null, selected:null, editing:false});
    this.heat = document.createElement('canvas');
    new ResizeObserver(() => this.plan && this.draw(this.plan)).observe(stage);
  }

  toPlan(event) {
    const box = this.svg.getBoundingClientRect();
    return {x:this.view.x + (event.clientX - box.left) / this.scale, y:this.view.y + (event.clientY - box.top) / this.scale};
  }

  /* Während des Ziehens bleibt der Ausschnitt stehen, sonst springt der Plan unter dem Finger. */
  draw(plan, keepView = false) {
    this.plan = plan;
    if (!keepView || !this.view) this.#fit(bounds(plan));
    const px = 1 / this.scale;
    this.svg.replaceChildren();
    this.#links(plan, px);
    this.#walls(plan, px);
    this.#names(plan, px);
    this.#devices(plan, px);
    if (this.editing) this.#handles(plan, px);
    this.person = el('g', {hidden:''}, this.svg);
    el('circle', {class:'person outer', r:8 * px, 'stroke-width':5 * px}, this.person);
    el('circle', {class:'person', r:8 * px, 'stroke-width':1.5 * px}, this.person);
  }

  #fit(b) {
    const width = this.stage.clientWidth || 360;
    const w = b.w + 2 * MARGIN, h = b.h + 2 * MARGIN;
    this.scale = Math.min(width / w, Math.max(280, innerHeight * MAX_HEIGHT) / h);
    const spare = width / this.scale - w;
    this.view = {x:b.x - MARGIN - spare / 2, y:b.y - MARGIN, w:w + spare, h};
    this.svg.setAttribute('viewBox', `${this.view.x} ${this.view.y} ${this.view.w} ${this.view.h}`);
    this.svg.style.height = `${h * this.scale}px`;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(h * this.scale * ratio);
  }

  #links(plan, px) {
    this.links = plan.sensors.map(s => el('line', {class:'link', x1:plan.router.x, y1:plan.router.y,
      x2:s.x, y2:s.y, 'stroke-width':1.5 * px}, this.svg));
  }

  /* Wände als Linien mit Aussparungen für die Türen */
  #walls(plan, px) {
    const thick = Math.max(WALL, 2.5 * px), doors = plan.doors.map(door => snapDoor(plan, door)).filter(Boolean);
    let d = '';
    for (const r of plan.rooms) {
      for (const [vertical, at, from, to] of [[true, r.x, r.y, r.y + r.h], [true, r.x + r.w, r.y, r.y + r.h],
        [false, r.y, r.x, r.x + r.w], [false, r.y + r.h, r.x, r.x + r.w]]) {
        const cuts = doors.filter(door => door.vertical === vertical && Math.abs((vertical ? door.x : door.y) - at) < .06)
          .map(door => (vertical ? door.y : door.x)).filter(c => c > from - DOOR / 2 && c < to + DOOR / 2).sort((a, b) => a - b);
        let start = from - thick / 2;
        for (const end of [...cuts.map(c => c - DOOR / 2), to + thick / 2]) {
          if (end > start) d += vertical ? `M${at} ${start}V${end}` : `M${start} ${at}H${end}`;
          start = end + DOOR;
        }
      }
    }
    el('path', {class:'wall', d, 'stroke-width':thick}, this.svg);
    for (const door of doors) this.#leaf(plan, door, px);
  }

  /* Das Türblatt schlägt in den größeren der angrenzenden Räume auf. */
  #leaf(plan, {vertical, x, y}, px) {
    const half = DOOR / 2;
    const room = plan.rooms.filter(r => contains(r, {x, y}, .1)).sort((a, b) => b.w * b.h - a.w * a.h)[0];
    const sign = room && (vertical ? room.x + room.w / 2 < x : room.y + room.h / 2 < y) ? -1 : 1;
    const d = vertical
      ? `M${x} ${y - half}h${sign * DOOR}A${DOOR} ${DOOR} 0 0 ${sign > 0 ? 1 : 0} ${x} ${y + half}`
      : `M${x - half} ${y}v${sign * DOOR}A${DOOR} ${DOOR} 0 0 ${sign > 0 ? 0 : 1} ${x + half} ${y}`;
    el('path', {class:'leaf', d, 'stroke-width':px, 'stroke-opacity':.55}, this.svg);
  }

  #names(plan, px) {
    const devices = [plan.router, ...plan.sensors];
    this.names = plan.rooms.map(r => {
      const size = Math.min(17 * px, r.w / Math.max(4, r.name.length) * 1.9);
      const reach = {x:r.name.length * size * .25 + 10 * px, y:size * .6 + 9 * px};
      // Beschriftung so nah wie möglich an die Mitte, ohne Router oder Sensor zu verdecken
      const spots = [.5, .3, .7].flatMap(fy => [.5, .22, .78].map(fx => ({x:r.x + r.w * fx, y:r.y + r.h * fy, off:Math.abs(fx - .5) + Math.abs(fy - .5)})));
      const free = spots.filter(p => p.x - reach.x > r.x - 8 * px && p.x + reach.x < r.x + r.w + 8 * px
        && !devices.some(d => Math.abs(d.x - p.x) < reach.x && Math.abs(d.y - p.y) < reach.y)).sort((a, b) => a.off - b.off);
      const at = free[0] ?? spots[0];
      const text = el('text', {class:'room-name', x:at.x, y:at.y, 'font-size':size}, this.svg);
      text.textContent = r.name;
      return text;
    });
  }

  #devices(plan, px) {
    this.sensors = plan.sensors.map(s => el('rect', {class:'sensor', x:s.x - 5 * px, y:s.y - 5 * px, width:10 * px, height:10 * px,
      'stroke-width':1.5 * px, transform:`rotate(45 ${s.x} ${s.y})`}, this.svg));
    el('circle', {class:'router', cx:plan.router.x, cy:plan.router.y, r:7.5 * px, 'stroke-width':2 * px}, this.svg);
    el('circle', {class:'router-core', cx:plan.router.x, cy:plan.router.y, r:3 * px}, this.svg);
  }

  #handles(plan, px) {
    const drag = (type, index) => ({'data-drag':type, 'data-index':index});
    const reach = 22 * px;
    plan.rooms.forEach((r, i) => el('rect', {class:'hit', x:r.x, y:r.y, width:r.w, height:r.h, ...drag('room', i)}, this.svg));
    plan.doors.forEach((d, i) => el('circle', {class:'hit', cx:d.x, cy:d.y, r:reach * .8, ...drag('door', i)}, this.svg));
    el('circle', {class:'hit', cx:plan.router.x, cy:plan.router.y, r:reach, ...drag('router', 0)}, this.svg);
    plan.sensors.forEach((s, i) => el('circle', {class:'hit', cx:s.x, cy:s.y, r:reach, ...drag('sensor', i)}, this.svg));
    const s = this.selected;
    if (!s) return;
    if (s.type === 'room') {
      const r = plan.rooms[s.index];
      if (!r) return;
      el('rect', {class:'picked', x:r.x, y:r.y, width:r.w, height:r.h, 'stroke-width':3 * px}, this.svg);
      el('circle', {class:'grip', cx:r.x + r.w, cy:r.y + r.h, r:9 * px}, this.svg);
      el('circle', {class:'hit', cx:r.x + r.w, cy:r.y + r.h, r:reach, ...drag('resize', s.index)}, this.svg);
      return;
    }
    const p = s.type === 'router' ? plan.router : plan[`${s.type}s`][s.index];
    if (p) el('circle', {class:'picked', cx:p.x, cy:p.y, r:15 * px, 'stroke-width':3 * px}, this.svg);
  }

  /* glow: Helligkeit je Raum 0..1, activities: je Sensor oder null, person: Position oder null */
  light({glow, locator, activities, person}) {
    const {plan, view} = this, ctx = this.canvas.getContext('2d');
    const k = this.canvas.width / view.w;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
    plan.rooms.forEach((r, i) => {
      ctx.fillStyle = css(lamplight(glow[i] * .8));
      ctx.fillRect(r.x, r.y, r.w, r.h);
      this.names[i].classList.toggle('lit', glow[i] > LIT);
    });
    if (locator && Math.max(...glow) > .02) this.#hotspot(ctx, locator, glow);
    this.links.forEach((line, i) => {
      const hot = activities[i] != null && activities[i] >= 1;
      line.classList.toggle('hot', hot);
      line.setAttribute('stroke-width', (hot ? 2.5 : 1.5) / this.scale);
      this.sensors[i].classList.toggle('off', activities[i] == null);
    });
    this.person.toggleAttribute('hidden', !person);
    this.person.style.display = person ? '' : 'none';
    if (person) this.person.setAttribute('transform', `translate(${person.x} ${person.y})`);
  }

  #hotspot(ctx, locator, glow) {
    const {grid, belief} = locator, {heat} = this;
    if (heat.width !== grid.nx || heat.height !== grid.ny) { heat.width = grid.nx; heat.height = grid.ny; }
    const h = heat.getContext('2d'), image = h.createImageData(grid.nx, grid.ny);
    let peak = 0;
    for (const v of belief) if (v > peak) peak = v;
    for (let n = 0; n < belief.length; n++) {
      if (grid.room[n] < 0) continue;
      image.data.set(CORE, n * 4);
      image.data[n * 4 + 3] = 240 * Math.pow(belief[n] / peak, .8) * glow[grid.room[n]] ** 3;
    }
    h.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.save();
    ctx.beginPath();
    for (const r of this.plan.rooms) ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.drawImage(heat, grid.left, grid.top, grid.nx * grid.cell, grid.ny * grid.cell);
    ctx.restore();
  }
}
