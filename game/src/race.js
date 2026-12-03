// The race itself: the countdown, the laps, the running order and the clock.
// A lap only counts when the car crosses the start line going forward after
// having passed the halfway checkpoint, so cutting the infield or reversing
// over the line cannot manufacture a lap. Positions come from total progress.
import { RACE_LAPS } from './config.js';
import { createCar } from './car.js';
import { pointAhead } from './track.js';

export const PHASE_TITLE = 'title';
export const PHASE_COUNTDOWN = 'countdown';
export const PHASE_RACING = 'racing';
export const PHASE_FINISHED = 'finished';

/** Seconds of lights before the green. */
export const COUNTDOWN_SECONDS = 3;

/**
 * A fresh race. Cars are gridded just behind the start line, two by two, in
 * the order of DRIVERS: the player starts last, so there is a race to win.
 */
export function createRace(track, drivers) {
  const cars = [];
  const grid = [
    { back: 26, side: -20 },
    { back: 26, side: 20 },
    { back: 52, side: -20 },
    { back: 52, side: 20 },
  ];
  drivers.forEach((driver, i) => {
    const slot = grid[i % grid.length];
    const spot = pointAhead(track, track.startIndex, -slot.back, slot.side);
    const car = createCar(driver, spot.x, spot.y, spot.heading);
    car.progress = -slot.back;
    car.across = slot.side;
    cars.push(car);
  });
  return {
    track,
    cars,
    phase: PHASE_TITLE,
    countdown: COUNTDOWN_SECONDS,
    time: 0,
    /** Per-car: the last lap the race layer has credited. */
    creditedLap: cars.map(() => 1),
    /** Per-car: whether the halfway checkpoint of the current lap is passed. */
    checkpoint: cars.map(() => false),
    /** Per-car: when the current lap began, in race seconds. */
    lapStart: cars.map(() => 0),
    /** Running order, best first, recomputed each step. */
    order: cars.map((_, i) => i),
    /** Countdown beep bookkeeping: which light has sounded. */
    beeped: -1,
    /** The winner's name, once someone finishes. */
    winner: null,
    /** Skid marks and dust, newest last, drawn under the cars. */
    marks: [],
  };
}

/** The player's car (DRIVERS[0]). */
export function playerCar(race) {
  return race.cars[0];
}

/** Start the lights. */
export function startCountdown(race) {
  race.phase = PHASE_COUNTDOWN;
  race.countdown = COUNTDOWN_SECONDS;
  race.time = 0;
  race.beeped = -1;
  for (let i = 0; i < race.cars.length; i += 1) {
    race.lapStart[i] = 0;
    race.creditedLap[i] = 1;
    race.checkpoint[i] = false;
  }
}

/**
 * Advance the race clock and the lap bookkeeping one step. Cars move in
 * car.js; here only the race around them is kept: countdown, lap credits,
 * positions, finish detection. Returns events: { beep, go, finish, lap }.
 */
export function stepRace(race, dt) {
  const events = { beep: false, go: false, finish: null, lap: null };
  if (race.phase === PHASE_COUNTDOWN) {
    race.countdown -= dt;
    const light = COUNTDOWN_SECONDS - Math.ceil(race.countdown);
    if (light !== race.beeped && race.countdown > 0) {
      race.beeped = light;
      events.beep = true;
    }
    if (race.countdown <= 0) {
      race.phase = PHASE_RACING;
      race.time = 0;
      events.go = true;
    }
    return events;
  }
  if (race.phase !== PHASE_RACING) return events;

  race.time += dt;
  const lapLen = race.track.length;
  for (let i = 0; i < race.cars.length; i += 1) {
    const car = race.cars[i];
    if (car.finished) continue;
    // Halfway checkpoint: the car must be past mid-loop before a lap counts.
    const frac = ((car.progress % lapLen) + lapLen) % lapLen / lapLen;
    if (frac > 0.4 && frac < 0.6) race.checkpoint[i] = true;
    const lap = Math.floor(car.progress / lapLen) + 1;
    if (lap > race.creditedLap[i] && race.checkpoint[i]) {
      race.creditedLap[i] = lap;
      car.lap = lap;
      const lapTime = race.time - race.lapStart[i];
      race.lapStart[i] = race.time;
      if (car.bestLap === 0 || lapTime < car.bestLap) car.bestLap = lapTime;
      race.checkpoint[i] = false;
      if (i === 0) events.lap = { lap, lapTime };
      if (lap > RACE_LAPS) {
        car.finished = true;
        car.finishTime = race.time;
        if (!race.winner) {
          race.winner = car.driver.name;
          events.finish = { name: car.driver.name, time: race.time };
        }
      }
    } else if (lap > race.creditedLap[i]) {
      // Crossed the line without the checkpoint: hold the lap, keep racing.
      car.lap = race.creditedLap[i];
    }
  }
  // Running order by total progress; finished cars keep their finish order.
  race.order = race.cars
    .map((car, i) => ({ i, key: car.finished ? 1e9 - car.finishTime : car.progress }))
    .sort((a, b) => b.key - a.key)
    .map((entry) => entry.i);
  // Once the player is home, the rest get a 20-second grace, then the race
  // is called on progress: nobody waits on a straggler.
  const player = race.cars[0];
  if (player.finished) {
    if (!race.graceStart) race.graceStart = race.time;
    if (race.time - race.graceStart > 20) {
      for (const car of race.cars) {
        if (!car.finished) {
          car.finished = true;
          car.finishTime = race.time;
        }
      }
    }
  }
  if (race.cars.every((car) => car.finished)) race.phase = PHASE_FINISHED;
  return events;
}

/** The player's position, 1-based, from the running order. */
export function playerPosition(race) {
  return race.order.indexOf(0) + 1;
}

/** Format seconds as M:SS.mmm for the clock and lap times. */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--.---';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.floor(rest);
  const millis = Math.floor((rest - whole) * 1000);
  return `${minutes}:${String(whole).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/** Format a position as 1st / 2nd / 3rd / 4th. */
export function formatPosition(position) {
  if (position === 1) return '1st';
  if (position === 2) return '2nd';
  if (position === 3) return '3rd';
  return `${position}th`;
}
