import * as THREE from "./node_modules/three/build/three.module.js";

const canvas = document.querySelector("#worldCanvas");
const statusText = document.querySelector("#statusText");
const startBtn = document.querySelector("#startBtn");
const exitBtn = document.querySelector("#exitBtn");
const inventoryBtn = document.querySelector("#inventoryBtn");
const closeInventoryBtn = document.querySelector("#closeInventoryBtn");
const inventoryPanel = document.querySelector("#inventoryPanel");
const inventoryGrid = document.querySelector("#inventoryGrid");
const placeBtn = document.querySelector("#placeBtn");
const removeBtn = document.querySelector("#removeBtn");
const blockButtons = [...document.querySelectorAll(".block-btn")];
const touchButtons = [...document.querySelectorAll(".touch-controls button")];

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bd4ec);
scene.fog = new THREE.Fog(0x9bd4ec, 28, 72);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 120);
camera.position.set(8, 5, 12);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const sun = new THREE.DirectionalLight(0xffffff, 1.25);
sun.position.set(12, 22, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xdff6ff, 0x6e5a3c, 1.25));

const blockGeometry = new THREE.BoxGeometry(1, 1, 1);
const materials = {
  grass: new THREE.MeshLambertMaterial({ color: 0x76c760 }),
  dirt: new THREE.MeshLambertMaterial({ color: 0x9a6134 }),
  stone: new THREE.MeshLambertMaterial({ color: 0x8f969d }),
  wood: new THREE.MeshLambertMaterial({ color: 0xb9753c }),
  leaf: new THREE.MeshLambertMaterial({ color: 0x4aa35b }),
  sand: new THREE.MeshLambertMaterial({ color: 0xe6c86e }),
  water: new THREE.MeshLambertMaterial({ color: 0x4ba8d8, transparent: true, opacity: 0.72 })
};

const world = new Map();
const blockMeshes = [];
const keys = new Set();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2(0, 0);
const clock = new THREE.Clock();
let selectedBlock = "grass";
let inventoryOpen = false;
let started = false;
let verticalVelocity = 0;
let grounded = false;
const blockNames = {
  grass: "草地",
  dirt: "泥土",
  stone: "石头",
  wood: "木头",
  leaf: "树叶",
  sand: "沙子"
};
const inventory = {
  grass: 64,
  dirt: 64,
  stone: 48,
  wood: 32,
  leaf: 32,
  sand: 32
};
let yaw = -0.7;
let pitch = -0.28;
let locked = false;
let targetHit = null;

const highlight = new THREE.LineSegments(
  new THREE.EdgesGeometry(blockGeometry),
  new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 2 })
);
highlight.visible = false;
scene.add(highlight);

function startWorld() {
  started = true;
  startBtn.textContent = "已开始";
  statusText.textContent = "已开始：WASD 走路，空格跳跃";
  canvas.focus();

  if (canvas.requestPointerLock) {
    canvas.requestPointerLock();
  }
}

function exitWorld() {
  started = false;
  keys.clear();
  startBtn.textContent = "开始";
  statusText.textContent = "已退出：点开始继续";
  if (document.pointerLockElement) {
    document.exitPointerLock();
  }
}

function key(x, y, z) {
  return `${x},${y},${z}`;
}

function makeBlock(x, y, z, type) {
  if (world.has(key(x, y, z))) return;
  const mesh = new THREE.Mesh(blockGeometry, materials[type]);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { x, y, z, type };
  scene.add(mesh);
  world.set(key(x, y, z), mesh);
  blockMeshes.push(mesh);
}

function removeBlock(mesh) {
  if (!mesh || mesh.userData.y < -1) return;
  const { x, y, z } = mesh.userData;
  if (inventory[mesh.userData.type] !== undefined) {
    inventory[mesh.userData.type] += 1;
  }
  world.delete(key(x, y, z));
  scene.remove(mesh);
  const index = blockMeshes.indexOf(mesh);
  if (index >= 0) blockMeshes.splice(index, 1);
  renderInventory();
}

function terrainHeight(x, z) {
  return Math.floor(1.5 + Math.sin(x * 0.42) * 1.1 + Math.cos(z * 0.36) * 0.9);
}

function addTree(x, z) {
  const y = terrainHeight(x, z) + 1;
  for (let i = 0; i < 3; i += 1) makeBlock(x, y + i, z, "wood");
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dz = -1; dz <= 1; dz += 1) {
      makeBlock(x + dx, y + 3, z + dz, "leaf");
    }
  }
  makeBlock(x, y + 4, z, "leaf");
}

function buildWorld() {
  for (let x = -24; x <= 24; x += 1) {
    for (let z = -24; z <= 24; z += 1) {
      const height = terrainHeight(x, z);
      for (let y = -2; y <= height; y += 1) {
        const type = y === height ? "grass" : y < 0 ? "stone" : "dirt";
        makeBlock(x, y, z, type);
      }
      if (height < 1 && (x + z) % 5 === 0) makeBlock(x, height + 1, z, "water");
    }
  }
  [[-8, -6], [4, -8], [10, 4], [-12, 8], [1, 10]].forEach(([x, z]) => addTree(x, z));
}

function setSelectedBlock(type) {
  selectedBlock = type;
  blockButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.block === type);
  });
  statusText.textContent = `当前材料：${blockNames[type]}`;
  renderInventory();
}

function renderInventory() {
  inventoryGrid.innerHTML = "";
  Object.entries(blockNames).forEach(([type, name]) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "inventory-item";
    item.classList.toggle("is-active", selectedBlock === type);
    item.disabled = inventory[type] <= 0;
    item.innerHTML = `
      <span class="inventory-cube" style="--cube-color:${blockColor(type)}">
        <span class="top"></span>
        <span class="front"></span>
        <span class="side"></span>
      </span>
      <span>
        <strong class="inventory-name">${name}</strong>
        <span class="inventory-count">数量 ${inventory[type]}</span>
      </span>
    `;
    item.addEventListener("click", () => {
      if (inventory[type] > 0) setSelectedBlock(type);
    });
    inventoryGrid.appendChild(item);
  });
}

function blockColor(type) {
  return {
    grass: "#8bd46f",
    dirt: "#b7834d",
    stone: "#b8bdc2",
    wood: "#d59b59",
    leaf: "#63b66e",
    sand: "#f2d685"
  }[type];
}

function setInventoryOpen(value) {
  inventoryOpen = value;
  inventoryPanel.hidden = !inventoryOpen;
  renderInventory();
}

function updateCameraRotation() {
  camera.rotation.order = "YXZ";
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
}

function movePlayer(delta) {
  if (!started) return;
  const speed = (keys.has("ShiftLeft") || keys.has("ShiftRight")) ? 8.2 : 5.1;
  const move = speed * delta;
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  forward.y = 0;
  forward.normalize();
  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize().multiplyScalar(-1);

  if (keys.has("KeyW")) camera.position.addScaledVector(forward, move);
  if (keys.has("KeyS")) camera.position.addScaledVector(forward, -move);
  if (keys.has("KeyA")) camera.position.addScaledVector(right, -move);
  if (keys.has("KeyD")) camera.position.addScaledVector(right, move);

  const ground = terrainHeight(Math.round(camera.position.x), Math.round(camera.position.z)) + 2.15;
  if (keys.has("Space") && grounded) {
    verticalVelocity = 7.2;
    grounded = false;
  }

  verticalVelocity -= 18 * delta;
  camera.position.y += verticalVelocity * delta;

  if (camera.position.y <= ground) {
    camera.position.y = ground;
    verticalVelocity = 0;
    grounded = true;
  }

  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -28, 28);
  camera.position.y = THREE.MathUtils.clamp(camera.position.y, 2.2, 16);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -28, 28);
}

function updateTarget() {
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(blockMeshes, false);
  targetHit = hits[0] || null;

  if (!targetHit || targetHit.distance > 8) {
    highlight.visible = false;
    targetHit = null;
    return;
  }

  highlight.visible = true;
  highlight.position.copy(targetHit.object.position);
}

function placeBlock() {
  if (!targetHit) return;
  if (inventory[selectedBlock] <= 0) {
    statusText.textContent = `${blockNames[selectedBlock]}用完啦，去敲一些回来`;
    return;
  }
  const normal = targetHit.face.normal.clone().transformDirection(targetHit.object.matrixWorld);
  const pos = targetHit.object.position.clone().add(normal).round();
  const before = world.size;
  makeBlock(pos.x, pos.y, pos.z, selectedBlock);
  if (world.size > before) {
    inventory[selectedBlock] -= 1;
    renderInventory();
  }
}

function breakBlock() {
  if (!targetHit) return;
  removeBlock(targetHit.object);
}

function animate() {
  const delta = Math.min(0.04, clock.getDelta());
  movePlayer(delta);
  updateTarget();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

startBtn.addEventListener("click", startWorld);
exitBtn.addEventListener("click", exitWorld);

document.addEventListener("pointerlockchange", () => {
  locked = document.pointerLockElement === canvas;
  if (locked) {
    statusText.textContent = "鼠标已锁定：移动鼠标看四周";
  } else if (started) {
    statusText.textContent = "已开始：点画面可重新锁定鼠标";
  }
});

document.addEventListener("pointerlockerror", () => {
  statusText.textContent = "已开始：浏览器没有锁定鼠标，但仍可用 WASD 移动";
});

canvas.addEventListener("pointerdown", () => {
  if (started && !locked) canvas.requestPointerLock?.();
});

document.addEventListener("mousemove", (event) => {
  if (!locked) return;
  yaw -= event.movementX * 0.0025;
  pitch -= event.movementY * 0.0025;
  pitch = THREE.MathUtils.clamp(pitch, -1.35, 1.2);
  updateCameraRotation();
});

document.addEventListener("keydown", (event) => {
  if (event.code === "Escape") {
    exitWorld();
    event.preventDefault();
    return;
  }
  if (event.code === "KeyE") {
    setInventoryOpen(!inventoryOpen);
    event.preventDefault();
    return;
  }
  keys.add(event.code);
  if (["KeyW", "KeyA", "KeyS", "KeyD", "Space"].includes(event.code)) event.preventDefault();
  if (event.code === "Digit1") setSelectedBlock("grass");
  if (event.code === "Digit2") setSelectedBlock("dirt");
  if (event.code === "Digit3") setSelectedBlock("stone");
  if (event.code === "Digit4") setSelectedBlock("wood");
  if (event.code === "Digit5") setSelectedBlock("leaf");
  if (event.code === "Digit6") setSelectedBlock("sand");
});

document.addEventListener("keyup", (event) => keys.delete(event.code));
canvas.addEventListener("click", breakBlock);
canvas.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  placeBlock();
});
placeBtn.addEventListener("click", placeBlock);
removeBtn.addEventListener("click", breakBlock);
inventoryBtn.addEventListener("click", () => setInventoryOpen(!inventoryOpen));
closeInventoryBtn.addEventListener("click", () => setInventoryOpen(false));
window.addEventListener("resize", resize);

blockButtons.forEach((button) => {
  button.addEventListener("click", () => setSelectedBlock(button.dataset.block));
});

touchButtons.forEach((button) => {
  const code = button.dataset.key;
  const press = (event) => {
    event.preventDefault();
    keys.add(code);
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

buildWorld();
setSelectedBlock("grass");
renderInventory();
updateCameraRotation();
animate();
