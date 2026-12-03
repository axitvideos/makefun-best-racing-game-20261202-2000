// Cinder Circuit — every tuning number, colour and name in one place.
// The world is a fixed 1280x720 logical area; the renderer follows the
// player's car with a camera, so no rule below depends on the screen size.
export const WORLD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second. */
export const STEP = 1 / 60;

/** A race is this many laps of the circuit. */
export const RACE_LAPS = 3;

/** The circuit's centreline, as control points the track smooths through. */
export const TRACK_POINTS = [
  { x: 520, y: 586 },
  { x: 880, y: 580 },
  { x: 1060, y: 555 },
  { x: 1145, y: 430 },
  { x: 1085, y: 255 },
  { x: 905, y: 185 },
  { x: 645, y: 205 },
  { x: 480, y: 240 },
  { x: 330, y: 300 },
  { x: 260, y: 380 },
  { x: 230, y: 470 },
  { x: 235, y: 530 },
  { x: 270, y: 570 },
  { x: 340, y: 588 },
];

/** Half the asphalt width, in pixels. */
export const TRACK_HALF_WIDTH = 50;

/** How far past the asphalt a car may run before the soft wall stops it. */
export const RUNOFF = 26;

/** Car physics, shared by the player and the rivals. */
export const CAR = {
  length: 34,
  width: 18,
  accel: 330,
  brake: 620,
  reverseAccel: 220,
  maxSpeed: 540,
  maxReverse: 150,
  /** Steering rate at full lock, radians per second, at the reference speed. */
  steerRate: 2.9,
  /** Speed (px/s) where steering is at full authority; slower or faster dulls it. */
  steerRefSpeed: 300,
  /** Grip: how fast sideways velocity is scrubbed (per second). */
  gripOnTrack: 7.5,
  gripOffTrack: 3.2,
  /** Drag on grass, as extra deceleration (px/s^2). */
  offTrackDrag: 260,
  /** Handbrake: extra yaw and a grip cut, for a drift that reads. */
  handbrakeGrip: 1.6,
  handbrakeYaw: 1.35,
};

/** The four cars on the grid: name, colour, silhouette accent, skill. */
export const DRIVERS = [
  { name: 'YOU', number: 7, colour: '#ff5a3c', dark: '#c22e18', skill: 1.0, offset: 0 },
  { name: 'MARA', number: 22, colour: '#2fa8ff', dark: '#1565c0', skill: 0.97, offset: -16 },
  { name: 'JUNO', number: 44, colour: '#ffc93c', dark: '#b8860b', skill: 0.94, offset: 16 },
  { name: 'KITO', number: 91, colour: '#7ee787', dark: '#2e7d32', skill: 0.91, offset: -8 },
];

export const PALETTE = {
  grass: '#2e6b34',
  grassDark: '#27592d',
  grassLight: '#35803c',
  asphalt: '#3a3f46',
  asphaltEdge: '#e8e8e8',
  curbRed: '#d43d2a',
  curbWhite: '#f2f2f2',
  centreLine: '#ffd23c',
  startLine: '#ffffff',
  hudPanel: 'rgba(12, 16, 22, 0.72)',
  hudText: '#f5f7fa',
  hudMuted: '#aab4c0',
  hudAccent: '#ffd23c',
  title: '#ffd23c',
  danger: '#ff5a3c',
  ok: '#7ee787',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best total time is kept between visits (this browser only). */
export const BEST_KEY = 'cinder-circuit.best-ms';
