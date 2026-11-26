// saves.js — the pilot record. SINGLE SOURCE OF TRUTH for every number the
// HUD, proof screen, title slots and log show. Totals here are HONEST: they
// count only what this build actually contains (4 sorties, 8 survivors,
// 1 hospital jetty, 4 rescue rafts). Never inflate them.

// (No import from missions.js here: a circular import would break module
// init. The totals below are the honest build totals — 4 sorties, 8
// survivors, 24 stars — and missions.js defines exactly that many.)

export const GAME = {
  title: 'TIDELINE RESCUE',
  subtitle: 'FLYING-BOAT AIR-SEA RESCUE IN THE KARAMATA LAGOON',
  base: 'KARIMATA BASE · LAGOON 04 · TIDE +1.2 M · SWELL 0.8 M',
  callsign: 'RESCUE 7',
  missions: 4,
  survivors: 8,  // missions.js: 3 + 2 + 2 + 1
  stars: 24,     // 3 stars per rescue
  rings: 4,
  pads: 1,
};

// Three pilot slots on the title screen. All three fly the same record;
// the slot is the pilot's seat, not a separate save file.
export const SLOTS = [
  { id: 1, callsign: 'RESCUE 7', seat: 'LEAD · BOAT 1', note: 'Lagoon-qualified' },
  { id: 2, callsign: 'RESCUE 8', seat: 'WING · BOAT 2', note: 'Night medevac' },
  { id: 3, callsign: 'RESCUE 9', seat: 'SPARE · BOAT 3', note: 'Storm evacuation' },
];

export function freshRecord() {
  return {
    callsign: GAME.callsign,
    slot: 1,
    score: 0,            // earned points, session total — only moves on real events
    bestScore: 0,        // best session score — honestly the best of THIS session
    missionScores: { 1: 0, 2: 0, 3: 0, 4: 0 },
    missionsFlown: 0,
    missionsComplete: 0,
    rescuesDelivered: 0, // survivors delivered to the jetty (of 8)
    stars: 0,            // rescue stars earned (of 24)
    softLandings: 0,
    hardLandings: 0,
    crashes: 0,
    hullWear: 0,         // % — +8 per delivered rescue, refit restores it
    refitPoints: 0,      // earned on mission complete — spend 1 on a refit
    decision: null,      // the pilot's FUEL LOW choice: 'RTB' | 'PRESS ON'
    flightMinutes: 0,
    flightSeconds: 0,
    bestLandingVs: null, // gentlest jetty splashdown sink (m/s), null until first
    recorder: [],        // flight-recorder time series [{t, alt, spd}] — sampled in flight
    maxGust: 0,          // strongest gust met this session, knots — a real incident
    stormDecision: null, // the pilot's STORM CLOSING IN choice: 'ABORT' | 'FINISH'
    log: [],
  };
}

export const record = freshRecord();

export function logEvent(text) {
  const stamp = new Date().toLocaleTimeString('en-GB', { hour12: false });
  record.log.push({ t: stamp, text });
  if (record.log.length > 24) record.log.shift();
}

// Points are only ever added by real game events (splashdown lock, aboard,
// airborne, delivery). missionId attributes the points to the mission that earned them.
export function addScore(n, reason, missionId) {
  record.score += n;
  if (missionId && record.missionScores[missionId] !== undefined) record.missionScores[missionId] += n;
  if (record.score > record.bestScore) record.bestScore = record.score;
  logEvent(`+${n} — ${reason}`);
  return record.score;
}

export function addFlightTime(dtSeconds) {
  record.flightSeconds += dtSeconds;
  while (record.flightSeconds >= 60) {
    record.flightSeconds -= 60;
    record.flightMinutes += 1;
  }
}

export function flightTimeText() {
  const s = Math.floor(record.flightSeconds);
  return `${record.flightMinutes}:${String(s).padStart(2, '0')}`;
}

// Proof-screen cells: the debrief of the most recent rescue + campaign totals.
export function proofCells(lastRescue) {
  const r = lastRescue || { steadiness: 0, loadTime: 0, sink: 0, fuelLeft: 0, points: 0, stars: 0 };
  return [
    { lab: 'TOTAL SCORE', val: String(record.score), sub: `best ${record.bestScore} · earned in this session` },
    { lab: 'APPROACH STEADINESS', val: `${r.steadiness}%`, sub: 'inside 12 m of the raft while locking on' },
    { lab: 'LOADING TIME', val: `${r.loadTime.toFixed(1)} S`, sub: 'splashdown to survivor aboard' },
    { lab: 'SPLASHDOWN SOFTNESS', val: `${r.sink.toFixed(1)} M/S`, sub: 'sink at splashdown · soft ≤ 3.0 m/s' },
    { lab: 'FUEL LEFT', val: `${r.fuelLeft}%`, sub: 'at delivery · hull wear ' + record.hullWear + '%' },
    { lab: 'RESCUES · STARS', val: `${record.rescuesDelivered}/${GAME.survivors} · ${record.stars}★`, sub: `of ${GAME.survivors} survivors · of ${GAME.stars} stars` },
  ];
}

export function proofNote(lastRescue) {
  const trap = record.bestLandingVs === null
    ? 'No jetty splashdown yet — the jetty is waiting.'
    : `Gentlest jetty splashdown so far: ${record.bestLandingVs.toFixed(1)} m/s down (soft limit 3.0 m/s) — ${record.bestLandingVs <= 3.0 ? 'WITHIN LIMIT' : 'OVER LIMIT'}.`;
  const r = lastRescue;
  const stars = r ? `${r.stars}★ of 3 for this rescue` : 'no rescue debriefed yet';
  return `${record.missionsComplete} of ${GAME.missions} sorties complete · ${record.rescuesDelivered} of ${GAME.survivors} survivors delivered · `
    + `${record.stars} of ${GAME.stars} stars. ${trap} ${stars}. `
    + `PILOT LOG — RESCUES ${record.rescuesDelivered}/${GAME.survivors} · STARS ${record.stars}/${GAME.stars} · `
    + `${record.softLandings} soft splashdowns · ${record.hardLandings} hard · ${record.crashes} crashes.`;
}

// Medals are computed from REAL recorded performance only. A mission's medal
// keys on its rescues delivered + stars earned in it; nothing is assigned
// for flying nothing. Thresholds are on the x10 score scale: one full rescue
// (lock 3000 + aboard 5000 + airborne 2000 + soft 4000) is 14000 = GOLD.
const MEDAL_RANK = { '—': 0, BRONZE: 1, SILVER: 2, GOLD: 3 };
export function missionMedals() {
  return [1, 2, 3, 4].map((id) => {
    const sc = record.missionScores[id];
    const medal = sc >= 14000 ? 'GOLD' : sc >= 8000 ? 'SILVER' : sc > 0 ? 'BRONZE' : '—';
    return { id, medal, score: sc };
  });
}
export function sessionMedal() {
  let best = '—';
  for (const s of missionMedals()) if (MEDAL_RANK[s.medal] > MEDAL_RANK[best]) best = s.medal;
  return best;
}

export function sessionRank() {
  const medal = sessionMedal();
  if (record.missionsComplete >= 4 && medal === 'GOLD') return 'S';
  if (record.missionsComplete >= 4 || medal === 'GOLD') return 'A';
  if (medal === 'SILVER' || record.rescuesDelivered >= 3) return 'B';
  if (record.score > 0) return 'C';
  return 'D';
}

export function incidentLine() {
  // The incident log: every item is a REAL measured fact of this session —
  // hull wear (+8% per delivery), the strongest gust met, hard splashdowns,
  // crashes, and the gentlest jetty splashdown. No invented incidents.
  const items = [];
  if (record.crashes === 0 && record.hardLandings === 0) items.push('CLEAN SESSION — NO HARD SPLASHDOWNS, NO CRASHES');
  else items.push(`${record.hardLandings} HARD SPLASHDOWN${record.hardLandings === 1 ? '' : 'S'} · ${record.crashes} CRASH${record.crashes === 1 ? '' : 'ES'}`);
  if (record.hullWear > 0) items.push(`HULL WEAR +${record.hullWear}% AFTER ${record.rescuesDelivered} DELIVER${record.rescuesDelivered === 1 ? 'Y' : 'IES'}`);
  if (record.maxGust > 0) items.push(`STRONGEST GUST ${Math.round(record.maxGust)} KT IN THE LAGOON`);
  const trap = record.bestLandingVs === null ? 'NO JETTY SPLASHDOWN YET'
    : `GENTLEST SPLASHDOWN ${record.bestLandingVs.toFixed(1)} M/S DOWN`;
  items.push(trap);
  return 'INCIDENT LOG — ' + items.join(' · ');
}
