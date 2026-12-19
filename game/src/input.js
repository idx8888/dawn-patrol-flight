// input.js — keyboard and mouse for the patrol plane. Arrow keys and
// A/D fly, W/S work the throttle, holding the mouse button turns the
// pointer into a stick. Discrete presses (pause, drop, mute…) are queued
// for the main loop to consume once.

export function createInput(canvas) {
  const keys = new Set();
  const presses = [];
  const mouse = { x: 0, y: 0, down: false, clicked: null };

  const tracked = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyP', 'KeyH', 'KeyM', 'KeyR',
    'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
    'Enter', 'Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyB',
  ]);

  window.addEventListener('keydown', (e) => {
    if (!tracked.has(e.code)) return;
    e.preventDefault();
    if (!e.repeat) presses.push(e.code);
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); mouse.down = false; });

  function canvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width * canvas.width,
      y: (e.clientY - rect.top) / rect.height * canvas.height,
    };
  }
  canvas.addEventListener('pointermove', (e) => {
    const p = canvasPos(e);
    mouse.x = p.x; mouse.y = p.y;
  });
  canvas.addEventListener('pointerdown', (e) => {
    const p = canvasPos(e);
    mouse.x = p.x; mouse.y = p.y;
    mouse.down = true;
    mouse.clicked = { x: p.x, y: p.y };
  });
  window.addEventListener('pointerup', () => { mouse.down = false; });

  // The stick: keyboard first, mouse-drag overrides while held.
  function stick(w, h) {
    let pitch = 0, roll = 0, throttleDelta = 0;
    if (keys.has('ArrowUp')) pitch += 1;
    if (keys.has('ArrowDown')) pitch -= 1;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) roll -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) roll += 1;
    if (keys.has('KeyW') || keys.has('ShiftLeft') || keys.has('ShiftRight')) throttleDelta += 1;
    if (keys.has('KeyS') || keys.has('ControlLeft') || keys.has('ControlRight')) throttleDelta -= 1;
    if (mouse.down) {
      roll = clamp((mouse.x - w / 2) / (w * 0.26), -1, 1);
      pitch = clamp((h / 2 - mouse.y) / (h * 0.26), -1, 1);
    }
    return { pitch, roll, throttleDelta, brake: keys.has('KeyB'), space: keys.has('Space') };
  }

  return {
    stick,
    mouse,
    takePresses() { return presses.splice(0, presses.length); },
    takeClick() { const c = mouse.clicked; mouse.clicked = null; return c; },
    isDown(code) { return keys.has(code); },
  };
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
