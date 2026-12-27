/* Grundriss bearbeiten: antippen, ziehen, Maße eingeben, rückgängig machen. */

import { bounds, clonePlan, moveRoom, resizeRoom, roomAt, round, sensorName, slug, snap, snapDoor, uniqueId } from './plan.js';

const UNDO_STEPS = 40;
const number = value => Number(String(value).replace(',', '.'));
const metres = value => value.toFixed(2).replace(/0$/, '').replace('.', ',');

export class Editor {
  #undo = []; #drag = null;

  constructor({drawing, svg, inspector, undoButton, getPlan, onChange}) {
    Object.assign(this, {drawing, svg, inspector, undoButton, getPlan, onChange});
    svg.addEventListener('pointerdown', e => this.#down(e));
    svg.addEventListener('pointermove', e => this.#move(e));
    svg.addEventListener('pointerup', () => this.#up());
    svg.addEventListener('pointercancel', () => this.#up());
    undoButton.addEventListener('click', () => this.undo());
  }

  enable(on) {
    this.drawing.editing = on;
    if (!on) this.drawing.selected = null;
    this.#inspect();
  }

  undo() {
    const plan = this.#undo.pop();
    this.undoButton.disabled = !this.#undo.length;
    if (!plan) return;
    this.drawing.selected = null;
    this.onChange(plan);
    this.#inspect();
  }

  #remember() {
    this.#undo.push(clonePlan(this.getPlan()));
    if (this.#undo.length > UNDO_STEPS) this.#undo.shift();
    this.undoButton.disabled = false;
  }

  #edit(change) {
    this.#remember();
    const plan = clonePlan(this.getPlan());
    change(plan);
    this.onChange(plan);
    this.#inspect();
  }

  add(type) {
    this.#edit(plan => {
      const b = bounds(plan);
      if (type === 'room') {
        const name = `Raum ${plan.rooms.length + 1}`;
        plan.rooms.push({id:uniqueId(slug(name), plan.rooms.map(r => r.id)), name, x:b.x, y:b.y + b.h, w:3, h:3});
        this.drawing.selected = {type, index:plan.rooms.length - 1};
      } else if (type === 'door') {
        const door = snapDoor(plan, {x:b.x + b.w / 2, y:b.y + b.h / 2});
        plan.doors.push({x:door.x, y:door.y});
        this.drawing.selected = {type, index:plan.doors.length - 1};
      } else {
        const taken = plan.sensors.map(s => s.id);
        const free = plan.rooms.find(r => !plan.sensors.some(s => roomAt(plan, s) === r)) ?? plan.rooms[0];
        plan.sensors.push({id:uniqueId(slug(free.name), taken), x:round(free.x + free.w / 2), y:round(free.y + .3)});
        this.drawing.selected = {type, index:plan.sensors.length - 1};
      }
    });
  }

  placeSensor(id) {
    this.#edit(plan => {
      const room = plan.rooms.find(r => r.id === id || slug(r.name) === id) ?? plan.rooms[0];
      plan.sensors.push({id, x:round(room.x + room.w / 2), y:round(room.y + .3)});
      this.drawing.selected = {type:'sensor', index:plan.sensors.length - 1};
    });
  }

  #down(event) {
    const type = event.target.dataset?.drag;
    if (!this.drawing.editing) return;
    if (!type) { this.#select(null); return; }
    const index = Number(event.target.dataset.index), plan = this.getPlan(), at = this.drawing.toPlan(event);
    const origin = type === 'router' ? plan.router : plan[type === 'resize' ? 'rooms' : `${type}s`][index];
    this.#drag = {type, index, dx:at.x - origin.x, dy:at.y - origin.y, start:at, moved:false};
    this.svg.setPointerCapture(event.pointerId);
    if (type !== 'resize') this.#select({type, index});
  }

  #select(selected) {
    this.drawing.selected = selected;
    this.drawing.draw(this.getPlan(), true);
    this.#inspect();
  }

  #move(event) {
    const drag = this.#drag;
    if (!drag) return;
    const at = this.drawing.toPlan(event);
    if (!drag.moved) {
      if (Math.hypot(at.x - drag.start.x, at.y - drag.start.y) * this.drawing.scale < 5) return;
      drag.moved = true;
      this.#remember();
    }
    const plan = clonePlan(this.getPlan()), x = at.x - drag.dx, y = at.y - drag.dy;
    if (drag.type === 'room') this.#moveRoom(plan, drag.index, x, y);
    else if (drag.type === 'resize') resizeRoom(plan.rooms[drag.index], at.x, at.y);
    else if (drag.type === 'door') { const d = snapDoor(plan, {x, y}); plan.doors[drag.index] = {x:d.x, y:d.y}; }
    else Object.assign(drag.type === 'router' ? plan.router : plan.sensors[drag.index], {x:snap(x), y:snap(y)});
    this.onChange(plan, true);
  }

  /* Geräte im Raum wandern mit, Türen an seinen Wänden ebenso. */
  #moveRoom(plan, index, x, y) {
    const room = plan.rooms[index], from = {x:room.x, y:room.y};
    const inside = [plan.router, ...plan.sensors].filter(p => roomAt(plan, p) === room);
    const doors = plan.doors.filter(d => plan.rooms.filter(r => d.x >= r.x - .05 && d.x <= r.x + r.w + .05
      && d.y >= r.y - .05 && d.y <= r.y + r.h + .05).every(r => r === room));
    moveRoom(plan, room, x, y);
    for (const p of [...inside, ...doors]) { p.x = round(p.x + room.x - from.x); p.y = round(p.y + room.y - from.y); }
  }

  #up() {
    if (!this.#drag) return;
    const moved = this.#drag.moved;
    this.#drag = null;
    if (moved) this.onChange(this.getPlan());
    this.#inspect();
  }

  #inspect() {
    const box = this.inspector, s = this.drawing.selected, plan = this.getPlan();
    box.replaceChildren();
    if (!s || !this.drawing.editing) return;
    const heading = document.createElement('h2'), fields = document.createElement('div');
    fields.className = 'fields';
    box.append(heading, fields);
    if (s.type === 'router') {
      heading.textContent = 'Router';
      this.#hint('Zieh ihn dorthin, wo dein WLAN-Router steht. Bei mehreren Zugangspunkten zählt der, mit dem sich die Sensoren verbinden.');
      return;
    }
    if (s.type === 'room') {
      const room = plan.rooms[s.index];
      heading.textContent = 'Raum';
      this.#field(fields, 'Name', room.name, value => value.trim() && this.#edit(p => { p.rooms[s.index].name = value.trim().slice(0, 30); }));
      this.#field(fields, 'Breite in m', metres(room.w), value => number(value) > 0 && this.#edit(p => { const r = p.rooms[s.index]; resizeRoom(r, r.x + number(value), r.y + r.h); }), 'decimal');
      this.#field(fields, 'Tiefe in m', metres(room.h), value => number(value) > 0 && this.#edit(p => { const r = p.rooms[s.index]; resizeRoom(r, r.x + r.w, r.y + number(value)); }), 'decimal');
      if (plan.rooms.length > 1) this.#remove(fields, 'Raum löschen', p => p.rooms.splice(s.index, 1));
    } else if (s.type === 'sensor') {
      const sensor = plan.sensors[s.index];
      heading.textContent = `Sensor ${sensorName(plan, sensor)}`;
      this.#field(fields, 'Kennung', sensor.id, value => {
        const id = slug(value);
        if (id && !plan.sensors.some((o, i) => i !== s.index && o.id === id)) this.#edit(p => { p.sensors[s.index].id = id; });
        else this.#inspect();
      });
      this.#remove(fields, 'Sensor löschen', p => p.sensors.splice(s.index, 1));
      this.#hint('Die Kennung muss der Zeile „raum“ in der sensor.yaml entsprechen.');
    } else {
      heading.textContent = 'Tür';
      this.#remove(fields, 'Tür löschen', p => p.doors.splice(s.index, 1));
    }
  }

  #field(parent, title, value, apply, mode) {
    const label = document.createElement('label'), input = document.createElement('input');
    input.value = value;
    if (mode) input.inputMode = mode;
    input.addEventListener('change', () => apply(input.value));
    label.append(title, input);
    parent.append(label);
  }

  #remove(parent, title, change) {
    const button = document.createElement('button');
    button.textContent = title;
    button.addEventListener('click', () => { this.drawing.selected = null; this.#edit(change); });
    parent.append(button);
  }

  #hint(text) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = text;
    this.inspector.append(p);
  }
}
