// Keyboard, mouse and touch input, merged into one simple state object.
const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const FIRE_KEYS = new Set(["Space", "KeyJ", "KeyK"]);

// On-screen stick for touch screens. Reports a vector with length 0..1.
function createStick(el, onTouch) {
  const knob = el.querySelector(".knob");
  const st = { id: null, x: 0, y: 0, pressed: false };
  const update = (e) => {
    const r = el.getBoundingClientRect();
    const radius = r.width / 2;
    let x = (e.clientX - (r.left + radius)) / radius;
    let y = (e.clientY - (r.top + radius)) / radius;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    st.x = x; st.y = y;
    knob.style.transform = `translate(${x * radius * 0.55}px, ${y * radius * 0.55}px)`;
  };
  const release = (e) => {
    if (e.pointerId !== st.id) return;
    st.id = null; st.pressed = false; st.x = st.y = 0;
    knob.style.transform = "";
    el.classList.remove("is-active");
  };
  el.addEventListener("pointerdown", (e) => {
    if (st.id !== null) return;
    st.id = e.pointerId; st.pressed = true;
    el.setPointerCapture(e.pointerId);
    el.classList.add("is-active");
    update(e);
    onTouch();
    e.preventDefault();
  });
  el.addEventListener("pointermove", (e) => { if (e.pointerId === st.id) { update(e); e.preventDefault(); } });
  el.addEventListener("pointerup", release);
  el.addEventListener("pointercancel", release);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  return {
    get pressed() { return st.pressed; },
    vector(deadzone) {
      const len = Math.hypot(st.x, st.y);
      if (len < deadzone) return null;
      // Rescale so movement starts smoothly just past the deadzone.
      const k = Math.min(1, (len - deadzone) / (1 - deadzone)) / len;
      return { x: st.x * k, y: st.y * k };
    },
    reset() { st.id = null; st.pressed = false; st.x = st.y = 0; knob.style.transform = ""; el.classList.remove("is-active"); },
  };
}

export function createInput(canvas, logicalWidth, sticks = {}) {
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

  const markTouch = () => { state.usingTouch = true; };
  const moveStick = sticks.move ? createStick(sticks.move, markTouch) : null;
  const fireStick = sticks.fire ? createStick(sticks.fire, markTouch) : null;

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
      if (len > 0) return { x: x / len, y: y / len };
      return moveStick?.vector(0.15) ?? { x: 0, y: 0 }; // analog: a small push moves slowly
    },
    // Direction the fire stick is dragged, if it is dragged far enough to count as aiming.
    get aimVector() { return fireStick?.vector(0.35) ?? null; },
    takeDrag() {
      const d = { x: state.dragX, y: state.dragY };
      state.dragX = 0;
      state.dragY = 0;
      return d;
    },
    get firing() {
      for (const code of held) if (FIRE_KEYS.has(code)) return true;
      if (fireStick?.pressed) return true;
      return state.fireMouse || state.touchId !== null; // touch auto-fires while a finger is down
    },
    get usingTouch() { return state.usingTouch; },
    get pointer() { return state.pointer; },
    clear() { held.clear(); state.fireMouse = false; state.dragX = state.dragY = 0; moveStick?.reset(); fireStick?.reset(); },
  };
}
