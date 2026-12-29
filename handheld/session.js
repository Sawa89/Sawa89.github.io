/* Eine Sitzung mit dem Handheld, ohne Oberfläche: anmelden, in Verbindung bleiben, Status deuten, Befehle geben. */

import { Stillness, angleRecord, hello, newCode } from './protocol.js';

const SILENT_AFTER = 1000;      // ms ohne eigenen Status, dann neu anmelden
const STALE_AFTER = 1500;
const NO_ANSWER_AFTER = 5000;
const ALIVE_EVERY = 400;        // Der Handheld bricht nach 1,5 s Stille ab
const ANGLES_FRESH = 500;
const START_PATIENCE = 5000;
const TARE_PATIENCE = 8000;
const NOTICE_LASTS = 6000;

export class Session {
  #link; #now; #opened = false; #ended = false; #isLost = false;
  #openedAt = 0; #heardAt = -Infinity; #othersAt = -Infinity; #helloAt = -Infinity; #aliveAt = -Infinity;
  #angles = null; #anglesAt = -Infinity; #anglesSentAt = -Infinity; #stillness = new Stillness();
  #startAskedAt = null; #tareAskedAt = null; #notice = null;

  /** onEnd: Die Verbindung ist endgültig weg. */
  constructor(Link, {now = Date.now, onEnd = () => {}} = {}) {
    this.#now = now;
    this.code = newCode();
    this.status = null;
    this.hasTared = false;
    this.#link = new Link({
      onLine:line => this.#receive(line),
      onState:state => {
        if (state === 'open') { this.#opened = true; this.#isLost = false; this.#openedAt = now(); this.#helloAt = -Infinity; this.tick(); }
        if (state === 'lost') { this.#isLost = true; this.#startAskedAt = this.#tareAskedAt = null; this.hasTared = false; }
        if (state === 'closed') { this.#ended = true; onEnd(); }
      }
    });
  }

  open() { return this.#link.open(); }
  close() { this.#ended = true; return this.#link.close(); }

  get view() {
    if (this.#isLost && this.status?.access === 'granted') return 'control';
    if (!this.#opened || this.#isLost) return 'connecting';
    if (!this.status) return this.#now() - this.#othersAt < STALE_AFTER ? 'busy' : 'connecting';
    return {waiting:'waiting', refused:'refused', granted:'control'}[this.status.access] ?? 'connecting';
  }

  get isLost() { return this.#isLost; }
  get isStale() { return this.#isLost || this.#now() - this.#heardAt > STALE_AFTER; }
  get getsNoAnswer() { return this.#opened && !this.#isLost && !this.status && this.#now() - this.#openedAt > NO_ANSWER_AFTER; }
  get isStarting() { return this.#startAskedAt !== null; }
  get isTaring() { return this.#tareAskedAt !== null; }
  get notice() { return this.#notice && this.#now() - this.#notice.at < NOTICE_LASTS ? this.#notice.text : ''; }

  say(text) { this.#notice = {text, at:this.#now()}; }

  snapshot() { this.#start('SNAPSHOT'); }
  start() { this.#start('START'); }

  #start(line) {
    if (this.isStale || this.isStarting || this.status?.measuring) return;
    this.#notice = null;
    this.#startAskedAt = this.#now();
    this.#link.command(line);
  }

  stop() {
    this.#startAskedAt = null;
    this.#link.command('STOP');
  }

  /** Liegt das iPhone als Referenz auf, wird erst genullt, wenn es ruhig liegt. */
  tare() {
    this.#notice = null;
    if (this.#angles) this.#tareAskedAt = this.#now();
    else this.#tare();
  }

  #tare() {
    this.#tareAskedAt = null;
    this.#link.command('TARE');
    this.hasTared = true;
    this.say('Genullt.');
  }

  /** Aktuelle Lage des iPhones als Referenz, null wenn es keine mehr ist. */
  setAngles(angles) {
    if (!angles || !this.#angles) this.hasTared = false;
    if (!angles) this.#tareAskedAt = null;
    this.#angles = angles;
    this.#anglesAt = this.#now();
    if (angles) this.#stillness.push(angles, this.#anglesAt);
  }

  /** Neu fragen, nachdem am Handheld abgelehnt wurde. Mit neuem Code, sonst bliebe es bei der Ablehnung. */
  askAgain() {
    this.code = newCode();
    this.status = null;
    this.#heardAt = this.#helloAt = -Infinity;
    this.#openedAt = this.#now();
    this.tick();
  }

  /** Etwa alle 100 ms aufrufen. */
  tick() {
    if (!this.#opened || this.#isLost || this.#ended) return;
    const now = this.#now();

    if (now - this.#heardAt > SILENT_AFTER && now - this.#helloAt >= SILENT_AFTER) {
      this.#helloAt = now;
      this.#link.command(hello(this.code));
    }

    if (this.#angles && now - this.#anglesAt < ANGLES_FRESH) {
      // Nach einer Pause beginnt der Handheld mit der Referenz wieder bei null.
      if (now - this.#anglesSentAt > STALE_AFTER) this.hasTared = false;
      this.#anglesSentAt = now;
      this.#link.state(angleRecord(this.#angles));
    } else if (now - this.#aliveAt >= ALIVE_EVERY) {
      this.#aliveAt = now;
      this.hasTared &&= !this.#angles;
      this.#link.state('ALIVE');
    }

    if (this.isTaring) {
      if (this.#stillness.isStill(this.#tareAskedAt, now)) this.#tare();
      else if (now - this.#tareAskedAt > TARE_PATIENCE) {
        this.#tareAskedAt = null;
        this.say('Nicht genullt: Das iPhone lag nicht ruhig genug.');
      }
    }

    if (this.isStarting && now - this.#startAskedAt > START_PATIENCE) {
      // Steckt der Start noch in der Verbindung, darf er den Laser nicht mehr einschalten.
      this.stop();
      this.say('Der Handheld hat keine Messung gemeldet, der Start ist zurückgenommen.');
    }
  }

  #receive(line) {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (this.#ended || !message) return;
    if (message.code !== this.code) { this.#othersAt = this.#now(); return; }

    if (message.notice) {
      this.#startAskedAt = null;
      this.say(message.notice);
      return;
    }

    this.#heardAt = this.#now();
    if (message.measuring) this.#startAskedAt = null;
    this.status = message;
  }
}
