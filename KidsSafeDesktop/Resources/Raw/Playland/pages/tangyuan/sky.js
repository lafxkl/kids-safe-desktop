import * as THREE from "./node_modules/three/build/three.module.js";

const canvas = document.querySelector("#skyCanvas");
const statusText = document.querySelector("#statusText");
const wingLabel = document.querySelector("#wingLabel");
const foodLabel = document.querySelector("#foodLabel");
const growthLabel = document.querySelector("#growthLabel");
const wingFill = document.querySelector("#wingFill");
const foodFill = document.querySelector("#foodFill");
const growthFill = document.querySelector("#growthFill");
const lightCounter = document.querySelector("#lightCounter");
const foodCounter = document.querySelector("#foodCounter");
const laidEggCounter = document.querySelector("#laidEggCounter");
const spiritCounter = document.querySelector("#spiritCounter");
const startBtn = document.querySelector("#startBtn");
const callBtn = document.querySelector("#callBtn");
const resetBtn = document.querySelector("#resetBtn");
const touchButtons = [...document.querySelectorAll(".touch button")];

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfdcf2);
scene.fog = new THREE.FogExp2(0xc9e2f4, 0.018);

const camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.1, 260);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const clock = new THREE.Clock();
const keys = new Set();
const world = new THREE.Group();
const interactables = new THREE.Group();
const clouds = new THREE.Group();
scene.add(world, interactables, clouds);

const player = {
  position: new THREE.Vector3(0, 4.5, 12),
  velocity: new THREE.Vector3(),
  yaw: Math.PI,
  wing: 1,
  food: 0.82,
  foods: 0,
  lights: 0,
  spirits: 0,
  laidEggs: 0,
  growth: 0,
  growthStage: "egg",
  eagleAnnounced: false,
  started: false,
  hatched: false,
  hatching: false,
  hatchProgress: 0,
  clawTime: 0,
  carriedChick: null,
  carriedFood: null,
  eatingFish: null,
  eatingFishTimer: 0,
  grounded: false,
  sleeping: false,
  walkTime: 0,
  flightTime: 0
};

const islandPositions = [
  [0, 0, 0],
  [-18, 7, -22],
  [20, 12, -42],
  [-8, 19, -68],
  [25, 27, -92],
  [-26, 34, -116],
  [4, 43, -146]
];

const lightObjects = [];
const foodObjects = [];
const fishObjects = [];
const predatorObjects = [];
const laidEggObjects = [];
const spiritObjects = [];
let callPulse = null;
let flapQueued = false;
let sunLight = null;
let hemiLight = null;
let skyDomeMaterial = null;
let sunGlow = null;
let moonGlow = null;
let stars = null;

const dayColors = {
  background: new THREE.Color(0xbfdcf2),
  fog: new THREE.Color(0xc9e2f4),
  skyTop: new THREE.Color(0x76aee2),
  skyMiddle: new THREE.Color(0xf7d7af),
  skyBottom: new THREE.Color(0xeef7ff)
};

const nightColors = {
  background: new THREE.Color(0x101a3a),
  fog: new THREE.Color(0x1e3158),
  skyTop: new THREE.Color(0x07112e),
  skyMiddle: new THREE.Color(0x26355f),
  skyBottom: new THREE.Color(0x536a8f)
};

setupLights();
createSkyDome();
createWorld();
createPlayerModel();
createEggModel();
resetPlayer();
updateHud();
animate();

function setupLights() {
  sunLight = new THREE.DirectionalLight(0xfff0c2, 2.1);
  sunLight.position.set(-24, 46, 18);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 120;
  sunLight.shadow.camera.left = -55;
  sunLight.shadow.camera.right = 55;
  sunLight.shadow.camera.top = 55;
  sunLight.shadow.camera.bottom = -55;
  scene.add(sunLight);
  hemiLight = new THREE.HemisphereLight(0xeaf7ff, 0xd7a882, 1.45);
  scene.add(hemiLight);
}

function createSkyDome() {
  const domeGeometry = new THREE.SphereGeometry(180, 48, 24);
  skyDomeMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      topColor: { value: new THREE.Color(0x76aee2) },
      middleColor: { value: new THREE.Color(0xf7d7af) },
      bottomColor: { value: new THREE.Color(0xeef7ff) }
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 middleColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y * 0.5 + 0.5;
        vec3 low = mix(bottomColor, middleColor, smoothstep(0.0, 0.58, h));
        vec3 color = mix(low, topColor, smoothstep(0.48, 1.0, h));
        gl_FragColor = vec4(color, 1.0);
      }
    `
  });
  scene.add(new THREE.Mesh(domeGeometry, skyDomeMaterial));

  sunGlow = new THREE.Mesh(
    new THREE.CircleGeometry(13, 64),
    new THREE.MeshBasicMaterial({ color: 0xffe5a2, transparent: true, opacity: 0.72, depthWrite: false })
  );
  sunGlow.position.set(-54, 58, -72);
  sunGlow.lookAt(camera.position);
  scene.add(sunGlow);

  moonGlow = new THREE.Mesh(
    new THREE.CircleGeometry(9, 48),
    new THREE.MeshBasicMaterial({ color: 0xdce8ff, transparent: true, opacity: 0, depthWrite: false })
  );
  moonGlow.position.set(52, 62, -78);
  moonGlow.lookAt(camera.position);
  scene.add(moonGlow);

  const starPositions = [];
  for (let i = 0; i < 180; i++) {
    const angle = Math.random() * Math.PI * 2;
    const height = THREE.MathUtils.lerp(36, 148, Math.random());
    const radius = THREE.MathUtils.lerp(80, 172, Math.random());
    starPositions.push(Math.cos(angle) * radius, height, Math.sin(angle) * radius - 40);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
  stars = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({ color: 0xf6fbff, size: 0.75, transparent: true, opacity: 0, depthWrite: false })
  );
  scene.add(stars);
}

function createWorld() {
  islandPositions.forEach((pos, index) => createIsland(pos, index));
  createForest();
  createPond();
  createLightTrail();
  createFoodPatches();
  createPredatorBirds();
  createSpiritStones();
  createCloudSea();
}

function createIsland([x, y, z], index) {
  const island = new THREE.Group();
  island.position.set(x, y, z);

  const radius = index === 0 ? 15 : 7 + (index % 3) * 1.8;
  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.8, radius, 1.1, 18),
    new THREE.MeshStandardMaterial({ color: index % 2 ? 0x8dbb8a : 0x94c7a7, roughness: 0.92 })
  );
  top.receiveShadow = true;
  top.castShadow = true;
  island.add(top);

  const base = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.82, 5.5 + index * 0.35, 18),
    new THREE.MeshStandardMaterial({ color: 0xb99574, roughness: 0.96 })
  );
  base.position.y = -3.25;
  base.rotation.y = Math.PI / 18;
  base.castShadow = true;
  island.add(base);

  const shrine = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 1.15, 2.8, 8),
    new THREE.MeshStandardMaterial({ color: 0xf2e5c8, emissive: 0x2d3c58, emissiveIntensity: 0.1, roughness: 0.65 })
  );
  shrine.position.set(0, 1.95, -radius * 0.18);
  shrine.castShadow = true;
  island.add(shrine);

  const grassCount = index === 0 ? 18 : 5;
  for (let i = 0; i < grassCount; i += 1) {
    const angle = (i / grassCount) * Math.PI * 2 + index * 0.5;
    const grass = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 1.2 + Math.random() * 0.5, 5),
      new THREE.MeshStandardMaterial({ color: i % 2 ? 0xb7d77e : 0x76b994, roughness: 0.88 })
    );
    const grassRadius = radius * (0.2 + Math.random() * 0.55);
    grass.position.set(Math.cos(angle) * grassRadius, 1, Math.sin(angle) * grassRadius);
    grass.rotation.z = Math.sin(angle) * 0.22;
    grass.castShadow = true;
    island.add(grass);
  }

  world.add(island);
}

function createForest() {
  const forest = new THREE.Group();
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x7a4b2a, roughness: 0.86 });
  const barkMaterial = new THREE.MeshStandardMaterial({ color: 0x5d3821, roughness: 0.9 });
  const leafMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x2f7c55, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x4f9964, roughness: 0.88 }),
    new THREE.MeshStandardMaterial({ color: 0x6fa75f, roughness: 0.88 })
  ];

  const treeSpots = [
    [-10.5, 0, -5.8], [-8.5, 0, -10.2], [-4.2, 0, -11.6], [1.4, 0, -12.4],
    [6.4, 0, -10.8], [10.4, 0, -6.6], [11.4, 0, -1.2], [9.4, 0, 5.5],
    [5.6, 0, 9.5], [0.6, 0, 11.2], [-4.4, 0, 10.2], [-9.8, 0, 6.6],
    [-12.2, 0, 0.8], [-6.6, 0, -6.4], [6.8, 0, -4.8]
  ];

  treeSpots.forEach(([x, y, z], index) => {
    const tree = new THREE.Group();
    tree.position.set(x, y + 0.72, z);
    const height = 2.6 + (index % 4) * 0.45;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, height, 8), index % 3 ? trunkMaterial : barkMaterial);
    trunk.position.y = 0.65 + height / 2;
    trunk.castShadow = true;
    tree.add(trunk);

    const crownLevels = index % 2 ? 3 : 2;
    for (let level = 0; level < crownLevels; level += 1) {
      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(1.05 - level * 0.12, 1.35, 9),
        leafMaterials[(index + level) % leafMaterials.length]
      );
      crown.position.y = height + 0.9 + level * 0.62;
      crown.rotation.y = index * 0.37 + level;
      crown.castShadow = true;
      tree.add(crown);
    }
    forest.add(tree);
  });

  for (let i = 0; i < 26; i += 1) {
    const angle = (i / 26) * Math.PI * 2;
    const radius = 4.2 + Math.random() * 8.6;
    const bush = new THREE.Mesh(
      new THREE.SphereGeometry(0.28 + Math.random() * 0.18, 12, 8),
      leafMaterials[i % leafMaterials.length]
    );
    bush.position.set(Math.cos(angle) * radius, 1.05, Math.sin(angle) * radius);
    bush.scale.set(1.3, 0.55, 0.9);
    bush.castShadow = true;
    forest.add(bush);
  }

  world.add(forest);
}

function createLightTrail() {
  const lightMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3a3, transparent: true, opacity: 0.96 });
  const haloMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false });
  const placements = [
    [4, 4, -8],
    [-10, 10, -22],
    [-20, 13, -31],
    [8, 18, -45],
    [20, 21, -56],
    [-3, 28, -74],
    [20, 35, -96],
    [-20, 42, -119],
    [3, 51, -145]
  ];

  placements.forEach((pos, index) => {
    const light = new THREE.Group();
    light.position.set(...pos);
    light.userData = { type: "light", collected: false, phase: index * 0.7 };

    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), lightMaterial.clone());
    const halo = new THREE.Mesh(new THREE.SphereGeometry(1.8, 24, 12), haloMaterial.clone());
    light.add(core, halo);
    interactables.add(light);
    lightObjects.push(light);
  });
}

function createFoodPatches() {
  const foodPlacements = [
    { pos: [0.6, 2.2, 2.1], kind: "seed" },
    { pos: [-2.8, 1.35, 2.4], kind: "berry" },
    { pos: [4, 5.6, -9], kind: "bread" },
    { pos: [-16, 8.35, -18], kind: "seed" },
    { pos: [-21, 8.35, -26], kind: "berry" },
    { pos: [-13, 12.2, -31], kind: "bread" },
    { pos: [22, 13.35, -38], kind: "seed" },
    { pos: [17, 13.35, -46], kind: "berry" },
    { pos: [-8, 20.3, -63], kind: "seed" },
    { pos: [-2, 26.5, -75], kind: "bread" },
    { pos: [27, 28.25, -90], kind: "berry" },
    { pos: [-25, 35.3, -113], kind: "seed" }
  ];

  foodPlacements.forEach(({ pos, kind }, index) => {
    const food = createFoodItem(kind, index);
    food.position.set(...pos);
    food.userData.phase = index * 0.55;
    interactables.add(food);
    foodObjects.push(food);
  });
}

function createPond() {
  const pond = new THREE.Group();
  pond.position.set(-5.8, 0.72, 4.2);

  const water = new THREE.Mesh(
    new THREE.CircleGeometry(1.82, 48),
    new THREE.MeshStandardMaterial({
      color: 0xa9d8d3,
      transparent: true,
      opacity: 0.22,
      roughness: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.scale.set(1.46, 1, 0.66);
  water.position.y = 0.026;
  water.receiveShadow = false;
  water.renderOrder = 1;
  pond.add(water);

  const rimMaterial = new THREE.MeshStandardMaterial({ color: 0x7aa36b, roughness: 0.9 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.08, 8, 48), rimMaterial);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1.55, 0.74, 1);
  rim.position.y = 0.06;
  pond.add(rim);

  world.add(pond);

  const fishPlacements = [
    [-6.6, 0.95, 4.1],
    [-5.5, 0.96, 4.65],
    [-4.7, 0.95, 3.85],
    [-6.1, 0.96, 3.35],
    [-7.2, 0.95, 4.8]
  ];
  fishPlacements.forEach((pos, index) => {
    const fish = createFish(index);
    fish.position.set(...pos);
    fish.userData.home = new THREE.Vector3(...pos);
    fish.userData.phase = index * 1.2;
    interactables.add(fish);
    fishObjects.push(fish);
  });
}

function createFish(index) {
  const fish = new THREE.Group();
  fish.userData = { eaten: false, respawnTimer: 0, phase: 0, home: new THREE.Vector3() };
  const fishMaterial = new THREE.MeshStandardMaterial({ color: index % 2 ? 0xf2c34d : 0x58a6d6, roughness: 0.55 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 8), fishMaterial);
  body.scale.set(1.45, 0.7, 0.55);
  body.castShadow = true;
  fish.add(body);

  const tail = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.22, 4),
    new THREE.MeshStandardMaterial({ color: index % 2 ? 0xd78933 : 0x327da8, roughness: 0.62 })
  );
  tail.position.x = 0.25;
  tail.rotation.z = Math.PI / 2;
  fish.add(tail);
  return fish;
}

function createPredatorBirds() {
  const routes = [
    { center: new THREE.Vector3(-1.5, 5.2, 2.5), radius: 8.2, phase: 0 },
    { center: new THREE.Vector3(4.8, 4.6, -2.5), radius: 6.6, phase: Math.PI }
  ];

  routes.forEach((route, index) => {
    const bird = createPredatorBird(index);
    bird.userData = { ...route };
    interactables.add(bird);
    predatorObjects.push(bird);
  });
}

function createPredatorBird(index) {
  const bird = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: index ? 0x2e2a26 : 0x3b2418, roughness: 0.72 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.38, 18, 10), dark);
  body.scale.set(1.25, 0.72, 0.62);
  bird.add(body);

  const wingMaterial = new THREE.MeshStandardMaterial({ color: index ? 0x51483e : 0x5a341f, roughness: 0.75, side: THREE.DoubleSide });
  [-1, 1].forEach((side) => {
    const wing = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.45, 4), wingMaterial);
    wing.position.x = side * 0.62;
    wing.rotation.set(0, 0, side * -Math.PI / 2.4);
    wing.scale.set(1, 0.44, 0.2);
    bird.add(wing);
  });

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 4), new THREE.MeshStandardMaterial({ color: 0xe6a844, roughness: 0.62 }));
  beak.position.z = -0.44;
  beak.rotation.x = -Math.PI / 2;
  bird.add(beak);
  return bird;
}

function createFoodItem(kind, index) {
  const food = new THREE.Group();
  const color = kind === "berry" ? 0xe75065 : kind === "bread" ? 0xf3bd62 : 0xffdc65;
  const accent = kind === "berry" ? 0x6fac62 : kind === "bread" ? 0xb66b3c : 0xa0702c;
  food.userData = { type: "food", kind, eaten: false, respawnTimer: 0, phase: 0 };

  const bodyGeometry = kind === "bread"
    ? new THREE.BoxGeometry(0.68, 0.42, 0.52)
    : new THREE.SphereGeometry(kind === "seed" ? 0.27 : 0.34, 16, 10);
  const body = new THREE.Mesh(
    bodyGeometry,
    new THREE.MeshStandardMaterial({ color, roughness: 0.74, emissive: color, emissiveIntensity: 0.08 })
  );
  body.castShadow = true;
  body.rotation.set(0.2, index * 0.4, 0.12);
  food.add(body);

  const topper = new THREE.Mesh(
    kind === "berry" ? new THREE.ConeGeometry(0.16, 0.34, 6) : new THREE.TorusGeometry(0.22, 0.025, 6, 18),
    new THREE.MeshStandardMaterial({ color: accent, roughness: 0.82 })
  );
  topper.position.y = kind === "berry" ? 0.36 : 0.02;
  topper.rotation.x = kind === "berry" ? 0.4 : Math.PI / 2;
  food.add(topper);

  const scent = new THREE.Mesh(
    new THREE.RingGeometry(0.48, 0.52, 28),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
  );
  scent.rotation.x = Math.PI / 2;
  scent.position.y = 0.08;
  food.add(scent);

  return food;
}

function createSpiritStones() {
  const placements = [
    [-19, 8.7, -22],
    [21, 13.7, -42],
    [5, 44.7, -146]
  ];

  placements.forEach((pos, index) => {
    const stone = new THREE.Group();
    stone.position.set(...pos);
    stone.userData = { type: "spirit", lit: false };

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 3, 0.55),
      new THREE.MeshStandardMaterial({ color: 0xead9c1, emissive: 0x26334d, emissiveIntensity: 0.12, roughness: 0.72 })
    );
    body.castShadow = true;
    const sigil = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.05, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0x8fe6ef, transparent: true, opacity: 0.52 })
    );
    sigil.position.z = 0.31;
    sigil.rotation.x = Math.PI / 2;
    stone.add(body, sigil);
    interactables.add(stone);
    spiritObjects.push(stone);
  });
}

function createCloudSea() {
  const cloudMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    roughness: 1,
    depthWrite: false
  });

  for (let i = 0; i < 72; i += 1) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), cloudMaterial);
    const spread = 150;
    puff.position.set((Math.random() - 0.5) * spread, -5 - Math.random() * 12, -Math.random() * 180 + 18);
    puff.scale.set(5 + Math.random() * 9, 0.7 + Math.random() * 1.2, 2.2 + Math.random() * 4.2);
    puff.rotation.y = Math.random() * Math.PI;
    clouds.add(puff);
  }
}

function createPlayerModel() {
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x7b5435, roughness: 0.86 });
  const bellyMaterial = new THREE.MeshStandardMaterial({ color: 0xb99368, roughness: 0.82 });
  const headMaterial = new THREE.MeshStandardMaterial({ color: 0x4c3424, roughness: 0.86 });
  const beakMaterial = new THREE.MeshStandardMaterial({ color: 0xc9842e, roughness: 0.64 });
  const footMaterial = new THREE.MeshStandardMaterial({ color: 0xd9a333, roughness: 0.76 });
  const tailMaterial = new THREE.MeshStandardMaterial({ color: 0x5b3a24, roughness: 0.78, side: THREE.DoubleSide });
  const wingMaterial = new THREE.MeshStandardMaterial({
    color: 0xc79255,
    emissive: 0x5f3517,
    emissiveIntensity: 0.12,
    transparent: true,
    opacity: 0.94,
    roughness: 0.68,
    metalness: 0.02,
    side: THREE.DoubleSide
  });
  const featherMaterial = new THREE.LineBasicMaterial({ color: 0xffe0a3, transparent: true, opacity: 0.9 });
  const glowMaterial = new THREE.MeshBasicMaterial({ color: 0xfff0aa, transparent: true, opacity: 0.72 });

  const avatar = new THREE.Group();
  avatar.name = "avatar";

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.58, 26, 18), bodyMaterial);
  body.position.y = 0.72;
  body.scale.set(0.94, 1.02, 0.76);
  body.castShadow = true;
  avatar.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.36, 20, 12), bellyMaterial);
  belly.position.set(0, 0.64, -0.34);
  belly.scale.set(0.95, 1.15, 0.28);
  avatar.add(belly);

  const downMaterial = new THREE.MeshBasicMaterial({ color: 0xd9c19a, transparent: true, opacity: 0.54 });
  for (let i = 0; i < 9; i += 1) {
    const patch = new THREE.Mesh(new THREE.SphereGeometry(0.045 + (i % 3) * 0.012, 8, 5), downMaterial);
    patch.position.set(Math.sin(i * 1.8) * 0.28, 0.45 + (i % 4) * 0.16, -0.44 + Math.cos(i * 1.3) * 0.04);
    patch.scale.set(1.25, 0.75, 0.2);
    avatar.add(patch);
  }

  const leftLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.34, 5, 8), footMaterial);
  leftLeg.position.set(-0.18, 0.02, 0.02);
  leftLeg.castShadow = true;
  avatar.add(leftLeg);

  const rightLeg = leftLeg.clone();
  rightLeg.position.x = 0.18;
  avatar.add(rightLeg);

  const leftFoot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.34), footMaterial);
  leftFoot.position.set(-0.2, -0.18, -0.12);
  leftFoot.scale.set(1.12, 1, 1.08);
  leftFoot.castShadow = true;
  avatar.add(leftFoot);

  const rightFoot = leftFoot.clone();
  rightFoot.position.x = 0.2;
  avatar.add(rightFoot);

  const leftToe = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.26, 6), footMaterial);
  leftToe.position.set(-0.2, -0.18, -0.32);
  leftToe.rotation.x = Math.PI / 2;
  leftToe.castShadow = true;
  avatar.add(leftToe);

  const rightToe = leftToe.clone();
  rightToe.position.x = 0.2;
  avatar.add(rightToe);

  const talonMaterial = new THREE.MeshStandardMaterial({ color: 0x2a2119, roughness: 0.7 });
  const talons = new THREE.Group();
  [-0.28, -0.2, -0.12, 0.12, 0.2, 0.28].forEach((x, index) => {
    const talon = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.16, 6), talonMaterial);
    talon.position.set(x, -0.19, index < 3 ? -0.33 : -0.33);
    talon.rotation.x = Math.PI / 2.2;
    talon.castShadow = true;
    talons.add(talon);
  });
  talons.visible = false;
  avatar.add(talons);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 16), headMaterial);
  head.position.set(0, 1.42, -0.08);
  head.scale.set(0.98, 0.86, 0.92);
  head.castShadow = true;
  avatar.add(head);

  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0x2c2525 });
  [-0.14, 0.14].forEach((x) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), eyeMaterial);
    eye.position.set(x, 1.46, -0.43);
    avatar.add(eye);
  });

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 4), beakMaterial);
  beak.position.set(0, 1.4, -0.72);
  beak.rotation.x = -Math.PI / 2;
  beak.scale.set(1.28, 0.78, 0.92);
  beak.castShadow = true;
  avatar.add(beak);

  const hook = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 6), beakMaterial);
  hook.position.set(0, 1.28, -0.86);
  hook.rotation.x = -0.32;
  hook.scale.set(0.48, 0.7, 0.58);
  hook.castShadow = true;
  hook.visible = true;
  avatar.add(hook);

  const crestMaterial = new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.72 });
  for (let i = -1; i <= 1; i += 1) {
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.26, 6), crestMaterial);
    crest.position.set(i * 0.09, 1.78 - Math.abs(i) * 0.03, -0.1);
    crest.rotation.z = i * -0.16;
    crest.castShadow = true;
    avatar.add(crest);
  }

  for (let i = -1; i <= 1; i += 1) {
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.72, 5), tailMaterial);
    tail.position.set(i * 0.16, 0.58, 0.56);
    tail.rotation.set(Math.PI / 2.35, i * 0.12, i * -0.18);
    tail.scale.set(0.9, 1, 0.42);
    tail.castShadow = true;
    avatar.add(tail);
  }

  const wingRoot = new THREE.Group();
  wingRoot.position.set(0, 1.05, 0.2);
  wingRoot.scale.set(1.34, 1.08, 1);
  avatar.add(wingRoot);

  const leftWing = createWing(-1, wingMaterial, featherMaterial);
  const rightWing = createWing(1, wingMaterial, featherMaterial);
  wingRoot.add(leftWing, rightWing);
  wingRoot.scale.set(0.11, 0.28, 1);
  leftWing.rotation.y = 1.34;
  rightWing.rotation.y = -1.34;
  leftWing.rotation.z = 1.78;
  rightWing.rotation.z = -1.78;

  const chestGlow = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 8), glowMaterial);
  chestGlow.position.set(0, 0.92, -0.48);
  avatar.add(chestGlow);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.18, 0.014, 8, 36),
    new THREE.MeshBasicMaterial({ color: 0xffe7a2, transparent: true, opacity: 0.58 })
  );
  halo.position.set(0, 0.92, -0.5);
  halo.rotation.x = Math.PI / 2;
  avatar.add(halo);

  player.mesh = avatar;
  player.wings = { left: leftWing, right: rightWing, root: wingRoot, halo, chestGlow };
  player.parts = { leftLeg, rightLeg, leftFoot, rightFoot, leftToe, rightToe, talons };
  player.birdParts = { body, belly, head, beak, hook, talons };
  player.birdMaterials = { body: bodyMaterial, belly: bellyMaterial, head: headMaterial, beak: beakMaterial, foot: footMaterial, tail: tailMaterial, wing: wingMaterial, down: downMaterial };
  scene.add(avatar);
}

function createEggModel() {
  const egg = new THREE.Group();
  egg.name = "egg";
  const shellParts = [];

  const shellMaterial = new THREE.MeshStandardMaterial({ color: 0xfff0cf, roughness: 0.74 });
  const blushMaterial = new THREE.MeshBasicMaterial({ color: 0xf0b28a, transparent: true, opacity: 0.34 });
  const crackMaterial = new THREE.LineBasicMaterial({ color: 0x6b513e, transparent: true, opacity: 0 });
  const nestMaterial = new THREE.MeshStandardMaterial({ color: 0xb98546, roughness: 0.9 });

  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.58, 32, 22), shellMaterial);
  shell.position.y = 0.72;
  shell.scale.set(0.86, 1.2, 0.86);
  shell.castShadow = true;
  egg.add(shell);
  shellParts.push(shell);

  for (let i = 0; i < 5; i += 1) {
    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.07 + i * 0.01, 10, 6), blushMaterial);
    spot.position.set(Math.sin(i * 1.7) * 0.28, 0.56 + i * 0.13, -0.42 + Math.cos(i) * 0.04);
    spot.scale.set(1.25, 0.75, 0.22);
    egg.add(spot);
    shellParts.push(spot);
  }

  const nest = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.11, 10, 28), nestMaterial);
  nest.position.y = 0.02;
  nest.rotation.x = Math.PI / 2;
  nest.castShadow = true;
  egg.add(nest);

  for (let i = 0; i < 14; i += 1) {
    const twig = new THREE.Mesh(
      new THREE.BoxGeometry(0.9 + Math.random() * 0.45, 0.055, 0.075),
      nestMaterial
    );
    const angle = (i / 14) * Math.PI * 2;
    twig.position.set(Math.cos(angle) * 0.34, -0.01 + Math.random() * 0.08, Math.sin(angle) * 0.34);
    twig.rotation.set(Math.random() * 0.25, angle, Math.random() * 0.22);
    twig.castShadow = true;
    egg.add(twig);
  }

  const cracks = new THREE.Group();
  [
    [[0, 1.18, -0.5], [0.08, 1.03, -0.52], [-0.03, 0.9, -0.52], [0.13, 0.76, -0.52]],
    [[-0.16, 0.98, -0.51], [-0.28, 0.86, -0.52], [-0.18, 0.72, -0.52]],
    [[0.14, 1.02, -0.51], [0.28, 0.92, -0.52], [0.22, 0.78, -0.52]]
  ].forEach((line) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(line.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    cracks.add(new THREE.Line(geometry, crackMaterial.clone()));
  });
  egg.add(cracks);
  shellParts.push(cracks);

  player.egg = egg;
  player.eggCracks = cracks;
  player.eggShellParts = shellParts;
  scene.add(egg);
}

function createWing(side, wingMaterial, featherMaterial) {
  const wing = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(side * 0.5, 0.86, side * 1.7, 1.08, side * 2.62, 0.38);
  shape.bezierCurveTo(side * 2.2, 0.1, side * 1.94, -0.1, side * 1.7, -0.35);
  shape.bezierCurveTo(side * 1.16, -0.18, side * 0.54, -0.08, 0, -0.02);
  shape.bezierCurveTo(side * 0.1, -0.08, side * 0.1, -0.02, 0, 0);

  const wingMesh = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), wingMaterial.clone());
  wingMesh.castShadow = true;
  wing.add(wingMesh);

  const coverMaterial = new THREE.MeshBasicMaterial({ color: 0xf6c77e, transparent: true, opacity: 0.42, side: THREE.DoubleSide });
  const coverShape = new THREE.Shape();
  coverShape.moveTo(0, 0.02);
  coverShape.bezierCurveTo(side * 0.45, 0.52, side * 1.28, 0.7, side * 1.92, 0.24);
  coverShape.bezierCurveTo(side * 1.48, 0.1, side * 0.76, 0.02, 0, -0.03);
  const coverts = new THREE.Mesh(new THREE.ShapeGeometry(coverShape, 16), coverMaterial);
  coverts.position.z = 0.026;
  wing.add(coverts);

  const points = [];
  for (let i = 0; i < 7; i += 1) {
    const t = i / 6;
    points.push(0, 0.02, 0.022);
    points.push(side * (0.55 + t * 1.66), 0.48 - t * 0.72, 0.022);
    points.push(0, -0.01, 0.024);
    points.push(side * (0.82 + t * 1.46), 0.14 - t * 0.48, 0.024);
  }
  const veins = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3)), featherMaterial);
  wing.add(veins);

  for (let i = 0; i < 9; i += 1) {
    const t = i / 8;
    const feather = new THREE.Mesh(
      new THREE.ConeGeometry(0.085, 0.58 - t * 0.16, 8),
      new THREE.MeshBasicMaterial({ color: i < 4 ? 0x6b3f22 : 0xffe6aa, transparent: true, opacity: 0.9 })
    );
    feather.position.set(side * (1.14 + t * 1.08), -0.2 - t * 0.18, 0.04);
    feather.rotation.z = side * (0.82 + t * 0.56);
    feather.rotation.x = Math.PI / 2;
    feather.scale.x = 0.8 + t * 0.7;
    wing.add(feather);
  }

  wing.position.x = side * 0.18;
  wing.rotation.set(-0.08, side * -0.22, side * -0.08);
  wing.userData.baseY = wing.rotation.y;
  wing.userData.baseZ = wing.rotation.z;
  return wing;
}

function resetPlayer() {
  player.position.set(0, groundHeightNear(new THREE.Vector3(0, 0, 3)) + eggGroundOffset(), 3);
  player.velocity.set(0, 0, 0);
  player.yaw = Math.PI;
  player.wing = 1;
  player.food = Math.max(player.food, 0.72);
  player.growth = 0;
  player.growthStage = "egg";
  player.eagleAnnounced = false;
  player.hatched = false;
  player.hatching = false;
  player.hatchProgress = 0;
  player.grounded = true;
  player.sleeping = false;
  player.flightTime = 0;
  if (player.mesh) player.mesh.visible = false;
  if (player.egg) {
    player.egg.visible = true;
    player.egg.position.copy(player.position);
    player.egg.rotation.set(0, 0, 0);
    player.egg.scale.setScalar(1);
  }
  if (player.eggShellParts) player.eggShellParts.forEach((part) => {
    part.visible = true;
  });
  statusText.textContent = "森林鸟巢里有一颗温暖的鸟蛋，先把它孵出来。";
  startBtn.textContent = "开始孵化";
}

function updatePlayer(delta) {
  if (!player.hatched) return;
  updateGrowth(delta);
  player.clawTime = Math.max(0, player.clawTime - delta);
  const forward = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  const right = new THREE.Vector3(forward.z, 0, -forward.x);
  const move = new THREE.Vector3();
  const gliding = keys.has("ShiftLeft") || keys.has("ShiftRight");
  const flapping = keys.has("Space") || keys.has("KeyX");
  const hungerDrain = player.sleeping ? -0.028 : player.grounded ? 0.006 : gliding ? 0.011 : 0.016;
  player.food = Math.max(0, player.food - hungerDrain * delta);

  if (player.sleeping) {
    player.velocity.x *= Math.pow(0.01, delta);
    player.velocity.z *= Math.pow(0.01, delta);
    player.wing = Math.min(1, player.wing + 0.42 * delta);
    player.food = Math.min(1, player.food + 0.018 * delta);
  } else {
    if (keys.has("KeyW") || keys.has("ArrowUp")) move.add(forward);
    if (keys.has("KeyS") || keys.has("ArrowDown")) move.sub(forward);
    if (keys.has("KeyA") || keys.has("ArrowLeft")) {
      player.yaw += delta * 1.9;
    }
    if (keys.has("KeyD") || keys.has("ArrowRight")) {
      player.yaw -= delta * 1.9;
    }
  }

  if (move.lengthSq() > 0) {
    move.normalize();
    const hungerSpeed = THREE.MathUtils.lerp(0.72, 1, player.food);
    const ageSpeed = THREE.MathUtils.lerp(0.72, 1.18, player.growth);
    const speed = (player.grounded ? 5.8 + player.growth * 2.3 : gliding ? 19 : 13.5) * hungerSpeed * ageSpeed * (isInPond(player.position) ? 0.72 : 1);
    player.velocity.x += move.x * speed * delta;
    player.velocity.z += move.z * speed * delta;
  }

  const canFly = player.growth >= 0.42;
  if (flapQueued && !player.sleeping && player.wing > 0.08 && player.food > 0.04) {
    if (!canFly) {
      statusText.textContent = "刚孵化的小鸟还飞不起来，先去池塘边抓小鱼吃。";
      flapQueued = false;
    } else {
    player.velocity.y = Math.max(player.velocity.y, player.grounded ? 8.8 : 5.4);
    player.velocity.y += player.grounded ? 2.4 : 1.25;
    player.wing = Math.max(0, player.wing - (player.grounded ? 0.2 : 0.13));
    player.food = Math.max(0, player.food - 0.018);
    player.grounded = false;
    statusText.textContent = "飞起来了，按住 Shift 可以滑翔更远。";
    }
  }
  flapQueued = false;

  if (flapping && !player.sleeping && canFly && player.wing > 0.02 && player.food > 0.02) {
    player.velocity.y += (player.grounded ? 18 : 12) * delta;
    player.wing = Math.max(0, player.wing - 0.2 * delta);
    player.food = Math.max(0, player.food - 0.018 * delta);
  }

  const horizontalSpeed = Math.hypot(player.velocity.x, player.velocity.z);
  if (!player.grounded && gliding) {
    const glideLift = THREE.MathUtils.clamp(horizontalSpeed * 0.11, 0, 1.8);
    player.velocity.y += glideLift * delta;
  }

  player.velocity.y -= (gliding ? 3.1 : 7.2) * delta;
  const horizontalDrag = player.grounded ? 0.08 : gliding ? 0.34 : 0.22;
  const verticalDrag = gliding ? 0.74 : 0.9;
  player.velocity.x *= Math.pow(horizontalDrag, delta);
  player.velocity.z *= Math.pow(horizontalDrag, delta);
  player.velocity.y *= Math.pow(verticalDrag, delta);
  player.velocity.y = THREE.MathUtils.clamp(player.velocity.y, gliding ? -2.6 : -7.2, 12.5);
  player.position.addScaledVector(player.velocity, delta);

  const ground = groundHeightNear(player.position);
  const groundLimit = ground + birdGroundOffset();
  if (player.position.y < groundLimit || (player.grounded && player.velocity.y <= 0.05)) {
    player.position.y = groundLimit;
    player.velocity.y = Math.max(0, player.velocity.y);
    player.wing = Math.min(1, player.wing + 0.34 * delta);
    player.food = Math.min(1, player.food + 0.004 * delta);
    player.grounded = true;
    player.flightTime = 0;
  } else {
    player.flightTime += delta;
    player.wing = Math.min(1, player.wing + (gliding ? 0.075 : 0.045) * delta);
    player.grounded = false;
  }

  if (isInPond(player.position) && player.grounded && player.growth < 0.42 && player.clawTime <= 0.02) {
    statusText.textContent = "在浅水边，可以靠近小鱼按 E 抓鱼，不会重来。";
  }

  if (player.position.y < -18 && !isInPond(player.position)) {
    statusText.textContent = "云海把汤圆轻轻托回了起点。";
    resetPlayer();
  }

  player.mesh.position.copy(player.position);
  player.mesh.rotation.y = player.yaw + Math.PI;
  player.mesh.rotation.z = player.sleeping ? Math.sin(clock.elapsedTime * 2.6) * 0.035 : THREE.MathUtils.clamp(-player.velocity.x * 0.035, -0.35, 0.35);
  player.mesh.rotation.x = player.sleeping ? -0.34 + Math.sin(clock.elapsedTime * 2.2) * 0.025 : THREE.MathUtils.clamp(player.velocity.y * 0.025, -0.25, 0.25);
  if (player.parts) {
    const horizontalSpeed = Math.hypot(player.velocity.x, player.velocity.z);
    const walking = player.grounded && !player.sleeping && horizontalSpeed > 0.08;
    if (walking) player.walkTime += delta * (7 + horizontalSpeed * 1.4);
    const stride = walking ? Math.sin(player.walkTime) : 0;
    const strideBack = walking ? Math.sin(player.walkTime + Math.PI) : 0;
    if (player.parts.head) {
      const pecking = player.eatingFish ? Math.sin(clock.elapsedTime * 15) * 0.16 : 0;
      player.parts.head.rotation.x = player.eatingFish ? -0.32 + pecking : player.sleeping ? -0.18 : Math.sin(clock.elapsedTime * 2.4) * 0.045;
      player.parts.head.rotation.y = player.sleeping ? 0 : Math.sin(clock.elapsedTime * 1.7) * 0.06;
      player.parts.head.position.y = 1.42 + Math.sin(clock.elapsedTime * 2.1) * (player.sleeping ? 0.006 : 0.018);
    }
    if (player.parts.beak) {
      player.parts.beak.position.y = 1.4 + Math.sin(clock.elapsedTime * 2.1) * (player.sleeping ? 0.006 : 0.018);
      player.parts.beak.rotation.z = player.eatingFish ? Math.max(0, Math.sin(clock.elapsedTime * 18)) * 0.18 : 0;
    }
    player.parts.leftLeg.rotation.x = stride * 0.62;
    player.parts.rightLeg.rotation.x = strideBack * 0.62;
    player.parts.leftFoot.rotation.x = -0.18 + Math.max(0, stride) * 0.28;
    player.parts.rightFoot.rotation.x = -0.18 + Math.max(0, strideBack) * 0.28;
    player.parts.leftToe.rotation.x = player.parts.leftFoot.rotation.x;
    player.parts.rightToe.rotation.x = player.parts.rightFoot.rotation.x;
    player.parts.leftToe.position.y = -0.18 + Math.max(0, stride) * 0.04;
    player.parts.rightToe.position.y = -0.18 + Math.max(0, strideBack) * 0.04;
    if (player.clawTime > 0) {
      const clawPose = Math.sin((1 - player.clawTime / 0.32) * Math.PI);
      player.parts.leftFoot.rotation.x = -0.65 * clawPose;
      player.parts.rightFoot.rotation.x = -0.65 * clawPose;
      player.parts.leftToe.rotation.x = Math.PI / 2 + clawPose * 0.8;
      player.parts.rightToe.rotation.x = Math.PI / 2 + clawPose * 0.8;
    }
    if (player.sleeping) {
      player.parts.leftLeg.rotation.x = 0.42;
      player.parts.rightLeg.rotation.x = 0.42;
      player.parts.leftFoot.rotation.x = -0.48;
      player.parts.rightFoot.rotation.x = -0.48;
      player.parts.leftToe.rotation.x = -0.28;
      player.parts.rightToe.rotation.x = -0.28;
    }
  }
  if (player.wings) {
    const flapSpeed = gliding ? 3.2 : 8.5;
    const flapSize = player.grounded ? 0.01 : gliding ? 0.025 : keys.has("Space") ? 0.2 : 0.07;
    const flap = Math.sin(clock.elapsedTime * flapSpeed) * flapSize;
    const lift = THREE.MathUtils.clamp(player.velocity.y * 0.045, -0.18, 0.28);
    const shouldFoldWings = player.sleeping || (player.grounded && !gliding && !keys.has("Space"));
    const wingEase = 1 - Math.pow(0.002, delta);
    const growthPower = 0.58 + player.growth * 0.78;
    const targetWingX = shouldFoldWings ? 0.11 : (gliding ? 1.58 : 1.34) * growthPower;
    const targetWingY = shouldFoldWings ? 0.28 : (gliding ? 1.18 : 1.08) * growthPower;
    const targetLeftY = shouldFoldWings ? 1.34 : player.wings.left.userData.baseY - lift;
    const targetRightY = shouldFoldWings ? -1.34 : player.wings.right.userData.baseY + lift;
    const glideSpread = gliding ? 0.18 : 0;
    const targetLeftZ = shouldFoldWings ? 1.78 : player.wings.left.userData.baseZ - flap - lift - glideSpread;
    const targetRightZ = shouldFoldWings ? -1.78 : player.wings.right.userData.baseZ + flap + lift + glideSpread;
    player.wings.root.scale.x += (targetWingX - player.wings.root.scale.x) * wingEase;
    player.wings.root.scale.y += (targetWingY - player.wings.root.scale.y) * wingEase;
    player.wings.left.rotation.y += (targetLeftY - player.wings.left.rotation.y) * wingEase;
    player.wings.right.rotation.y += (targetRightY - player.wings.right.rotation.y) * wingEase;
    player.wings.left.rotation.z += (targetLeftZ - player.wings.left.rotation.z) * wingEase;
    player.wings.right.rotation.z += (targetRightZ - player.wings.right.rotation.z) * wingEase;
    player.wings.root.rotation.x = THREE.MathUtils.clamp(-player.velocity.y * 0.018, -0.16, 0.2);
    player.wings.halo.rotation.z += delta * 1.6;
    player.wings.chestGlow.scale.setScalar(1 + Math.sin(clock.elapsedTime * 5) * 0.08);
  }
  updateCarriedChick();
  updateCarriedFood();
  updateEatingFish(delta);
}

function updateEgg(delta) {
  if (!player.egg || player.hatched) return;
  player.egg.position.copy(player.position);
  const wiggle = player.hatching ? Math.sin(clock.elapsedTime * 18) * 0.08 * (0.4 + player.hatchProgress) : Math.sin(clock.elapsedTime * 2.2) * 0.015;
  player.egg.rotation.z = wiggle;
  player.egg.rotation.x = player.hatching ? Math.sin(clock.elapsedTime * 13) * 0.035 : 0;

  if (player.hatching) {
    player.hatchProgress = Math.min(1, player.hatchProgress + delta / 3.6);
    statusText.textContent = player.hatchProgress < 0.45 ? "鸟蛋在轻轻晃动，里面有小生命醒来了。" : player.hatchProgress < 0.82 ? "蛋壳裂开了，小鸟快出来了。" : "再等一下，小鸟正在顶开蛋壳。";
    player.egg.scale.setScalar(1 + Math.sin(clock.elapsedTime * 16) * 0.025 * player.hatchProgress);
  } else {
    player.egg.scale.setScalar(1);
  }

  player.eggCracks.children.forEach((crack, index) => {
    const threshold = 0.26 + index * 0.16;
    crack.material.opacity = player.hatchProgress > threshold ? THREE.MathUtils.clamp((player.hatchProgress - threshold) * 4, 0, 1) : 0;
  });

  if (player.hatchProgress >= 1) hatchBird();
}

function hatchBird() {
  player.hatched = true;
  player.hatching = false;
  player.started = false;
  player.food = 0.82;
  player.growth = 0.08;
  player.growthStage = "chick";
  player.eagleAnnounced = false;
  player.wing = 1;
  player.velocity.set(0, 0, 0);
  player.grounded = true;
  if (player.egg) player.egg.visible = true;
  if (player.eggShellParts) player.eggShellParts.forEach((part) => {
    part.visible = false;
  });
  if (player.mesh) {
    player.mesh.visible = true;
    player.mesh.position.copy(player.position);
    player.mesh.scale.setScalar(0.46);
  }
  player.position.y = groundHeightNear(player.position) + birdGroundOffset();
  statusText.textContent = "小鸟孵出来了！现在可以走路、啄食和练习飞行。";
  startBtn.textContent = "开始探索";
}

function updateGrowth(delta) {
  if (!player.hatched) return;
  const passiveGrowth = THREE.MathUtils.lerp(0.0018, 0.006, player.food);
  player.growth = Math.min(1, player.growth + passiveGrowth * delta);

  const targetScale = 0.46 + player.growth * 0.9;
  const growEase = 1 - Math.pow(0.001, delta);
  player.mesh.scale.x += (targetScale - player.mesh.scale.x) * growEase;
  player.mesh.scale.y += (targetScale - player.mesh.scale.y) * growEase;
  player.mesh.scale.z += (targetScale - player.mesh.scale.z) * growEase;

  if (player.birdMaterials) {
    const adult = THREE.MathUtils.smoothstep(player.growth, 0.56, 1);
    player.birdMaterials.body.color.lerpColors(new THREE.Color(0x7b5435), new THREE.Color(0x4a2f1f), adult);
    player.birdMaterials.belly.color.lerpColors(new THREE.Color(0xb99368), new THREE.Color(0x3f281b), adult);
    player.birdMaterials.head.color.lerpColors(new THREE.Color(0x4c3424), new THREE.Color(0xf3ead4), adult);
    player.birdMaterials.beak.color.lerpColors(new THREE.Color(0xc9842e), new THREE.Color(0xf0bd35), adult);
    player.birdMaterials.foot.color.lerpColors(new THREE.Color(0xd9a333), new THREE.Color(0xe3b23b), adult);
    player.birdMaterials.tail.color.lerpColors(new THREE.Color(0x5b3a24), new THREE.Color(0xf1e6cf), adult);
    player.birdMaterials.wing.color.lerpColors(new THREE.Color(0xc79255), new THREE.Color(0x4b2d1a), adult);
    player.birdMaterials.wing.emissiveIntensity = THREE.MathUtils.lerp(0.12, 0.03, player.growth);
    player.birdMaterials.down.opacity = THREE.MathUtils.lerp(0.54, 0.08, adult);
  }

  if (player.birdParts) {
    const adult = THREE.MathUtils.smoothstep(player.growth, 0.56, 1);
    player.birdParts.body.scale.set(
      THREE.MathUtils.lerp(0.88, 1.2, adult),
      THREE.MathUtils.lerp(1.1, 0.98, adult),
      THREE.MathUtils.lerp(0.72, 0.78, adult)
    );
    player.birdParts.head.position.y = THREE.MathUtils.lerp(1.42, 1.35, adult);
    player.birdParts.head.scale.set(
      THREE.MathUtils.lerp(1.06, 0.92, adult),
      THREE.MathUtils.lerp(0.95, 0.82, adult),
      THREE.MathUtils.lerp(0.98, 0.9, adult)
    );
    player.birdParts.beak.scale.set(
      THREE.MathUtils.lerp(1.28, 1.58, adult),
      THREE.MathUtils.lerp(0.78, 0.85, adult),
      THREE.MathUtils.lerp(0.92, 1, adult)
    );
    player.birdParts.hook.visible = true;
    player.birdParts.hook.scale.setScalar(THREE.MathUtils.lerp(0.52, 1, adult));
    player.birdParts.talons.visible = true;
    player.birdParts.talons.scale.setScalar(THREE.MathUtils.lerp(0.62, 1, adult));
  }

  if (player.growth >= 1 && !player.eagleAnnounced) {
    player.eagleAnnounced = true;
    player.growthStage = "eagle";
    statusText.textContent = "它长成老鹰了！按 E 可以叼食物、背小鸟，落地后还能生蛋。";
  } else if (player.growth > 0.52 && player.growthStage === "chick") {
    player.growthStage = "young";
    statusText.textContent = "小鸟长出硬羽了，翅膀越来越像老鹰。";
  }
}

function groundHeightNear(position) {
  let height = -999;
  islandPositions.forEach(([x, y, z], index) => {
    const radius = 7 + (index % 3) * 1.8;
    const dx = position.x - x;
    const dz = position.z - z;
    if (Math.sqrt(dx * dx + dz * dz) < radius * 0.86) height = Math.max(height, y + 0.6);
  });
  return height;
}

function isInPond(position) {
  const dx = (position.x + 5.8) / 3.35;
  const dz = (position.z - 4.2) / 1.6;
  return dx * dx + dz * dz < 1;
}

function birdGroundOffset() {
  const scale = player.mesh?.scale?.y || 0.46;
  return 0.03 + scale * 0.24;
}

function eggGroundOffset() {
  return 0.12;
}

function updateCamera(delta) {
  const airSpeed = Math.hypot(player.velocity.x, player.velocity.z);
  const distance = THREE.MathUtils.clamp(7.4 + airSpeed * 0.18 + player.position.y * 0.025, 7.4, 12.5);
  const lift = player.grounded ? 3.25 : 4.4;
  const behind = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw)).multiplyScalar(-distance);
  const targetPosition = player.position.clone().add(behind).add(new THREE.Vector3(0, lift, 0));
  camera.position.lerp(targetPosition, 1 - Math.pow(0.001, delta));
  camera.lookAt(player.position.x, player.position.y + (player.grounded ? 1.1 : 1.7), player.position.z);
}

function updateInteractions(delta, elapsed) {
  if (!player.hatched) return;
  updateFoodRespawns(delta);
  updateFish(delta, elapsed);
  updatePredators(delta, elapsed);
  updateLaidEggs(delta, elapsed);
  updateBabyChicks(delta, elapsed);

  foodObjects.forEach((food) => {
    if (food.userData.eaten) return;
    food.rotation.y += delta * (1.1 + (food.userData.kind === "bread" ? 0.45 : 0));
    food.position.y += Math.sin(elapsed * 2.4 + food.userData.phase) * 0.004;
    food.children[2].rotation.z += delta * 1.4;
    const distance = food.position.distanceTo(player.position);
    food.scale.setScalar(distance < 5 ? 1.18 : 1);
    if (player.started && player.growth >= 0.42 && distance < 2.05) {
      food.userData.eaten = true;
      food.userData.respawnTimer = 10 + Math.random() * 5;
      food.visible = false;
      player.foods += 1;
      player.food = Math.min(1, player.food + (food.userData.kind === "bread" ? 0.3 : 0.22));
      player.growth = Math.min(1, player.growth + (food.userData.kind === "bread" ? 0.09 : 0.065));
      player.wing = Math.min(1, player.wing + 0.12);
      statusText.textContent = food.userData.kind === "berry" ? "啄到一颗甜浆果，飞行更有力了。" : food.userData.kind === "bread" ? "吃到一块云面包，肚子马上暖起来。" : "啄到一把小种子，饱腹值恢复了。";
      updateHud();
    }
  });

  lightObjects.forEach((light) => {
    if (light.userData.collected) return;
    light.rotation.y += delta * 1.8;
    light.position.y += Math.sin(elapsed * 2 + light.userData.phase) * 0.006;
    const distance = light.position.distanceTo(player.position);
    light.scale.setScalar(distance < 6 ? 1.28 : 1);
    if (distance < 2.3) {
      light.userData.collected = true;
      light.visible = false;
      player.lights += 1;
      player.wing = Math.min(1, player.wing + 0.3);
      statusText.textContent = player.lights >= lightObjects.length ? "所有光点都回来了，终点的天幕亮起来了。" : "收集到一枚光点，披风更暖了。";
      updateHud();
    }
  });

  spiritObjects.forEach((stone) => {
    if (stone.userData.lit) return;
    stone.children[1].rotation.z += delta;
    const distance = stone.position.distanceTo(player.position);
    if (distance < 3.2 && player.lights > 0) {
      stone.userData.lit = true;
      player.spirits += 1;
      stone.children[0].material.emissive.setHex(0x5fd7df);
      stone.children[0].material.emissiveIntensity = 0.75;
      stone.children[1].material.opacity = 1;
      statusText.textContent = "石碑被点亮，远处出现新的风路。";
      updateHud();
    }
  });

  if (callPulse) {
    callPulse.scale.addScalar(delta * 9);
    callPulse.material.opacity -= delta * 0.9;
    if (callPulse.material.opacity <= 0) {
      scene.remove(callPulse);
      callPulse.geometry.dispose();
      callPulse.material.dispose();
      callPulse = null;
    }
  }
}

function updateFoodRespawns(delta) {
  foodObjects.forEach((food) => {
    if (!food.userData.eaten || food.userData.carried) return;
    food.userData.respawnTimer = Math.max(0, food.userData.respawnTimer - delta);
    if (food.userData.respawnTimer <= 0) {
      food.userData.eaten = false;
      food.visible = true;
      food.scale.setScalar(0.25);
      statusText.textContent = "森林里又长出了新的食物。";
    }
  });

  fishObjects.forEach((fish) => {
    if (!fish.userData.eaten || fish.userData.carried || fish.userData.beingEaten) return;
    fish.userData.respawnTimer = Math.max(0, fish.userData.respawnTimer - delta);
    if (fish.userData.respawnTimer <= 0) {
      fish.userData.eaten = false;
      fish.visible = true;
      fish.position.copy(fish.userData.home);
      fish.scale.setScalar(0.4);
    }
  });
}

function updateClouds(delta) {
  clouds.children.forEach((cloud, index) => {
    cloud.position.x += Math.sin(clock.elapsedTime * 0.12 + index) * delta * 0.22;
    cloud.position.z += delta * 0.85;
    if (cloud.position.z > 26) cloud.position.z = -170;
  });
}

function updateFish(delta, elapsed) {
  fishObjects.forEach((fish) => {
    if (fish.userData.eaten) return;
    const home = fish.userData.home;
    fish.position.x = home.x + Math.sin(elapsed * 1.8 + fish.userData.phase) * 0.42;
    fish.position.z = home.z + Math.cos(elapsed * 1.5 + fish.userData.phase) * 0.26;
    fish.rotation.y = Math.sin(elapsed * 1.8 + fish.userData.phase) * 0.8;
    fish.children[1].rotation.y = Math.sin(elapsed * 9 + fish.userData.phase) * 0.45;

    const distance = fish.position.distanceTo(player.position);
    fish.scale.setScalar(distance < 1.45 && player.grounded ? 1.38 : distance < 3 ? 1.18 : 1);
    if (distance < 1.45 && player.grounded && player.growth < 0.42 && player.clawTime <= 0.02) {
      statusText.textContent = "小鱼就在爪边，按 E 抓鱼。";
    }
  });
}

function clawFish() {
  if (player.sleeping) {
    toggleSleep(false);
    return;
  }
  if (!player.hatched) {
    startGame();
    return;
  }
  if (player.growth >= 1) {
    if (!toggleCarryFood() && !toggleCarryChick()) layEgg();
    return;
  }
  player.started = true;
  player.clawTime = 0.32;
  if (!player.grounded) {
    statusText.textContent = "要落在池塘边，才能用爪子抓鱼。";
    return;
  }
  let nearest = null;
  let nearestDistance = Infinity;
  fishObjects.forEach((fish) => {
    if (fish.userData.eaten) return;
    const distance = fish.position.distanceTo(player.position);
    if (distance < nearestDistance) {
      nearest = fish;
      nearestDistance = distance;
    }
  });

  if (nearest && nearestDistance < 1.65) {
    startEatingFish(nearest);
    return;
    nearest.userData.eaten = true;
    nearest.userData.respawnTimer = 6 + Math.random() * 4;
    nearest.visible = false;
    player.foods += 1;
    player.food = Math.min(1, player.food + 0.28);
    player.growth = Math.min(1, player.growth + 0.12);
    statusText.textContent = "按 E 抓到一条小鱼，长大得更快了。小心天上的大鸟。";
    updateHud();
  } else {
    statusText.textContent = "靠近池塘里的小鱼，再按 E 伸爪抓鱼。";
  }
}

function startEatingFish(fish) {
  if (player.eatingFish) return;
  fish.userData.eaten = true;
  fish.userData.beingEaten = true;
  fish.visible = true;
  player.mesh.attach(fish);
  fish.position.set(0, 1.18, -0.82);
  fish.rotation.set(0.2, Math.PI / 2, 0);
  fish.scale.setScalar(0.62);
  player.eatingFish = fish;
  player.eatingFishTimer = 1.25;
  player.velocity.x *= 0.25;
  player.velocity.z *= 0.25;
  statusText.textContent = "小鸟抓到鱼了，正在低头啄着吃。";
}

function updateEatingFish(delta) {
  if (!player.eatingFish) return;
  const fish = player.eatingFish;
  player.eatingFishTimer = Math.max(0, player.eatingFishTimer - delta);
  const chew = Math.sin(clock.elapsedTime * 18);
  fish.position.set(0, 1.16 + Math.max(0, chew) * 0.025, -0.82);
  fish.rotation.set(0.2 + chew * 0.06, Math.PI / 2, chew * 0.12);
  fish.scale.setScalar(0.62 * THREE.MathUtils.lerp(0.45, 1, player.eatingFishTimer / 1.25));

  if (player.eatingFishTimer > 0) return;
  fish.userData.beingEaten = false;
  fish.userData.respawnTimer = 6 + Math.random() * 4;
  fish.visible = false;
  scene.attach(fish);
  player.eatingFish = null;
  player.foods += 1;
  player.food = Math.min(1, player.food + 0.28);
  player.growth = Math.min(1, player.growth + 0.12);
  statusText.textContent = "小鸟把鱼吃掉了，长大得更快了。";
  updateHud();
}

function toggleCarryFood() {
  if (player.growth < 1) return false;
  if (player.carriedFood) {
    const food = player.carriedFood;
    scene.attach(food);
    const dropOffset = new THREE.Vector3(0, -birdGroundOffset() + 0.35, -1.05).applyAxisAngle(new THREE.Vector3(0, 1, 0), player.yaw);
    food.position.copy(player.position.clone().add(dropOffset));
    food.position.y = groundHeightNear(food.position) + 0.45;
    food.rotation.set(0, player.yaw, 0);
    food.userData.carried = false;
    player.carriedFood = null;
    if (food.userData.home) {
      food.position.copy(food.userData.home);
      food.rotation.set(0, player.yaw, 0);
      food.scale.setScalar(1);
      statusText.textContent = "老鹰把鱼放回池塘里了，鱼又会游动了。";
      return true;
    }
    statusText.textContent = "老鹰把食物放下了。";
    return true;
  }

  let nearest = null;
  let nearestDistance = Infinity;
  const candidates = [...foodObjects, ...fishObjects].filter((item) => !item.userData.eaten && !item.userData.carried && !item.userData.beingEaten);
  candidates.forEach((item) => {
    const itemWorld = new THREE.Vector3();
    item.getWorldPosition(itemWorld);
    const distance = itemWorld.distanceTo(player.position);
    if (distance < nearestDistance) {
      nearest = item;
      nearestDistance = distance;
    }
  });

  if (nearest && nearestDistance < 2.15) {
    player.mesh.attach(nearest);
    nearest.position.set(0, 1.02, -0.72);
    nearest.rotation.set(0.2, 0, 0);
    nearest.scale.setScalar(0.72);
    nearest.userData.carried = true;
    player.carriedFood = nearest;
    statusText.textContent = "老鹰叼起了食物，再按 E 可以放下。";
    return true;
  }
  return false;
}

function createLaidEgg() {
  const egg = new THREE.Group();
  egg.userData = { hatchProgress: 0, hatched: false };
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 20, 14),
    new THREE.MeshStandardMaterial({ color: 0xfff0cf, roughness: 0.72 })
  );
  shell.scale.set(0.82, 1.18, 0.82);
  shell.position.y = 0.26;
  shell.castShadow = true;
  egg.add(shell);

  const spotMaterial = new THREE.MeshBasicMaterial({ color: 0xd8a77c, transparent: true, opacity: 0.34 });
  for (let i = 0; i < 3; i += 1) {
    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 5), spotMaterial);
    spot.position.set(Math.sin(i * 2) * 0.12, 0.22 + i * 0.08, -0.22);
    spot.scale.set(1.2, 0.8, 0.2);
    egg.add(spot);
  }

  const crackMaterial = new THREE.LineBasicMaterial({ color: 0x6b513e, transparent: true, opacity: 0 });
  const cracks = new THREE.Group();
  [
    [[0, 0.52, -0.23], [0.04, 0.44, -0.24], [-0.02, 0.36, -0.24]],
    [[-0.08, 0.42, -0.23], [-0.15, 0.35, -0.24], [-0.1, 0.27, -0.24]]
  ].forEach((line) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(line.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    cracks.add(new THREE.Line(geometry, crackMaterial.clone()));
  });
  egg.add(cracks);
  egg.userData.shellParts = [shell, ...egg.children.filter((child) => child !== shell && child !== cracks), cracks];
  egg.userData.cracks = cracks;
  return egg;
}

function updateLaidEggs(delta, elapsed) {
  laidEggObjects.forEach((egg) => {
    if (egg.userData.hatched) return;
    const distance = egg.position.distanceTo(player.position);
    const sitting = player.growth >= 1 && player.grounded && distance < 1.35;
    if (sitting) {
      egg.userData.hatchProgress = Math.min(1, egg.userData.hatchProgress + delta / 4.8);
      egg.rotation.z = Math.sin(elapsed * 14) * 0.04 * (0.3 + egg.userData.hatchProgress);
      statusText.textContent = egg.userData.hatchProgress < 0.8 ? "老鹰坐在鸟蛋上，鸟蛋正在升温孵化。" : "蛋壳裂开了，新的小老鹰快出来了。";
    } else {
      egg.rotation.z *= 0.94;
    }

    egg.userData.cracks.children.forEach((crack, index) => {
      const threshold = 0.34 + index * 0.22;
      crack.material.opacity = egg.userData.hatchProgress > threshold ? THREE.MathUtils.clamp((egg.userData.hatchProgress - threshold) * 4, 0, 1) : 0;
    });

    if (egg.userData.hatchProgress >= 1) hatchLaidEgg(egg);
  });
}

function hatchLaidEgg(egg) {
  egg.userData.hatched = true;
  egg.userData.shellParts.forEach((part) => {
    part.visible = false;
  });

  const chick = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 14, 8),
    new THREE.MeshStandardMaterial({ color: 0x7b5435, roughness: 0.86 })
  );
  body.scale.set(0.9, 1.05, 0.72);
  body.position.y = 0.2;
  chick.add(body);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0x4c3424, roughness: 0.86 })
  );
  head.position.set(0, 0.43, -0.03);
  chick.add(head);

  const beak = new THREE.Mesh(
    new THREE.ConeGeometry(0.035, 0.11, 4),
    new THREE.MeshStandardMaterial({ color: 0xc9842e, roughness: 0.64 })
  );
  beak.position.set(0, 0.42, -0.16);
  beak.rotation.x = -Math.PI / 2;
  chick.add(beak);

  const wingMaterial = new THREE.MeshStandardMaterial({ color: 0x65432c, roughness: 0.88, side: THREE.DoubleSide });
  const leftWing = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 4), wingMaterial);
  leftWing.position.set(-0.16, 0.23, 0.02);
  leftWing.rotation.set(0.25, 0.18, 0.78);
  chick.add(leftWing);

  const rightWing = leftWing.clone();
  rightWing.position.x = 0.16;
  rightWing.rotation.z = -0.78;
  chick.add(rightWing);

  const legMaterial = new THREE.MeshStandardMaterial({ color: 0xd7a23c, roughness: 0.68 });
  const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.13, 6), legMaterial);
  leftLeg.position.set(-0.06, 0.04, -0.03);
  chick.add(leftLeg);

  const rightLeg = leftLeg.clone();
  rightLeg.position.x = 0.06;
  chick.add(rightLeg);

  chick.position.y = 0.08;
  chick.userData = {
    carryable: true,
    carried: false,
    growth: 0,
    growthAnnounced: false,
    flyingAnnounced: false,
    fishingAnnounced: false,
    fishingTarget: null,
    eatingFish: null,
    eatingFishTimer: 0,
    returnToBack: false,
    flightRadius: 0.65,
    flightHeight: 0.08,
    phase: Math.random() * Math.PI * 2,
    wanderAngle: Math.random() * Math.PI * 2,
    wanderTimer: 1.2,
    parts: { body, head, beak, leftWing, rightWing, leftLeg, rightLeg }
  };
  egg.add(chick);
  egg.userData.chick = chick;
  statusText.textContent = "新蛋孵出了一只小老鹰！";
}

function updateBabyChicks(delta, elapsed) {
  laidEggObjects.forEach((egg) => {
    const chick = egg.userData.chick;
    if (!chick) return;
    const phase = chick.userData.phase || 0;
    const parts = chick.userData.parts || {};
    chick.userData.growth = Math.min(1, chick.userData.growth + delta * (chick.userData.carried ? 0.018 : 0.01));
    const growth = chick.userData.growth;
    const youngEagle = THREE.MathUtils.smoothstep(growth, 0.35, 1);
    const flightPower = THREE.MathUtils.smoothstep(growth, 0.62, 0.92);
    const chickScale = THREE.MathUtils.lerp(1, 2.15, growth);
    chick.scale.setScalar(chick.userData.carried ? Math.min(1.35, chickScale) : chickScale);
    const flap = Math.sin(elapsed * (flightPower > 0 ? 11.5 : 8.5) + phase);
    const bob = Math.max(0, Math.sin(elapsed * 4.4 + phase));

    if (parts.body) {
      parts.body.scale.set(
        THREE.MathUtils.lerp(0.9, 1.12, youngEagle),
        THREE.MathUtils.lerp(1.05, 0.95, youngEagle),
        THREE.MathUtils.lerp(0.72, 0.8, youngEagle)
      );
      parts.body.material.color.lerpColors(new THREE.Color(0x7b5435), new THREE.Color(0x4a2f1f), youngEagle);
    }

    if (parts.head) {
      parts.head.position.y = THREE.MathUtils.lerp(0.43, 0.48, youngEagle) + Math.sin(elapsed * 3.2 + phase) * 0.025;
      parts.head.rotation.x = Math.sin(elapsed * 2.6 + phase) * 0.18;
      parts.head.rotation.y = Math.sin(elapsed * 1.9 + phase) * 0.22;
      parts.head.material.color.lerpColors(new THREE.Color(0x4c3424), new THREE.Color(0xe9dfc7), youngEagle);
      parts.head.scale.setScalar(THREE.MathUtils.lerp(1, 1.08, youngEagle));
    }
    if (parts.beak) {
      parts.beak.position.y = THREE.MathUtils.lerp(0.42, 0.47, youngEagle) + Math.sin(elapsed * 3.2 + phase) * 0.025;
      parts.beak.rotation.z = Math.max(0, Math.sin(elapsed * 5.5 + phase)) * 0.12;
      parts.beak.scale.set(
        THREE.MathUtils.lerp(1, 1.6, youngEagle),
        THREE.MathUtils.lerp(1, 1.2, youngEagle),
        THREE.MathUtils.lerp(1, 1.15, youngEagle)
      );
    }
    if (parts.leftWing && parts.rightWing) {
      parts.leftWing.rotation.z = 0.78 + flap * THREE.MathUtils.lerp(0.28, 0.72, flightPower);
      parts.rightWing.rotation.z = -0.78 - flap * THREE.MathUtils.lerp(0.28, 0.72, flightPower);
      parts.leftWing.rotation.y = 0.18 + flightPower * 0.28;
      parts.rightWing.rotation.y = -0.18 - flightPower * 0.28;
      parts.leftWing.scale.set(THREE.MathUtils.lerp(1, 1.85, growth), 1, THREE.MathUtils.lerp(1, 1.35, growth));
      parts.rightWing.scale.copy(parts.leftWing.scale);
      parts.leftWing.material.color.lerpColors(new THREE.Color(0x65432c), new THREE.Color(0x4b2d1a), youngEagle);
    }
    if (parts.leftLeg && parts.rightLeg) {
      parts.leftLeg.rotation.x = flightPower > 0.45 ? -0.72 : Math.sin(elapsed * 6 + phase) * 0.32;
      parts.rightLeg.rotation.x = flightPower > 0.45 ? -0.72 : Math.sin(elapsed * 6 + phase + Math.PI) * 0.32;
      parts.leftLeg.scale.setScalar(THREE.MathUtils.lerp(1, 1.45, youngEagle));
      parts.rightLeg.scale.copy(parts.leftLeg.scale);
    }

    if (growth >= 1 && !chick.userData.growthAnnounced) {
      chick.userData.growthAnnounced = true;
      statusText.textContent = "小老鹰也长大了，羽毛越来越像真正的老鹰。";
    }
    if (flightPower > 0.2 && !chick.userData.flyingAnnounced) {
      chick.userData.flyingAnnounced = true;
      statusText.textContent = "小老鹰开始扑翅练飞了。";
    }

    if (chick.userData.carried) {
      chick.position.y = 1.08 + Math.sin(elapsed * 3.4 + phase) * 0.025;
      chick.rotation.x = -0.2 + Math.sin(elapsed * 2.8 + phase) * 0.06;
      return;
    }

    if (chick.userData.eatingFish) {
      updateBabyChickEatingFish(chick, delta, elapsed);
      return;
    }

    if (chick.userData.returnToBack) {
      updateBabyChickReturnToBack(egg, chick, delta, elapsed);
      return;
    }

    if (flightPower > 0) {
      const fishingTarget = getBabyChickFishingTarget(chick);
      if (fishingTarget && flightPower > 0.35) {
        if (!chick.userData.fishingAnnounced) {
          chick.userData.fishingAnnounced = true;
          statusText.textContent = "小老鹰发现池塘里的鱼了，会自己去抓鱼。";
        }
        const fishWorld = new THREE.Vector3();
        fishingTarget.getWorldPosition(fishWorld);
        const target = egg.worldToLocal(fishWorld.clone());
        target.y = Math.max(0.34, target.y + 0.42);
        chick.position.lerp(target, 1 - Math.pow(0.018, delta));
        const toFish = target.clone().sub(chick.position);
        if (toFish.lengthSq() > 0.0001) chick.rotation.y = Math.atan2(toFish.x, toFish.z) + Math.PI;
        chick.rotation.x = -0.22 + Math.sin(elapsed * 5 + phase) * 0.05;
        if (chick.position.distanceTo(target) < 0.34) {
          startBabyChickEatingFish(chick, fishingTarget);
        }
        return;
      }

      chick.userData.flightRadius = THREE.MathUtils.lerp(chick.userData.flightRadius, THREE.MathUtils.lerp(0.65, 1.75, flightPower), 1 - Math.pow(0.02, delta));
      chick.userData.flightHeight = THREE.MathUtils.lerp(chick.userData.flightHeight, THREE.MathUtils.lerp(0.18, 1.45, flightPower), 1 - Math.pow(0.02, delta));
      const flyAngle = elapsed * THREE.MathUtils.lerp(0.9, 1.35, flightPower) + phase;
      chick.position.x = Math.sin(flyAngle) * chick.userData.flightRadius;
      chick.position.z = Math.cos(flyAngle) * chick.userData.flightRadius * 0.72;
      chick.position.y = 0.08 + chick.userData.flightHeight + Math.sin(elapsed * 5.2 + phase) * 0.16 * flightPower;
      chick.rotation.y = flyAngle + Math.PI / 2;
      chick.rotation.x = -0.08 - flightPower * 0.12 + Math.sin(elapsed * 4 + phase) * 0.04;
      return;
    }

    chick.userData.wanderTimer -= delta;
    if (chick.userData.wanderTimer <= 0) {
      chick.userData.wanderTimer = 1.0 + Math.random() * 1.8;
      chick.userData.wanderAngle += (Math.random() - 0.5) * 1.4;
    }
    const stepSpeed = 0.32;
    chick.position.x += Math.sin(chick.userData.wanderAngle) * stepSpeed * delta;
    chick.position.z += Math.cos(chick.userData.wanderAngle) * stepSpeed * delta;
    const range = 0.92;
    chick.position.x = THREE.MathUtils.clamp(chick.position.x, -range, range);
    chick.position.z = THREE.MathUtils.clamp(chick.position.z, -range, range);
    chick.position.y = 0.08 + bob * 0.06;
    chick.rotation.y = chick.userData.wanderAngle + Math.PI;
  });
}

function getBabyChickFishingTarget(chick) {
  if (chick.userData.fishingTarget && !chick.userData.fishingTarget.userData.eaten && !chick.userData.fishingTarget.userData.carried && !chick.userData.fishingTarget.userData.beingEaten) {
    return chick.userData.fishingTarget;
  }
  let nearest = null;
  let nearestDistance = Infinity;
  const chickWorld = new THREE.Vector3();
  chick.getWorldPosition(chickWorld);
  fishObjects.forEach((fish) => {
    if (fish.userData.eaten || fish.userData.carried || fish.userData.beingEaten) return;
    const distance = fish.position.distanceTo(chickWorld);
    if (distance < nearestDistance) {
      nearest = fish;
      nearestDistance = distance;
    }
  });
  chick.userData.fishingTarget = nearestDistance < 18 ? nearest : null;
  return chick.userData.fishingTarget;
}

function startBabyChickEatingFish(chick, fish) {
  if (chick.userData.eatingFish) return;
  fish.userData.eaten = true;
  fish.userData.beingEaten = true;
  fish.visible = true;
  chick.attach(fish);
  fish.position.set(0, 0.44, -0.22);
  fish.rotation.set(0.25, Math.PI / 2, 0);
  fish.scale.setScalar(0.42);
  chick.userData.eatingFish = fish;
  chick.userData.eatingFishTimer = 1.15;
  chick.userData.fishingTarget = null;
  statusText.textContent = "小老鹰自己抓到鱼了，正在啄着吃。";
}

function updateBabyChickEatingFish(chick, delta, elapsed) {
  const fish = chick.userData.eatingFish;
  if (!fish) return;
  chick.userData.eatingFishTimer = Math.max(0, chick.userData.eatingFishTimer - delta);
  const chew = Math.sin(elapsed * 18 + (chick.userData.phase || 0));
  fish.position.set(0, 0.44 + Math.max(0, chew) * 0.02, -0.22);
  fish.rotation.set(0.25 + chew * 0.08, Math.PI / 2, chew * 0.12);
  fish.scale.setScalar(0.42 * THREE.MathUtils.lerp(0.38, 1, chick.userData.eatingFishTimer / 1.15));
  chick.rotation.x = -0.28 + chew * 0.05;

  if (chick.userData.eatingFishTimer > 0) return;
  fish.userData.beingEaten = false;
  fish.userData.respawnTimer = 6 + Math.random() * 4;
  fish.visible = false;
  scene.attach(fish);
  chick.userData.eatingFish = null;
  chick.userData.growth = Math.min(1, chick.userData.growth + 0.16);
  player.foods += 1;
  statusText.textContent = "小老鹰把鱼吃掉了，长得更快了。";
  updateHud();
}

function updateBabyChickReturnToBack(egg, chick, delta, elapsed) {
  if (player.carriedChick || !player.mesh.visible || player.growth < 1) {
    chick.userData.returnToBack = false;
    return;
  }

  const backWorld = player.position.clone().add(new THREE.Vector3(0, 1.08, 0.46).applyAxisAngle(new THREE.Vector3(0, 1, 0), player.yaw));
  const backLocal = egg.worldToLocal(backWorld.clone());
  const chaseSpeed = 1 - Math.pow(0.004, delta);
  chick.position.lerp(backLocal, chaseSpeed);

  const toBack = backLocal.clone().sub(chick.position);
  if (toBack.lengthSq() > 0.0001) chick.rotation.y = Math.atan2(toBack.x, toBack.z) + Math.PI;
  chick.rotation.x = -0.22 + Math.sin(elapsed * 6 + (chick.userData.phase || 0)) * 0.05;
  chick.position.y += Math.sin(elapsed * 8 + (chick.userData.phase || 0)) * 0.012;

  const parts = chick.userData.parts || {};
  const flap = Math.sin(elapsed * 14 + (chick.userData.phase || 0));
  if (parts.leftWing && parts.rightWing) {
    parts.leftWing.rotation.z = 0.78 + flap * 0.82;
    parts.rightWing.rotation.z = -0.78 - flap * 0.82;
  }

  const chickWorld = new THREE.Vector3();
  chick.getWorldPosition(chickWorld);
  if (chickWorld.distanceTo(backWorld) > 0.42) return;

  player.mesh.attach(chick);
  chick.position.set(0, 1.08, 0.46);
  chick.rotation.set(-0.2, Math.PI, 0);
  chick.userData.carried = true;
  chick.userData.returnToBack = false;
  player.carriedChick = chick;
  statusText.textContent = "小老鹰飞回你的背上了。";
}

function toggleCarryChick() {
  if (player.growth < 1) return false;
  if (player.carriedChick) {
    const chick = player.carriedChick;
    const worldPosition = player.position.clone().add(new THREE.Vector3(0, -birdGroundOffset() + 0.18, -0.55).applyAxisAngle(new THREE.Vector3(0, 1, 0), player.yaw));
    scene.attach(chick);
    chick.position.copy(worldPosition);
    chick.rotation.set(0, player.yaw + Math.PI, 0);
    chick.userData.carried = false;
    chick.userData.returnToBack = true;
    chick.userData.fishingTarget = null;
    player.carriedChick = null;
    statusText.textContent = "小老鹰被轻轻放到地上了。";
    return true;
  }

  let nearest = null;
  let nearestDistance = Infinity;
  laidEggObjects.forEach((egg) => {
    const chick = egg.userData.chick;
    if (!chick || chick.userData.carried || chick.userData.eatingFish) return;
    const chickWorld = new THREE.Vector3();
    chick.getWorldPosition(chickWorld);
    const distance = chickWorld.distanceTo(player.position);
    if (distance < nearestDistance) {
      nearest = chick;
      nearestDistance = distance;
    }
  });

  if (nearest && nearestDistance < 1.8) {
    player.mesh.attach(nearest);
    nearest.position.set(0, 1.08, 0.46);
    nearest.rotation.set(-0.2, Math.PI, 0);
    nearest.userData.carried = true;
    nearest.userData.returnToBack = false;
    player.carriedChick = nearest;
    statusText.textContent = "小老鹰跳到背上了，老鹰可以背着它走。";
    return true;
  }
  return false;
}

function updateCarriedChick() {
  if (!player.carriedChick) return;
  player.carriedChick.position.y = 1.08 + Math.sin(clock.elapsedTime * 4) * 0.025;
}

function updateCarriedFood() {
  if (!player.carriedFood) return;
  player.carriedFood.position.set(0, 1.02 + Math.sin(clock.elapsedTime * 5) * 0.015, -0.72);
}

function layEgg() {
  if (!player.hatched || player.growth < 1) {
    clawFish();
    return;
  }
  if (!player.grounded) {
    statusText.textContent = "老鹰要落到地面或鸟巢里才能生蛋。";
    return;
  }
  if (toggleCarryFood()) return;
  if (toggleCarryChick()) return;
  const egg = createLaidEgg();
  const nestCenter = new THREE.Vector3(0, groundHeightNear(new THREE.Vector3(0, 0, 3)) + 0.18, 3);
  const nearNest = player.position.distanceTo(nestCenter) < 3.2;
  const layPosition = nearNest ? nestCenter : player.position.clone();
  layPosition.y = groundHeightNear(layPosition) + 0.16;
  egg.position.copy(layPosition);
  egg.rotation.y = Math.random() * Math.PI;
  interactables.add(egg);
  laidEggObjects.push(egg);
  player.laidEggs += 1;
  player.food = Math.max(0.42, player.food - 0.16);
  statusText.textContent = nearNest ? "老鹰在鸟巢里生下了一颗新蛋，坐在蛋上可以孵化。" : "老鹰在森林地面生下了一颗蛋，坐在蛋上可以孵化。";
  updateHud();
}

function updatePredators(delta, elapsed) {
  predatorObjects.forEach((bird, index) => {
    const { center, radius, phase } = bird.userData;
    const t = elapsed * (0.32 + index * 0.08) + phase;
    bird.position.set(center.x + Math.cos(t) * radius, center.y + Math.sin(t * 1.7) * 0.8, center.z + Math.sin(t) * radius * 0.72);
    bird.rotation.y = -t + Math.PI / 2;
    bird.children[1].rotation.z = -Math.PI / 2.4 + Math.sin(elapsed * 5) * 0.18;
    bird.children[2].rotation.z = Math.PI / 2.4 - Math.sin(elapsed * 5) * 0.18;

    const distance = bird.position.distanceTo(player.position);
    const dangerDistance = player.growth < 0.52 ? 2.65 : 1.65;
    if (player.hatched && player.growth < 1 && distance < dangerDistance) {
      respawnAfterPredator();
    } else if (distance < dangerDistance + 2.8 && player.growth < 1) {
      statusText.textContent = "有大鸟靠近，快躲开！";
    }
  });
}

function respawnAfterPredator() {
  player.position.set(0, groundHeightNear(new THREE.Vector3(0, 0, 3)) + birdGroundOffset(), 3);
  player.velocity.set(0, 0, 0);
  player.grounded = true;
  player.started = false;
  player.food = Math.max(0.28, player.food - 0.24);
  player.growth = Math.max(0.08, player.growth - 0.08);
  flapQueued = false;
  statusText.textContent = "被大鸟叼回鸟巢了，快躲着走，先去池塘抓鱼长大。";
}

function updateHud() {
  if (player.hatched) {
    wingLabel.textContent = "翼能";
    foodLabel.textContent = "饱腹";
    growthLabel.textContent = player.growth >= 1 ? "老鹰" : player.growth < 0.42 ? "幼鸟" : "成长";
    wingFill.style.width = `${Math.round(player.wing * 100)}%`;
    foodFill.style.width = `${Math.round(player.food * 100)}%`;
    growthFill.style.width = `${Math.round(player.growth * 100)}%`;
  } else {
    wingLabel.textContent = "孵化";
    foodLabel.textContent = "蛋温";
    growthLabel.textContent = "成长";
    wingFill.style.width = `${Math.round(player.hatchProgress * 100)}%`;
    foodFill.style.width = `${player.hatching ? 100 : 78}%`;
    growthFill.style.width = "0%";
  }
  lightCounter.textContent = `光点 ${player.lights}/${lightObjects.length}`;
  foodCounter.textContent = `食物 ${player.foods}`;
  laidEggCounter.textContent = `蛋 ${player.laidEggs}`;
  spiritCounter.textContent = `石碑 ${player.spirits}/${spiritObjects.length}`;
}

function animate() {
  const delta = Math.min(clock.getDelta(), 0.033);
  const elapsed = clock.elapsedTime;

  updateDayNight(elapsed);
  updateEgg(delta);
  if (player.started) updatePlayer(delta);
  updateCamera(delta);
  updateInteractions(delta, elapsed);
  updateClouds(delta);
  updateHud();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

function updateDayNight(elapsed) {
  const cycle = (elapsed % 96) / 96;
  const nightAmount = THREE.MathUtils.smoothstep(Math.sin(cycle * Math.PI * 2 - Math.PI * 0.18), -0.36, 0.78);
  const sunHeight = Math.max(0.08, 1 - nightAmount);
  const moonHeight = nightAmount;

  scene.background.copy(dayColors.background).lerp(nightColors.background, nightAmount);
  scene.fog.color.copy(dayColors.fog).lerp(nightColors.fog, nightAmount);
  scene.fog.density = THREE.MathUtils.lerp(0.018, 0.024, nightAmount);

  if (skyDomeMaterial) {
    skyDomeMaterial.uniforms.topColor.value.copy(dayColors.skyTop).lerp(nightColors.skyTop, nightAmount);
    skyDomeMaterial.uniforms.middleColor.value.copy(dayColors.skyMiddle).lerp(nightColors.skyMiddle, nightAmount);
    skyDomeMaterial.uniforms.bottomColor.value.copy(dayColors.skyBottom).lerp(nightColors.skyBottom, nightAmount);
  }

  if (sunLight) {
    sunLight.intensity = THREE.MathUtils.lerp(2.1, 0.18, nightAmount);
    sunLight.color.set(0xfff0c2).lerp(new THREE.Color(0x8aa0d8), nightAmount);
    sunLight.position.set(
      -24,
      THREE.MathUtils.lerp(46, 12, nightAmount),
      THREE.MathUtils.lerp(18, -24, nightAmount)
    );
  }

  if (hemiLight) {
    hemiLight.intensity = THREE.MathUtils.lerp(1.45, 0.52, nightAmount);
    hemiLight.color.set(0xeaf7ff).lerp(new THREE.Color(0x8da7df), nightAmount);
    hemiLight.groundColor.set(0xd7a882).lerp(new THREE.Color(0x23395e), nightAmount);
  }

  if (sunGlow) {
    sunGlow.material.opacity = 0.72 * sunHeight;
    sunGlow.position.y = THREE.MathUtils.lerp(58, 16, nightAmount);
    sunGlow.position.z = THREE.MathUtils.lerp(-72, -86, nightAmount);
    sunGlow.lookAt(camera.position);
  }

  if (moonGlow) {
    moonGlow.material.opacity = 0.78 * moonHeight;
    moonGlow.position.y = THREE.MathUtils.lerp(18, 62, moonHeight);
    moonGlow.position.z = THREE.MathUtils.lerp(-96, -78, moonHeight);
    moonGlow.lookAt(camera.position);
  }

  if (stars) {
    stars.material.opacity = THREE.MathUtils.clamp((nightAmount - 0.22) / 0.78, 0, 1) * 0.86;
    stars.rotation.y += 0.0008;
  }
}

function startGame() {
  if (!player.hatched) {
    player.hatching = true;
    startBtn.textContent = "孵化中";
    statusText.textContent = "鸟蛋开始变暖，等它慢慢裂开。";
    return;
  }
  if (player.sleeping) toggleSleep(false);
  player.started = true;
  if (player.growth >= 0.42 && player.grounded) {
    flapQueued = true;
    statusText.textContent = "迎着风飞吧，吃点种子、浆果和小鱼能飞得更久。";
  } else {
    statusText.textContent = "刚孵化的小鸟还不会飞，先在地上走，去池塘边抓小鱼。";
  }
}

function toggleSleep(forceState = !player.sleeping) {
  if (!player.hatched) {
    startGame();
    return;
  }
  if (forceState && !player.grounded) {
    statusText.textContent = "要落到地面、鸟巢或森林里才能睡觉。";
    return;
  }
  player.sleeping = forceState;
  if (player.sleeping) {
    player.started = true;
    player.velocity.set(0, 0, 0);
    player.grounded = true;
    keys.clear();
    statusText.textContent = "小鸟把翅膀贴紧身体睡着了，正在慢慢恢复体力。";
  } else {
    statusText.textContent = "小鸟醒来了，可以继续走路、抓鱼和飞翔。";
  }
}

function callLight() {
  if (!player.hatched) {
    startGame();
    return;
  }
  if (player.growth >= 1) {
    layEgg();
    return;
  }
  if (player.growth < 0.42) {
    clawFish();
    return;
  }
  if (!player.started) startGame();
  if (callPulse) return;
  callPulse = new THREE.Mesh(
    new THREE.RingGeometry(0.7, 0.82, 64),
    new THREE.MeshBasicMaterial({ color: 0xfff0a8, transparent: true, opacity: 0.95, side: THREE.DoubleSide })
  );
  callPulse.position.copy(player.position);
  callPulse.position.y += 0.8;
  callPulse.rotation.x = Math.PI / 2;
  scene.add(callPulse);
  statusText.textContent = "呼唤声穿过云层，附近的光会闪得更亮。";
}

function fullReset() {
  player.lights = 0;
  player.foods = 0;
  player.food = 0.82;
  player.laidEggs = 0;
  player.growth = 0;
  player.growthStage = "egg";
  player.eagleAnnounced = false;
  player.carriedChick = null;
  player.carriedFood = null;
  player.spirits = 0;
  player.started = false;
  lightObjects.forEach((light) => {
    light.userData.collected = false;
    light.visible = true;
  });
  foodObjects.forEach((food) => {
    food.userData.eaten = false;
    food.userData.respawnTimer = 0;
    food.userData.carried = false;
    food.visible = true;
  });
  fishObjects.forEach((fish) => {
    fish.userData.eaten = false;
    fish.userData.respawnTimer = 0;
    fish.userData.carried = false;
    fish.visible = true;
  });
  laidEggObjects.forEach((egg) => {
    interactables.remove(egg);
  });
  laidEggObjects.length = 0;
  spiritObjects.forEach((stone) => {
    stone.userData.lit = false;
    stone.children[0].material.emissive.setHex(0x26334d);
    stone.children[0].material.emissiveIntensity = 0.12;
    stone.children[1].material.opacity = 0.52;
  });
  resetPlayer();
  updateHud();
}

window.addEventListener("keydown", (event) => {
  keys.add(event.code);
  if (!player.hatched) {
    if ((event.code === "Space" || event.code === "Enter") && !event.repeat) startGame();
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
    return;
  }
  if (event.code === "KeyZ" && !event.repeat) {
    keys.delete(event.code);
    toggleSleep();
    event.preventDefault();
    return;
  }
  if (player.sleeping && ["KeyW", "KeyA", "KeyS", "KeyD", "Space", "KeyX", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
    toggleSleep(false);
  }
  if (event.code === "KeyE" && !event.repeat) {
    clawFish();
    event.preventDefault();
    return;
  }
  if ((event.code === "Space" || event.code === "KeyX") && !event.repeat) flapQueued = true;
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
  if (!player.started && ["KeyW", "KeyA", "KeyS", "KeyD", "Space", "ArrowUp"].includes(event.code)) startGame();
});

window.addEventListener("keyup", (event) => keys.delete(event.code));

startBtn.addEventListener("click", startGame);
callBtn.addEventListener("click", callLight);
resetBtn.addEventListener("click", fullReset);

touchButtons.forEach((button) => {
  const code = button.dataset.key;
  const press = (event) => {
    event.preventDefault();
    keys.add(code);
    if (!player.hatched) {
      startGame();
      return;
    }
    if (code === "KeyZ") {
      keys.delete(code);
      toggleSleep();
      return;
    }
    if (player.sleeping) toggleSleep(false);
    if (code === "Space") flapQueued = true;
    startGame();
  };
  const release = (event) => {
    event.preventDefault();
    keys.delete(code);
  };
  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("pointerleave", release);
});

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
