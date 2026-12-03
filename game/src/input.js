// Keyboard and mouse, in one place. Driving is arrows or WASD, Space is the
// handbrake, P pauses, M mutes, R restarts, Enter confirms. The mouse drives
// the menus: every button on screen is a rectangle the game can hit-test, so
// a race can be started and restarted without touching the keyboard.
export const ACTION_CONFIRM = 'confirm';
export const ACTION_PAUSE = 'pause';
export const ACTION_RESTART = 'restart';
export const ACTION_MUTE = 'mute';

const KEYMAP = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'handbrake',
};

export function createInput(canvas) {
  const keys = new Set();
  const pressed = new Set();
  const mouse = { x: 0, y: 0, clicked: false, down: false };

  function onKeyDown(event) {
    if (event.repeat) return;
    const mapped = KEYMAP[event.code];
    if (mapped) {
      keys.add(mapped);
      event.preventDefault();
    }
    if (event.code === 'Enter') pressed.add(ACTION_CONFIRM);
    if (event.code === 'KeyP') pressed.add(ACTION_PAUSE);
    if (event.code === 'KeyR') pressed.add(ACTION_RESTART);
    if (event.code === 'KeyM') pressed.add(ACTION_MUTE);
  }

  function onKeyUp(event) {
    const mapped = KEYMAP[event.code];
    if (mapped) keys.delete(mapped);
  }

  function trackMouse(event) {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    mouse.y = ((event.clientY - rect.top) / rect.height) * canvas.height;
  }

  function onMouseMove(event) {
    trackMouse(event);
  }

  function onMouseDown(event) {
    trackMouse(event);
    mouse.down = true;
    mouse.clicked = true;
  }

  function onMouseUp() {
    mouse.down = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);

  return {
    /** The driving control for this frame: throttle, brake, steer, handbrake. */
    drive() {
      return {
        throttle: keys.has('up') ? 1 : 0,
        brake: keys.has('down') ? 1 : 0,
        steer: (keys.has('left') ? -1 : 0) + (keys.has('right') ? 1 : 0),
        handbrake: keys.has('handbrake'),
      };
    },
    /** True once for each press of the named action; consumed by reading. */
    action(name) {
      if (pressed.has(name)) {
        pressed.delete(name);
        return true;
      }
      return false;
    },
    /** True once for a mouse click inside the rectangle; consumed by reading. */
    clickedIn(rect) {
      if (!mouse.clicked) return false;
      const hit =
        mouse.x >= rect.x &&
        mouse.x <= rect.x + rect.w &&
        mouse.y >= rect.y &&
        mouse.y <= rect.y + rect.h;
      if (hit) mouse.clicked = false;
      return hit;
    },
    /** The mouse position in canvas pixels, for hover highlights. */
    hover(rect) {
      return (
        mouse.x >= rect.x &&
        mouse.x <= rect.x + rect.w &&
        mouse.y >= rect.y &&
        mouse.y <= rect.y + rect.h
      );
    },
    /** Drop a click that landed on no button, so it does not linger. */
    clearClick() {
      mouse.clicked = false;
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
    },
  };
}
