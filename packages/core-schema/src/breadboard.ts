/**
 * Standard BB-400 Medium 30-Column Breadboard Geometry & Connectivity.
 * Grid coordinates are in 2.54mm pitch units (1 unit = 20px at 100% zoom).
 */

export interface BreadboardHole {
  holeId: string;       // e.g., "a1", "e17", "top+5", "bot-12"
  localX: number;       // relative to breadboard origin (grid units)
  localY: number;       // relative to breadboard origin (grid units)
  stripId: string;      // holes sharing stripId are electrically connected
  label: string;        // human-readable e.g., "A17", "TOP +"
  section: "top_rail_pos" | "top_rail_neg" | "upper" | "lower" | "bot_rail_pos" | "bot_rail_neg";
}

export const BREADBOARD_COLS = 30;
export const BREADBOARD_WIDTH_UNITS = 34;
export const BREADBOARD_HEIGHT_UNITS = 19;

const UPPER_ROWS = ["a", "b", "c", "d", "e"] as const;
const LOWER_ROWS = ["f", "g", "h", "i", "j"] as const;

let cachedHoles: BreadboardHole[] | null = null;
let cachedHoleMap: Map<string, BreadboardHole> | null = null;
let cachedStripMap: Map<string, BreadboardHole[]> | null = null;

export function getBreadboardHoles(): BreadboardHole[] {
  if (cachedHoles) return cachedHoles;

  const holes: BreadboardHole[] = [];

  // Top power rails: 5 groups of 5 holes across 30 columns (x = 2..31 with visual gaps)
  for (let g = 0; g < 5; g++) {
    for (let i = 0; i < 5; i++) {
      const colIndex = g * 6 + i; // leaves 1 unit gap between groups of 5
      const x = 2 + colIndex;
      const idx = g * 5 + i + 1;
      holes.push({
        holeId: `tp${idx}`,
        localX: x,
        localY: 1,
        stripId: "rail_top_pos",
        label: `TOP + (${idx})`,
        section: "top_rail_pos",
      });
      holes.push({
        holeId: `tn${idx}`,
        localX: x,
        localY: 2,
        stripId: "rail_top_neg",
        label: `TOP - (${idx})`,
        section: "top_rail_neg",
      });
    }
  }

  // Upper 5-hole vertical strips (rows a..e, cols 1..30)
  for (let c = 1; c <= BREADBOARD_COLS; c++) {
    const x = 1 + c; // x = 2..31
    for (let r = 0; r < UPPER_ROWS.length; r++) {
      const row = UPPER_ROWS[r];
      holes.push({
        holeId: `${row}${c}`,
        localX: x,
        localY: 4 + r, // y = 4..8
        stripId: `col_u_${c}`,
        label: `${row.toUpperCase()}${c}`,
        section: "upper",
      });
    }
  }

  // Center ravine is at y = 9..10 (2 units gap for standard 0.3" DIP ICs spanning y=8 to y=11!)
  // Lower 5-hole vertical strips (rows f..j, cols 1..30)
  for (let c = 1; c <= BREADBOARD_COLS; c++) {
    const x = 1 + c;
    for (let r = 0; r < LOWER_ROWS.length; r++) {
      const row = LOWER_ROWS[r];
      holes.push({
        holeId: `${row}${c}`,
        localX: x,
        localY: 11 + r, // y = 11..15
        stripId: `col_l_${c}`,
        label: `${row.toUpperCase()}${c}`,
        section: "lower",
      });
    }
  }

  // Bottom power rails
  for (let g = 0; g < 5; g++) {
    for (let i = 0; i < 5; i++) {
      const colIndex = g * 6 + i;
      const x = 2 + colIndex;
      const idx = g * 5 + i + 1;
      holes.push({
        holeId: `bp${idx}`,
        localX: x,
        localY: 17,
        stripId: "rail_bot_pos",
        label: `BOT + (${idx})`,
        section: "bot_rail_pos",
      });
      holes.push({
        holeId: `bn${idx}`,
        localX: x,
        localY: 18,
        stripId: "rail_bot_neg",
        label: `BOT - (${idx})`,
        section: "bot_rail_neg",
      });
    }
  }

  cachedHoles = holes;
  return holes;
}

export function getBreadboardHoleById(holeId: string): BreadboardHole | undefined {
  if (!cachedHoleMap) {
    cachedHoleMap = new Map(getBreadboardHoles().map((h) => [h.holeId, h]));
  }
  return cachedHoleMap.get(holeId);
}

export function getBreadboardStripHoles(stripId: string): BreadboardHole[] {
  if (!cachedStripMap) {
    cachedStripMap = new Map();
    for (const h of getBreadboardHoles()) {
      const arr = cachedStripMap.get(h.stripId) ?? [];
      arr.push(h);
      cachedStripMap.set(h.stripId, arr);
    }
  }
  return cachedStripMap.get(stripId) ?? [];
}

/** Find a breadboard hole matching world grid coordinates (wx, wy) */
export function findBreadboardHoleAt(
  boardOriginX: number,
  boardOriginY: number,
  worldX: number,
  worldY: number,
  tolerance = 0.35
): BreadboardHole | undefined {
  const lx = worldX - boardOriginX;
  const ly = worldY - boardOriginY;
  for (const h of getBreadboardHoles()) {
    if (Math.abs(h.localX - lx) <= tolerance && Math.abs(h.localY - ly) <= tolerance) {
      return h;
    }
  }
  return undefined;
}

/** Rotate a pin's local grid offset around (0, 0) in 90-degree clockwise steps */
export function rotateGridOffset(
  offset: [number, number],
  rotation: 0 | 90 | 180 | 270
): [number, number] {
  const [dx, dy] = offset;
  switch (rotation) {
    case 0:
      return [dx, dy];
    case 90:
      return [-dy, dx];
    case 180:
      return [-dx, -dy];
    case 270:
      return [dy, -dx];
  }
}
