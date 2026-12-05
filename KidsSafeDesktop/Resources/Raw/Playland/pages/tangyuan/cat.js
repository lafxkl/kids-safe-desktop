const state = {
  day: 1,
  minutes: 8 * 60,
  hunger: 72,
  happy: 66,
  energy: 81,
  bond: 35,
  sleeping: false,
  x: 0,
  y: 0,
  fish: 0,
  totalFish: 8,
  activeFish: [],
  collectedFish: 0,
  lastFrame: performance.now(),
  decayTimer: 0,
};

const els = {
  scene: document.querySelector("#homeScene"),
  fishLayer: document.querySelector("#fishLayer"),
  day: document.querySelector("#day"),
  time: document.querySelector("#time"),
  message: document.querySelector("#message"),
  moodLine: document.querySelector("#moodLine"),
  goalText: document.querySelector("#goalText"),
  fishText: document.querySelector("#fishText"),
  cat: document.querySelector("#cat"),
  hunger: document.querySelector("#hunger"),
  happy: document.querySelector("#happy"),
  energy: document.querySelector("#energy"),
  bond: document.querySelector("#bond"),
  hungerText: document.querySelector("#hungerText"),
  happyText: document.querySelector("#happyText"),
  energyText: document.querySelector("#energyText"),
  bondText: document.querySelector("#bondText"),
};

const pressed = new Set();
let padMove = null;

const keyMap = {
  ArrowUp: "up",
  Up: "up",
  KeyW: "up",
  w: "up",
  W: "up",
  ArrowDown: "down",
  Down: "down",
  KeyS: "down",
  s: "down",
  S: "down",
  ArrowLeft: "left",
  Left: "left",
  KeyA: "left",
  a: "left",
  A: "left",
  ArrowRight: "right",
  Right: "right",
  KeyD: "right",
  d: "right",
  D: "right",
};

const lines = {
  feed: [
    "汤圆认真吃了几口，胡须上还沾着一点碎屑。",
    "小碗空了一半，小猫满意地舔舔嘴。",
  ],
  play: [
    "汤圆一个小跳扑向玩具，客厅里响起轻快的脚步声。",
    "小猫追着玩具绕了半圈，尾巴高高竖起。",
  ],
  pet: [
    "你轻轻摸了摸它的额头，汤圆眯起眼睛。",
    "小猫把脑袋靠过来，发出很轻的呼噜声。",
  ],
  nap: [
    "汤圆在沙发边蜷成一团，进入午后小睡。",
    "它找到柔软的位置，呼吸慢慢变均匀。",
  ],
  explore: [
    "汤圆绕着窗台闻了闻，确认今天阳光很好。",
    "小猫在客厅里巡视了一圈，看上去很满意。",
  ],
};

const itemEffects = {
  salmon: {
    message: "三文鱼冻干很受欢迎，汤圆郑重决定再喜欢你一点。",
    delta: { hunger: 18, happy: 6, bond: 5 },
  },
  wand: {
    message: "羽毛逗猫棒让汤圆进入狩猎状态，动作敏捷得像小闪电。",
    delta: { happy: 18, energy: -9, bond: 4 },
  },
  box: {
    message: "纸箱城堡正式启用，汤圆从门口探出半个脑袋。",
    delta: { happy: 10, energy: 6, bond: 3 },
  },
};

const zones = [
  { id: "toyBall", action: "play", radius: 130 },
  { id: "toyMouse", action: "play", radius: 130 },
  { selector: ".bowl", action: "feed", radius: 140 },
  { selector: ".sofa", action: "nap", radius: 170 },
  { selector: ".window", action: "explore", radius: 170 },
];

function clamp(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function applyDelta(delta) {
  for (const [key, value] of Object.entries(delta)) {
    state[key] = clamp(state[key] + value);
  }
}

function advance(minutes) {
  state.minutes += minutes;
  if (state.minutes >= 24 * 60) {
    state.minutes %= 24 * 60;
    state.day += 1;
    resetItems();
  }
}

function formatTime() {
  const hours = Math.floor(state.minutes / 60).toString().padStart(2, "0");
  const minutes = (state.minutes % 60).toString().padStart(2, "0");
  return `${hours}:${minutes}`;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function getBounds() {
  const sceneRect = els.scene.getBoundingClientRect();
  const catRect = els.cat.getBoundingClientRect();
  const width = sceneRect.width;
  const height = sceneRect.height;
  const catWidth = catRect.width || 190;
  const catHeight = catRect.height || 170;
  const yMin = Math.min(height * 0.56, Math.max(82, height - catHeight - 135));
  const yMax = Math.max(yMin, height - catHeight - 72);

  return {
    xMin: 18,
    xMax: Math.max(18, width - catWidth - 18),
    yMin,
    yMax,
    width,
    height,
    catWidth,
    catHeight,
  };
}

function setCatPosition(x, y) {
  const bounds = getBounds();
  state.x = Math.max(bounds.xMin, Math.min(bounds.xMax, x));
  state.y = Math.max(bounds.yMin, Math.min(bounds.yMax, y));
  els.cat.style.setProperty("--cat-x", `${state.x}px`);
  els.cat.style.setProperty("--cat-y", `${state.y}px`);
}

function catCenter() {
  const bounds = getBounds();
  return {
    x: state.x + bounds.catWidth * 0.5,
    y: state.y + bounds.catHeight * 0.62,
  };
}

function moodText() {
  if (state.energy < 24) return "汤圆有点困，动作慢慢的，适合睡一会。";
  if (state.hunger < 28) return "汤圆盯着小碗看了很久，应该是饿了。";
  if (state.happy < 30) return "汤圆现在有些无聊，正在用爪子轻碰玩具。";
  if (state.bond > 75) return "汤圆很信任你，走到哪里都愿意跟着。";
  if (state.happy > 74) return "汤圆心情很好，尾巴像小旗子一样竖着。";
  return "汤圆现在很好奇，尾巴轻轻晃着。";
}

function goalText() {
  if (state.fish >= state.totalFish) {
    return "鱼干收齐了。可以带汤圆去吃饭、睡觉，或者继续陪它玩。";
  }

  const remaining = state.totalFish - state.fish;
  if (state.energy < 25) return `还差 ${remaining} 条鱼干。汤圆累了，先靠近沙发休息。`;
  if (state.hunger < 30) return `还差 ${remaining} 条鱼干。汤圆饿了，先靠近食盆喂它。`;
  return `还差 ${remaining} 条鱼干。巡逻客厅，靠近鱼干就能收集。`;
}

function render() {
  els.day.textContent = state.day;
  els.time.textContent = formatTime();
  els.fishText.textContent = state.fish;

  for (const key of ["hunger", "happy", "energy", "bond"]) {
    els[key].value = state[key];
    els[`${key}Text`].textContent = state[key];
  }

  els.moodLine.textContent = moodText();
  els.goalText.textContent = goalText();
  els.cat.classList.toggle("is-sleeping", state.sleeping);
}

function startPounce() {
  els.cat.classList.remove("is-playing");
  requestAnimationFrame(() => els.cat.classList.add("is-playing"));
}

function act(action) {
  state.sleeping = action === "nap";

  if (action === "feed") {
    advance(20);
    applyDelta({ hunger: 22, happy: 4, energy: 2 });
  }

  if (action === "play") {
    advance(18);
    applyDelta({ hunger: -7, happy: 16, energy: -12, bond: 5 });
    startPounce();
  }

  if (action === "pet") {
    advance(12);
    applyDelta({ happy: 7, bond: 12, energy: -2 });
  }

  if (action === "nap") {
    advance(70);
    applyDelta({ hunger: -9, happy: 3, energy: 26 });
  }

  if (action === "explore") {
    advance(10);
    applyDelta({ happy: 4, energy: -3, bond: 2 });
  }

  els.message.textContent = pick(lines[action]);
  render();
}

function resetItems() {
  document.querySelectorAll("[data-item]").forEach((button) => {
    button.classList.remove("is-used");
    button.disabled = false;
  });
}

function useItem(button) {
  const item = button.dataset.item;
  if (button.classList.contains("is-used")) {
    els.message.textContent = "这个今天已经用过了，汤圆闻了闻，表示明天再说。";
    return;
  }

  const effect = itemEffects[item];
  button.classList.add("is-used");
  button.disabled = true;
  applyDelta(effect.delta);
  advance(15);
  state.sleeping = false;
  els.message.textContent = effect.message;
  if (item === "wand") startPounce();
  render();
}

function spawnFish() {
  if (state.collectedFish + state.activeFish.length >= state.totalFish) return;

  const bounds = getBounds();
  const fish = document.createElement("span");
  fish.className = "fish";
  const cat = catCenter();
  let x = 0;
  let y = 0;

  for (let attempt = 0; attempt < 24; attempt += 1) {
    x = randomBetween(58, bounds.width - 58);
    y = randomBetween(bounds.yMin + 38, bounds.yMax + bounds.catHeight * 0.45);
    if (Math.hypot(cat.x - x, cat.y - y) > 165) break;
  }

  const item = {
    x,
    y,
    node: fish,
  };
  fish.style.left = `${item.x}px`;
  fish.style.top = `${item.y}px`;
  state.activeFish.push(item);
  els.fishLayer.append(fish);
}

function keepFishOnScreen() {
  while (state.activeFish.length < 4 && state.collectedFish + state.activeFish.length < state.totalFish) {
    spawnFish();
  }
}

function collectFish() {
  const center = catCenter();

  for (let index = state.activeFish.length - 1; index >= 0; index -= 1) {
    const fish = state.activeFish[index];
    const distance = Math.hypot(center.x - fish.x, center.y - fish.y);
    if (distance > 58) continue;

    fish.node.remove();
    state.activeFish.splice(index, 1);
    state.collectedFish += 1;
    state.fish += 1;
    state.sleeping = false;
    applyDelta({ hunger: 5, happy: 5, energy: -1, bond: 1 });

    if (state.fish >= state.totalFish) {
      els.message.textContent = "汤圆把今天的鱼干都找齐了，巡家任务完成。";
      applyDelta({ happy: 12, bond: 8 });
    } else {
      els.message.textContent = `找到一条鱼干，还差 ${state.totalFish - state.fish} 条。`;
    }

    render();
    keepFishOnScreen();
  }
}

function nearestZone() {
  const sceneRect = els.scene.getBoundingClientRect();
  const center = catCenter();
  let best = null;

  for (const zone of zones) {
    const node = zone.id ? document.querySelector(`#${zone.id}`) : document.querySelector(zone.selector);
    if (!node) continue;
    const rect = node.getBoundingClientRect();
    const target = {
      x: rect.left - sceneRect.left + rect.width * 0.5,
      y: rect.top - sceneRect.top + rect.height * 0.5,
    };
    const distance = Math.hypot(center.x - target.x, center.y - target.y);
    if (distance <= zone.radius && (!best || distance < best.distance)) {
      best = { ...zone, distance };
    }
  }

  return best;
}

function interact() {
  const zone = nearestZone();
  if (zone) {
    act(zone.action);
    return;
  }

  act("pet");
}

function direction() {
  const up = pressed.has("up") || padMove === "up";
  const down = pressed.has("down") || padMove === "down";
  const left = pressed.has("left") || padMove === "left";
  const right = pressed.has("right") || padMove === "right";
  let dx = (right ? 1 : 0) - (left ? 1 : 0);
  let dy = (down ? 1 : 0) - (up ? 1 : 0);
  const length = Math.hypot(dx, dy);

  if (length > 0) {
    dx /= length;
    dy /= length;
  }

  return { dx, dy, moving: length > 0 };
}

function gameLoop(now) {
  const dt = Math.min(0.05, (now - state.lastFrame) / 1000);
  state.lastFrame = now;

  const move = direction();
  els.cat.classList.toggle("is-walking", move.moving && !state.sleeping);

  if (move.moving) {
    state.sleeping = false;
    const speed = state.energy < 20 ? 125 : 210;
    setCatPosition(state.x + move.dx * speed * dt, state.y + move.dy * speed * dt);
    if (move.dx !== 0) {
      els.cat.style.setProperty("--cat-dir", move.dx > 0 ? "1" : "-1");
    }

    state.decayTimer += dt;
    if (state.decayTimer > 2.2) {
      state.decayTimer = 0;
      applyDelta({ hunger: -1, happy: 1, energy: -1 });
      render();
    }
  }

  collectFish();
  requestAnimationFrame(gameLoop);
}

document.querySelector(".actions").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  act(button.dataset.action);
});

document.querySelector(".items").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-item]");
  if (!button) return;
  useItem(button);
});

document.querySelector("#cat").addEventListener("click", () => act("pet"));
document.querySelector("#toyBall").addEventListener("click", () => act("play"));
document.querySelector("#toyMouse").addEventListener("click", () => act("play"));

document.addEventListener("keydown", (event) => {
  const move = keyMap[event.code] || keyMap[event.key];
  if (move) {
    event.preventDefault();
    pressed.add(move);
    return;
  }

  if (event.code === "Space" || event.code === "Enter") {
    event.preventDefault();
    interact();
  }
});

document.addEventListener("keyup", (event) => {
  const move = keyMap[event.code] || keyMap[event.key];
  if (move) pressed.delete(move);
});

document.querySelector(".move-pad").addEventListener("click", (event) => {
  const interactButton = event.target.closest("[data-interact]");
  if (interactButton) interact();
});

document.querySelectorAll("[data-move]").forEach((button) => {
  const start = (event) => {
    event.preventDefault();
    padMove = button.dataset.move;
    button.classList.add("is-held");
  };
  const stop = () => {
    if (padMove === button.dataset.move) padMove = null;
    button.classList.remove("is-held");
  };

  button.addEventListener("pointerdown", start);
  button.addEventListener("pointerup", stop);
  button.addEventListener("pointercancel", stop);
  button.addEventListener("pointerleave", stop);
});

window.addEventListener("pointerup", () => {
  padMove = null;
  document.querySelectorAll("[data-move].is-held").forEach((button) => button.classList.remove("is-held"));
});

window.addEventListener("resize", () => {
  setCatPosition(state.x, state.y);
});

setInterval(() => {
  advance(10);
  applyDelta({
    hunger: -1,
    happy: state.energy < 25 ? -2 : -1,
    energy: state.sleeping ? 2 : -1,
  });
  render();
}, 5000);

requestAnimationFrame(() => {
  const bounds = getBounds();
  setCatPosition(bounds.width * 0.42, bounds.yMin + 16);
  keepFishOnScreen();
  render();
  requestAnimationFrame(gameLoop);
});
