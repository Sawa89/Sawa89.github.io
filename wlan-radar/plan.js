/* Grundriss: Räume als Rechtecke in Metern, dazu Türen, Router und Sensoren.
   Reine Funktionen ohne DOM, damit sie sich mit Node testen lassen. */

export const SNAP = 0.1;
const MIN_ROOM = 0.8;
const MAX_SIZE = 40;
const DOOR_REACH = 0.25;

export const DEFAULT_PLAN = Object.freeze({
  rooms: [
    {id:'wohnzimmer', name:'Wohnzimmer', x:0, y:0, w:4.2, h:4.2},
    {id:'kueche', name:'Küche', x:4.2, y:0, w:3.4, h:2.9},
    {id:'bad', name:'Bad', x:7.6, y:0, w:2.2, h:2.9},
    {id:'flur', name:'Flur', x:4.2, y:2.9, w:5.6, h:1.3},
    {id:'arbeitszimmer', name:'Arbeitszimmer', x:0, y:4.2, w:5.4, h:3.2},
    {id:'schlafzimmer', name:'Schlafzimmer', x:5.4, y:4.2, w:4.4, h:3.2}
  ],
  doors: [
    {x:4.2, y:3.5}, {x:5.9, y:2.9}, {x:8.7, y:2.9}, {x:4.8, y:4.2}, {x:7.4, y:4.2}, {x:9.8, y:3.5}
  ],
  router: {x:6.8, y:3.6},
  sensors: [
    {id:'wohnzimmer', x:0.4, y:0.4}, {id:'kueche', x:4.7, y:0.4}, {id:'bad', x:9.4, y:0.4},
    {id:'arbeitszimmer', x:0.4, y:7.0}, {id:'schlafzimmer', x:9.4, y:7.0}
  ]
});

export const clonePlan = plan => structuredClone(plan);
export const round = value => Math.round(value * 100) / 100;
export const snap = value => round(Math.round(value / SNAP) * SNAP);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function slug(name) {
  const map = {ä:'ae', ö:'oe', ü:'ue', ß:'ss'};
  return name.trim().toLowerCase().replace(/[äöüß]/g, c => map[c])
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function uniqueId(base, taken) {
  const stem = base || 'raum';
  if (!taken.includes(stem)) return stem;
  let n = 2;
  while (taken.includes(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

export function bounds(plan) {
  if (!plan.rooms.length) return {x:0, y:0, w:6, h:5};
  const left = Math.min(...plan.rooms.map(r => r.x)), top = Math.min(...plan.rooms.map(r => r.y));
  const right = Math.max(...plan.rooms.map(r => r.x + r.w));
  const bottom = Math.max(...plan.rooms.map(r => r.y + r.h));
  return {x:left, y:top, w:right - left, h:bottom - top};
}

export const contains = (room, p, reach = 0) =>
  p.x >= room.x - reach && p.x <= room.x + room.w + reach &&
  p.y >= room.y - reach && p.y <= room.y + room.h + reach;

export const roomAt = (plan, p) => plan.rooms.find(room => contains(room, p)) ?? null;
export const roomIdOf = (plan, p) => roomAt(plan, p)?.id ?? null;
export const centerOf = room => ({x:room.x + room.w / 2, y:room.y + room.h / 2});

/* Ein Sensor heißt wie sein Raum. Bei mehreren im selben Raum hilft die Kennung. */
export function sensorName(plan, sensor) {
  const room = roomAt(plan, sensor);
  if (!room) return sensor.id;
  const shared = plan.sensors.some(other => other !== sensor && roomAt(plan, other) === room);
  return shared ? `${room.name} (${sensor.id})` : room.name;
}

/* Eine Tür gehört auf die nächste Wand. Liefert Lage und Wandrichtung. */
export function snapDoor(plan, p) {
  let best = null;
  for (const r of plan.rooms) {
    const edges = [
      {vertical:true, at:r.x, from:r.y, to:r.y + r.h}, {vertical:true, at:r.x + r.w, from:r.y, to:r.y + r.h},
      {vertical:false, at:r.y, from:r.x, to:r.x + r.w}, {vertical:false, at:r.y + r.h, from:r.x, to:r.x + r.w}
    ];
    for (const e of edges) {
      const along = clamp(e.vertical ? p.y : p.x, e.from, e.to);
      const distance = Math.hypot((e.vertical ? p.x : p.y) - e.at, (e.vertical ? p.y : p.x) - along);
      if (best && distance >= best.distance - 1e-9) continue;
      best = {distance, vertical:e.vertical,
        x:round(e.vertical ? e.at : along), y:round(e.vertical ? along : e.at)};
    }
  }
  return best;
}

const doorRooms = (plan, door) => plan.rooms.filter(room => contains(room, door, DOOR_REACH));

/* Weg durch die Türen, per Breitensuche von Raum zu Raum. */
export function route(plan, from, to) {
  const start = roomAt(plan, from), goal = roomAt(plan, to);
  if (!start || !goal || start === goal) return [to];
  const queue = [[start, []]], seen = new Set([start.id]);
  while (queue.length) {
    const [room, path] = queue.shift();
    for (const door of plan.doors) {
      const linked = doorRooms(plan, door);
      if (!linked.includes(room)) continue;
      for (const next of linked) {
        if (seen.has(next.id)) continue;
        const via = [...path, {x:door.x, y:door.y}];
        if (next === goal) return [...via, to];
        seen.add(next.id);
        queue.push([next, via]);
      }
    }
  }
  return [to];
}

const finite = value => typeof value === 'number' && Number.isFinite(value);
const isPoint = p => p && finite(p.x) && finite(p.y);

/* Prüft gespeicherte oder vom Server geladene Grundrisse. Ungültiges fällt weg. */
export function readPlan(raw) {
  if (!raw || !Array.isArray(raw.rooms) || !isPoint(raw.router)) return null;
  const rooms = [], ids = [];
  for (const r of raw.rooms.slice(0, 30)) {
    if (!isPoint(r) || !finite(r.w) || !finite(r.h) || typeof r.name !== 'string') continue;
    const id = uniqueId(typeof r.id === 'string' ? slug(r.id) : slug(r.name), ids);
    ids.push(id);
    rooms.push({id, name:r.name.slice(0, 30), x:round(r.x), y:round(r.y),
      w:clamp(round(r.w), MIN_ROOM, MAX_SIZE), h:clamp(round(r.h), MIN_ROOM, MAX_SIZE)});
  }
  if (!rooms.length) return null;
  const point = p => ({x:round(p.x), y:round(p.y)});
  const sensors = [];
  for (const s of (raw.sensors ?? []).slice(0, 16)) {
    if (!isPoint(s) || typeof s.id !== 'string' || !slug(s.id)) continue;
    if (sensors.some(other => other.id === slug(s.id))) continue;
    sensors.push({id:slug(s.id), ...point(s)});
  }
  return {rooms, sensors, router:point(raw.router),
    doors:(raw.doors ?? []).filter(isPoint).slice(0, 40).map(point)};
}

export function resizeRoom(room, right, bottom) {
  room.w = round(clamp(snap(right - room.x), MIN_ROOM, MAX_SIZE));
  room.h = round(clamp(snap(bottom - room.y), MIN_ROOM, MAX_SIZE));
}

/* Rastet an den Kanten der Nachbarräume ein, damit Wände bündig liegen. */
export function moveRoom(plan, room, x, y, reach = 0.25) {
  const stick = (value, size, edges) => {
    let best = snap(value), distance = reach;
    for (const edge of edges) {
      for (const candidate of [edge, edge - size]) {
        const d = Math.abs(candidate - value);
        if (d < distance) { best = candidate; distance = d; }
      }
    }
    return round(best);
  };
  const others = plan.rooms.filter(other => other !== room);
  room.x = stick(x, room.w, others.flatMap(o => [o.x, o.x + o.w]));
  room.y = stick(y, room.h, others.flatMap(o => [o.y, o.y + o.h]));
}
