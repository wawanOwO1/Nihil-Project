# Nihil Project

A top-down voxel roguelite built for the Cursor Vibe Jam 2026.

You are an ex-hitman being hunted by the **Nihil Project**. Escape across 10 rooms. Every few rooms, acquire a **Fragment** to modify your loadout. Survive the mini-boss at room 5 and the final boss at room 10.

## Stack

- **Three.js** — 3D rendering, orthographic top-down camera.
- **Howler.js** — audio.
- **Vite** — dev server & build.
- **Vercel** — hosting.

No framework, no login, no download. Open the URL and play.

## Run locally

```bash
npm install
npm run dev
```

Open the URL Vite prints (default `http://localhost:5173`).

## Build

```bash
npm run build
npm run preview
```

## Deploy to Vercel

Any of these work:

```bash
# one-off
npx vercel --prod

# or link once and push
npx vercel link
git push  # if connected to Vercel's Git integration
```

The included `vercel.json` serves the `dist/` output as a static SPA.

## Assets

Drop your assets in `public/assets/`:

```
public/
  assets/
    models/
      Player/        # rigged player GLBs (Idle, RunFoward, RunBackward, RunLeft, RunRight)
      boss01.glb     # boss model + animations (used for phase 1 and phase 2)
      kitbash.glb    # interior props (crates, pillars, desks, etc.)
    audio/
      shot.wav / shot.mp3
      hit.wav / hit.mp3
      enemy_hit.wav / enemy_hit.mp3
      enemy_death.wav / enemy_death.mp3
      death.wav / death.mp3
      dash.wav / dash.mp3
      door.wav / door.mp3
      explode.wav / explode.mp3
      music_menu.mp3 / music_menu.ogg
      music_combat.mp3 / music_combat.ogg
      music_boss.mp3 / music_boss.ogg
```

All assets are optional. Missing models -> procedural voxel fallback. Missing audio -> silent.

### Replacing level GLBs during development

- Replace the stable runtime files directly in `public/assets/models/` (for example `level_A.glb`).
- Reload the main game page; in dev mode, model URLs are auto-versioned on each reload so new GLBs are fetched.
- If a browser still serves a stale model, trigger a forced model refresh with `Ctrl+Shift+L` in-game (or run `window.__reloadModels()` in devtools).
- `test-level.html` remains available as a debug page, but normal update flow does not depend on it.

## Controls

| Key | Action |
| --- | --- |
| `WASD` / arrows | Move |
| `Shift` | Run (drains stamina) |
| Mouse | Aim |
| LMB | Fire |
| Space | Dash (with i-frames, costs full stamina bar) |
| Esc | Pause |

## The 8 Fragments

| Fragment | Effect |
| --- | --- |
| Reaper's Mark | 25% chance for kills to heal 1 HP |
| Ricochet Rounds | Bullets bounce once between enemies |
| Phantom Step | Stamina recovery for dash +100%, i-frames +50% |
| Void Shroud | Stand still 1s to cloak; first shot out of cloak does 3x damage |
| Echo Shot | Every 3rd shot fires a 360-degree ghost ring |
| Fracture Core | 20% of kills drop an explosive shard |
| Adrenal Lock | Taking damage slows time to 60% for 0.6s |
| Null Overdrive | Below 25% HP: +40% fire rate, +20% move speed |

Offered as a 3-card draft after rooms 3, 6, and 9.

## Project layout

```
src/
  main.js
  engine/          rendering, camera, input, audio, collision, loader, pool, rng
  game/
    game.js        top-level state machine
    player.js
    room.js
    projectile.js
    fragments.js
    hud.js
    rooms/templates.js
    enemies/       base, drone, enforcer, zealot, boss
    ui/            menu, fragment draft overlays
  data/
    fragments.data.js
    enemies.data.js
```
