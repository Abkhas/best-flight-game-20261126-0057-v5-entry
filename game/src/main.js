// main.js — renderer, input, game loop, screen state, and the window.__kit
// staging API the screenshot harness drives. No network, no build step.
// TIDELINE RESCUE: a flying boat, not a helicopter — the loop is water
// landing (splash down, taxi, load, take off, deliver), not winching.

import * as THREE from 'three';
import { buildWorld, PAD, groundHeight } from './terrain.js';
import { buildFlyingBoat, poseFlyingBoat, animateFlyingBoat } from './flyingboat.js';
import { freshState, step, LIMITS } from './flight-model.js';
import { MISSIONS, missionState, updateMission, nextTarget, nextTargetPos } from './missions.js';
import { freshRescue, updateRescue, loadNow } from './rescue.js';
import { drawAll } from './instruments.js';
import { updateHUD, setMessage, showMoment, showHUD, renderPersistentBars, showDecision, getDecisionKind } from './hud.js';
import { makeCamera, updateCamera, CAM_MODES } from './camera.js';
import { ensureAudio, updateAudio, chime, thud } from './audio.js';
import { record, logEvent, addFlightTime, GAME } from './saves.js';
import { radio } from './radio.js';
import { showTitle, showProof, showPause, showEnd, showLog, hideScreens } from './screens.js';

// --- renderer / scene ------------------------------------------------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const camera = makeCamera();
const world = buildWorld(scene);
const boat = buildFlyingBoat();
scene.add(boat);

let flight = freshState();
let rescue = freshRescue();
let missionId = 1;
let mission = missionState(1);
let camMode = 'chase';
let camIndex = 0;
let prevCamMode = '';
let screen = 'title'; // title | flying | paused | ended | proof | log
let frozen = false; // capture harness freezes physics after the cover shot
let coverPanel = false; // the cover shot shows the full gauge panel in chase view
let frames = 0;
let lastT = performance.now();
let msgShown = false;
let drive = null; // harness steering: {pitch, bank, yaw, collective} -1..1, merged with keys
let flightSeconds = 0;

// --- mission control -------------------------------------------------------
function beginMission(id, count = true) {
  const def = MISSIONS[id - 1];
  missionId = id;
  mission = missionState(id);
  rescue = freshRescue();
  flight = freshState();
  Object.assign(flight, def.spawn);
  flight.pitch = 0; flight.bank = 0; flight.vx = 0; flight.vy = 0; flight.vz = 0;
  flight.fuel = 100; flight.damage = 0; flight.cableWear = record.cableWear;
  flightSeconds = 0;
  world.setWeather(def.weather);
  camMode = 'chase'; camIndex = 0;
  if (count) {
    record.missionsFlown += 1;
    logEvent(`Mission ${id} started — ${def.name}`);
    radio('LAGOON CONTROL', `RESCUE 7, CLEARED FOR ${def.name.toUpperCase()}`);
    radio('LAGOON CONTROL', def.radio.toUpperCase());
  }
  coverPanel = false;
  setMessage(def.name + ' — ' + def.brief, 5);
  hideScreens();
  showHUD(true);
  applyCamVisibility();
  screen = 'flying';
  msgShown = false;
}

function parkAtBase() {
  // Title backdrop: the boat floats at the hospital jetty in the lagoon sun.
  flight = freshState();
  flight.x = PAD.x + 8; flight.y = 1.2; flight.z = PAD.z + 6;
  flight.heading = 0.5; flight.collective = 0; flight.rotorRpm = 88;
  flight.onGround = true; flight.onWater = true;
  poseFlyingBoat(boat, flight);
}

function applyCamVisibility() {
  const cockpit = camMode === 'cockpit';
  document.getElementById('canopy').classList.toggle('on', cockpit && screen === 'flying');
  // the full gauge panel shows in cockpit flight — and on the cover shot,
  // where the brief demands the panel in the chase frame.
  document.getElementById('panel').classList.toggle('on', (cockpit || coverPanel) && screen === 'flying');
  document.getElementById('reticle').style.display = cockpit && screen === 'flying' ? 'block' : 'none';
  document.getElementById('chart').style.display = screen === 'flying' ? 'block' : 'none';
  layoutPersistentBars();
}

// Persistent slim bars: the top bar shows on the proof + title screens
// (where the full HUD is hidden); the bottom gauge bar shows there too, and
// in chase/raft view while flying (where the big cockpit panel hides).
// In cockpit flight the panel itself is the bottom bar, so the slim one stays off.
function layoutPersistentBars() {
  const top = document.getElementById('pbar-top');
  const bot = document.getElementById('pbar-bottom');
  const staticScreen = screen === 'proof' || screen === 'title';
  top.style.display = staticScreen ? 'flex' : 'none';
  bot.style.display = (staticScreen || (screen === 'flying' && camMode !== 'cockpit' && !coverPanel)) ? 'flex' : 'none';
}

function endMission(title, text) {
  showHUD(false);
  showEnd(title, text);
  screen = 'ended';
}

const hooks = {
  onComplete: (def) => {
    chime(1318);
    setMessage(def.name + ' COMPLETE', 5);
  },
  onCrash: (reason) => {
    thud();
    radio('LAGOON CONTROL', 'MAYDAY — RESCUE LAUNCHED');
    endMission('SORTIE LOST', reason === 'jetty impact'
      ? 'Down at the jetty. The boat is done — press R to fly again.'
      : 'Into the island. The lagoon keeps what it catches — press R to fly again.');
  },
  onStormFail: (m) => {
    thud();
    endMission('STORM CLOSED IN', 'The storm front arrived before the last survivor was '
      + 'delivered. Press R to fly the mission again — faster this time.');
  },
};

// --- refits (turnaround economy) -------------------------------------------
function applyRefit(i) {
  if (record.refitPoints < 1) return false;
  record.refitPoints -= 1;
  if (i === 0) { flight.fuel = Math.min(100, flight.fuel + 30); logEvent('Refit: fuel +30%'); }
  if (i === 1) { flight.damage = 0; logEvent('Refit: hull repaired'); }
  if (i === 2) { flight.hullWear = 0; record.hullWear = 0; logEvent('Refit: new floats'); }
  radio('LAGOON CONTROL', 'REFIT DONE — SHE IS READY');
  return true;
}

// --- input -----------------------------------------------------------------
const keys = {};
let drag = null;

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys[e.code] = true;
  ensureAudio();
  const code = e.code;
  if (code === 'KeyC' && screen === 'flying') {
    camIndex = (camIndex + 1) % CAM_MODES.length;
    camMode = CAM_MODES[camIndex];
    applyCamVisibility();
    setMessage('CAMERA — ' + camMode.toUpperCase(), 2);
  }
  if (code === 'Space' && screen === 'flying') {
    const raft = world.rings.find((r) => r.label === mission.def.ringLabel || r.site === mission.def.ring) || world.rings[0];
    if (loadNow(rescue, flight, raft)) setMessage('LOADING — SURVIVORS COMING ABOARD', 3);
    e.preventDefault();
  }
  if (code === 'KeyP') {
    if (screen === 'flying') { screen = 'paused'; showPause(); }
    else if (screen === 'paused') { screen = 'flying'; hideScreens(); }
  }
  if (code === 'KeyR' && (screen === 'flying' || screen === 'ended' || screen === 'paused')) beginMission(missionId);
  if (code === 'KeyM') {
    if (screen === 'flying') { screen = 'log'; showLog(); }
    else if (screen === 'log') { screen = 'flying'; hideScreens(); }
    else if (screen === 'paused') { screen = 'log'; showLog(); }
  }
  if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4') {
    // A decision banner is up: 1/2 answer it (the other digits do nothing
    // while a decision is pending — no accidental mission switch mid-choice).
    if (screen === 'flying' && (code === 'Digit1' || code === 'Digit2')) {
      const kind = getDecisionKind();
      if (kind === 'storm' && record.stormDecision === null) {
        if (code === 'Digit1') {
          record.stormDecision = 'ABORT';
          radio('RESCUE 7', 'LAGOON CONTROL, RESCUE 7 ABORTING — RTB');
          radio('LAGOON CONTROL', 'ROGER, ABORT — JETTY IS LIT FOR YOU');
          showDecision(false);
          setMessage('DECISION — ABORTING TO THE JETTY', 4);
        } else {
          record.stormDecision = 'FINISH';
          radio('RESCUE 7', 'FINISHING THE RESCUE, CONTROL');
          radio('LAGOON CONTROL', 'ROGER — FINISH IT, FAST');
          showDecision(false);
          setMessage('DECISION — FINISHING THE RESCUE', 4);
        }
        return;
      }
      if (kind === 'fuel' && record.decision === null && flight.fuel <= 12) {
        // the FUEL LOW decision: 1 = RTB to the pad, 2 = press on
        if (code === 'Digit1') {
          record.decision = 'RTB';
          radio('RESCUE 7', 'LAGOON CONTROL, RESCUE 7 RTB — LOW FUEL');
          radio('LAGOON CONTROL', 'ROGER, RTB — JETTY IS LIT FOR YOU');
          showDecision(false);
          setMessage('DECISION — RTB TO THE JETTY', 4);
        } else if (code === 'Digit2') {
          record.decision = 'PRESS ON';
          radio('RESCUE 7', 'LAGOON CONTROL, RESCUE 7 PRESSING ON');
          radio('LAGOON CONTROL', 'ROGER — WATCH THE FUEL, THE STORM IS COMING');
          showDecision(false);
          setMessage('DECISION — PRESSING ON', 4);
        }
        return;
      }
      if (kind) return; // a banner is up but this key is not its answer
    }
    if (screen !== 'title') beginMission(Number(code.slice(-1)));
  }
  if (code === 'Enter' && screen === 'title') beginMission(missionId);
  if (code === 'Escape' && screen === 'log') { screen = 'flying'; hideScreens(); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; ensureAudio(); });
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.dx = e.clientX - drag.x; drag.dy = e.clientY - drag.y;
});
window.addEventListener('pointerup', () => { drag = null; });

document.getElementById('btn-fly').addEventListener('click', () => { ensureAudio(); beginMission(missionId); });
document.getElementById('btn-resume').addEventListener('click', () => { screen = 'flying'; hideScreens(); });
document.getElementById('btn-again').addEventListener('click', () => beginMission(missionId));
document.getElementById('btn-proof-back').addEventListener('click', () => {
  if (screen === 'proof') { screen = 'flying'; hideScreens(); showHUD(true); }
});
document.getElementById('btn-log-back').addEventListener('click', () => { screen = 'flying'; hideScreens(); });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- main loop -------------------------------------------------------------
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - lastT) / 1000 || 0.016);
  lastT = now;
  frames += 1;
  const t = now / 1000;
  world.tick(t);

  if (screen === 'flying' && !frozen) {
    // stick: arrows fly (up = forward), A/D yaw, W/S collective, drag steers.
    // The harness drive overrides keys when set (same input path, real physics).
    const pitchIn = (keys.ArrowUp ? -1 : 0) + (keys.ArrowDown ? 1 : 0)
      + (drag ? drag.dy / 120 : 0) + (drive ? drive.pitch : 0);
    const bankIn = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0)
      + (drag ? drag.dx / 120 : 0) + (drive ? drive.bank : 0);
    const yawIn = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + (drive ? drive.yaw : 0);
    const collIn = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + (drive ? drive.collective : 0);
    // storm gusts: a slow sinusoid crosswind, stronger per mission
    const gust = Math.sin(t * 0.35) * MISSIONS[missionId - 1].gust
      + Math.sin(t * 0.9) * MISSIONS[missionId - 1].gust * 0.4;
    step(flight, {
      pitch: Math.max(-1, Math.min(1, pitchIn)),
      bank: Math.max(-1, Math.min(1, bankIn)),
      yaw: Math.max(-1, Math.min(1, yawIn)),
      collective: Math.max(-1, Math.min(1, collIn)),
    }, dt, gust);
    flightSeconds += dt;
    addFlightTime(dt);
    // flight recorder: altitude + speed sampled twice a second, so the proof
    // screen can draw the real flight as a chart (SQUALL LINE's device).
    record.maxGust = Math.max(record.maxGust, Math.abs(gust) * 1.944);
    if (!record._recT || flightSeconds - record._recT >= 0.5) {
      record._recT = flightSeconds;
      record.recorder.push({ t: Math.round(flightSeconds), alt: Math.round(flight.y * 3.281), spd: Math.round(flight.speed * 1.944) });
      if (record.recorder.length > 300) record.recorder.shift();
    }
    world.markNext?.(nextTargetPos(mission, world), flight);
    const wEvent = updateRescue(rescue, flight, world.rings.find((r) => r.label === mission.def.ringLabel || r.site === mission.def.ring) || world.rings[0], mission, dt, flightSeconds);
    if (wEvent) { setMessage(wEvent, 4); if (/ABOARD|LOCK|SPLASHDOWN/.test(wEvent)) chime(988); }
    const mEvent = updateMission(mission, flight, rescue, world, hooks, dt);
    if (mEvent) { setMessage(mEvent, 5); if (/COMPLETE|DELIVERED/.test(mEvent)) chime(1318); }
    updateHUD(flight, MISSIONS[missionId - 1], nextTarget(mission, world, flight), dt, mission, camMode, rescue);
    drawAll(flight, rescue, mission);
    updateAudio(flight.collective, flight.speed);
    if (flight.fuel <= 0 && !msgShown) { msgShown = true; setMessage('FUEL EMPTY — GLIDING DOWN, FIND THE WATER', 5); }
  }

  poseFlyingBoat(boat, flight);
  animateFlyingBoat(boat, flight, flight.onWater, t);
  const camForView = screen === 'title' ? 'orbit' : camMode;
  const snapCam = camForView !== prevCamMode;
  prevCamMode = camForView;
  const tgt = nextTargetPos(mission, world);
  updateCamera(camera, flight, camForView, t, snapCam, tgt);
  renderer.render(scene, camera);
}

// --- public handles for the capture harness + debugging --------------------
window.__game = {
  get frames() { return frames; },
  get screen() { return screen; },
  get missionId() { return missionId; },
  get camMode() { return camMode; },
  get save() { return record; },
  get flight() { return flight; },
  get mission() { return mission; },
  get rescue() { return rescue; },
  get flightSeconds() { return flightSeconds; },
  beginMission,
  applyRefit,
  boat, world, camera,
};

window.__kit = {
  freeze() { frozen = true; },
  unfreeze() { frozen = false; },
  groundHeight,
  setDrive(d) { drive = d; },
  clearDrive() { drive = null; },
  load() { const raft = world.rings.find((r) => r.label === mission.def.ringLabel || r.site === mission.def.ring) || world.rings[0]; loadNow(rescue, flight, raft); },
  inFrame(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return {
      x: Math.round((v.x + 1) / 2 * window.innerWidth),
      y: Math.round((1 - v.y) / 2 * window.innerHeight),
      visible: v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1,
    };
  },
  // Shot A — fly mission 1 from the jetty (the harness drives the rescue).
  stageRescue() {
    beginMission(1);
    camMode = 'chase'; camIndex = 0; applyCamVisibility();
    setMessage('LAGOON RESCUE — FLY TO THE RAFT', 6);
  },
  // Test-only staging: the exact post-delivery state (rescue 1 delivered,
  // boat floating at the jetty) so the harness can probe the takeoff in isolation.
  stageJettyTakeoff() {
    beginMission(1, false);
    mission.delivered = 1;
    mission.lastRescue = { steadiness: 85, loadTime: 9.8, sink: 0.7, fuelLeft: 79, verdict: 'soft', points: 4000, stars: 2, delivered: 1, of: 3, name: 'BUDI, 42', touchdownSpeed: 4, offCentre: 6.2, hoverErr: 1.4 };
    record.rescuesDelivered = 1; record.stars = 2; record.missionScores[1] = 14000;
    record.score = 14000; record.bestScore = 14000; record.refitPoints = 1; record.bestLandingVs = 0.7;
    flight.x = 0; flight.y = 1.2; flight.z = PAD.z + 1;
    flight.vx = 0; flight.vy = 0; flight.vz = 0; flight.heading = 0;
    flight.collective = 0.5; flight.fuel = 79; flight.onGround = true; flight.onWater = true;
    camMode = 'chase'; camIndex = 0; applyCamVisibility();
    setMessage('RESCUE 1 DELIVERED — NEXT FISHERMAN WAITS AT THE RAFT', 6);
  },
  // Shot 1 — cover: chase view, the boat touching down on the lagoon with
  // spray, a survivor aboard, the raft ahead. The record is the real one
  // earned in the flight; only the camera and the water position are staged
  // (same pattern as NIGHT DECK's stageCover).
  stageCover() {
    const ring = MISSIONS[0].ring;
    // On the water, 14 m south of the raft centre, facing it: the raft
    // reads ahead in the chase frame, the hospital jetty behind it, and the
    // boat fills the frame low over the swell with spray off the hull.
    flight.x = ring.x + 1; flight.y = 1.2; flight.z = ring.z + 14;
    flight.vx = 0; flight.vy = 0; flight.vz = 0;
    flight.heading = 0; flight.pitch = 0; flight.bank = 0;
    flight.collective = 0.5; flight.onGround = true; flight.onWater = true;
    rescue.phase = 'aboard'; rescue.survivorAboard = true; flight.survivorAboard = true;
    rescue.approachSteadiness = 85; rescue.loadTime = 9.8; rescue.splashSink = 0.7;
    rescue.lockErr = 1.4;
    coverPanel = true;
    camMode = 'chase'; camIndex = 0; applyCamVisibility();
    // ONE big moment line only: the small hud-msg would print the same line
    // twice on the cover — the moment line IS the message here.
    showMoment('SPLASHDOWN ✓ PATIENT ABOARD', 6);
    // No second radio line here: the real aboard was already logged during
    // the flight — re-logging it would print the same line twice in the log.
  },
  // Shot 2 — cockpit at dusk, survivor aboard, panel lit, flare on the water.
  stageNight() {
    // Turned for home (toward the jetty) AND AIRBORNE: a cockpit shot taken
    // floating at 1.2 m is all pale water at a grazing angle — the boat must
    // be flying, the lagoon + the lit jetty ahead, the flare on the water.
    flight.heading = 0;
    flight.y = 40; flight.onWater = false; flight.onGround = false;
    flight.vx = 0; flight.vy = 0; flight.vz = 0; flight.collective = 0.6;
    camMode = 'cockpit'; camIndex = 1; applyCamVisibility();
    world.setWeather('night');
    // Stage the storm clock at 4:50 — inside the 5:00 threshold where the
    // STORM CLOSING IN decision appears, so the second decision is visible
    // in the cockpit shot (the decision logic itself is real, not staged).
    mission.stormLeft = 290;
    setMessage('PATIENT ABOARD — FLY HER HOME', 6);
  },
  // Shot 3 — proof screen (debrief of the rescue just delivered).
  stageProof() {
    screen = 'proof'; showHUD(false);
    renderPersistentBars(flight, MISSIONS[missionId - 1], mission, camMode);
    layoutPersistentBars(); showProof(mission.lastRescue);
  },
  // Shot 4 — title screen (flight-plan briefing board).
  stageTitle() {
    parkAtBase(); missionId = 1; screen = 'title'; showHUD(false);
    renderPersistentBars(flight, MISSIONS[0], missionState(1), camMode);
    layoutPersistentBars(); showTitle();
  },
};

// --- boot ------------------------------------------------------------------
parkAtBase();
showTitle();
requestAnimationFrame(loop);
