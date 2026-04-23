import * as THREE from 'three';

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x05070a, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.4;
  return renderer;
}

export function createScene() {
  const scene = new THREE.Scene();
  // Deep cyberpunk night — not pure black, a hint of saturated blue so
  // the fog/sky reads as "night city" rather than "void".
  scene.background = new THREE.Color(0x04061d);
  scene.fog = new THREE.Fog(0x04061d, 36, 80);

  // Low, saturated-blue base fill. Kept dim on purpose so per-room neon
  // point lights carry most of the actual illumination and feel punchy.
  const ambient = new THREE.AmbientLight(0x1f38ad, 0.6);
  scene.add(ambient);

  const hemi = new THREE.HemisphereLight(0x4b7df0, 0x070814, 0.5);
  scene.add(hemi);

  // Cool directional key — mainly here for shadow direction on voxel props.
  const sun = new THREE.DirectionalLight(0x8fc0ff, 0.72);
  sun.position.set(18, 34, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 80;
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 30;
  sun.shadow.camera.bottom = -30;
  sun.shadow.bias = -0.0008;
  scene.add(sun);
  scene.add(sun.target);

  // Deep violet rim from behind gives silhouettes a subtle magenta edge.
  const rim = new THREE.DirectionalLight(0x5f2ac4, 0.18);
  rim.position.set(-20, 10, -12);
  scene.add(rim);

  return { scene, sun };
}
