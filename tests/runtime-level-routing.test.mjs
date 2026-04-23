import assert from 'node:assert/strict';
import {
  resolveRuntimeLevelId,
  resolveRuntimeMarkerFallbacks,
  RUNTIME_LEVEL_MODEL_PATHS,
} from '../src/game/runtimeLevelRouting.js';

{
  assert.equal(resolveRuntimeLevelId({ roomNum: 1, variantId: 'A', runMode: 'run' }), 'A');
  assert.equal(resolveRuntimeLevelId({ roomNum: 2, variantId: 'B', runMode: 'run' }), 'B');
  assert.equal(resolveRuntimeLevelId({ roomNum: 3, variantId: 'C', runMode: 'run' }), 'C');
  assert.equal(resolveRuntimeLevelId({ roomNum: 5, variantId: null, runMode: 'run' }), 'boss');
  assert.equal(resolveRuntimeLevelId({ roomNum: 10, variantId: null, runMode: 'run' }), 'boss');
  assert.equal(resolveRuntimeLevelId({ roomNum: 1, variantId: 'A', runMode: 'sandbox' }), null);
}

{
  const full = resolveRuntimeMarkerFallbacks({
    Spawn: { id: 'spawn' },
    Door_A: { id: 'doorA' },
    Door_B: { id: 'doorB' },
  });
  assert.equal(full.spawnMarker.id, 'doorA', 'Door_A should be preferred for spawn');
  assert.equal(full.exitMarker.id, 'doorB', 'Door_B should be preferred for exit');
}

{
  const fallback = resolveRuntimeMarkerFallbacks({
    Spawn: { id: 'spawn' },
    Door_A: null,
    Door_B: null,
  });
  assert.equal(fallback.spawnMarker.id, 'spawn');
  assert.equal(fallback.exitMarker.id, 'spawn');
}

{
  assert.equal(RUNTIME_LEVEL_MODEL_PATHS.A, '/assets/models/level_A.glb');
  assert.equal(RUNTIME_LEVEL_MODEL_PATHS.B, '/assets/models/level_B.glb');
  assert.equal(RUNTIME_LEVEL_MODEL_PATHS.C, '/assets/models/level_C.glb');
  assert.equal(RUNTIME_LEVEL_MODEL_PATHS.boss, '/assets/models/level_boss.glb');
}

console.log('Runtime level routing helpers passed.');
