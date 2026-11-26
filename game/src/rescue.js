// rescue.js — the rescue state machine, the distinctive loop. Fly to the
// raft, hold a steady approach, SPLASH DOWN on the swell, taxi to the raft,
// load the survivors aboard, take off from the water, deliver to the jetty.
// Phases: idle → lock → splashdown → on-water → loading → aboard → airborne.
// Every phase change is a real event the radio log and the score report.
// Approach steadiness is MEASURED during the lock: the share of samples
// inside 12 m of the raft centre — that number is the debrief.

import { WATER_Y } from './terrain.js';
import { record, addScore, logEvent } from './saves.js';
import { radio } from './radio.js';

export const RESCUE = {
  approachRadius: 25,  // m horizontal from raft centre to hold the lock
  approachAltMin: 8,   // m above the water at the raft
  approachAltMax: 40,
  steadyRadius: 12,    // m — inside this counts as steady
  lockTime: 1.2,       // s of steady approach to earn the lock
  loadTime: 3.0,       // s for the survivors to climb aboard
  loadRadius: 14,      // m — taxi this close to the raft to load
};

export function freshRescue() {
  return {
    phase: 'idle',     // idle | lock | splashdown | on-water | loading | aboard | airborne
    lockTimer: 0,
    phaseTimer: 0,
    steadySamples: 0,
    totalSamples: 0,
    approachSteadiness: null, // % — measured during the approach, null until then
    loadStart: 0,      // flight seconds when loading started
    loadTime: null,    // s from splashdown to aboard, null until then
    splashSink: null,  // m/s sink at the splashdown, null until then
    survivorAboard: false,
    lockErr: null,     // m — approach error at the moment the lock was earned
    takeoffAwarded: false,
  };
}

// The rescue only works over the ACTIVE raft, inside the approach window.
export function approachError(s, raft) {
  const dx = s.x - raft.site.x, dz = s.z - raft.site.z;
  return {
    horiz: Math.hypot(dx, dz),
    alt: s.y - WATER_Y,
    inWindow: Math.hypot(dx, dz) <= RESCUE.approachRadius
      && (s.y - WATER_Y) >= RESCUE.approachAltMin && (s.y - WATER_Y) <= RESCUE.approachAltMax
      && s.speed < 8,
  };
}

// Per-frame rescue logic. Returns an event string when something happens.
export function updateRescue(w, s, raft, mission, dt, flightSeconds) {
  if (!raft || mission.done) return null;
  const err = approachError(s, raft);

  if (w.phase === 'idle' || w.phase === 'airborne') {
    if (w.phase === 'airborne') return null; // this survivor is aboard and flying; wait for delivery
    if (err.inWindow) {
      w.lockTimer += dt;
      if (w.lockTimer >= RESCUE.lockTime) {
        w.phase = 'lock';
        w.phaseTimer = 0;
        w.lockErr = err.horiz;
        w.steadySamples = 0; w.totalSamples = 0;
        addScore(3000, 'splashdown lock over the raft', mission.id);
        radio('LAGOON CONTROL', 'SPLASHDOWN LOCK — PUT HER DOWN SOFT');
        logEvent(`Splashdown lock over ${raft.label} raft — +3000`);
        return 'SPLASHDOWN LOCK — PUT HER DOWN SOFT +3000';
      }
    } else {
      w.lockTimer = 0;
    }
    return null;
  }

  if (w.phase === 'lock') {
    // lock holds while the pilot stays near the raft; descending below the
    // window floor is the way DOWN to the splashdown, not a lost lock —
    // only drifting far off or climbing away drops it.
    if (!s.onWater && (err.horiz > RESCUE.approachRadius * 1.5 || (s.y - WATER_Y) > RESCUE.approachAltMax)) { w.phase = 'idle'; w.lockTimer = 0; return 'APPROACH LOST — BACK OVER THE RAFT'; }
    w.totalSamples += 1;
    if (err.horiz <= RESCUE.steadyRadius) w.steadySamples += 1;
    if (s.onWater) {
      // splashdown! score the landing quality on the real sink at contact
      w.phase = 'splashdown';
      w.phaseTimer = 0;
      w.splashSink = s.touchSink;
      w.approachSteadiness = w.totalSamples ? Math.round((w.steadySamples / w.totalSamples) * 100) : 0;
      const soft = w.splashSink <= 3.0;
      radio('LAGOON CONTROL', `SPLASHDOWN ${soft ? 'SOFT' : 'HARD'} — ${w.splashSink.toFixed(1)} M/S · STEADY ${w.approachSteadiness}%`);
      logEvent(`Splashdown ${soft ? 'soft' : 'hard'} ${w.splashSink.toFixed(1)} m/s — steadiness ${w.approachSteadiness}%`);
      return `SPLASHDOWN ${soft ? '✓ SOFT' : '— HARD'} — TAXI TO THE RAFT`;
    }
    return null;
  }

  if (w.phase === 'splashdown') {
    w.phaseTimer += dt;
    if (w.phaseTimer >= 0.8) {
      w.phase = 'on-water';
      w.phaseTimer = 0;
      radio('LAGOON CONTROL', 'ON THE WATER — TAXI TO THE RAFT');
      return 'ON THE WATER — TAXI TO THE RAFT';
    }
    return null;
  }

  if (w.phase === 'on-water') {
    // taxi close to the raft and the survivors climb aboard on their own;
    // SPACE starts the loading at once when in range.
    const d = Math.hypot(s.x - raft.site.x, s.z - raft.site.z);
    if (d <= RESCUE.loadRadius) {
      w.phase = 'loading'; w.phaseTimer = 0; w.loadStart = flightSeconds;
      radio('LAGOON CONTROL', 'AT THE RAFT — LOADING SURVIVORS');
      return 'AT THE RAFT — LOADING SURVIVORS';
    }
    return null;
  }

  if (w.phase === 'loading') {
    w.phaseTimer += dt;
    const d = Math.hypot(s.x - raft.site.x, s.z - raft.site.z);
    if (d > RESCUE.loadRadius + 8) {
      w.phase = 'on-water'; w.phaseTimer = 0;
      return 'DRIFTED OFF THE RAFT — TAXI BACK';
    }
    if (w.phaseTimer >= RESCUE.loadTime) {
      w.phase = 'aboard';
      w.phaseTimer = 0;
      w.survivorAboard = true; s.survivorAboard = true;
      w.loadTime = flightSeconds - w.loadStart;
      addScore(5000, 'survivor aboard', mission.id);
      radio('LAGOON CONTROL', 'PATIENT ABOARD +5000 — TAKE OFF');
      logEvent(`Survivor aboard — +5000 (load ${w.loadTime.toFixed(1)} s)`);
      return 'SURVIVOR ABOARD +5000 — TAKE OFF FROM THE WATER';
    }
    return null;
  }

  if (w.phase === 'aboard') {
    // the pilot throttles up and lifts off; the takeoff is a real event
    if (!s.onWater && s.y > 8 && !w.takeoffAwarded) {
      w.takeoffAwarded = true;
      w.phase = 'airborne';
      mission.aboard = true;
      addScore(2000, 'airborne from the water', mission.id);
      radio('LAGOON CONTROL', 'AIRBORNE +2000 — FLY TO THE JETTY');
      logEvent('Airborne from the water — +2000');
      return 'AIRBORNE +2000 — FLY TO THE HOSPITAL JETTY';
    }
    return null;
  }
  return null;
}

// SPACE (or the harness): start loading at once when on the water at the raft.
export function loadNow(w, s, raft) {
  if (w.phase === 'on-water') {
    const d = Math.hypot(s.x - raft.site.x, s.z - raft.site.z);
    if (d <= RESCUE.loadRadius) { w.phase = 'loading'; w.phaseTimer = 0; return true; }
  }
  return false;
}

// Reset for the next survivor at the same raft.
export function resetRescueForNext(w) {
  w.phase = 'idle'; w.lockTimer = 0; w.phaseTimer = 0;
  w.steadySamples = 0; w.totalSamples = 0;
  w.survivorAboard = false; w.takeoffAwarded = false;
  w.splashSink = null; w.loadTime = null;
}
