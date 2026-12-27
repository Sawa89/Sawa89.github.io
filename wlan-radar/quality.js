/* Schätzt vorab, wie gut die gewählten Sensorplätze die Räume unterscheiden: simulierte
   Personen in jedem Raum orten. Ein Treffer zählt nur, wenn auch ein Sensor anschlägt. */

import { Locator, activity } from './locate.js';
import { WALKING, random, randomSpot, simulateRatio } from './simulate.js';

const PEOPLE = 24, STEPS = 6, STEP_TIME = 0.5;

export function roomQuality(plan, fingerprints) {
  if (!plan.sensors.length) return plan.rooms.map(() => 0);
  const locator = new Locator(plan, fingerprints), rng = random(5);
  return plan.rooms.map((room, r) => {
    let hits = 0;
    for (let n = 0; n < PEOPLE; n++) {
      let noticed = false;
      locator.reset();
      const from = randomSpot(room, rng), to = randomSpot(room, rng);
      for (let s = 0; s < STEPS; s++) {
        const f = s / (STEPS - 1), p = {x:from.x + (to.x - from.x) * f, y:from.y + (to.y - from.y) * f};
        const ratios = plan.sensors.map(sensor => simulateRatio(plan, sensor, p, WALKING, rng));
        noticed ||= ratios.some(ratio => ratio >= 1);
        locator.update(ratios.map(activity), STEP_TIME);
      }
      if (noticed && locator.estimate().room === r) hits++;
    }
    return hits / PEOPLE;
  });
}
