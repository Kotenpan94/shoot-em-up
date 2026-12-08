import { createGame, loadAssets, W } from "./game.js";
import { createInput } from "./input.js";
import { sfx } from "./sfx.js";

const canvas = document.querySelector("#game");
const stage = document.querySelector(".stage");
const overlay = document.querySelector("#overlay");
const panels = {
  title: document.querySelector("#panel-title"),
  paused: document.querySelector("#panel-paused"),
  over: document.querySelector("#panel-over"),
};
const playButton = document.querySelector("#playButton");
const soundButton = document.querySelector("#soundButton");
const fsButton = document.querySelector("#fsButton");
const finalScore = document.querySelector("#finalScore");
const finalStats = document.querySelector("#finalStats");
const newBest = document.querySelector("#newBest");
const bestLabel = document.querySelector("#bestLabel");
const status = document.querySelector("#status");

function showPanel(name) {
  overlay.hidden = !name;
  for (const [key, el] of Object.entries(panels)) el.hidden = key !== name;
  const focusTarget = name && panels[name].querySelector(".btn-primary");
  if (focusTarget) focusTarget.focus({ preventScroll: true });
  else canvas.focus({ preventScroll: true });
  playButton.dataset.state = name === null ? "playing" : name === "paused" ? "paused" : "idle";
}

function syncSound() {
  soundButton.setAttribute("aria-pressed", String(!sfx.muted));
  soundButton.querySelector("span").textContent = sfx.muted ? "Sound off" : "Sound on";
}

async function boot() {
  const [assets] = await Promise.all([
    loadAssets(),
    document.fonts?.load("20px Silkscreen").catch(() => {}),
  ]);
  const input = createInput(canvas, W, {
    move: document.querySelector("#moveStick"),
    fire: document.querySelector("#fireStick"),
  });
  const game = createGame(canvas, assets, input, {
    onGameOver({ score, best, isBest, kills, time }) {
      finalScore.textContent = String(score).padStart(5, "0");
      finalStats.textContent = `${kills} ${kills === 1 ? "octopus" : "octopi"} stopped in ${Math.round(time)} s`;
      newBest.hidden = !isBest || score === 0;
      syncBest();
      status.textContent = `Game over. Score ${score}.`;
      setTimeout(() => showPanel("over"), 650);
    },
  });

  const coarse = window.matchMedia("(pointer: coarse)");
  const start = () => {
    sfx.unlock();
    game.start();
    showPanel(null);
    status.textContent = "Game started.";
    // On phones, bring the whole game (and its sticks) into view.
    if (coarse.matches && !document.fullscreenElement) stage.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const pause = () => { if (game.pause()) { showPanel("paused"); status.textContent = "Paused."; } };
  const resume = () => { if (game.resume()) { showPanel(null); status.textContent = "Resumed."; } };

  document.querySelectorAll("[data-action=start]").forEach((b) => b.addEventListener("click", start));
  document.querySelectorAll("[data-action=menu]").forEach((b) => b.addEventListener("click", () => showPanel("title")));
  document.querySelectorAll("[data-action=resume]").forEach((b) => b.addEventListener("click", resume));

  document.querySelector("#touchPause").addEventListener("click", () => { if (game.mode === "playing") pause(); });
  playButton.addEventListener("click", () => {
    if (game.mode === "playing") pause();
    else if (game.mode === "paused") resume();
    else start();
  });
  soundButton.addEventListener("click", () => { sfx.setMuted(!sfx.muted); syncSound(); });
  fsButton.addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else stage.requestFullscreen?.().catch(() => {});
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Escape" || e.code === "KeyP") {
      if (game.mode === "playing") pause();
      else if (game.mode === "paused" && e.code === "KeyP") resume();
    } else if (e.code === "Enter" && (game.mode === "title" || game.mode === "over") && document.activeElement === canvas) {
      start();
    }
  });
  // Auto-pause when the tab or window loses focus.
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  window.addEventListener("blur", pause);

  syncSound();
  const diffButtons = document.querySelectorAll("[data-difficulty]");
  function syncBest() {
    for (const b of diffButtons) b.setAttribute("aria-pressed", String(b.dataset.difficulty === game.difficulty));
    const name = game.difficulty[0].toUpperCase() + game.difficulty.slice(1);
    bestLabel.textContent = `${name} best ${String(game.best).padStart(5, "0")}`;
    document.querySelectorAll(".diff-note").forEach((n) => { n.hidden = n.dataset.for !== game.difficulty; });
  }
  for (const b of diffButtons) b.addEventListener("click", () => { game.setDifficulty(b.dataset.difficulty); syncBest(); });
  syncBest();
  stage.classList.remove("is-loading");
  showPanel("title");
  game.run();
}

boot().catch((err) => {
  console.error(err);
  status.textContent = "The game could not load. Please refresh the page.";
});
