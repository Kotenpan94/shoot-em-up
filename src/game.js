// Core game: state, update and drawing. Ported from Gabe's 2022 Unity/C# version.
import { sfx } from "./sfx.js";
import { store } from "./store.js";

export const W = 960;
export const H = 540;

// One Unity unit in the original (orthographic size 5) is 54 px here.
const U = H / 10;

const TUNING = {
  shipSpeed: 6.5 * U,
  fireCooldown: 0.2,
  bulletSpeed: 16 * U,
  maxHealth: 4, // the original took 0.25 off a 1.0 health bar per hit
  invulnTime: 1.2,
  spawnStart: 2.0,
  spawnStep: 0.05, // the original sped up by 0.05 s per spawn...
  spawnMin: 0.45, // ...but never stopped, so we floor it
  redChance: 0.3,
  greenSpeed: [4 * U, 8 * U],
  redSpeed: [8 * U, 13 * U],
  points: 100,
  flankAt: 5, // kills before octopi start arriving from the left and aiming unlocks
  surroundAt: 15, // kills before they also come from the top and bottom (10 after the flank)
  // Normal mode runs the same waves on a clock instead. These are the average times the
  // 10-persona playtest (Dec 2026) reached each wave in easy mode: 10.1 s and 31.4 s.
  flankTime: 10,
  surroundTime: 31,
  aimTurnSpeed: 14, // how quickly the ship turns toward the cursor (higher = snappier)
  // Touch-only aim assist: bullets gently curve toward an octopus that's roughly in front of them.
  homingCone: (30 * Math.PI) / 180, // only lock onto targets within this angle of the bullet's path
  homingRange: 420, // px
  homingTurn: 2.6, // max turn in radians per second (a nudge, not a heat-seeker)
  warnTime: 0.75, // touch only: octopi wait just off screen this long while an edge arrow shows where they'll enter
};

// Difficulty ramps with the kills made since each wave started (so both modes ramp alike).
const leftChance = (since) => (since === null ? 0 : Math.min(0.5, 0.25 + since * 0.01));
const vertChance = (since) => (since === null ? 0 : Math.min(0.4, 0.25 + since * 0.01));
const redChance = (since) => Math.min(0.45, TUNING.redChance + (since ?? 0) * 0.005);

export const DIFFICULTIES = ["easy", "normal"];
const bestKey = (d) => (d === "easy" ? "shmup.best" : `shmup.best.${d}`); // easy keeps the original key

const rand = (a, b) => a + Math.random() * (b - a);
const overlap = (a, b) =>
  a.x - a.hw < b.x + b.hw && a.x + a.hw > b.x - b.hw && a.y - a.hh < b.y + b.hh && a.y + a.hh > b.y - b.hh;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function loadAssets() {
  const names = ["ship", "bullet", "heart", "asteroid", "planet", "background", "octo-green-anim", "octo-red-anim"];
  const imgs = await Promise.all(names.map((n) => loadImage(`images/${n}.png`)));
  return Object.fromEntries(names.map((n, i) => [n, imgs[i]]));
}

export function createGame(canvas, assets, input, hooks = {}) {
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  const ship = { w: 94, h: 56 };
  const enemyFrames = { w: 65, h: 80 };

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    z: Math.random() < 0.7 ? 1 : 2,
    tw: Math.random() * Math.PI * 2,
  }));
  const decor = [
    { img: assets.planet, x: W * 0.72, y: H * 0.22, scale: 0.7, speed: 6 },
    { img: assets.asteroid, x: W * 0.3, y: H * 0.78, scale: 0.55, speed: 14 },
  ];

  let s; // run state
  let mode = "title"; // title | playing | paused | over
  let difficulty = DIFFICULTIES.includes(store.get("shmup.difficulty")) ? store.get("shmup.difficulty") : "easy";
  let best = Number(store.get(bestKey(difficulty)) || 0);
  let bgScroll = 0;
  let last = 0;
  let time = 0;

  function reset() {
    s = {
      player: { x: W * 0.18, y: H / 2, hw: 24, hh: 20, hp: TUNING.maxHealth, invuln: 0, cooldown: 0, angle: 0 },
      bullets: [],
      enemies: [],
      particles: [],
      popups: [],
      score: 0,
      kills: 0,
      spawnTimer: 0.6,
      spawnInterval: TUNING.spawnStart,
      shake: 0,
      elapsed: 0,
      flanked: false,
      banner: null,
      surrounded: false,
      flankKills: null, // kill count when each wave began
      surroundKills: null,
      flash: { left: 0, top: 0, bottom: 0 }, // red edge glow when an octopus comes from an unexpected side
    };
  }
  reset();

  const since = (k) => (k === null ? null : s.kills - k);

  function startFlank() {
    s.flanked = true;
    s.flankKills = s.kills;
    s.banner = { title: "They're flanking!", sub: input.usingTouch ? "Drag the fire button to aim" : "Aim with your mouse", age: 0 };
    sfx.start();
  }

  function startSurround() {
    s.surrounded = true;
    s.surroundKills = s.kills;
    s.banner = { title: "You're surrounded!", sub: "Watch the top and bottom", age: 0 };
    sfx.start();
  }

  // Easy: waves follow your kills. Normal: waves arrive on the clock, ready or not.
  function checkWaves() {
    const timed = difficulty === "normal";
    if (!s.flanked && (timed ? s.elapsed >= TUNING.flankTime : s.kills >= TUNING.flankAt)) startFlank();
    else if (s.flanked && !s.surrounded && (timed ? s.elapsed >= TUNING.surroundTime : s.kills >= TUNING.surroundAt)) startSurround();
  }

  function pickSide() {
    if (Math.random() < vertChance(since(s.surroundKills))) return Math.random() < 0.5 ? "top" : "bottom";
    return Math.random() < leftChance(since(s.flankKills)) ? "left" : "right";
  }

  function spawnEnemy() {
    const red = Math.random() < redChance(since(s.flankKills));
    const side = pickSide();
    const vertical = side === "top" || side === "bottom";
    const scale = red ? 0.85 : 0.72;
    const hw = enemyFrames.w * scale * 0.4;
    const hh = enemyFrames.h * scale * 0.38;
    // dx/dy is the travel direction; the spawn point sits just off the matching edge.
    const dx = side === "left" ? 1 : side === "right" ? -1 : 0;
    const dy = side === "top" ? 1 : side === "bottom" ? -1 : 0;
    // Keep the whole body on screen (the original could spawn half off the top or bottom).
    const x = vertical ? rand(hw + 40, W - hw - 40) : dx > 0 ? -hw - 10 : W + hw + 10;
    const y = vertical ? (dy > 0 ? -hh - 10 : H + hh + 10) : rand(hh + 24, H - hh - 12);
    if (side !== "right") s.flash[side] = 0.6;
    // Bug fix: the original set the speed on the red prefab instead of the spawned copy.
    let speed = red ? rand(...TUNING.redSpeed) : rand(...TUNING.greenSpeed);
    if (vertical) speed *= 0.7; // the screen is shorter than it is wide
    s.enemies.push({
      red, scale, x, y, dx, dy, hw, hh, speed,
      base: vertical ? x : y, // wobble is sideways to the direction of travel
      wobble: red ? rand(20, 55) : 0,
      phase: Math.random() * Math.PI * 2,
      frame: Math.random() * 4,
      wraps: 0,
      warn: input.usingTouch ? TUNING.warnTime : 0,
      dead: false,
    });
  }

  const offscreen = (e) =>
    (e.dx < 0 && e.x < -e.hw - 10) || (e.dx > 0 && e.x > W + e.hw + 10) ||
    (e.dy < 0 && e.y < -e.hh - 10) || (e.dy > 0 && e.y > H + e.hh + 10);

  function steerBullet(b, dt) {
    if (b.target && (b.target.dead || !s.enemies.includes(b.target))) b.target = null;
    if (!b.target) {
      let bestScore = Infinity;
      for (const e of s.enemies) {
        if (e.warn > 0) continue;
        const dx = e.x - b.x, dy = e.y - b.y, d = Math.hypot(dx, dy);
        if (d > TUNING.homingRange) continue;
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - b.angle), Math.cos(Math.atan2(dy, dx) - b.angle)));
        if (off > TUNING.homingCone) continue;
        const score = off * 300 + d; // prefer what's straight ahead, then what's close
        if (score < bestScore) { bestScore = score; b.target = e; }
      }
    }
    if (!b.target) return;
    const want = Math.atan2(b.target.y - b.y, b.target.x - b.x);
    const diff = Math.atan2(Math.sin(want - b.angle), Math.cos(want - b.angle));
    const step = Math.max(-TUNING.homingTurn * dt, Math.min(TUNING.homingTurn * dt, diff));
    b.angle += step;
    b.vx = Math.cos(b.angle) * TUNING.bulletSpeed;
    b.vy = Math.sin(b.angle) * TUNING.bulletSpeed;
  }

  function nearestEnemy(p) {
    let best = null, bestD = Infinity;
    for (const e of s.enemies) {
      if (e.x < -10 || e.x > W + 10) continue;
      const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  function burst(x, y, colors, count = 18) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rand(60, 320);
      s.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: rand(0.35, 0.7), age: 0, size: Math.random() < 0.3 ? 6 : 4,
        color: colors[(Math.random() * colors.length) | 0],
      });
    }
  }

  function kill(enemy) {
    if (enemy.dead) return; // bug fix: a kill used to be counted (and scored) twice
    enemy.dead = true;
    s.score += TUNING.points;
    s.kills += 1;
    checkWaves();
    s.popups.push({ x: enemy.x, y: enemy.y - enemy.hh, text: `+${TUNING.points}`, age: 0 });
    burst(enemy.x, enemy.y, enemy.red ? ["#ff3a3a", "#ffbe46", "#ffd278", "#fff"] : ["#37946e", "#43bf8d", "#30e49a", "#db9dff"]);
    sfx.pop();
    hooks.onScore?.(s.score);
  }

  function hurt(enemy) {
    const p = s.player;
    enemy.dead = true; // bug fix: crashing into an enemy no longer awards points
    burst(enemy.x, enemy.y, ["#ffffff", "#b7a2ff", "#ff3a3a"], 12);
    if (p.invuln > 0) return;
    p.hp -= 1;
    p.invuln = TUNING.invulnTime;
    s.shake = 0.35;
    if (input.usingTouch) try { navigator.vibrate?.(90); } catch { /* not supported */ }
    sfx.hurt();
    if (p.hp <= 0) gameOver();
  }

  function gameOver() {
    burst(s.player.x, s.player.y, ["#b7a2ff", "#7d5cff", "#ffd24a", "#ff7a1a", "#fff"], 40);
    mode = "over";
    sfx.over();
    const isBest = s.score > best;
    if (isBest) {
      best = s.score;
      store.set(bestKey(difficulty), String(best));
    }
    hooks.onGameOver?.({ score: s.score, best, isBest, kills: s.kills, time: s.elapsed, difficulty });
  }

  function update(dt) {
    bgScroll += dt * 18;
    for (const st of stars) {
      st.x -= st.z * 30 * dt;
      if (st.x < -4) { st.x = W + 4; st.y = Math.random() * H; }
    }
    for (const d of decor) {
      d.x -= d.speed * dt;
      const width = d.img.width * d.scale;
      if (d.x < -width) { d.x = W + width; d.y = rand(H * 0.15, H * 0.85); }
    }

    // Particles keep moving on the game-over screen for a nicer final frame.
    for (const pt of s.particles) {
      pt.age += dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.96;
      pt.vy *= 0.96;
    }
    s.particles = s.particles.filter((pt) => pt.age < pt.life);
    for (const pop of s.popups) { pop.age += dt; pop.y -= 40 * dt; }
    s.popups = s.popups.filter((pop) => pop.age < 0.8);
    s.shake = Math.max(0, s.shake - dt);
    for (const k in s.flash) s.flash[k] = Math.max(0, s.flash[k] - dt);

    if (mode !== "playing") return;
    s.elapsed += dt;
    checkWaves();
    const p = s.player;

    // Movement: keyboard plus touch drag.
    const axis = input.axis();
    const drag = input.takeDrag();
    p.x += axis.x * TUNING.shipSpeed * dt + drag.x;
    p.y += axis.y * TUNING.shipSpeed * dt + drag.y;
    // Original design: clamp left and right, wrap top and bottom.
    p.x = Math.min(Math.max(p.x, ship.h / 2), W - ship.h / 2);
    if (p.y < -ship.h / 2) p.y = H + ship.h / 2;
    else if (p.y > H + ship.h / 2) p.y = -ship.h / 2;
    p.invuln = Math.max(0, p.invuln - dt);

    // Aiming: the ship faces right until the flank starts, then turns toward the cursor.
    // On touch screens, dragging the fire stick aims; just holding it auto-aims at the nearest octopus.
    let target = 0;
    if (s.flanked) {
      const stick = input.aimVector;
      const aim = stick ? null : input.usingTouch ? nearestEnemy(p) : input.pointer;
      if (stick) target = Math.atan2(stick.y, stick.x);
      else if (aim) target = Math.atan2(aim.y - p.y, aim.x - p.x);
      else target = p.angle;
    }
    let diff = Math.atan2(Math.sin(target - p.angle), Math.cos(target - p.angle));
    p.angle += diff * Math.min(1, TUNING.aimTurnSpeed * dt);
    if (s.banner) { s.banner.age += dt; if (s.banner.age > 2.6) s.banner = null; }

    // Firing: hold to fire (the original fired once per click, at most once a second).
    p.cooldown -= dt;
    if (input.firing && p.cooldown <= 0) {
      p.cooldown = TUNING.fireCooldown;
      const cos = Math.cos(p.angle), sin = Math.sin(p.angle);
      s.bullets.push({
        x: p.x + cos * (ship.w / 2 - 6), y: p.y + sin * (ship.w / 2 - 6),
        vx: cos * TUNING.bulletSpeed, vy: sin * TUNING.bulletSpeed,
        angle: p.angle, hw: 9, hh: 9,
        homing: input.usingTouch,
        target: null,
      });
      sfx.shoot();
    }
    for (const b of s.bullets) {
      if (b.homing) steerBullet(b, dt);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    // Bug fix: bullets that missed used to live forever.
    s.bullets = s.bullets.filter((b) => !b.dead && b.x > -20 && b.x < W + 20 && b.y > -20 && b.y < H + 20);

    // Spawning, with a floor so it can't flood the screen.
    s.spawnTimer -= dt;
    if (s.spawnTimer <= 0) {
      spawnEnemy();
      s.spawnInterval = Math.max(TUNING.spawnMin, s.spawnInterval - TUNING.spawnStep);
      s.spawnTimer = s.spawnInterval;
    }

    for (const e of s.enemies) {
      if (e.warn > 0) { e.warn -= dt; e.frame += dt * 8; continue; } // holding off screen behind its warning arrow
      e.x += e.dx * e.speed * dt;
      e.y += e.dy * e.speed * dt;
      e.frame += dt * (e.red ? 12 : 8);
      if (e.red) {
        e.phase += dt * 3;
        if (e.dy) e.x = e.base + Math.sin(e.phase) * e.wobble;
        else e.y = e.base + Math.sin(e.phase) * e.wobble;
        // Red octopi wrap back to the edge they came from, as in the original,
        // but only once: endless wrapping let them pile up until the screen was full.
        if (offscreen(e)) {
          if (e.wraps >= 1) e.dead = true;
          else {
            if (e.dx) e.x = e.dx > 0 ? -e.hw - 10 : W + e.hw + 10;
            if (e.dy) e.y = e.dy > 0 ? -e.hh - 10 : H + e.hh + 10;
            e.wraps += 1;
          }
        }
      } else if (offscreen(e)) {
        e.dead = true; // green ones leave quietly (the original scored them as kills)
      }
    }

    for (const e of s.enemies) {
      if (e.dead) continue;
      for (const b of s.bullets) {
        if (!b.dead && overlap(b, e)) { b.dead = true; kill(e); break; }
      }
      if (!e.dead && overlap(p, e)) hurt(e);
    }
    s.enemies = s.enemies.filter((e) => !e.dead);
    s.bullets = s.bullets.filter((b) => !b.dead);
  }

  function drawBackground() {
    const bg = assets.background;
    // The 2000x2000 painting is drawn at screen height and tiled with mirrored copies so the seams match.
    const size = H;
    const offset = bgScroll % (size * 2);
    for (let i = -1; i < Math.ceil(W / size) + 2; i++) {
      const x = i * size - offset;
      const flip = ((i % 2) + 2) % 2 === 1;
      ctx.save();
      if (flip) {
        ctx.translate(x + size, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(bg, 0, 0, size, size);
      } else {
        ctx.drawImage(bg, x, 0, size, size);
      }
      ctx.restore();
    }
    // Night-sky wash to match the portfolio palette.
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "rgba(18,16,25,0.62)");
    g.addColorStop(1, "rgba(18,16,25,0.4)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    for (const st of stars) {
      const a = 0.45 + 0.55 * Math.abs(Math.sin(time * 1.5 + st.tw));
      ctx.fillStyle = st.z === 2 ? `rgba(183,162,255,${a})` : `rgba(235,231,245,${a * 0.8})`;
      ctx.fillRect(Math.round(st.x), Math.round(st.y), st.z * 2, st.z * 2);
    }
    for (const d of decor) {
      ctx.globalAlpha = 0.7;
      ctx.drawImage(d.img, Math.round(d.x), Math.round(d.y), d.img.width * d.scale, d.img.height * d.scale);
      ctx.globalAlpha = 1;
    }
  }

  function drawEnemy(e) {
    const img = e.red ? assets["octo-red-anim"] : assets["octo-green-anim"];
    const f = Math.floor(e.frame) % 4;
    const w = enemyFrames.w * e.scale;
    const h = enemyFrames.h * e.scale;
    ctx.drawImage(img, f * enemyFrames.w, 0, enemyFrames.w, enemyFrames.h, Math.round(e.x - w / 2), Math.round(e.y - h / 2), w, h);
  }

  // Pixel-style arrows on the screen edge, pointing in, for octopi about to enter.
  function drawWarnings() {
    for (const e of s.enemies) {
      if (!(e.warn > 0)) continue;
      const m = 40; // arrows are drawn large because phones show the game small
      const x = Math.min(W - m, Math.max(m, e.x));
      const y = Math.min(H - m, Math.max(m, e.y));
      const angle = Math.atan2(e.dy, e.dx); // direction the octopus will travel = into the screen
      const pulse = 1 + 0.18 * Math.sin((TUNING.warnTime - e.warn) * 22);
      const fade = Math.min(1, (TUNING.warnTime - e.warn) * 8);
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      ctx.rotate(angle);
      ctx.scale(pulse * 1.7, pulse * 1.7);
      ctx.globalAlpha = fade;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-10, -14);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-10, 14);
      ctx.closePath();
      ctx.lineJoin = "miter";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#121019";
      ctx.stroke();
      ctx.fillStyle = e.red ? "#ff3a3a" : "#43bf8d";
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawEdgeFlashes() {
    const edges = {
      left: [0, 0, 60, 0, 0, 0, 60, H],
      top: [0, 0, 0, 60, 0, 0, W, 60],
      bottom: [0, H, 0, H - 60, 0, H - 60, W, 60],
    };
    for (const [side, a] of Object.entries(s.flash)) {
      if (a <= 0) continue;
      const [x0, y0, x1, y1, rx, ry, rw, rh] = edges[side];
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, `rgba(255,58,58,${a * 0.7})`);
      g.addColorStop(1, "rgba(255,58,58,0)");
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    }
  }

  function drawCrosshair({ x, y }) {
    ctx.strokeStyle = "rgba(183,162,255,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.moveTo(x - 16, y); ctx.lineTo(x - 6, y);
    ctx.moveTo(x + 6, y); ctx.lineTo(x + 16, y);
    ctx.moveTo(x, y - 16); ctx.lineTo(x, y - 6);
    ctx.moveTo(x, y + 6); ctx.lineTo(x, y + 16);
    ctx.stroke();
  }

  function drawBanner(b) {
    const fade = Math.min(1, b.age * 4, (2.6 - b.age) * 3);
    ctx.globalAlpha = Math.max(0, fade);
    ctx.fillStyle = "rgba(18,16,25,0.7)";
    ctx.fillRect(0, H / 2 - 52, W, 104);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffd24a";
    ctx.font = "34px Silkscreen, monospace";
    ctx.fillText(b.title.toUpperCase(), W / 2, H / 2 - 12);
    ctx.fillStyle = "#ebe7f5";
    ctx.font = "16px Silkscreen, monospace";
    ctx.fillText(b.sub.toUpperCase(), W / 2, H / 2 + 26);
    ctx.globalAlpha = 1;
    ctx.textBaseline = "top";
  }

  function drawHud() {
    ctx.font = "20px Silkscreen, monospace";
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    for (let i = 0; i < TUNING.maxHealth; i++) {
      ctx.globalAlpha = i < s.player.hp ? 1 : 0.22;
      ctx.drawImage(assets.heart, 18 + i * 36, 16, 30, 27);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "right";
    ctx.fillStyle = "#ebe7f5";
    ctx.fillText(`SCORE ${String(s.score).padStart(5, "0")}`, W - 18, 16);
    ctx.fillStyle = "#a9a2bf";
    ctx.font = "14px Silkscreen, monospace";
    ctx.fillText(`${difficulty.toUpperCase()} BEST ${String(Math.max(best, s.score)).padStart(5, "0")}`, W - 18, 42);
  }

  function draw() {
    ctx.save();
    if (s.shake > 0) ctx.translate(rand(-6, 6) * s.shake * 2, rand(-6, 6) * s.shake * 2);
    drawBackground();

    for (const e of s.enemies) drawEnemy(e);

    for (const b of s.bullets) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.drawImage(assets.bullet, -16, -10, 32, 20);
      ctx.restore();
    }

    const p = s.player;
    const blink = p.invuln > 0 && Math.floor(p.invuln * 12) % 2 === 0;
    if (mode !== "over" && !blink) {
      const bob = mode === "title" ? Math.sin(time * 2) * 6 : 0;
      ctx.save();
      ctx.translate(Math.round(p.x), Math.round(p.y + bob));
      ctx.rotate(p.angle);
      ctx.drawImage(assets.ship, -ship.w / 2, -ship.h / 2, ship.w, ship.h);
      ctx.restore();
      if (s.flanked && mode === "playing" && !input.usingTouch && input.pointer) drawCrosshair(input.pointer);
    }

    for (const pt of s.particles) {
      ctx.globalAlpha = 1 - pt.age / pt.life;
      ctx.fillStyle = pt.color;
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    ctx.font = "16px Silkscreen, monospace";
    ctx.textAlign = "center";
    for (const pop of s.popups) {
      ctx.globalAlpha = 1 - pop.age / 0.8;
      ctx.fillStyle = "#ffd24a";
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    if (mode === "playing") { drawEdgeFlashes(); drawWarnings(); }
    canvas.style.cursor = s.flanked && mode === "playing" && !input.usingTouch ? "none" : "";
    if (mode !== "title") drawHud();
    if (s.banner && mode === "playing") drawBanner(s.banner);
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    time += dt;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  return {
    run() { requestAnimationFrame((t) => { last = t; frame(t); }); },
    start() {
      reset();
      input.clear();
      mode = "playing";
      sfx.start();
      hooks.onScore?.(0);
    },
    pause() { if (mode === "playing") { mode = "paused"; input.clear(); return true; } return false; },
    resume() { if (mode === "paused") { mode = "playing"; input.clear(); return true; } return false; },
    get mode() { return mode; },
    get best() { return best; },
    get difficulty() { return difficulty; },
    setDifficulty(d) {
      if (!DIFFICULTIES.includes(d) || mode === "playing") return;
      difficulty = d;
      store.set("shmup.difficulty", d);
      best = Number(store.get(bestKey(d)) || 0);
    },
  };
}
