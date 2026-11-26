// terrain.js — the world: the Karimata Lagoon, a tropical coral lagoon
// archipelago. Turquoise water with a live swell, white sandbars, named
// islands, a coral reef flat, a hospital island with a lit jetty and a
// lighthouse, fishing boats, and a storm front wall in the north.
// groundHeight(x, z) is the single source of truth for the terrain surface:
// over water it is 0 (the water surface); islands rise above it. The flight
// model, the rescue loop and the camera all read it.

import * as THREE from 'three';

export const WATER_Y = 0;                                  // lagoon surface
export const PAD = { x: 0, z: -640, y: 0, r: 42 };          // hospital jetty water zone
export const RAFT_A = { x: 0, z: -260, y: 0, r: 40 };       // reef raft, mission 1
export const RAFT_B = { x: -330, z: -430, y: 0, r: 34 };    // diver raft, mission 2
export const RAFT_C = { x: 310, z: -170, y: 0, r: 34 };     // research hut raft, mission 3
export const RAFT_D = { x: 420, z: 120, y: 0, r: 34 };      // yacht raft, mission 4

// --- deterministic pseudo-noise (seeded, so the lagoon never moves) ---
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function smooth(t) { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); }

// Islands: low gaussians around the lagoon, so the boat always flies between
// recognisable named land. The flight corridor (z axis, x near 0) is open water.
function islandHeight(x, z) {
  let h = 0;
  const islands = [
    [-700, -700, 300, 46], [650, -800, 320, 40], [-950, -150, 320, 34],
    [900, -250, 340, 36], [-550, 450, 280, 26], [750, 550, 300, 30],
    [-250, -950, 260, 32], [180, -1050, 300, 34], [1100, 150, 320, 28],
    [-1150, 250, 300, 30], [0, 900, 340, 26], [-420, 950, 280, 24],
    [0, -800, 150, 8], // hospital island — low, flat-topped
  ];
  for (const [px, pz, pr, ph] of islands) {
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    h += ph * Math.exp(-d2 / (pr * pr));
  }
  // open water is flat: the noise only roughens real islands, never the
  // lagoon surface — a bump in the water would read as an island strike.
  if (h < 1) return 0;
  h += 3 * noise(x * 0.01, z * 0.01) * Math.min(1, h / 10);
  return h;
}

function flatBlend(x, z, cx, cz, r) {
  const d = Math.hypot(x - cx, z - cz);
  return smooth((d - r * 0.55) / (r * 0.75));
}

export function groundHeight(x, z) {
  let h = islandHeight(x, z);
  // flatten a shelf on the hospital island so the hospital + jetty sit on
  // built ground, never a slope.
  const b = flatBlend(x, z, 0, -720, 150);
  h = 6 * (1 - b) + h * b;
  // carve open water at the jetty zone and every raft site: an island skirt
  // reaching into a landing zone would read as a crash on splashdown — and
  // the takeoff run needs a clear water lane (~80 m) out of each site.
  for (const s of [RAFT_A, RAFT_B, RAFT_C, RAFT_D, PAD]) {
    h *= flatBlend(x, z, s.x, s.z, s.r * 2.5);
  }
  return Math.max(0, h);
}

function gradientTexture(stops, w = 16, h = 512) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, h);
  for (const [at, col] of stops) grad.addColorStop(at, col);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowSprite(color = '#ffd27f') {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, color); grad.addColorStop(0.35, color + 'aa'); grad.addColorStop(1, color + '00');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A floating place-name label: gold stencil text on a dark pill, always
// facing the camera. Names are what turn terrain into a PLACE (C1).
function makeLabel(text, scale = 1) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(3,7,15,0.72)';
  g.beginPath(); g.roundRect(6, 10, 500, 76, 14); g.fill();
  g.strokeStyle = 'rgba(255,210,127,0.85)'; g.lineWidth = 3; g.stroke();
  g.fillStyle = '#ffd27f'; g.font = 'bold 44px "Courier New", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  sp.scale.set(110 * scale, 20.6 * scale, 1);
  return sp;
}

export function buildWorld(scene) {
  const world = {
    tick: () => {}, rings: [], pads: [], beam: null, storm: null,
    groundHeight, markNext: null, setWeather: null, clouds: [], water: null,
  };

  // --- tropical sky: deep blue overhead, turquoise horizon, warm sun band ---
  const skyTex = gradientTexture([
    [0.0, '#042a6e'], [0.35, '#0a4a9e'], [0.55, '#0e8ab8'],
    [0.68, '#2ac8d8'], [0.74, '#ffd27f'], [0.80, '#0e8ab8'], [1.0, '#083a5e'],
  ]);
  const sky = new THREE.Mesh(
    new THREE.CylinderGeometry(3600, 3600, 1700, 32, 1, true),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  sky.position.y = 300; scene.add(sky);

  // hard tropical sun + warm ambient, bright enough that the lagoon POPS
  const sun = new THREE.DirectionalLight(0xfff2d0, 1.6);
  sun.position.set(-900, 700, 700); scene.add(sun);
  const fill = new THREE.DirectionalLight(0x9fd8ff, 0.7);
  fill.position.set(600, 500, -900); scene.add(fill);
  scene.add(new THREE.AmbientLight(0x88aacc, 1.6));
  scene.fog = new THREE.Fog(0x1a7a9a, 600, 2400);
  world.setWeather = (mode) => {
    if (mode === 'night') { scene.fog.near = 260; scene.fog.far = 1600; scene.fog.color.set(0x0d1a3a); }
    else if (mode === 'storm') { scene.fog.near = 320; scene.fog.far = 1900; scene.fog.color.set(0x3a4a5e); }
    else { scene.fog.near = 600; scene.fog.far = 2400; scene.fog.color.set(0x1a7a9a); }
  };

  // --- seabed: displaced plane, vertex-coloured sand / reef / palm green ---
  // It sits 0.6 m under the water surface, so the lagoon reads shallow and
  // turquoise where the reef flat is, deep blue where it is not.
  const SIZE = 4200, SEG = 96;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const sand = new THREE.Color(0xe8d8a0), sandDeep = new THREE.Color(0xc8b078);
  const reef = new THREE.Color(0x7fd4c0), reefDeep = new THREE.Color(0x3a9a90);
  const palm = new THREE.Color(0x2e7a4a), palmDark = new THREE.Color(0x1e5a34);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = groundHeight(x, z);
    pos.setY(i, h - 0.6);
    const n = noise(x * 0.02, z * 0.02);
    const n2 = noise(x * 0.008 + 7, z * 0.008 + 3);
    const c = new THREE.Color();
    if (h > 10) c.copy(palm).lerp(palmDark, n * 0.5 + n2 * 0.25);
    else if (h > 2) c.copy(sand).lerp(palm, 0.25 + n * 0.3);
    else if (h > 0) c.copy(sand).lerp(sandDeep, n * 0.4);
    else if (Math.hypot(x - RAFT_A.x, z - RAFT_A.z) < 120) c.copy(reef).lerp(reefDeep, n * 0.4);
    else c.copy(reef).lerp(reefDeep, 0.3 + n * 0.4);
    if (n2 > 0.68) c.lerp(new THREE.Color(0xf4ead8), 0.35); // white sandbars
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const seabed = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
    vertexColors: true, shininess: 24, specular: 0x88bbcc, flatShading: true,
  }));
  scene.add(seabed);

  // --- the lagoon water: a turquoise plane with a live swell ---
  const WSEG = 48;
  const wgeo = new THREE.PlaneGeometry(SIZE, SIZE, WSEG, WSEG);
  wgeo.rotateX(-Math.PI / 2);
  const wpos = wgeo.attributes.position;
  const wbase = new Float32Array(wpos.count * 2);
  for (let i = 0; i < wpos.count; i++) { wbase[i * 2] = wpos.getX(i); wbase[i * 2 + 1] = wpos.getZ(i); }
  const water = new THREE.Mesh(wgeo, new THREE.MeshPhongMaterial({
    color: 0x0fa0b8, transparent: true, opacity: 0.92,
    shininess: 120, specular: 0xccffee, flatShading: true,
  }));
  water.position.y = WATER_Y;
  scene.add(water);
  world.water = water;
  // reef flat: a pale turquoise disc just under the surface at the first raft
  const reefFlat = new THREE.Mesh(new THREE.CircleGeometry(110, 40),
    new THREE.MeshBasicMaterial({ color: 0x7fe0c8, transparent: true, opacity: 0.55, depthWrite: false }));
  reefFlat.rotation.x = -Math.PI / 2; reefFlat.position.set(RAFT_A.x, 0.12, RAFT_A.z);
  scene.add(reefFlat);

  // --- palm trees: dark green fronds on the islands, alive not empty ---
  const trunkMat = new THREE.MeshPhongMaterial({ color: 0x6a4a2e });
  const frondMat = new THREE.MeshPhongMaterial({ color: 0x2e7a4a, shininess: 8 });
  const frondMat2 = new THREE.MeshPhongMaterial({ color: 0x3a9a5a, shininess: 8 });
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, 7, 5);
  const frondGeo = new THREE.ConeGeometry(2.2, 7, 5);
  let palms = 0;
  const plantPalm = (x, z, s) => {
    const h = groundHeight(x, z);
    if (h < 2 || h > 26) return;
    const t = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat); trunk.position.y = 3.5; trunk.rotation.z = 0.12; t.add(trunk);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const f = new THREE.Mesh(frondGeo, i % 2 ? frondMat : frondMat2);
      f.position.set(Math.cos(a) * 1.6, 7.6, Math.sin(a) * 1.6);
      f.rotation.z = Math.cos(a) * 1.1; f.rotation.x = -Math.sin(a) * 1.1;
      t.add(f);
    }
    t.scale.setScalar(s); t.position.set(x, h, z);
    scene.add(t); palms++;
  };
  for (let i = 0; i < 420 && palms < 190; i++) {
    const x = (hash(i, 7) - 0.5) * 3000, z = (hash(i, 13) - 0.5) * 3000;
    const h = groundHeight(x, z);
    if (h < 2 || h > 26) continue;
    if (Math.abs(x) < 90 && z > -720 && z < 220) continue; // keep the flight corridor clear
    if (Math.hypot(x - PAD.x, z - PAD.z) < 90) continue;
    plantPalm(x, z, 0.8 + hash(i, 29) * 0.9);
  }
  // dense palm grove on Karimata Besar — a grove, not three palms
  for (let i = 0; i < 60 && palms < 240; i++) {
    const a = hash(i, 41) * Math.PI * 2, r = Math.sqrt(hash(i, 43)) * 130;
    const x = -700 + Math.cos(a) * r * 1.2, z = -700 + Math.sin(a) * r * 0.8;
    plantPalm(x, z, 0.9 + hash(i, 47) * 0.8);
  }

  // --- clouds: big white puffy billboards drifting overhead ---
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, fog: false,
  });
  for (let i = 0; i < 12; i++) {
    const cl = new THREE.Mesh(new THREE.SphereGeometry(70 + hash(i, 3) * 90, 10, 8), cloudMat);
    cl.scale.y = 0.3;
    cl.position.set((hash(i, 5) - 0.5) * 3200, 420 + hash(i, 11) * 200, (hash(i, 17) - 0.5) * 3200);
    cl.userData.vx = 4 + hash(i, 23) * 6;
    scene.add(cl); world.clouds.push(cl);
  }

  // --- the storm front: a dark wall of cloud in the north, with its name ---
  const frontMat = new THREE.MeshBasicMaterial({ color: 0x1a2438, transparent: true, opacity: 0.95, fog: false });
  for (let i = 0; i < 9; i++) {
    const cl = new THREE.Mesh(new THREE.SphereGeometry(150 + hash(i, 67) * 110, 10, 8), frontMat);
    cl.scale.y = 0.5;
    cl.position.set(-1200 + i * 300, 360 + hash(i, 71) * 160, -1150 - hash(i, 73) * 120);
    scene.add(cl);
  }
  const frontLabel = makeLabel('STORM FRONT', 1.3);
  frontLabel.position.set(0, 580, -1120);
  scene.add(frontLabel);

  // --- island name labels: the lagoon reads as a PLACE ---
  const labels = [
    ['KARIMATA BESAR', -700, -700, 1.2], ['PELAPIS', 650, -800, 1.0],
    ['PENEBANGAN', 900, -250, 1.0], ['HOSPITAL ISLAND', 0, -720, 1.1],
  ];
  for (const [text, x, z, s] of labels) {
    const l = makeLabel(text, s);
    l.position.set(x, groundHeight(x, z) + 52, z);
    scene.add(l);
  }

  // --- fishing boats: small hulls with masts, anchored near the rafts ---
  const boatSpots = [[-60, -200], [90, -320], [-280, -380], [260, -120], [380, 180]];
  for (const [bx, bz] of boatSpots) {
    const b = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3, 1.2, 9),
      new THREE.MeshPhongMaterial({ color: 0x2a6a9a, shininess: 40 }));
    hull.position.y = 0.6; b.add(hull);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 7, 6),
      new THREE.MeshPhongMaterial({ color: 0x6a4a2e }));
    mast.position.y = 4; b.add(mast);
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 4.4),
      new THREE.MeshBasicMaterial({ color: 0xfff2d0, side: THREE.DoubleSide }));
    sail.position.set(0, 4.4, 0.8); b.add(sail);
    b.position.set(bx, 0, bz);
    b.rotation.y = hash(bx, bz) * Math.PI;
    scene.add(b);
  }

  // --- rescue rafts: gold ring + beam + glow on the water, an orange
  // life-raft with survivors aboard, and a red flare ---
  function buildRaft(site, label) {
    const g = new THREE.Group();
    g.position.set(site.x, 0.6, site.z);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(11, 0.55, 8, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd27f }),
    );
    ring.rotation.x = Math.PI / 2; g.add(ring);
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(10.4, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd27f, transparent: true, opacity: 0.14, depthWrite: false }),
    );
    inner.rotation.x = -Math.PI / 2; inner.position.y = 0.1; g.add(inner);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 5, 260, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd27f, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 130; g.add(beam);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowSprite('#ffd27f'), transparent: true, opacity: 0.9, depthWrite: false,
    }));
    glow.scale.set(46, 46, 1); glow.position.y = 4; g.add(glow);
    // the life-raft: orange ring with survivors in orange suits
    const raft = new THREE.Mesh(new THREE.TorusGeometry(4.2, 1.0, 8, 20),
      new THREE.MeshPhongMaterial({ color: 0xff7a2a, shininess: 30 }));
    raft.rotation.x = Math.PI / 2; raft.position.y = 0.4; g.add(raft);
    const raftFloor = new THREE.Mesh(new THREE.CircleGeometry(3.4, 20),
      new THREE.MeshPhongMaterial({ color: 0xe8eef4 }));
    raftFloor.rotation.x = -Math.PI / 2; raftFloor.position.y = 0.2; g.add(raftFloor);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const surv = new THREE.Group();
      const suit = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.9, 4, 8),
        new THREE.MeshPhongMaterial({ color: 0xff7a2a, shininess: 30 }));
      surv.add(suit);
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8),
        new THREE.MeshPhongMaterial({ color: 0xffe9a8 }));
      helmet.position.y = 0.85; surv.add(helmet);
      surv.position.set(Math.cos(a) * 1.6, 0.9, Math.sin(a) * 1.6);
      g.add(surv);
    }
    // red flare on a mast at the raft edge + its light
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 7, 6),
      new THREE.MeshPhongMaterial({ color: 0x222222 }));
    mast.position.set(13, 3.5, 0); g.add(mast);
    const flare = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff3333 }));
    flare.position.set(13, 7.4, 0); g.add(flare);
    const flareGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowSprite('#ff5555'), transparent: true, opacity: 0.45, depthWrite: false,
    }));
    flareGlow.scale.set(6, 6, 1); flareGlow.position.set(13, 7.4, 0); g.add(flareGlow);
    g.userData = { strobe: flare, glow, beam, label, site, flareGlow };
    scene.add(g);
    return { mesh: g, site, label, passed: false, strobe: flare, glow, beam, flareGlow };
  }
  world.rings = [buildRaft(RAFT_A, 'REEF'), buildRaft(RAFT_B, 'DIVER'), buildRaft(RAFT_C, 'HUT'), buildRaft(RAFT_D, 'YACHT')];

  // --- hospital island: white hospital block with a red cross, lit windows,
  // a lighthouse with a rotating beam, and a lit wooden jetty reaching the
  // water-landing zone (PAD) ---
  const hosp = new THREE.Group();
  hosp.position.set(0, 6, -720);
  const block = new THREE.Mesh(new THREE.BoxGeometry(46, 20, 26),
    new THREE.MeshPhongMaterial({ color: 0xf2f0e8, shininess: 20 }));
  block.position.y = 10; hosp.add(block);
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffca6a });
  for (let wy = 5; wy <= 15; wy += 5) for (let wx = -20; wx <= 20; wx += 8) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.6), winMat);
    w.position.set(wx, wy, 13.2); hosp.add(w);
    const w2 = w.clone(); w2.position.z = -13.2; w2.rotation.y = Math.PI; hosp.add(w2);
  }
  const sign = new THREE.Mesh(new THREE.BoxGeometry(12, 12, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }));
  sign.position.set(0, 26, 13.2); hosp.add(sign);
  const cr1 = new THREE.Mesh(new THREE.BoxGeometry(8, 2.6, 0.4),
    new THREE.MeshBasicMaterial({ color: 0xcc2222 }));
  cr1.position.set(0, 26, 13.8); hosp.add(cr1);
  const cr2 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8, 0.4),
    new THREE.MeshBasicMaterial({ color: 0xcc2222 }));
  cr2.position.set(0, 26, 13.8); hosp.add(cr2);
  const hospGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowSprite('#ffca6a'), transparent: true, opacity: 0.5, depthWrite: false,
  }));
  hospGlow.scale.set(90, 90, 1); hospGlow.position.y = 12; hosp.add(hospGlow);
  // lighthouse: white tower with red bands + lamp room + rotating beam
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(3, 4.2, 34, 12),
    new THREE.MeshPhongMaterial({ color: 0xf2f0e8 }));
  tower.position.set(34, 17, -14); hosp.add(tower);
  for (const [by, bh] of [[8, 3], [20, 3]]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, bh, 12),
      new THREE.MeshBasicMaterial({ color: 0xcc2222 }));
    band.position.set(34, by, -14); hosp.add(band);
  }
  const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 4, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
  lampRoom.position.set(34, 36, -14); hosp.add(lampRoom);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(7, 120, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
  beam.rotation.z = Math.PI / 2;
  beam.position.set(34 + 60, 36, -14);
  hosp.add(beam);
  world.beam = beam;
  scene.add(hosp);
  // the jetty: wooden planks from the island shore out to the PAD zone,
  // amber lamps along both edges, a windsock at the end
  const jetty = new THREE.Group();
  const plankMat = new THREE.MeshPhongMaterial({ color: 0x8a6a42 });
  for (let z = -712; z <= -640; z += 6) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(10, 0.5, 5.4), plankMat);
    p.position.set(0, 1.4, z); jetty.add(p);
  }
  for (let z = -712; z <= -640; z += 12) {
    for (const sx of [-5.4, 5.4]) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffb03a }));
      l.position.set(sx, 2.6, z); jetty.add(l);
    }
  }
  const jettyGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowSprite('#ffb03a'), transparent: true, opacity: 0.5, depthWrite: false,
  }));
  jettyGlow.scale.set(60, 60, 1); jettyGlow.position.set(0, 6, -640); jetty.add(jettyGlow);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 12, 6),
    new THREE.MeshPhongMaterial({ color: 0x888888 }));
  pole.position.set(12, 6, -640); jetty.add(pole);
  const sock = new THREE.Mesh(new THREE.ConeGeometry(1.6, 7, 8),
    new THREE.MeshBasicMaterial({ color: 0xff7a2a }));
  sock.rotation.z = Math.PI / 2; sock.position.set(8, 11, -640); jetty.add(sock);
  scene.add(jetty);
  // a wide light beam over the jetty zone, so the delivery target reads
  const jettyBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(6, 10, 300, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xcfe4ff, transparent: true, opacity: 0.30, depthWrite: false, side: THREE.DoubleSide }),
  );
  jettyBeam.position.set(PAD.x, PAD.y + 150, PAD.z);
  scene.add(jettyBeam);
  const jettyLabel = makeLabel('HOSPITAL JETTY', 1.1);
  jettyLabel.position.set(PAD.x, PAD.y + 58, PAD.z);
  scene.add(jettyLabel);
  world.pads = [{ mesh: jetty, pad: PAD, label: 'HOSPITAL JETTY' }];

  // --- the next-target marker: a slim gold beam over the target ---
  const markerBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.0, 2.5, 300, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffd27f, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }),
  );
  scene.add(markerBeam);
  world.markNext = (target) => {
    if (!target) { markerBeam.visible = false; return; }
    markerBeam.visible = true;
    markerBeam.position.set(target.x, target.y + 150, target.z);
  };

  world.tick = (t) => {
    for (const cl of world.clouds) {
      cl.position.x += cl.userData.vx * 0.016;
      if (cl.position.x > 1800) cl.position.x = -1800;
    }
    for (const r of world.rings) {
      r.strobe.material.color.setHex((t % 1.2) < 0.15 ? 0xff3333 : 0x551111);
      const p = 0.75 + Math.sin(t * 3) * 0.25;
      r.glow.material.opacity = p;
      r.mesh.children[0].scale.setScalar(1 + Math.sin(t * 2) * 0.03);
    }
    // the swell: two slow sine waves across the water plane
    const p = wgeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = wbase[i * 2], z = wbase[i * 2 + 1];
      p.setY(i, 0.55 * Math.sin(x * 0.012 + t * 0.9) * Math.cos(z * 0.010 + t * 0.7)
        + 0.3 * Math.sin((x + z) * 0.02 + t * 1.4));
    }
    p.needsUpdate = true;
    wgeo.computeVertexNormals();
    // the lighthouse beam sweeps the lagoon
    if (world.beam) world.beam.rotation.y = t * 0.5;
  };
  return world;
}
