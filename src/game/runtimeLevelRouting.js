export const RUNTIME_LEVEL_IDS = Object.freeze({
  A: 'A',
  B: 'B',
  C: 'C',
  BOSS: 'boss',
});

export const RUNTIME_LEVEL_MODEL_PATHS = Object.freeze({
  [RUNTIME_LEVEL_IDS.A]: '/assets/models/level_A.glb',
  [RUNTIME_LEVEL_IDS.B]: '/assets/models/level_B.glb',
  [RUNTIME_LEVEL_IDS.C]: '/assets/models/level_C.glb',
  [RUNTIME_LEVEL_IDS.BOSS]: '/assets/models/level_boss.glb',
});

export function resolveRuntimeLevelId({ roomNum, variantId, runMode }) {
  if (runMode !== 'run') return null;
  if (roomNum === 5 || roomNum === 10) return RUNTIME_LEVEL_IDS.BOSS;
  if (variantId === 'A' || variantId === 'B' || variantId === 'C') return variantId;
  return null;
}

export function resolveRuntimeMarkerFallbacks(markers) {
  const spawnMarker = markers?.Door_A || markers?.Spawn || null;
  const exitMarker = markers?.Door_B || markers?.Door_A || markers?.Spawn || null;
  return { spawnMarker, exitMarker };
}
