import assert from 'node:assert/strict';
import { CELL_SIZE, GRAYBOX_VARIANTS, GRAYBOX_VARIANT_ORDER } from '../src/game/rooms/templates.js';

const ROWS = 20;
const COLS = 20;
const VALID_CHARS = new Set(['W', '.', 'S', 'E', 'P', 'D', 'B']);

function analyzeTemplate(template) {
  assert.equal(template.length, ROWS, 'Template must contain 20 rows');

  const markers = { S: 0, E: 0, P: 0, D: 0, W: 0 };
  let interiorBlockers = 0;
  let longestSightlineCells = 0;

  for (let r = 0; r < ROWS; r++) {
    const row = template[r];
    assert.equal(row.length, COLS, `Row ${r} must have 20 columns`);
    let run = 0;
    for (let c = 0; c < COLS; c++) {
      const ch = row[c];
      assert.ok(VALID_CHARS.has(ch), `Unsupported cell token "${ch}" at ${r},${c}`);
      if (ch === 'W') markers.W++;
      if (ch === 'S') markers.S++;
      if (ch === 'E') markers.E++;
      if (ch === 'P') markers.P++;
      if (ch === 'D') markers.D++;

      const walkable = ch !== 'W';
      if (walkable) {
        run++;
        if (run > longestSightlineCells) longestSightlineCells = run;
      } else {
        run = 0;
      }

      const interior = r > 0 && r < ROWS - 1 && c > 0 && c < COLS - 1;
      if (interior && (ch === 'W' || ch === 'P')) interiorBlockers++;
    }
  }

  // Also scan columns for long vertical lanes.
  for (let c = 0; c < COLS; c++) {
    let run = 0;
    for (let r = 0; r < ROWS; r++) {
      const walkable = template[r][c] !== 'W';
      if (walkable) {
        run++;
        if (run > longestSightlineCells) longestSightlineCells = run;
      } else {
        run = 0;
      }
    }
  }

  const interiorCells = (ROWS - 2) * (COLS - 2);
  return {
    markers,
    blockerDensity: interiorBlockers / interiorCells,
    longestSightlineMeters: longestSightlineCells * CELL_SIZE,
  };
}

const analyzed = Object.fromEntries(
  GRAYBOX_VARIANT_ORDER.map((id) => [id, analyzeTemplate(GRAYBOX_VARIANTS[id])]),
);

for (const id of GRAYBOX_VARIANT_ORDER) {
  const data = analyzed[id];
  assert.equal(data.markers.S, 1, `Variant ${id} must have one player spawn`);
  assert.ok(data.markers.E >= 4, `Variant ${id} should expose at least 4 enemy anchors`);
  assert.ok(data.markers.D >= 1, `Variant ${id} should define at least one door anchor`);
}

// Distinct identity checks.
assert.ok(
  analyzed.B.blockerDensity > analyzed.A.blockerDensity && analyzed.A.blockerDensity > analyzed.C.blockerDensity,
  'Blocker density must be B > A > C',
);
assert.ok(
  analyzed.C.longestSightlineMeters > analyzed.A.longestSightlineMeters &&
    analyzed.A.longestSightlineMeters > analyzed.B.longestSightlineMeters,
  'Sightline length must be C > A > B',
);

console.log('Graybox variant metrics');
for (const id of GRAYBOX_VARIANT_ORDER) {
  const data = analyzed[id];
  console.log(
    `${id}: blockers=${data.blockerDensity.toFixed(3)} sightline=${data.longestSightlineMeters.toFixed(1)}m`,
  );
}
