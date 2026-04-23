import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPixelatedPass } from 'three/examples/jsm/postprocessing/RenderPixelatedPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const DEFAULTS = {
  enabled: true,
  pixelEnabled: true,
  dualToneEnabled: true,
  pixelSize: 4,
  normalEdgeStrength: 0.3,
  depthEdgeStrength: 0.4,
  shadowColor: 0x08080a,
  highlightColor: 0xe13a5d,
  threshold: 0.46,
  softness: 0.11,
  contrast: 1.3,
  saturationMix: 0.92,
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

  const renderPixelatedPass = new RenderPixelatedPass(state.pixelSize, scene, camera);
  composer.addPass(renderPixelatedPass);
  const dualTonePass = new ShaderPass(DualToneShader);
  composer.addPass(dualTonePass);
  composer.addPass(new OutputPass());

  const applyState = () => {
    renderPixelatedPass.enabled = Boolean(state.enabled && state.pixelEnabled);
    renderPixelatedPass.setPixelSize(Math.max(1, Math.floor(state.pixelSize)));
    renderPixelatedPass.normalEdgeStrength = state.normalEdgeStrength;
    renderPixelatedPass.depthEdgeStrength = state.depthEdgeStrength;

    dualTonePass.enabled = Boolean(state.enabled && state.dualToneEnabled);
    writeColor(dualTonePass.uniforms.shadowColor.value, state.shadowColor);
    writeColor(dualTonePass.uniforms.highlightColor.value, state.highlightColor);
    dualTonePass.uniforms.threshold.value = state.threshold;
    dualTonePass.uniforms.softness.value = state.softness;
    dualTonePass.uniforms.contrast.value = state.contrast;
    dualTonePass.uniforms.saturationMix.value = state.saturationMix;
  };
  applyState();

  return {
    render(dt) {
      if (state.enabled) {
        composer.render(dt);
      } else {
        renderer.render(scene, camera);
      }
    },
    resize(width, height) {
      composer.setSize(width, height);
    },
    setOptions(next = {}) {
      Object.assign(state, next);
      applyState();
    },
    // Backward-compatible no-op APIs retained for existing debug scripts.
    setLutTexture3D() {},
    async loadLutImage() { return null; },
    async loadLutCube() { return null; },
    async loadLut3dl() { return null; },
    clearLut() {
      return null;
    },
    getOptions() {
      return { ...state };
    },
  };
}

