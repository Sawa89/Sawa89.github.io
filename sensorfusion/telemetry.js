/* Eigene Zeitbasis für die Übersicht. Nicht Teil der Wiedergabe-Checkpoints:
   Vor- und Zurückspulen sollen dieselbe vollständige Spur zeigen. */
const Telemetry = (() => {
  const metrics = {
    g:     { label: 'Beschleunigung', unit: 'g', digits: 2, minSpan: 0.05 },
    speed: { label: 'Tempo', unit: 'km/h', digits: 1, minSpan: 1 },
    alt:   { label: 'Höhe', unit: 'm', digits: 1, minSpan: 3 },
    cad:   { label: 'Schrittfrequenz', unit: '/min', digits: 0, minSpan: 60 },
    spin:  { label: 'Drehrate', unit: '°/s', digits: 0, minSpan: 10 }
  };
  const keys = Object.keys(metrics);
  function create() {
    return { points: [], best: {}, dt: 0.25, end: 0, count: 0,
      marks: [], integral: 0, seconds: 0, peak: 0 };
  }

  function point(s) {
    const v = s.nav, t = s.t;
    return {
      t, g: Math.hypot(...s.lin) / 9.80665, spin: s.spin,
      speed: t - s.gpsT < 5 && s.speed != null ? s.speed * 3.6 : null,
      alt: t - v.altT < 15 ? v.altF : null, cad: s.cad || null,
      east: v.on ? v.pe : null, north: v.on ? v.pn : null, gps: t - v.goodT < 3,
      dist: v.dist, steps: s.steps, state: s.state
    };
  }

  // Abschnitte erst ab der ersten Marke auswerten. Auch in der Demo zählt
  // dadurch nur das bewusst gewählte Intervall, ohne die Vorschau.
  function mark(log, s) {
    const p = point(s), prev = log.marks.at(-1);
    if (prev && p.t <= prev.t) return false;
    if (prev && log.seconds > 0) {
      p.interval = {
        duration: p.t - prev.t, rms: Math.sqrt(log.integral / log.seconds),
        peak: log.peak, distance: prev.east != null && p.east != null ? p.dist - prev.dist : null,
        steps: p.steps - prev.steps
      };
    }
    log.marks.push(p);
    log.integral = log.seconds = log.peak = 0;
    return true;
  }

  // Pro Zeitfenster die stärkste lineare Beschleunigung mit ihren Begleitwerten
  // behalten. Die Extrema aller Kanäle zusätzlich in voller Zeitauflösung suchen.
  function sample(log, s) {
    const p = point(s), {t,g,speed,alt} = p;
    if (log.marks.length) {
      const dt = Math.min(0.1, Math.max(0, t - log.end));
      log.integral += (g * 9.80665)**2 * dt;
      log.seconds += dt;
      log.peak = Math.max(log.peak,g);
    }
    const last = log.points.at(-1);
    const fresh = !last || Math.floor(t / log.dt) !== Math.floor(last.t / log.dt);
    const replace = fresh || g > last.g;
    const best = log.best;
    log.end = t;
    if (!replace && !(s.spin > (best.spin?.spin ?? 0) || speed > (best.speed?.speed ?? 0) ||
        (alt != null && (!best.alt || alt > best.alt.alt)) || s.cad > (best.cad?.cad ?? 0))) return;
    for (const k of keys) {
      if (Number.isFinite(p[k]) && (!best[k] || p[k] > best[k][k])) best[k] = p;
    }
    if (!replace) return;
    if (fresh) log.points.push(p);
    else log.points[log.points.length - 1] = p;
    log.count++;
    // Paarweise Zeitfenster zusammenfassen, ohne Stoßspitzen zu mitteln.
    if (log.points.length > 7200) {
      log.dt *= 2;
      const out = [];
      for (const point of log.points) {
        const prev = out.at(-1);
        if (!prev || Math.floor(point.t / log.dt) !== Math.floor(prev.t / log.dt)) out.push(point);
        else if (point.g > prev.g) out[out.length - 1] = point;
      }
      log.points = out;
    }
  }

  function nearest(points, t) {
    let a = 0, b = points.length - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (points[m].t < t) a = m + 1;
      else b = m;
    }
    return a && t - points[a - 1].t < points[a].t - t ? points[a - 1] : points[a];
  }

  // Fester Pegelmaßstab über die Zeit. Jede FFT behält ihre eigene Abtastrate.
  const columns = 100, bins = 128;
  function history() {
    return { time: new Float64Array(columns), hz: new Float32Array(columns),
      amp: new Float32Array(columns * bins), next: 0, length: 0 };
  }
  function pushSpectrum(h, time, hz, spec) {
    const i = h.next;
    h.time[i] = time;
    h.hz[i] = hz;
    h.amp.set(spec, i * bins);
    h.next = (i + 1) % columns;
    h.length = Math.min(columns, h.length + 1);
  }
  function spectrumAt(h, t) {
    // Nicht über Lücken springen (z. B. nach schnellem Spulen).
    for (let j = 0; j < h.length; j++) {
      const i = (h.next - 1 - j + columns) % columns;
      if (h.time[i] <= t + 0.001) return t - h.time[i] < 0.4 ? i : -1;
    }
    return -1;
  }
  return { metrics, create, sample, mark, nearest, history, pushSpectrum, spectrumAt, bins };
})();
if (typeof module !== 'undefined') module.exports = Telemetry;
