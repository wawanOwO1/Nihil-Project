import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { LUTPass } from 'three/examples/jsm/postprocessing/LUTPass.js';
import { LUTImageLoader } from 'three/examples/jsm/loaders/LUTImageLoader.js';
import { LUTCubeLoader } from 'three/examples/jsm/loaders/LUTCubeLoader.js';
import { LUT3dlLoader } from 'three/examples/jsm/loaders/LUT3dlLoader.js';

const DEFAULTS = {
  enabled: true,
  shadowColor: 0x08080a,
  highlightColor: 0xe13a5d,
  threshold: 0.46,
  softness: 0.11,
  contrast: 1.3,
  saturationMix: 0.92,
  lutEnabled: false,
  lutIntensity: 1.0,
};

const DualToneShader = {
  uniforms: {
    tDiffuse: { value: null },
    shadowColor: { value: new THREE.Vector3(0.03, 0.03, 0.04) },
    highlightColor: { value: new THREE.Vector3(0.88, 0.22, 0.36) },
    threshold: { value: 0.46 },
    softness: { value: 0.11 },
    contrast: { value: 1.3 },
    saturationMix: { value: 0.92 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec3 shadowColor;
    uniform vec3 highlightColor;
    uniform float threshold;
    uniform float softness;
    uniform float contrast;
    uniform float saturationMix;
    varying vec2 vUv;

    float luma(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      float lum = luma(src.rgb);

      float c = max(0.001, contrast);
      float centered = (lum - 0.5) * c + 0.5;
      float lit = clamp(centered, 0.0, 1.0);

      float s = max(0.001, softness);
      float t = smoothstep(threshold - s, threshold + s, lit);
      vec3 duo = mix(shadowColor, highlightColor, t);

      vec3 gray = vec3(lit);
      vec3 finalColor = mix(gray, duo, clamp(saturationMix, 0.0, 1.0));
      gl_FragColor = vec4(finalColor, src.a);
    }
  `,
};

function writeColor(vec3, input) {
  const c = new THREE.Color(input);
  vec3.set(c.r, c.g, c.b);
}

export function createDualTonePostprocess(renderer, scene, camera, options = {}) {
  const state = { ...DEFAULTS, ...options };

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));

  const dualTonePass = new ShaderPass(DualToneShader);
  dualTonePass.enabled = Boolean(state.enabled);
  composer.addPass(dualTonePass);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.6,
    0.4,
    0.55,
  );
  bloomPass.strength = 0.6;
  bloomPass.radius = 0.4;
  bloomPass.threshold = 0.55;
  composer.addPass(bloomPass);
  const lutPass = new LUTPass();
  lutPass.enabled = false;
  composer.addPass(lutPass);
  composer.addPass(new OutputPass());

  const applyState = () => {
    dualTonePass.enabled = Boolean(state.enabled);
    writeColor(dualTonePass.uniforms.shadowColor.value, state.shadowColor);
    writeColor(dualTonePass.uniforms.highlightColor.value, state.highlightColor);
    dualTonePass.uniforms.threshold.value = state.threshold;
    dualTonePass.uniforms.softness.value = state.softness;
    dualTonePass.uniforms.contrast.value = state.contrast;
    dualTonePass.uniforms.saturationMix.value = state.saturationMix;
    lutPass.enabled = Boolean(state.lutEnabled && lutPass.lut);
    lutPass.intensity = state.lutIntensity;
  };
  applyState();

  const imageLoader = new LUTImageLoader();
  const cubeLoader = new LUTCubeLoader();
  const lut3dlLoader = new LUT3dlLoader();

  return {
    render(dt) {
      composer.render(dt);
    },
    resize(width, height) {
      composer.setSize(width, height);
    },
    setOptions(next = {}) {
      Object.assign(state, next);
      applyState();
    },
    setLutTexture3D(texture3D) {
      lutPass.lut = texture3D || null;
      applyState();
    },
    async loadLutImage(url) {
      const result = await imageLoader.loadAsync(url);
      lutPass.lut = result.texture3D;
      applyState();
      return result;
    },
    async loadLutCube(url) {
      const result = await cubeLoader.loadAsync(url);
      lutPass.lut = result.texture3D;
      applyState();
      return result;
    },
    async loadLut3dl(url) {
      const result = await lut3dlLoader.loadAsync(url);
      lutPass.lut = result.texture3D;
      applyState();
      return result;
    },
    clearLut() {
      lutPass.lut = null;
      applyState();
    },
    getOptions() {
      return { ...state };
    },
  };
}

