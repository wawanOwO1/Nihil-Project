# Level Metrics — Locked Spec

> **Source of truth:** `src/game/metrics.js` (`METRICS_VERSION = 1.0.0`).
> Do not edit numbers here without bumping the version in code first.
> This document mirrors the JS module so Blender artists and engine
> programmers read the same values.

These metrics are **frozen before modeling begins** (Plan §1). The base
level and all three variants must respect them so kitbash modules stay
swappable and playtests stay comparable.

---

## Unit Scale

| Setting | Value |
| --- | --- |
| System | Metric |
| Unit | Meter |
| Blender units per meter | 1 |
| Engine (Three.js) units per meter | 1 |
| Forward axis | -Z |
| Up axis | +Y |

**Blender scene setup:**
- `Scene Properties → Units → Unit System: Metric`
- `Unit Scale: 1.0`, `Length: Meters`
- Apply rotation and scale on every export object (`Ctrl+A → Rotation & Scale`).
- glTF export: `+Y up` enabled, no scale conversion. FBX export (fallback): `Apply Unit: 1.0`, `Forward: -Z`, `Up: +Y`.

---

## Grid

| Metric | Value | Notes |
| --- | --- | --- |
| Cell size | 2 m | One grid cell; corridors and doors are sized in cells |
| Snap increment | 0.5 m | Sub-grid for kitbash detail / props |
| Room dimensions | 20 × 20 cells | Defined by `ROOM_COLS × ROOM_ROWS` |
| Room footprint | 40 m × 40 m | Same for base and all variants |

Modular pieces must snap to **0.5 m increments** so Variant B (tight)
walls drop into Variant A (balanced) layouts without re-authoring.

---

## Player Envelope

| Metric | Value |
| --- | --- |
| Capsule radius (XZ) | 0.55 m |
| Reference height | 1.8 m |
| Base move speed | 7.0 m/s |
| Dash speed | 22 m/s |
| Max step height | 0.0 m (top-down) |
| Max jump height | 0.0 m (top-down) |

Top-down camera + XZ-only movement means **no vertical traversal**.
Do not model stairs or ledges that require step-up logic — use ramps or
keep the floor flat.

---

## Architecture Minimums

| Metric | Value | Notes |
| --- | --- | --- |
| Door width | 2.1 m | One cell wide + 5% trim |
| Door height | 2.2 m | Matches `Room._buildDoor()` |
| Corridor width | 2 m | Exactly one cell |
| Wall height | 2.5 m | Matches `Room` wall geometry |
| Wall thickness | 2 m | Full-cell walls; thin walls use 0.5 m sub-grid |
| Low cover height | 0.9 m | Blocks LOS at player eye reference |
| High cover (full) | 1.6 m | Full standing cover |
| Ceiling clearance | 3.0 m | Reserved headroom above wall tops |

---

## Variant Identities

| Variant | Role | Avg engagement | Cover density / cell | Max sightline |
| --- | --- | --- | --- | --- |
| A | Balanced | 12 m | 0.18 | 28 m |
| B | Tight / close combat | 6 m | 0.32 | 14 m |
| C | Open / vertical | 20 m | 0.10 | 40 m |

Layout passes (Plan §3) measure against these knobs. If a graybox
cannot hit its variant's engagement range and sightline, fix the
layout — do not weaken the metric.

---

## Per-Variant Budgets

These are **ceilings**, measured on integrated-GPU laptop class hardware
at 1080p / 60 fps.

| Budget | Limit |
| --- | --- |
| Render triangles (level only) | 120,000 |
| Draw calls per frame | 180 |
| Unique materials | 8 |
| Texture memory (GPU-resident) | 48 MB |
| Collision triangles | 8,000 |
| Point lights per room | 6 |

Player, enemies, and projectiles are **excluded** from the level
triangle budget — they have their own pools (`src/engine/pool.js`).

---

## Where this is enforced

- `src/game/metrics.js` exports the live constants (`METRICS`, `GRID`, `PLAYER`, `ARCHITECTURE`, `VARIANTS`, `BUDGETS`).
- Existing engine constants (`CELL_SIZE`, `ROOM_COLS`, `ROOM_ROWS`, wall height, door geometry) are the upstream values; the metrics module re-exports or mirrors them so a single edit propagates.
- The Plan §9 perf gate must read `BUDGETS` directly when scripting capture/QA passes.
