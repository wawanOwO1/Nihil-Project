import assert from 'node:assert/strict';
import * as THREE from 'three';
import { collectLevelMarkers } from '../src/game/levelMarkers.js';

function makeSceneWithMarkerNames(names) {
  const root = new THREE.Group();
  for (const name of names) {
    const marker = new THREE.Object3D();
    marker.name = name;
    root.add(marker);
  }
  return root;
}

{
  const result = collectLevelMarkers(makeSceneWithMarkerNames(['Door_A', 'Door_B', 'Spawn']));
  assert.equal(result.isContractValid, true, 'Contract should pass when Door_A and Door_B exist');
  assert.equal(result.warnings.length, 0, 'No warnings expected with canonical marker names');
}

{
  const result = collectLevelMarkers(makeSceneWithMarkerNames(['Door_A']));
  assert.equal(result.isContractValid, false, 'Missing Door_B should fail contract');
  assert.ok(
    result.warnings.some((w) => w.includes('Missing required markers: Door_B')),
    'Missing Door_B warning expected',
  );
}

{
  const result = collectLevelMarkers(
    makeSceneWithMarkerNames(['MARK_Door_A', 'MARK_Door_B', 'MARK_PlayerSpawn_S']),
  );
  assert.equal(result.isContractValid, true, 'Legacy aliases should remain loadable');
  assert.ok(
    result.warnings.some((w) => w.includes('Legacy marker aliases detected')),
    'Alias warning expected for migration visibility',
  );
}

console.log('Level marker contract checks passed.');
