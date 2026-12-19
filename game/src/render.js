// render.js — the dawn itself: chase camera, sky and sun, the projected
// terrain mesh (sea, patchwork fields, woods, peaks), runway, harbour
// town, rings, clouds and particles. One painter's-algorithm pass, fogged
// toward the horizon so the world feels larger than the mesh.

import { WORLD, RING_COURSE, RING_RADIUS, terrainHeight, treeInCell, cellHash, coastX } from './world.js';
import { drawAircraft, drawAircraftShadow } from './aircraft.js';

const SUN = { x: 0.82, y: 0.30, z: -0.34 }; // toward the rising sun (east-north-east)
const HORIZON = [246, 178, 128];
const FIELD_PALETTE = [
  [127, 174, 76], [168, 191, 78], [217, 184, 74], [93, 146, 71],
  [201, 143, 61], [143, 174, 87], [176, 160, 84], [110, 158, 82],
];
const HOUSE_PALETTE = [
  [240, 220, 190], [232, 190, 160], [214, 170, 150], [196, 210, 205],
  [238, 205, 170], [220, 180, 175], [205, 215, 225], [245, 230, 200],
];
const ROOF_PALETTE = [[150, 74, 58], [120, 70, 66], [96, 84, 92], [170, 96, 64]];

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function css(c, alpha = 1) { return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha})`; }
function fogged(colour, depth) {
  const t = Math.min(0.93, 1 - Math.exp(-depth / 2900));
  return mix(colour, HORIZON, t);
}

// --- camera ---------------------------------------------------------------

export function makeCamera(plane, w, h, t, shake = 0, opts = {}) {
  const back = opts.back || 15.5, up = opts.up || 4.6;
  const fx = Math.sin(plane.heading), fz = -Math.cos(plane.heading);
  const shX = shake ? Math.sin(t * 47) * shake * 0.35 : 0;
  const shY = shake ? Math.cos(t * 53) * shake * 0.3 : 0;
  const pos = {
    x: plane.x - fx * back + shX,
    y: Math.max(plane.y + up, terrainHeight(plane.x - fx * back, plane.z - fz * back) + 3) + shY,
    z: plane.z - fz * back,
  };
  const target = {
    x: plane.x + fx * 34,
    y: plane.y + (opts.lift ?? 2.2) + Math.sin(plane.pitch) * 26,
    z: plane.z + fz * 34,
  };
  let f = { x: target.x - pos.x, y: target.y - pos.y, z: target.z - pos.z };
  const fl = Math.hypot(f.x, f.y, f.z); f = { x: f.x / fl, y: f.y / fl, z: f.z / fl };
  // Roll the camera a little with the bank so turns feel like flying.
  const roll = plane.bank * 0.38;
  let r = { x: f.z * 0 - 0, y: 0, z: 0 };
  r = { x: -f.z, y: 0, z: f.x }; // horizontal right, refined below
  const rl = Math.hypot(r.x, r.z) || 1; r = { x: r.x / rl, y: 0, z: r.z / rl };
  // true right = normalize(cross(f, worldUp)) when f is not vertical
  r = { x: f.y * 0 - f.z * 1, y: f.z * 0 - f.x * 0, z: f.x * 1 - f.y * 0 };
  const rl2 = Math.hypot(r.x, r.y, r.z) || 1;
  r = { x: r.x / rl2, y: r.y / rl2, z: r.z / rl2 };
  let u = {
    x: r.y * f.z - r.z * f.y,
    y: r.z * f.x - r.x * f.z,
    z: r.x * f.y - r.y * f.x,
  };
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r2 = { x: r.x * cr - u.x * sr, y: r.y * cr - u.y * sr, z: r.z * cr - u.z * sr };
  const u2 = { x: r.x * sr + u.x * cr, y: r.y * sr + u.y * cr, z: r.z * sr + u.z * cr };
  return { pos, f, r: r2, u: u2, focal: (h / 2) / Math.tan(0.54), w, h };
}

export function projector(cam) {
  return function project(p) {
    const dx = p.x - cam.pos.x, dy = p.y - cam.pos.y, dz = p.z - cam.pos.z;
    const depth = dx * cam.f.x + dy * cam.f.y + dz * cam.f.z;
    if (depth < 1.2) return null;
    const cx = dx * cam.r.x + dy * cam.r.y + dz * cam.r.z;
    const cy = dx * cam.u.x + dy * cam.u.y + dz * cam.u.z;
    return {
      x: cam.w / 2 + cx / depth * cam.focal,
      y: cam.h / 2 - cy / depth * cam.focal,
      depth,
    };
  };
}

// --- sky ------------------------------------------------------------------

const STARS = [];
for (let i = 0; i < 130; i++) {
  STARS.push({ az: cellHash(i, 3, 91) * Math.PI * 2, el: 0.25 + cellHash(i, 5, 97) * 1.2, tw: cellHash(i, 7, 101) });
}

function drawSky(ctx, cam, project, t) {
  const { w, h } = cam;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#232c52');
  grad.addColorStop(0.34, '#4a4a78');
  grad.addColorStop(0.52, '#a86a7d');
  grad.addColorStop(0.64, '#f0a56e');
  grad.addColorStop(0.72, '#f7c489');
  grad.addColorStop(1, '#e8a06e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Last stars fading overhead.
  for (const s of STARS) {
    const dir = {
      x: cam.pos.x + Math.sin(s.az) * Math.cos(s.el) * 9000,
      y: cam.pos.y + Math.sin(s.el) * 9000,
      z: cam.pos.z - Math.cos(s.az) * Math.cos(s.el) * 9000,
    };
    const q = project(dir);
    if (!q || q.x < 0 || q.x > w || q.y < 0 || q.y > h * 0.5) continue;
    ctx.fillStyle = `rgba(255,244,220,${0.25 + 0.4 * Math.abs(Math.sin(t * 0.7 + s.tw * 9))})`;
    ctx.fillRect(q.x, q.y, 1.6, 1.6);
  }

  // The sun, low over the ridge, with a wide warm glow.
  const sunPos = {
    x: cam.pos.x + SUN.x * 9000,
    y: cam.pos.y + SUN.y * 9000 * 0.42,
    z: cam.pos.z + SUN.z * 9000,
  };
  const sq = project(sunPos);
  if (sq && sq.x > -500 && sq.x < w + 500 && sq.y > -400 && sq.y < h + 200) {
    const glow = ctx.createRadialGradient(sq.x, sq.y, 0, sq.x, sq.y, 430);
    glow.addColorStop(0, 'rgba(255,226,170,0.95)');
    glow.addColorStop(0.12, 'rgba(255,190,120,0.55)');
    glow.addColorStop(0.45, 'rgba(248,150,95,0.20)');
    glow.addColorStop(1, 'rgba(248,150,95,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sq.x - 430, sq.y - 430, 860, 860);
    ctx.beginPath();
    ctx.arc(sq.x, sq.y, 34, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3d0';
    ctx.fill();
  }
}

// --- terrain --------------------------------------------------------------

const heightCache = new Map();
function cachedHeight(ix, iz, spacing) {
  const key = ix * 100003 + iz;
  let v = heightCache.get(key);
  if (v === undefined) {
    if (heightCache.size > 26000) heightCache.clear();
    v = terrainHeight(ix * spacing, iz * spacing);
    heightCache.set(key, v);
  }
  return v;
}

function groundColour(x, z, hgt, slope, light) {
  let c;
  if (hgt < 0.7) {
    const depthT = clamp(-hgt / 26, 0, 1);
    c = mix([64, 140, 150], [22, 78, 102], depthT);
    // Sun glitter path on the water.
    const glint = cellHash(Math.floor(x / 46), Math.floor(z / 46), 61);
    if (glint > 0.93) c = mix(c, [255, 205, 150], 0.5);
    return c;
  }
  if (hgt < 2.6) c = [232, 201, 143];                       // wet sand
  else if (hgt > 500) c = mix([138, 127, 120], [246, 240, 234], clamp((hgt - 500) / 160, 0, 1));
  else if (slope > 0.55) c = mix([112, 128, 84], [140, 128, 118], clamp((slope - 0.55) / 0.7, 0, 1));
  else {
    const forest = cellHash(Math.floor(x / 540), Math.floor(z / 540), 7);
    if (forest >= 0.42 && hgt > 26) {
      c = mix([52, 96, 56], [38, 78, 48], cellHash(Math.floor(x / 138), Math.floor(z / 138), 13));
    } else if (hgt < 150) {
      const field = FIELD_PALETTE[Math.floor(cellHash(Math.floor(x / 300), Math.floor(z / 300), 17) * FIELD_PALETTE.length)];
      c = mix(field, [104, 160, 78], 0.25);
    } else {
      c = mix([104, 152, 80], [128, 138, 92], clamp((hgt - 150) / 260, 0, 1));
    }
  }
  const k = clamp(light, 0.52, 1.22);
  return [c[0] * k, c[1] * k, c[2] * k];
}

function drawTerrain(ctx, cam, project) {
  const spacing = 138, n = 58;
  const ox = Math.round(cam.pos.x / spacing), oz = Math.round(cam.pos.z / spacing);
  const half = n / 2;
  // Vertex grid with heights (cached; the world never changes).
  const verts = [];
  for (let j = 0; j <= n; j++) {
    const row = [];
    for (let i = 0; i <= n; i++) {
      const ix = ox - half + i, iz = oz - half + j;
      row.push({ x: ix * spacing, z: iz * spacing, y: cachedHeight(ix, iz, spacing) });
    }
    verts.push(row);
  }
  const quads = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = verts[j][i], b = verts[j][i + 1], c = verts[j + 1][i + 1], d = verts[j + 1][i];
      const cx = (a.x + c.x) / 2, cz = (a.z + c.z) / 2, cy = (a.y + b.y + c.y + d.y) / 4;
      const dx = cx - cam.pos.x, dz = cz - cam.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 4300) continue;
      // Skip quads wholly behind the camera.
      const depth = dx * cam.f.x + (cy - cam.pos.y) * cam.f.y + dz * cam.f.z;
      if (depth < -spacing) continue;
      const dhdx = (b.y + c.y - a.y - d.y) / (2 * spacing);
      const dhdz = (d.y + c.y - a.y - b.y) / (2 * spacing);
      const slope = Math.hypot(dhdx, dhdz);
      const inv = 1 / Math.hypot(dhdx, 1, dhdz);
      const light = 0.62 + 0.62 * clamp((-dhdx * SUN.x + SUN.y - dhdz * SUN.z) * inv, -0.4, 1);
      quads.push({ a, b, c, d, depth, colour: groundColour(cx, cz, cy, slope, light) });
    }
  }
  quads.sort((p, q) => q.depth - p.depth);
  for (const q of quads) {
    const pts = [project(q.a), project(q.b), project(q.c), project(q.d)];
    if (pts.some((s) => !s)) continue;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
    const fill = css(fogged(q.colour, Math.max(q.depth, 0)));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = fill; // hairline same-colour stroke hides mesh seams
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

// --- runway & airfield ----------------------------------------------------

function poly(ctx, project, pts, fill) {
  const sp = pts.map(project);
  if (sp.some((s) => !s)) return null;
  ctx.beginPath();
  ctx.moveTo(sp[0].x, sp[0].y);
  for (const s of sp.slice(1)) ctx.lineTo(s.x, s.y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  return sp;
}

function drawRunway(ctx, cam, project, t) {
  const r = WORLD.runway;
  const y = r.elev + 0.35;
  const hw = r.width / 2;
  const dist = Math.hypot(cam.pos.x - r.x, cam.pos.z);
  if (dist > 5200) return;
  // Apron and taxiway first, then the strip itself in segments.
  poly(ctx, project, [
    { x: r.x + hw, y: y - 0.06, z: -330 }, { x: r.x + 150, y: y - 0.06, z: -330 },
    { x: r.x + 150, y: y - 0.06, z: 360 }, { x: r.x + hw, y: y - 0.06, z: 360 },
  ], css(fogged([92, 94, 100], dist)));
  for (let z = r.zNorth; z < r.zSouth; z += 104) {
    poly(ctx, project, [
      { x: r.x - hw, y, z }, { x: r.x + hw, y, z },
      { x: r.x + hw, y, z: z + 104 }, { x: r.x - hw, y, z: z + 104 },
    ], css(fogged([58, 60, 68], Math.hypot(cam.pos.x - r.x, cam.pos.z - z - 52))));
  }
  // Edge lines, centreline dashes and threshold piano keys.
  const paint = css(fogged([245, 240, 228], dist * 0.7));
  for (const side of [-1, 1]) {
    poly(ctx, project, [
      { x: r.x + side * (hw - 1.6), y: y + 0.05, z: r.zNorth }, { x: r.x + side * (hw - 0.4), y: y + 0.05, z: r.zNorth },
      { x: r.x + side * (hw - 0.4), y: y + 0.05, z: r.zSouth }, { x: r.x + side * (hw - 1.6), y: y + 0.05, z: r.zSouth },
    ], paint);
  }
  for (let z = r.zNorth + 70; z < r.zSouth - 60; z += 64) {
    poly(ctx, project, [
      { x: r.x - 0.7, y: y + 0.05, z }, { x: r.x + 0.7, y: y + 0.05, z },
      { x: r.x + 0.7, y: y + 0.05, z: z + 34 }, { x: r.x - 0.7, y: y + 0.05, z: z + 34 },
    ], paint);
  }
  for (const endZ of [r.zNorth + 6, r.zSouth - 46]) {
    for (let i = 0; i < 6; i++) {
      const x = r.x - hw + 4 + i * ((r.width - 8) / 6);
      poly(ctx, project, [
        { x, y: y + 0.05, z: endZ }, { x: x + 3.4, y: y + 0.05, z: endZ },
        { x: x + 3.4, y: y + 0.05, z: endZ + 40 }, { x, y: y + 0.05, z: endZ + 40 },
      ], paint);
    }
  }
  // Touchdown zone markers — where the Dawn Landing mission wants you.
  for (const side of [-1, 1]) {
    poly(ctx, project, [
      { x: r.x + side * 8 - 1.6, y: y + 0.06, z: 250 }, { x: r.x + side * 8 + 1.6, y: y + 0.06, z: 250 },
      { x: r.x + side * 8 + 1.6, y: y + 0.06, z: 330 }, { x: r.x + side * 8 - 1.6, y: y + 0.06, z: 330 },
    ], 'rgba(255,196,84,0.9)');
  }
  // Edge lights and approach strobes, lit for dawn.
  for (let z = r.zNorth; z <= r.zSouth; z += 104) {
    for (const side of [-1, 1]) {
      const q = project({ x: r.x + side * (hw + 3), y: y + 0.8, z });
      if (!q) continue;
      const rad = clamp(260 / q.depth, 1.2, 5);
      const glow = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, rad * 3.2);
      glow.addColorStop(0, 'rgba(255,224,150,0.95)');
      glow.addColorStop(1, 'rgba(255,224,150,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(q.x, q.y, rad * 3.2, 0, Math.PI * 2); ctx.fill();
    }
  }
  for (let i = 1; i <= 5; i++) {
    const q = project({ x: r.x, y: y + 1, z: r.zSouth + i * 62 });
    if (!q) continue;
    const blink = Math.sin(t * 3.2 - i * 0.9) > 0.25;
    ctx.fillStyle = blink ? 'rgba(255,255,240,0.95)' : 'rgba(255,220,160,0.4)';
    ctx.beginPath(); ctx.arc(q.x, q.y, clamp(320 / q.depth, 1.4, 5), 0, Math.PI * 2); ctx.fill();
  }
  // PAPI lights beside the south threshold: two white, two red = on glidepath.
  for (let i = 0; i < 4; i++) {
    const q = project({ x: r.x - hw - 9 - i * 5, y: y + 1.1, z: 430 });
    if (!q) continue;
    ctx.fillStyle = i < 2 ? '#fff6e0' : '#ff5040';
    ctx.beginPath(); ctx.arc(q.x, q.y, clamp(380 / q.depth, 1.6, 6), 0, Math.PI * 2); ctx.fill();
  }
  // Windsock, streaming in the morning breeze.
  const poleBase = { x: r.x - hw - 26, y, z: 60 };
  const poleTop = { x: poleBase.x, y: y + 11, z: 60 };
  const a = project(poleBase), b = project(poleTop);
  if (a && b) {
    ctx.strokeStyle = '#e8e2d4'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    const wave = Math.sin(t * 5.1) * 1.6;
    const tip = project({ x: poleTop.x + 8.5, y: poleTop.y - 1.4 + wave * 0.3, z: poleTop.z + 2.5 });
    if (tip) {
      ctx.beginPath();
      ctx.moveTo(b.x, b.y - 3); ctx.lineTo(tip.x, tip.y); ctx.lineTo(b.x, b.y + 3);
      ctx.closePath();
      ctx.fillStyle = '#e8763a';
      ctx.fill();
    }
  }
}

// --- buildings, lighthouse, boats, trees ----------------------------------

function drawBox(ctx, cam, project, b) {
  const baseY = terrainHeight(b.x, b.z) - 1;
  const cos = Math.cos(b.rot), sin = Math.sin(b.rot);
  const corner = (lx, lz, ly) => ({
    x: b.x + lx * cos - lz * sin,
    y: baseY + ly,
    z: b.z + lx * sin + lz * cos,
  });
  const hw = b.w / 2, hd = b.d / 2;
  const ground = [corner(-hw, -hd, 0), corner(hw, -hd, 0), corner(hw, hd, 0), corner(-hw, hd, 0)];
  const top = ground.map((g) => ({ x: g.x, y: baseY + b.h, z: g.z }));
  const depth = Math.hypot(b.x - cam.pos.x, b.z - cam.pos.z);
  const wall = HOUSE_PALETTE[Math.floor(b.hue * HOUSE_PALETTE.length) % HOUSE_PALETTE.length];
  const roof = ROOF_PALETTE[Math.floor(b.roof * ROOF_PALETTE.length) % ROOF_PALETTE.length];
  const faces = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const midX = (ground[i].x + ground[j].x) / 2, midZ = (ground[i].z + ground[j].z) / 2;
    const facing = (cam.pos.x - midX) * (midX - b.x) + (cam.pos.z - midZ) * (midZ - b.z);
    if (facing <= 0) continue;
    const sunFace = clamp(0.66 + 0.5 * (((midX - b.x) / (hw + 1)) * SUN.x + ((midZ - b.z) / (hd + 1)) * SUN.z), 0.45, 1.18);
    faces.push({ pts: [ground[i], ground[j], top[j], top[i]], colour: fogged([wall[0] * sunFace, wall[1] * sunFace, wall[2] * sunFace], depth), side: i });
  }
  // Pitched roof: two slabs meeting at a ridge.
  const ridgeY = baseY + b.h + Math.min(b.w, b.d) * 0.34;
  const ridgeA = { x: b.x - hd * 0.0 - Math.sin(b.rot) * 0, y: ridgeY, z: b.z };
  const rA = corner(0, -hd * 0.92, b.h + Math.min(b.w, b.d) * 0.34);
  const rB = corner(0, hd * 0.92, b.h + Math.min(b.w, b.d) * 0.34);
  void ridgeA;
  faces.push({ pts: [top[0], top[1], rA], colour: fogged(roof, depth), side: 4 });
  faces.push({ pts: [top[2], top[3], rB], colour: fogged([roof[0] * 0.8, roof[1] * 0.8, roof[2] * 0.8], depth), side: 5 });
  faces.push({ pts: [top[1], top[2], rB, rA], colour: fogged([roof[0] * 1.12, roof[1] * 1.12, roof[2] * 1.12], depth), side: 6 });
  faces.push({ pts: [top[3], top[0], rA, rB], colour: fogged([roof[0] * 0.72, roof[1] * 0.72, roof[2] * 0.72], depth), side: 7 });

  for (const face of faces) {
    const sp = poly(ctx, project, face.pts, css(face.colour));
    if (!sp || depth > 950 || face.side > 3) continue;
    // Lit windows interpolated across the wall face.
    const cols = Math.max(2, Math.floor(b.w / 9)), rows = Math.max(1, Math.floor(b.h / 11));
    for (let cxI = 0; cxI < cols; cxI++) {
      for (let ry = 0; ry < rows; ry++) {
        if (cellHash(b.x | 0, (cxI * 31 + ry * 57 + face.side * 101) | 0, 71) < 0.45) continue;
        const u = (cxI + 0.5) / cols, v = (ry + 0.55) / (rows + 0.4);
        const px = sp[0].x + (sp[1].x - sp[0].x) * u + (sp[3].x - sp[0].x) * v;
        const py = sp[0].y + (sp[1].y - sp[0].y) * u + (sp[3].y - sp[0].y) * v;
        const s = clamp(1500 / depth, 1.4, 4.6);
        ctx.fillStyle = 'rgba(255,205,120,0.92)';
        ctx.fillRect(px - s / 2, py - s / 2, s, s * 1.25);
      }
    }
  }
}

function drawLighthouse(ctx, cam, project, lh, t) {
  const baseY = Math.max(terrainHeight(lh.x, lh.z), 1);
  const dist = Math.hypot(lh.x - cam.pos.x, lh.z - cam.pos.z);
  if (dist > 5200) return;
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const y0 = baseY + (lh.h / bands) * i, y1 = baseY + (lh.h / bands) * (i + 1);
    const w0 = 7.5 - i * 0.85, w1 = 7.5 - (i + 1) * 0.85;
    // Billboard slab facing the camera.
    const dx = cam.pos.x - lh.x, dz = cam.pos.z - lh.z;
    const dl = Math.hypot(dx, dz) || 1;
    const px = -dz / dl, pz = dx / dl;
    poly(ctx, project, [
      { x: lh.x - px * w0, y: y0, z: lh.z - pz * w0 },
      { x: lh.x + px * w0, y: y0, z: lh.z + pz * w0 },
      { x: lh.x + px * w1, y: y1, z: lh.z + pz * w1 },
      { x: lh.x - px * w1, y: y1, z: lh.z - pz * w1 },
    ], css(fogged(i % 2 ? [178, 58, 52] : [244, 236, 220], dist)));
  }
  const lamp = project({ x: lh.x, y: baseY + lh.h + 3.5, z: lh.z });
  if (lamp) {
    const glow = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, 46);
    glow.addColorStop(0, 'rgba(255,240,190,0.95)');
    glow.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(lamp.x, lamp.y, 46, 0, Math.PI * 2); ctx.fill();
    // Rotating beam sweeping the water.
    const ang = t * 0.55;
    const beamEnd = project({
      x: lh.x + Math.sin(ang) * 620, y: baseY + lh.h - 26, z: lh.z - Math.cos(ang) * 620,
    });
    if (beamEnd) {
      ctx.beginPath();
      ctx.moveTo(lamp.x, lamp.y);
      ctx.lineTo(beamEnd.x, beamEnd.y - 16);
      ctx.lineTo(beamEnd.x, beamEnd.y + 16);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,238,180,0.10)';
      ctx.fill();
    }
  }
}

function drawBoat(ctx, cam, project, boat) {
  const dist = Math.hypot(boat.x - cam.pos.x, boat.z - cam.pos.z);
  if (dist > 3400) return;
  const cos = Math.cos(boat.rot), sin = Math.sin(boat.rot);
  const at = (lx, ly, lz) => ({ x: boat.x + lx * cos - lz * sin, y: ly, z: boat.z + lx * sin + lz * cos });
  const hull = HOUSE_PALETTE[Math.floor(boat.hue * HOUSE_PALETTE.length) % HOUSE_PALETTE.length];
  poly(ctx, project, [at(-3, 1.6, -11), at(3, 1.6, -11), at(2.2, 1.6, 9), at(0, 1.8, 13), at(-2.2, 1.6, 9)],
    css(fogged(hull, dist)));
  poly(ctx, project, [at(0, 3, -2), at(0, 17, -2), at(0, 3.4, 8)], css(fogged([248, 242, 228], dist)));
  const mastTop = project(at(0, 17.5, -2)), mastBase = project(at(0, 1.8, -2));
  if (mastTop && mastBase) {
    ctx.strokeStyle = 'rgba(60,44,34,0.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(mastBase.x, mastBase.y); ctx.lineTo(mastTop.x, mastTop.y); ctx.stroke();
  }
}

const treeCache = { key: '', list: [] };
function nearbyTrees(cam) {
  const cell = 90;
  const cx = Math.floor(cam.pos.x / cell), cz = Math.floor(cam.pos.z / cell);
  const key = `${cx},${cz}`;
  if (treeCache.key === key) return treeCache.list;
  const list = [];
  const reach = 19;
  for (let iz = cz - reach; iz <= cz + reach; iz++) {
    for (let ix = cx - reach; ix <= cx + reach; ix++) {
      const tree = treeInCell(ix, iz);
      if (tree) list.push(tree);
    }
  }
  treeCache.key = key;
  treeCache.list = list;
  return list;
}

function drawTree(ctx, cam, project, tree) {
  const dist = Math.hypot(tree.x - cam.pos.x, tree.z - cam.pos.z);
  if (dist > 1900) return;
  const base = project({ x: tree.x, y: tree.y, z: tree.z });
  const mid = project({ x: tree.x, y: tree.y + tree.h * 0.55, z: tree.z });
  const top = project({ x: tree.x, y: tree.y + tree.h, z: tree.z });
  if (!base || !mid || !top) return;
  const wBase = tree.r / base.depth * cam.focal;
  const wMid = tree.r * 0.62 / mid.depth * cam.focal;
  const dark = fogged(mix([34, 74, 44], [58, 104, 52], tree.shade), dist);
  const lit = fogged(mix([66, 118, 58], [96, 140, 66], tree.shade), dist);
  ctx.fillStyle = css(dark);
  ctx.beginPath();
  ctx.moveTo(base.x - wBase, base.y); ctx.lineTo(base.x + wBase, base.y); ctx.lineTo(mid.x, mid.y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = css(lit);
  ctx.beginPath();
  ctx.moveTo(mid.x - wMid, mid.y + (base.y - mid.y) * 0.24);
  ctx.lineTo(mid.x + wMid, mid.y + (base.y - mid.y) * 0.24);
  ctx.lineTo(top.x, top.y);
  ctx.closePath(); ctx.fill();
}

// --- rings, cargo target, clouds, particles --------------------------------

function ringPoint(ring, angle) {
  // Ring plane is perpendicular to its normal; build an in-plane basis.
  const ux = -ring.nz, uz = ring.nx; // horizontal in-plane axis
  return {
    x: ring.x + ux * Math.cos(angle) * RING_RADIUS,
    y: ring.y + Math.sin(angle) * RING_RADIUS,
    z: ring.z + uz * Math.cos(angle) * RING_RADIUS,
  };
}

function drawRing(ctx, project, ring, stateKind, t) {
  const pts = [];
  for (let i = 0; i <= 40; i++) pts.push(project(ringPoint(ring, i / 40 * Math.PI * 2)));
  if (pts.some((q) => !q)) return;
  const depth = pts[0].depth;
  const centre = project(ring);
  if (stateKind === 'next') {
    // Translucent disc + light pillar so the target reads at a glance.
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) ctx.lineTo(q.x, q.y);
    ctx.closePath();
    ctx.fillStyle = `rgba(255,196,84,${0.10 + 0.05 * Math.sin(t * 3.4)})`;
    ctx.fill();
    const groundY = terrainHeight(ring.x, ring.z);
    const foot = project({ x: ring.x, y: groundY, z: ring.z });
    if (foot && centre) {
      const grad = ctx.createLinearGradient(centre.x, centre.y, foot.x, foot.y);
      grad.addColorStop(0, 'rgba(255,205,110,0.34)');
      grad.addColorStop(1, 'rgba(255,205,110,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = clamp(2600 / depth, 2, 15);
      ctx.beginPath(); ctx.moveTo(centre.x, centre.y); ctx.lineTo(foot.x, foot.y); ctx.stroke();
    }
  }
  const colours = {
    next: 'rgba(255,205,92,0.98)',
    later: 'rgba(120,220,235,0.55)',
    done: 'rgba(120,235,160,0.35)',
  };
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const q of pts.slice(1)) ctx.lineTo(q.x, q.y);
  ctx.closePath();
  ctx.strokeStyle = colours[stateKind];
  ctx.lineWidth = clamp(1150 / depth, 2, 13);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = clamp(380 / depth, 1, 4);
  ctx.stroke();
  if (centre && stateKind === 'next') {
    const pulse = 5 + Math.sin(t * 3.4) * 1.6;
    ctx.beginPath(); ctx.arc(centre.x, centre.y, pulse, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,240,200,0.95)'; ctx.fill();
  }
}

function drawCargoTarget(ctx, project, t) {
  const c = WORLD.cargoTarget;
  const groundY = terrainHeight(c.x, c.z);
  const rings = [
    [c.radius, [240, 236, 224]], [c.radius * 0.72, [196, 62, 54]],
    [c.radius * 0.44, [240, 236, 224]], [c.radius * 0.2, [196, 62, 54]],
  ];
  for (const [rad, colour] of rings) {
    const pts = [];
    for (let i = 0; i <= 36; i++) {
      const a = i / 36 * Math.PI * 2;
      const x = c.x + Math.cos(a) * rad, z = c.z + Math.sin(a) * rad;
      pts.push(project({ x, y: terrainHeight(x, z) + 0.5, z }));
    }
    if (pts.some((q) => !q)) continue;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const q of pts.slice(1)) ctx.lineTo(q.x, q.y);
    ctx.closePath();
    ctx.fillStyle = css(colour, 0.92);
    ctx.fill();
  }
  // Orange smoke marking the meadow, drifting with the breeze.
  for (let i = 0; i < 9; i++) {
    const rise = ((t * 9 + i * 15) % 135);
    const q = project({ x: c.x + rise * 0.34, y: groundY + 4 + rise, z: c.z + rise * 0.12 });
    if (!q) continue;
    const rad = clamp((9 + rise * 0.24) / q.depth * 620, 2, 42);
    ctx.beginPath(); ctx.arc(q.x, q.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(240,128,58,${0.30 * (1 - rise / 150)})`;
    ctx.fill();
  }
}

let cloudSprites = null;
function makeCloudSprites() {
  const sprites = [];
  for (let v = 0; v < 3; v++) {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 150;
    const g = c.getContext('2d');
    for (let i = 0; i < 15; i++) {
      const x = 50 + cellHash(v, i, 3) * 220;
      const y = 62 + cellHash(v, i, 5) * 44;
      const r = 26 + cellHash(v, i, 7) * 42;
      const grad = g.createRadialGradient(x, y - r * 0.35, r * 0.1, x, y, r);
      grad.addColorStop(0, 'rgba(255,226,205,0.85)');
      grad.addColorStop(0.55, 'rgba(244,190,190,0.55)');
      grad.addColorStop(1, 'rgba(214,160,180,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    sprites.push(c);
  }
  return sprites;
}

function drawClouds(ctx, cam, project) {
  if (!cloudSprites) cloudSprites = makeCloudSprites();
  const sorted = [...cam.clouds].sort((a, b) =>
    Math.hypot(b.x - cam.pos.x, b.z - cam.pos.z) - Math.hypot(a.x - cam.pos.x, a.z - cam.pos.z));
  for (const cloud of sorted) {
    const q = project(cloud);
    if (!q || q.depth > 7500) continue;
    const wpx = cloud.r * 2.6 / q.depth * cam.focal;
    if (wpx < 24 || q.x < -wpx || q.x > cam.w + wpx || q.y < -wpx * 0.5 || q.y > cam.h) continue;
    const sprite = cloudSprites[Math.floor(cloud.seed) % cloudSprites.length];
    ctx.globalAlpha = clamp(1.05 - q.depth / 7500, 0.22, 0.8);
    ctx.drawImage(sprite, q.x - wpx / 2, q.y - wpx * 0.235, wpx, wpx * 0.47);
  }
  ctx.globalAlpha = 1;
}

function drawCrate(ctx, cam, project, crate) {
  const q = project(crate);
  if (!q) return;
  const s = clamp(2600 / q.depth, 4, 34);
  if (crate.chuteOpen) {
    ctx.beginPath();
    ctx.arc(q.x, q.y - s * 1.5, s * 1.35, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = '#e8763a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,44,34,0.7)';
    ctx.lineWidth = 1;
    for (const off of [-1.2, -0.4, 0.4, 1.2]) {
      ctx.beginPath();
      ctx.moveTo(q.x + off * s, q.y - s * 1.5);
      ctx.lineTo(q.x, q.y - s * 0.4);
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#9a6b3f';
  ctx.fillRect(q.x - s / 2, q.y - s / 2, s, s);
  ctx.strokeStyle = '#6e4a28';
  ctx.strokeRect(q.x - s / 2, q.y - s / 2, s, s);
  ctx.beginPath();
  ctx.moveTo(q.x - s / 2, q.y - s / 2); ctx.lineTo(q.x + s / 2, q.y + s / 2);
  ctx.moveTo(q.x + s / 2, q.y - s / 2); ctx.lineTo(q.x - s / 2, q.y + s / 2);
  ctx.stroke();
}

function drawParticles(ctx, cam, project, particles) {
  for (const pt of particles) {
    const q = project(pt);
    if (!q) continue;
    const lifeT = pt.life / pt.maxLife;
    const rad = clamp(pt.size * (1.6 - lifeT) / q.depth * cam.focal, 1, 60);
    ctx.beginPath();
    ctx.arc(q.x, q.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = pt.colour.replace('A', String((pt.alpha * lifeT).toFixed(3)));
    ctx.fill();
  }
}

// --- the whole scene --------------------------------------------------------

// state: { plane, scenery, mission, particles, t }
export function drawScene(ctx, state, w, h) {
  const { plane, scenery, mission, particles, t } = state;
  const cam = makeCamera(plane, w, h, t, plane.shake, state.camOpts || {});
  cam.clouds = scenery.clouds;
  const project = projector(cam);

  drawSky(ctx, cam, project, t);
  drawClouds(ctx, cam, project);
  drawTerrain(ctx, cam, project);
  drawRunway(ctx, cam, project, t);
  if (mission && mission.kind === 'cargo') drawCargoTarget(ctx, project, t);

  // Scenery sorted far-to-near as one list so the town overlaps correctly.
  const items = [];
  for (const b of scenery.buildings) items.push({ d: Math.hypot(b.x - cam.pos.x, b.z - cam.pos.z), draw: () => drawBox(ctx, cam, project, b) });
  for (const b of scenery.hangars) items.push({ d: Math.hypot(b.x - cam.pos.x, b.z - cam.pos.z), draw: () => drawBox(ctx, cam, project, b) });
  items.push({ d: Math.hypot(scenery.tower.x - cam.pos.x, scenery.tower.z - cam.pos.z), draw: () => drawTower(ctx, cam, project, scenery.tower, t) });
  items.push({ d: Math.hypot(scenery.lighthouse.x - cam.pos.x, scenery.lighthouse.z - cam.pos.z), draw: () => drawLighthouse(ctx, cam, project, scenery.lighthouse, t) });
  for (const boat of scenery.boats) items.push({ d: Math.hypot(boat.x - cam.pos.x, boat.z - cam.pos.z), draw: () => drawBoat(ctx, cam, project, boat) });
  for (const tree of nearbyTrees(cam)) items.push({ d: Math.hypot(tree.x - cam.pos.x, tree.z - cam.pos.z), draw: () => drawTree(ctx, cam, project, tree) });
  items.sort((a, b) => b.d - a.d);
  for (const item of items) if (item.d < 5400) item.draw();

  if (mission && mission.kind === 'rings') {
    RING_COURSE.forEach((ring, i) => {
      const kind = i < mission.ringIndex ? 'done' : i === mission.ringIndex ? 'next' : 'later';
      drawRing(ctx, project, ring, kind, t);
    });
  }
  if (mission && mission.crates) {
    for (const crate of mission.crates) if (!crate.landed) drawCrate(ctx, cam, project, crate);
  }

  drawAircraftShadow(ctx, plane, terrainHeight(plane.x, plane.z), project);
  drawParticles(ctx, cam, project, particles);
  if (!plane.crashed) drawAircraft(ctx, plane, project, t);
  return cam;
}

function drawTower(ctx, cam, project, tower, t) {
  const baseY = terrainHeight(tower.x, tower.z);
  const dist = Math.hypot(tower.x - cam.pos.x, tower.z - cam.pos.z);
  drawBox(ctx, cam, project, { x: tower.x, z: tower.z, w: 13, d: 13, h: tower.h - 8, rot: 0.2, hue: 0.62, roof: 0.4 });
  // Glass cab with a rotating beacon.
  const cabY = baseY + tower.h - 8;
  poly(ctx, project, [
    { x: tower.x - 8.5, y: cabY, z: tower.z - 8.5 }, { x: tower.x + 8.5, y: cabY, z: tower.z - 8.5 },
    { x: tower.x + 8.5, y: cabY + 7, z: tower.z - 8.5 }, { x: tower.x - 8.5, y: cabY + 7, z: tower.z - 8.5 },
  ], css(fogged([150, 205, 215], dist), 0.92));
  poly(ctx, project, [
    { x: tower.x - 9.5, y: cabY + 7, z: tower.z - 9.5 }, { x: tower.x + 9.5, y: cabY + 7, z: tower.z - 9.5 },
    { x: tower.x + 9.5, y: cabY + 8.4, z: tower.z + 9.5 }, { x: tower.x - 9.5, y: cabY + 8.4, z: tower.z + 9.5 },
  ], css(fogged([120, 70, 66], dist)));
  const beacon = project({ x: tower.x, y: cabY + 10.5, z: tower.z });
  if (beacon && Math.sin(t * 2.6) > 0.55) {
    const glow = ctx.createRadialGradient(beacon.x, beacon.y, 0, beacon.x, beacon.y, 13);
    glow.addColorStop(0, 'rgba(140,255,170,0.95)');
    glow.addColorStop(1, 'rgba(140,255,170,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(beacon.x, beacon.y, 13, 0, Math.PI * 2); ctx.fill();
  }
}
