import * as THREE from 'three';
import { Room } from './room.js';
import { Player } from './player.js';
import { Drone } from './enemies/drone.js';
import { Enforcer } from './enemies/enforcer.js';
import { Zealot } from './enemies/zealot.js';
import { Minmon } from './enemies/minmon.js';
import { Zilua } from './enemies/zilua.js';
import { Boss } from './enemies/boss.js';
import { FragmentManager } from './fragments.js';
import {
  createProjectilePool,
  configureProjectile,
} from './projectile.js';
import { circleVsAabb, circleVsCircle, segmentVsAabbs } from '../engine/collision.js';
import {
  SANDBOX_TEMPLATE,
  GRAYBOX_VARIANT_ORDER,
} from './rooms/templates.js';
import { HUD } from './hud.js';
import { FragmentDraftUI } from './ui/fragmentDraft.js';
import { makeRng } from '../engine/rng.js';
import { animateEnemyHitExplosion2D, animateHitFlash, animateRingFlash } from './ui/animator.js';
import { VARIANTS } from './metrics.js';
import { ENEMY_STATS } from '../data/enemies.data.js';
import { getWeaponById, pickRandomWeaponId, rarityColor, WEAPON_CATEGORY } from '../data/weapons.data.js';
import { SlashFxSystem, getMeleeSlashTuning } from './fx/slashFx.js';
import { SpawnManager } from '../engine/SpawnManager.js';
import { ProceduralRoom } from './proceduralRoom.js';

const TOTAL_ROOMS = 10;
const SANDBOX_TOTAL_ROOMS = 1;
const FRAGMENT_AFTER_ROOMS = [3, 6, 9]; // open draft after clearing these room indices
const BOSS_ROOMS = { 5: 1, 10: 2 }; // 1-indexed room -> boss phase
const FOG_OF_WAR_RADIUS = 15.0;
const FOG_OF_WAR_FEATHER = 6.0;
const FOG_OF_WAR_OUTER_RADIUS = 80;
const FOG_OF_WAR_OPACITY = 0.78;
const FOG_OF_WAR_ENABLED = false;

// Central game controller. Owns the scene objects and per-frame flow.
export class Game {
  constructor({ scene, cameraRig, audio, input, assets, hud, menuCtl, wallThicknessScale = 1 }) {
    this.scene = scene;
    this.cameraRig = cameraRig;
    this.audio = audio;
    this.input = input;
    this.assets = assets;
    this.hud = hud || new HUD();
    this.menuCtl = menuCtl;

    this.state = 'menu'; // menu | playing | paused | draft | gameover | victory
    this.runMode = 'run'; // run | sandbox
    this.totalRooms = TOTAL_ROOMS;
    this.roomIndex = 0; // 0-based
    this.rng = makeRng();
    this.fragments = new FragmentManager(this.rng);
    this.draftUI = new FragmentDraftUI();

    this.player = null;
    this.room = null;
    this.enemies = [];
    this.shards = []; // explosive shards from Fracture Core
    this.ammoPickups = [];
    this.weaponPickups = [];
    this.playerMines = [];
    this._pendingBurstShots = [];
    this.projectiles = createProjectilePool(scene, 256);
    this.slashFx = new SlashFxSystem(scene);
    this.timeScale = 1;
    this._timeScaleTimer = 0;

    // Props loaded from kitbash FBX
    this.kitbashProps = [];

    this._kitbashLoaded = false;
    this._playerFbx = null;
    this._boss01Fbx = null;
    this._boss02Fbx = null;
    this._assetOrchestrator = null;
    // Tracks which boss rooms have already had their FBX load triggered,
    // so we don't keep re-firing `ensureBossNN()` every frame.
    this._bossPreloadFired = { 1: false, 2: false };

    this._nextRoomPending = false;
    this._draftPending = false;
    this._hitFlashEl = null;
    this._hitFxTmpV = new THREE.Vector3();
    this._debugPanelEl = document.getElementById('debug-panel');
    this._sandboxInfiniteAmmoInput = document.getElementById('sandbox-infinite-ammo');
    if (this._sandboxInfiniteAmmoInput) {
      this._sandboxInfiniteAmmoInput.addEventListener('change', () => this._applySandboxInfiniteAmmo());
    }
    this._sandboxGodMode = false;
    this._outlineTargetEnemy = null;
    this._outlineRaycaster = new THREE.Raycaster();
    this._dropHoverRaycaster = new THREE.Raycaster();
    this._dropHoverMeta = new Map();
    this._slashFxDebug = {
      enabled: false,
      freezeFrame: false,
      forcedRow: null,
      forcedProgress: null,
      showAnchor: false,
      slowMoFx: 1,
      wireframeArc: false,
    };
    this._fogOfWar = this._createFogOfWarMesh();
    this._attachSlashFxDebugHandle();
    this._ensureHitFlash();
    this._spawnRoomClearedHandled = false;
    this._sessionSeed = 0;
    this._lastRoomSeed = 0;
    this.wallThicknessScale = Math.max(0.1, Number.isFinite(wallThicknessScale) ? wallThicknessScale : 1);
    this.spawnManager = this._createSpawnManager();
    this._attachSeedDebugHandle();
  }

  _createSpawnManager() {
    const manager = new SpawnManager(this.scene, {
      create: (type, position, options) => this._spawnFromSpawnManager(type, position, options),
    });
    manager.resolveSpawnPosition = (strategy, options, descriptor) => {
      const type = descriptor?.type || 'drone';
      const minClearRadius = this._radiusForEnemyType(type) + 0.45;
      return this.room?.resolveEncounterSpawn?.(strategy, { ...options, minClearRadius }) || null;
    };

    manager.onRoomCleared = () => this._handleRoomClearedFromSpawner();
    manager.onWaveStart = (waveIndex) => this._handleWaveStartFromSpawner(waveIndex);
    manager.onEnemySpawned = (enemy, type) => this._handleEnemySpawnedFromSpawner(enemy, type);
    return manager;
  }

  _withSpawnManagerAliveFlag(enemy) {
    if (!enemy) return enemy;
    if (!Object.getOwnPropertyDescriptor(enemy, 'isAlive')) {
      Object.defineProperty(enemy, 'isAlive', {
        configurable: true,
        enumerable: false,
        get: () => !!enemy.alive,
      });
    }
    return enemy;
  }

  _spawnFromSpawnManager(type, position, options = {}) {
    const { x = 0, z = 0 } = position || {};
    const radius = this._radiusForEnemyType(type);
    let spawnX = x;
    let spawnZ = z;
    if (this.room) {
      const clearAtRequested = this._isSpawnPointClear(spawnX, spawnZ, radius, {
        minPlayerDistance: this.runMode === 'run' ? 6 : 0,
      });
      if (!clearAtRequested) {
        const safe = this._findSafeSummonSpawn(type, spawnX, spawnZ, {
          attempts: 28,
          minRadius: 0.9,
          maxRadius: 7.5,
          minPlayerDistance: this.runMode === 'run' ? 6 : 0,
        });
        if (safe) {
          spawnX = safe.x;
          spawnZ = safe.z;
        }
      }
    }
    if (type === 'boss') {
      const phase = options.phase === 2 ? 2 : 1;
      const boss = new Boss({
        scene: this.scene,
        x: spawnX,
        z: spawnZ,
        audio: this.audio,
        fbx: phase === 2 ? this._boss02Fbx : this._boss01Fbx,
        phase,
      });
      this.enemies.push(boss);
      return this._withSpawnManagerAliveFlag(boss);
    }
    const enemy = this._addEnemyByType(type, spawnX, spawnZ);
    return this._withSpawnManagerAliveFlag(enemy);
  }

  _handleWaveStartFromSpawner(waveIndex) {
    if (this.runMode !== 'run') return;
    const roomNum = this.roomIndex + 1;
    const phase = BOSS_ROOMS[roomNum] || 0;
    if (phase) this.audio.playMusic(phase === 2 ? 'bossFinal' : 'bossMini');
    else this.audio.playMusic('combat');
    this.toast(`WAVE ${waveIndex + 1}`);
  }

  _handleEnemySpawnedFromSpawner(enemy, _type) {
    if (!enemy?.group?.position) return;
    this._flashCircle(enemy.group.position.x, enemy.group.position.z, 1.1);
  }

  _handleRoomClearedFromSpawner() {
    if (this.runMode !== 'run' || !this.room || this._spawnRoomClearedHandled) return;
    this._spawnRoomClearedHandled = true;
    this.room.unlockDoor();
    this.audio.play('roomCleared');
    this.audio.play('doorOpen');
    if (this.roomIndex + 1 === this.totalRooms) {
      this._scheduleVictory();
      return;
    }
    this.toast('ROOM CLEARED');
  }

  _createFogOfWarMesh() {
    const geo = new THREE.CircleGeometry(FOG_OF_WAR_OUTER_RADIUS, 96);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uInnerRadius: { value: FOG_OF_WAR_RADIUS },
        uOuterRadius: { value: FOG_OF_WAR_RADIUS + FOG_OF_WAR_FEATHER },
        uMaxOpacity: { value: FOG_OF_WAR_OPACITY },
      },
      vertexShader: `
        varying vec2 vLocal;
        void main() {
          vLocal = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uInnerRadius;
        uniform float uOuterRadius;
        uniform float uMaxOpacity;
        varying vec2 vLocal;

        void main() {
          float dist = length(vLocal);
          float alpha = smoothstep(uInnerRadius, uOuterRadius, dist) * uMaxOpacity;
          gl_FragColor = vec4(vec3(0.0), alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, 2.8, 0);
    mesh.renderOrder = 999;
    mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }

  _isBossRoomActive() {
    if (this.runMode !== 'run') return false;
    const roomNum = this.roomIndex + 1;
    return !!BOSS_ROOMS[roomNum];
  }

  _updateFogOfWar() {
    if (!this._fogOfWar) return;
    if (!FOG_OF_WAR_ENABLED) {
      this._fogOfWar.visible = false;
      return;
    }
    const enabled = this.state === 'playing'
      && this.player?.alive
      && this.runMode === 'run'
      && !this._isBossRoomActive();
    this._fogOfWar.visible = !!enabled;
    if (!enabled) return;
    this._fogOfWar.position.set(this.player.x, 2.8, this.player.z);
  }

  _attachSlashFxDebugHandle() {
    if (typeof window === 'undefined') return;
    window.__slashFxDebug = this._slashFxDebug;
  }

  _attachSeedDebugHandle() {
    if (typeof window === 'undefined') return;
    window.__seedDebug = {
      get: () => ({
        runMode: this.runMode,
        state: this.state,
        roomIndex: this.roomIndex,
        roomNumber: this.roomIndex + 1,
        sessionSeed: this._sessionSeed >>> 0,
        activeRoomSeed: this._lastRoomSeed >>> 0,
        roomDebug: this.room?.getDebugInfo?.() || null,
      }),
      restartRunWithSeed: (seed) => this.startRun(Number(seed) >>> 0),
      restartSandboxWithSeed: (seed) => this.startSandbox(Number(seed) >>> 0),
    };
  }

  _roomSeedFor(roomNum) {
    return ((this._sessionSeed ^ ((roomNum * 2654435761) >>> 0)) >>> 0);
  }

  _syncSlashFxDebug() {
    this.slashFx.setDebugConfig(this._slashFxDebug);
  }

  _ensureHitFlash() {
    this._hitFlashEl = document.createElement('div');
    this._hitFlashEl.className = 'hit-flash';
    document.getElementById('app').appendChild(this._hitFlashEl);
  }

  // Partial-safe: only keys explicitly present on the argument are updated.
  // Pass `null` to clear an asset, omit a key to leave it untouched.
  setAssets(patch = {}) {
    if ('playerFbx' in patch) this._playerFbx = patch.playerFbx || null;
    if ('boss01Fbx' in patch) this._boss01Fbx = patch.boss01Fbx || null;
    if ('boss02Fbx' in patch) this._boss02Fbx = patch.boss02Fbx || null;
    const kitbashFbx = 'kitbashFbx' in patch ? patch.kitbashFbx : undefined;
    // Extract a few prop meshes from kitbash
    if (kitbashFbx) {
      const props = [];
      kitbashFbx.traverse((c) => {
        if (c.isMesh && c.geometry && (!c.parent || c.parent.type !== 'Bone')) {
          // Clone each mesh as a self-contained prop
          const m = c.clone();
          // Reset transform so anchor placement is predictable
          m.position.set(0, 0, 0);
          m.rotation.set(0, 0, 0);
          m.scale.set(1, 1, 1);
          // Ensure sensible size: aim for ~1.2m height
          const box = new THREE.Box3().setFromObject(m);
          const size = new THREE.Vector3(); box.getSize(size);
          if (size.y > 0.01) {
            const s = 1.2 / size.y;
            m.scale.setScalar(s);
          }
          // Recentre on floor
          const box2 = new THREE.Box3().setFromObject(m);
          m.position.y -= box2.min.y;
          m.castShadow = true;
          m.receiveShadow = true;
          props.push(m);
        }
      });
      // Cap at 10 distinct props
      this.kitbashProps = props.slice(0, 10);
      this._kitbashLoaded = this.kitbashProps.length > 0;
    }
  }

  setAssetOrchestrator(orchestrator) {
    this._assetOrchestrator = orchestrator || null;
  }

  // Fire-and-forget: kick off a background load for the requested boss phase.
  // Silently no-op if the orchestrator isn't wired or the phase is unknown.
  _triggerBossPreload(phase) {
    if (!this._assetOrchestrator) return;
    if (this._bossPreloadFired[phase]) return;
    this._bossPreloadFired[phase] = true;
    const p = phase === 2
      ? this._assetOrchestrator.ensureBoss02?.()
      : this._assetOrchestrator.ensureBoss01?.();
    Promise.resolve(p).catch(() => {});
  }

  startRun(seed = Date.now() >>> 0) {
    this.runMode = 'run';
    this.totalRooms = TOTAL_ROOMS;
    this._startSession(seed);
  }

  startSandbox(seed = Date.now() >>> 0) {
    this.runMode = 'sandbox';
    this.totalRooms = SANDBOX_TOTAL_ROOMS;
    this._startSession(seed);
    this._setSandboxDebugPanelVisible(true);
    this.toast('SANDBOX READY - PRESS 1-7 TO SPAWN');
  }

  _startSession(seed) {
    this._sessionSeed = Number(seed) >>> 0;
    this._lastRoomSeed = 0;
    this.rng = makeRng(seed);
    this.fragments = new FragmentManager(this.rng);
    this.roomIndex = 0;
    this.state = 'playing';
    this.spawnManager?.stop();
    this._sandboxGodMode = false;
    this._clearEnemiesAndProjectiles();
    this._clearShards();
    this._clearAmmoPickups();
    this._clearWeaponPickups();
    this._clearPlayerMines();
    if (this.room) { this.room.dispose(); this.room = null; }
    // Reset boss preload guards per run so re-starting fires ensure() again
    // if the previous attempt failed.
    this._bossPreloadFired = { 1: false, 2: false };

    if (!this.player) {
      this.player = new Player({ scene: this.scene, fbx: this._playerFbx, audio: this.audio });
    } else {
      this.player.reset();
    }

    this._buildCurrentRoom();
    this.hud.show();
    this.hud.setFragments([]);
    this._setSandboxDebugPanelVisible(this.runMode === 'sandbox');
    this._applySandboxInfiniteAmmo();
    this.audio.playMusic('combat', { fadeInMs: 0, fadeOutPreviousMs: 0 });
  }

  _applySandboxInfiniteAmmo() {
    if (!this.player) return;
    const on = this.runMode === 'sandbox' && (this._sandboxInfiniteAmmoInput?.checked ?? false);
    this.player.setInfiniteAmmo(on);
  }

  isPlayerHiddenFromEnemies() {
    return this.runMode === 'sandbox' && this._sandboxGodMode;
  }

  _setSandboxGodMode(on) {
    this._sandboxGodMode = !!on;
    if (!this.player) return;
    this.player.setDebugHidden(this._sandboxGodMode);
    this.player.invuln = this._sandboxGodMode ? Number.POSITIVE_INFINITY : 0;
    this.toast(this._sandboxGodMode ? 'GOD MODE ON - INVISIBLE TO ENEMIES' : 'GOD MODE OFF');
  }

  _clearEnemiesAndProjectiles() {
    this._outlineTargetEnemy = null;
    for (const e of this.enemies) e.dispose();
    this.enemies.length = 0;
    this._pendingBurstShots.length = 0;
    this.projectiles.forEach((p) => { p.mesh.visible = false; p.alive = false; });
    this.projectiles.clear();
    this.slashFx.clear();
  }

  _selectOutlineTargetEnemy() {
    if (!this.player?.alive) return null;
    const mouse = this.input?.mouse;
    if (!mouse) return null;
    const cam = this.cameraRig?.camera;
    if (!cam) return null;

    const roots = [];
    for (const e of this.enemies) {
      if (e?.alive && e.group) roots.push(e.group);
    }
    if (roots.length === 0) return null;

    this._outlineRaycaster.setFromCamera({ x: mouse.ndcX, y: mouse.ndcY }, cam);
    const hits = this._outlineRaycaster.intersectObjects(roots, true);
    for (const h of hits) {
      if (!h?.object || h.object.userData?.isTargetOutline) continue;
      let node = h.object;
      while (node) {
        const enemy = node.userData?.enemyRef;
        if (enemy?.alive) return { enemy, emphasis: 1 };
        node = node.parent;
      }
    }

    return { enemy: null, emphasis: 0 };
  }

  _updateEnemyTargetOutlines() {
    const pick = this._selectOutlineTargetEnemy();
    const target = pick?.enemy || null;
    const emphasis = pick?.emphasis || 0;
    if (this._outlineTargetEnemy && this._outlineTargetEnemy !== target) {
      this._outlineTargetEnemy.setTargetOutlineActive(false, 0);
    }
    if (target) target.setTargetOutlineActive(true, emphasis);
    this._outlineTargetEnemy = target;
  }

  _clearShards() {
    for (const s of this.shards) {
      this._dropHoverMeta.delete(s.mesh);
      this.scene.remove(s.mesh);
    }
    this.shards.length = 0;
  }

  _clearAmmoPickups() {
    for (const p of this.ammoPickups) {
      this._dropHoverMeta.delete(p.mesh);
      this.scene.remove(p.mesh);
    }
    this.ammoPickups.length = 0;
  }

  _clearWeaponPickups() {
    for (const p of this.weaponPickups) {
      this._dropHoverMeta.delete(p.mesh);
      this.scene.remove(p.mesh);
    }
    this.weaponPickups.length = 0;
  }

  _clearPlayerMines() {
    for (const mine of this.playerMines) this.scene.remove(mine.mesh);
    this.playerMines.length = 0;
  }

  spawnMeleeSlashFx({ weapon, hand = 'right', player, aimX, aimZ, when = 0.2 } = {}) {
    if (!weapon || weapon.category !== WEAPON_CATEGORY.MELEE) return;
    if (!player?.alive) return;
    const tuning = getMeleeSlashTuning(weapon.id);
    const row = tuning?.row;
    this.slashFx.spawnMeleeSlash({
      weaponId: weapon.id,
      hand,
      player,
      aimX,
      aimZ,
      row,
      when,
    });
  }

  _buildCurrentRoom() {
    const roomNum = this.roomIndex + 1;
    this._spawnRoomClearedHandled = false;
    let variantId = null;
    if (this.runMode === 'sandbox') {
      this._lastRoomSeed = 0;
      this.room = new Room({
        scene: this.scene,
        template: SANDBOX_TEMPLATE,
        propTemplates: this.kitbashProps,
      });
    } else {
      variantId = this._variantForRoom(roomNum);
      const roomSeed = this._roomSeedFor(roomNum);
      const isBossRoom = roomNum === 5 || roomNum === 10;
      this._lastRoomSeed = roomSeed;
      this.room = new ProceduralRoom({
        scene: this.scene,
        seed: roomSeed,
        wallThicknessScale: this.wallThicknessScale,
        layoutType: isBossRoom ? 'bossArena' : 'maze',
        arenaSize: 56,
      });
      const roomDebug = this.room.getDebugInfo?.();
      console.info('[seed-debug] procedural room built', {
        roomNum,
        sessionSeed: this._sessionSeed >>> 0,
        roomSeed,
        doorA: roomDebug?.doorA || null,
        doorB: roomDebug?.doorB || null,
      });
    }
    this.currentRoomVariant = variantId;
    // Proactively prefetch upcoming bosses so FBX is (likely) ready on entry.
    if (this.runMode === 'run') {
      if (roomNum >= 3 && roomNum <= 5) this._triggerBossPreload(1);
      if (roomNum >= 8 && roomNum <= 10) this._triggerBossPreload(2);
    }

    this.player.x = this.room.playerSpawn.x;
    this.player.z = this.room.playerSpawn.z;
    this.player.group.position.set(this.player.x, 0, this.player.z);
    if (this.roomIndex === 0) this.player.onLevelStart();
    this.cameraRig.setFollow(this.player.x, this.player.z);
    if (this.runMode === 'sandbox') {
      this.room.unlockDoor();
    } else {
      this.spawnManager?.loadRoom(roomNum);
      this._spawnRoomWeaponPickup(roomNum);
    }
    this.hud.showStageIntro(roomNum);
    if (variantId) this.toast(`BLOCKOUT ${variantId}: ${VARIANTS[variantId].role.toUpperCase()}`);
    this.hud.update(this.player, this.roomIndex, this.totalRooms);
  }

  _variantForRoom(roomNum) {
    // Boss rooms (5 and 10) have dedicated arenas and skip graybox variants.
    if (roomNum === 5 || roomNum === 10) return null;
    // Convert absolute room number to non-boss room ordinal:
    // 1,2,3,4,6,7,8,9 -> 1..8
    const nonBossOrdinal = roomNum < 5 ? roomNum : roomNum - 1;
    return GRAYBOX_VARIANT_ORDER[(nonBossOrdinal - 1) % GRAYBOX_VARIANT_ORDER.length];
  }

  _spawnAmmoPickup(x, z, amount = 6) {
    const geo = new THREE.BoxGeometry(0.45, 0.28, 0.28);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffcf66,
      emissive: 0xffa533,
      emissiveIntensity: 0.5,
      roughness: 0.45,
      metalness: 0.2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.28, z);
    mesh.castShadow = true;
    mesh.userData.dropType = 'ammo';
    this.scene.add(mesh);
    this._dropHoverMeta.set(mesh, { name: 'AMMO', meta: 'AMMO PACK', hint: 'Move to collect' });
    this.ammoPickups.push({ mesh, x, z, amount, t: Math.random() * Math.PI * 2, radius: 0.5 });
  }

  _spawnWeaponPickup(x, z, weaponId) {
    const weapon = getWeaponById(weaponId);
    if (!weapon) return;
    const color = parseInt(rarityColor(weapon.rarity).slice(1), 16);
    const geo = new THREE.OctahedronGeometry(0.38, 0);
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.45,
      roughness: 0.32,
      metalness: 0.18,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.42, z);
    mesh.castShadow = true;
    mesh.userData.dropType = 'weapon';
    this.scene.add(mesh);
    this._dropHoverMeta.set(mesh, {
      name: weapon.name.toUpperCase(),
      meta: `${weapon.rarity.toUpperCase()} ${weapon.category.toUpperCase()}`,
      hint: 'E/F to equip',
      rarity: weapon.rarity,
    });
    this.weaponPickups.push({
      mesh,
      x,
      z,
      radius: 0.68,
      t: this.rng() * Math.PI * 2,
      weaponId: weapon.id,
      weaponName: weapon.name,
      rarity: weapon.rarity,
    });
  }

  _spawnRoomWeaponPickup(roomNum) {
    if (this.runMode !== 'run') return;
    const anchors = (this.room?.enemySpawns || []).slice();
    if (anchors.length === 0) return;
    const idx = Math.floor(this.rng() * anchors.length);
    const anchor = anchors[idx];
    const allowLegendary = roomNum >= 4;
    const weaponId = pickRandomWeaponId(this.rng, { allowLegendary });
    if (!weaponId) return;
    this._spawnWeaponPickup(anchor.x, anchor.z, weaponId);
  }

  _radiusForEnemyType(type) {
    return ENEMY_STATS[type]?.radius ?? 0.6;
  }

  _isSpawnPointClear(x, z, radius, { minPlayerDistance = 0, ignoreEnemy = null } = {}) {
    if (typeof this.room?.isWalkableSpawn === 'function' && !this.room.isWalkableSpawn(x, z, radius)) {
      return false;
    }

    for (const wall of this.room.walls) {
      if (circleVsAabb(x, z, radius, wall.minX, wall.minZ, wall.maxX, wall.maxZ)) return false;
    }

    const player = this.player;
    if (player?.alive && minPlayerDistance > 0) {
      const d = Math.hypot(player.x - x, player.z - z);
      if (d < player.radius + radius + minPlayerDistance) return false;
    }

    for (const e of this.enemies) {
      if (!e?.alive || e === ignoreEnemy) continue;
      if (circleVsCircle(x, z, radius, e.x, e.z, e.radius + 0.06)) return false;
    }

    return true;
  }

  _findSafeSummonSpawn(type, originX, originZ, opts = {}) {
    if (!this.room) return null;
    const {
      attempts = 14,
      minRadius = 1.1,
      maxRadius = 3,
      minPlayerDistance = 3,
      ignoreEnemy = null,
    } = opts;
    const radius = this._radiusForEnemyType(type);

    for (let i = 0; i < attempts; i++) {
      const angle = this.rng() * Math.PI * 2;
      const dist = minRadius + this.rng() * Math.max(0.1, maxRadius - minRadius);
      const x = originX + Math.cos(angle) * dist;
      const z = originZ + Math.sin(angle) * dist;
      if (this._isSpawnPointClear(x, z, radius, { minPlayerDistance, ignoreEnemy })) {
        return { x, z };
      }
    }

    const anchors = this.room.enemySpawns || [];
    for (const anchor of anchors) {
      if (this._isSpawnPointClear(anchor.x, anchor.z, radius, { minPlayerDistance, ignoreEnemy })) {
        return { x: anchor.x, z: anchor.z };
      }
    }

    return null;
  }

  _spawnEnemiesForRoom(roomNum, variantId = null) {
    const phase = BOSS_ROOMS[roomNum];
    if (phase) {
      const spawn = this.room.bossSpawn || this.room.enemySpawns[0] || { x: 0, z: -4 };
      const boss = new Boss({
        scene: this.scene, x: spawn.x, z: spawn.z,
        audio: this.audio, fbx: phase === 2 ? this._boss02Fbx : this._boss01Fbx, phase,
      });
      this.enemies.push(boss);
      this.audio.playMusic(phase === 2 ? 'bossFinal' : 'bossMini');
      const visualLabel = boss.usingFbxVisual ? 'FBX' : 'PROC';
      const label = phase === 1 ? `MINI-BOSS (${visualLabel})` : `FINAL BOSS (${visualLabel})`;
      this.toast(label);
      return;
    }

    this.audio.playMusic('combat');

    // Build spawn composition based on roomNum (1-10 excluding 5,10)
    const comp = this._composeSpawn(roomNum, variantId);
    const minSpawnDistance = 7.5;
    const playerSpawn = this.room.playerSpawn || { x: this.player.x, z: this.player.z };
    let anchors = this.room.enemySpawns.slice();
    // Shuffle anchors
    for (let i = anchors.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [anchors[i], anchors[j]] = [anchors[j], anchors[i]];
    }

    const farAnchors = anchors.filter((a) => {
      const dx = a.x - playerSpawn.x;
      const dz = a.z - playerSpawn.z;
      return (dx * dx + dz * dz) >= (minSpawnDistance * minSpawnDistance);
    });
    if (farAnchors.length > 0) {
      const nearAnchors = anchors.filter((a) => !farAnchors.includes(a));
      anchors = farAnchors.concat(nearAnchors);
    } else {
      anchors.sort((a, b) => {
        const adx = a.x - playerSpawn.x;
        const adz = a.z - playerSpawn.z;
        const bdx = b.x - playerSpawn.x;
        const bdz = b.z - playerSpawn.z;
        return (bdx * bdx + bdz * bdz) - (adx * adx + adz * adz);
      });
    }

    let ai = 0;
    const pick = () => anchors[ai++ % Math.max(1, anchors.length)] || { x: 0, z: 0 };

    for (let i = 0; i < comp.drones; i++) {
      const a = pick();
      this.enemies.push(new Drone({ scene: this.scene, x: a.x, z: a.z, audio: this.audio }));
    }
    for (let i = 0; i < comp.enforcers; i++) {
      const a = pick();
      this.enemies.push(new Enforcer({ scene: this.scene, x: a.x, z: a.z, audio: this.audio }));
    }
    for (let i = 0; i < comp.zealots; i++) {
      const a = pick();
      this.enemies.push(new Zealot({ scene: this.scene, x: a.x, z: a.z, audio: this.audio }));
    }
    for (let i = 0; i < comp.minmons; i++) {
      const a = pick();
      this.enemies.push(new Minmon({ scene: this.scene, x: a.x, z: a.z, audio: this.audio }));
    }
    for (let i = 0; i < comp.ziluas; i++) {
      const a = pick();
      this.enemies.push(new Zilua({ scene: this.scene, x: a.x, z: a.z, audio: this.audio }));
    }
  }

  _setSandboxDebugPanelVisible(show) {
    if (!this._debugPanelEl) return;
    this._debugPanelEl.classList.toggle('hidden', !show);
  }

  _addEnemyByType(type, x, z) {
    let enemy = null;
    if (type === 'drone') {
      enemy = new Drone({ scene: this.scene, x, z, audio: this.audio });
    }
    if (type === 'enforcer') {
      enemy = new Enforcer({ scene: this.scene, x, z, audio: this.audio });
    }
    if (type === 'zealot') {
      enemy = new Zealot({ scene: this.scene, x, z, audio: this.audio });
    }
    if (type === 'minmon') {
      enemy = new Minmon({ scene: this.scene, x, z, audio: this.audio });
    }
    if (type === 'zilua') {
      enemy = new Zilua({ scene: this.scene, x, z, audio: this.audio });
    }
    if (!enemy) return null;
    this._orientEnemyOnSpawn(enemy);
    this.enemies.push(enemy);
    return enemy;
  }

  _orientEnemyOnSpawn(enemy) {
    if (!enemy?.group) return;

    // Spawned enemies default to +Z forward which can make some seeded layouts
    // look like enemies are staring directly into walls. Choose a direction that
    // keeps visual intent (toward player/center) but avoids near-wall headings.
    const playerAlive = !!this.player?.alive;
    const targetX = playerAlive ? this.player.x : 0;
    const targetZ = playerAlive ? this.player.z : 0;
    let dx = targetX - enemy.x;
    let dz = targetZ - enemy.z;
    let len = Math.hypot(dx, dz);

    if (len < 0.001) {
      dx = -enemy.x;
      dz = -enemy.z;
      len = Math.hypot(dx, dz);
    }

    if (len < 0.001) return;

    const preferredX = dx / len;
    const preferredZ = dz / len;
    let bestX = preferredX;
    let bestZ = preferredZ;

    const walls = this.room?.walls || [];
    if (walls.length > 0) {
      const rayLen = 7;
      const enemyRadius = Math.max(0.35, enemy.radius || this._radiusForEnemyType(enemy.type) || 0.6);
      const startOffset = enemyRadius + 0.2;
      const minForwardClearanceT = 0.22;
      let bestScore = -Infinity;
      let bestFallbackScore = -Infinity;
      let fallbackX = preferredX;
      let fallbackZ = preferredZ;
      const sampleCount = 16;
      for (let i = 0; i < sampleCount; i++) {
        const angle = (i / sampleCount) * Math.PI * 2;
        const cx = Math.sin(angle);
        const cz = Math.cos(angle);
        const startX = enemy.x + cx * startOffset;
        const startZ = enemy.z + cz * startOffset;
        const endX = enemy.x + cx * rayLen;
        const endZ = enemy.z + cz * rayLen;
        const t = segmentVsAabbs(startX, startZ, endX, endZ, walls);
        const clearance = t === null ? 1 : Math.max(0, Math.min(1, t));
        const align = cx * preferredX + cz * preferredZ;
        const walkableAhead = this.room?.isWalkableSpawn?.(enemy.x + cx * 1.1, enemy.z + cz * 1.1, enemyRadius * 0.55) ?? true;
        const score = clearance * 2.4 + align * 0.35;

        // Keep a general fallback even for constrained spawns.
        if (score > bestFallbackScore) {
          bestFallbackScore = score;
          fallbackX = cx;
          fallbackZ = cz;
        }

        // Reject headings that immediately face blocked/non-walkable space.
        if (!walkableAhead || clearance < minForwardClearanceT) continue;

        if (score > bestScore) {
          bestScore = score;
          bestX = cx;
          bestZ = cz;
        }
      }

      if (!Number.isFinite(bestScore) || bestScore === -Infinity) {
        bestX = fallbackX;
        bestZ = fallbackZ;
      }
    }

    enemy.aimX = bestX;
    enemy.aimZ = bestZ;
    enemy.faceAim?.();
  }

  spawnSummonedEnemy(type, opts = {}) {
    if (!this.room) return null;
    const sourceEnemy = opts.sourceEnemy ?? null;
    const originX = sourceEnemy?.x ?? opts.x ?? this.player?.x ?? 0;
    const originZ = sourceEnemy?.z ?? opts.z ?? this.player?.z ?? 0;
    const spawnAt = this._findSafeSummonSpawn(type, originX, originZ, {
      attempts: opts.attempts,
      minRadius: opts.minRadius,
      maxRadius: opts.maxRadius,
      minPlayerDistance: opts.minPlayerDistance,
      ignoreEnemy: sourceEnemy,
    });
    if (!spawnAt) return null;
    const enemy = this._addEnemyByType(type, spawnAt.x, spawnAt.z);
    if (!enemy) return null;
    if (this.player?.alive) {
      enemy.notifyPlayerDetected?.(this.player.x, this.player.z, 2.6);
    }
    return enemy;
  }

  _spawnBossPhase(phase, x, z) {
    const boss = new Boss({
      scene: this.scene, x, z,
      audio: this.audio, fbx: phase === 2 ? this._boss02Fbx : this._boss01Fbx, phase,
    });
    this.enemies.push(boss);
    this.audio.playMusic(phase === 2 ? 'bossFinal' : 'bossMini');
    const visualLabel = boss.usingFbxVisual ? 'FBX' : 'PROC';
    this.toast(phase === 2 ? `SPAWNED FINAL BOSS (${visualLabel})` : `SPAWNED MINI-BOSS (${visualLabel})`);
  }

  _debugSpawnPoint(distance = 8.5) {
    const dx = this.input.mouse.worldX - this.player.x;
    const dz = this.input.mouse.worldZ - this.player.z;
    const len = Math.hypot(dx, dz);
    let x;
    let z;
    if (len > 1.25) {
      const inv = 1 / len;
      const d = Math.min(distance, len);
      x = this.player.x + dx * inv * d;
      z = this.player.z + dz * inv * d;
    } else {
      x = this.player.x + this.player.aimX * distance;
      z = this.player.z + this.player.aimZ * distance;
    }

    for (const wall of this.room.walls) {
      if (circleVsAabb(x, z, 0.8, wall.minX, wall.minZ, wall.maxX, wall.maxZ)) {
        return this.room.enemySpawns[0] || this.room.playerSpawn || { x: 0, z: -4 };
      }
    }
    return { x, z };
  }

  _handleSandboxHotkeys() {
    if (this.runMode !== 'sandbox' || this.state !== 'playing' || !this.player?.alive) return;

    const spawn = this._debugSpawnPoint();
    if (this.input.consumeKey('Digit1')) {
      this._addEnemyByType('drone', spawn.x, spawn.z);
      this.toast('SPAWNED DRONE');
    }
    if (this.input.consumeKey('Digit2')) {
      this._addEnemyByType('enforcer', spawn.x, spawn.z);
      this.toast('SPAWNED ENFORCER');
    }
    if (this.input.consumeKey('Digit3')) {
      this._addEnemyByType('zealot', spawn.x, spawn.z);
      this.toast('SPAWNED ZEALOT');
    }
    if (this.input.consumeKey('Digit4')) {
      this._spawnBossPhase(1, spawn.x, spawn.z);
    }
    if (this.input.consumeKey('Digit5')) {
      this._spawnBossPhase(2, spawn.x, spawn.z);
    }
    if (this.input.consumeKey('Digit6')) {
      this._addEnemyByType('minmon', spawn.x, spawn.z);
      this.toast('SPAWNED MINMON');
    }
    if (this.input.consumeKey('Digit7')) {
      this._addEnemyByType('zilua', spawn.x, spawn.z);
      this.toast('SPAWNED ZILUA');
    }
    if (this.input.consumeKey('KeyG')) {
      this._setSandboxGodMode(!this._sandboxGodMode);
    }
    if (this.input.consumeKey('KeyR')) {
      this._clearEnemiesAndProjectiles();
      this.toast('CLEARED ALL ENEMIES');
      this.audio.playMusic('combat');
    }
    if (this.input.consumeKey('KeyH')) {
      this.player.heal(this.player.maxHp);
      this.toast('PLAYER FULLY HEALED');
    }
  }

  alertNearbyEnemies(sourceX, sourceZ, radius = 8.5) {
    const player = this.player;
    if (!player?.alive) return;
    const r2 = radius * radius;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - sourceX;
      const dz = e.z - sourceZ;
      if (dx * dx + dz * dz <= r2) {
        e.notifyPlayerDetected?.(player.x, player.z, 2.8);
      }
    }
  }

  _composeSpawn(roomNum, variantId = null) {
    // Progressive scaling: room 1 starts at 2 enemies, then +1 each room.
    // Boss rooms are handled separately in _spawnEnemiesForRoom.
    const total = Math.max(2, roomNum + 1);
    const progress = Math.min(1, (roomNum - 1) / 8);

    // Shift composition from drone-heavy early to mixed later rooms.
    const zealotTarget = Math.floor(total * (0.12 + progress * 0.28));
    const enforcerTarget = Math.floor(total * (0.22 + progress * 0.2));

    let zealots = Math.min(zealotTarget, total);
    let enforcers = Math.min(enforcerTarget, total - zealots);
    let drones = Math.max(0, total - enforcers - zealots);
    let minmons = 0;
    let ziluas = 0;

    // Ensure at least one drone in early game readability.
    if (roomNum <= 3 && drones === 0) {
      if (enforcers > zealots && enforcers > 0) enforcers--;
      else if (zealots > 0) zealots--;
      drones = 1;
    }

    // Variant identity tweaks:
    // A balanced: baseline curve.
    // B tight/close: move pressure from drones to close-range enemies.
    // C open: emphasize ranged/mobility threats with fewer bruisers.
    if (variantId === 'B') {
      if (drones > 0) { drones--; enforcers++; }
      if (roomNum >= 4 && enforcers > 0) { enforcers--; zealots++; }
    } else if (variantId === 'C') {
      if (enforcers > 0) { enforcers--; drones++; }
    }

    // New enemy spice appears gradually:
    // - Minmon enter first as fast swarm pressure.
    // - Zilua stay uncommon and more likely in open rooms.
    if (roomNum >= 3) {
      minmons = 1 + Math.floor(progress * 1.6);
      if (variantId === 'B' && roomNum >= 4) minmons++;
    }
    const ziluaChance = 0.06 + progress * 0.24 + (variantId === 'C' ? 0.08 : 0);
    if (roomNum >= 4 && this.rng() < ziluaChance) {
      ziluas = 1;
      if (roomNum >= 8 && this.rng() < 0.2) ziluas = 2;
    }

    const replacements = minmons + ziluas;
    for (let i = 0; i < replacements; i++) {
      if (drones >= enforcers && drones >= zealots && drones > 0) drones--;
      else if (enforcers >= zealots && enforcers > 0) enforcers--;
      else if (zealots > 0) zealots--;
      else if (drones > 0) drones--;
    }

    return { drones, enforcers, zealots, minmons, ziluas };
  }

  pause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.hud.hideDropTooltip();
      this.menuCtl.showPause();
    }
  }
  resume() { if (this.state === 'paused') { this.state = 'playing'; this.menuCtl.hidePause(); } }

  quitRun() {
    this.spawnManager?.stop();
    this._clearEnemiesAndProjectiles();
    this._clearShards();
    this._clearAmmoPickups();
    this._clearWeaponPickups();
    this._clearPlayerMines();
    this.slashFx.clear();
    if (this.room) { this.room.dispose(); this.room = null; }
    this.state = 'menu';
    this.runMode = 'run';
    this.totalRooms = TOTAL_ROOMS;
    this._sandboxGodMode = false;
    if (this.player) {
      this.player.invuln = 0;
      this.player.setDebugHidden(false);
    }
    this._setSandboxDebugPanelVisible(false);
    this.hud.hide();
    this.hud.hideDropTooltip();
    this.menuCtl.showMenu();
    this.audio.playMusic('menu');
    this._updateFogOfWar();
  }

  onPlayerHit(_n) {
    this.cameraRig.shake(0.45);
    this.cameraRig.punchZoom(1.4, 0.24);
    this.cameraRig.recoilLook((Math.random() * 2 - 1) * 0.35, (Math.random() * 2 - 1) * 0.35, 0.2);
    this._flashHit();
    if (this.player.hasFragment('adrenal_lock')) {
      this.timeScale = 0.6;
      this._timeScaleTimer = 0.6;
    }
  }

  onPlayerHitEnemy(enemy, projectile = null) {
    const isBoss = enemy instanceof Boss;
    this.cameraRig.shakeImpactGsap({
      intensity: isBoss ? 5 : 3,
      duration: isBoss ? 0.22 : 0.16,
      dirX: projectile ? projectile.dx : null,
      dirZ: projectile ? projectile.dz : null,
    });
  }

  /**
   * Camera kick when a boss fires. Phase 2 (final boss) hits harder than
   * phase 1 (miniboss). Direction is the boss aim vector so the camera
   * lurches in the direction of the shot.
   */
  onBossFire(boss, { intensityScale = 1 } = {}) {
    if (!boss || !this.player) return;
    const isFinal = boss.phase === 2;
    this.cameraRig.shakeImpactGsap({
      intensity: (isFinal ? 0.13 : 0.08) * intensityScale,
      duration: isFinal ? 0.2 : 0.16,
      dirX: boss.aimX,
      dirZ: boss.aimZ,
    });
  }

  _flashHit() {
    animateHitFlash(this._hitFlashEl);
  }

  onPlayerDeath() {
    this.spawnManager?.stop();
    this.state = 'gameover';
    setTimeout(() => this.menuCtl.showGameOver(this.roomIndex + 1), 700);
    this.audio.stopMusic();
  }

  onEnemyKilled(enemy) {
    this.cameraRig.punchZoom(0.45, 0.16);
    if (this.player.getTotalReserveAmmo() < this.player.getTotalReserveCapacity() && this.rng() < 0.35) {
      const amount = 4 + Math.floor(this.rng() * 5); // 4-8 reserve bullets
      this._spawnAmmoPickup(enemy.x, enemy.z, amount);
    }
    const result = this.player.onKill(this);
    if (result?.explosive) {
      // Drop a shard at enemy position
      this._spawnShard(enemy.x, enemy.z);
    }
  }

  _spawnShard(x, z) {
    const geo = new THREE.BoxGeometry(0.6, 0.6, 0.6);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xff7a33, emissive: 0xff7a33, emissiveIntensity: 1.2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.4, z);
    mesh.castShadow = true;
    mesh.userData.dropType = 'shard';
    this.scene.add(mesh);
    this._dropHoverMeta.set(mesh, {
      name: 'FRACTURE SHARD',
      meta: 'VOLATILE',
      hint: 'Explodes near enemies',
    });
    this.shards.push({ mesh, x, z, t: 0 });
  }

  _selectHoveredDrop() {
    const mouse = this.input?.mouse;
    const cam = this.cameraRig?.camera;
    if (!mouse || !cam || this._dropHoverMeta.size === 0) return null;
    const roots = Array.from(this._dropHoverMeta.keys()).filter((mesh) => !!mesh?.parent);
    if (roots.length === 0) return null;
    this._dropHoverRaycaster.setFromCamera({ x: mouse.ndcX, y: mouse.ndcY }, cam);
    const hits = this._dropHoverRaycaster.intersectObjects(roots, true);
    for (const hit of hits) {
      if (!hit?.object) continue;
      let node = hit.object;
      while (node) {
        const meta = this._dropHoverMeta.get(node);
        if (meta) return meta;
        node = node.parent;
      }
    }
    return null;
  }

  _updateDropTooltip() {
    if (this.state !== 'playing' || !this.player?.alive) {
      this.hud.hideDropTooltip();
      return;
    }
    const hovered = this._selectHoveredDrop();
    if (!hovered) {
      this.hud.hideDropTooltip();
      return;
    }
    this.hud.showDropTooltip({
      name: hovered.name,
      meta: hovered.meta,
      hint: hovered.hint,
      rarity: hovered.rarity,
    });
    const mouse = this.input.mouse;
    this.hud.moveDropTooltip(mouse.screenX || mouse.x, mouse.screenY || mouse.y);
  }

  _updateShards(dt) {
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.t += dt;
      s.mesh.rotation.y += dt * 4;
      s.mesh.position.y = 0.4 + Math.sin(s.t * 6) * 0.08;
      // Detonate on proximity to any enemy or after 5s
      let explode = s.t > 5;
      if (!explode) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (circleVsCircle(s.x, s.z, 0.8, e.x, e.z, e.radius)) { explode = true; break; }
        }
      }
      if (explode) {
        const R = 2.0;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const d = Math.hypot(e.x - s.x, e.z - s.z);
          if (d <= R + e.radius) e.takeDamage(2, this);
        }
        this.cameraRig.shake(0.35);
        this._flashCircle(s.x, s.z, R);
        this.audio.play('explode', { pitchJitter: 0.1 });
        this._dropHoverMeta.delete(s.mesh);
        this.scene.remove(s.mesh);
        this.shards.splice(i, 1);
      }
    }
  }

  _updateAmmoPickups(dt) {
    const player = this.player;
    if (!player?.alive) return;
    for (let i = this.ammoPickups.length - 1; i >= 0; i--) {
      const p = this.ammoPickups[i];
      p.t += dt;
      p.mesh.rotation.y += dt * 2.8;
      p.mesh.position.y = 0.28 + Math.sin(p.t * 5) * 0.06;
      const d = Math.hypot(player.x - p.x, player.z - p.z);
      if (d <= player.radius + p.radius) {
        const gained = player.addReserveAmmo(p.amount);
        if (gained > 0) {
          this.audio.play('ammoPickup', { pitchJitter: 0.05 });
          this.toast(`+${gained} AMMO`);
        }
        this._dropHoverMeta.delete(p.mesh);
        this.scene.remove(p.mesh);
        this.ammoPickups.splice(i, 1);
      }
    }
  }

  _smartEquipFromPickup(weaponId) {
    if (this.player.tryAutoEquipWeapon(weaponId)) return true;
    return this.player.swapHandWeapon('left', weaponId);
  }

  _updateWeaponPickups(dt) {
    const player = this.player;
    if (!player?.alive) return;
    const equipPressed = this.input.consumeEquipPressed?.()
      || this.input.consumeKey('KeyE')
      || this.input.consumeKey('KeyF');
    for (let i = this.weaponPickups.length - 1; i >= 0; i--) {
      const p = this.weaponPickups[i];
      p.t += dt;
      p.mesh.rotation.y += dt * 2.2;
      p.mesh.position.y = 0.42 + Math.sin(p.t * 4.1) * 0.08;
      const d = Math.hypot(player.x - p.x, player.z - p.z);
      if (d > player.radius + p.radius) continue;
      let equipped = player.tryAutoEquipWeapon(p.weaponId);
      if (!equipped && equipPressed) {
        equipped = this._smartEquipFromPickup(p.weaponId);
      } else if (!equipped && !player.swapHintShown) {
        player.swapHintShown = true;
        this.toast('PRESS E OR F TO EQUIP');
      }
      if (!equipped) continue;
      this.audio.play('ammoPickup', { pitchJitter: 0.05 });
      this.toast(`${p.weaponName.toUpperCase()} EQUIPPED`);
      this._dropHoverMeta.delete(p.mesh);
      this.scene.remove(p.mesh);
      this.weaponPickups.splice(i, 1);
    }
  }

  _explodePlayerProjectile(p, x, z) {
    const radius = p.explosionRadius ?? 0;
    const damage = p.explosionDamage ?? p.damage;
    if (radius <= 0 || damage <= 0) return;
    for (const enemy of this.enemies) {
      if (!enemy?.alive) continue;
      const d = Math.hypot(enemy.x - x, enemy.z - z);
      if (d <= radius + enemy.radius) {
        enemy.queueHitDirection?.(p.dx, p.dz);
        enemy.takeDamage(damage, this);
      }
    }
    if (p.clusterCount > 0) {
      for (let i = 0; i < p.clusterCount; i++) {
        const angle = (i / p.clusterCount) * Math.PI * 2;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        this.spawnPlayerProjectile(x, z, dx, dz, {
          speed: 17 + this.rng() * 6,
          damage: damage * 0.45,
          life: 0.45 + this.rng() * 0.22,
        });
      }
    }
    this._flashCircle(x, z, radius);
    this.audio.play('explode', { pitchJitter: 0.08 });
    this.cameraRig.shake(0.32);
  }

  _updatePlayerMines(dt) {
    for (let i = this.playerMines.length - 1; i >= 0; i--) {
      const mine = this.playerMines[i];
      mine.t += dt;
      mine.life -= dt;
      mine.mesh.rotation.y += dt * 3.1;
      const pulse = 0.9 + Math.sin(mine.t * 8) * 0.1;
      mine.mesh.scale.setScalar(pulse);
      let explode = mine.life <= 0;
      if (!explode && mine.t >= mine.armedAt) {
        for (const enemy of this.enemies) {
          if (!enemy?.alive) continue;
          if (circleVsCircle(mine.x, mine.z, mine.triggerRadius, enemy.x, enemy.z, enemy.radius)) {
            explode = true;
            break;
          }
        }
      }
      if (!explode) continue;
      for (const enemy of this.enemies) {
        if (!enemy?.alive) continue;
        const d = Math.hypot(enemy.x - mine.x, enemy.z - mine.z);
        if (d <= mine.radius + enemy.radius) enemy.takeDamage(mine.damage, this);
      }
      this._flashCircle(mine.x, mine.z, mine.radius);
      this.audio.play('explode', { pitchJitter: 0.1 });
      this.scene.remove(mine.mesh);
      this.playerMines.splice(i, 1);
    }
  }

  _updateEnemyStatusEffects(dt) {
    for (const enemy of this.enemies) {
      if (!enemy?.alive) continue;
      if (enemy._bleedTime > 0) {
        enemy._bleedTime = Math.max(0, enemy._bleedTime - dt);
        enemy._bleedTick = (enemy._bleedTick || 0) + dt;
        if (enemy._bleedTick >= 1) {
          enemy._bleedTick = 0;
          enemy.takeDamage(enemy._bleedDps || 0, this);
        }
      }
    }
  }

  _updateBurstShots(dt) {
    for (let i = this._pendingBurstShots.length - 1; i >= 0; i--) {
      const shot = this._pendingBurstShots[i];
      shot.t -= dt;
      if (shot.t > 0) continue;
      shot.cb();
      this._pendingBurstShots.splice(i, 1);
    }
  }

  _flashCircle(x, z, r) {
    const geo = new THREE.RingGeometry(r * 0.2, r, 24);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff7a33, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(geo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.05, z);
    this.scene.add(ring);
    animateRingFlash(ring, mat);
  }

  _worldToScreen(x, y, z) {
    this._hitFxTmpV.set(x, y, z).project(this.cameraRig.camera);
    if (this._hitFxTmpV.z < -1 || this._hitFxTmpV.z > 1) return null;
    return {
      x: (this._hitFxTmpV.x * 0.5 + 0.5) * window.innerWidth,
      y: (-this._hitFxTmpV.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  toast(msg) { this.hud.toast(msg); }

  schedulePlayerBurstShot(delay, cb) {
    if (typeof cb !== 'function') return;
    this._pendingBurstShots.push({ t: Math.max(0, delay), cb });
  }

  spawnPlayerMine(x, z, opts = {}) {
    const geo = new THREE.CylinderGeometry(0.24, 0.3, 0.22, 8);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xff9944,
      emissive: 0xff6a22,
      emissiveIntensity: 0.6,
      roughness: 0.45,
      metalness: 0.35,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.12, z);
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.playerMines.push({
      mesh,
      x,
      z,
      damage: opts.damage ?? 2,
      radius: opts.radius ?? 2.6,
      triggerRadius: opts.triggerRadius ?? 1.3,
      life: opts.maxLifetime ?? 10,
      sourceWeaponId: opts.sourceWeaponId ?? 'bakuha_mines',
      armedAt: 0.25,
      t: 0,
    });
  }

  spawnPlayerProjectile(x, z, dx, dz, opts = {}) {
    const p = this.projectiles.acquire();
    configureProjectile(p, {
      team: 0,
      x, z, dx, dz,
      speed: opts.speed ?? 28,
      damage: (opts.damage ?? 1) * (opts.critMul ?? 1),
      life: opts.life ?? 0.9,
      critMul: opts.critMul ?? 1,
      maxBounces: opts.maxBounces ?? (opts.ricochet ? 1 : 0),
      echo: opts.echo,
      sourceWeaponId: opts.sourceWeaponId,
      explosionRadius: opts.explosionRadius ?? 0,
      explosionDamage: opts.explosionDamage ?? 0,
      clusterCount: opts.clusterCount ?? 0,
      delayedFuse: opts.delayedFuse ?? 0,
      bleedDps: opts.bleedDps ?? 0,
      bleedDuration: opts.bleedDuration ?? 0,
    });
  }

  spawnEnemyProjectile(x, z, dx, dz, opts = {}) {
    if (opts.sfx !== false) {
      this.audio.play(opts.boss ? 'bossShot' : 'enemyShot', { pitchJitter: 0.03 });
    }
    const p = this.projectiles.acquire();
    configureProjectile(p, {
      team: 1,
      x, z, dx, dz,
      speed: opts.speed ?? 14,
      damage: opts.damage ?? 1,
      life: opts.life ?? 1.4,
    });
  }

  // Illumination factor for emissive / basic-material visuals (vision cones,
  // projectiles). Returns 1.0 inside the player's light radius and 0.2 well
  // outside, with a short smooth falloff at the edge.
  illuminationAt(x, z) {
    const player = this.player;
    if (!player) return 1;
    const r = player.lightRadius ?? 2.0;
    const dx = x - player.x;
    const dz = z - player.z;
    const d = Math.hypot(dx, dz);
    const inner = r * 0.85;
    const outer = r * 1.15;
    if (d <= inner) return 1;
    if (d >= outer) return 0.2;
    const t = (d - inner) / (outer - inner);
    return 1 - t * 0.8;
  }

  _updateProjectiles(dt) {
    this.projectiles.forEach((p) => {
      if (!p.alive) return;
      p.life -= dt;
      p.age += dt;
      if (p.life <= 0) { p.mesh.visible = false; this.projectiles.release(p); return; }

      const moveX = p.dx * p.speed * dt;
      const moveZ = p.dz * p.speed * dt;
      const nx = p.x + moveX;
      const nz = p.z + moveZ;

      // Wall collision (segment test)
      const t = segmentVsAabbs(p.x, p.z, nx, nz, this.room.walls);
      if (t !== null) {
        p.x = p.x + moveX * t;
        p.z = p.z + moveZ * t;
        if (p.team === 0 && p.explosionRadius > 0) {
          this._explodePlayerProjectile(p, p.x, p.z);
        }
        p.mesh.visible = false;
        this.projectiles.release(p);
        return;
      }

      p.x = nx;
      p.z = nz;
      p.mesh.position.set(p.x, 1.05, p.z);
      p.mesh.rotation.y = Math.atan2(p.dx, p.dz);
      // Dim bullets that are outside the player's light radius.
      const illum = this.illuminationAt(p.x, p.z);
      p.mesh.material.color.copy(p.baseColor).multiplyScalar(illum);
      p.mesh.material.opacity = p.baseOpacity * (0.55 + 0.45 * illum);
      p.trail.material.color.copy(p.baseColor).multiplyScalar(illum);
      p.glow.material.color.copy(p.baseColor).multiplyScalar(illum * 1.05);
      p.trail.material.opacity = p.trailOpacity * (0.38 + 0.62 * illum);
      p.glow.material.opacity = p.glowOpacity * (0.45 + 0.55 * illum);

      // Spawn animation: brief overshoot/spring on projectile length + glow pulse.
      const overshootWindow = 0.17;
      let stretch = 1;
      if (p.age < overshootWindow) {
        const t = p.age / overshootWindow;
        stretch = 1 + Math.sin(t * Math.PI) * 0.46 * (1 - t * 0.32);
      }
      const glowPulse = 1 + Math.sin(p.age * 36) * 0.08;
      p.mesh.scale.set(1, 1, stretch);
      p.trail.scale.set(1, 1, 0.9 + stretch * 0.65);
      p.glow.scale.setScalar((0.95 + stretch * 0.1) * glowPulse);

      // Hit tests
      if (p.team === 0) {
        if (p.delayedFuse > 0) {
          p.delayedFuse -= dt;
          if (p.delayedFuse <= 0 && p.explosionRadius > 0) {
            this._explodePlayerProjectile(p, p.x, p.z);
            p.mesh.visible = false;
            this.projectiles.release(p);
            return;
          }
        }
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (circleVsCircle(p.x, p.z, 0.2, e.x, e.z, e.radius)) {
            e.queueHitDirection?.(p.dx, p.dz);
            e.takeDamage(p.damage, this);
            this.onPlayerHitEnemy(e, p);
            const hitScreen = this._worldToScreen(e.x, 1.05, e.z);
            if (hitScreen) {
              animateEnemyHitExplosion2D(hitScreen.x, hitScreen.y, {
                emitterSize: 36,
                dotQuantity: 18,
                dotSizeMin: 2,
                dotSizeMax: 5,
                speed: 0.78,
                gravity: 0.85,
              });
            }
            this.alertNearbyEnemies(e.x, e.z);
            if (p.bleedDps > 0) {
              e._bleedDps = p.bleedDps;
              e._bleedTime = Math.max(e._bleedTime || 0, p.bleedDuration || 0);
              e._bleedTick = 0;
            }
            if ((p.maxBounces || 0) > 0 && (p.bounceCount || 0) < p.maxBounces) {
              // find nearest other enemy within 6m
              let best = null; let bestD = 36;
              for (const o of this.enemies) {
                if (!o.alive || o === e) continue;
                const d = Math.hypot(o.x - p.x, o.z - p.z);
                if (d * d < bestD) { bestD = d * d; best = o; }
              }
              if (best) {
                const dx = best.x - p.x, dz = best.z - p.z;
                const l = Math.hypot(dx, dz) || 1;
                p.dx = dx / l; p.dz = dz / l;
                p.bounceCount = (p.bounceCount || 0) + 1;
                p.life = Math.max(p.life, 0.4);
                return;
              }
            }
            if (p.explosionRadius > 0) this._explodePlayerProjectile(p, p.x, p.z);
            p.mesh.visible = false;
            this.projectiles.release(p);
            return;
          }
        }
      } else {
        if (this.player.alive && this.player.invuln <= 0 &&
            circleVsCircle(p.x, p.z, 0.2, this.player.x, this.player.z, this.player.radius)) {
          this.player.takeDamage(p.damage, this);
          p.mesh.visible = false;
          this.projectiles.release(p);
          return;
        }
      }
    });
  }

  update(dt) {
    if (this.state === 'paused' || this.state === 'menu' || this.state === 'gameover' || this.state === 'victory') {
      this.hud.hideDropTooltip();
      this._updateFogOfWar();
      return;
    }
    if (this.state === 'draft') {
      this.hud.hideDropTooltip();
      this._updateFogOfWar();
      return;
    }

    if (this._timeScaleTimer > 0) {
      this._timeScaleTimer -= dt;
      if (this._timeScaleTimer <= 0) this.timeScale = 1;
    }
    const sdt = dt * this.timeScale;
    this._syncSlashFxDebug();

    this._updateBurstShots(sdt);
    this.player.update(sdt, this.input, this.room.walls, this);
    this._updateEnemyTargetOutlines();
    this._handleSandboxHotkeys();
    // Keep HUD dash in realtime (not time-scaled) for UX clarity
    this.hud.update(this.player, this.roomIndex, this.totalRooms);

    this._updateEnemyStatusEffects(sdt);
    for (const e of this.enemies) e.update(sdt, this);
    this.spawnManager?.update(sdt);
    // Remove dead enemies next frame (keeps iteration safe)
    let anyAlive = false;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.canDispose?.()) {
        e.dispose();
        this.enemies.splice(i, 1);
      } else anyAlive = true;
    }

    this._updateProjectiles(sdt);
    this.slashFx.update(sdt, this.cameraRig?.camera);
    this._updateShards(sdt);
    this._updateAmmoPickups(sdt);
    this._updateWeaponPickups(sdt);
    this._updatePlayerMines(sdt);
    this._updateDropTooltip();

    this.cameraRig.setFollow(this.player.x, this.player.z);
    this.cameraRig.setLead(this.input.mouse.worldX, this.input.mouse.worldZ);
    this._updateFogOfWar();

    // Player reached door -> advance
    if (this.runMode !== 'sandbox' && this.room.doorOpen && this.room.playerAtDoor(this.player.x, this.player.z)) {
      this._advanceRoom();
    }
  }

  _scheduleVictory() {
    this.state = 'victory';
    setTimeout(() => {
      this.menuCtl.showVictory();
    }, 900);
    this.audio.stopMusic();
  }

  async _advanceRoom() {
    if (this._advancing) return;
    this._advancing = true;
    this.spawnManager?.stop();
    const nextIdx = this.roomIndex + 1;
    const nextNum = nextIdx + 1;

    // Draft opens AFTER clearing certain rooms (so before entering next room)
    if (FRAGMENT_AFTER_ROOMS.includes(this.roomIndex + 1)) {
      this.state = 'draft';
      const hand = this.fragments.drawHand(3);
      if (hand.length > 0) {
        const pickedId = await this.draftUI.show(hand);
        const picked = this.fragments.resolveHand(hand, pickedId, this.player);
        this.audio.play('fragmentPick');
        this.hud.setFragments([...this.player.fragments]);
        if (picked) this.toast(`+ ${picked.name.toUpperCase()}`);
      }
      this.state = 'playing';
    }

    this.roomIndex = nextIdx;
    this._clearEnemiesAndProjectiles();
    this._clearShards();
    this._clearAmmoPickups();
    this._clearWeaponPickups();
    this._clearPlayerMines();
    if (this.room) { this.room.dispose(); this.room = null; }
    this._buildCurrentRoom();
    this._updateFogOfWar();
    this._advancing = false;
  }
}
