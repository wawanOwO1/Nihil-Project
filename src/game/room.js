import * as THREE from 'three';
import { CELL_SIZE, ROOM_COLS, ROOM_ROWS } from './rooms/templates.js';

// Builds a single room's geometry + wall colliders + spawn points from a template.
// The room is centered on origin. Coordinates: world XZ, +X right, +Z down on the screen.

const FLOOR_COLOR = 0x141a24;
const WALL_COLOR = 0x2a3142;
const WALL_TOP_COLOR = 0x4a5a76;
const DOOR_COLOR_LOCKED = 0xff4060;
const DOOR_COLOR_OPEN = 0x8afff0;

// Cyberpunk neon palette used for per-room accent point lights.
const NEON_PALETTE = [
  0x00e6ff, // cyan
  0xff2aa4, // hot magenta
  0x2aff80, // acid green
  0xff5a2a, // warm orange-red
  0xc04aff, // violet
  0xffd23a, // amber
];

export class Room {
  constructor({ scene, template, propTemplates = [] }) {
    this.scene = scene;
    this.template = template;
    this.group = new THREE.Group();
    this.walls = []; // {minX,minZ,maxX,maxZ}
    this.enemySpawns = [];
    this.propAnchors = [];
    this.playerSpawn = { x: 0, z: 0 };
    this.bossSpawn = null;
    this.door = null;
    this.doorOpen = false;

    this._build(propTemplates);
    scene.add(this.group);
  }

  _cellToWorld(col, row) {
    const x = (col - (ROOM_COLS - 1) / 2) * CELL_SIZE;
    const z = (row - (ROOM_ROWS - 1) / 2) * CELL_SIZE;
    return { x, z };
  }

  _build(propTemplates) {
    const floorSize = Math.max(ROOM_COLS, ROOM_ROWS) * CELL_SIZE;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorSize, floorSize),
      new THREE.MeshStandardMaterial({ color: FLOOR_COLOR, roughness: 1, metalness: 0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // Grid pattern
    const grid = new THREE.GridHelper(floorSize, Math.max(ROOM_COLS, ROOM_ROWS), 0x1f2a3c, 0x1a2230);
    grid.position.y = 0.01;
    this.group.add(grid);

    const wallMat = new THREE.MeshStandardMaterial({ color: WALL_COLOR, roughness: 0.9, metalness: 0 });
    const wallTopMat = new THREE.MeshStandardMaterial({
      color: WALL_TOP_COLOR,
      roughness: 0.8,
      metalness: 0.08,
    });
    const wallH = 2.5;

    // Build walls by runs of consecutive W cells in each row for mesh efficiency
    for (let r = 0; r < ROOM_ROWS; r++) {
      const rowStr = this.template[r];
      let run = 0;
      for (let c = 0; c <= ROOM_COLS; c++) {
        const ch = c < ROOM_COLS ? rowStr[c] : null;
        if (ch === 'W') {
          run++;
        } else {
          if (run > 0) {
            const startC = c - run;
            const { x: x0 } = this._cellToWorld(startC, r);
            const { x: x1 } = this._cellToWorld(c - 1, r);
            const width = (x1 - x0) + CELL_SIZE;
            const cx = (x0 + x1) / 2;
            const { z } = this._cellToWorld(startC, r);
            const geo = new THREE.BoxGeometry(width, wallH, CELL_SIZE);
            const mesh = new THREE.Mesh(geo, wallMat);
            mesh.position.set(cx, wallH / 2, z);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            this.group.add(mesh);
            // Top cap (slightly brighter)
            const top = new THREE.Mesh(new THREE.BoxGeometry(width, 0.15, CELL_SIZE), wallTopMat);
            top.position.set(cx, wallH + 0.075, z);
            this.group.add(top);
            this.walls.push({
              minX: cx - width / 2,
              maxX: cx + width / 2,
              minZ: z - CELL_SIZE / 2,
              maxZ: z + CELL_SIZE / 2,
            });
          }
          run = 0;
        }
        if (c < ROOM_COLS) {
          const cell = rowStr[c];
          if (cell === 'S') this.playerSpawn = this._cellToWorld(c, r);
          else if (cell === 'E') this.enemySpawns.push(this._cellToWorld(c, r));
          else if (cell === 'B') this.bossSpawn = this._cellToWorld(c, r);
          else if (cell === 'P') this.propAnchors.push(this._cellToWorld(c, r));
          else if (cell === 'D') this.door = { col: c, row: r, ...this._cellToWorld(c, r) };
        }
      }
    }

    if (this.door) this._buildDoor();
    this._buildProps(propTemplates);
    this._buildNeonLights();
  }

  _buildNeonLights() {
    // Mount neon accent lamps on the inner face of the four outer walls.
    // These point lights make each room readable beyond the player's
    // personal bubble and sell the cyberpunk mood.
    const halfX = (ROOM_COLS * CELL_SIZE) / 2;
    const halfZ = (ROOM_ROWS * CELL_SIZE) / 2;
    const innerX = halfX - CELL_SIZE * 0.75; // slightly inside the wall face
    const innerZ = halfZ - CELL_SIZE * 0.75;
    const lampY = 2.2;

    // Six anchors around the room perimeter (avoid the door columns at x≈0
    // on the top and bottom walls).
    const anchors = [
      { x: -innerX * 0.65, z: -innerZ, nx: 0, nz: 1 },   // top-left  (facing +Z)
      { x: innerX * 0.65,  z: -innerZ, nx: 0, nz: 1 },   // top-right
      { x: -innerX * 0.65, z: innerZ,  nx: 0, nz: -1 },  // bot-left  (facing -Z)
      { x: innerX * 0.65,  z: innerZ,  nx: 0, nz: -1 },  // bot-right
      { x: -innerX, z: 0,              nx: 1, nz: 0 },   // left mid  (facing +X)
      { x: innerX,  z: 0,              nx: -1, nz: 0 },  // right mid (facing -X)
    ];

    this.neonLights = [];
    const startHue = Math.floor(Math.random() * NEON_PALETTE.length);

    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const colorHex = NEON_PALETTE[(startHue + i) % NEON_PALETTE.length];

      // Actual light (no shadow for perf — six of these per room).
      const light = new THREE.PointLight(colorHex, 7.5, 11, 1.5);
      light.position.set(a.x, lampY, a.z);
      this.group.add(light);

      // Small emissive strip on the wall so the light has a visible source.
      const alongX = Math.abs(a.nx) < 0.5; // lamp runs along X on top/bottom walls
      const stripW = alongX ? 0.9 : 0.15;
      const stripD = alongX ? 0.15 : 0.9;
      const stripGeo = new THREE.BoxGeometry(stripW, 0.18, stripD);
      const stripMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 2.4,
        roughness: 0.4,
        metalness: 0.1,
      });
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(a.x, lampY, a.z);
      this.group.add(strip);

      // Faint glow halo underneath to fake bloom falloff on the floor tile
      // directly below each lamp. Cheap, very effective read at top-down.
      const haloGeo = new THREE.CircleGeometry(1.4, 20);
      const haloMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(a.x - a.nx * 0.4, 0.03, a.z - a.nz * 0.4);
      this.group.add(halo);

      this.neonLights.push({ light, strip, halo, color: colorHex });
    }
  }

  _buildDoor() {
    const geo = new THREE.BoxGeometry(CELL_SIZE * 1.05, 2.2, 0.4);
    const mat = new THREE.MeshStandardMaterial({
      color: DOOR_COLOR_LOCKED,
      emissive: DOOR_COLOR_LOCKED,
      emissiveIntensity: 0.5,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const onTopEdge = this.door.row === 0;
    const zOff = onTopEdge ? 0 : 0;
    mesh.position.set(this.door.x, 1.1, this.door.z + zOff);
    mesh.castShadow = true;
    this.group.add(mesh);
    this.door.mesh = mesh;
    this.door.material = mat;
    this.door.blockerWall = {
      minX: this.door.x - CELL_SIZE / 2,
      maxX: this.door.x + CELL_SIZE / 2,
      minZ: this.door.z - 0.3,
      maxZ: this.door.z + 0.3,
    };
    this.walls.push(this.door.blockerWall);
  }

  _buildProps(propTemplates) {
    if (!this.propAnchors.length) return;
    const hasTemplates = propTemplates && propTemplates.length > 0;
    for (const anchor of this.propAnchors) {
      if (hasTemplates) {
        // Pick a prop at random from the kitbash list
        const tpl = propTemplates[Math.floor(Math.random() * propTemplates.length)];
        const clone = tpl.clone ? tpl.clone(true) : tpl;
        clone.position.set(anchor.x, 0, anchor.z);
        clone.rotation.y = Math.floor(Math.random() * 4) * (Math.PI / 2);
        this.group.add(clone);
        const box = new THREE.Box3().setFromObject(clone);
        this.walls.push({
          minX: box.min.x, maxX: box.max.x,
          minZ: box.min.z, maxZ: box.max.z,
        });
      } else {
        // Procedural crate
        const h = 1.0 + Math.random() * 0.6;
        const w = 0.9 + Math.random() * 0.4;
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(w, h, w),
          new THREE.MeshStandardMaterial({
            color: 0x30384a,
            roughness: 0.9
          })
        );
        mesh.position.set(anchor.x, h / 2, anchor.z);
        mesh.rotation.y = Math.random() * Math.PI * 2;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.walls.push({
          minX: anchor.x - w / 2, maxX: anchor.x + w / 2,
          minZ: anchor.z - w / 2, maxZ: anchor.z + w / 2,
        });
      }
    }
  }

  unlockDoor() {
    if (!this.door || this.doorOpen) return;
    this.doorOpen = true;
    this.door.material.color.setHex(DOOR_COLOR_OPEN);
    this.door.material.emissive.setHex(DOOR_COLOR_OPEN);
    this.door.mesh.position.y = 3.5; // slide up
    // Remove blocker from walls
    const idx = this.walls.indexOf(this.door.blockerWall);
    if (idx !== -1) this.walls.splice(idx, 1);
  }

  playerAtDoor(px, pz) {
    if (!this.door || !this.doorOpen) return false;
    const dx = px - this.door.x;
    const dz = pz - this.door.z;
    return Math.abs(dx) < CELL_SIZE * 0.8 && Math.abs(dz) < CELL_SIZE * 0.8;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((c) => {
      if (c.geometry) c.geometry.dispose?.();
    });
  }
}
