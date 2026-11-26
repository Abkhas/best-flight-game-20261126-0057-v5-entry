// camera.js — three cameras, one pilot. Chase is the default: the whole
// airframe against the peaks. Cockpit rides the nose with the lit panel.
// Raft-cam looks straight DOWN at the raft — the view that proves the approach.

import * as THREE from 'three';

export const CAM_MODES = ['chase', 'cockpit', 'raft'];

export function makeCamera() {
  return new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 9000);
}

// cam: THREE camera, s: flight state, mode, t: seconds, target: ring/pad pos
export function updateCamera(cam, s, mode, t, snap = false, target = null) {
  const hdg = s.heading;
  const fwd = new THREE.Vector3(Math.sin(hdg), 0, -Math.cos(hdg));
  const right = new THREE.Vector3(Math.cos(hdg), 0, Math.sin(hdg));
  const up = new THREE.Vector3(0, 1, 0);

  if (mode === 'cockpit') {
    // Pilot's eye: ABOVE the glass bubble and ahead of the wing — the old
    // eye (fwd 2.8, up 1.25) sat INSIDE the cockpit bubble (local z -5.7..
    // -2.7, y 0.4..2.3), so every cockpit frame was washed pale grey by the
    // tinted glass. At fwd 4.0 / up 2.6 the lens is clear of the bubble,
    // forward of the wing leading edge, over the nose: lagoon ahead.
    const eye = new THREE.Vector3(s.x, s.y, s.z)
      .addScaledVector(fwd, 4.0)
      .addScaledVector(up, 2.6);
    const look = new THREE.Vector3(s.x, s.y, s.z)
      .addScaledVector(fwd, 60)
      .addScaledVector(up, Math.sin(s.pitch) * 30 - 13);
    cam.position.copy(eye);
    cam.up.set(Math.sin(s.bank), Math.cos(s.bank), 0);
    cam.lookAt(look);
  } else if (mode === 'raft') {
    // Raft-cam: high above the boat, looking straight down at the raft —
    // the approach error reads as the ring drifting under the crosshair.
    const tx = target ? target.x : s.x, tz = target ? target.z : s.z;
    const eye = new THREE.Vector3(s.x, s.y + 26, s.z + 10);
    cam.position.copy(eye);
    cam.up.set(0, 0, -1);
    cam.lookAt(tx, (target ? target.y : s.y - 20), tz);
  } else if (mode === 'chase') {
    // 3/4 rear view: far enough that the 19 m rotor fits, offset to the
    // starboard flank so the TIDELINE livery reads — and the camera
    // leans toward the next target (ring / pad), so the lit target ahead
    // stays in frame instead of dropping below it.
    // close + low: the 20 m wingspan fills the frame (the r1 lesson — the
    // aircraft must be >=1/3 of the frame, never a small shape in the centre)
    const eye = new THREE.Vector3(s.x, s.y, s.z)
      .addScaledVector(fwd, -26)
      .addScaledVector(right, 11)
      .addScaledVector(up, 8);
    const look = new THREE.Vector3(s.x, s.y, s.z).addScaledVector(fwd, 18);
    if (target) look.lerp(new THREE.Vector3(target.x, target.y, target.z), 0.2);
    if (snap) cam.position.copy(eye); else cam.position.lerp(eye, 0.4);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
  } else {
    // orbit: wide, high circle around the boat — lagoon, raft and jetty in frame
    const a = t * 0.1;
    cam.position.set(s.x + Math.sin(a) * 70, s.y + 22, s.z + Math.cos(a) * 70);
    cam.up.set(0, 1, 0);
    cam.lookAt(s.x, s.y + 1, s.z);
  }
}
