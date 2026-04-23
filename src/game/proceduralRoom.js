import * as THREE from 'three';
import { generateSpawnMarkerLevel } from './spawnMarkerLevelGenerator.js';

const GRID_W = 40;
const GRID_H = 40;
const CELL_SIZE = 2;
const HALF_W = (GRID_W * CELL_SIZE) / 2;
const HALF_H = (GRID_H * CELL_SIZE) / 2;

const FLOOR_COLOR = 0x141a24;
const WALL_COLOR = 0x2a3142;
const WALL_TOP_COLOR = 0x4a5a76;
const DOOR_COLOR_LOCKED = 0xff4060;
const DOOR_COLOR_OPEN = 0x8afff0;

const WALL_H = 2.5;
const WALL_THICKNESS_SCALE_DEFAULT = 1;
const DOOR_BLOCKER_HALF_WIDTH = 0.52 * CELL_SIZE;
const DOOR_BLOCKER_HALF_DEPTH = 0.3 * CELL_SIZE;
const MIN_DOOR_SEPARATION = GRID_H * CELL_SIZE * 0.7;
const MIN_ENEMY_PLAYER_DIST = 18;
const BOSS_ARENA_SIZE = 56;

function cellToWorld(cx, cy) {
  return {
    x: (cx + 0.5) * CELL_SIZE - HALF_W,
    z: (cy + 0.5) * CELL_SIZE - HALF_H,
  };
}

function worldToCell(x, z) {
  const cx = Math.floor((x + HALF_W) / CELL_SIZE);
  const cy = Math.floor((z + HALF_H) / CELL_SIZE);
  return { cx, cy };
}

function inBounds(cx, cy) {
  return cx >= 0 && cx < GRID_W && cy >= 0 && cy < GRID_H;
}

function keyOf(cx, cy) {
  return `${cx},${cy}`;
}

export class ProceduralRoom {
  constructor({ scene, seed, wallThicknessScale = WALL_THICKNESS_SCALE_DEFAULT, layoutType = 'maze', arenaSize = BOSS_ARENA_SIZE }) {
    this.scene = scene;
    this.seed = seed;
    this.wallThicknessScale = Math.max(0.1, Number.isFinite(wallThicknessScale) ? wallThicknessScale : WALL_THICKNESS_SCALE_DEFAULT);
    this.wallThickness = CELL_SIZE * this.wallThicknessScale;
    this.wallHalfThickness = this.wallThickness / 2;
    this.doorBlockerHalfWidth = DOOR_BLOCKER_HALF_WIDTH * this.wallThicknessScale;
    this.doorBlockerHalfDepth = DOOR_BLOCKER_HALF_DEPTH * this.wallThicknessScale;
    this.group = new THREE.Group();
    this.walls = [];
    this.enemySpawns = [];
    this.playerSpawn = { x: 0, z: HALF_H - 2 };
    this.bossSpawn = { x: 0, z: 0 };
    this.doorA = null;
    this.doorB = null;
    this.door = null;
    this.doorOpen = false;
    this._diagToggle = false;
    this._walkable = new Set();
    this._walkableCells = [];
    this._floorAabb = { minX: -HALF_W, maxX: HALF_W, minZ: -HALF_H, maxZ: HALF_H };
    this._wallBoxes = [];
    this._levelStats = null;
    this.layoutType = layoutType;
    this.arenaSize = Math.max(24, Number.isFinite(arenaSize) ? arenaSize : BOSS_ARENA_SIZE);
    this._boundsHalfW = HALF_W;
    this._boundsHalfH = HALF_H;

    this._build();
    this.scene.add(this.group);
  }

  getDebugInfo() {
    return {
      seed: this.seed >>> 0,
      doorA: this.doorA ? { ...this.doorA } : null,
      doorB: this.doorB ? { ...this.doorB } : null,
      levelStats: this._levelStats ? { ...this._levelStats } : null,
      playerSpawn: { ...this.playerSpawn },
      bossSpawn: { ...this.bossSpawn },
      enemySpawns: this.enemySpawns.map((p) => ({ ...p })),
    };
  }

  _build() {
    if (this.layoutType === 'bossArena') {
      this._buildBossArena();
      return;
    }
    const generated = generateSpawnMarkerLevel(this.seed, {
      gridW: GRID_W,
      gridH: GRID_H,
      corridorWidth: 3,
      depth: 3,
    });
    const { grid, rooms, spawns, maxD } = generated;

    const floorMat = new THREE.MeshStandardMaterial({ color: FLOOR_COLOR, roughness: 1, metalness: 0 });
    const wallMat = new THREE.MeshStandardMaterial({ color: WALL_COLOR, roughness: 0.9, metalness: 0 });
    const wallTopMat = new THREE.MeshStandardMaterial({ color: WALL_TOP_COLOR, roughness: 0.8, metalness: 0.08 });

    const floorGeo = new THREE.BoxGeometry(CELL_SIZE, 0.14, CELL_SIZE);
    const wallGeo = new THREE.BoxGeometry(this.wallThickness, WALL_H, this.wallThickness);
    const wallTopGeo = new THREE.BoxGeometry(this.wallThickness, 0.14, this.wallThickness);

    for (let cy = 0; cy < GRID_H; cy++) {
      for (let cx = 0; cx < GRID_W; cx++) {
        const v = grid[cy * GRID_W + cx];
        if (v === 0) continue;
        const p = cellToWorld(cx, cy);
        if (v === 1) {
          const floor = new THREE.Mesh(floorGeo, floorMat);
          floor.position.set(p.x, -0.07, p.z);
          floor.receiveShadow = true;
          this.group.add(floor);
          this._walkable.add(keyOf(cx, cy));
          this._walkableCells.push({ cx, cy, x: p.x, z: p.z });
        } else if (v === 2) {
          const wall = new THREE.Mesh(wallGeo, wallMat);
          wall.position.set(p.x, WALL_H / 2, p.z);
          wall.castShadow = true;
          wall.receiveShadow = true;
          this.group.add(wall);
          const cap = new THREE.Mesh(wallTopGeo, wallTopMat);
          cap.position.set(p.x, WALL_H + 0.07, p.z);
          this.group.add(cap);
          const wallBox = {
            minX: p.x - this.wallHalfThickness,
            maxX: p.x + this.wallHalfThickness,
            minZ: p.z - this.wallHalfThickness,
            maxZ: p.z + this.wallHalfThickness,
          };
          this.walls.push(wallBox);
          this._wallBoxes.push(wallBox);
        }
      }
    }

    const toWorld = (spawn) => {
      const p = cellToWorld(spawn.cellX, spawn.cellY);
      return { x: p.x, z: p.z };
    };
    const spawnByType = (type) => spawns.filter((s) => s.type === type);

    const doorASpawn = spawnByType('doorA')[0];
    const doorBSpawn = spawnByType('doorB')[0];
    const bossSpawn = spawnByType('boss')[0];
    const enemySpawns = spawnByType('enemy');

    if (doorASpawn) this.doorA = toWorld(doorASpawn);
    if (doorBSpawn) this.doorB = toWorld(doorBSpawn);
    this.playerSpawn = this.doorA || this._fallbackDoorAnchor('bottom');
    this.bossSpawn = bossSpawn ? toWorld(bossSpawn) : this._pickBestSpawnForZone('center', { clearRadius: 3.2, minDistFromPlayer: 10 }) || this.playerSpawn;
    this.enemySpawns = enemySpawns.map(toWorld);
    if (this.enemySpawns.length === 0) this.enemySpawns = this._buildEnemyAnchors();
    if (!this.doorA || !this.doorB) this._resolveDoorAnchors();
    this._levelStats = {
      roomCount: rooms.length,
      enemyCount: this.enemySpawns.length,
      doorDistanceTiles: maxD,
    };
    this._buildExitDoor();
  }

  _buildBossArena() {
    const half = this.arenaSize / 2;
    this._boundsHalfW = half;
    this._boundsHalfH = half;
    this._floorAabb = { minX: -half, maxX: half, minZ: -half, maxZ: half };

    const floorMat = new THREE.MeshStandardMaterial({ color: FLOOR_COLOR, roughness: 1, metalness: 0 });
    const wallMat = new THREE.MeshStandardMaterial({ color: WALL_COLOR, roughness: 0.9, metalness: 0 });
    const wallTopMat = new THREE.MeshStandardMaterial({ color: WALL_TOP_COLOR, roughness: 0.8, metalness: 0.08 });

    const floorGeo = new THREE.PlaneGeometry(this.arenaSize, this.arenaSize);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    const wallT = this.wallThickness;
    const wallEWGeo = new THREE.BoxGeometry(this.arenaSize + wallT, WALL_H, wallT);
    const wallNSGeo = new THREE.BoxGeometry(wallT, WALL_H, this.arenaSize + wallT);
    const topCapEWGeo = new THREE.BoxGeometry(this.arenaSize + wallT, 0.14, wallT);
    const topCapNSGeo = new THREE.BoxGeometry(wallT, 0.14, this.arenaSize + wallT);

    const addWall = (geo, capGeo, x, z) => {
      const wall = new THREE.Mesh(geo, wallMat);
      wall.position.set(x, WALL_H / 2, z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);
      const cap = new THREE.Mesh(capGeo, wallTopMat);
      cap.position.set(x, WALL_H + 0.07, z);
      this.group.add(cap);
    };

    addWall(wallEWGeo, topCapEWGeo, 0, -half - wallT / 2);
    addWall(wallEWGeo, topCapEWGeo, 0, half + wallT / 2);
    addWall(wallNSGeo, topCapNSGeo, -half - wallT / 2, 0);
    addWall(wallNSGeo, topCapNSGeo, half + wallT / 2, 0);

    const pushWall = (minX, maxX, minZ, maxZ) => {
      const wall = { minX, maxX, minZ, maxZ };
      this.walls.push(wall);
      this._wallBoxes.push(wall);
    };
    pushWall(-half - wallT, half + wallT, -half - wallT, -half);
    pushWall(-half - wallT, half + wallT, half, half + wallT);
    pushWall(-half - wallT, -half, -half, half);
    pushWall(half, half + wallT, -half, half);

    const step = CELL_SIZE;
    for (let z = -half + step / 2; z <= half - step / 2; z += step) {
      for (let x = -half + step / 2; x <= half - step / 2; x += step) {
        this._walkableCells.push({ cx: 0, cy: 0, x, z });
      }
    }

    this.doorA = { x: 0, z: half - 2.5 };
    this.doorB = { x: 0, z: -half + 2.5 };
    this.playerSpawn = { ...this.doorA };
    this.bossSpawn = { x: 0, z: 0 };
    this.enemySpawns = [
      { x: -half * 0.45, z: -half * 0.25 },
      { x: half * 0.45, z: -half * 0.25 },
      { x: -half * 0.38, z: half * 0.2 },
      { x: half * 0.38, z: half * 0.2 },
    ];
    this._levelStats = {
      roomCount: 1,
      enemyCount: this.enemySpawns.length,
      doorDistanceTiles: Math.round((this.arenaSize - 5) / CELL_SIZE),
    };
    this._buildExitDoor();
  }

  _isWalkableWorld(x, z) {
    const { cx, cy } = worldToCell(x, z);
    return inBounds(cx, cy) && this._walkable.has(keyOf(cx, cy));
  }

  isWalkableSpawn(x, z, radius = 0) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const r = Math.max(0, radius || 0);
    if (r <= 0.01) return this._isWalkableWorld(x, z);
    if (!this._isWalkableWorld(x, z)) return false;
    const dirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [0.707, 0.707], [-0.707, 0.707], [0.707, -0.707], [-0.707, -0.707],
    ];
    for (const [dx, dz] of dirs) {
      if (!this._isWalkableWorld(x + dx * r, z + dz * r)) return false;
    }
    return true;
  }

  _pickBestSpawnForZone(zone, opts = {}) {
    const clearRadius = opts.clearRadius ?? 1.2;
    const edgeSide = opts.edgeSide || 'top';
    const minDistFromPlayer = opts.minDistFromPlayer ?? 0;
    const filter = (cell) => {
      const { x, z } = cell;
      if (minDistFromPlayer > 0) {
        const d = Math.hypot(x - this.playerSpawn.x, z - this.playerSpawn.z);
        if (d < minDistFromPlayer) return false;
      }
      if (zone === 'near') return z >= 2 * CELL_SIZE && z <= this._boundsHalfH - 2 * CELL_SIZE;
      if (zone === 'far') return z >= -this._boundsHalfH + 2 * CELL_SIZE && z <= -2 * CELL_SIZE;
      if (zone === 'center') return Math.abs(x) <= 5 * CELL_SIZE && Math.abs(z) <= 5 * CELL_SIZE;
      if (zone === 'diagonal') {
        if (!(z <= -this._boundsHalfH + 8 * CELL_SIZE && Math.abs(Math.abs(x) - (this._boundsHalfW - 8 * CELL_SIZE)) <= 4 * CELL_SIZE)) return false;
        if (edgeSide === 'left') return x < 0;
        if (edgeSide === 'right') return x > 0;
        return true;
      }
      if (zone === 'edge') {
        if (edgeSide === 'left') return x <= -this._boundsHalfW + 3 * CELL_SIZE;
        if (edgeSide === 'right') return x >= this._boundsHalfW - 3 * CELL_SIZE;
        if (edgeSide === 'bottom') return z >= this._boundsHalfH - 3 * CELL_SIZE;
        return z <= -this._boundsHalfH + 3 * CELL_SIZE;
      }
      return true;
    };
    const candidates = this._walkableCells.filter(filter);
    if (candidates.length === 0) return null;

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[(i * 11) % candidates.length];
      if (this.isWalkableSpawn(c.x, c.z, clearRadius) && this._hasClearance(c.x, c.z, clearRadius)) {
        return { x: c.x, z: c.z };
      }
    }
    for (const c of candidates) {
      if (this.isWalkableSpawn(c.x, c.z, 0.2)) return { x: c.x, z: c.z };
    }
    return null;
  }

  _hasClearance(x, z, radius) {
    for (const w of this._wallBoxes) {
      const nx = Math.max(w.minX, Math.min(x, w.maxX));
      const nz = Math.max(w.minZ, Math.min(z, w.maxZ));
      const dx = x - nx;
      const dz = z - nz;
      if ((dx * dx + dz * dz) <= radius * radius) return false;
    }
    return true;
  }

  _buildEnemyAnchors() {
    const anchors = [];
    const zones = ['far', 'far', 'diagonal', 'edge', 'center', 'diagonal'];
    for (const zone of zones) {
      const edgeSide = zone === 'edge' ? 'top' : undefined;
      const p = this._pickBestSpawnForZone(zone, {
        edgeSide,
        clearRadius: 1.4,
        minDistFromPlayer: MIN_ENEMY_PLAYER_DIST,
      });
      if (!p) continue;
      if (anchors.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < 7)) continue;
      anchors.push(p);
    }
    if (anchors.length === 0 && this._walkableCells.length) {
      const c = this._walkableCells[Math.floor(this._walkableCells.length / 2)];
      anchors.push({ x: c.x, z: c.z });
    }
    return anchors;
  }

  _edgeWalkableCandidates(edgeSide) {
    return this._walkableCells.filter(({ x, z }) => {
      if (edgeSide === 'bottom') return z >= this._boundsHalfH - 3 * CELL_SIZE;
      if (edgeSide === 'top') return z <= -this._boundsHalfH + 3 * CELL_SIZE;
      if (edgeSide === 'left') return x <= -this._boundsHalfW + 3 * CELL_SIZE;
      if (edgeSide === 'right') return x >= this._boundsHalfW - 3 * CELL_SIZE;
      return false;
    });
  }

  _fallbackDoorAnchor(edgeSide) {
    if (!this._walkableCells.length) return { x: 0, z: 0 };
    const axisScore = (p) => {
      if (edgeSide === 'bottom') return p.z;
      if (edgeSide === 'top') return -p.z;
      if (edgeSide === 'left') return -p.x;
      if (edgeSide === 'right') return p.x;
      return 0;
    };
    let best = null;
    let bestScore = -Infinity;
    for (const p of this._walkableCells) {
      if (!this._hasClearance(p.x, p.z, 0.8)) continue;
      const score = axisScore(p) - Math.abs(p.x) * 0.04;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (!best) {
      const mid = this._walkableCells[Math.floor(this._walkableCells.length / 2)];
      return { x: mid.x, z: mid.z };
    }
    return { x: best.x, z: best.z };
  }

  _resolveDoorAnchors() {
    const bottom = this._edgeWalkableCandidates('bottom');
    const top = this._edgeWalkableCandidates('top');
    const fallbackA = this._pickBestSpawnForZone('edge', { edgeSide: 'bottom', clearRadius: 0.8 })
      || this._fallbackDoorAnchor('bottom');
    const fallbackB = this._pickBestSpawnForZone('edge', { edgeSide: 'top', clearRadius: 0.8 })
      || this._fallbackDoorAnchor('top');
    if (!bottom.length || !top.length) {
      this.doorA = fallbackA;
      this.doorB = fallbackB;
      return;
    }

    const targetX = (this._rng() * 2 - 1) * (this._boundsHalfW * 0.45);
    let doorA = bottom[0];
    let bestAX = Infinity;
    for (const c of bottom) {
      if (!this._hasClearance(c.x, c.z, 0.8)) continue;
      const dx = Math.abs(c.x - targetX);
      if (dx < bestAX) { bestAX = dx; doorA = c; }
    }

    let doorB = top[0];
    let bestScore = -Infinity;
    for (const c of top) {
      if (!this._hasClearance(c.x, c.z, 0.8)) continue;
      const dist = Math.hypot(c.x - doorA.x, c.z - doorA.z);
      const oppositeXBias = Math.abs((c.x + doorA.x) / Math.max(1, this._boundsHalfW));
      const score = dist - oppositeXBias * 2;
      if (score > bestScore) { bestScore = score; doorB = c; }
    }

    if (Math.hypot(doorB.x - doorA.x, doorB.z - doorA.z) < MIN_DOOR_SEPARATION) {
      doorB = fallbackB;
    }

    this.doorA = { x: doorA.x, z: doorA.z };
    this.doorB = { x: doorB.x, z: doorB.z };
  }

  _buildExitDoor() {
    const p = this.doorB || this._fallbackDoorAnchor('top');
    const geo = new THREE.BoxGeometry(1.1 * CELL_SIZE, 2.2, 0.4 * CELL_SIZE);
    const mat = new THREE.MeshStandardMaterial({
      color: DOOR_COLOR_LOCKED,
      emissive: DOOR_COLOR_LOCKED,
      emissiveIntensity: 0.5,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.x, 1.1, p.z);
    mesh.castShadow = true;
    this.group.add(mesh);
    this.door = { x: p.x, z: p.z, mesh, material: mat, blockerWall: null };
    this.door.blockerWall = {
      minX: p.x - this.doorBlockerHalfWidth,
      maxX: p.x + this.doorBlockerHalfWidth,
      minZ: p.z - this.doorBlockerHalfDepth,
      maxZ: p.z + this.doorBlockerHalfDepth,
    };
    this.walls.push(this.door.blockerWall);
  }

  resolveEncounterSpawn(strategy, options = {}) {
    const minClearRadius = Math.max(1.2, options.minClearRadius || 1.2);
    if (strategy === 'diagonal') {
      this._diagToggle = !this._diagToggle;
      const edgeSide = this._diagToggle ? 'right' : 'left';
      const pos = this._pickBestSpawnForZone('diagonal', {
        edgeSide,
        clearRadius: minClearRadius,
        minDistFromPlayer: MIN_ENEMY_PLAYER_DIST,
      });
      if (pos) return pos;
    }
    if (strategy === 'edge') {
      const pos = this._pickBestSpawnForZone('edge', {
        edgeSide: options.edgeSide || 'top',
        clearRadius: minClearRadius,
        minDistFromPlayer: MIN_ENEMY_PLAYER_DIST,
      });
      if (pos) return pos;
    }
    if (strategy === 'near') {
      const pos = this._pickBestSpawnForZone('far', {
        clearRadius: minClearRadius,
        minDistFromPlayer: MIN_ENEMY_PLAYER_DIST,
      }) || this._pickBestSpawnForZone('center', {
        clearRadius: Math.max(2, minClearRadius),
        minDistFromPlayer: MIN_ENEMY_PLAYER_DIST,
      });
      if (pos) return pos;
    }
    if (strategy === 'center' || strategy === 'far') {
      const pos = this._pickBestSpawnForZone(strategy, {
        clearRadius: strategy === 'center' ? Math.max(2.6, minClearRadius) : minClearRadius,
        minDistFromPlayer: MIN_ENEMY_PLAYER_DIST,
      });
      if (pos) return pos;
    }
    return this._pickBestSpawnForZone('far', {
      clearRadius: minClearRadius,
      minDistFromPlayer: MIN_ENEMY_PLAYER_DIST,
    }) || this._pickBestSpawnForZone('edge', { edgeSide: 'top', clearRadius: minClearRadius }) || this.playerSpawn;
  }

  unlockDoor() {
    if (!this.door || this.doorOpen) return;
    this.doorOpen = true;
    this.door.material.color.setHex(DOOR_COLOR_OPEN);
    this.door.material.emissive.setHex(DOOR_COLOR_OPEN);
    this.door.mesh.position.y = 3.5;
    const idx = this.walls.indexOf(this.door.blockerWall);
    if (idx !== -1) this.walls.splice(idx, 1);
  }

  playerAtDoor(px, pz) {
    if (!this.door || !this.doorOpen) return false;
    return Math.hypot(px - this.door.x, pz - this.door.z) <= 1.6 * CELL_SIZE;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((c) => {
      c.geometry?.dispose?.();
    });
  }
}

