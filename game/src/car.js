// One car: position, heading and speed, advanced in fixed steps. The model
// is arcade, not simulation: forward speed with a steering rate that dulls
// off the reference speed, sideways velocity scrubbed by grip (less on grass,
// much less with the handbrake, so a slide reads), and a soft wall past the
// runoff that bleeds speed instead of stopping the car dead. Rivals drive
// the same physics, steered by a lookahead on the racing line.
import { CAR, RUNOFF, TRACK_HALF_WIDTH } from './config.js';
import { maxCurvatureAhead, nearestOnTrack, pointAhead } from './track.js';

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

export function createCar(driver, x, y, heading) {
  return {
    driver,
    x,
    y,
    heading,
    speed: 0,
    /** Sideways velocity, in the car's own frame; grip scrubs it away. */
    lateral: 0,
    /** Unwrapped distance along the loop, in metres, since the race began. */
    progress: 0,
    /** Lap the car is on (1-based), from its progress. */
    lap: 1,
    /** Whether the last step left the asphalt. */
    offTrack: false,
    /** Seconds the car has been sliding sideways (for skid marks and sound). */
    sliding: 0,
    /** Last track sample index, for steering and progress bookkeeping. */
    trackIndex: 0,
    across: 0,
    /** Best single lap, in seconds; 0 until one is completed. */
    bestLap: 0,
    lapStart: 0,
    finished: false,
    finishTime: 0,
  };
}

/**
 * One fixed step. `control` is { throttle: 0..1, brake: 0..1, steer: -1..1,
 * handbrake: bool }. Returns events the race layer may need: { wall: bool }.
 */
export function stepCar(car, control, dt, track) {
  const onGrassBefore = car.offTrack;
  const near = nearestOnTrack(track, car.x, car.y);
  car.trackIndex = near.index;
  car.across = near.across;
  car.offTrack = !near.onTrack;

  // --- longitudinal: throttle, brake, reverse, drag -----------------------
  const top = car.offTrack ? CAR.maxSpeed * 0.55 : CAR.maxSpeed;
  if (control.throttle > 0) {
    car.speed += CAR.accel * control.throttle * dt * (car.speed < 0 ? 1.6 : 1);
  }
  if (control.brake > 0) {
    if (car.speed > 5) car.speed -= CAR.brake * control.brake * dt;
    else car.speed -= CAR.reverseAccel * control.brake * dt;
  }
  if (car.speed > top) car.speed = Math.max(top, car.speed - 500 * dt);
  if (car.speed < -CAR.maxReverse) car.speed = -CAR.maxReverse;
  if (control.throttle === 0 && control.brake === 0) {
    car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), 60 * dt);
  }
  if (car.offTrack) car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), CAR.offTrackDrag * dt);

  // --- lateral: steering yaw, grip, handbrake slide -----------------------
  const speedFactor = Math.min(1, Math.abs(car.speed) / CAR.steerRefSpeed);
  const steerAuthority = speedFactor * (1 - 0.35 * Math.min(1, Math.abs(car.speed) / CAR.maxSpeed));
  const yaw =
    control.steer *
    CAR.steerRate *
    steerAuthority *
    (car.speed >= 0 ? 1 : -1) *
    (control.handbrake ? CAR.handbrakeYaw : 1);
  car.heading = wrapAngle(car.heading + yaw * dt);
  const grip = control.handbrake
    ? CAR.handbrakeGrip
    : car.offTrack
      ? CAR.gripOffTrack
      : CAR.gripOnTrack;
  car.lateral *= Math.exp(-grip * dt);
  car.lateral += yaw * Math.abs(car.speed) * 0.12 * dt * (control.handbrake ? 2.2 : 1);
  car.sliding = Math.abs(car.lateral) > 26 ? car.sliding + dt : 0;

  // --- integrate ------------------------------------------------------------
  const forwardX = Math.cos(car.heading);
  const forwardY = Math.sin(car.heading);
  const rightX = -forwardY;
  const rightY = forwardX;
  car.x += (forwardX * car.speed + rightX * car.lateral) * dt;
  car.y += (forwardY * car.speed + rightY * car.lateral) * dt;

  // --- soft wall: past the runoff the car is pushed back and slowed --------
  let wall = false;
  const after = nearestOnTrack(track, car.x, car.y);
  const limit = TRACK_HALF_WIDTH + RUNOFF;
  if (Math.abs(after.across) > limit) {
    const push = Math.abs(after.across) - limit;
    const s = after.sample;
    const nx = -Math.sin(s.heading);
    const ny = Math.cos(s.heading);
    const side = Math.sign(after.across);
    car.x -= nx * side * push;
    car.y -= ny * side * push;
    car.speed *= Math.max(0.35, 1 - push * 0.02);
    car.lateral *= 0.5;
    wall = true;
  }

  // --- progress: unwrapped distance along the loop --------------------------
  const after2 = nearestOnTrack(track, car.x, car.y);
  const beforeFrac = near.fraction;
  let delta = after2.fraction - beforeFrac;
  if (delta > 0.5) delta -= 1;
  if (delta < -0.5) delta += 1;
  // A step cannot credibly move a car more than this far along the loop;
  // the clamp stops a shortcut across the infield from counting as progress.
  const maxStep = (Math.abs(car.speed) * dt + 4) / track.length;
  delta = Math.max(-maxStep, Math.min(maxStep, delta));
  car.progress += delta * track.length;
  car.trackIndex = after2.index;
  car.across = after2.across;
  car.offTrack = !after2.onTrack;
  void onGrassBefore;
  return { wall };
}

/** Speed in km/h for the readout: 1 px/s reads as 0.36 km/h at this scale. */
export function speedKmh(car) {
  return Math.max(0, Math.round(Math.abs(car.speed) * 0.36));
}

// ---------------------------------------------------------------------------
// The rivals' driver: aim at a point ahead on the racing line, brake for the
// corner after it, and mind the car in front. The player never uses this.
// ---------------------------------------------------------------------------

/**
 * The control for a rival this step. `others` are the cars to avoid bumping;
 * `raceTime` seconds have passed since the green light.
 */
export function driveAi(car, track, others, raceTime) {
  const skill = car.driver.skill;
  const lookahead = 34 + Math.abs(car.speed) * 0.22;
  const target = pointAhead(track, car.trackIndex, lookahead, car.driver.offset);
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  let steer = wrapAngle(desired - car.heading) * 2.4;
  steer = Math.max(-1, Math.min(1, steer));

  // Brake for the corner ahead: the tighter it is, the slower the target.
  const ahead = maxCurvatureAhead(track, car.trackIndex, 90);
  const cornerSpeed = ahead.curvature > 0.0005 ? Math.sqrt(150 / ahead.curvature) : CAR.maxSpeed;
  let targetSpeed = Math.min(CAR.maxSpeed * skill, cornerSpeed);
  // Rubber band: a rival far behind the player hurries, one far ahead eases.
  const player = others.find((o) => o.driver.name === 'YOU');
  if (player) {
    const gap = player.progress - car.progress;
    if (gap > 260) targetSpeed *= 1.05;
    else if (gap < -260) targetSpeed *= 0.96;
  }
  // Do not ram the car ahead: lift off when closing in from behind.
  let throttle = 1;
  let brake = 0;
  for (const other of others) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const aheadDist = dx * Math.cos(car.heading) + dy * Math.sin(car.heading);
    const sideDist = Math.abs(-dx * Math.sin(car.heading) + dy * Math.cos(car.heading));
    if (aheadDist > 0 && aheadDist < 46 && sideDist < 26) {
      throttle = 0.25;
      if (aheadDist < 26) brake = 0.7;
    }
  }
  if (car.speed > targetSpeed) {
    throttle = 0;
    if (car.speed > targetSpeed + 60) brake = 0.8;
  }
  // A nudge of wobble, seeded by the clock, so rivals do not look glued on.
  steer += Math.sin(raceTime * 0.9 + car.driver.offset) * 0.03;
  return { throttle, brake, steer: Math.max(-1, Math.min(1, steer)), handbrake: false };
}
