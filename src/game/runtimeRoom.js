import * as THREE from 'three';
import { circleVsAabb } from '../engine/collision.js';
import { CELL_SIZE } from './rooms/templates.js';
import { resolveRuntimeMarkerFallbacks } from './runtimeLevelRouting.js';
import { worldPositionOfMarker } from './levelMarkers.js';

const MIN_COLLIDER_HEIGHT = 0.45;
const MAX_FLOOR_HEIGHT = 0.35;
const DOOR_BLOCKER_HALF_WIDTH = CELL_SIZE / 2;
const DOOR_BLOCKER_HALF_DEPTH = 0.3;

function isPointBlocked(x, z, walls, radius = 0.85) {
  return walls.some((wall) => circleVsAabb(x, z, radius, wall.minX, wall.minZ, wall.maxX, wall.maxZ));
}

function clampToBounds(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function collectCollidersFromLevel(root) {
  const bounds = new THREE.Box3().setFromObject(root);
  const walls = [];
  const meshBox = new THREE.Box3();

  root.updateWorldMatrix(true, true);
  root.traverse((node) => {
    if (!node?.isMesh || !node.geometry) return;
    meshBox.setFromObject(node);
    if (meshBox.isEmpty()) return;
    const size = new THREE.Vector3();
    meshBox.getSize(size);

    // Skip floor/flat surfaces. We only keep blockers with meaningful height.
    if (size.y < MIN_COLLIDER_HEIGHT || meshBox.max.y <= MAX_FLOOR_HEIGHT) return;
    if (size.x < 0.1 || size.z < 0.1) return;

    walls.push({
      minX: meshBox.min.x,
      maxX: meshBox.max.x,
      minZ: meshBox.min.z,
      maxZ: meshBox.max.z,
    });
  });

  return { bounds, walls };
}

function buildEnemySpawnAnchors({ playerSpawn, doorPos, bounds, walls }) {
  const centerX = (bounds.min.x + bounds.max.x) * 0.5;
  const centerZ = (bounds.min.z + bounds.max.z) * 0.5;
  const spanX = Math.max(6, (bounds.max.x - bounds.min.x) * 0.34);
  const spanZ = Math.max(6, (bounds.max.z - bounds.min.z) * 0.34);
  const candidates = [
    { x: centerX - spanX, z: centerZ - spanZ },
    { x: centerX + spanX, z: centerZ - spanZ },
    { x: centerX - spanX, z: centerZ + spanZ },
    { x: centerX + spanX, z: centerZ + spanZ },
    { x: centerX - spanX, z: centerZ },
    { x: centerX + spanX, z: centerZ },
    { x: centerX, z: centerZ - spanZ },
    { x: centerX, z: centerZ + spanZ },
  ];

  const margin = 1.8;
  const minX = bounds.min.x + margin;
  const maxX = bounds.max.x - margin;
  const minZ = bounds.min.z + margin;
  const maxZ = bounds.max.z - margin;
  const valid = [];

  for (const p of candidates) {
    const x = clampToBounds(p.x, minX, maxX);
    const z = clampToBounds(p.z, minZ, maxZ);
    const distToPlayer = Math.hypot(x - playerSpawn.x, z - playerSpawn.z);
    const distToDoor = doorPos ? Math.hypot(x - doorPos.x, z - doorPos.z) : Infinity;
    if (distToPlayer < 6 || distToDoor < 4) continue;
    if (isPointBlocked(x, z, walls)) continue;
    valid.push({ x, z });
  }

  if (valid.length > 0) return valid;

  // Last-resort anchors near center so combat can still start.
  return [
    { x: centerX - 3, z: centerZ - 3 },
    { x: centerX + 3, z: centerZ - 3 },
    { x: centerX - 3, z: centerZ + 3 },
    { x: centerX + 3, z: centerZ + 3 },
  ];
}

export function buildRuntimeRoomFromLevel(root, markers) {
  const markerData = resolveRuntimeMarkerFallbacks(markers);
  const doorNode = markerData.exitMarker;
  const spawnNode = markerData.spawnMarker;

  const { bounds, walls } = collectCollidersFromLevel(root);
  const defaultSpawn = {
    x: (bounds.min.x + bounds.max.x) * 0.5,
    z: (bounds.min.z + bounds.max.z) * 0.5,
  };
  const playerSpawn = spawnNode
    ? (() => {
      const p = worldPositionOfMarker(spawnNode);
      return { x: p.x, z: p.z };
    })()
    : defaultSpawn;

  const doorPos = doorNode
    ? (() => {
      const p = worldPositionOfMarker(doorNode);
      return { x: p.x, z: p.z };
    })()
    : {
      x: (bounds.min.x + bounds.max.x) * 0.5,
      z: bounds.max.z - 2.2,
    };

  const enemySpawns = buildEnemySpawnAnchors({ playerSpawn, doorPos, bounds, walls });
  const bossSpawn = enemySpawns[0] || playerSpawn;

  const room = {
    walls,
    enemySpawns,
    playerSpawn,
    bossSpawn,
    door: doorPos ? { x: doorPos.x, z: doorPos.z, blockerWall: null } : null,
    doorOpen: false,
    unlockDoor() {
      if (!this.door || this.doorOpen) return;
      this.doorOpen = true;
      if (this.door.blockerWall) {
        const idx = this.walls.indexOf(this.door.blockerWall);
        if (idx !== -1) this.walls.splice(idx, 1);
      }
    },
    playerAtDoor(px, pz) {
      if (!this.door || !this.doorOpen) return false;
      return Math.hypot(px - this.door.x, pz - this.door.z) <= CELL_SIZE * 0.8;
    },
    dispose() {},
  };

  if (room.door) {
    room.door.blockerWall = {
      minX: room.door.x - DOOR_BLOCKER_HALF_WIDTH,
      maxX: room.door.x + DOOR_BLOCKER_HALF_WIDTH,
      minZ: room.door.z - DOOR_BLOCKER_HALF_DEPTH,
      maxZ: room.door.z + DOOR_BLOCKER_HALF_DEPTH,
    };
    room.walls.push(room.door.blockerWall);
  }

  return room;
}
