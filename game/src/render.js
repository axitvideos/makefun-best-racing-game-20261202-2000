// Everything the eye sees, drawn on one canvas. The track (grass, asphalt,
// curbs, centre dashes, the chequered start line) is painted once onto an
// offscreen canvas at boot; each frame draws that, then skid marks, the cars
// and the HUD. The camera follows the player's car and never leaves the
// world. Screens: title, countdown, racing, paused, finished.
import { CAR, FONT, PALETTE, RACE_LAPS, TRACK_HALF_WIDTH, WORLD } from './config.js';
import { createRandom } from './random.js';
import { formatPosition, formatTime, playerPosition } from './race.js';
import { speedKmh } from './car.js';

const VIEW = { width: 1280, height: 720 };

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;
  let trackCanvas = null;
  let track = null;

  /** Paint the whole circuit once, onto an offscreen canvas. */
  function paintTrack(nextTrack, seed) {
    track = nextTrack;
    trackCanvas = document.createElement('canvas');
    trackCanvas.width = WORLD.width;
    trackCanvas.height = WORLD.height;
    const t = trackCanvas.getContext('2d');
    const random = createRandom(seed);
    // Grass, with mown stripes and speckles so it reads as a field, not a fill.
    t.fillStyle = PALETTE.grass;
    t.fillRect(0, 0, WORLD.width, WORLD.height);
    t.fillStyle = PALETTE.grassDark;
    for (let y = 0; y < WORLD.height; y += 48) {
      if (Math.floor(y / 48) % 2 === 0) t.fillRect(0, y, WORLD.width, 48);
    }
    for (let i = 0; i < 2600; i += 1) {
      t.fillStyle = random() > 0.5 ? PALETTE.grassLight : PALETTE.grassDark;
      t.globalAlpha = 0.25 + random() * 0.3;
      t.fillRect(random() * WORLD.width, random() * WORLD.height, 3, 3);
    }
    t.globalAlpha = 1;
    const { samples } = track;
    const path = new Path2D();
    path.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < samples.length; i += 1) path.lineTo(samples[i].x, samples[i].y);
    path.closePath();
    // White edge, then asphalt, so a pale rim shows on both sides.
    t.lineJoin = 'round';
    t.lineCap = 'round';
    t.strokeStyle = PALETTE.asphaltEdge;
    t.lineWidth = TRACK_HALF_WIDTH * 2 + 6;
    t.stroke(path);
    t.strokeStyle = PALETTE.asphalt;
    t.lineWidth = TRACK_HALF_WIDTH * 2;
    t.stroke(path);
    // Red-and-white curbs on the corners: the outer edge where the road bends.
    t.lineWidth = 8;
    let run = null;
    const flushRun = () => {
      if (!run || run.length < 3) {
        run = null;
        return;
      }
      const curb = new Path2D();
      run.forEach((s, i) => {
        const nx = -Math.sin(s.heading);
        const ny = Math.cos(s.heading);
        const side = run.side;
        const x = s.x + nx * side * (TRACK_HALF_WIDTH + 1);
        const y = s.y + ny * side * (TRACK_HALF_WIDTH + 1);
        if (i === 0) curb.moveTo(x, y);
        else curb.lineTo(x, y);
      });
      for (let i = 0; i < run.length - 1; i += 2) {
        const seg = new Path2D();
        const a = run[i];
        const b = run[i + 1];
        const na = { x: -Math.sin(a.heading), y: Math.cos(a.heading) };
        const nb = { x: -Math.sin(b.heading), y: Math.cos(b.heading) };
        seg.moveTo(a.x + na.x * run.side * (TRACK_HALF_WIDTH + 1), a.y + na.y * run.side * (TRACK_HALF_WIDTH + 1));
        seg.lineTo(b.x + nb.x * run.side * (TRACK_HALF_WIDTH + 1), b.y + nb.y * run.side * (TRACK_HALF_WIDTH + 1));
        t.strokeStyle = i % 4 < 2 ? PALETTE.curbRed : PALETTE.curbWhite;
        t.stroke(seg);
      }
      run = null;
    };
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      const bend = Math.abs(s.curvature) > 0.0016;
      const side = s.curvature > 0 ? -1 : 1;
      if (bend && (!run || run.side !== side)) {
        flushRun();
        run = [s];
        run.side = side;
      } else if (bend) {
        run.push(s);
      } else {
        flushRun();
      }
    }
    flushRun();
    // Centre dashes, so the direction of travel reads at a glance.
    t.strokeStyle = PALETTE.centreLine;
    t.lineWidth = 3;
    t.setLineDash([20, 26]);
    t.globalAlpha = 0.55;
    t.stroke(path);
    t.setLineDash([]);
    t.globalAlpha = 1;
    // The chequered start/finish line across the road at the start sample.
    const start = samples[track.startIndex];
    const cols = 8;
    const rows = 2;
    const cellW = (TRACK_HALF_WIDTH * 2) / cols;
    const cellH = 9;
    t.save();
    t.translate(start.x, start.y);
    t.rotate(start.heading);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        t.fillStyle = (r + c) % 2 === 0 ? PALETTE.startLine : '#151515';
        t.fillRect(-TRACK_HALF_WIDTH + c * cellW, -rows * cellH + r * cellH, cellW, cellH);
      }
    }
    t.restore();
  }

  function drawCar(car) {
    const { driver } = car;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    // Soft shadow under the car.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    roundRect(ctx, -CAR.length / 2 + 2, -CAR.width / 2 + 3, CAR.length, CAR.width, 6);
    ctx.fill();
    // Wheels: four dark blocks, the fronts turned with the steering.
    ctx.fillStyle = '#101216';
    const wheelW = 9;
    const wheelH = 5;
    for (const [wx, wy] of [
      [-11, -CAR.width / 2 - 2],
      [11, -CAR.width / 2 - 2],
      [-11, CAR.width / 2 - 3],
      [11, CAR.width / 2 - 3],
    ]) {
      ctx.fillRect(wx - wheelW / 2, wy, wheelW, wheelH);
    }
    // Body: nose forward, with a darker skirt and a rear wing.
    ctx.fillStyle = driver.colour;
    roundRect(ctx, -CAR.length / 2, -CAR.width / 2, CAR.length, CAR.width, 6);
    ctx.fill();
    ctx.fillStyle = driver.dark;
    ctx.fillRect(-CAR.length / 2 + 2, -CAR.width / 2 + 2, 6, CAR.width - 4);
    ctx.fillRect(CAR.length / 2 - 8, -CAR.width / 2 - 1, 4, CAR.width + 2);
    // Cockpit and nose stripe: the silhouette that tells cars apart.
    ctx.fillStyle = '#10161f';
    roundRect(ctx, -3, -6, 12, 12, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillRect(2, -CAR.width / 2 + 2, 3, CAR.width - 4);
    // Race number on the roof.
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.driver.number), -8, 0.5);
    ctx.restore();
  }

  function drawMarks(marks) {
    if (marks.length === 0) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(12, 12, 12, 0.55)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (const mark of marks) {
      ctx.globalAlpha = Math.max(0, mark.life);
      ctx.beginPath();
      ctx.moveTo(mark.x1, mark.y1);
      ctx.lineTo(mark.x2, mark.y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = PALETTE.hudPanel;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
  }

  function drawHud(race, screen, bestMs, muted) {
    const player = race.cars[0];
    const position = playerPosition(race);
    const lap = Math.min(player.lap, RACE_LAPS);
    // Top-left: lap and best lap.
    panel(16, 14, 190, 74);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText('LAP', 30, 36);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = `bold 30px ${FONT}`;
    ctx.fillText(`${lap} / ${RACE_LAPS}`, 30, 66);
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(`BEST  ${bestMs > 0 ? formatTime(bestMs / 1000) : '--:--.---'}`, 30, 84 - 6);
    // Top-centre: position and race clock.
    panel(545, 14, 190, 74);
    ctx.textAlign = 'center';
    ctx.fillStyle = position === 1 ? PALETTE.hudAccent : PALETTE.hudText;
    ctx.font = `bold 30px ${FONT}`;
    ctx.fillText(formatPosition(position), 640, 48);
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText('POSITION', 640, 66);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = `600 15px ${FONT}`;
    ctx.fillText(formatTime(race.time), 640, 84);
    // Top-right: speed.
    panel(1074, 14, 190, 74);
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = `bold 34px ${FONT}`;
    ctx.fillText(String(speedKmh(player)), 1216, 52);
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText('km/h', 1250, 52);
    ctx.fillText('SPEED', 1250, 70);
    ctx.textAlign = 'left';
    // Speed bar under the number.
    const ratio = Math.min(1, Math.abs(player.speed) / CAR.maxSpeed);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(1088, 76, 162, 5);
    ctx.fillStyle = ratio > 0.85 ? PALETTE.danger : PALETTE.hudAccent;
    ctx.fillRect(1088, 76, 162 * ratio, 5);
    // Bottom-right: minimap with the track outline and every car.
    const mapW = 210;
    const mapH = 118;
    const mapX = VIEW.width - mapW - 16;
    const mapY = VIEW.height - mapH - 16;
    panel(mapX - 6, mapY - 6, mapW + 12, mapH + 12);
    const scale = Math.min(mapW / WORLD.width, mapH / WORLD.height);
    const ox = mapX + (mapW - WORLD.width * scale) / 2;
    const oy = mapY + (mapH - WORLD.height * scale) / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    track.samples.forEach((s, i) => {
      if (i === 0) ctx.moveTo(ox + s.x * scale, oy + s.y * scale);
      else ctx.lineTo(ox + s.x * scale, oy + s.y * scale);
    });
    ctx.closePath();
    ctx.stroke();
    race.cars.forEach((car, i) => {
      ctx.fillStyle = car.driver.colour;
      ctx.beginPath();
      ctx.arc(ox + car.x * scale, oy + car.y * scale, i === 0 ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (i === 0) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
    // Bottom-left: controls, and the mute state.
    ctx.fillStyle = 'rgba(245, 247, 250, 0.75)';
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('↑/W accelerate · ↓/S brake · ←/→ steer · SPACE handbrake · P pause · M mute', 16, VIEW.height - 18);
    if (muted) {
      ctx.fillStyle = PALETTE.danger;
      ctx.fillText('MUTED', 16, VIEW.height - 38);
    }
    // Centre banners.
    ctx.textAlign = 'center';
    if (screen === 'countdown') {
      const n = Math.ceil(race.countdown);
      ctx.fillStyle = n === 0 ? PALETTE.ok : PALETTE.hudAccent;
      ctx.font = `bold 120px ${FONT}`;
      ctx.fillText(n > 0 ? String(n) : 'GO!', VIEW.width / 2, 330);
      ctx.fillStyle = PALETTE.hudText;
      ctx.font = `600 20px ${FONT}`;
      ctx.fillText('Hold ↑ to launch — first to the line after 3 laps wins', VIEW.width / 2, 380);
    }
    if (race.phase === 'racing' && player.lap === RACE_LAPS && !player.finished) {
      ctx.fillStyle = PALETTE.hudAccent;
      ctx.font = `bold 34px ${FONT}`;
      ctx.fillText('FINAL LAP', VIEW.width / 2, 150);
    }
    if (player.finished && race.phase === 'racing') {
      ctx.fillStyle = PALETTE.ok;
      ctx.font = `bold 40px ${FONT}`;
      ctx.fillText(`FINISHED — ${formatPosition(playerPosition(race))}`, VIEW.width / 2, 150);
      ctx.fillStyle = PALETTE.hudText;
      ctx.font = `600 18px ${FONT}`;
      ctx.fillText(`Your time ${formatTime(player.finishTime)} — waiting for the field…`, VIEW.width / 2, 182);
    }
  }

  function drawButton(input, rect, label, accent) {
    const hover = input.hover(rect);
    ctx.fillStyle = hover ? PALETTE.hudAccent : accent;
    roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 12);
    ctx.fill();
    ctx.fillStyle = '#141414';
    ctx.font = `bold 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 1);
    ctx.textBaseline = 'alphabetic';
    return rect;
  }

  function drawTitle(race, bestMs, input) {
    ctx.fillStyle = 'rgba(8, 12, 8, 0.55)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.title;
    ctx.font = `bold 84px ${FONT}`;
    ctx.fillText('CINDER CIRCUIT', VIEW.width / 2, 210);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = `600 24px ${FONT}`;
    ctx.fillText('A sunset sprint around the old cinder track', VIEW.width / 2, 258);
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = `600 17px ${FONT}`;
    ctx.fillText('3 LAPS  ·  4 DRIVERS  ·  FIRST TO THE LINE WINS', VIEW.width / 2, 296);
    const button = { x: VIEW.width / 2 - 130, y: 340, w: 260, h: 62 };
    drawButton(input, button, 'START RACE', PALETTE.hudAccent);
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = `600 15px ${FONT}`;
    ctx.fillText('↑ / W accelerate    ↓ / S brake    ← → steer    SPACE handbrake', VIEW.width / 2, 448);
    ctx.fillText('P pause    M mute    R restart    — or click START RACE', VIEW.width / 2, 474);
    if (bestMs > 0) {
      ctx.fillStyle = PALETTE.hudAccent;
      ctx.font = `600 17px ${FONT}`;
      ctx.fillText(`Best race: ${formatTime(bestMs / 1000)}`, VIEW.width / 2, 516);
    }
    const drivers = race.cars.map((car) => `${car.driver.number} ${car.driver.name}`).join('    ');
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = `600 15px ${FONT}`;
    ctx.fillText(`On the grid:  ${drivers}`, VIEW.width / 2, 556);
    return { startButton: button };
  }

  function drawFinished(race, input) {
    ctx.fillStyle = 'rgba(8, 12, 8, 0.62)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.textAlign = 'center';
    const player = race.cars[0];
    const won = playerPosition(race) === 1;
    ctx.fillStyle = won ? PALETTE.hudAccent : PALETTE.hudText;
    ctx.font = `bold 56px ${FONT}`;
    ctx.fillText(won ? 'YOU WIN THE CINDER CROWN' : `RACE OVER — ${formatPosition(playerPosition(race))}`, VIEW.width / 2, 150);
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = `600 18px ${FONT}`;
    ctx.fillText(`Winner: ${race.winner}  ·  Your time ${formatTime(player.finishTime)}  ·  Best lap ${formatTime(player.bestLap)}`, VIEW.width / 2, 190);
    // Results table.
    const tableX = VIEW.width / 2 - 260;
    const tableY = 240;
    panel(tableX, tableY, 520, 52 + race.order.length * 40);
    ctx.textAlign = 'left';
    race.order.forEach((carIndex, row) => {
      const car = race.cars[carIndex];
      const y = tableY + 40 + row * 40;
      ctx.fillStyle = carIndex === 0 ? PALETTE.hudAccent : PALETTE.hudText;
      ctx.font = `bold 20px ${FONT}`;
      ctx.fillText(`${formatPosition(row + 1)}`, tableX + 24, y);
      ctx.fillStyle = car.driver.colour;
      ctx.fillRect(tableX + 92, y - 14, 18, 18);
      ctx.fillStyle = PALETTE.hudText;
      ctx.font = `600 20px ${FONT}`;
      ctx.fillText(car.driver.name, tableX + 124, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = PALETTE.hudMuted;
      ctx.font = `600 18px ${FONT}`;
      ctx.fillText(car.finished ? formatTime(car.finishTime) : 'DNF', tableX + 496, y);
      ctx.fillText(`best ${formatTime(car.bestLap)}`, tableX + 330, y);
      ctx.textAlign = 'left';
    });
    const button = { x: VIEW.width / 2 - 130, y: 560, w: 260, h: 62 };
    drawButton(input, button, 'RACE AGAIN', PALETTE.hudAccent);
    return { restartButton: button };
  }

  /** The camera: centred on the player, clamped inside the world. */
  function cameraFor(player) {
    const x = Math.max(VIEW.width / 2, Math.min(WORLD.width - VIEW.width / 2, player.x));
    const y = Math.max(VIEW.height / 2, Math.min(WORLD.height - VIEW.height / 2, player.y));
    return { x, y };
  }

  return {
    paintTrack,
    /** Draw one frame. `screen` is title | countdown | racing | paused | finished. */
    draw(race, screen, bestMs, input, muted) {
      const player = race.cars[0];
      ctx.clearRect(0, 0, VIEW.width, VIEW.height);
      const camera = cameraFor(player);
      ctx.save();
      ctx.translate(VIEW.width / 2 - camera.x, VIEW.height / 2 - camera.y);
      if (trackCanvas) ctx.drawImage(trackCanvas, 0, 0);
      drawMarks(race.marks);
      // Cars behind the player first, so the player draws on top.
      const sorted = [...race.cars].sort((a, b) => (a === player ? 1 : b === player ? -1 : 0));
      for (const car of sorted) drawCar(car);
      ctx.restore();
      if (screen !== 'title') drawHud(race, screen, bestMs, muted);
      if (screen === 'title') return { startButton: drawTitle(race, bestMs, input).startButton };
      if (screen === 'finished') return { restartButton: drawFinished(race, input).restartButton };
      if (screen === 'paused') {
        ctx.fillStyle = 'rgba(8, 12, 8, 0.6)';
        ctx.fillRect(0, 0, VIEW.width, VIEW.height);
        ctx.fillStyle = PALETTE.hudText;
        ctx.font = `bold 54px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText('PAUSED', VIEW.width / 2, 350);
        ctx.font = `600 18px ${FONT}`;
        ctx.fillStyle = PALETTE.hudMuted;
        ctx.fillText('Press P or click anywhere to resume', VIEW.width / 2, 392);
      }
      return {};
    },
  };
}
