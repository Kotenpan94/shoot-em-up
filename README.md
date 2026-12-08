# Shoot 'em Up

![Shoot 'em Up gameplay: the ship clears octopi, then they flank and surround it](media/demo.gif)

A pixel-art space shooter by Gabe Goldsteen. First built in Unity/C# for RIT IGME 202 (2022), rebuilt in 2026 for the web with plain JavaScript and HTML5 Canvas.

- Play online: https://kotenpan94.github.io/shoot-em-up/
- Play locally: open `index.html` through any static server (for example `python3 -m http.server`).
- Original 2022 Unity WebGL build: `2022/`.

## Controls
- Move: WASD or arrow keys. On touch screens, drag on the game.
- Fire: hold Space or the left mouse button. On touch screens it fires while your finger is down.
- Aim: after 5 kills, octopi also come from the left and the ship turns to face the mouse. On touch screens it auto-aims at the nearest octopus.
- Surrounded: after 15 kills, they also drop in from the top and bottom.
- Difficulty: Easy triggers those waves by kills (5 and 15). Normal triggers them on a clock (10 s and 31 s, the average times from a 10-persona playtest of Easy).
- Pause: Esc or P.

## What changed from the 2022 version
- Scoring fixed: kills counted once, and no points for getting hit or for enemies flying off screen.
- Red octopi now use their own random speed (the original set it on the prefab) and wrap once instead of forever.
- Spawn rate speeds up to a floor instead of eventually spawning every frame.
- Bullets that miss are cleaned up; the ship faces and fires forward.
- Hold-to-fire, invulnerability blink after a hit, start, pause and game-over screens, best score, touch controls, synthesized sound effects.

All art by Gabe Goldsteen. Silkscreen font under the SIL Open Font License.
