// missions.js — the three dawn sorties and free flight: ring run against
// the clock, cargo drops onto the meadow bullseye, and a scored landing.
// Each mission owns its objective text, scoring and end conditions.

import { WORLD, RING_COURSE, RING_RADIUS, terrainHeight } from './world.js';

export const MISSIONS = [
  {
    id: 'rings',
    name: 'Ring Run',
    blurb: 'Thread all 8 gold rings over the fields and harbour. Centre hits and a fast clock earn the stars.',
    par: 150,
  },
  {
    id: 'cargo',
    name: 'Cargo Drop',
    blurb: 'Three supply crates for the meadow bullseye by the smoke. SPACE to drop; mind the drift.',
    par: 240,
  },
  {
    id: 'landing',
    name: 'Dawn Landing',
    blurb: 'You are on a long final in first light. Touch down gently in the gold zone and roll to a stop.',
    par: 120,
  },
  {
    id: 'free',
    name: 'Free Flight',
    blurb: 'No orders, full tank. Explore the coast, buzz the lighthouse, land when the coffee calls.',
    par: 0,
  },
];

// Where each sortie begins: position, heading, speed, throttle.
export function missionStart(id) {
  switch (id) {
    case 'rings':
      return { x: WORLD.runway.x, y: 138, z: 260, heading: 0, pitch: 0.04, speed: 46, throttle: 0.72, onGround: false };
    case 'cargo':
      return { x: 620, y: 330, z: 2350, heading: -0.5, pitch: 0, speed: 44, throttle: 0.66, onGround: false };
    case 'landing':
      return { x: WORLD.runway.x + 130, y: 235, z: 2150, heading: -0.06, pitch: -0.05, speed: 40, throttle: 0.34, onGround: false };
    default:
      return { x: WORLD.runway.x, y: WORLD.runway.elev + 1.4, z: 420, heading: 0, pitch: 0, speed: 0, throttle: 0, onGround: true };
  }
}

export function createMission(id) {
  const def = MISSIONS.find((m) => m.id === id) || MISSIONS[3];
  return {
    kind: id,
    def,
    time: 0,
    score: 0,
    done: false,
    success: false,
    headline: '',
    detail: '',
    ringIndex: 0,
    ringMisses: 0,
    prevSide: null,
    crates: [],
    cratesLeft: id === 'cargo' ? 3 : 0,
    drops: [],
    objective: initialObjective(id),
    target: initialTarget(id),
    banner: '',
    bannerUntil: 0,
  };
}

function initialObjective(id) {
  switch (id) {
    case 'rings': return 'Fly through the gold ring — 1 of 8';
    case 'cargo': return 'Drop a crate on the bullseye (SPACE)';
    case 'landing': return 'Land in the gold zone and stop';
    default: return 'Free flight — land on the runway to refuel';
  }
}

function initialTarget(id) {
  if (id === 'rings') return { ...RING_COURSE[0], label: 'RING 1' };
  if (id === 'cargo') return { x: WORLD.cargoTarget.x, y: 40, z: WORLD.cargoTarget.z, label: 'DROP ZONE' };
  if (id === 'landing') return { x: WORLD.runway.x, y: WORLD.runway.elev, z: 290, label: 'RUNWAY' };
  return null;
}

function setBanner(m, text, t) {
  m.banner = text;
  m.bannerUntil = t + 2.6;
}

// Advance mission logic. `events` are plane events from stepPlane plus
// 'drop' when the pilot releases a crate. Returns effect cues for the
// caller: 'ring', 'ring-miss', 'crate-land', 'win', 'fail'.
export function updateMission(m, plane, events, dt, t) {
  const cues = [];
  if (m.done) return cues;
  m.time += dt;
  if (plane.crashed) {
    m.done = true;
    m.success = false;
    m.headline = 'The patrol plane is down';
    m.detail = 'The harbour crew will fish her out by breakfast. Fly the approach slower next dawn.';
    cues.push('fail');
    return cues;
  }

  if (m.kind === 'rings') updateRings(m, plane, t, cues);
  if (m.kind === 'cargo') updateCargo(m, plane, events, dt, t, cues);
  if (m.kind === 'landing') updateLanding(m, plane, events, cues);
  if (m.kind === 'free' && events.includes('touchdown')) {
    setBanner(m, plane.lastTouchdown.onRunway ? 'Touchdown! Roll to a stop to refuel.' : 'Rough field landing — mind the hull.', t);
  }
  if (events.includes('hard-landing')) setBanner(m, 'Hard landing! Hull damaged.', t);
  if (events.includes('fuel-empty')) setBanner(m, 'Fuel exhausted — glide for the runway!', t);
  return cues;
}

function updateRings(m, plane, t, cues) {
  const ring = RING_COURSE[m.ringIndex];
  if (!ring) return;
  const side = (plane.x - ring.x) * ring.nx + (plane.z - ring.z) * ring.nz;
  if (m.prevSide !== null && m.prevSide < 0 && side >= 0) {
    // Crossed the ring plane: how far from the centre?
    const ux = -ring.nz, uz = ring.nx;
    const along = (plane.x - ring.x) * ux + (plane.z - ring.z) * uz;
    const off = Math.hypot(along, plane.y - ring.y);
    if (off <= RING_RADIUS) {
      const centreBonus = Math.round(120 * (1 - off / RING_RADIUS));
      m.score += 300 + centreBonus;
      m.ringIndex += 1;
      m.prevSide = null;
      cues.push('ring');
      if (m.ringIndex >= RING_COURSE.length) {
        finishTimed(m, 'All eight rings threaded!');
        cues.push('win');
        return;
      }
      setBanner(m, off < 5 ? `Dead centre! +${300 + centreBonus}` : `Ring ${m.ringIndex} clear  +${300 + centreBonus}`, t);
      m.objective = `Fly through the gold ring — ${m.ringIndex + 1} of 8`;
      m.target = { ...RING_COURSE[m.ringIndex], label: `RING ${m.ringIndex + 1}` };
      return;
    }
    m.ringMisses += 1;
    setBanner(m, 'Missed the ring — loop back around', t);
    cues.push('ring-miss');
  }
  m.prevSide = side;
}

function updateCargo(m, plane, events, dt, t, cues) {
  if (events.includes('drop') && m.cratesLeft > 0 && !plane.onGround) {
    m.cratesLeft -= 1;
    m.crates.push({
      x: plane.x, y: plane.y - 2, z: plane.z,
      vx: Math.sin(plane.heading) * plane.speed * 0.92,
      vy: plane.vy - 1,
      vz: -Math.cos(plane.heading) * plane.speed * 0.92,
      chuteOpen: false, landed: false, age: 0,
    });
    setBanner(m, `Crate away! ${m.cratesLeft} left aboard`, t);
    cues.push('drop');
  }
  for (const crate of m.crates) {
    if (crate.landed) continue;
    crate.age += dt;
    if (crate.age > 0.9) crate.chuteOpen = true;
    const dragK = crate.chuteOpen ? 0.9 : 0.08;
    crate.vx += (3.2 - crate.vx) * dragK * dt;   // morning breeze pushes east
    crate.vz += (1.1 - crate.vz) * dragK * dt;
    crate.vy -= (crate.chuteOpen ? 14 : 30) * dt;
    crate.vy = Math.max(crate.vy, crate.chuteOpen ? -6.5 : -55);
    crate.x += crate.vx * dt;
    crate.y += crate.vy * dt;
    crate.z += crate.vz * dt;
    const groundY = terrainHeight(crate.x, crate.z);
    if (crate.y <= groundY + 1) {
      crate.y = groundY + 1;
      crate.landed = true;
      const dist = Math.hypot(crate.x - WORLD.cargoTarget.x, crate.z - WORLD.cargoTarget.z);
      const points = dist <= 12 ? 600 : dist <= 30 ? 420 : dist <= WORLD.cargoTarget.radius ? 260 : dist <= 130 ? 90 : 0;
      m.score += points;
      m.drops.push(dist);
      setBanner(m, points > 0 ? `Crate down ${Math.round(dist)} m from centre  +${points}` : `Crate lost in the fields (${Math.round(dist)} m out)`, t);
      cues.push('crate-land');
    }
  }
  const allDown = m.cratesLeft === 0 && m.crates.every((c) => c.landed);
  if (allDown && m.crates.length === 3) {
    const best = Math.min(...m.drops);
    finishTimed(m, best <= 30 ? 'The meadow crew cheers — supplies delivered!' : 'Supplies delivered, mostly to the right meadow.');
    cues.push('win');
  } else {
    m.objective = `Bullseye drops: ${m.cratesLeft} aboard, ${m.drops.length} down`;
  }
}

function updateLanding(m, plane, events, cues) {
  if (events.includes('touchdown') && plane.lastTouchdown) {
    const td = plane.lastTouchdown;
    if (!td.onRunway) {
      m.done = true;
      m.success = false;
      m.headline = 'Down in a field, not on the strip';
      m.detail = 'The farmer is unimpressed. Aim for the gold touchdown zone next time.';
      cues.push('fail');
      return;
    }
    const inZone = td.z >= 230 && td.z <= 360;
    const gentle = td.sink < 1.6;
    m.score += 500 + (inZone ? 350 : 0) + (gentle ? 250 : Math.max(0, 160 - td.sink * 40));
    m.touchdownInfo = { inZone, gentle, sink: td.sink };
    m.objective = 'Roll out and come to a stop';
  }
  if (m.touchdownInfo && plane.onGround && plane.speed < 0.6) {
    m.done = true;
    m.success = true;
    m.headline = m.touchdownInfo.inZone && m.touchdownInfo.gentle
      ? 'A greaser, right in the zone'
      : 'Down safe and stopped';
    m.detail = `Touchdown sink ${m.touchdownInfo.sink.toFixed(1)} m/s${m.touchdownInfo.inZone ? ', inside the gold zone' : ', outside the gold zone'}. Hull ${Math.round(plane.hull * 100)}%, fuel ${Math.round(plane.fuel * 100)}%.`;
    cues.push('win');
  }
}

function finishTimed(m, headline) {
  m.done = true;
  m.success = true;
  m.headline = headline;
  const parBonus = Math.max(0, Math.round((m.def.par - m.time) * 4));
  m.score += parBonus;
  m.detail = `Time ${formatTime(m.time)} against a par of ${formatTime(m.def.par)}${parBonus ? ` — speed bonus +${parBonus}` : ''}.`;
}

// 1–3 stars from score, for the debrief screen.
export function missionStars(m) {
  if (!m.success) return 0;
  const top = { rings: 3200, cargo: 1500, landing: 1000, free: 1 }[m.kind] || 1000;
  if (m.score >= top) return 3;
  if (m.score >= top * 0.62) return 2;
  return 1;
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
