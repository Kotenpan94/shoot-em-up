// Keyboard, mouse and touch input, merged into one simple state object.
const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const FIRE_KEYS = new Set(["Space", "KeyJ", "KeyK"]);

export function createInput(canvas, logicalWidth) {
  const held = new Set();
  const state = {
    fireMouse: false,
    fireKeys: false,
    touchId: null,
    touchLast: null,
    dragX: 0, // touch drag since last frame, in game pixels
    dragY: 0,
    usingTouch: false,
    pointer: null, // mouse position in game pixels
  };

  const preventScroll = new Set([...Object.keys(MOVE_KEYS), ...FIRE_KEYS]);

  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLElement && e.target.closest("input, select, textarea")) return;
    if (preventScroll.has(e.code) && document.activeElement === canvas) e.preventDefault();
    held.add(e.code);
  });
  window.addEventListener("keyup", (e) => held.delete(e.code));
  window.addEventListener("blur", () => { held.clear(); state.fireMouse = false; });

  const scale = () => logicalWidth / canvas.getBoundingClientRect().width;

  const toGame = (e) => {
    const r = canvas.getBoundingClientRect();
    const k = logicalWidth / r.width;
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  };
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") { state.pointer = toGame(e); state.usingTouch = false; }
  });
  canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !state.fireMouse) state.pointer = null; });

  canvas.addEventListener("pointerdown", (e) => {
    canvas.focus({ preventScroll: true });
    if (e.pointerType === "mouse") {
      state.pointer = toGame(e);
      state.usingTouch = false;
      if (e.button === 0) state.fireMouse = true;
      return;
    }
    if (state.touchId !== null) return;
    state.usingTouch = true;
    state.touchId = e.pointerId;
    state.touchLast = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== state.touchId) return;
    const s = scale() * 1.4; // a little extra reach so a thumb doesn't need to travel far
    state.dragX += (e.clientX - state.touchLast.x) * s;
    state.dragY += (e.clientY - state.touchLast.y) * s;
    state.touchLast = { x: e.clientX, y: e.clientY };
    e.preventDefault();
  });
  const endTouch = (e) => {
    if (e.pointerType === "mouse") { state.fireMouse = false; return; }
    if (e.pointerId === state.touchId) { state.touchId = null; state.touchLast = null; }
  };
  canvas.addEventListener("pointerup", endTouch);
  canvas.addEventListener("pointercancel", endTouch);
  window.addEventListener("pointerup", (e) => { if (e.pointerType === "mouse") state.fireMouse = false; });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  return {
    axis() {
      let x = 0, y = 0;
      for (const code of held) {
        const v = MOVE_KEYS[code];
        if (v) { x += v[0]; y += v[1]; }
      }
      const len = Math.hypot(x, y);
      return len > 0 ? { x: x / len, y: y / len } : { x: 0, y: 0 };
    },
    takeDrag() {
      const d = { x: state.dragX, y: state.dragY };
      state.dragX = 0;
      state.dragY = 0;
      return d;
    },
    get firing() {
      for (const code of held) if (FIRE_KEYS.has(code)) return true;
      return state.fireMouse || state.touchId !== null; // touch auto-fires while a finger is down
    },
    get usingTouch() { return state.usingTouch; },
    get pointer() { return state.pointer; },
    clear() { held.clear(); state.fireMouse = false; state.dragX = state.dragY = 0; },
  };
}
