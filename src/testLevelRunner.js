import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { collectLevelMarkers, worldPositionOfMarker } from './game/levelMarkers.js';
import { appendModelVersion, resolveModelVersionToken } from './engine/modelHotReload.js';

const ROOM_SIZE = 40;
const CAMERA_DISTANCE = 38;
const CAMERA_PITCH = Math.PI / 3.2;
const MOVE_SPEED = 8.5;
const PLAYER_RADIUS = 0.5;
const DOOR_REACH = 1.5;

const canvas = document.querySelector('#test-canvas');
const statusEl = document.querySelector('#status');
const metricsEl = document.querySelector('#metrics');
const helpEl = document.querySelector('#help');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0f1b);

const camera = new THREE.OrthographicCamera(-25, 25, 25, -25, 0.1, 200);
let cameraTargetX = 0;
let cameraTargetZ = 0;

const ambient = new THREE.AmbientLight(0xffffff, 0.5);
scene.add(ambient);
const keyLight = new THREE.DirectionalLight(0x8acbff, 1.0);
keyLight.position.set(18, 35, 10);
keyLight.castShadow = true;
scene.add(keyLight);

const grid = new THREE.GridHelper(ROOM_SIZE, 20, 0x3f4e6a, 0x2f3c52);
scene.add(grid);

const keyState = {
  KeyW: false,
  KeyA: false,
  KeyS: false,
  KeyD: false,
  ArrowUp: false,
  ArrowLeft: false,
  ArrowDown: false,
  ArrowRight: false,
};

let levelRoot = null;
let markerSpawn = null;
let markerDoorA = null;
let markerDoorB = null;
let markerWarnings = [];

const LEVEL_VARIANTS = ['A', 'B', 'C', 'boss'];

function selectedVariant() {
  const raw = new URLSearchParams(window.location.search).get('variant');
  if (!raw) return 'A';
  const normalized = raw.trim().toLowerCase();
  return LEVEL_VARIANTS.find((id) => id.toLowerCase() === normalized) || 'A';
}

function levelAssetPath() {
  const variant = selectedVariant();
  const basePath = `/assets/models/level_${variant}.glb`;
  return appendModelVersion(basePath, resolveModelVersionToken());
}

const fallbackPlayer = new THREE.Mesh(
  new THREE.BoxGeometry(PLAYER_RADIUS * 2, 1.1, PLAYER_RADIUS * 2),
  new THREE.MeshStandardMaterial({ color: 0x6fffd8, roughness: 0.45, metalness: 0.1 })
);
fallbackPlayer.castShadow = true;
fallbackPlayer.position.set(0, 0.55, 0);

const player = new THREE.Group();
player.add(fallbackPlayer);
scene.add(player);

const exitRing = new THREE.Mesh(
  new THREE.TorusGeometry(1.0, 0.12, 12, 28),
  new THREE.MeshBasicMaterial({ color: 0xff6a9b })
);
exitRing.rotation.x = Math.PI / 2;
exitRing.position.set(0, 0.06, 0);
scene.add(exitRing);

function setStatus(text) {
  statusEl.textContent = text;
}

function worldPosOf(node) {
  return worldPositionOfMarker(node);
}

function formatVec(v) {
  return `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
}

function showMetrics(bounds) {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);
  const checks = [
    ['Width ~40', Math.abs(size.x - 40) <= 4],
    ['Depth ~40', Math.abs(size.z - 40) <= 4],
    ['Centered near origin', Math.abs(center.x) <= 1 && Math.abs(center.z) <= 1],
    ['Floor near y=0', Math.abs(bounds.min.y) <= 0.25],
    ['Height reasonable', size.y <= 6.5],
    ['Door_A marker', Boolean(markerDoorA)],
    ['Door_B marker', Boolean(markerDoorB)],
  ];
  metricsEl.textContent = [
    `Bounds min: ${formatVec(bounds.min)}`,
    `Bounds max: ${formatVec(bounds.max)}`,
    `Size xyz: ${formatVec(size)}`,
    `Center xyz: ${formatVec(center)}`,
    '',
    ...checks.map(([label, ok]) => `${ok ? 'PASS' : 'FAIL'}  ${label}`),
  ].join('\n');
}

function spawnAtMarker() {
  const source = markerDoorA || markerSpawn;
  if (!source) {
    player.position.set(0, 0, 0);
    return;
  }
  const pos = worldPosOf(source);
  player.position.set(pos.x, 0, pos.z);
}

function updateExitRing() {
  const target = markerDoorB || markerDoorA || markerSpawn;
  if (!target) {
    exitRing.visible = false;
    return;
  }
  exitRing.visible = true;
  const pos = worldPosOf(target);
  exitRing.position.set(pos.x, 0.06, pos.z);
}

async function loadLevel() {
  try {
    const loader = new GLTFLoader();
    const assetPath = levelAssetPath();
    const gltf = await loader.loadAsync(assetPath);
    levelRoot = gltf.scene;
    levelRoot.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    scene.add(levelRoot);

    const markerResult = collectLevelMarkers(levelRoot);
    markerSpawn = markerResult.markers.Spawn;
    markerDoorA = markerResult.markers.Door_A;
    markerDoorB = markerResult.markers.Door_B;
    markerWarnings = markerResult.warnings;

    const bounds = new THREE.Box3().setFromObject(levelRoot);
    showMetrics(bounds);
    spawnAtMarker();
    updateExitRing();

    setStatus(`Loaded ${assetPath}. Cube player test ready.`);
    if (markerWarnings.length > 0) {
      helpEl.textContent = markerWarnings.join(' ');
    } else {
      helpEl.textContent = 'Marker contract valid: Door_A and Door_B found. Spawn marker optional.';
    }
  } catch (err) {
    setStatus(`Failed to load ${levelAssetPath()}: ${err.message}`);
    metricsEl.textContent = 'No metrics available.';
  }
}

window.addEventListener('keydown', (e) => {
  if (e.code in keyState) keyState[e.code] = true;
});
window.addEventListener('keyup', (e) => {
  if (e.code in keyState) keyState[e.code] = false;
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const halfH = 25;
  const halfW = halfH * aspect;
  camera.left = -halfW;
  camera.right = halfW;
  camera.top = halfH;
  camera.bottom = -halfH;
  camera.updateProjectionMatrix();
});
window.dispatchEvent(new Event('resize'));

function moveAxisFromKeys() {
  let x = 0;
  let z = 0;
  if (keyState.KeyW || keyState.ArrowUp) z -= 1;
  if (keyState.KeyS || keyState.ArrowDown) z += 1;
  if (keyState.KeyA || keyState.ArrowLeft) x -= 1;
  if (keyState.KeyD || keyState.ArrowRight) x += 1;
  const len = Math.hypot(x, z);
  if (len > 1) {
    x /= len;
    z /= len;
  }
  return { x, z };
}

function updateCamera(dt) {
  cameraTargetX += (player.position.x - cameraTargetX) * Math.min(1, dt * 8);
  cameraTargetZ += (player.position.z - cameraTargetZ) * Math.min(1, dt * 8);
  const dy = Math.sin(CAMERA_PITCH) * CAMERA_DISTANCE;
  const dz = Math.cos(CAMERA_PITCH) * CAMERA_DISTANCE;
  camera.position.set(cameraTargetX, dy, cameraTargetZ + dz);
  camera.lookAt(cameraTargetX, 0, cameraTargetZ);
}

let prevT = performance.now();
function animate(now) {
  const dt = Math.min(0.05, (now - prevT) / 1000);
  prevT = now;

  const axis = moveAxisFromKeys();
  player.position.x += axis.x * MOVE_SPEED * dt;
  player.position.z += axis.z * MOVE_SPEED * dt;
  if (axis.x !== 0 || axis.z !== 0) {
    player.rotation.y = Math.atan2(axis.x, axis.z);
  }

  updateCamera(dt);

  if (exitRing.visible) {
    const dist = player.position.distanceTo(exitRing.position);
    if (dist <= DOOR_REACH) {
      helpEl.textContent = 'Exit reached (Door_B). Your markers and scale are aligned.';
      exitRing.material.color.setHex(0x7dff9e);
    } else {
      exitRing.material.color.setHex(0xff6a9b);
    }
  }

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

loadLevel();
requestAnimationFrame(animate);
