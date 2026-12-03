// Boot and the one loop: input is read every frame, the world advances in
// fixed 1/60 s steps (several in a slow frame, none in a fast one), and the
// renderer paints what is there. The game moves between five screens: title,
// countdown, racing, paused and finished. A click on a menu button or Enter
// starts the race; R restarts from anywhere; P pauses.
//
// ?seed=N fixes the race (AI wobble and the grass speckles). ?shot=start|
// race|duel|finish (with &seed=N) stages that scene instead of running the
// loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, DRIVERS, STEP } from './config.js';
import { buildTrack } from './track.js';
import { createRace, formatTime, PHASE_COUNTDOWN, PHASE_FINISHED, PHASE_RACING, PHASE_TITLE, playerPosition, startCountdown, stepRace } from './race.js';
import { driveAi, stepCar } from './car.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_RESTART, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const track = buildTrack();
const renderer = createRenderer(canvas);
renderer.paintTrack(track, seed);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best then lasts this visit.
  }
}

function runShot(name) {
  const staged = stageShot(name, track);
  const race = staged.race;
  let painted = 0;
  function paint() {
    renderer.draw(race, staged.screen, 0, { hover: () => false, clickedIn: () => false }, false);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let race = createRace(track, DRIVERS);
  let screen = PHASE_TITLE;
  let paused = false;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let lastWallThud = 0;
  /** Race seconds until which the green-light flash still shows. */
  let goFlashUntil = 0;

  function announce(message) {
    status.textContent = message;
  }

  function beginRace() {
    race = createRace(track, DRIVERS);
    startCountdown(race);
    screen = PHASE_COUNTDOWN;
    accumulator = 0;
    announce('Lights out in 3, 2, 1. Hold up to launch.');
  }

  function showResults() {
    screen = PHASE_FINISHED;
    const player = race.cars[0];
    if (player.finished) {
      const ms = Math.round(player.finishTime * 1000);
      if (best === 0 || ms < best) {
        best = ms;
        saveBest(best);
      }
    }
    announce(`Race over. You finished ${playerPosition(race) === 1 ? 'first' : `in position ${playerPosition(race)}`}.`);
  }

  function step(dt) {
    const events = stepRace(race, dt);
    if (events.beep) audio.beep();
    if (events.go) {
      audio.go();
      screen = PHASE_RACING;
      goFlashUntil = 0.9;
      announce('Go! First to the line after 3 laps wins.');
    }
    if (events.lap) {
      audio.lap();
      announce(`Lap ${events.lap.lap}. Last lap ${formatTime(events.lap.lapTime)}.`);
    }
    if (events.finish && events.finish.name === 'YOU') {
      audio.fanfare();
    }
    // The player drives; the rivals drive themselves.
    const player = race.cars[0];
    const control = screen === PHASE_COUNTDOWN ? { throttle: 0, brake: 0, steer: 0, handbrake: false } : input.drive();
    const wallHit = stepCar(player, control, dt, track).wall;
    if (wallHit && race.time - lastWallThud > 0.5) {
      lastWallThud = race.time;
      audio.thud();
    }
    for (let i = 1; i < race.cars.length; i += 1) {
      const car = race.cars[i];
      if (car.finished) continue;
      stepCar(car, driveAi(car, track, race.cars, race.time), dt, track);
    }
    // Skid marks: two short dark strokes at the rear wheels while sliding.
    if (player.sliding > 0.05 && player.speed > 60) {
      const rearX = player.x - Math.cos(player.heading) * 12;
      const rearY = player.y - Math.sin(player.heading) * 12;
      const nx = -Math.sin(player.heading);
      const ny = Math.cos(player.heading);
      for (const side of [-7, 7]) {
        race.marks.push({
          x1: rearX + nx * side,
          y1: rearY + ny * side,
          x2: rearX + nx * side - Math.cos(player.heading) * 10,
          y2: rearY + ny * side - Math.sin(player.heading) * 10,
          life: 1,
        });
      }
      if (race.marks.length > 320) race.marks.splice(0, race.marks.length - 320);
    }
    for (const mark of race.marks) mark.life -= dt * 0.25;
    race.marks = race.marks.filter((mark) => mark.life > 0);
    // Sound follows the car.
    audio.engine(Math.min(1, Math.abs(player.speed) / 540), screen === PHASE_COUNTDOWN || race.phase === PHASE_RACING);
    audio.skid(player.sliding > 0.05 ? Math.min(1, player.sliding) : 0);
    if (race.phase === PHASE_FINISHED && screen !== PHASE_FINISHED) showResults();
  }

  function frame(now) {
    const elapsed = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;
    // Global keys, on every screen.
    if (input.action(ACTION_MUTE)) {
      const muted = audio.toggleMute();
      announce(muted ? 'Sound muted.' : 'Sound on.');
    }
    if (input.action(ACTION_RESTART)) beginRace();
    if (screen === PHASE_TITLE) {
      if (input.action(ACTION_CONFIRM)) {
        audio.unlock();
        beginRace();
      }
    } else if (screen === PHASE_FINISHED) {
      if (input.action(ACTION_CONFIRM)) {
        audio.unlock();
        beginRace();
      }
    } else if (input.action(ACTION_PAUSE)) {
      paused = !paused;
      announce(paused ? 'Paused.' : 'Racing.');
    }
    if (!paused && screen !== PHASE_TITLE && screen !== PHASE_FINISHED) {
      accumulator += elapsed;
      while (accumulator >= STEP) {
        step(STEP);
        accumulator -= STEP;
      }
    }
    audio.unlock();
    // For a beat after the green light, keep the countdown banner up so the
    // GO! flash reads, even though the race is already running.
    const drawScreen =
      paused || screen !== PHASE_RACING || race.time >= goFlashUntil ? (paused ? 'paused' : screen) : 'countdown';
    const drawn = renderer.draw(race, drawScreen, best, input, audio.muted);
    // Mouse buttons: start on the title screen, again on the results.
    if (drawn.startButton && input.clickedIn(drawn.startButton)) {
      audio.unlock();
      beginRace();
    } else if (drawn.restartButton && input.clickedIn(drawn.restartButton)) {
      audio.unlock();
      beginRace();
    } else if (paused && input.clickedIn({ x: 0, y: 0, w: 1280, h: 720 })) {
      paused = false;
    } else {
      input.clearClick();
    }
    requestAnimationFrame(frame);
  }

  announce('Cinder Circuit. Press Enter or click Start Race.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
