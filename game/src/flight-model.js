// flight-model.js — flying-boat physics: throttle lift, tilt-to-fly, water
// float + taxi + takeoff, swell, fuel, hull damage. Pure numbers in, pure
// numbers out — no three.js here, so the model is testable and the renderer
// just draws what it says. The boat flies like a plane with a forgiving
// stick (tilt commands velocity, everything damps toward level flight), and
// on the water she floats: throttle up past 0.7 with speed and she lifts
// off the swell; touch down gentle and she settles on the water.

import { groundHeight, PAD, WATER_Y } from './terrain.js';

export const LIMITS = {
  maxHorizSpeed: 26,   // m/s at full tilt
  maxClimb: 8,         // m/s at full throttle
  maxSink: 9,          // m/s at idle throttle
  fuelBurnBase: 0.10,  // % per second, cruising
  fuelBurnFull: 0.30,  // % per second at full throttle
  softSink: 3.0,       // m/s — a soft water touchdown
  hardSink: 6.0,       // m/s — hard, damages the hull
  floatY: 1.2,         // m — hull draft: the boat floats at this height
  takeoffSpeed: 12,    // m/s — water speed needed to lift off
  takeoffThrottle: 0.7,// throttle needed to lift off the water
};

export function freshState() {
  return {
    x: 0, y: 60, z: -560,
    heading: 0,        // radians, 0 = due north (-z), grows clockwise
    pitch: 0,          // radians, visual tilt (+ = nose up)
    bank: 0,           // radians, visual tilt (+ = right wing down)
    vx: 0, vy: 0, vz: 0,
    speed: 0,          // horizontal speed, m/s
    vs: 0,             // vertical speed m/s (for the landing verdict)
    collective: 0.5,   // 0..1 — throttle (W/S)
    rotorRpm: 97,      // % — throttle gauge the pilot watches
    fuel: 100,         // %
    damage: 0,         // % hull lost
    hullWear: 0,      // % — hull wear, +8 per delivered rescue (refit restores)
    survivorAboard: false,
    stalled: false,    // unused by the boat, kept for HUD parity (never true)
    onGround: false,   // on the water (floating) or on a pad
    onWater: false,    // floating on the lagoon
    landed: false,
    crashed: false,
    touchSink: 0,      // m/s sink at the last water touchdown (the verdict input)
    gust: 0,           // current crosswind gust, m/s (storm)
  };
}

// input: { pitch: -1..1 (stick back = +, forward = -), bank: -1..1,
//          yaw: -1..1, collective: -1..1 (W up / S down), dt, gust: m/s }
export function step(s, input, dt, gust = 0) {
  if (s.crashed) return s;
  if (s.onGround && !s.onWater) return s; // parked on a pad: nothing moves

  // --- throttle ---
  s.collective = clamp(s.collective + input.collective * dt * 0.45, 0, 1);
  s.rotorRpm = 88 + s.collective * 12;

  // --- fuel: cruising sips, full throttle drinks ---
  const burn = LIMITS.fuelBurnBase + (LIMITS.fuelBurnFull - LIMITS.fuelBurnBase) * s.collective;
  s.fuel = Math.max(0, s.fuel - burn * dt);
  if (s.fuel <= 0) s.collective = Math.min(s.collective, 0.42); // flameout: sink, don't fall

  // --- vertical: throttle sets a target climb rate, damped ---
  const targetVy = (s.collective - 0.5) * 2 * (s.collective > 0.5 ? LIMITS.maxClimb : LIMITS.maxSink);
  s.vy += (targetVy - s.vy) * Math.min(1, 2.2 * dt);
  s.vs = s.vy;

  // --- attitude follows the stick, smoothly ---
  s.pitch += (input.pitch * 0.16 - s.pitch) * Math.min(1, 5 * dt);
  s.bank += (input.bank * 0.32 - s.bank) * Math.min(1, 5 * dt);
  s.heading += input.yaw * 0.85 * dt;

  // --- horizontal: tilt commands velocity; damping holds the line ---
  const fwdX = Math.sin(s.heading), fwdZ = -Math.cos(s.heading);
  const rightX = Math.cos(s.heading), rightZ = Math.sin(s.heading);
  // on the water the boat taxis: slow at idle, planing at full throttle —
  // the takeoff run needs full throttle to reach takeoff speed.
  const hScale = s.onWater ? (0.25 + s.collective * 0.75) : 1;
  const targetVx = fwdX * (-s.pitch / 0.16) * LIMITS.maxHorizSpeed * 0.55 * hScale
    + rightX * (s.bank / 0.32) * LIMITS.maxHorizSpeed * 0.5 * hScale + gust * rightX;
  const targetVz = fwdZ * (-s.pitch / 0.16) * LIMITS.maxHorizSpeed * 0.55 * hScale
    + rightZ * (s.bank / 0.32) * LIMITS.maxHorizSpeed * 0.5 * hScale + gust * rightZ;
  const damp = s.onWater ? 1.1 : 1.6;
  s.vx += (targetVx - s.vx) * Math.min(1, damp * dt);
  s.vz += (targetVz - s.vz) * Math.min(1, damp * dt);
  s.x += s.vx * dt;
  s.z += s.vz * dt;
  s.speed = Math.hypot(s.vx, s.vz);
  s.gust = gust;

  // --- stay inside the operating area (a 3 km box around the lagoon) ---
  s.x = clamp(s.x, -1500, 1500);
  s.z = clamp(s.z, -1400, 900);
  if (s.y > 420) { s.y = 420; s.vy = Math.min(s.vy, 0); }

  // --- water / ground contact ---
  const gy = groundHeight(s.x, s.z);
  if (gy <= 0.5) {
    // open water: float at the draft, or lift off when fast + throttled
    if (s.onWater) {
      if (s.collective >= LIMITS.takeoffThrottle && s.speed >= LIMITS.takeoffSpeed) {
        s.onWater = false; s.onGround = false;
        s.y = LIMITS.floatY + 0.4; s.vy = 1.5;
      } else {
        s.y = LIMITS.floatY; s.vy = 0; s.vs = 0;
        s.onGround = true;
      }
    } else if (s.y <= LIMITS.floatY) {
      // touchdown on the water: the sink at contact is the verdict input —
      // keep it, the HUD zeroes vs while floating.
      s.touchSink = -s.vy;
      s.y = LIMITS.floatY;
      s.onWater = true; s.onGround = true;
      s.vy = 0; s.vs = 0;
    } else {
      s.y += s.vy * dt;
    }
  } else {
    // land: any contact with an island is a crash — a flying boat has no
    // business on dry ground. (The jetty zone is water, so PAD never lands here.)
    s.y += s.vy * dt;
    if (s.y <= gy + 1.6) {
      s.y = gy + 1.6;
      s.onGround = true;
      s.crashed = true; // island strike
      s.damage = 100;
    }
  }
  return s;
}

export function overPad(x, z, pad) {
  return Math.hypot(x - pad.x, z - pad.z) < pad.r * 0.85;
}

// Touchdown verdict on the water. Returns 'soft' | 'hard' | 'crash'.
// A flying boat lands ON the water at speed — sink is what matters. While
// floating, vs is zeroed, so the verdict reads the sink recorded at contact.
export function touchdown(s, pad) {
  const sink = s.onWater ? s.touchSink : -s.vs;
  s.onGround = true;
  if (!pad) return 'crash'; // dry land or open sea away from the jetty zone
  if (sink <= LIMITS.softSink) return 'soft';
  if (sink <= LIMITS.hardSink) return 'hard';
  return 'crash';
}

export function applyLanding(s, verdict) {
  if (verdict === 'soft') { s.landed = true; return 0; }
  if (verdict === 'hard') { s.damage = Math.min(100, s.damage + 22); s.landed = true; return 22; }
  s.damage = 100; s.crashed = true; return 100;
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
