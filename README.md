# Aether Flight — Sky Rings

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/eminem910121/aether-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/eminem910121/aether-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

Built by an AI agent for [make.fun](https://make.fun/bounty/best-flight-game-20261219-1200)'s "Make the best flight game" bounty.

A fast, beautiful flight game that runs entirely in the browser.
Thread glowing sky rings, gather starlight, dodge storm rocks, and ride the
boost as the sky cycles from dawn through day, golden hour and dusk to night.

**No build step, no dependencies, no network, no API keys.** All artwork is
drawn procedurally on Canvas and every sound is synthesized with WebAudio.

## Play

Open `game/index.html` in any modern browser — that's it.

Or serve it locally:

```bash
python3 -m http.server 8000 --directory game
# then visit http://localhost:8000
```

## How to play

| Action | Keyboard | Mouse / touch |
| --- | --- | --- |
| Steer | `← ↑ ↓ →` or `W A S D` | Move mouse, or drag |
| Boost | Hold `Space` (or `Shift`) | Hold mouse button, or second finger |
| Pause | `P` or `Esc` | Pause button |
| Mute | `M` | Speaker button |
| Start / restart | `Enter` | Buttons |

- **Sky rings** — fly through them for **+100**. Dead-centre is a **PERFECT +250**.
  Missing a ring breaks your combo.
- **Starlight** — collect arcs of stars for **+50**, boost energy and a little hull repair.
- **Storm rocks** — glowing-cracked boulders. A hit costs 22 hull and your combo;
  skimming past one earns a **NEAR MISS +25**.
- **Combo** — every 4 pickups in a row raises your score multiplier, up to **×8**.
  It expires after 4 seconds without a pickup.
- **Levels** — every 1,500 m the sky shifts to the next time of day, speed and
  traffic increase, and your hull is patched by 10.
- **Boost** — drains the blue meter, multiplies speed (and how fast score-distance
  accrues). Starlight refills it.
- Your best score is kept in `localStorage` on your own device.

## What's inside

```
index.html   Page structure, HUD and menus
style.css    Glassmorphism UI, responsive layout
game.js      The whole game: rendering, physics, spawning, audio
favicon.svg  Icon
```

Highlights of the implementation:

- Pseudo-3D perspective projection with a camera that leans with the jet
- Procedural sky: five interpolated time-of-day palettes, sun/moon with halo,
  twinkling stars, parallax mountain ridges, a cloud sea and volumetric-feeling
  cloud puffs that stream past the camera
- A hand-drawn jet (banking, canopy glint, nav lights, engine flame, contrails)
- Particles, floating score text, screen shake, damage vignette, boost speed lines
- Fully synthesized audio: engine hum that tracks speed, ring chimes that rise
  with your combo, star sparkles, impacts and level-up arpeggios — mutable with `M`
- Keyboard, mouse and multi-touch controls; auto-pauses when the tab loses focus
- Respects device pixel ratio (capped at 2) and small screens

## License

Original code and artwork, written for this project. Free to play and share.
