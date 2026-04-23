# Cursor AI Prompt — Ryuusei Lighting Improvement

Paste this entire prompt into Cursor's AI chat. Make sure `renderer.js`, `loader.js`, and your EffectComposer file are open in the editor before running.

---

## PROMPT START — COPY EVERYTHING BELOW THIS LINE

I need you to apply a series of lighting improvements across three files in my Three.js web game. Follow each step exactly and in order. Do not change anything outside of what is specified.

---

### STEP 1 — `renderer.js`

**In the `createRenderer()` function**, add these two lines directly after the `renderer.setClearColor(...)` line:

```js
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.4;
```

**In the `createScene()` function**, find and update these three existing variable declarations. Change only the intensity values (second argument), not the color hex:

- `AmbientLight`: change intensity from `0.3` → `0.6`
- `HemisphereLight`: change intensity from `0.28` → `0.5`
- `DirectionalLight` (the `sun` variable): change intensity from `0.48` → `0.72`

Also find the `scene.fog` line and update the near and far distances:

```js
// Change from:
scene.fog = new THREE.Fog(0x04061d, 24, 56);
// Change to:
scene.fog = new THREE.Fog(0x04061d, 36, 80);
```

---

### STEP 2 — `loader.js`

**In the `prepareModel()` function**, find the `for (const m of mats)` loop. Inside that loop, directly before the final `m.needsUpdate = true;` line, insert this block:

```js
// Emissive self-illumination based on surface brightness
const c = m.color;
if (c) {
  const brightness = c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
  if (brightness > 0.7) {
    // Light surfaces (floors, light walls) — subtle teal glow
    m.emissive = new THREE.Color(0x0a2020);
    m.emissiveIntensity = 0.35;
  } else if (brightness > 0.3) {
    // Mid-tone surfaces (props, columns) — faint blue-grey
    m.emissive = new THREE.Color(0x060a12);
    m.emissiveIntensity = 0.25;
  } else {
    // Dark surfaces (walls, ceilings) — minimal hint only
    m.emissive = new THREE.Color(0x030408);
    m.emissiveIntensity = 0.1;
  }
}
```

Do not remove or reorder any of the existing lines in the loop (`m.transparent`, `m.opacity`, etc.).

---

### STEP 3 — `loader.js` (same file)

At the very bottom of `loader.js`, after the `cloneSkinned` export, add this new exported utility function:

```js
// Adds a ceiling spotlight to illuminate a single room tile.
// Call once per room after placing level geometry.
// x, z = the world-space center of the room.
export function addRoomSpot(scene, x, z) {
  const spot = new THREE.SpotLight(0x88ffee, 5.0);
  spot.position.set(x, 9, z);
  spot.target.position.set(x, 0, z);
  spot.angle = Math.PI / 5.5;
  spot.penumbra = 0.6;
  spot.decay = 2;
  spot.distance = 22;
  spot.castShadow = false;
  scene.add(spot);
  scene.add(spot.target);
}
```

---

### STEP 4 — EffectComposer file (wherever UnrealBloomPass is set up)

Find the `UnrealBloomPass` instance and set these three properties exactly:

```js
bloomPass.strength = 0.6;
bloomPass.radius = 0.4;
bloomPass.threshold = 0.55;
```

If these are set as constructor arguments instead of properties, update the constructor call to:

```js
new UnrealBloomPass(resolution, 0.6, 0.4, 0.55)
```

---

### VERIFICATION CHECKLIST

After making all changes, confirm the following before closing:

- [ ] `renderer.js` — `toneMapping` and `toneMappingExposure` added after `setClearColor`
- [ ] `renderer.js` — ambient, hemi, and sun intensities updated
- [ ] `renderer.js` — fog near changed from 24 → 36, far from 56 → 80
- [ ] `loader.js` — emissive block inserted inside `for (const m of mats)` loop
- [ ] `loader.js` — `addRoomSpot()` function exported at bottom of file
- [ ] EffectComposer file — bloom strength `0.6`, radius `0.4`, threshold `0.55`

Do not combine steps or rewrite functions from scratch. Insert and edit only the specified lines.

## PROMPT END
