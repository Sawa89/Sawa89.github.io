/* Blick ins Rohr: Der Laser zeichnet einen Ring auf die Innenwand. Steht der Handheld schräg, liegt der Ring auf einer
   Seite näher am Auge und wird dort größer. Ausgerichtet liegt er im Sollband. */

const MOUTH = .97;         // Radius der Rohröffnung im Bild, 1 = halbe Bildbreite
const LASER_DEPTH = .62;   // Abstand der Laserebene hinter der Öffnung, in Augenabständen
const PER_TOLERANCE = .13; // Verschiebung der Ebene am Rand bei genau einer Toleranz
const MOST = 3;            // Toleranzen, darüber wandert der Ring nicht weiter
const SEAM = -Math.PI * .31;

const radiusAt = depth => MOUTH / (1 + depth);

/** Radien des Rings rundum, 0 = rechts, dann im Uhrzeigersinn wie auf dem Bildschirm. */
export function ringRadius(angle, pitch, yaw) {
  const across = Math.max(-MOST, Math.min(MOST, yaw)), up = Math.max(-MOST, Math.min(MOST, pitch));
  return radiusAt(LASER_DEPTH - PER_TOLERANCE * (across * Math.cos(angle) - up * Math.sin(angle)));
}

export const BAND = [radiusAt(LASER_DEPTH + PER_TOLERANCE), radiusAt(LASER_DEPTH - PER_TOLERANCE)];

/** @param tilt Abweichung in Toleranzen {pitch, yaw} oder null, wenn der Handheld keine Winkel liefert */
export function drawBore(canvas, {tilt, laser, aligned}) {
  const size = Math.round(canvas.clientWidth * Math.min(3, devicePixelRatio || 1));
  if (!size) return;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const g = canvas.getContext('2d'), half = size / 2;
  const circle = radius => { g.beginPath(); g.arc(0, 0, radius, 0, 2 * Math.PI); };

  g.setTransform(half, 0, 0, half, half, half);
  g.clearRect(-1, -1, 2, 2);

  const wall = g.createRadialGradient(0, 0, .1, 0, 0, MOUTH);
  wall.addColorStop(0, '#070b0c');
  wall.addColorStop(.45, '#1a2527');
  wall.addColorStop(1, '#51605f');
  circle(MOUTH);
  g.fillStyle = wall;
  g.fill();

  g.lineWidth = .004;
  g.strokeStyle = 'rgba(214,226,224,.16)';
  for (let depth = .3; depth < 7; depth *= 1.45) { circle(radiusAt(depth)); g.stroke(); }

  g.beginPath();
  g.moveTo(MOUTH * Math.cos(SEAM), MOUTH * Math.sin(SEAM));
  g.lineTo(.12 * Math.cos(SEAM), .12 * Math.sin(SEAM));
  g.lineWidth = .012;
  g.strokeStyle = 'rgba(214,226,224,.3)';
  g.stroke();

  g.beginPath();
  g.arc(0, 0, BAND[1], 0, 2 * Math.PI);
  g.arc(0, 0, BAND[0], 0, 2 * Math.PI, true);
  g.fillStyle = aligned ? 'rgba(70,214,155,.34)' : 'rgba(214,226,224,.13)';
  g.fill();
  g.lineWidth = .006;
  g.strokeStyle = aligned ? '#46d69b' : 'rgba(214,226,224,.55)';
  for (const radius of BAND) { circle(radius); g.stroke(); }

  if (tilt) {
    g.beginPath();
    for (let step = 0; step <= 120; step++) {
      const angle = step / 60 * Math.PI, radius = ringRadius(angle, tilt.pitch, tilt.yaw);
      g.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
    }
    g.closePath();
    g.lineJoin = 'round';
    // Gestrichelt heißt: hier träfe der Laser auf, er ist aber aus.
    g.setLineDash(laser ? [] : [.05, .035]);
    if (laser) {
      g.lineWidth = .11; g.strokeStyle = 'rgba(255,45,50,.22)'; g.stroke();
      g.lineWidth = .05; g.strokeStyle = 'rgba(255,45,50,.5)'; g.stroke();
    }
    g.lineWidth = laser ? .022 : .016;
    g.strokeStyle = laser ? '#ffd9d6' : '#ff7a75';
    g.stroke();
    g.setLineDash([]);
  }

  circle(MOUTH);
  g.lineWidth = .05;
  g.strokeStyle = '#8b9896';
  g.stroke();
}
