import * as THREE from 'three';
import { animate } from 'animejs';
import { createRenderer, createScene } from './engine/renderer.js';
import { createCamera, CameraRig } from './engine/camera.js';
import { createDualTonePostprocess } from './engine/postprocess.js';
import { Input } from './engine/input.js';
import { AudioSystem } from './engine/audio.js';
import { AssetLoader, prepareModel } from './engine/loader.js';
import {
  bumpModelVersionInPageUrl,
  resolveModelVersionToken,
} from './engine/modelHotReload.js';
import { Game } from './game/game.js';
import { RUNTIME_LEVEL_MODEL_PATHS } from './game/runtimeLevelRouting.js';
import { HUD } from './game/hud.js';
import { MenuController } from './game/ui/menuCtl.js';

const CANVAS = document.getElementById('game');

function bindUiHoverSfx(audio) {
  let hoveredEl = null;
  const selector = 'button, .frag-card';

  document.addEventListener('pointerover', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const el = target.closest(selector);
    if (!el) return;
    if (el === hoveredEl) return;
    hoveredEl = el;
    audio.play('uiHover', { pitchJitter: 0.02 });
  });

  document.addEventListener('pointerout', (ev) => {
    if (!hoveredEl) return;
    const related = ev.relatedTarget;
    if (related instanceof Node && hoveredEl.contains(related)) return;
    hoveredEl = null;
  });
}

function bindMainMenuButtonHoverFx() {
  const menuRoot = document.getElementById('menu');
  const pauseRoot = document.getElementById('pause');
  const buttons = [
    ...(menuRoot?.querySelectorAll('.menu-actions button') || []),
    ...(pauseRoot?.querySelectorAll('button') || []),
  ];
  if (!buttons.length) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const activeTweens = new WeakMap();

  const stopTween = (el) => {
    const tween = activeTweens.get(el);
    if (tween) tween.cancel();
  };

  const animateIn = (el) => {
    stopTween(el);
    const tween = animate(el, {
      scale: 1.045,
      translateY: -3,
      boxShadow: '0 0 26px rgba(228, 40, 90, 0.45)',
      duration: 95,
      ease: 'outCubic',
    });
    activeTweens.set(el, tween);
  };

  const animateOut = (el) => {
    stopTween(el);
    const tween = animate(el, {
      scale: 1,
      translateY: 0,
      boxShadow: '0 0 0px rgba(228, 40, 90, 0)',
      duration: 120,
      ease: 'outQuad',
    });
    activeTweens.set(el, tween);
  };

  buttons.forEach((btn) => {
    btn.addEventListener('pointerenter', () => animateIn(btn));
    btn.addEventListener('pointerleave', () => animateOut(btn));
    btn.addEventListener('focus', () => animateIn(btn));
    btn.addEventListener('blur', () => animateOut(btn));
  });
}

function bindAudioControls(audio) {
  const STORAGE_KEY = 'nihil.audio.settings';
  const defaults = { master: 80, sfx: 90, music: 45 };
  let settings = { ...defaults };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      settings.master = Number.isFinite(parsed.master) ? parsed.master : defaults.master;
      settings.sfx = Number.isFinite(parsed.sfx) ? parsed.sfx : defaults.sfx;
      settings.music = Number.isFinite(parsed.music) ? parsed.music : defaults.music;
    }
  } catch (_e) {
    settings = { ...defaults };
  }

  const apply = () => {
    audio.setMasterVolume(settings.master / 100);
    audio.setSfxVolume(settings.sfx / 100);
    audio.setMusicVolume(settings.music / 100);
  };
  apply();

  const syncControlValues = (kind, value) => {
    document.querySelectorAll(`[data-audio-control="${kind}"]`).forEach((el) => {
      if (el.value !== String(value)) el.value = String(value);
    });
  };

  const controls = document.querySelectorAll('[data-audio-control]');
  controls.forEach((input) => {
    const kind = input.getAttribute('data-audio-control');
    if (!kind || !(kind in settings)) return;
    input.value = String(settings[kind]);
    input.addEventListener('input', () => {
      settings[kind] = Math.max(0, Math.min(100, Number(input.value) || 0));
      syncControlValues(kind, settings[kind]);
      apply();
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_e) {}
    });
  });
}

function bindModelHotReload() {
  const reloadWithFreshModels = () => {
    window.location.assign(bumpModelVersionInPageUrl());
  };

  // Dev helper: press Ctrl+Shift+L to force fresh /assets/models/* fetch.
  window.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey && ev.shiftKey && ev.code === 'KeyL') {
      ev.preventDefault();
      reloadWithFreshModels();
    }
  });

  // Handy from devtools or automated smoke checks.
  window.__reloadModels = reloadWithFreshModels;
}

async function boot() {
  // Jam-safe toggle: keep bosses procedural to reduce load cost and risk.
  const ENABLE_BOSS_FBX = false;
  const menuCtl = new MenuController();
  const renderer = createRenderer(CANVAS);
  const { scene } = createScene();
  const camera = createCamera();
  const postprocess = createDualTonePostprocess(renderer, scene, camera, {
    enabled: true,
    shadowColor: 0x03121a,
    highlightColor: 0xe2385b,
    threshold: 0.42,
    softness: 0.12,
    contrast: 0.9,
    saturationMix: 0.9,
    lutEnabled: false,
    lutIntensity: 2,
  });
  // Handy for live tweaking from devtools without code edits.
  window.__dualTone = {
    get: () => postprocess.getOptions(),
    set: (next) => postprocess.setOptions(next),
    loadLutImage: (url) => postprocess.loadLutImage(url),
    loadLutCube: (url) => postprocess.loadLutCube(url),
    loadLut3dl: (url) => postprocess.loadLut3dl(url),
    clearLut: () => postprocess.clearLut(),
  };
  const cameraRig = new CameraRig(camera, { viewSize: 26, pitch: Math.PI / 3.2, distance: 40 });
  const input = new Input(CANVAS, camera);
  const audio = new AudioSystem();
  const modelVersionToken = resolveModelVersionToken();
  const assets = new AssetLoader({ modelVersionToken });

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    postprocess.resize(window.innerWidth, window.innerHeight);
    cameraRig.resize();
  });

  // Register audio (missing files fail silently; the game still works)
  audio.registerSfx('uiHover', ['/assets/audio/Retro3.wav'], { volume: 0.26, pool: 6 });
  audio.registerSfx('footstep', ['/assets/audio/FEETHmn-CREAKING%20WOOD_Footsteps%20With%20Tennis%20Shoes%20On%20Creaking%20Wood%2001_AUDIOELK_NONE.wav'], { volume: 1, pool: 10 });
  audio.registerSfx('shot', ['/assets/audio/DesignedGunshot_Pistol1_Reverb.ogg'], { volume: 0.32, pool: 8 });
  audio.registerSfx('meleeShot', ['/assets/audio/swipe.wav'], { volume: 0.42, pool: 8 });
  audio.registerSfx('reload', ['/assets/audio/reload.wav', '/assets/audio/reload.mp3'], { volume: 0.42, pool: 4 });
  audio.registerSfx('emptyShot', ['/assets/audio/empty_shot.wav', '/assets/audio/empty_shot.mp3'], { volume: 0.32, pool: 6 });
  audio.registerSfx('ammoPickup', ['/assets/audio/ammo_pickup.wav', '/assets/audio/ammo_pickup.mp3'], { volume: 0.4, pool: 6 });
  audio.registerSfx('enemyShot', ['/assets/audio/GUNTech_Sci%20Fi%20Shotgun%20Fire_04.wav'], { volume: 0.2, pool: 8 });
  audio.registerSfx('bossShot', ['/assets/audio/GUNCano_Quad%20Cannon%20Fire%20Double_01.wav'], { volume: 0.24, pool: 10 });
  audio.registerSfx('roomCleared', ['/assets/audio/DSGNStngr_Kill%20Confirm%20Metallic_02.wav'], { volume: 0.45, pool: 2 });
  audio.registerSfx('fragmentPick', ['/assets/audio/weapon_upgrade.wav'], { volume: 0.45, pool: 3 });
  audio.registerSfx('hit', ['/assets/audio/hit.wav', '/assets/audio/hit.mp3'], { volume: 0.5 });
  audio.registerSfx('enemyHit', ['/assets/audio/enemy_hit.wav', '/assets/audio/enemy_hit.mp3'], { volume: 0.4 });
  audio.registerSfx('enemyDeath', ['/assets/audio/enemy_death.wav', '/assets/audio/enemy_death.mp3'], { volume: 0.6 });
  audio.registerSfx('death', ['/assets/audio/death.wav', '/assets/audio/death.mp3'], { volume: 0.7 });
  audio.registerSfx('dash', ['/assets/audio/dash.wav', '/assets/audio/dash.mp3'], { volume: 0.5 });
  audio.registerSfx('doorOpen', ['/assets/audio/door.wav', '/assets/audio/door.mp3'], { volume: 0.6 });
  audio.registerSfx('explode', ['/assets/audio/explode.wav', '/assets/audio/explode.mp3'], { volume: 0.7 });
  audio.registerSfx('playerLevelStart', ['/assets/audio/PlayerVoice.wav'], { volume: 0.55, pool: 3 });
  audio.registerMusic('menu', [encodeURI('/assets/audio/DavidKBD - Eternity Pack - 12 - At the Gates - loop.ogg')]);
  audio.registerMusic('combat', [encodeURI('/assets/audio/DavidKBD - Eternity Pack - 01 - The desolation of a civilization - loop.ogg')]);
  audio.registerMusic('bossMini', [encodeURI('/assets/audio/DavidKBD - Eternity Pack - 02 - Agony Space-deep - loop.ogg')]);
  audio.registerMusic('bossFinal', [encodeURI('/assets/audio/DavidKBD - Eternity Pack - 03 - I Can See You - loop.ogg')]);
  bindUiHoverSfx(audio);
  bindMainMenuButtonHoverFx();
  bindAudioControls(audio);
  bindModelHotReload();

  // Asset paths (loaded in background after menu is visible)
  const baseModelPath = '/assets/models/';
  const playerModelPath = `${baseModelPath}Player/`;
  const boss01Path = `${baseModelPath}Boss01/`;
  const boss02Path = `${baseModelPath}Boss02/`;

  const collectAnimations = (fbx) => {
    if (!fbx) return [];
    const clips = [];
    if (Array.isArray(fbx.animations)) clips.push(...fbx.animations);
    fbx.traverse?.((node) => {
      if (Array.isArray(node.animations) && node.animations.length) {
        clips.push(...node.animations);
      }
    });
    return clips;
  };
  const pickFirstLoadedFbx = (candidates) => candidates.find(Boolean) || null;
  const normalizeTrackName = (trackName) => {
    if (!trackName) return trackName;
    const dotIdx = trackName.indexOf('.');
    if (dotIdx <= 0) return trackName;
    const target = trackName.slice(0, dotIdx);
    const prop = trackName.slice(dotIdx);
    const normalizedTarget = target
      .replace(/bones\[([^\]]+)\]/g, (_m, boneName) => `bones[${boneName.split('|').pop()}]`)
      .split('/')
      .map((seg) => seg.split('|').pop())
      .join('/');
    return `${normalizedTarget}${prop}`;
  };
  const namedClips = (fbx, fallbackName) =>
    collectAnimations(fbx).map((clip, i) => {
      const c = clip.clone();
      c.name = `${fallbackName}_${clip.name?.trim() || i}`;
      c.tracks = clip.tracks
        .map((track) => {
          const t = track.clone();
          t.name = normalizeTrackName(t.name);
          return t;
        });
      return c;
    });

  const hud = new HUD();
  const game = new Game({ scene, cameraRig, audio, input, assets, hud, menuCtl });
  // Start with empty assets so gameplay works immediately with procedural fallbacks.
  game.setAssets({
    playerFbx: null,
    boss01Fbx: null,
    boss02Fbx: null,
    kitbashFbx: null,
    runtimeLevelGlbs: { A: null, B: null, C: null, boss: null },
  });

  // ---- Background asset orchestrator (menu never blocks on these) ----
  const yieldToFrame = () => new Promise((r) => setTimeout(r, 0));

  const loadPlayerAssets = async () => {
    menuCtl.setLoadingState('Loading character');
    const [
      playerIdleFbx,
      playerRunForwardFbx,
      playerRunBackwardFbx,
      playerRunLeftFbx,
      playerRunRightFbx,
    ] = await Promise.all([
      assets.loadFBX(`${playerModelPath}Idle.fbx`).catch(() => null),
      assets.loadFBX(`${playerModelPath}Run Forward.fbx`).catch(() => null),
      assets.loadFBX(`${playerModelPath}Run Backward.fbx`).catch(() => null),
      assets.loadFBX(`${playerModelPath}Run Left.fbx`).catch(() => null),
      assets.loadFBX(`${playerModelPath}Run Right.fbx`).catch(() => null),
    ]);
    const playerFbx = playerIdleFbx || null;
    if (playerFbx) {
      playerFbx.animations = [
        ...namedClips(playerIdleFbx, 'idle'),
        ...namedClips(playerRunForwardFbx, 'run_forward'),
        ...namedClips(playerRunBackwardFbx, 'run_backward'),
        ...namedClips(playerRunLeftFbx, 'run_left'),
        ...namedClips(playerRunRightFbx, 'run_right'),
      ];
      prepareModel(playerFbx);
    }
    game.setAssets({ playerFbx });
  };

  const loadBoss01Assets = async () => {
    if (!ENABLE_BOSS_FBX) {
      game.setAssets({ boss01Fbx: null });
      return null;
    }
    menuCtl.setLoadingState('Loading mini-boss');
    const [b01Idle, b01Walk, b01Aim, b01Jump, b01Slash] = await Promise.all([
      assets.loadFBX(`${boss01Path}Orc Idle.fbx`).catch(() => null),
      assets.loadFBX(`${boss01Path}Orc Walk.fbx`).catch(() => null),
      assets.loadFBX(`${boss01Path}Standing Aim Overdraw.fbx`).catch(() => null),
      assets.loadFBX(`${boss01Path}Mutant Jump Attack.fbx`).catch(() => null),
      assets.loadFBX(`${boss01Path}Great Sword Slash.fbx`).catch(() => null),
    ]);
    const boss01Fbx = pickFirstLoadedFbx([b01Idle, b01Walk, b01Aim, b01Jump, b01Slash]);
    if (boss01Fbx) {
      boss01Fbx.animations = [
        ...namedClips(b01Idle, 'idle'),
        ...namedClips(b01Walk, 'walk'),
        ...namedClips(b01Aim, 'aim'),
        ...namedClips(b01Jump, 'jump'),
        ...namedClips(b01Slash, 'slash'),
      ];
      prepareModel(boss01Fbx);
    } else {
      console.warn('[main] Boss01 FBX missing, using procedural boss fallback.');
    }
    game.setAssets({ boss01Fbx });
    // Stash walk/idle/jump clips for boss02 animation sharing (same rig family).
    bossSharedClips.idle = b01Idle;
    bossSharedClips.walk = b01Walk;
    bossSharedClips.jump = b01Jump;
    return boss01Fbx;
  };

  const bossSharedClips = { idle: null, walk: null, jump: null };

  const loadBoss02Assets = async () => {
    if (!ENABLE_BOSS_FBX) {
      game.setAssets({ boss02Fbx: null });
      return null;
    }
    menuCtl.setLoadingState('Loading final boss');
    const [b02Charge, b02PowerUp, b02Slash] = await Promise.all([
      assets.loadFBX(`${boss02Path}Charge.fbx`).catch(() => null),
      assets.loadFBX(`${boss02Path}Sword And Shield Power Up.fbx`).catch(() => null),
      assets.loadFBX(`${boss02Path}Sword And Shield Slash.fbx`).catch(() => null),
    ]);
    const boss02Fbx = pickFirstLoadedFbx([b02Charge, b02PowerUp, b02Slash]);
    if (boss02Fbx) {
      boss02Fbx.animations = [
        ...namedClips(bossSharedClips.idle, 'idle'),
        ...namedClips(bossSharedClips.walk, 'walk'),
        ...namedClips(b02Charge, 'charge'),
        ...namedClips(b02PowerUp, 'powerup'),
        ...namedClips(b02Slash, 'slash'),
        ...namedClips(bossSharedClips.jump, 'jump'),
      ];
      prepareModel(boss02Fbx);
    } else {
      console.warn('[main] Boss02 FBX missing, using procedural boss fallback.');
    }
    game.setAssets({ boss02Fbx });
    return boss02Fbx;
  };

  const loadLevelGlb = async (id) => {
    const path = RUNTIME_LEVEL_MODEL_PATHS[id];
    if (!path) return null;
    const gltf = await assets.loadGLTF(path).catch(() => null);
    if (gltf?.scene) prepareModel(gltf.scene);
    const current = game._runtimeLevelGlbs || {};
    game.setAssets({ runtimeLevelGlbs: { ...current, [id]: gltf } });
    return gltf;
  };

  // Singleton-promise wrappers so triggers can be called repeatedly cheaply.
  const once = (fn) => {
    let p = null;
    return () => (p ||= fn());
  };
  const assetOrchestrator = {
    ensurePlayer: once(loadPlayerAssets),
    ensureBoss01: once(loadBoss01Assets),
    ensureBoss02: once(loadBoss02Assets),
    _levelPromises: {},
    ensureLevel(id) {
      if (!id) return Promise.resolve(null);
      if (!this._levelPromises[id]) this._levelPromises[id] = loadLevelGlb(id);
      return this._levelPromises[id];
    },
  };
  game.setAssetOrchestrator(assetOrchestrator);

  // Button bindings
  document.getElementById('btn-start').addEventListener('click', () => {
    menuCtl.hideMenu();
    game.startRun();
  });
  document.getElementById('btn-sandbox').addEventListener('click', () => {
    menuCtl.hideMenu();
    game.startSandbox();
  });
  document.getElementById('btn-resume').addEventListener('click', () => game.resume());
  document.getElementById('btn-quit').addEventListener('click', () => { menuCtl.hidePause(); game.quitRun(); });
  document.getElementById('btn-retry').addEventListener('click', () => { menuCtl.hideGameOver(); game.startRun(); });
  document.getElementById('btn-menu').addEventListener('click', () => { menuCtl.hideGameOver(); game.quitRun(); });
  document.getElementById('btn-victory-menu').addEventListener('click', () => { menuCtl.hideVictory(); game.quitRun(); });

  menuCtl.showMenu();
  audio.playMusic('menu');

  // Kick off staggered background loads after the menu is on-screen.
  // Each stage yields to the frame loop so the menu stays responsive.
  (async () => {
    await yieldToFrame();
    await assetOrchestrator.ensurePlayer();
    await yieldToFrame();
    await assetOrchestrator.ensureLevel('A');
    await yieldToFrame();
    await assetOrchestrator.ensureLevel('B');
    await yieldToFrame();
    await assetOrchestrator.ensureLevel('C');
    // Boss FBX are optional and disabled during jam stabilization.
    if (ENABLE_BOSS_FBX) {
      await yieldToFrame();
      await assetOrchestrator.ensureBoss01();
      await yieldToFrame();
      await assetOrchestrator.ensureBoss02();
    }
    menuCtl.setLoadingState(null);
  })().catch((err) => {
    console.warn('[main] background asset load failed:', err);
    menuCtl.setLoadingState(null);
  });

  // Main loop
  const clock = new THREE.Clock();
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    input.setPaused(game.state === 'paused' || game.state === 'menu' || game.state === 'draft' || game.state === 'gameover' || game.state === 'victory');
    input.updateCursorWorld();

    if (input.consumeEscape()) {
      if (game.state === 'playing') game.pause();
      else if (game.state === 'paused') game.resume();
    }

    game.update(dt);
    cameraRig.update(dt);
    hud.updateExitIndicator(game.room, cameraRig.camera);

    postprocess.render(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
});
