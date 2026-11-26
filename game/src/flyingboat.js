// flyingboat.js — the rescue flying boat, built from parts: orange/white
// hull with a stepped planing bottom, high wing, twin engines with spinning
// propellers, wing floats, T-tail, rescue livery, and spray + wake when she
// is on the water. No imported models.

import * as THREE from 'three';

function liveryTexture() {
  // Hull side livery: white band, orange stripe, "TIDELINE" in stencil caps.
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#e8eef4'; g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#ff7a2a'; g.fillRect(0, 84, 512, 20);
  g.fillStyle = '#1a2230'; g.font = 'bold 52px "Courier New", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('TIDELINE', 256, 46);
  g.font = 'bold 22px "Courier New", monospace';
  g.fillStyle = '#ff7a2a';
  g.fillText('RESCUE · 7', 256, 116);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function roofTexture() {
  // Wing-top livery: orange plate, "TIDELINE" running nose-to-tail so it
  // reads from the chase camera behind and above the boat.
  const c = document.createElement('canvas'); c.width = 256; c.height = 470;
  const g = c.getContext('2d');
  g.fillStyle = '#ff7a2a'; g.fillRect(0, 0, 256, 470);
  g.fillStyle = '#ffffff'; g.font = 'bold 46px "Courier New", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.save(); g.translate(128, 235); g.rotate(-Math.PI / 2);
  g.fillText('TIDELINE', 0, 0); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildFlyingBoat() {
  const boat = new THREE.Group();
  const white = new THREE.MeshPhongMaterial({ color: 0xe8eef4, specular: 0xc8d8e8, shininess: 80 });
  const orange = new THREE.MeshPhongMaterial({ color: 0xff7a2a, specular: 0xddaa88, shininess: 60 });
  const dark = new THREE.MeshPhongMaterial({ color: 0x232a36, specular: 0x556677, shininess: 50 });
  const glass = new THREE.MeshPhongMaterial({
    color: 0x1a2e42, specular: 0xffffff, shininess: 160, transparent: true, opacity: 0.55,
  });

  // hull: long boat hull (box + bow cone), white with an orange waterline
  const hull = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.2, 11.0), white);
  hull.position.set(0, 0.6, 0); boat.add(hull);
  const bow = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 10), white);
  bow.scale.set(1, 0.72, 1.6); bow.position.set(0, 0.5, -5.4); boat.add(bow);
  const step = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.5, 1.2), orange);
  step.position.set(0, -0.45, 1.2); boat.add(step); // planing step under the hull
  const waterline = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.45, 10.2), orange);
  waterline.position.set(0, -0.35, 0.2); boat.add(waterline);
  // livery plates on both flanks
  const liv = liveryTexture();
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(9.0, 1.6),
      new THREE.MeshBasicMaterial({ map: liv }));
    plate.position.set(s * 1.52, 0.75, 0.2);
    plate.rotation.y = s * Math.PI / 2;
    boat.add(plate);
  }
  // glass cockpit bubble + nose searchlight
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(1.35, 14, 10), glass);
  cockpit.scale.set(0.95, 0.7, 1.1); cockpit.position.set(0, 1.35, -4.2); boat.add(cockpit);
  for (const s of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.0),
      new THREE.MeshPhongMaterial({ color: 0x14283c, specular: 0xffffff, shininess: 180 }));
    win.position.set(s * 1.52, 1.0, -3.0);
    win.rotation.y = s * Math.PI / 2;
    boat.add(win);
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff2c0 }));
  lamp.position.set(0, 0.2, -6.4); boat.add(lamp);
  const beamLight = new THREE.PointLight(0xfff2c0, 20, 60);
  beamLight.position.set(0, 0.2, -6.4); boat.add(beamLight);

  // high wing: one long wing on a pylon, orange tips, livery on top
  const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 2.4), white);
  pylon.position.set(0, 2.3, -0.4); boat.add(pylon);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(20, 0.35, 3.2), white);
  wing.position.set(0, 3.1, -0.4); boat.add(wing);
  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 3.2), orange);
    tip.position.set(s * 9.4, 3.1, -0.4); boat.add(tip);
  }
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 5.5),
    new THREE.MeshBasicMaterial({ map: roofTexture() }));
  roof.rotation.x = -Math.PI / 2;
  roof.position.set(0, 3.3, -0.4);
  boat.add(roof);

  // twin engines: nacelles under the wing + spinning propellers
  const props = [];
  for (const s of [-1, 1]) {
    const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 3.4, 12), dark);
    nac.rotation.x = Math.PI / 2; nac.position.set(s * 4.2, 2.6, -0.6); boat.add(nac);
    const intake = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.4, 12),
      new THREE.MeshBasicMaterial({ color: 0x111111 }));
    intake.rotation.x = Math.PI / 2; intake.position.set(s * 4.2, 2.6, -2.4); boat.add(intake);
    const prop = new THREE.Group();
    for (const a of [0, Math.PI / 2]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.6, 0.12),
        new THREE.MeshBasicMaterial({ color: 0x222222 }));
      blade.rotation.z = a; prop.add(blade);
    }
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), orange);
    prop.add(hub);
    prop.position.set(s * 4.2, 2.6, -2.6); boat.add(prop);
    props.push(prop);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.4, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide }));
    disc.position.set(s * 4.2, 2.6, -2.6); boat.add(disc);
    // wing float under each engine: the boat's outriggers
    const float = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.65, 4.2, 10), orange);
    float.rotation.x = Math.PI / 2; float.position.set(s * 4.2, -0.9, 0.4); boat.add(float);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.6, 0.3), dark);
    strut.position.set(s * 4.2, 0.4, 0.4); boat.add(strut);
  }

  // tail: T-tail with orange fin, white stabilizer high on the fin
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.4, 2.6), orange);
  fin.position.set(0, 2.2, 5.6); boat.add(fin);
  const finStripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.5, 2.6),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  finStripe.position.set(0, 3.2, 5.6); boat.add(finStripe);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.25, 1.8), white);
  stab.position.set(0, 3.9, 5.6); boat.add(stab);
  // tail cone
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.2, 3.0, 10), white);
  tail.rotation.x = Math.PI / 2; tail.position.set(0, 0.9, 5.8); boat.add(tail);

  // rescue hatch + orange door on the starboard flank, aft of the wing
  const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.6, 2.0),
    new THREE.MeshPhongMaterial({ color: 0xff7a2a }));
  hatch.position.set(1.52, 0.7, 2.6); boat.add(hatch);
  // survivor aboard: visible in the open hatch doorway
  const survivor = new THREE.Group();
  const suit = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.9, 4, 8),
    new THREE.MeshPhongMaterial({ color: 0xff7a2a, shininess: 30 }));
  survivor.add(suit);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8),
    new THREE.MeshPhongMaterial({ color: 0xffe9a8 }));
  helmet.position.y = 0.85; survivor.add(helmet);
  survivor.position.set(1.7, 0.9, 2.6); survivor.visible = false; boat.add(survivor);

  // spray + wake: white foam ring under the hull, only on the water
  const wake = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.9, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false }));
  wake.rotation.x = Math.PI / 2; wake.position.set(0, -1.0, 0.5); boat.add(wake);
  const spray = new THREE.Group();
  for (let i = 0; i < 10; i++) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.28, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
    const a = (i / 10) * Math.PI * 2;
    drop.position.set(Math.cos(a) * 2.2, -0.6 + (i % 3) * 0.3, 1.5 + Math.sin(a) * 1.2);
    spray.add(drop);
  }
  spray.visible = false; boat.add(spray);

  // nav lights: red port, green starboard, white tail strobe
  const navL = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff3333 }));
  navL.position.set(-10.2, 3.1, -0.4); boat.add(navL);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), new THREE.MeshBasicMaterial({ color: 0x33ff66 }));
  navR.position.set(10.2, 3.1, -0.4); boat.add(navR);
  const navT = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  navT.position.set(0, 4.1, 6.8); boat.add(navT);

  boat.userData = { props, wake, spray, survivor, navT };
  return boat;
}

// Place the boat group from the flight state. Forward is -z in model space.
export function poseFlyingBoat(boat, s) {
  boat.position.set(s.x, s.y, s.z);
  boat.rotation.order = 'YXZ';
  boat.rotation.y = s.heading;
  boat.rotation.x = -s.pitch;
  boat.rotation.z = s.bank;
}

// Prop spin + strobe + spray/wake on the water. onWater: true while floating.
export function animateFlyingBoat(boat, s, onWater, t) {
  const u = boat.userData;
  const spin = 12 + s.collective * 26; // rad/s, faster with throttle
  for (const p of u.props) p.rotation.z += spin * 0.016;
  u.navT.visible = (t % 1.1) < 0.12;
  const sprayOn = onWater && s.speed > 2;
  u.spray.visible = sprayOn;
  if (sprayOn) {
    // spray kicks up harder with speed — the touchdown moment reads
    const k = Math.min(1, s.speed / 14);
    u.spray.scale.setScalar(0.6 + k);
    u.spray.rotation.y = t * 3;
  }
  u.wake.material.opacity = onWater ? 0.28 + Math.min(0.3, s.speed * 0.02) : 0;
  u.wake.scale.setScalar(1 + Math.sin(t * 2) * 0.05);
  u.survivor.visible = !!s.survivorAboard;
}
