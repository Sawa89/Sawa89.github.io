/* Lage des iPhones. iOS gibt sie nur nach einem Antippen frei. */

import { phoneAngles } from './protocol.js';

const FIRST_WITHIN = 1500;
const REPEAT_EVERY = 50;

export class PhoneMotion {
  #listener = null;
  #repeating = null;

  constructor(onAngles) { this.onAngles = onAngles; }

  /** Muss direkt aus einem Antippen heraus aufgerufen werden. Wirft einen Fehler mit einem Text für die Anzeige. */
  async start() {
    const Sensor = globalThis.DeviceOrientationEvent;
    if (Sensor?.requestPermission) {
      const answer = await Sensor.requestPermission().catch(() => 'denied');
      if (answer !== 'granted') throw new Error('Safari hat die Bewegungssensoren nicht freigegeben. Lade die Seite neu und tippe bei der Frage auf „Erlauben“.');
    }

    this.stop();
    let angles = null;
    await new Promise((first, never) => {
      const timeout = setTimeout(() => { this.stop(); never(new Error('Dieses Gerät liefert hier keine Lagedaten.')); }, FIRST_WITHIN);
      this.#listener = ({alpha, beta, gamma}) => {
        if (alpha === null || beta === null || gamma === null) return;
        clearTimeout(timeout);
        angles = phoneAngles(alpha, beta, gamma);
        first();
      };
      addEventListener('deviceorientation', this.#listener);
    });

    // Chrome meldet sich nur, wenn sich etwas ändert. Ein ruhig liegendes Gerät ist trotzdem eine gültige Referenz.
    this.onAngles(angles);
    this.#repeating = setInterval(() => this.onAngles(angles), REPEAT_EVERY);
  }

  stop() {
    if (this.#listener) removeEventListener('deviceorientation', this.#listener);
    clearInterval(this.#repeating);
    this.#listener = this.#repeating = null;
  }
}
