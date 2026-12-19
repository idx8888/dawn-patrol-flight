// plane.js — the little patrol biplane's flight model: throttle, pitch,
// banked turns, stall, fuel burn, hull damage and the landing rollout.
// Units are metres and seconds; the HUD converts to knots and feet.

import { terrainHeight, isOnRunway, WORLD } from './world.js';

export const PLANE_LIMITS = {
  stallSpeed: 23,        // m/s — below this the wing stops flying
  maxSpeed: 92,
  maxPitch: 0.62,        // radians, nose up
  minPitch: -0.72,
  maxBank: 1.15,
  fuelBurn: 0.16,        // tank fraction per second at full throttle
};

export function createPlane() {
  return {
    x: WORLD.runway.x, y: WORLD.runway.elev + 1.4, z: 420,
    heading: 0,          // radians, 0 = north, clockwise seen from above
    pitch: 0, bank: 0,
    speed: 0,            // m/s along the flight path
    vy: 0,               // vertical speed m/s
    throttle: 0,
    fuel: 1,             // 0..1
    hull: 1,             // 0..1
    onGround: true,
    stalled: false,
    engineOn: true,
    propAngle: 0,
    shake: 0,
    lastTouchdown: null, // { sink, speed, onRunway, x, z } for scoring
    crashed: false,
  };
}

export function headingVector(p) {
  return { x: Math.sin(p.heading), z: -Math.cos(p.heading) };
}

export function compassDegrees(p) {
  const deg = (p.heading * 180 / Math.PI) % 360;
  return (deg + 360) % 360;
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

// Advance the aeroplane one step. `stick` is { pitch: -1..1 (pull up
// positive), roll: -1..1 (bank right positive), throttleDelta }.
// Returns a list of event strings: 'touchdown', 'crash', 'hard-landing',
// 'stall-start', 'fuel-empty', 'stopped'.
export function stepPlane(p, stick, dt) {
  const events = [];
  if (p.crashed) return events;

  // Throttle lever moves at a human pace; an empty tank kills the engine.
  p.throttle = clamp(p.throttle + stick.throttleDelta * dt * 0.55, 0, 1);
  if (p.fuel <= 0 && p.engineOn) { p.engineOn = false; events.push('fuel-empty'); }
  const thrust = p.engineOn ? p.throttle : 0;
  if (p.engineOn) p.fuel = Math.max(0, p.fuel - dt * (0.0006 + p.throttle * PLANE_LIMITS.fuelBurn * 0.0175));

  const groundY = terrainHeight(p.x, p.z);
  const agl = p.y - groundY;

  if (p.onGround) {
    // Rolling: steering fades in with speed, brakes bite below taxi pace.
    const steer = clamp(p.speed / 18, 0, 1);
    p.heading += stick.roll * 0.55 * steer * dt * (p.speed > 1 ? 1 : 0);
    p.bank *= Math.max(0, 1 - dt * 6);
    p.pitch *= Math.max(0, 1 - dt * 6);
    const accel = thrust * 11 - p.speed * 0.055 - (stick.brake ? 7 : 0.6);
    p.speed = Math.max(0, p.speed + accel * dt);
    const f = headingVector(p);
    p.x += f.x * p.speed * dt;
    p.z += f.z * p.speed * dt;
    p.y = terrainHeight(p.x, p.z) + 1.4;
    p.vy = 0;
    p.stalled = false;
    if (p.speed > PLANE_LIMITS.stallSpeed + 4 && stick.pitch > 0.25) {
      p.onGround = false;               // rotate and lift off
      p.pitch = 0.16;
      events.push('liftoff');
    }
    if (p.speed < 0.4 && thrust < 0.05) events.push('stopped');
    p.propAngle += dt * (4 + thrust * 46);
    return events;
  }

  // --- airborne ---
  const authority = clamp(p.speed / 34, 0.25, 1.15);
  p.bank = clamp(p.bank + stick.roll * 2.1 * authority * dt, -PLANE_LIMITS.maxBank, PLANE_LIMITS.maxBank);
  if (Math.abs(stick.roll) < 0.05) p.bank *= Math.max(0, 1 - dt * 0.9); // gentle self-level
  p.pitch = clamp(p.pitch + stick.pitch * 0.85 * authority * dt, PLANE_LIMITS.minPitch, PLANE_LIMITS.maxPitch);

  // Coordinated turn: bank tilts the lift vector.
  const turnRate = 9.81 * Math.tan(p.bank) / Math.max(p.speed, 14);
  p.heading += turnRate * dt;

  // Energy: engine pushes, drag and climbing bleed speed, diving gains it.
  const drag = 0.0016 * p.speed * p.speed + Math.abs(p.bank) * 1.1;
  const accel = thrust * 13.5 - drag - 9.81 * Math.sin(p.pitch) * 0.92;
  p.speed = clamp(p.speed + accel * dt, 6, PLANE_LIMITS.maxSpeed);

  const wasStalled = p.stalled;
  p.stalled = p.speed < PLANE_LIMITS.stallSpeed;
  if (p.stalled && !wasStalled) events.push('stall-start');
  if (p.stalled) {
    p.pitch = Math.max(PLANE_LIMITS.minPitch, p.pitch - dt * 0.55); // nose drops
    p.shake = Math.min(1, p.shake + dt * 3);
  } else {
    p.shake = Math.max(0, p.shake - dt * 2.2);
  }

  // Vertical speed follows pitch, minus sink when slow or banked hard.
  const sink = p.stalled ? (PLANE_LIMITS.stallSpeed - p.speed) * 0.55
    : Math.max(0, (30 - p.speed)) * 0.06 + Math.abs(p.bank) * 1.6;
  p.vy = p.speed * Math.sin(p.pitch) - sink;

  const f = headingVector(p);
  const horiz = p.speed * Math.cos(p.pitch);
  p.x += f.x * horiz * dt;
  p.z += f.z * horiz * dt;
  p.y += p.vy * dt;
  p.propAngle += dt * (6 + thrust * 52 + p.speed * 0.12);

  // --- ground contact ---
  const floorY = terrainHeight(p.x, p.z) + 1.4;
  if (p.y <= floorY) {
    const onRunway = isOnRunway(p.x, p.z, 4);
    const sinkRate = -p.vy;
    p.lastTouchdown = { sink: sinkRate, speed: p.speed, onRunway, x: p.x, z: p.z, bank: p.bank };
    const gentle = sinkRate < 3.2 && Math.abs(p.bank) < 0.45 && p.speed < 58;
    const survivable = sinkRate < 6.5 && Math.abs(p.bank) < 0.8;
    if (gentle && (onRunway || sinkRate < 2.0)) {
      p.y = floorY; p.onGround = true; p.vy = 0;
      p.pitch = 0; p.bank = 0;
      events.push('touchdown');
      if (!onRunway) { damage(p, 0.12); events.push('rough-field'); }
    } else if (survivable) {
      damage(p, 0.34);
      p.y = floorY + 2.5;               // bounce, still flying, shaken
      p.vy = Math.abs(p.vy) * 0.25;
      p.pitch = Math.max(p.pitch, 0.05);
      p.shake = 1;
      events.push('hard-landing');
      if (p.hull <= 0) { p.crashed = true; events.push('crash'); }
    } else {
      p.y = floorY;
      p.crashed = true;
      p.hull = 0;
      events.push('crash');
    }
  }
  if (agl < 60 && p.vy < -7 && !p.onGround) events.push('pull-up');
  return events;
}

export function damage(p, amount) {
  p.hull = Math.max(0, p.hull - amount);
}

// Refuel and patch up while parked on the runway — the reason to come home.
export function serviceOnRunway(p, dt) {
  if (!p.onGround || p.speed > 2 || !isOnRunway(p.x, p.z, 10)) return false;
  let worked = false;
  if (p.fuel < 1) { p.fuel = Math.min(1, p.fuel + dt * 0.12); worked = true; }
  if (p.hull < 1) { p.hull = Math.min(1, p.hull + dt * 0.05); worked = true; }
  if (p.fuel > 0.02) p.engineOn = true;
  return worked;
}
