// main.js — Dawn Patrol boot and game loop: title, flying, pause, help
// and debrief states; particle effects; mission wiring; and the fixed
// ?shot= scenes used for the entry screenshots.

import { buildScenery, terrainHeight } from './world.js';
import { createPlane, stepPlane, serviceOnRunway } from './plane.js';
import { drawScene } from './render.js';
import { drawHud, drawTitle, drawPause, drawHelp, drawDebrief } from './hud.js';
import { MISSIONS, createMission, missionStart, updateMission } from './missions.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
if (!ctx) document.body.classList.add('no-canvas');
const W = canvas.width, H = canvas.height;

const scenery = buildScenery();
const input = createInput(canvas);
const audio = createAudio();

const game = {
  state: 'title',           // title | flying | paused | help | debrief
  plane: createPlane(),
  mission: createMission('rings'),
  particles: [],
  t: 0,
  buttons: [],
  endTimer: -1,
  pullUp: false,
  servicing: false,
  shot: null,
};

function resetPlaneForMission(id) {
  const start = missionStart(id);
  const p = createPlane();
  Object.assign(p, start);
  p.fuel = 1;
  p.hull = 1;
  game.plane = p;
  game.mission = createMission(id);
  game.particles = [];
  game.endTimer = -1;
}

function startMission(id) {
  resetPlaneForMission(id);
  game.state = 'flying';
  audio.unlock();
  audio.click();
}

function toTitle() {
  game.state = 'title';
  game.mission = createMission('rings');
  const p = createPlane();
  Object.assign(p, { x: 520, y: 275, z: 1520, heading: -0.62, pitch: 0.02, bank: 0.24, speed: 47, throttle: 0.7, onGround: false });
  game.plane = p;
  game.particles = [];
  audio.silence();
}

// --- particles --------------------------------------------------------------

function spawnParticle(pt) {
  if (game.particles.length < 420) game.particles.push(pt);
}

function exhaustPuff(plane, smoky) {
  const back = 4.4;
  spawnParticle({
    x: plane.x - Math.sin(plane.heading) * back + (Math.random() - 0.5) * 0.7,
    y: plane.y - 0.4 + (Math.random() - 0.5) * 0.5,
    z: plane.z + Math.cos(plane.heading) * back + (Math.random() - 0.5) * 0.7,
    vx: -Math.sin(plane.heading) * 3, vy: 0.7, vz: Math.cos(plane.heading) * 3,
    life: smoky ? 1.7 : 0.85, maxLife: smoky ? 1.7 : 0.85,
    size: smoky ? 0.95 : 0.45,
    colour: smoky ? 'rgba(52,46,48,A)' : 'rgba(240,228,210,A)',
    alpha: smoky ? 0.42 : 0.2, grav: 0.5,
  });
}

function ringBurst(ring) {
  for (let i = 0; i < 42; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 6 + Math.random() * 11;
    spawnParticle({
      x: ring.x + Math.cos(a) * r * -ring.nz,
      y: ring.y + Math.sin(a) * r,
      z: ring.z + Math.cos(a) * r * ring.nx,
      vx: (Math.random() - 0.5) * 7, vy: (Math.random() - 0.3) * 7, vz: (Math.random() - 0.5) * 7,
      life: 1.15, maxLife: 1.15, size: 0.65,
      colour: i % 3 ? 'rgba(255,205,92,A)' : 'rgba(255,244,210,A)',
      alpha: 0.95, grav: -3.2,
    });
  }
}

function crashExplosion(plane) {
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 3 + Math.random() * 15;
    spawnParticle({
      x: plane.x, y: plane.y + 1, z: plane.z,
      vx: Math.cos(a) * sp, vy: 4 + Math.random() * 13, vz: Math.sin(a) * sp,
      life: 1.5 + Math.random(), maxLife: 2.2, size: 1.7,
      colour: i % 3 ? 'rgba(248,140,60,A)' : 'rgba(70,60,58,A)',
      alpha: 0.85, grav: -5,
    });
  }
}

function dustPuff(plane) {
  spawnParticle({
    x: plane.x + (Math.random() - 0.5) * 3,
    y: terrainHeight(plane.x, plane.z) + 0.8,
    z: plane.z + (Math.random() - 0.5) * 3,
    vx: (Math.random() - 0.5) * 2, vy: 1.4, vz: (Math.random() - 0.5) * 2,
    life: 1.1, maxLife: 1.1, size: 1.3,
    colour: 'rgba(226,205,170,A)', alpha: 0.4, grav: 0.4,
  });
}

function stepParticles(dt) {
  for (const pt of game.particles) {
    pt.life -= dt;
    pt.vy += (pt.grav || 0) * dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.z += pt.vz * dt;
  }
  game.particles = game.particles.filter((pt) => pt.life > 0);
}

// --- flying update ------------------------------------------------------------

let exhaustTimer = 0;

function updateFlying(dt) {
  const plane = game.plane;
  const mission = game.mission;
  const stick = input.stick(W, H);
  const presses = input.takePresses();
  const events = [];
  if (presses.includes('Space')) events.push('drop');
  if (presses.includes('KeyM')) audio.toggleMute();
  if (presses.includes('KeyP') || presses.includes('Escape')) { game.state = 'paused'; audio.silence(); return; }
  if (presses.includes('KeyH')) { game.state = 'help'; return; }
  if (presses.includes('KeyR')) { startMission(mission.kind); return; }

  const sub = 2;
  for (let i = 0; i < sub; i++) events.push(...stepPlane(plane, stick, dt / sub));
  game.servicing = serviceOnRunway(plane, dt);
  game.pullUp = events.includes('pull-up');

  const prevRing = mission.ringIndex;
  const cues = updateMission(mission, plane, events, dt, game.t);

  // Sound + effects for what just happened.
  if (events.includes('touchdown')) { audio.touchdown(); for (let i = 0; i < 14; i++) dustPuff(plane); }
  if (events.includes('hard-landing')) { audio.thud(); for (let i = 0; i < 20; i++) dustPuff(plane); }
  if (events.includes('crash')) { audio.crash(); crashExplosion(plane); }
  if (events.includes('stall-start')) audio.stall();
  if (cues.includes('ring')) {
    audio.ring();
    const ring = mission.target && prevRing < 8 ? null : null;
    void ring;
    ringBurst({ x: plane.x, y: plane.y, z: plane.z, nx: Math.sin(plane.heading), nz: -Math.cos(plane.heading) });
  }
  if (cues.includes('ring-miss')) audio.ringMiss();
  if (cues.includes('drop')) audio.drop();
  if (cues.includes('crate-land')) audio.thud();
  if (cues.includes('win')) audio.win();

  // Exhaust trail, damage smoke, rollout dust.
  exhaustTimer -= dt;
  if (exhaustTimer <= 0 && !plane.crashed) {
    exhaustTimer = 0.045;
    if (plane.engineOn && plane.throttle > 0.12) exhaustPuff(plane, plane.hull < 0.55);
    else if (plane.hull < 0.55 && !plane.onGround) exhaustPuff(plane, true);
    if (plane.onGround && plane.speed > 9) dustPuff(plane);
  }
  stepParticles(dt);
  audio.update(plane.throttle, plane.speed, plane.engineOn && !plane.crashed);

  // Mission end → brief pause to savour it, then the debrief.
  if (mission.done && game.endTimer < 0) game.endTimer = plane.crashed ? 2.0 : 1.5;
  if (game.endTimer > 0) {
    game.endTimer -= dt;
    if (game.endTimer <= 0) { game.state = 'debrief'; audio.silence(); }
  }
}

function updateTitle(dt) {
  const p = game.plane;
  p.heading += dt * 0.045;
  p.bank = 0.24 + Math.sin(game.t * 0.4) * 0.07;
  p.x += Math.sin(p.heading) * p.speed * dt;
  p.z += -Math.cos(p.heading) * p.speed * dt;
  p.y = 275 + Math.sin(game.t * 0.35) * 14;
  p.propAngle += dt * 42;
  const presses = input.takePresses();
  const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].findIndex((c) => presses.includes(c));
  if (idx >= 0) startMission(MISSIONS[idx].id);
  if (presses.includes('KeyM')) audio.toggleMute();
  stepParticles(dt);
}

function handleClicks() {
  const click = input.takeClick();
  if (!click) return;
  audio.unlock();
  for (const b of game.buttons) {
    if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
      if (b.id.startsWith('mission:')) startMission(b.id.slice(8));
      else if (b.id === 'resume') game.state = 'flying';
      else if (b.id === 'restart') startMission(game.mission.kind);
      else if (b.id === 'missions') toTitle();
      return;
    }
  }
}

function handleOverlayKeys() {
  const presses = input.takePresses();
  if (game.state === 'paused') {
    if (presses.includes('KeyP') || presses.includes('Escape') || presses.includes('Enter')) game.state = 'flying';
    if (presses.includes('KeyR')) startMission(game.mission.kind);
    if (presses.includes('KeyH')) game.state = 'help';
  } else if (game.state === 'help') {
    if (presses.includes('KeyH') || presses.includes('Escape') || presses.includes('Enter')) {
      game.state = game.mission && game.mission.time > 0 ? 'flying' : 'title';
      if (game.state === 'title') toTitle();
    }
  } else if (game.state === 'debrief') {
    if (presses.includes('KeyR') || presses.includes('Enter')) startMission(game.mission.kind);
    if (presses.includes('Escape')) toTitle();
  }
  if (presses.includes('KeyM')) audio.toggleMute();
}

// --- screenshot scenes --------------------------------------------------------
// Fixed, deterministic tableaux for the entry screenshots: real game state,
// frozen at a photogenic instant with the instruments lit.

function setupShot(name) {
  game.shot = name;
  game.t = 12.34;
  const plane = createPlane();
  if (name === 'cover') {
    Object.assign(plane, { x: 240, y: 166, z: 1222, heading: 0, pitch: -0.015, bank: -0.15, speed: 49, throttle: 0.74, onGround: false, fuel: 0.82, hull: 1, propAngle: 0.7 });
    game.mission = createMission('rings');
    game.mission.ringIndex = 7;
    game.mission.score = 2680;
    game.mission.time = 121;
    game.mission.objective = 'Fly through the gold ring — 8 of 8';
    game.mission.target = { x: 240, y: 140, z: 1050, label: 'RING 8' };
    game.mission.banner = 'Ring 7 clear  +412';
    game.mission.bannerUntil = game.t + 10;
    game.state = 'flying';
  } else if (name === 'cargo') {
    Object.assign(plane, { x: 430, y: 305, z: 2060, heading: -0.78, pitch: -0.03, bank: 0.2, speed: 44, throttle: 0.64, onGround: false, fuel: 0.71, hull: 0.94, propAngle: 2.1 });
    game.mission = createMission('cargo');
    game.mission.cratesLeft = 2;
    game.mission.drops = [18];
    game.mission.score = 420;
    game.mission.time = 74;
    game.mission.objective = 'Bullseye drops: 2 aboard, 1 down';
    game.mission.crates = [{
      x: 215, y: 238, z: 1965, vx: 3, vy: -6, vz: 1,
      chuteOpen: true, landed: false, age: 4,
    }];
    game.mission.banner = 'Crate away! 2 left aboard';
    game.mission.bannerUntil = game.t + 10;
    game.state = 'flying';
  } else if (name === 'landing') {
    Object.assign(plane, { x: 240, y: 80, z: 858, heading: 0, pitch: -0.055, bank: 0.03, speed: 34, throttle: 0.24, onGround: false, fuel: 0.46, hull: 1, propAngle: 1.3 });
    plane.vy = -2.4;
    game.mission = createMission('landing');
    game.mission.time = 58;
    game.mission.banner = '';
    game.state = 'flying';
  } else if (name === 'title') {
    toTitle();
    game.t = 12.34;
  }
  if (name !== 'title') {
    game.plane = plane;
    // A short exhaust trail so the still frame still breathes.
    for (let i = 0; i < 9; i++) {
      spawnParticle({
        x: plane.x - Math.sin(plane.heading) * (5 + i * 2.6),
        y: plane.y - 0.5 + i * 0.22,
        z: plane.z + Math.cos(plane.heading) * (5 + i * 2.6),
        vx: 0, vy: 0, vz: 0,
        life: 1 - i * 0.09, maxLife: 1, size: 0.42 + i * 0.07,
        colour: 'rgba(240,228,210,A)', alpha: 0.18, grav: 0,
      });
    }
  }
}

// --- main loop ----------------------------------------------------------------

let lastMs = performance.now();

function frame(nowMs) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.033, Math.max(0.001, (nowMs - lastMs) / 1000));
  lastMs = nowMs;
  if (!game.shot) game.t += dt;

  if (!game.shot) {
    handleClicks();
    if (game.state === 'title') updateTitle(dt);
    else if (game.state === 'flying') updateFlying(dt);
    else handleOverlayKeys();
  }

  const cam = drawScene(ctx, {
    plane: game.plane,
    scenery,
    mission: game.mission,
    particles: game.particles,
    t: game.t,
    camOpts: game.state === 'title' ? { back: 24, up: 10, lift: -15 } : {},
  }, W, H);

  game.buttons = [];
  if (game.state === 'title') {
    game.buttons = drawTitle(ctx, MISSIONS, input.mouse, W, H, game.t);
  } else {
    drawHud(ctx, {
      plane: game.plane, mission: game.mission, t: game.t,
      pullUp: game.pullUp, servicing: game.servicing, muted: audio.muted,
    }, cam, W, H);
    if (game.state === 'paused') game.buttons = drawPause(ctx, input.mouse, W, H);
    if (game.state === 'help') drawHelp(ctx, W, H);
    if (game.state === 'debrief') game.buttons = drawDebrief(ctx, game.mission, game.plane, input.mouse, W, H);
  }
}

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
if (shot) setupShot(shot);
else toTitle();
requestAnimationFrame(frame);
