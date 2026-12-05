const canvas = document.querySelector("#snackGame");
const ctx = canvas.getContext("2d");
const scoreText = document.querySelector("#scoreText");
const orderText = document.querySelector("#orderText");
const timeText = document.querySelector("#timeText");
const tipText = document.querySelector("#tipText");
const chipsBtn = document.querySelector("#chipsBtn");
const cookieBtn = document.querySelector("#cookieBtn");
const jellyBtn = document.querySelector("#jellyBtn");
const cookBtn = document.querySelector("#cookBtn");
const mixBtn = document.querySelector("#mixBtn");
const packBtn = document.querySelector("#packBtn");
const startBtn = document.querySelector("#startBtn");
const restartBtn = document.querySelector("#restartBtn");

const recipes = {
  chips: {
    name: "薯片",
    raw: "土豆",
    cook: "切片",
    mixed: "撒盐",
    color: "#f5c94f",
    score: 18
  },
  cookie: {
    name: "饼干",
    raw: "面团",
    cook: "烘烤",
    mixed: "加糖",
    color: "#bf7e43",
    score: 22
  },
  jelly: {
    name: "果冻",
    raw: "水果",
    cook: "熬煮",
    mixed: "倒模",
    color: "#67b9d6",
    score: 20
  }
};

const stationZones = {
  cook: { x: 256, w: 156, label: "加工机", key: "K" },
  mix: { x: 484, w: 156, label: "调味机", key: "L" },
  pack: { x: 704, w: 168, label: "打包台", key: "Space" }
};

let snacks = [];
let puffs = [];
let score = 0;
let ordersDone = 0;
let totalOrders = 8;
let timeLeft = 90;
let running = false;
let gameOver = false;
let lastTick = 0;
let spawnLock = 0;
let audioContext;
let audioReady = false;

function unlockAudio() {
  if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state === "suspended") audioContext.resume();
  audioReady = true;
}

function tone(freq, duration, type = "sine", volume = 0.06, delay = 0, end = freq) {
  if (!audioReady || !audioContext) return;
  const start = audioContext.currentTime + delay;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  osc.frequency.exponentialRampToValueAtTime(end, start + duration);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(audioContext.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
}

function sound(name) {
  if (name === "make") {
    tone(360, 0.08, "square", 0.045, 0, 480);
    tone(560, 0.08, "triangle", 0.05, 0.08, 760);
  }
  if (name === "wrong") tone(130, 0.16, "sawtooth", 0.04, 0, 80);
  if (name === "ship") {
    tone(620, 0.08, "triangle", 0.055);
    tone(820, 0.1, "triangle", 0.06, 0.09);
    tone(1040, 0.12, "triangle", 0.06, 0.2);
  }
}

function updateHud() {
  scoreText.textContent = `金币 ${score}`;
  orderText.textContent = `订单 ${ordersDone}/${totalOrders}`;
  timeText.textContent = `时间 ${Math.max(0, Math.ceil(timeLeft))}`;
}

function resetGame() {
  snacks = [];
  puffs = [];
  score = 0;
  ordersDone = 0;
  timeLeft = 90;
  running = false;
  gameOver = false;
  spawnLock = 0;
  lastTick = performance.now();
  tipText.textContent = "点配方投料，按机器按钮加工，最后打包出货";
  updateHud();
}

function startGame() {
  unlockAudio();
  if (gameOver || ordersDone >= totalOrders) resetGame();
  running = true;
  tipText.textContent = "快捷键：1 薯片，2 饼干，3 果冻，K 加工，L 调味，空格打包";
}

function spawnSnack(type) {
  unlockAudio();
  if (!running || spawnLock > 0 || gameOver) return;
  const recipe = recipes[type];
  snacks.push({
    type,
    x: 56,
    y: 334,
    r: 24,
    stage: 0,
    speed: 62 + ordersDone * 3,
    wobble: Math.random() * Math.PI * 2,
    bad: false,
    text: recipe.raw
  });
  spawnLock = 0.75;
  tipText.textContent = `${recipe.raw}上了传送带，按顺序加工、调味、打包`;
  sound("make");
}

function centerOf(snack) {
  return snack.x + snack.r;
}

function inZone(snack, zone) {
  const cx = centerOf(snack);
  return cx >= zone.x && cx <= zone.x + zone.w;
}

function burst(x, y, color) {
  for (let i = 0; i < 14; i += 1) {
    puffs.push({
      x,
      y,
      vx: -2.8 + Math.random() * 5.6,
      vy: -2.5 + Math.random() * 4.5,
      life: 24,
      color
    });
  }
}

function useStation(station) {
  unlockAudio();
  if (!running || gameOver) return;
  const zone = stationZones[station];
  const target = snacks.find((snack) => !snack.bad && inZone(snack, zone));
  if (!target) {
    score = Math.max(0, score - 2);
    tipText.textContent = "机器没对准零食，少 2 金币";
    sound("wrong");
    updateHud();
    return;
  }

  const recipe = recipes[target.type];
  const needed = station === "cook" ? 0 : station === "mix" ? 1 : 2;
  if (target.stage !== needed) {
    target.bad = true;
    target.text = "搞错";
    score = Math.max(0, score - 4);
    tipText.textContent = "步骤顺序错啦，这包零食报废";
    burst(centerOf(target), target.y, "#e45b50");
    sound("wrong");
    updateHud();
    return;
  }

  target.stage += 1;
  target.text = target.stage === 1 ? recipe.cook : target.stage === 2 ? recipe.mixed : recipe.name;
  burst(centerOf(target), target.y, recipe.color);
  sound(target.stage === 3 ? "ship" : "make");

  if (target.stage === 3) {
    target.done = true;
    score += recipe.score + Math.max(0, Math.ceil(timeLeft / 20));
    ordersDone += 1;
    tipText.textContent = `${recipe.name}出货成功！`;
    if (ordersDone >= totalOrders) {
      running = false;
      gameOver = true;
      tipText.textContent = "今天的订单完成啦，汤圆工厂收工";
    }
  }
  updateHud();
}

function update(dt) {
  if (spawnLock > 0) spawnLock -= dt;
  puffs.forEach((puff) => {
    puff.x += puff.vx;
    puff.y += puff.vy;
    puff.life -= 1;
  });
  puffs = puffs.filter((puff) => puff.life > 0);

  if (!running || gameOver) return;
  timeLeft -= dt;
  if (timeLeft <= 0) {
    timeLeft = 0;
    running = false;
    gameOver = true;
    tipText.textContent = "时间到，点重来再开工";
  }

  snacks.forEach((snack) => {
    snack.x += snack.speed * dt;
    snack.wobble += dt * 5;
    if (snack.x > canvas.width + 60) snack.missed = true;
  });

  const before = snacks.length;
  snacks = snacks.filter((snack) => !snack.done && !snack.missed);
  if (snacks.length < before) updateHud();
  updateHud();
}

function drawRoundedRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.stroke();
}

function drawFactory() {
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#9fdcf0");
  sky.addColorStop(0.65, "#ffe6aa");
  sky.addColorStop(1, "#a9d99c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.62)";
  [{ x: 112, y: 80 }, { x: 414, y: 66 }, { x: 744, y: 92 }].forEach((cloud) => {
    ctx.beginPath();
    ctx.arc(cloud.x, cloud.y, 28, 0, Math.PI * 2);
    ctx.arc(cloud.x + 34, cloud.y + 8, 21, 0, Math.PI * 2);
    ctx.arc(cloud.x - 30, cloud.y + 10, 19, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "#e9c578";
  ctx.strokeStyle = "#8a6535";
  ctx.lineWidth = 3;
  drawRoundedRect(54, 162, 848, 250, 8);

  ctx.fillStyle = "#f7e2aa";
  ctx.fillRect(76, 188, 804, 88);
  ctx.strokeRect(76, 188, 804, 88);

  Object.values(stationZones).forEach((zone, index) => {
    const colors = ["#ef766b", "#75bd8b", "#8e8ed8"];
    ctx.fillStyle = colors[index];
    ctx.strokeStyle = "#4f3f34";
    drawRoundedRect(zone.x, 178, zone.w, 112, 8);
    ctx.fillStyle = "#fffdf8";
    ctx.textAlign = "center";
    ctx.font = "800 22px Microsoft YaHei, sans-serif";
    ctx.fillText(zone.label, zone.x + zone.w / 2, 222);
    ctx.font = "800 17px Microsoft YaHei, sans-serif";
    ctx.fillText(zone.key, zone.x + zone.w / 2, 252);
  });

  ctx.fillStyle = "#3d5360";
  ctx.fillRect(48, 350, 864, 50);
  ctx.fillStyle = "#6f858e";
  for (let x = 58; x < 900; x += 58) {
    ctx.beginPath();
    ctx.arc(x, 375, 18, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#d8edf5";
  ctx.fillRect(48, 322, 864, 38);
  ctx.strokeStyle = "#4e6570";
  ctx.strokeRect(48, 322, 864, 38);

  ctx.fillStyle = "#8dc26f";
  ctx.fillRect(0, 462, canvas.width, 78);
}

function drawSnack(snack) {
  const recipe = recipes[snack.type];
  const y = snack.y + Math.sin(snack.wobble) * 4;
  ctx.save();
  ctx.translate(snack.x + snack.r, y);
  ctx.fillStyle = "rgba(31,41,51,0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 35, 30, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = snack.bad ? "#6f6b67" : recipe.color;
  ctx.strokeStyle = snack.bad ? "#303030" : "#5d442d";
  ctx.lineWidth = 3;
  if (snack.type === "chips") {
    ctx.beginPath();
    ctx.ellipse(0, 0, 25, 19, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-10, -7);
    ctx.quadraticCurveTo(2, 2, 14, -6);
    ctx.stroke();
  } else if (snack.type === "cookie") {
    ctx.beginPath();
    ctx.arc(0, 0, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#5e3d23";
    [-8, 4, 12].forEach((x, index) => {
      ctx.beginPath();
      ctx.arc(x, index === 1 ? -7 : 7, 3, 0, Math.PI * 2);
      ctx.fill();
    });
  } else {
    ctx.beginPath();
    ctx.roundRect(-23, -20, 46, 40, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(-12, -12, 20, 8);
  }

  ctx.fillStyle = "#213039";
  ctx.textAlign = "center";
  ctx.font = "800 16px Microsoft YaHei, sans-serif";
  ctx.fillText(snack.text, 0, -32);
  ctx.restore();
}

function drawCatBoss() {
  ctx.save();
  ctx.translate(790, 430);
  ctx.fillStyle = "#f39a55";
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-34, -32);
  ctx.lineTo(-22, -62);
  ctx.lineTo(-8, -34);
  ctx.lineTo(10, -34);
  ctx.lineTo(24, -62);
  ctx.lineTo(36, -30);
  ctx.quadraticCurveTo(44, 26, 0, 34);
  ctx.quadraticCurveTo(-44, 26, -34, -32);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-12, -14, 3.4, 0, Math.PI * 2);
  ctx.arc(12, -14, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#513321";
  ctx.beginPath();
  ctx.moveTo(-6, 3);
  ctx.quadraticCurveTo(0, 8, 7, 3);
  ctx.stroke();
  ctx.fillStyle = "#fffdf8";
  ctx.strokeStyle = "#513321";
  drawRoundedRect(-50, 28, 100, 28, 6);
  ctx.fillStyle = "#213039";
  ctx.textAlign = "center";
  ctx.font = "800 15px Microsoft YaHei, sans-serif";
  ctx.fillText("厂长汤圆", 0, 48);
  ctx.restore();
}

function drawBanner(title, subtitle) {
  ctx.fillStyle = "rgba(33,48,57,0.72)";
  ctx.fillRect(238, 126, 484, 154);
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.font = "800 42px Microsoft YaHei, sans-serif";
  ctx.fillText(title, 480, 186);
  ctx.font = "700 21px Microsoft YaHei, sans-serif";
  ctx.fillText(subtitle, 480, 232);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawFactory();
  snacks.forEach(drawSnack);
  puffs.forEach((puff) => {
    ctx.globalAlpha = puff.life / 24;
    ctx.fillStyle = puff.color;
    ctx.beginPath();
    ctx.arc(puff.x, puff.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
  drawCatBoss();

  ctx.fillStyle = "#213039";
  ctx.textAlign = "left";
  ctx.font = "800 18px Microsoft YaHei, sans-serif";
  ctx.fillText("流程：投料 -> 加工 -> 调味 -> 打包", 58, 510);

  if (!running && !gameOver) {
    drawBanner("零食工厂", "点开始，再选择薯片/饼干/果冻");
  }
  if (gameOver) {
    const done = ordersDone >= totalOrders;
    drawBanner(done ? "订单完成" : "工厂打烊", `金币 ${score}，点重来再开一局`);
  }
}

function loop(now) {
  const dt = Math.min(0.04, (now - lastTick) / 1000 || 0);
  lastTick = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

function bindButton(button, action) {
  button.addEventListener("click", () => {
    unlockAudio();
    action();
  });
}

bindButton(chipsBtn, () => spawnSnack("chips"));
bindButton(cookieBtn, () => spawnSnack("cookie"));
bindButton(jellyBtn, () => spawnSnack("jelly"));
bindButton(cookBtn, () => useStation("cook"));
bindButton(mixBtn, () => useStation("mix"));
bindButton(packBtn, () => useStation("pack"));
bindButton(startBtn, startGame);
bindButton(restartBtn, () => {
  resetGame();
  startGame();
});

window.addEventListener("keydown", (event) => {
  unlockAudio();
  if (event.code === "Digit1") spawnSnack("chips");
  if (event.code === "Digit2") spawnSnack("cookie");
  if (event.code === "Digit3") spawnSnack("jelly");
  if (event.code === "KeyK") useStation("cook");
  if (event.code === "KeyL") useStation("mix");
  if (event.code === "Space") {
    event.preventDefault();
    useStation("pack");
  }
});
window.addEventListener("pointerdown", unlockAudio, { once: true });

resetGame();
requestAnimationFrame(loop);
