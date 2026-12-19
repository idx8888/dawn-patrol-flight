// hud.js — lit instruments over the dawn: compass strip, airspeed and
// altitude tapes, artificial horizon, throttle/fuel/hull gauges, minimap,
// objective banner and target marker — plus title, pause, help and
// debrief screens. Everything is canvas-drawn so screenshots show the
// exact game a pilot sees.

import { WORLD, RING_COURSE, coastX } from './world.js';
import { compassDegrees } from './plane.js';
import { projector } from './render.js';
import { formatTime, missionStars } from './missions.js';

const INK = '#ffe9c4';
const AMBER = '#ffc454';
const CYAN = '#8fe3f2';
const PANEL = 'rgba(18,22,40,0.66)';
const PANEL_EDGE = 'rgba(255,196,84,0.55)';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function label(ctx, text, x, y, size = 13, colour = CYAN, align = 'left') {
  ctx.font = `700 ${size}px "Trebuchet MS", Verdana, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

function bigNumber(ctx, text, x, y, size = 40, colour = INK, align = 'left') {
  ctx.font = `800 ${size}px "Trebuchet MS", Verdana, sans-serif`;
  ctx.textAlign = align;
  ctx.shadowColor = 'rgba(255,170,60,0.55)';
  ctx.shadowBlur = 9;
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = 0;
}

// --- in-flight instruments --------------------------------------------------

function drawCompass(ctx, plane, mission, w) {
  const cx = w / 2, y = 16, stripW = 470, stripH = 44;
  panel(ctx, cx - stripW / 2, y, stripW, stripH, 10);
  const hdg = compassDegrees(plane);
  const pxPerDeg = stripW / 120;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cx - stripW / 2 + 4, y + 3, stripW - 8, stripH - 6, 8);
  ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -75; d <= 75; d += 5) {
    const deg = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const offset = ((deg - hdg + 540) % 360) - 180;
    const x = cx + offset * pxPerDeg;
    if (deg % 45 === 0) {
      label(ctx, names[deg], x, y + 30, 19, deg === 0 ? AMBER : INK, 'center');
    } else if (deg % 30 === 0) {
      label(ctx, String(deg / 10).padStart(2, '0'), x, y + 28, 13, CYAN, 'center');
    } else if (deg % 15 === 0) {
      ctx.fillStyle = 'rgba(255,233,196,0.75)';
      ctx.fillRect(x - 0.75, y + 18, 1.5, 12);
    } else {
      ctx.fillStyle = 'rgba(255,233,196,0.5)';
      ctx.fillRect(x - 0.75, y + 22, 1.5, 8);
    }
  }
  // Gold bug marking the bearing to the current objective.
  if (mission && mission.target) {
    const bearing = (Math.atan2(mission.target.x - plane.x, -(mission.target.z - plane.z)) * 180 / Math.PI + 360) % 360;
    const offset = ((bearing - hdg + 540) % 360) - 180;
    const bx = cx + Math.max(-stripW / 2 + 12, Math.min(stripW / 2 - 12, offset * pxPerDeg));
    ctx.beginPath();
    ctx.moveTo(bx, y + stripH - 4);
    ctx.lineTo(bx - 7, y + stripH - 15);
    ctx.lineTo(bx + 7, y + stripH - 15);
    ctx.closePath();
    ctx.fillStyle = AMBER;
    ctx.fill();
  }
  ctx.restore();
  // Centre caret + digital heading beneath.
  ctx.beginPath();
  ctx.moveTo(cx, y + 2); ctx.lineTo(cx - 7, y - 6); ctx.lineTo(cx + 7, y - 6);
  ctx.closePath();
  ctx.fillStyle = AMBER;
  ctx.fill();
  panel(ctx, cx - 66, y + stripH + 5, 132, 34, 8);
  label(ctx, 'HDG', cx - 54, y + stripH + 28, 11, CYAN, 'left');
  bigNumber(ctx, `${String(Math.round(hdg)).padStart(3, '0')}°`, cx + 22, y + stripH + 31, 24, INK, 'center');
}

function drawSpeedAltitude(ctx, plane, w, h) {
  const knots = plane.speed * 1.944;
  const feet = Math.max(0, plane.y * 3.281);
  // Airspeed, left.
  panel(ctx, 18, h / 2 - 86, 128, 118);
  label(ctx, 'AIRSPEED', 32, h / 2 - 58, 12);
  bigNumber(ctx, String(Math.round(knots)), 32, h / 2 - 12, 46);
  label(ctx, 'KNOTS', 32, h / 2 + 12, 12, AMBER);
  ctx.fillStyle = 'rgba(255,233,196,0.18)';
  ctx.fillRect(32, h / 2 + 20, 100, 6);
  ctx.fillStyle = knots < 45 ? '#ff6a55' : CYAN;
  ctx.fillRect(32, h / 2 + 20, Math.min(100, knots / 180 * 100), 6);
  // Altitude, right, with vertical-speed arrow.
  panel(ctx, w - 146, h / 2 - 86, 128, 118);
  label(ctx, 'ALTITUDE', w - 132, h / 2 - 58, 12);
  bigNumber(ctx, String(Math.round(feet)), w - 132, h / 2 - 12, 40);
  label(ctx, 'FEET', w - 132, h / 2 + 12, 12, AMBER);
  const fpm = Math.round(plane.vy * 196.85);
  label(ctx, `${fpm >= 0 ? '▲' : '▼'} ${Math.abs(fpm)} fpm`, w - 132, h / 2 + 27, 13, fpm < -500 ? '#ff6a55' : CYAN);
}

function drawHorizon(ctx, plane, x, y, r) {
  panel(ctx, x - r - 8, y - r - 8, (r + 8) * 2, (r + 8) * 2, 14);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-plane.bank);
  const pitchPx = plane.pitch * r * 1.5;
  ctx.fillStyle = '#5d7fb8';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a5f3d';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#ffe9c4';
  ctx.fillRect(-r * 1.6, pitchPx - 1.2, r * 3.2, 2.4);
  ctx.strokeStyle = 'rgba(255,233,196,0.75)';
  ctx.lineWidth = 1.6;
  for (const a of [-0.35, -0.18, 0.18, 0.35]) {
    const ly = pitchPx - a * r * 1.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, ly); ctx.lineTo(r * 0.42, ly);
    ctx.stroke();
  }
  ctx.restore();
  // Fixed aircraft symbol.
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.62, y); ctx.lineTo(x - r * 0.2, y); ctx.lineTo(x - r * 0.2, y + 6);
  ctx.moveTo(x + r * 0.62, y); ctx.lineTo(x + r * 0.2, y); ctx.lineTo(x + r * 0.2, y + 6);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = AMBER;
  ctx.fill();
  label(ctx, 'ATTITUDE', x, y + r + 24, 11, CYAN, 'center');
}

function gauge(ctx, x, y, w, name, value, colour) {
  label(ctx, name, x, y + 4, 12, CYAN);
  ctx.fillStyle = 'rgba(255,233,196,0.16)';
  ctx.beginPath(); ctx.roundRect(x + 52, y - 8, w, 13, 6); ctx.fill();
  ctx.fillStyle = colour;
  if (value > 0.01) {
    ctx.beginPath(); ctx.roundRect(x + 52, y - 8, Math.max(10, w * Math.min(1, value)), 13, 6); ctx.fill();
  }
  label(ctx, `${Math.round(value * 100)}%`, x + 58 + w, y + 4, 13, INK);
}

function drawGauges(ctx, plane, w, h) {
  const x = w - 300, y = h - 118;
  panel(ctx, x - 14, y - 26, 282, 104);
  gauge(ctx, x, y, 150, 'THR', plane.throttle, AMBER);
  gauge(ctx, x, y + 30, 150, 'FUEL', plane.fuel, plane.fuel < 0.18 ? '#ff6a55' : '#9fe870');
  gauge(ctx, x, y + 60, 150, 'HULL', plane.hull, plane.hull < 0.4 ? '#ff6a55' : CYAN);
}

function drawMinimap(ctx, plane, mission, x, y, size) {
  panel(ctx, x - 8, y - 8, size + 16, size + 16, 14);
  const worldToMap = (wx, wz) => ({
    x: x + (wx + 2700) / 6100 * size,
    y: y + (wz + 3300) / 6000 * size,
  });
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 9);
  ctx.clip();
  ctx.fillStyle = '#2c6b7d';
  ctx.fillRect(x, y, size, size);
  // Landmass east of the coastline.
  ctx.beginPath();
  for (let wz = -3300; wz <= 2700; wz += 200) {
    const p = worldToMap(coastX(wz), wz);
    if (wz === -3300) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
  ctx.lineTo(x + size, y + size);
  ctx.lineTo(x + size, y);
  ctx.closePath();
  ctx.fillStyle = '#7d9c52';
  ctx.fill();
  // Mountain shading in the north-east.
  ctx.fillStyle = 'rgba(140,128,118,0.75)';
  for (const [mx, mz, mr] of [[2900, -2200, 46], [3300, -900, 52], [3000, 500, 44], [1500, -3200, 38]]) {
    const p = worldToMap(mx, mz);
    ctx.beginPath(); ctx.arc(p.x, p.y, mr, 0, Math.PI * 2); ctx.fill();
  }
  // Town, runway, rings, target.
  const town = worldToMap(WORLD.town.x, WORLD.town.z);
  ctx.fillStyle = '#f0d9ae';
  ctx.beginPath(); ctx.arc(town.x, town.y, 9, 0, Math.PI * 2); ctx.fill();
  const rA = worldToMap(WORLD.runway.x, WORLD.runway.zNorth);
  const rB = worldToMap(WORLD.runway.x, WORLD.runway.zSouth);
  ctx.strokeStyle = '#f5f0e4';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(rA.x, rA.y); ctx.lineTo(rB.x, rB.y); ctx.stroke();
  if (mission && mission.kind === 'rings') {
    RING_COURSE.forEach((ring, i) => {
      const p = worldToMap(ring.x, ring.z);
      ctx.beginPath(); ctx.arc(p.x, p.y, i === mission.ringIndex ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = i < mission.ringIndex ? '#78eba0' : i === mission.ringIndex ? AMBER : 'rgba(143,227,242,0.8)';
      ctx.fill();
    });
  }
  if (mission && mission.target) {
    const p = worldToMap(mission.target.x, mission.target.z);
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, Math.PI * 2); ctx.stroke();
  }
  // The patrol plane as a heading arrow.
  const pp = worldToMap(plane.x, plane.z);
  ctx.save();
  ctx.translate(pp.x, pp.y);
  ctx.rotate(plane.heading);
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fillStyle = '#fff3d0';
  ctx.fill();
  ctx.strokeStyle = '#b23a3a';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  label(ctx, 'N ↑', x + size - 26, y + 18, 13, INK);
}

function drawObjective(ctx, mission, t) {
  panel(ctx, 18, 16, 348, 102);
  label(ctx, mission.def.name.toUpperCase(), 34, 42, 15, AMBER);
  ctx.font = '600 16px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  wrapText(ctx, mission.objective, 34, 66, 318, 20, 2);
  label(ctx, `SCORE ${mission.score}`, 34, 106, 14, CYAN);
  label(ctx, `TIME ${formatTime(mission.time)}${mission.def.par ? ` / PAR ${formatTime(mission.def.par)}` : ''}`, 196, 106, 14, CYAN);
  if (mission.banner && t < mission.bannerUntil) {
    ctx.font = '800 30px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(mission.banner, 640, 168);
    ctx.shadowBlur = 0;
  }
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = text.split(' ');
  let line = '', lines = 0;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      lines += 1;
      line = word;
      if (lines >= maxLines) return;
    } else line = trial;
  }
  if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lineHeight);
}

function drawTargetMarker(ctx, plane, mission, cam, w, h) {
  if (!mission || !mission.target || !cam) return;
  const project = projector(cam);
  const q = project(mission.target);
  const dist = Math.round(Math.hypot(mission.target.x - plane.x, mission.target.z - plane.z));
  const onScreen = q && q.x > 70 && q.x < w - 70 && q.y > 120 && q.y < h - 70;
  if (onScreen) {
    ctx.save();
    ctx.translate(q.x, q.y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(-11, -11, 22, 22);
    ctx.restore();
    label(ctx, `${mission.target.label} · ${dist} m`, q.x, q.y - 24, 14, AMBER, 'center');
    return;
  }
  // Off-screen: an arrow at the edge pointing the way to turn.
  const bearing = Math.atan2(mission.target.x - plane.x, -(mission.target.z - plane.z));
  let rel = bearing - plane.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const ax = w / 2 + Math.sin(rel) * (w / 2 - 86);
  const ay = h / 2 - Math.cos(rel) * (h / 2 - 120) * 0.62;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(rel);
  ctx.beginPath();
  ctx.moveTo(0, -17); ctx.lineTo(12, 10); ctx.lineTo(0, 4); ctx.lineTo(-12, 10);
  ctx.closePath();
  ctx.fillStyle = AMBER;
  ctx.fill();
  ctx.restore();
  label(ctx, `${mission.target.label} ${dist} m`, ax, ay + 34, 14, AMBER, 'center');
}

function drawWarnings(ctx, plane, state, w, t) {
  const warnings = [];
  if (plane.stalled && !plane.onGround) warnings.push(['STALL — nose down, add throttle', '#ff5a45']);
  else if (state.pullUp) warnings.push(['PULL UP — terrain', '#ff5a45']);
  if (plane.fuel < 0.16 && plane.engineOn) warnings.push(['LOW FUEL — land to refuel', AMBER]);
  if (!plane.engineOn && !plane.onGround) warnings.push(['ENGINE OUT — glide to the runway', '#ff5a45']);
  if (plane.hull < 0.4) warnings.push(['HULL CRITICAL — land gently', '#ff5a45']);
  warnings.forEach(([text, colour], i) => {
    if (Math.sin(t * 7) < -0.55 && i === 0) return; // flash the worst one
    const y = 128 + i * 36;
    ctx.font = '800 21px "Trebuchet MS", Verdana, sans-serif';
    const tw = ctx.measureText(text).width;
    panel(ctx, w / 2 - tw / 2 - 16, y - 24, tw + 32, 34, 8);
    ctx.textAlign = 'center';
    ctx.fillStyle = colour;
    ctx.fillText(text, w / 2, y);
  });
  if (state.servicing) {
    label(ctx, 'REFUELLING + PATCHING HULL…', w / 2, 196, 16, '#9fe870', 'center');
  }
}

// The full in-flight HUD. state: { plane, mission, t, pullUp, servicing, muted }
export function drawHud(ctx, state, cam, w, h) {
  const { plane, mission, t } = state;
  drawObjective(ctx, mission, t);
  drawCompass(ctx, plane, mission, w);
  drawSpeedAltitude(ctx, plane, w, h);
  drawMinimap(ctx, plane, mission, 26, h - 218, 192);
  drawHorizon(ctx, plane, 292, h - 122, 54);
  drawGauges(ctx, plane, w, h);
  drawTargetMarker(ctx, plane, mission, cam, w, h);
  drawWarnings(ctx, plane, state, w, t);
  // Flight-path marker at screen centre.
  ctx.strokeStyle = 'rgba(255,233,196,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(w / 2, h / 2 - 26, 9, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w / 2 - 26, h / 2 - 26); ctx.lineTo(w / 2 - 12, h / 2 - 26);
  ctx.moveTo(w / 2 + 12, h / 2 - 26); ctx.lineTo(w / 2 + 26, h / 2 - 26);
  ctx.stroke();
  label(ctx, 'W/S throttle · ←→ bank · ↑↓ pitch · SPACE drop · B brake · P pause · H help · M mute' + (state.muted ? ' (muted)' : ''),
    w / 2, h - 12, 13, 'rgba(255,233,196,0.75)', 'center');
}

// --- screens ----------------------------------------------------------------

function button(ctx, x, y, w, h, text, hot) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 11);
  ctx.fillStyle = hot ? 'rgba(255,180,80,0.92)' : 'rgba(24,30,54,0.82)';
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.font = '800 18px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = hot ? '#38220e' : INK;
  ctx.fillText(text, x + w / 2, y + h / 2 + 6);
  return { x, y, w, h };
}

export function drawTitle(ctx, missions, mouse, w, h, t) {
  // Soft top scrim so the title reads over the sky; the plane stays visible.
  const grad = ctx.createLinearGradient(0, 0, 0, 300);
  grad.addColorStop(0, 'rgba(16,18,38,0.55)');
  grad.addColorStop(1, 'rgba(16,18,38,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, 300);

  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 12;
  ctx.font = '900 84px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#ffe9c4';
  ctx.fillText('DAWN PATROL', w / 2, 108);
  ctx.shadowBlur = 6;
  ctx.font = '700 23px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = AMBER;
  ctx.fillText('First light over the harbour — rings, cargo and one careful landing', w / 2, 146);
  ctx.shadowBlur = 0;

  // Mission cards along the bottom.
  const cardW = 292, cardH = 154, gap = 18;
  const totalW = cardW * 4 + gap * 3;
  const startX = (w - totalW) / 2, y = h - cardH - 54;
  const buttons = [];
  missions.forEach((m, i) => {
    const x = startX + i * (cardW + gap);
    const hot = mouse.x >= x && mouse.x <= x + cardW && mouse.y >= y && mouse.y <= y + cardH;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 14);
    ctx.fillStyle = hot ? 'rgba(46,40,66,0.94)' : 'rgba(18,22,40,0.82)';
    ctx.fill();
    ctx.strokeStyle = hot ? AMBER : PANEL_EDGE;
    ctx.lineWidth = hot ? 2.4 : 1.4;
    ctx.stroke();
    label(ctx, `${i + 1}`, x + 20, y + 38, 15, CYAN);
    ctx.font = '800 25px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.fillText(m.name, x + 44, y + 40);
    ctx.font = '600 15.5px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = 'rgba(255,233,196,0.88)';
    wrapText(ctx, m.blurb, x + 20, y + 72, cardW - 40, 21, 4);
    label(ctx, hot ? 'CLICK TO FLY ▸' : 'click or press ' + (i + 1), x + 20, y + cardH - 16, 13, hot ? AMBER : CYAN);
    buttons.push({ id: `mission:${m.id}`, x, y, w: cardW, h: cardH });
  });

  label(ctx, 'W/S throttle · arrow keys / A,D fly · hold mouse to steer · SPACE drop cargo · B brake',
    w / 2, h - 24, 15, 'rgba(255,233,196,0.9)', 'center');
  void t;
  return buttons;
}

export function drawPause(ctx, mouse, w, h) {
  ctx.fillStyle = 'rgba(12,14,30,0.55)';
  ctx.fillRect(0, 0, w, h);
  panel(ctx, w / 2 - 230, h / 2 - 190, 460, 380, 18);
  ctx.textAlign = 'center';
  ctx.font = '900 42px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = INK;
  ctx.fillText('PAUSED', w / 2, h / 2 - 122);
  ctx.font = '600 16px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,233,196,0.85)';
  ctx.fillText('The dawn waits for no pilot — well, except now.', w / 2, h / 2 - 92);
  const buttons = [];
  const defs = [['resume', 'Resume flight'], ['restart', 'Restart sortie'], ['missions', 'Change mission']];
  defs.forEach(([id, text], i) => {
    const x = w / 2 - 150, y = h / 2 - 58 + i * 66;
    const hot = mouse.x >= x && mouse.x <= x + 300 && mouse.y >= y && mouse.y <= y + 52;
    const rect = button(ctx, x, y, 300, 52, text, hot);
    buttons.push({ id, ...rect });
  });
  label(ctx, 'P / Esc resume · R restart · H help', w / 2, h / 2 + 162, 14, CYAN, 'center');
  return buttons;
}

export function drawHelp(ctx, w, h) {
  ctx.fillStyle = 'rgba(12,14,30,0.55)';
  ctx.fillRect(0, 0, w, h);
  panel(ctx, w / 2 - 330, h / 2 - 252, 660, 504, 18);
  ctx.textAlign = 'center';
  ctx.font = '900 38px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = INK;
  ctx.fillText('HOW TO FLY', w / 2, h / 2 - 196);
  const rows = [
    ['W / S  (or Shift / Ctrl)', 'Throttle up / down'],
    ['← →  or  A / D', 'Bank left / right — banked wings turn the plane'],
    ['↑ / ↓', 'Climb / descend'],
    ['Hold mouse + move', 'Steer with the pointer as a stick'],
    ['SPACE', 'Drop a cargo crate (Cargo Drop)'],
    ['B', 'Wheel brakes on the ground'],
    ['P or Esc', 'Pause'],
    ['H', 'This help'],
    ['M', 'Mute sound'],
    ['R', 'Restart the sortie'],
  ];
  rows.forEach(([key, what], i) => {
    const y = h / 2 - 148 + i * 36;
    label(ctx, key, w / 2 - 290, y, 16, AMBER);
    label(ctx, what, w / 2 - 36, y, 16, INK);
  });
  ctx.font = '600 15.5px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,233,196,0.88)';
  ctx.textAlign = 'center';
  ctx.fillText('Watch the airspeed: below about 45 knots the wing stalls. Fuel burns with throttle —', w / 2, h / 2 + 196);
  ctx.fillText('land on the runway and stop to refuel and patch the hull. Gentle arrivals keep her whole.', w / 2, h / 2 + 220);
  label(ctx, 'Press H or Esc to close', w / 2, h / 2 + 248 - 4, 14, CYAN, 'center');
}

export function drawDebrief(ctx, mission, plane, mouse, w, h) {
  ctx.fillStyle = 'rgba(12,14,30,0.45)';
  ctx.fillRect(0, 0, w, h);
  panel(ctx, w / 2 - 320, h / 2 - 232, 640, 464, 18);
  ctx.textAlign = 'center';
  label(ctx, mission.def.name.toUpperCase() + ' — DEBRIEF', w / 2, h / 2 - 178, 15, CYAN, 'center');
  ctx.font = '900 40px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = mission.success ? '#ffe9a8' : '#ff9a85';
  wrapTextCentered(ctx, mission.headline, w / 2, h / 2 - 128, 560, 44);
  // Stars.
  const stars = missionStars(mission);
  for (let i = 0; i < 3; i++) {
    drawStar(ctx, w / 2 + (i - 1) * 74, h / 2 - 38, 27, i < stars ? AMBER : 'rgba(255,233,196,0.22)');
  }
  bigNumber(ctx, `SCORE ${mission.score}`, w / 2, h / 2 + 34, 38, INK, 'center');
  ctx.font = '600 17px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,233,196,0.92)';
  wrapTextCentered(ctx, mission.detail, w / 2, h / 2 + 72, 540, 24);
  label(ctx, `Time ${formatTime(mission.time)} · Hull ${Math.round(plane.hull * 100)}% · Fuel ${Math.round(plane.fuel * 100)}%`,
    w / 2, h / 2 + 128, 15, CYAN, 'center');
  const buttons = [];
  const defs = [['restart', 'Fly it again (R)'], ['missions', 'Change mission']];
  defs.forEach(([id, text], i) => {
    const x = w / 2 - 316 + i * 322, y = h / 2 + 152;
    const hot = mouse.x >= x && mouse.x <= x + 310 && mouse.y >= y && mouse.y <= y + 54;
    const rect = button(ctx, x, y, 310, 54, text, hot);
    buttons.push({ id, ...rect });
  });
  return buttons;
}

function wrapTextCentered(ctx, text, cx, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '', lines = 0;
  ctx.textAlign = 'center';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, cx, y + lines * lineHeight);
      lines += 1;
      line = word;
    } else line = trial;
  }
  if (line) ctx.fillText(line, cx, y + lines * lineHeight);
}

function drawStar(ctx, cx, cy, r, colour) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = colour;
  ctx.fill();
}
