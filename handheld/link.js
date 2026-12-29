/* Verbindung zum Handheld über Web Bluetooth. Safari kann das nur mit einer Erweiterung, siehe README. */

import { FROM_HANDHELD, LineReader, Outbox, SERVICE, TO_HANDHELD } from './protocol.js';

const RETRY_FOR = 25000;   // ms, der Handheld merkt sich die Freigabe 30 s
const RETRY_EVERY = 1500;
const wait = ms => new Promise(done => setTimeout(done, ms));

// Erst beim Antippen fragen, nicht beim Laden: Eine Erweiterung kann die Schnittstelle nachreichen.
export const hasBluetooth = () => typeof navigator.bluetooth?.requestDevice === 'function';

export class BluetoothLink {
  #outbox = new Outbox();
  #encoder = new TextEncoder();
  #sending = null;
  #closed = false;

  /** onState: 'open' nach jedem Verbinden, 'lost' während neuer Versuche, 'closed' am Ende. */
  constructor({onLine, onState}) { Object.assign(this, {onLine, onState}); }

  async open() {
    this.device = await navigator.bluetooth.requestDevice({filters:[{services:[SERVICE]}]});
    this.device.addEventListener('gattserverdisconnected', this.#onDisconnected);
    await this.#connect();
  }

  async #connect() {
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE);
    const from = await service.getCharacteristic(FROM_HANDHELD);
    const to = await service.getCharacteristic(TO_HANDHELD);
    const reader = new LineReader();

    this.from?.removeEventListener('characteristicvaluechanged', this.listener);
    this.listener = event => {
      const {buffer, byteOffset, byteLength} = event.target.value;
      reader.push(new Uint8Array(buffer, byteOffset, byteLength)).forEach(this.onLine);
    };
    from.addEventListener('characteristicvaluechanged', this.listener);
    await from.startNotifications();

    if (this.#closed) { this.device.gatt.disconnect(); return; }
    this.from = from;
    this.to = to;
    this.#outbox = new Outbox();   // Befehle von vor dem Abbruch dürfen nichts mehr starten
    this.#sending = null;
    this.onState('open');
  }

  #onDisconnected = async () => {
    if (this.#closed) return;
    // Während eines Versuchs meldet sich jeder weitere Abbruch ebenfalls hier.
    if (this.retrying || !this.to) return;
    this.retrying = true;
    this.to = null;
    this.onState('lost');
    const until = Date.now() + RETRY_FOR;
    while (!this.#closed && Date.now() < until) {
      try { await this.#connect(); this.retrying = false; return; } catch { await wait(RETRY_EVERY); }
    }
    this.retrying = false;
    if (!this.#closed) { this.#closed = true; this.onState('closed'); }
  };

  command(line) { this.#outbox.command(line); this.#pump(); }
  state(line) { this.#outbox.state(line); this.#pump(); }

  /** Die Schnittstelle nimmt immer nur einen Schreibvorgang an, deshalb sendet höchstens ein Durchlauf. */
  #pump() {
    if (!this.to) return;
    if (!this.#sending) {
      const run = this.#sendAll(this.to).finally(() => { if (this.#sending === run) this.#sending = null; });
      this.#sending = run;
    }
    return this.#sending;
  }

  async #sendAll(to) {
    for (let next; this.to === to && (next = this.#outbox.next());) {
      try {
        await this.#write(to, next);
      } catch (error) {
        console.warn('Senden fehlgeschlagen', error);
        if (next.important) this.#outbox.putBack(next.line);
        return;
      }
    }
  }

  #write(to, {line, important}) {
    const bytes = this.#encoder.encode(`${line}\n`);
    if (!important && to.properties?.writeWithoutResponse && to.writeValueWithoutResponse) return to.writeValueWithoutResponse(bytes);
    return to.writeValueWithResponse ? to.writeValueWithResponse(bytes) : to.writeValue(bytes);
  }

  async close() {
    if (this.#closed) return;
    this.#closed = true;
    if (this.to) {
      // Reiht sich hinter einen laufenden Schreibvorgang ein. Kommt es nicht an, merkt der Handheld es nach 1,5 s selbst.
      this.#outbox.command('BYE');
      await Promise.race([this.#pump(), wait(500)]);
      this.to = null;
    }
    this.device?.removeEventListener('gattserverdisconnected', this.#onDisconnected);
    this.device?.gatt.disconnect();
  }
}
