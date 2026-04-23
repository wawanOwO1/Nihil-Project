import { getEncounterByRoom } from "./encounterTableRyuusei.js";

// ─────────────────────────────────────────────────────────────────────────────
// SpawnManager.js — Ryuusei
// Manages the encounter table, wave logic, and grid-based spawn positions.
// Designed for plain JS classes + Three.js.
//
// Usage:
//   const spawnManager = new SpawnManager(scene, enemyFactory);
//   spawnManager.loadRoom(1);
//
// Dependencies:
//   - enemyFactory: object with a .create(type, position) method that returns
//     an enemy instance and adds it to the scene.
//   - scene: your Three.js scene (passed through to enemyFactory if needed).
// ─────────────────────────────────────────────────────────────────────────────

// ── Constants ─────────────────────────────────────────────────────────────────

const CELL_SIZE = 2;       // world units per grid cell
const GRID_SIZE = 20;      // 20×20 grid
const ROOM_SIZE = GRID_SIZE * CELL_SIZE; // 40 world units

// Safe spawn margin: enemies won't spawn within this many world units of the
// room edge or the player entry point (center-bottom of room).
const SPAWN_MARGIN = 6;

// Entry point: player enters from the bottom-center of the room.
const ENTRY = { x: 0, z: ROOM_SIZE / 2 - 2 };

// Minimum distance from entry point that any enemy can spawn.
const MIN_ENTRY_DIST = 10;


// ── Encounter Data ────────────────────────────────────────────────────────────
// Encounter content is now externalized in `encounterTableRyuusei.js`.


// ── Spawn Position Resolver ───────────────────────────────────────────────────
//
// Translates a position strategy into a concrete THREE.Vector3.
// All positions are returned as { x, z } in world space (y handled by caller).

function resolveSpawnPosition(strategy, options = {}) {
  const half = ROOM_SIZE / 2;
  const margin = SPAWN_MARGIN;

  switch (strategy) {

    case "far": {
      // Far half of room — away from player entry (negative z)
      return randomPoint(
        -half + margin,  half - margin,   // x range
        -half + margin, -margin           // z range (far side)
      );
    }

    case "near": {
      // Near half — but not too close to entry point
      let pos;
      let attempts = 0;
      do {
        pos = randomPoint(
          -half + margin, half - margin,
          margin,         half - margin
        );
        attempts++;
      } while (distFromEntry(pos) < MIN_ENTRY_DIST && attempts < 20);
      return pos;
    }

    case "diagonal": {
      // Pick one of the two far corners, alternating per call
      resolveSpawnPosition._diagToggle = !resolveSpawnPosition._diagToggle;
      const sign = resolveSpawnPosition._diagToggle ? 1 : -1;
      return {
        x: sign * (half - margin),
        z: -half + margin,
      };
    }

    case "center": {
      // Rough center with slight random offset
      return {
        x: randomBetween(-4, 4),
        z: randomBetween(-4, 4),
      };
    }

    case "edge": {
      const side = options.edgeSide || "top";
      switch (side) {
        case "left":  return { x: -half + 1, z: randomBetween(-half + margin, half - margin) };
        case "right": return { x:  half - 1, z: randomBetween(-half + margin, half - margin) };
        case "top":   return { x: randomBetween(-half + margin, half - margin), z: -half + 1 };
        case "bottom":return { x: randomBetween(-half + margin, half - margin), z:  half - 1 };
        default:      return { x: 0, z: -half + 1 };
      }
    }

    default:
      console.warn(`[SpawnManager] Unknown position strategy: "${strategy}"`);
      return { x: 0, z: 0 };
  }
}

resolveSpawnPosition._diagToggle = false;

function randomPoint(xMin, xMax, zMin, zMax) {
  return {
    x: randomBetween(xMin, xMax),
    z: randomBetween(zMin, zMax),
  };
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function distFromEntry(pos) {
  const dx = pos.x - ENTRY.x;
  const dz = pos.z - ENTRY.z;
  return Math.sqrt(dx * dx + dz * dz);
}


// ── SpawnManager ──────────────────────────────────────────────────────────────

export class SpawnManager {

  /**
   * @param {THREE.Scene} scene         - Your Three.js scene.
   * @param {Object}      enemyFactory  - Must implement:
   *                                      .create(type, { x, y, z }, options) → enemy instance
   *                                      Enemy instance must expose:
   *                                      .isAlive → boolean
   *                                      .onDeath(callback) → void
   */
  constructor(scene, enemyFactory) {
    this.scene        = scene;
    this.factory      = enemyFactory;

    this._roomData    = null;   // current room's encounter entry
    this._waveIndex   = 0;      // which wave we're on
    this._activeEnemies = [];   // enemies currently alive in the room
    this._pendingTimers = [];   // setTimeout handles (cleared on reset)
    this._waveActive  = false;
    this._roomCleared = false;
    this._spawnedEnemyCount = 0;
    this._roomHasBoss = false;
    this._bossWasSpawned = false;
    this._bossWasEverAlive = false;
    this._bossDefeated = false;

    this.onRoomCleared = null;  // callback: () => void
    this.onWaveStart   = null;  // callback: (waveIndex) => void
    this.onEnemySpawned = null; // callback: (enemy, type) => void
    this.resolveSpawnPosition = null; // optional callback: (strategy, options, descriptor) => {x,z}
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /**
   * Load and begin a room encounter.
   * @param {number} roomNumber - 1-indexed room number.
   */
  loadRoom(roomNumber) {
    this._reset();

    this._roomData = getEncounterByRoom(roomNumber);
    if (!this._roomData) {
      console.warn(`[SpawnManager] No encounter data for room ${roomNumber}`);
      return;
    }
    this._roomHasBoss = this._roomData.waves.some((wave) =>
      wave.some((descriptor) => descriptor.type === "boss")
    );

    this._waveIndex = 0;
    this._startWave(0);
  }

  /**
   * Returns true if all waves in the current room are cleared.
   */
  isRoomCleared() {
    return this._roomCleared;
  }

  /**
   * Stop current encounter and clear pending timers/spawns.
   * Safe to call when leaving a room or quitting a run.
   */
  stop() {
    this._reset();
    this._roomData = null;
  }

  /**
   * Returns number of enemies currently alive.
   */
  aliveCount() {
    return this._activeEnemies.filter(e => e.isAlive).length;
  }

  /**
   * Returns true while current/next spawn callbacks are still pending.
   */
  hasPendingSpawns() {
    return this._pendingSpawnCount > 0;
  }

  /**
   * Returns true if this room encounter has produced any enemy so far.
   */
  hasSpawnedAnyEnemy() {
    return this._spawnedEnemyCount > 0;
  }

  /**
   * Call this every frame so SpawnManager can poll wave-clear conditions.
   * @param {number} deltaTime - seconds since last frame
   */
  update(deltaTime) {
    if (!this._waveActive || this._roomCleared) return;

    // Clean up dead enemies from tracking array
    this._activeEnemies = this._activeEnemies.filter(e => e.isAlive);

    if (this._roomHasBoss) {
      const aliveBosses = this._activeEnemies.filter((enemy) => enemy.isBoss && enemy.isAlive).length;
      if (aliveBosses > 0) this._bossWasEverAlive = true;
      if (this._bossWasEverAlive && aliveBosses === 0 && this._allDelaysResolved()) {
        this._bossDefeated = true;
      }
    }

    // Check if current wave is fully cleared
    const waveEnemiesCleared = this._activeEnemies.length === 0 && this._allDelaysResolved();
    if (!waveEnemiesCleared) return;
    if (this._spawnedEnemyCount <= 0) return;
    if (this._roomHasBoss && !this._bossDefeated) return;
    if (waveEnemiesCleared) {
      this._onWaveCleared();
    }
  }

  // ── Internal ────────────────────────────────────────────────────────────────

  _startWave(waveIndex) {
    const waves = this._roomData.waves;
    if (waveIndex >= waves.length) {
      // All waves done — room is cleared
      this._roomCleared = true;
      this._waveActive  = false;
      if (this.onRoomCleared) this.onRoomCleared();
      return;
    }

    this._waveActive = true;
    this._pendingSpawnCount = 0; // track how many spawns are still pending timers
    const wave = waves[waveIndex];

    if (this.onWaveStart) this.onWaveStart(waveIndex);

    wave.forEach(descriptor => {
      this._pendingSpawnCount++;
      const handle = setTimeout(() => {
        this._spawnEnemy(descriptor);
        this._pendingSpawnCount--;
      }, descriptor.delayMs);

      this._pendingTimers.push(handle);
    });
  }

  _spawnEnemy(descriptor) {
    const { type, position, edgeSide, variant, phase, enrageThreshold } = descriptor;
    const customPos = typeof this.resolveSpawnPosition === "function"
      ? this.resolveSpawnPosition(position, { edgeSide }, descriptor)
      : null;
    const pos2D = customPos || resolveSpawnPosition(position, { edgeSide });

    // y = 0 assumes a flat room; adjust if your terrain has height variation
    const worldPos = { x: pos2D.x, y: 0, z: pos2D.z };

    const options = { variant, phase, enrageThreshold };
    const enemy   = this.factory.create(type, worldPos, options);

    if (!enemy) {
      console.warn(`[SpawnManager] enemyFactory.create("${type}") returned null`);
      return;
    }

    this._activeEnemies.push(enemy);
    this._spawnedEnemyCount++;
    if (type === "boss") {
      this._bossWasSpawned = true;
      if (enemy.isAlive) this._bossWasEverAlive = true;
    }

    if (this.onEnemySpawned) this.onEnemySpawned(enemy, type);
  }

  _onWaveCleared() {
    this._waveActive = false;
    this._waveIndex++;

    const hasNextWave = this._waveIndex < this._roomData.waves.length;

    if (hasNextWave) {
      // Small breather between waves (500ms feels natural)
      const handle = setTimeout(() => {
        this._startWave(this._waveIndex);
      }, 500);
      this._pendingTimers.push(handle);
    } else {
      this._roomCleared = true;
      if (this.onRoomCleared) this.onRoomCleared();
    }
  }

  _allDelaysResolved() {
    // True when no spawns are still waiting on their setTimeout
    return this._pendingSpawnCount === 0;
  }

  _reset() {
    // Clear all pending timers
    this._pendingTimers.forEach(h => clearTimeout(h));
    this._pendingTimers   = [];
    this._activeEnemies   = [];
    this._waveIndex       = 0;
    this._waveActive      = false;
    this._roomCleared     = false;
    this._pendingSpawnCount = 0;
    this._spawnedEnemyCount = 0;
    this._roomHasBoss = false;
    this._bossWasSpawned = false;
    this._bossWasEverAlive = false;
    this._bossDefeated = false;
    resolveSpawnPosition._diagToggle = false; // reset diagonal toggle per room
  }
}


// ── Example wiring (delete once integrated) ───────────────────────────────────
//
// import * as THREE from 'three';
// import { SpawnManager } from './SpawnManager.js';
//
// const enemyFactory = {
//   create(type, position, options) {
//     // Replace with your actual enemy class instantiation
//     const mesh = new THREE.Mesh(
//       new THREE.BoxGeometry(1, 1, 1),
//       new THREE.MeshStandardMaterial({ color: type === 'boss' ? 0xff0000 : 0xffffff })
//     );
//     mesh.position.set(position.x, position.y, position.z);
//     scene.add(mesh);
//
//     // Your enemy class must expose `.isAlive` (boolean)
//     return { isAlive: true, mesh };
//   }
// };
//
// const spawnManager = new SpawnManager(scene, enemyFactory);
//
// spawnManager.onRoomCleared  = ()      => console.log('Room cleared! Load next.');
// spawnManager.onWaveStart    = (i)     => console.log(`Wave ${i + 1} started`);
// spawnManager.onEnemySpawned = (e, t)  => console.log(`Spawned: ${t}`);
//
// spawnManager.loadRoom(1);
//
// // In your game loop:
// function animate(delta) {
//   spawnManager.update(delta);
// }
