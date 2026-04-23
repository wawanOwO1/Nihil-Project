// Hand-authored room templates.
// 'W' = wall, '.' = floor, 'S' = player spawn, 'E' = enemy anchor,
// 'P' = prop anchor (kitbash chunk), 'D' = door.
// Each room is 20x20 cells, each cell = 2 world units (see CELL_SIZE).

export const CELL_SIZE = 2;
export const ROOM_COLS = 20;
export const ROOM_ROWS = 20;

function normalizeTemplateRows(rows) {
  return rows.map((row) => {
    // Historical templates were sometimes authored at 19 cols.
    // If a row is enclosed by walls, insert one floor cell before the
    // closing wall to keep traversable space and preserve boundaries.
    if (row.length === ROOM_COLS - 1 && row.startsWith('W') && row.endsWith('W')) {
      return `${row.slice(0, -1)}.W`;
    }
    if (row.length < ROOM_COLS) return row.padEnd(ROOM_COLS, 'W');
    if (row.length > ROOM_COLS) return row.slice(0, ROOM_COLS);
    return row;
  });
}

const GRAYBOX_VARIANT_A = normalizeTemplateRows([
  'WWWWWWWWWWDWWWWWWWWW',
  'W.........W........W',
  'W....P.......P....W',
  'W..................W',
  'W....WWW.....WWW..W',
  'W....W...E...W....W',
  'W....W.......W....W',
  'W..................W',
  'W..E......P......EW',
  'W..................W',
  'W........S........W',
  'W..................W',
  'W..E......P......EW',
  'W..................W',
  'W....W.......W....W',
  'W....W...E...W....W',
  'W....WWW.....WWW..W',
  'W..................W',
  'W....P.......P....W',
  'WWWWWWWWWWDWWWWWWWWW',
]);

const GRAYBOX_VARIANT_B = normalizeTemplateRows([
  'WWWWWWWWWWDWWWWWWWWW',
  'W.WWW.WWWW.WWWW.WW.W',
  'W.WE......P.....E..W',
  'W.WW.WWWWW.WWWWW.W.W',
  'W....W....W....W...W',
  'W.WW.W.E..W..E.W.W.W',
  'W.W..W....W....W...W',
  'W.W.WWW.WWWW.WWW.W.W',
  'W...W....P.....W...W',
  'W.W.W.WWW.WWW.W.WW.W',
  'WW..W...S.W...W....W',
  'W.W.W.WWW.WWW.W.WW.W',
  'W...W....P....W...EW',
  'W.W.WWW.WWWW.WWW.W.W',
  'W...W....W....W..W.W',
  'W.W.W.E..W..E.W..W.W',
  'W...W....W....W....W',
  'W.WWWWWWW.WWWWWWW.WW',
  'W..E....P.W.....E...W',
  'WWWWWWWWWWDWWWWWWWWW',
]);

const GRAYBOX_VARIANT_C = normalizeTemplateRows([
  'WWWWWWWWWWDWWWWWWWWW',
  'W..................W',
  'W..E...........E..W',
  'W..................W',
  'W.....P.....P.....W',
  'W..................W',
  'W..................W',
  'W........E........W',
  'W..................W',
  'W..................W',
  'W........S........W',
  'W..................W',
  'W..................W',
  'W........E........W',
  'W..................W',
  'W.....P.....P.....W',
  'W..................W',
  'W..E...........E..W',
  'W..................W',
  'WWWWWWWWWWDWWWWWWWWW',
]);

const R5_BOSS = normalizeTemplateRows([
  'WWWWWWWWWWWWWWWWWWWW',
  'W..................W',
  'W..................W',
  'W..................W',
  'W........B.........W',
  'W..................W',
  'W..................W',
  'W.....P......P.....W',
  'W..................W',
  'W..................W',
  'W..................W',
  'W..................W',
  'W..................W',
  'W.....P......P.....W',
  'W..................W',
  'W..................W',
  'W........S.........W',
  'W..................W',
  'W..................W',
  'WWWWWWWWWWDWWWWWWWWW',
]);


const R10_BOSS = normalizeTemplateRows([
  'WWWWWWWWWWWWWWWWWWWW',
  'W..................W',
  'W..P............P..W',
  'W..................W',
  'W..................W',
  'W.........B........W',
  'W..................W',
  'W..................W',
  'W.....P......P.....W',
  'W..................W',
  'W..................W',
  'W.....P......P.....W',
  'W..................W',
  'W..................W',
  'W..................W',
  'W.........S........W',
  'W..................W',
  'W..P............P..W',
  'W..................W',
  'WWWWWWWWWWWWWWWWWWWW',
]);

const SANDBOX_TEST = normalizeTemplateRows([
  'WWWWWWWWWWDWWWWWWWWW',
  'W..................W',
  'W..................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W........S........W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'W.................W',
  'WWWWWWWWWWDWWWWWWWWW',
]);

export const GRAYBOX_VARIANTS = Object.freeze({
  A: GRAYBOX_VARIANT_A,
  B: GRAYBOX_VARIANT_B,
  C: GRAYBOX_VARIANT_C,
});
export const GRAYBOX_VARIANT_ORDER = Object.freeze(['A', 'B', 'C']);
export const ROOM_TEMPLATES = [GRAYBOX_VARIANT_A, GRAYBOX_VARIANT_B, GRAYBOX_VARIANT_C];
export const BOSS_TEMPLATE_5 = R5_BOSS;
export const BOSS_TEMPLATE_10 = R10_BOSS;
export const SANDBOX_TEMPLATE = SANDBOX_TEST;
