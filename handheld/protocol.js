/* Sprache zwischen Seite und Handheld: Textzeilen über einen Bluetooth-Dienst mit einem Kanal je Richtung.
   Gegenstück im Handheld: PhoneMessages.cs und PhoneService.cs. */

export const SERVICE = '9d3a0001-5c1e-4b7a-8f26-2e6b7c14d9a5';
export const TO_HANDHELD = '9d3a0002-5c1e-4b7a-8f26-2e6b7c14d9a5';
export const FROM_HANDHELD = '9d3a0003-5c1e-4b7a-8f26-2e6b7c14d9a5';

const RAD = Math.PI / 180;
const STARTS = ['START', 'SNAPSHOT'];

/** Vier Ziffern, die beide Geräte zeigen. Daran erkennt man am Handheld, welches iPhone fragt. */
export const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');

export const hello = code => `HELLO;${code}`;

/** Datensatz des IMU-Dongles der stationären GMS_P. Die fünf Akkufelder bleiben „nicht verfügbar“. */
export const angleRecord = ({roll, pitch, yaw}) =>
  [...[roll, pitch, yaw].map(value => value.toFixed(2)), -1, -1, -1, -1, -1].join(';');

/** Setzt Zeilen aus beliebig zerteilten Bytes zusammen, auch wenn ein Umlaut zerschnitten ankommt. */
export class LineReader {
  #decoder = new TextDecoder();
  #rest = '';

  push(bytes) {
    const lines = (this.#rest + this.#decoder.decode(bytes, {stream:true})).split('\n');
    this.#rest = lines.pop();
    return lines.map(line => line.trim()).filter(Boolean);
  }
}

/** Was als Nächstes gesendet wird: Befehle der Reihe nach und vor allem anderen, von den Winkeln nur der neueste Stand. */
export class Outbox {
  #commands = [];
  #state = null;

  command(line) {
    // Wer stoppt, meint alles davor. Ein Start, der noch wartet, darf nicht mehr hinaus.
    if (line === 'STOP') this.#commands = this.#commands.filter(waiting => !STARTS.includes(waiting));
    if (!this.#commands.includes(line)) this.#commands.push(line);
  }

  /** Nicht angekommen, also noch einmal vor allen anderen. Einen Start nicht: Der Laser ginge unerwartet spät an. */
  putBack(line) { if (!STARTS.includes(line) && !this.#commands.includes(line)) this.#commands.unshift(line); }

  state(line) { this.#state = line; }

  next() {
    if (this.#commands.length) return {line:this.#commands.shift(), important:true};
    const line = this.#state;
    this.#state = null;
    return line === null ? null : {line, important:false};
  }
}

export const normalize = angle => {
  const turned = ((angle % 360) + 360) % 360;
  return turned > 180 ? turned - 360 : turned;
};

/** Lage des iPhones aus dem Ereignis deviceorientation. Bezug ist die Oberkante: pitch positiv, wenn sie sich hebt,
    yaw positiv, wenn sie sich von oben gesehen im Uhrzeigersinn dreht. */
export function phoneAngles(alpha, beta, gamma) {
  const a = alpha * RAD, b = beta * RAD, c = gamma * RAD;
  return {
    roll:Math.atan2(Math.cos(b) * Math.sin(c), Math.cos(b) * Math.cos(c)) / RAD,
    pitch:Math.asin(Math.max(-1, Math.min(1, Math.sin(b)))) / RAD,
    yaw:Math.atan2(-Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a)) / RAD
  };
}

/** Erkennt, ob das iPhone still liegt. Sonst wird beim Nullen der Stoß durch das Antippen mit übernommen. */
export class Stillness {
  #samples = [];

  constructor({span = 1000, limit = .15} = {}) { Object.assign(this, {span, limit}); }

  push(angles, now) {
    this.#samples.push({...angles, now});
    while (this.#samples[0].now < now - this.span) this.#samples.shift();
  }

  /** @param since Bewegung vor diesem Zeitpunkt zählt nicht, gewartet wird die volle Spanne ab dann. */
  isStill(since, now) {
    if (now - since < this.span) return false;
    const [first, ...others] = this.#samples.filter(sample => sample.now >= now - this.span);
    return others.length > 5 && others.every(sample =>
      Math.abs(sample.pitch - first.pitch) <= this.limit && Math.abs(normalize(sample.yaw - first.yaw)) <= this.limit);
  }
}
