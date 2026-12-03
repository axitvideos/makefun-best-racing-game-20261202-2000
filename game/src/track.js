// The circuit: a closed Catmull-Rom spline through TRACK_POINTS, sampled into
// a dense polyline the cars and the renderer both use. Every sample knows its
// position, heading and curvature, and the track answers "where on the loop is
// this point?" so laps, positions and the racing line all read off one source.
import { TRACK_HALF_WIDTH, TRACK_POINTS } from './config.js';

const SAMPLES_PER_SEGMENT = 48;

/**
 * One centripetal Catmull-Rom point between p1 and p2, with p0 and p3 as
 * neighbours. Centripetal (not uniform) parameterisation: it never cusps or
 * loops inside a tight corner, however uneven the control spacing is.
 */
function catmullRom(p0, p1, p2, p3, t) {
  const d01 = Math.sqrt(distance(p0, p1));
  const d12 = Math.sqrt(distance(p1, p2));
  const d23 = Math.sqrt(distance(p2, p3));
  const t0 = 0;
  const t1 = t0 + Math.max(d01, 1e-6);
  const t2 = t1 + Math.max(d12, 1e-6);
  const t3 = t2 + Math.max(d23, 1e-6);
  const tt = t1 + (t2 - t1) * t;
  const mix = (a, b, u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
  const a1 = mix(p0, p1, (tt - t0) / (t1 - t0));
  const a2 = mix(p1, p2, (tt - t1) / (t2 - t1));
  const a3 = mix(p2, p3, (tt - t2) / (t3 - t2));
  const b1 = mix(a1, a2, (tt - t0) / (t2 - t0));
  const b2 = mix(a2, a3, (tt - t1) / (t3 - t1));
  return mix(b1, b2, (tt - t1) / (t2 - t1));
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Build the sampled loop. Returns the samples (each with x, y, heading and
 * curvature), the loop length, and the index of the start/finish line: the
 * sample nearest the first control point, on the long bottom straight.
 */
export function buildTrack() {
  const points = TRACK_POINTS;
  const count = points.length;
  const samples = [];
  for (let i = 0; i < count; i += 1) {
    const p0 = points[(i - 1 + count) % count];
    const p1 = points[i];
    const p2 = points[(i + 1) % count];
    const p3 = points[(i + 2) % count];
    for (let k = 0; k < SAMPLES_PER_SEGMENT; k += 1) {
      samples.push(catmullRom(p0, p1, p2, p3, k / SAMPLES_PER_SEGMENT));
    }
  }
  // Headings from neighbours, curvature from heading change per metre.
  const n = samples.length;
  let length = 0;
  for (let i = 0; i < n; i += 1) {
    const prev = samples[(i - 1 + n) % n];
    const next = samples[(i + 1) % n];
    const s = samples[i];
    s.heading = Math.atan2(next.y - prev.y, next.x - prev.x);
    s.dist = length;
    length += distance(s, next);
  }
  for (let i = 0; i < n; i += 1) {
    const prev = samples[(i - 1 + n) % n];
    const next = samples[(i + 1) % n];
    const s = samples[i];
    let dh = next.heading - prev.heading;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    const seg = distance(prev, next);
    s.curvature = seg > 0 ? dh / seg : 0;
  }
  // The start line sits on the bottom straight, at the first control point.
  let startIndex = 0;
  let best = Infinity;
  for (let i = 0; i < n; i += 1) {
    const d = distance(samples[i], points[0]);
    if (d < best) {
      best = d;
      startIndex = i;
    }
  }
  return { samples, length, startIndex };
}

/**
 * The nearest sample to (x, y), with the signed distance across the track
 * (positive to the left of travel) and the distance along the loop. A coarse
 * pass over every 8th sample, then a fine pass around the winner, keeps it
 * cheap at 60 steps a second for four cars.
 */
export function nearestOnTrack(track, x, y) {
  const { samples } = track;
  const n = samples.length;
  let bestIndex = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < n; i += 8) {
    const dx = samples[i].x - x;
    const dy = samples[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIndex = i;
    }
  }
  for (let k = -8; k <= 8; k += 1) {
    const i = (bestIndex + k + n) % n;
    const dx = samples[i].x - x;
    const dy = samples[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIndex = i;
    }
  }
  const s = samples[bestIndex];
  // Across-track offset: project the car's offset onto the sample's normal.
  const nx = -Math.sin(s.heading);
  const ny = Math.cos(s.heading);
  const across = (x - s.x) * nx + (y - s.y) * ny;
  // Along-track fraction, measured from the start line.
  const along =
    (s.dist - track.samples[track.startIndex].dist + track.length) % track.length;
  return {
    index: bestIndex,
    sample: s,
    across,
    along,
    fraction: along / track.length,
    distance: Math.sqrt(bestD2),
    onTrack: Math.abs(across) <= TRACK_HALF_WIDTH,
  };
}

/** A point `ahead` metres along the loop from sample `index`, plus a lateral offset. */
export function pointAhead(track, index, aheadMetres, lateral) {
  const { samples, length } = track;
  const n = samples.length;
  const start = samples[index];
  let target = start.dist + aheadMetres;
  // Wrap into [0, length): the grid sits behind the line, so `ahead` is negative there.
  target = ((target % length) + length) % length;
  // Binary search the sample whose cumulative distance is nearest the target.
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].dist < target) lo = mid + 1;
    else hi = mid;
  }
  const s = samples[lo];
  const nx = -Math.sin(s.heading);
  const ny = Math.cos(s.heading);
  return { x: s.x + nx * lateral, y: s.y + ny * lateral, heading: s.heading, curvature: s.curvature };
}

/** The sharpest curvature in the `ahead` metres after sample `index`. */
export function maxCurvatureAhead(track, index, aheadMetres) {
  const { samples, length } = track;
  const n = samples.length;
  let worst = 0;
  let travelled = 0;
  let i = index;
  while (travelled < aheadMetres) {
    const next = samples[(i + 1) % n];
    travelled += distance(samples[i], next);
    worst = Math.max(worst, Math.abs(samples[i].curvature));
    i = (i + 1) % n;
    if (i === index) break;
  }
  return { curvature: worst, length };
}
