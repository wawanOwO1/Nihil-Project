# Boss FBX Re-Enable Guide (Post-Jam)

This project currently runs bosses with procedural placeholder visuals for jam stability and lighter loading.

The switch is in `src/main.js`:

- `ENABLE_BOSS_FBX = false`

Set it to `true` only when you are ready to validate the full FBX pipeline.

## Quick Re-Enable Steps

1. In `src/main.js`, set:
   - `ENABLE_BOSS_FBX = true`
2. Start dev server and test sandbox spawns:
   - key `4` for mini-boss
   - key `5` for final boss
3. Force model cache refresh:
   - press `Ctrl+Shift+L`
4. Confirm HUD toast shows:
   - `SPAWNED MINI-BOSS (FBX)`
   - `SPAWNED FINAL BOSS (FBX)`
5. Run a production sanity build:
   - `npm run build`

## Common Failure Modes and Fixes

### 1) FBX parse fails with "Cannot find the version number"

Symptoms:
- Bosses fall back to procedural (`PROC`)
- Loader warnings mention malformed FBX URL or parse failure.

Cause:
- Double-encoded model paths (`%2520` instead of `%20`).

Fix:
- Keep URL normalization in `AssetLoader._normalizeAssetUrl()` (`src/engine/loader.js`).
- Do not manually double-encode asset paths before `loadFBX()`.

### 2) Toast says FBX but model is invisible

Symptoms:
- Spawn toast says `(FBX)` but no mesh appears.

Causes:
- Skinned rig cloned with `clone(true)` can break skeleton bindings.
- Material flags from export can make mesh effectively invisible.

Fixes in code (already present):
- Use `SkeletonUtils.clone(...)` in `Boss._buildFromFbx()`.
- Keep `prepareModel()` material normalization in `src/engine/loader.js`.

### 3) Model appears but is offset from gameplay position

Symptoms:
- Boss AI/collision works, but FBX appears shifted.

Cause:
- Export root/pivot is offset relative to the visual mesh.

Fix:
- Keep floor alignment and X/Z recentering logic in `Boss._buildFromFbx()`.
- If needed, tune phase-specific threshold:
  - `recenterThreshold` in `src/game/enemies/boss.js`

## Safe Debug Workflow

When re-enabling FBX, validate in this order:

1. **Load path:** confirm no loader URL/parsing warnings.
2. **Attach state:** toast reports `(FBX)`.
3. **Visibility:** model is rendered with expected scale/material.
4. **Alignment:** model stands on floor and follows boss hitbox.
5. **Animation:** idle/walk/attack clips transition correctly.

If anything fails, temporarily switch back by setting:

- `ENABLE_BOSS_FBX = false`

This guarantees the run remains playable with placeholders while debugging.
