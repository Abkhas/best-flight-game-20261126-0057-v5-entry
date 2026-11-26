// missions.js — the campaign: 4 rescues with DIFFERENT goals, sites, storm
// clocks and weather. Each sortie has its own raft, delivery jetty,
// survivor count, storm timer and gust strength. Counts here are the honest
// totals in saves.js (8 survivors across 4 sorties) — change them here and
// saves.js follows by hand.

import { RAFT_A, RAFT_B, RAFT_C, RAFT_D, PAD, WATER_Y } from './terrain.js';
import { record, logEvent, addScore } from './saves.js';
import { radio } from './radio.js';
import { touchdown, applyLanding, overPad, LIMITS } from './flight-model.js';
import { resetRescueForNext } from './rescue.js';

export const MISSIONS = [
  {
    id: 1, name: 'LAGOON RESCUE', kicker: 'MISSION 1 OF 4 · TIDE RISING',
    brief: 'Splash down at the reef raft and lift 3 fishermen before the tide turns.',
    radio: 'LIFT 3 FISHERMEN OFF THE REEF',
    names: ['BUDI, 42', 'AGUS, 35', 'SITI, 28'],
    goal: '3 FISHERMEN · SPLASH DOWN + LOAD + DELIVER',
    ring: RAFT_A, ringLabel: 'REEF', pad: PAD, survivors: 3, stormMinutes: 12, gust: 2.5, weather: 'day',
    spawn: { x: 0, y: 55, z: -560, heading: Math.PI, collective: 0.55 },
  },
  {
    id: 2, name: 'REEF MEDEVAC', kicker: 'MISSION 2 OF 4 · AFTER DARK',
    brief: 'Two divers with the bends wait on a raft — find the flare, land in the dark.',
    radio: 'LIFT 2 DIVERS OFF THE REEF',
    names: ['DINA, 31', 'RIZKY, 26'],
    goal: '2 DIVERS · NIGHT FLARE PICKUP · LIT WATER',
    ring: RAFT_B, ringLabel: 'DIVER', pad: PAD, survivors: 2, stormMinutes: 8, gust: 2.5, weather: 'night',
    spawn: { x: -260, y: 60, z: -360, heading: -0.79, collective: 0.55 },
  },
  {
    id: 3, name: 'STORM EVACUATION', kicker: 'MISSION 3 OF 4 · FRONT ARRIVING',
    brief: 'Evacuate 2 researchers from the hut before the front closes the lagoon.',
    radio: 'EVACUATE 2 RESEARCHERS BEFORE THE FRONT',
    names: ['DR. LESTARI, 44', 'BAYU, 29'],
    goal: '2 RESEARCHERS · STORM FRONT · BEAT THE CLOCK',
    ring: RAFT_C, ringLabel: 'HUT', pad: PAD, survivors: 2, stormMinutes: 10, gust: 6.0, weather: 'storm',
    spawn: { x: 240, y: 60, z: -100, heading: 0.79, collective: 0.55 },
  },
  {
    id: 4, name: 'NIGHT FLARE', kicker: 'MISSION 4 OF 4 · YACHT ADRIFT',
    brief: 'A yacht adrift in the dark — find it by its flare, land on lit water.',
    radio: 'FIND THE YACHT BY ITS FLARE',
    names: ['CAPT. HENDRA, 52'],
    goal: '1 SAILOR · FLARE NAV · NIGHT WATER LANDING',
    ring: RAFT_D, ringLabel: 'YACHT', pad: PAD, survivors: 1, stormMinutes: 14, gust: 2.0, weather: 'night',
    spawn: { x: 0, y: 45, z: -560, heading: 0, collective: 0.55 },
  },
];

export const CAMPAIGN_SURVIVORS = MISSIONS.reduce((n, m) => n + m.survivors, 0); // 8
export const CAMPAIGN_STARS = CAMPAIGN_SURVIVORS * 3; // 24 — 3 stars per rescue

export function missionState(id) {
  const def = MISSIONS[id - 1];
  return {
    id, def, delivered: 0, aboard: false, done: false, result: null,
    stormLeft: def.stormMinutes * 60, // seconds — the global countdown
    stormFailed: false,
    lastRescue: null, // debrief measures for the most recent delivery
  };
}

// Next target the pilot should fly toward (for the objective line + marker).
export function nextTargetPos(m, world) {
  if (m.done) return { kind: 'pad', x: m.def.pad.x, y: m.def.pad.y, z: m.def.pad.z };
  // survivor aboard → fly home to the hospital jetty; otherwise → the raft
  if (m.aboard) return { kind: 'pad', x: m.def.pad.x, y: m.def.pad.y, z: m.def.pad.z };
  const r = m.def.ring;
  return { kind: 'ring', x: r.x, y: r.y, z: r.z };
}

function distTo(s, x, y, z) { return Math.hypot(s.x - x, s.y - y, s.z - z); }

function relArrow(s, x, z) {
  const want = Math.atan2(x - s.x, -(z - s.z));
  const rel = (((want - s.heading) * 180 / Math.PI) % 360 + 540) % 360 - 180;
  const a = Math.abs(rel);
  if (a <= 22) return '↑ AHEAD';
  if (a <= 67) return rel > 0 ? '↗ RIGHT' : '↖ LEFT';
  if (a <= 112) return rel > 0 ? '→ RIGHT' : '← LEFT';
  if (a <= 157) return rel > 0 ? '↘ BEHIND-R' : '↙ BEHIND-L';
  return '↓ BEHIND';
}

export function nextTarget(m, world, s) {
  const t = nextTargetPos(m, world);
  const d = Math.round(distTo(s, t.x, t.y, t.z));
  if (m.aboard) return `Survivor aboard — hospital jetty ${d} m ${relArrow(s, t.x, t.z)} — land on the water gentle`;
  const left = m.def.survivors - m.delivered;
  return `Raft ${left} survivor${left === 1 ? '' : 's'} left — ${d} m ${relArrow(s, t.x, t.z)} — splash down on the swell`;
}

// Per-frame mission logic. Returns an event string when something happens.
export function updateMission(m, s, rescue, world, hooks, dt) {
  // --- the storm clock: the global countdown that forces decisions ---
  if (!m.done && !m.stormFailed) {
    m.stormLeft -= dt;
    if (m.stormLeft <= 0) {
      m.stormLeft = 0; m.stormFailed = true;
      radio('LAGOON CONTROL', 'STORM IN — MISSION FAILED, RTB');
      logEvent(`Storm closed in on mission ${m.id} — failed`);
      hooks.onStormFail?.(m);
      return 'STORM CLOSED IN — MISSION FAILED';
    }
  }

  // --- island strike: the flight model flags the crash, the mission ends it ---
  if (s.crashed && !m.done) {
    record.crashes += 1;
    logEvent('Crash into an island — sortie over');
    hooks.onCrash?.('island impact');
    return 'CRASH — ISLAND IMPACT';
  }

  // --- delivery: splash down on the water in the jetty zone with a survivor aboard ---
  // Floating on open water with a survivor aboard is NOT a crash — a flying
  // boat lands on water anywhere. Only the jetty zone counts as a delivery.
  if (m.aboard && s.onWater) {
    if (!overPad(s.x, s.z, m.def.pad)) return null;
    const verdict = touchdown(s, m.def.pad);
    const dmg = applyLanding(s, verdict);
    if (verdict === 'soft' || verdict === 'hard') {
      const sink = s.touchSink;
      const pts = verdict === 'soft' ? 4000 : 2000;
      addScore(pts, `${verdict} splashdown at the jetty (${sink.toFixed(1)} m/s)`, m.id);
      m.delivered += 1;
      record.rescuesDelivered += 1;
      // the debrief for THIS rescue, from real measured values
      const stead = rescue.approachSteadiness ?? 0;
      const wtime = rescue.loadTime ?? 0;
      const stars = (stead >= 80 ? 1 : 0) + (wtime > 0 && wtime <= 12 ? 1 : 0) + (verdict === 'soft' ? 1 : 0);
      record.stars += stars;
      m.lastRescue = {
        steadiness: stead, loadTime: wtime, sink, fuelLeft: Math.round(s.fuel),
        verdict, points: pts, stars, delivered: m.delivered, of: m.def.survivors,
        name: m.def.names[m.delivered - 1] || `SURVIVOR ${m.delivered}`,
        // touchdown plan, all measured at the moment of delivery
        touchdownSpeed: Math.round(s.speed * 1.944), // kt
        offCentre: Math.hypot(s.x - m.def.pad.x, s.z - m.def.pad.z), // m from jetty centre
        hoverErr: rescue.lockErr ?? null, // m — approach error when the lock was earned
      };
      if (record.bestLandingVs === null || sink < record.bestLandingVs) record.bestLandingVs = sink;
      record.hullWear = Math.min(100, record.hullWear + 8);
      s.hullWear = record.hullWear;
      radio('LAGOON CONTROL', `${verdict === 'soft' ? 'SOFT' : 'HARD'} +${pts} — ${m.delivered} OF ${m.def.survivors} HOME`);
      logEvent(`Survivor ${m.delivered}/${m.def.survivors} delivered — ${verdict} splashdown ${sink.toFixed(1)} m/s, ${stars}★`);
      m.aboard = false;
      // the boat stays floating at the jetty, ready for the next raft
      s.onWater = true; s.onGround = true;
      s.y = LIMITS.floatY; s.vy = 0; s.vx = 0; s.vz = 0; s.collective = 0.5;
      resetRescueForNext(rescue);
      if (m.delivered >= m.def.survivors) {
        m.done = true; m.result = 'complete';
        record.missionsComplete += 1;
        record.refitPoints += 1;
        radio('LAGOON CONTROL', `${m.def.name} DONE — ALL ${m.def.survivors} HOME`);
        logEvent(`Mission ${m.id} complete — all ${m.def.survivors} delivered`);
        hooks.onComplete?.(m.def);
        return `${m.def.name} COMPLETE — ALL ${m.def.survivors} DELIVERED +${pts}`;
      }
      return `SURVIVOR DELIVERED ${m.delivered}/${m.def.survivors} +${pts} — NEXT ONE WAITS AT THE RAFT`;
    }
    record.crashes += 1;
    logEvent('Crash at the jetty — sortie over');
    hooks.onCrash?.('jetty impact');
    return 'CRASH — JETTY IMPACT';
  }
  return null;
}
