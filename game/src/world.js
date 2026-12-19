// world.js — the Dawn Patrol coastline: terrain height field, runway,
// harbour town, pine woods, the ring course and the cargo meadow.
// Everything is deterministic from a seed so every pilot flies the same dawn.

export const WORLD = {
  runway: { x: 240, zNorth: -520, zSouth: 520, width: 46, elev: 26 },
  town: { x: -420, z: 980, radius: 430, elev: 17 },
  cargoTarget: { x: -60, z: 1560, radius: 55 },
  seaLevel: 0,
};

// Small seeded PRNG (mulberry32) so the world is identical on every load.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hash a pair of integers to 0..1 — used for field colours and tree scatter.
export function cellHash(ix, iz, salt = 0) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(salt | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

// The coastline wanders: sea to the west, farmland in the middle,
// a ridge of dawn-lit peaks to the north-east.
export function coastX(z) {
  return -980 + 420 * Math.sin(z * 0.00042 + 1.2) + 180 * Math.sin(z * 0.0011);
}

const PEAKS = [
  { x: 2600, z: -2600, h: 640, r: 1500 },
  { x: 3400, z: -1400, h: 780, r: 1700 },
  { x: 2900, z: -200, h: 560, r: 1300 },
  { x: 3600, z: 1100, h: 700, r: 1600 },
  { x: 2400, z: 2100, h: 430, r: 1200 },
  { x: -400, z: -3400, h: 380, r: 1400 },
  { x: 1500, z: -3600, h: 520, r: 1500 },
  { x: -2600, z: 2600, h: 300, r: 1100 },
];

// Raw rolling height before the airfield and town plateaus are cut in.
function rawHeight(x, z) {
  const inland = smoothstep(-500, 1500, x - coastX(z));
  let h = -26 + inland * 95;
  h += 34 * Math.sin(x * 0.0011 + 2.0) * Math.cos(z * 0.0009 - 0.6);
  h += 18 * Math.sin(x * 0.0027 - 1.1) * Math.sin(z * 0.0023 + 0.8);
  h += 7 * Math.sin(x * 0.008) * Math.cos(z * 0.007);
  for (const p of PEAKS) {
    const dx = x - p.x, dz = z - p.z;
    const d2 = (dx * dx + dz * dz) / (p.r * p.r);
    if (d2 < 4) h += p.h * Math.exp(-d2 * 1.6) * (0.82 + 0.18 * Math.sin(Math.atan2(dz, dx) * 5 + p.x));
  }
  return h;
}

// Distance from a point to the runway centreline segment.
function runwayDistance(x, z) {
  const r = WORLD.runway;
  const cz = clamp(z, r.zNorth, r.zSouth);
  return Math.hypot(x - r.x, z - cz);
}

// Terrain height in metres at world (x, z). The airfield plateau and the
// town terrace are blended into the hills so both sit on believable ground.
export function terrainHeight(x, z) {
  let h = rawHeight(x, z);
  const dRun = runwayDistance(x, z);
  const flatRun = 1 - smoothstep(180, 760, dRun);
  h = h * (1 - flatRun) + WORLD.runway.elev * flatRun;
  const t = WORLD.town;
  const dTown = Math.hypot(x - t.x, z - t.z);
  const flatTown = 1 - smoothstep(t.radius * 0.55, t.radius * 1.5, dTown);
  h = h * (1 - flatTown) + t.elev * flatTown;
  const c = WORLD.cargoTarget;
  const dCargo = Math.hypot(x - c.x, z - c.z);
  const flatCargo = 1 - smoothstep(90, 320, dCargo);
  h = h * (1 - flatCargo) + 30 * flatCargo;
  return h;
}

export function isOnRunway(x, z, margin = 0) {
  const r = WORLD.runway;
  return Math.abs(x - r.x) <= r.width / 2 + margin && z >= r.zNorth - margin && z <= r.zSouth + margin;
}

// The eight gold rings of the Ring Run, a circuit out over the fields,
// along the foothills, over the harbour and back onto final approach.
// Each ring faces the direction of travel (nx, nz is its normal).
export const RING_COURSE = [
  { x: 240, y: 150, z: -1150, nx: 0, nz: -1 },
  { x: 700, y: 210, z: -1900, nx: 0.55, nz: -0.84 },
  { x: 1550, y: 300, z: -1750, nx: 0.97, nz: 0.24 },
  { x: 2050, y: 340, z: -700, nx: 0.42, nz: 0.91 },
  { x: 1750, y: 290, z: 500, nx: -0.24, nz: 0.97 },
  { x: 800, y: 230, z: 1250, nx: -0.78, nz: 0.63 },
  { x: -250, y: 190, z: 1150, nx: -0.94, nz: -0.34 },
  { x: 240, y: 140, z: 1050, nx: 0, nz: -1 },
];
export const RING_RADIUS = 17;

// Build the placed scenery once: town buildings, hangars, trees, clouds,
// harbour boats. Positions are seeded; heights come from the terrain.
export function buildScenery(seed = 20261219) {
  const rng = makeRng(seed);
  const buildings = [];
  const town = WORLD.town;
  // Harbour town: streets of pastel houses stepping back from the quay.
  for (let i = 0; i < 150; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = 60 + Math.pow(rng(), 0.7) * 340;
    const x = town.x + Math.cos(ang) * rad * 1.15;
    const z = town.z + Math.sin(ang) * rad;
    if (x < coastX(z) + 40) continue;
    const tall = rng();
    buildings.push({
      x, z,
      w: 16 + rng() * 20,
      d: 16 + rng() * 20,
      h: 12 + tall * tall * 46,
      rot: Math.round(rng() * 3) * Math.PI / 2 + (rng() - 0.5) * 0.22,
      hue: rng(),
      roof: rng(),
    });
  }
  // A lighthouse on the point south of town — the patrol's home mark.
  const lighthouse = { x: coastX(1750) + 60, z: 1750, h: 54 };
  // Hangars and a small tower beside the runway.
  const hangars = [
    { x: WORLD.runway.x + 95, z: -260, w: 52, d: 40, h: 17, rot: 0, hue: 0.12, roof: 0.9 },
    { x: WORLD.runway.x + 100, z: -170, w: 44, d: 36, h: 15, rot: 0, hue: 0.55, roof: 0.9 },
    { x: WORLD.runway.x + 88, z: 300, w: 38, d: 30, h: 13, rot: 0, hue: 0.8, roof: 0.9 },
    { x: WORLD.runway.x - 92, z: 120, w: 30, d: 24, h: 11, rot: 0, hue: 0.3, roof: 0.9 },
  ];
  const tower = { x: WORLD.runway.x + 78, z: -40, h: 34 };
  // Fishing boats moored off the quay, hulls catching first light.
  const boats = [];
  for (let i = 0; i < 16; i++) {
    const z = town.z - 320 + rng() * 680;
    boats.push({ x: coastX(z) - 60 - rng() * 260, z, rot: rng() * Math.PI, hue: rng() });
  }
  // Dawn clouds: slow puffs drifting east, lit pink underneath.
  const clouds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: -4200 + rng() * 8400,
      y: 640 + rng() * 380,
      z: -4200 + rng() * 8400,
      r: 130 + rng() * 260,
      puffs: 4 + Math.floor(rng() * 4),
      seed: rng() * 100,
    });
  }
  return { buildings, hangars, tower, lighthouse, boats, clouds };
}

// Trees are not stored; the renderer asks per ground cell so woods can
// stretch to the horizon. Returns a tree for a cell, or null for open ground.
export function treeInCell(ix, iz) {
  const cell = 90;
  const jx = cellHash(ix, iz, 11), jz = cellHash(ix, iz, 23);
  const x = (ix + 0.15 + jx * 0.7) * cell;
  const z = (iz + 0.15 + jz * 0.7) * cell;
  const forest = cellHash(Math.floor(ix / 6), Math.floor(iz / 6), 7);
  if (forest < 0.42) return null;                 // open farmland
  if (cellHash(ix, iz, 31) > 0.72) return null;   // gaps in the wood
  const h = terrainHeight(x, z);
  if (h < 4 || h > 330) return null;
  if (runwayDistance(x, z) < 190) return null;
  const t = WORLD.town;
  if (Math.hypot(x - t.x, z - t.z) < t.radius * 0.95) return null;
  const c = WORLD.cargoTarget;
  if (Math.hypot(x - c.x, z - c.z) < 150) return null;
  const s = 0.8 + cellHash(ix, iz, 41) * 0.9;
  return { x, z, y: h, h: 15 * s, r: 6.5 * s, shade: cellHash(ix, iz, 53) };
}
