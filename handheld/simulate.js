/* Ein Handheld zum Ausprobieren, mit derselben Schnittstelle wie die Bluetooth-Verbindung. */

import { normalize } from './protocol.js';

const EVERY = 200;            // ms zwischen zwei Statusmeldungen, wie am Gerät
const ALLOWED_AFTER = 2000;
const SNAPSHOT_LASTS = 1800;
const LASER_LIMIT = 15000;

export class SimulatedLink {
  #access = 'waiting';
  #tare = {pitch:0, yaw:0};
  #reference = null;
  #referenceTare = null;
  #measuringUntil = 0;
  #isContinuous = false;
  #code = '';

  constructor({onLine, onState}) { Object.assign(this, {onLine, onState}); }

  async open() {
    this.timer = setInterval(() => this.#tell(), EVERY);
    this.onState('open');
  }

  command(line) {
    if (line.startsWith('HELLO;')) {
      if (this.#code) return;
      this.#code = line.slice(6);
      this.allowing = setTimeout(() => { this.#access = 'granted'; }, ALLOWED_AFTER);
    }
    if (this.#access !== 'granted') return;
    if (line === 'START' || line === 'SNAPSHOT') this.#start(line === 'START');
    if (line === 'STOP') this.#measuringUntil = 0;
    if (line === 'TARE') { this.#tare = this.#handheld(); this.#referenceTare = this.#reference; }
  }

  state(line) {
    if (this.#access !== 'granted') return;
    if (line === 'ALIVE') { this.#reference = this.#referenceTare = null; return; }
    const [, pitch, yaw] = line.split(';').map(Number);
    this.#reference = {pitch, yaw};
    this.#referenceTare ??= this.#reference;
  }

  async close() { clearInterval(this.timer); clearTimeout(this.allowing); }

  #start(isContinuous) {
    if (Date.now() < this.#measuringUntil) return;
    this.#isContinuous = isContinuous;
    this.#measuringUntil = Date.now() + (isContinuous ? LASER_LIMIT : SNAPSHOT_LASTS);
  }

  // Eine Hand, die ruhig halten will: langsames Schwanken und etwas Zittern.
  #handheld(t = Date.now() / 1000) {
    return {
      pitch:2.1 * Math.sin(t / 2.3) + .9 * Math.sin(t / .9) + .1 * Math.sin(t * 7),
      yaw:1.9 * Math.cos(t / 3.1) + 1.1 * Math.sin(t / 1.3) + .1 * Math.cos(t * 6)
    };
  }

  #relative(axis) {
    const turned = this.#reference ? this.#reference[axis] - this.#referenceTare[axis] : 0;
    return normalize(this.#handheld()[axis] - this.#tare[axis] - turned);
  }

  #tell() {
    if (!this.#code) return;
    const measuring = Date.now() < this.#measuringUntil;
    if (this.#isContinuous && !measuring && this.#measuringUntil) {
      this.#measuringUntil = 0;
      this.onLine(JSON.stringify({code:this.#code, notice:'Messung beendet: Der Laser wurde abgeschaltet.'}));
    }
    this.onLine(JSON.stringify({
      code:this.#code, access:this.#access, ready:true, measuring, laser:measuring, blocked:false,
      reference:Boolean(this.#reference), pitch:this.#relative('pitch'), yaw:this.#relative('yaw'), pitchTolerance:3, yawTolerance:3
    }));
  }
}
