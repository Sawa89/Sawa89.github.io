/* Kleiner MQTT-3.1.1-Client über WebSocket: Anmelden, Abonnieren, Empfangen und Senden mit QoS 0. */

const CONNACK = 2, PUBLISH = 3;
const KEEP_ALIVE = 30;                         // s
const RETRY = [1, 2, 5, 10, 30];               // s
const MAX_PACKET = 1 << 20;
const encoder = new TextEncoder(), decoder = new TextDecoder();

export const REFUSED = {
  1:'Der Server unterstützt MQTT 3.1.1 nicht.', 2:'Der Server lehnt die Gerätekennung ab.',
  3:'Der MQTT-Dienst ist gerade nicht verfügbar.', 4:'Benutzername oder Passwort stimmt nicht.',
  5:'Benutzername oder Passwort stimmt nicht.'
};

const text = value => {
  const bytes = encoder.encode(value);
  return [bytes.length >> 8, bytes.length & 255, ...bytes];
};

function packet(type, flags, body) {
  const size = [];
  let rest = body.length;
  do {
    const digit = rest % 128;
    rest = Math.floor(rest / 128);
    size.push(rest ? digit | 128 : digit);
  } while (rest);
  return Uint8Array.from([type << 4 | flags, ...size, ...body]);
}

export const connectPacket = ({clientId, user, password}) => packet(1, 0, [
  ...text('MQTT'), 4, (user ? 128 : 0) | (user && password ? 64 : 0) | 2, 0, KEEP_ALIVE,
  ...text(clientId), ...(user ? text(user) : []), ...(user && password ? text(password) : [])
]);
export const subscribePacket = (id, topic) => packet(8, 2, [id >> 8, id & 255, ...text(topic), 0]);
export const publishPacket = (topic, payload, retain = false) =>
  packet(PUBLISH, retain ? 1 : 0, [...text(topic), ...encoder.encode(payload)]);
const PING = packet(12, 0, []), DISCONNECT = packet(14, 0, []);

/* Setzt Pakete zusammen, auch wenn sie über mehrere WebSocket-Nachrichten verteilt ankommen. */
export class PacketReader {
  #buffer = new Uint8Array(0);

  *push(chunk) {
    const joined = new Uint8Array(this.#buffer.length + chunk.length);
    joined.set(this.#buffer);
    joined.set(chunk, this.#buffer.length);
    let at = 0;
    while (joined.length - at >= 2) {
      let size = 0, shift = 1, head = 1, digit;
      do {
        if (at + head >= joined.length) { this.#buffer = joined.slice(at); return; }
        digit = joined[at + head++];
        size += (digit & 127) * shift;
        shift *= 128;
        if (head > 5 || size > MAX_PACKET) throw new Error('Ungültiges MQTT-Paket');
      } while (digit & 128);
      if (joined.length - at - head < size) break;
      yield this.#parse(joined[at], joined.subarray(at + head, at + head + size));
      at += head + size;
    }
    this.#buffer = joined.slice(at);
  }

  #parse(first, body) {
    const type = first >> 4;
    if (type === CONNACK) return {type, code:body[1]};
    if (type !== PUBLISH) return {type};
    const length = body[0] << 8 | body[1], qos = first >> 1 & 3;
    return {type, topic:decoder.decode(body.subarray(2, 2 + length)), retained:Boolean(first & 1),
      payload:decoder.decode(body.subarray(2 + length + (qos ? 2 : 0)))};
  }
}

/* Aus "radar.beispiel.de" wird "wss://radar.beispiel.de/mqtt". */
export function brokerUrl(input) {
  const raw = input.trim();
  if (!raw) return null;
  const local = /^(ws:\/\/)?(localhost|127\.0\.0\.1)(:|\/|$)/i.test(raw);
  try {
    const url = new URL(/^wss?:\/\//i.test(raw) ? raw : (local ? 'ws://' : 'wss://') + raw.replace(/^https?:\/\//i, ''));
    if (url.protocol === 'ws:' && !local) return null;
    if (url.pathname === '/') url.pathname = '/mqtt';
    return url.href;
  } catch { return null; }
}

/* onState: 'verbindet' | 'verbunden' | 'getrennt' | 'abgelehnt' */
export class MqttClient {
  #socket = null; #retry = 0; #timer = null; #beat = null; #lastSeen = 0; #wanted = false;

  constructor({url, user, password, topic, onMessage, onState, Socket = globalThis.WebSocket}) {
    Object.assign(this, {url, user, password, topic, onMessage, onState, Socket});
    this.clientId = `radar-${Math.random().toString(36).slice(2, 12)}`;
  }

  connect() {
    this.#wanted = true;
    clearTimeout(this.#timer);
    this.#open();
  }

  close() {
    this.#wanted = false;
    clearTimeout(this.#timer);
    if (this.#socket?.readyState === 1) this.#socket.send(DISCONNECT);
    this.#drop();
  }

  publish(topic, payload, retain) {
    if (!this.ready) return false;
    this.#socket.send(publishPacket(topic, payload, retain));
    return true;
  }

  #open() {
    this.#drop();
    this.onState('verbindet');
    const reader = new PacketReader();
    let socket;
    try { socket = new this.Socket(this.url, 'mqtt'); } catch { this.#lost(); return; }
    this.#socket = socket;
    socket.binaryType = 'arraybuffer';
    this.#lastSeen = Date.now();
    this.#beat = setInterval(() => this.#check(), KEEP_ALIVE * 500);
    socket.onopen = () => socket.send(connectPacket(this));
    socket.onclose = socket.onerror = () => { if (socket === this.#socket) this.#lost(); };
    socket.onmessage = event => {
      if (socket !== this.#socket) return;
      this.#lastSeen = Date.now();
      try { for (const p of reader.push(new Uint8Array(event.data))) this.#handle(p); }
      catch (error) { console.error(error); this.#lost(); }
    };
  }

  #handle(p) {
    if (p.type === PUBLISH) { this.onMessage(p.topic, p.payload, p.retained); return; }
    if (p.type !== CONNACK) return;
    if (p.code) {
      this.#wanted = false;
      this.#drop();
      this.onState('abgelehnt', REFUSED[p.code] ?? 'Der Server lehnt die Verbindung ab.');
      return;
    }
    this.ready = true;
    this.#retry = 0;
    this.#socket.send(subscribePacket(1, this.topic));
    this.onState('verbunden');
  }

  #check() {
    if (Date.now() - this.#lastSeen > KEEP_ALIVE * 1500) { this.#lost(); return; }
    if (this.ready) this.#socket.send(PING);
  }

  #drop() {
    clearInterval(this.#beat);
    this.ready = false;
    const socket = this.#socket;
    this.#socket = null;
    if (socket && socket.readyState < 2) socket.close();
  }

  #lost() {
    this.#drop();
    if (!this.#wanted) return;
    const delay = RETRY[Math.min(this.#retry++, RETRY.length - 1)];
    this.onState('getrennt', delay);
    this.#timer = setTimeout(() => this.#open(), delay * 1000);
  }
}
