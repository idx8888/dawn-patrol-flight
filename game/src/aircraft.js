// aircraft.js — drawing the patrol biplane as real projected geometry:
// tapered fuselage, staggered wings with struts, tail feathers, spinning
// prop disc, nav lights and a soft shadow that tracks the ground below.

const CREAM = '#f4e6c8';
const CRIMSON = '#b23a3a';
const TEAL = '#1f6f6b';
const DARK = '#3a2e28';

// Local axes: x = right wing, y = up, z = toward the tail (nose at -z).
// The basis turns those into world directions for heading/pitch/bank.
export function planeBasis(p) {
  const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
  const f = { x: Math.sin(p.heading) * cp, y: sp, z: -Math.cos(p.heading) * cp };
  const r0 = { x: Math.cos(p.heading), y: 0, z: Math.sin(p.heading) };
  const u0 = {
    x: r0.y * f.z - r0.z * f.y,
    y: r0.z * f.x - r0.x * f.z,
    z: r0.x * f.y - r0.y * f.x,
  };
  const cb = Math.cos(p.bank), sb = Math.sin(p.bank);
  const r = { x: r0.x * cb - u0.x * sb, y: r0.y * cb - u0.y * sb, z: r0.z * cb - u0.z * sb };
  const u = { x: r0.x * sb + u0.x * cb, y: r0.y * sb + u0.y * cb, z: r0.z * sb + u0.z * cb };
  return { f, r, u };
}

function toWorld(p, basis, lx, ly, lz) {
  return {
    x: p.x + basis.r.x * lx + basis.u.x * ly - basis.f.x * lz,
    y: p.y + basis.r.y * lx + basis.u.y * ly - basis.f.y * lz,
    z: p.z + basis.r.z * lx + basis.u.z * ly - basis.f.z * lz,
  };
}

// Shade a hex colour by a light factor (dawn sun from the east).
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) * k);
  const g = Math.min(255, ((n >> 8) & 255) * k);
  const b = Math.min(255, (n & 255) * k);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

// Build the list of flat-shaded faces. Each face: { pts (world), colour,
// light } where light is a precomputed facing factor for the dawn sun.
function buildFaces(p, basis, t) {
  const faces = [];
  const quad = (a, b, c, d, colour, light) => faces.push({
    pts: [a, b, c, d].map((v) => toWorld(p, basis, v[0], v[1], v[2])),
    colour, light,
  });
  const tri = (a, b, c, colour, light) => faces.push({
    pts: [a, b, c].map((v) => toWorld(p, basis, v[0], v[1], v[2])),
    colour, light,
  });

  // Fuselage: three tapered box sections from spinner to tail post.
  const sections = [
    { z: -3.9, w: 0.34, top: 0.42, bot: -0.42 },
    { z: -2.2, w: 0.58, top: 0.72, bot: -0.62 },
    { z: -0.2, w: 0.62, top: 0.78, bot: -0.66 },
    { z: 1.9, w: 0.44, top: 0.58, bot: -0.44 },
    { z: 3.9, w: 0.13, top: 0.30, bot: -0.10 },
  ];
  for (let i = 0; i < sections.length - 1; i++) {
    const a = sections[i], b = sections[i + 1];
    const paint = i === 0 ? CRIMSON : CREAM;
    quad([-a.w, a.top, a.z], [a.w, a.top, a.z], [b.w, b.top, b.z], [-b.w, b.top, b.z], paint, 1.12); // deck
    quad([a.w, a.top, a.z], [a.w, a.bot, a.z], [b.w, b.bot, b.z], [b.w, b.top, b.z], paint, 0.92);   // right flank
    quad([-a.w, a.bot, a.z], [-a.w, a.top, a.z], [-b.w, b.top, b.z], [-b.w, b.bot, b.z], paint, 0.66); // left flank
    quad([-a.w, a.bot, a.z], [a.w, a.bot, a.z], [b.w, b.bot, b.z], [-b.w, b.bot, b.z], paint, 0.5);  // belly
    // Teal cheatline along each flank.
    if (i >= 1) {
      quad([a.w + 0.012, 0.16, a.z], [a.w + 0.012, -0.06, a.z], [b.w + 0.012, -0.06, b.z], [b.w + 0.012, 0.16, b.z], TEAL, 0.95);
      quad([-a.w - 0.012, -0.06, a.z], [-a.w - 0.012, 0.16, a.z], [-b.w - 0.012, 0.16, b.z], [-b.w - 0.012, -0.06, b.z], TEAL, 0.7);
    }
  }

  // Cockpit coaming and windscreen, pilot's scarf streaming in the slipstream.
  quad([-0.4, 0.8, 0.15], [0.4, 0.8, 0.15], [0.34, 0.86, 1.25], [-0.34, 0.86, 1.25], DARK, 0.9);
  quad([-0.38, 0.82, 0.05], [0.38, 0.82, 0.05], [0.3, 1.18, 0.42], [-0.3, 1.18, 0.42], '#bfe3ea', 1.25);
  const scarfWave = Math.sin(t * 9) * 0.14;
  quad([0.05, 0.95, 0.95], [0.3, 0.9, 0.95], [0.42 + scarfWave, 0.72, 2.1], [0.12 + scarfWave, 0.8, 2.1], '#e8b13c', 1.0);

  // Upper wing (span 11) and lower wing (span 9.4), slight dihedral,
  // crimson tips and roundels painted as flat discs on the top surface.
  const wing = (span, y, z, chord, dihedral) => {
    for (const side of [-1, 1]) {
      const tipY = y + Math.abs(span / 2) * dihedral;
      const root = [0, y, z], tip = [side * span / 2, tipY, z];
      quad(root, tip, [tip[0], tipY, z + chord], [0, y, z + chord], CREAM, 1.14);
      quad([0, y, z + chord], [tip[0], tipY, z + chord], [tip[0], tipY - 0.09, z + chord], [0, y - 0.09, z + chord], CREAM, 0.55);
      const tx = side * (span / 2 - 1.15);
      const ty = y + Math.abs(tx) * dihedral;
      quad([tx, ty + 0.012, z], [tip[0], tipY + 0.012, z], [tip[0], tipY + 0.012, z + chord], [tx, ty + 0.012, z + chord], CRIMSON, 1.1);
      // Roundel: concentric discs approximated by 10-gons in the wing plane.
      for (const [rad, col] of [[0.52, TEAL], [0.34, CREAM], [0.17, CRIMSON]]) {
        const cx = side * (span / 2 - 2.1), cz = z + chord / 2;
        const cy = y + Math.abs(cx) * dihedral + 0.02;
        const pts = [];
        for (let k = 0; k < 10; k++) {
          const a = k / 10 * Math.PI * 2;
          pts.push(toWorld(p, basis, cx + Math.cos(a) * rad, cy + Math.abs(Math.cos(a) * rad) * dihedral * side * side, cz + Math.sin(a) * rad));
        }
        faces.push({ pts, colour: col, light: 1.12 });
      }
    }
  };
  wing(11, 1.32, -1.15, 1.7, 0.045);
  wing(9.4, -0.52, -0.75, 1.55, 0.06);

  // Cabane and interplane struts — thin dark quads that read as rigging.
  const strut = (a, b) => {
    const w = 0.045;
    quad([a[0] - w, a[1], a[2]], [a[0] + w, a[1], a[2]], [b[0] + w, b[1], b[2]], [b[0] - w, b[1], b[2]], DARK, 0.7);
  };
  for (const side of [-1, 1]) {
    strut([side * 0.5, 0.7, -0.9], [side * 0.9, 1.36, -1.0]);
    strut([side * 0.5, 0.7, 0.2], [side * 0.9, 1.36, 0.3]);
    for (const sx of [2.2, 3.9]) {
      const topY = 1.32 + sx * 0.045, botY = -0.52 + sx * 0.06;
      strut([side * sx, botY, -0.55], [side * sx, topY, -0.95]);
      strut([side * sx, botY, 0.55], [side * sx, topY, 0.35]);
    }
  }

  // Tail: stabiliser, elevators, fin and rudder with a crimson flash.
  for (const side of [-1, 1]) {
    quad([0, 0.34, 3.15], [side * 1.9, 0.4, 3.3], [side * 1.9, 0.4, 4.25], [0, 0.34, 4.3], CREAM, 1.1);
    quad([side * 1.35, 0.415, 3.26], [side * 1.9, 0.415, 3.3], [side * 1.9, 0.415, 4.25], [side * 1.35, 0.415, 4.28], CRIMSON, 1.08);
  }
  quad([-0.05, 0.3, 3.2], [-0.05, 1.55, 3.75], [-0.05, 1.5, 4.35], [-0.05, 0.3, 4.35], CRIMSON, 0.8);
  quad([0.05, 0.3, 4.35], [0.05, 1.5, 4.35], [0.05, 1.55, 3.75], [0.05, 0.3, 3.2], CRIMSON, 1.0);
  tri([-0.06, 0.95, 3.62], [-0.06, 1.52, 3.78], [-0.06, 0.95, 4.3], CREAM, 0.85);
  tri([0.06, 0.95, 4.3], [0.06, 1.52, 3.78], [0.06, 0.95, 3.62], CREAM, 1.02);

  // Fixed landing gear: legs, axle fairing and two spoked wheels.
  for (const side of [-1, 1]) {
    strut([side * 0.45, -0.55, -1.5], [side * 1.05, -1.55, -1.15]);
    strut([side * 0.45, -0.55, -0.35], [side * 1.05, -1.55, -1.15]);
    const cx = side * 1.12, cy = -1.62, cz = -1.15, rad = 0.46;
    const pts = [];
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2;
      pts.push(toWorld(p, basis, cx, cy + Math.cos(a) * rad, cz + Math.sin(a) * rad));
    }
    faces.push({ pts, colour: '#26221f', light: 0.9 });
    const hub = [];
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2;
      hub.push(toWorld(p, basis, cx + side * 0.03, cy + Math.cos(a) * 0.18, cz + Math.sin(a) * 0.18));
    }
    faces.push({ pts: hub, colour: CRIMSON, light: 1.0 });
  }
  quad([-1.05, -1.5, -1.32], [1.05, -1.5, -1.32], [1.05, -1.62, -0.98], [-1.05, -1.62, -0.98], CRIMSON, 0.8);

  return faces;
}

// Draw the aeroplane. `project` maps a world point to {x, y, depth} or null.
export function drawAircraft(ctx, p, project, t) {
  const basis = planeBasis(p);
  const faces = buildFaces(p, basis, t);
  const drawn = [];
  for (const face of faces) {
    const pts = face.pts.map(project);
    if (pts.some((q) => !q)) continue;
    const depth = pts.reduce((s, q) => s + q.depth, 0) / pts.length;
    drawn.push({ pts, colour: shade(face.colour, face.light), depth });
  }
  drawn.sort((a, b) => b.depth - a.depth);
  for (const d of drawn) {
    ctx.beginPath();
    ctx.moveTo(d.pts[0].x, d.pts[0].y);
    for (let i = 1; i < d.pts.length; i++) ctx.lineTo(d.pts[i].x, d.pts[i].y);
    ctx.closePath();
    ctx.fillStyle = d.colour;
    ctx.fill();
    ctx.strokeStyle = 'rgba(58,38,28,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Propeller: translucent disc plus two blurred blades and the spinner.
  const nose = toWorld(p, basis, 0, 0, -4.05);
  const discPts = [];
  for (let k = 0; k < 24; k++) {
    const a = k / 24 * Math.PI * 2;
    discPts.push(project(toWorld(p, basis, Math.cos(a) * 1.55, Math.sin(a) * 1.55, -4.02)));
  }
  if (discPts.every(Boolean)) {
    ctx.beginPath();
    ctx.moveTo(discPts[0].x, discPts[0].y);
    for (const q of discPts.slice(1)) ctx.lineTo(q.x, q.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(240,230,210,0.13)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,230,210,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  const hub = project(nose);
  if (hub) {
    for (const off of [0, Math.PI]) {
      const a = p.propAngle + off;
      const tip = project(toWorld(p, basis, Math.cos(a) * 1.5, Math.sin(a) * 1.5, -4.06));
      if (tip) {
        ctx.beginPath();
        ctx.moveTo(hub.x, hub.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.strokeStyle = 'rgba(70,48,32,0.55)';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    }
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = CRIMSON;
    ctx.fill();
  }

  // Navigation lights: red port, green starboard, white tail strobe.
  const lights = [
    { at: [-5.5, 1.57, -0.3], colour: '#ff4a3c' },
    { at: [5.5, 1.57, -0.3], colour: '#3cff7a' },
  ];
  if (Math.sin(t * 4.4) > 0.72) lights.push({ at: [0, 0.4, 4.38], colour: '#ffffff' });
  for (const l of lights) {
    const q = project(toWorld(p, basis, l.at[0], l.at[1], l.at[2]));
    if (!q) continue;
    const glow = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, 13);
    glow.addColorStop(0, l.colour);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(q.x, q.y, 13, 0, Math.PI * 2);
    ctx.fill();
  }
}

// The aeroplane's shadow on the terrain — the pilot's height gauge.
export function drawAircraftShadow(ctx, p, groundY, project) {
  const agl = p.y - groundY;
  if (agl > 420) return;
  const basis = planeBasis({ ...p, pitch: 0, bank: p.bank * 0.6 });
  const sunShift = Math.min(agl * 0.55, 190);
  const flat = { x: p.x - sunShift, y: groundY + 0.6, z: p.z + sunShift * 0.35 };
  const shape = [
    [-5.5, -0.3], [-0.7, -0.5], [-0.45, -3.9], [0.45, -3.9], [0.7, -0.5],
    [5.5, -0.3], [5.5, 1.0], [0.8, 0.9], [1.9, 4.0], [-1.9, 4.0], [-0.8, 0.9], [-5.5, 1.0],
  ];
  const pts = shape.map(([lx, lz]) => project({
    x: flat.x + basis.r.x * lx - basis.f.x * lz,
    y: flat.y,
    z: flat.z + basis.r.z * lx - basis.f.z * lz,
  }));
  if (pts.some((q) => !q)) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const q of pts.slice(1)) ctx.lineTo(q.x, q.y);
  ctx.closePath();
  ctx.fillStyle = `rgba(24,20,36,${Math.max(0.05, 0.34 - agl / 1400)})`;
  ctx.fill();
}
