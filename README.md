# aurora-rescue

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/janmesli123/aurora-rescue/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/janmesli123/aurora-rescue/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Aurora Rescue is a polar-night rescue flight over a frozen fjord. You fly
a red-and-cream ski-plane under the northern lights: thread eight glowing
aurora gates above the ice, drop parachute supply crates to four stranded
camps (Kittiwake, Blue Ice, Sastrugi and Last Light), dodge the ice spires
in a rising crosswind, then bring her home slow and centred onto the lit
ice runway 36. The run is graded S to D on gates, camps fed, fuel left,
hull damage and the quality of the landing. Three weather settings —
Calm, Breeze and Blizzard — change the wind and fuel burn.

The whole game is hand-written JavaScript on a 2D canvas: a software
pseudo-3D renderer with a meandering frozen fjord, snow banks, pine
forest, jagged peaks, shore lights, animated aurora ribbons, snowfall
and a detailed ski-plane. Chase view shows speed/altitude tapes, a
compass, objective card and throttle/fuel/engine/hull bars; cockpit
view puts you behind five lit gauges, a moving yoke and a throttle
quadrant. No libraries, images, fonts or audio files — the engine note,
gate chimes and crate whistle are synthesised with WebAudio. It plays
offline from static files.

How to fly:

- Mouse, or arrows / WASD — pitch and roll (bank to turn)
- SHIFT / CTRL, or the mouse wheel — throttle up and down
- SPACE — drop a supply crate (lead the camp: it drifts with the wind)
- C — chase / cockpit view; P — pause and controls; M — mute
- ENTER or click — take off; 1 / 2 / 3 on the title screen — weather

Watch the stall below 64 kt, the engine temperature at full throttle,
and the fuel gauge. Land under 97 kt, wings level, on the centreline —
too fast and she bounces; miss the strip and the dark takes you.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` directly in a desktop browser. The entry
program is `main.ts` (Node 22): it copies `game/` and `screenshots/` to
the output directory and writes `dossier.json` with the vendored
make.fun library.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
