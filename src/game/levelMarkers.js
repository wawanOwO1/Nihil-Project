import * as THREE from 'three';

export const REQUIRED_MARKERS = ['Door_A', 'Door_B'];
export const OPTIONAL_MARKERS = ['Spawn'];
export const MARKER_ALIASES = {
  Spawn: ['MARK_PlayerSpawn_S'],
  Door_A: ['MARK_Door_A', 'MARK_Door_Top_D'],
  Door_B: ['MARK_Door_B', 'MARK_Door_Bottom_D'],
};

function findByNames(root, names) {
  let found = null;
  root.traverse((node) => {
    if (found || !node?.name) return;
    const nodeName = node.name.toLowerCase();
    if (names.some((candidate) => nodeName === candidate.toLowerCase())) {
      found = node;
    }
  });
  return found;
}

function namesFor(markerName) {
  return [markerName, ...(MARKER_ALIASES[markerName] || [])];
}

export function collectLevelMarkers(root) {
  const markers = {
    Spawn: findByNames(root, namesFor('Spawn')),
    Door_A: findByNames(root, namesFor('Door_A')),
    Door_B: findByNames(root, namesFor('Door_B')),
  };

  const warnings = [];
  const missingRequired = REQUIRED_MARKERS.filter((name) => !markers[name]);
  if (missingRequired.length > 0) {
    warnings.push(`Missing required markers: ${missingRequired.join(', ')}`);
  }
  if (!markers.Spawn) {
    warnings.push('Optional marker Spawn missing. Door_A will be used as spawn fallback.');
  }

  const aliasesUsed = Object.entries(markers)
    .filter(([, node]) => node && !REQUIRED_MARKERS.concat(OPTIONAL_MARKERS).includes(node.name))
    .map(([contractName, node]) => `${node.name} -> ${contractName}`);
  if (aliasesUsed.length > 0) {
    warnings.push(`Legacy marker aliases detected: ${aliasesUsed.join(', ')}. Rename empties to contract names.`);
  }
  return {
    markers,
    warnings,
    isContractValid: missingRequired.length === 0,
  };
}

export function worldPositionOfMarker(markerNode) {
  const out = new THREE.Vector3();
  markerNode.getWorldPosition(out);
  return out;
}
