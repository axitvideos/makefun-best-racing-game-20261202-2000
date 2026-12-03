// The screenshot scenes behind ?shot=start|race|duel|finish. Each one plays
// the real rules forward from a fresh race for a fixed number of steps,
// steered by an autopilot that follows the racing line (the same steering
// the rivals use, with a lookahead), so the frame is what a short race
// really looks like and the same seed always gives the same frame.
import { DRIVERS, STEP } from './config.js';
import { driveAi, stepCar } from './car.js';
import { createRace, PHASE_COUNTDOWN, PHASE_FINISHED, PHASE_RACING, startCountdown, stepRace } from './race.js';

const SAMPLE = STEP;

/** Drive every car one fixed step, with the player on autopilot. */
function stepAll(race, dt) {
  const events = stepRace(race, dt);
  for (let i = 0; i < race.cars.length; i += 1) {
    const car = race.cars[i];
    if (car.finished) continue;
    const control =
      i === 0
        ? driveAi({ ...car, driver: { ...car.driver, skill: 1.0, name: 'YOU' } }, race.track, race.cars, race.time)
        : driveAi(car, race.track, race.cars, race.time);
    stepCar(car, control, dt, race.track);
  }
  return events;
}

/** Run the countdown through, so the race is live. */
function runCountdown(race) {
  for (let i = 0; i < 4 / SAMPLE; i += 1) {
    if (race.phase !== PHASE_COUNTDOWN) break;
    stepRace(race, SAMPLE);
  }
}

/** Advance the race `seconds`, or until the phase changes. */
function runFor(race, seconds) {
  for (let i = 0; i < seconds / SAMPLE; i += 1) {
    if (race.phase !== PHASE_RACING) break;
    stepAll(race, SAMPLE);
  }
}

/**
 * Stage the named scene on a fresh race and return the screen to draw.
 * start: the grid under the lights. race: mid-pack on lap 2, mid-corner.
 * duel: the player nose-to-tail with a rival on the back straight.
 * finish: the player crossing the line to win, on the results screen.
 */
export function stageShot(name, track) {
  const race = createRace(track, DRIVERS);
  if (name === 'start') {
    return { race, screen: 'countdown', phase: PHASE_COUNTDOWN };
  }
  startCountdown(race);
  runCountdown(race);
  if (name === 'race') {
    // Mid lap 2, hard on the brakes for the left-hander: a real racing frame.
    runFor(race, 16);
    return { race, screen: 'racing', phase: PHASE_RACING };
  }
  if (name === 'duel') {
    // Late lap 3, the player tucked behind MARA on the long straight.
    runFor(race, 28);
    return { race, screen: 'racing', phase: PHASE_RACING };
  }
  // finish: drive the whole race out, autopilot included, to the results.
  for (let i = 0; i < 600 / SAMPLE; i += 1) {
    if (race.phase === PHASE_FINISHED) break;
    stepAll(race, SAMPLE);
  }
  return { race, screen: race.phase === PHASE_FINISHED ? 'finished' : 'racing', phase: race.phase };
}
