const test = require('node:test');
const assert = require('node:assert/strict');
const { create, sample, mark, nearest, history, pushSpectrum, spectrumAt, bins } =
  require('../sensorfusion/telemetry.js');

function state(t, acceleration, changes={}) {
  return {
    t, lin:[acceleration,0,0], spin:null, gpsT:-Infinity, speed:null, steps:0,
    nav:{on:false, goodT:-Infinity, altT:-Infinity, dist:0}, ...changes
  };
}

test('Kurzer Stoß und zeitversetzte maximale Drehrate im selben Zeitfenster', () => {
  const log=create();
  sample(log,state(.02,.1));
  sample(log,state(.06,9.80665,{spin:5}));
  sample(log,state(.12,.2,{spin:78}));
  assert.equal(log.points.length,1);
  assert.equal(log.points[0].g,1);
  assert.equal(log.best.g.spin,5);
  assert.equal(log.best.spin.t,.12);
  assert.equal(log.best.spin.spin,78);
});

test('Keine erfundenen Messwerte bei fehlendem oder altem GPS', () => {
  const log=create();
  sample(log,state(1,0));
  assert.equal(log.points[0].east,null);
  assert.equal(log.points[0].spin,null);
  assert.equal(log.points[0].cad,null);
  const known={gpsT:3,speed:2,nav:{on:true,pe:4,pn:8,goodT:3,altT:3,altF:-2}};
  sample(log,state(4,0,known));
  sample(log,state(20,0,known));
  assert.equal(log.points[1].speed,7.2);
  assert.equal(log.best.alt.alt,-2);
  assert.equal(log.points[2].gps,false);
  assert.equal(log.points[2].alt,null);
  assert.equal(log.points[2].speed,null);
});

test('Langzeitverdichtung bewahrt Spitzen und Reihenfolge', () => {
  const log=create();
  for(let i=0;i<30000;i++) sample(log,state(i/4,i===31?23:1));
  assert.ok(log.points.length<=7200);
  assert.ok(log.points.every((p,i)=>!i||log.points[i-1].t<p.t));
  assert.equal(nearest(log.points,7.74),log.best.g);
  assert.equal(nearest(log.points,-1),log.points[0]);
  assert.equal(nearest(log.points,Infinity),log.points.at(-1));
  assert.equal(nearest([],0),undefined);
});

test('Abschnittsvergleich nutzt alle Rohwerte, Zeitgewichte und getrennte Intervalle', () => {
  const log=create();
  sample(log,state(0,100));
  mark(log,state(0,100));
  assert.equal(mark(log,state(0,100)),false);
  sample(log,state(.02,3));
  sample(log,state(.08,1));
  mark(log,state(.08,1,{steps:2}));
  const first=log.marks[1].interval;
  assert.ok(Math.abs(first.rms-Math.sqrt(3))<1e-8);
  assert.equal(first.distance,null);
  assert.equal(first.steps,2);
  sample(log,state(.16,2));
  mark(log,state(.16,2,{steps:3}));
  assert.equal(log.marks[2].interval.rms,2);
  assert.equal(log.marks[2].interval.steps,1);
});

test('Spektrogramm behält eigene Abtastraten und keine Daten aus Lücken', () => {
  const h=history(), buffer=new Float32Array(bins);
  for(let i=0;i<120;i++) {
    buffer[17]=i;
    pushSpectrum(h,i/4,i%2?60:50,buffer);
  }
  assert.equal(h.length,100);
  assert.equal(spectrumAt(h,2),-1);
  const i=spectrumAt(h,27.1);
  assert.equal(h.amp[i*bins+17],108);
  assert.equal(h.hz[i],50);
  assert.equal(spectrumAt(h,31),-1);
});
