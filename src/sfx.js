import { store } from "./store.js";
// Tiny synthesized sound effects (Web Audio), so the game ships with no audio files.
let ctx = null;
let master = null;
let muted = store.get("shmup.muted") === "1";

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.35;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

function tone({ type = "square", from = 440, to = from, dur = 0.1, vol = 0.5 }) {
  const ac = ensure();
  if (!ac || muted) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise({ dur = 0.2, vol = 0.5, freq = 1200 }) {
  const ac = ensure();
  if (!ac || muted) return;
  const t = ac.currentTime;
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = freq;
  const gain = ac.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(master);
  src.start(t);
}

export const sfx = {
  unlock: ensure,
  get muted() { return muted; },
  setMuted(value) {
    muted = value;
    store.set("shmup.muted", value ? "1" : "0");
    if (master) master.gain.value = muted ? 0 : 0.35;
  },
  shoot: () => tone({ type: "square", from: 880, to: 1320, dur: 0.06, vol: 0.12 }),
  pop: () => { noise({ dur: 0.18, vol: 0.5, freq: 2400 }); tone({ type: "triangle", from: 520, to: 140, dur: 0.15, vol: 0.25 }); },
  hurt: () => { noise({ dur: 0.35, vol: 0.7, freq: 700 }); tone({ type: "sawtooth", from: 220, to: 60, dur: 0.3, vol: 0.3 }); },
  start: () => { tone({ type: "square", from: 392, to: 392, dur: 0.08, vol: 0.15 }); setTimeout(() => tone({ type: "square", from: 784, to: 784, dur: 0.12, vol: 0.15 }), 90); },
  over: () => { tone({ type: "triangle", from: 440, to: 110, dur: 0.9, vol: 0.35 }); },
};
