const canvas = document.querySelector("#eatingGame");
const ctx = canvas.getContext("2d");
const tipText = document.querySelector("#tipText");
const p1Text = document.querySelector("#p1Text");
const p2Text = document.querySelector("#p2Text");
const timeText = document.querySelector("#timeText");
const startBtn = document.querySelector("#startBtn");
const restartBtn = document.querySelector("#restartBtn");
const p1EatBtn = document.querySelector("#p1EatBtn");
const p2EatBtn = document.querySelector("#p2EatBtn");

const players = [
  { name: "橘猫", x: 250, y: 310, color: "#f28d55", score: 0, stun: 0, chew: 0, key: "KeyF" },
  { name: "蓝猫", x: 710, y: 310, color: "#5aa8e8", score: 0, stun: 0, chew: 0, key: "KeyL" }
];

let foods = [];
let running = false;
let gameOver = false;
let timeLeft = 45;
let spawnTimer = 0;
let lastTick = Date.now();
let message = "看准时机再吃";
let messageTimer = 140;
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
  osc.stop(start + duration + 0.02);
}

function sound(name) {
  if (name === "eat") {
    tone(620, 0.06, "triangle", 0.065, 0, 860);
    tone(860, 0.08, "triangle", 0.065, 0.09, 1120);
  }
  if (name === "spicy") tone(130, 0.2, "square", 0.055, 0, 80);
  if (name === "win") {
    tone(520, 0.08, "sine", 0.06);
    tone(760, 0.12, "sine", 0.06, 0.1);
    tone(1040, 0.18, "sine", 0.07, 0.24);
  }
}

function resetGame() {
  players.forEach((player, index) => {
    player.x = index === 0 ? 250 : 710;
    player.score = 0;
    player.stun = 0;
    player.chew = 0;
  });
  foods = [];
  running = false;
  gameOver = false;
  timeLeft = 45;
  spawnTimer = 0;
  lastTick = Date.now();
  message = "看准时机再吃";
  messageTimer = 140;
  tipText.textContent = "橘猫按 F，蓝猫按 L，食物到嘴边就开吃";
  updateHud();
}

function startGame() {
  unlockAudio();
  if (gameOver) resetGame();
  running = true;
  lastTick = Date.now();
  tipText.textContent = "小鱼干 +1，罐头 +2，辣椒会呛到";
}

function updateHud() {
  p1Text.textContent = `${players[0].name} ${players[0].score}`;
  p2Text.textContent = `${players[1].name} ${players[1].score}`;
  timeText.textContent = `${Math.ceil(timeLeft)} 秒`;
}

function spawnFood() {
  const side = Math.random() < 0.5 ? 0 : 1;
  const roll = Math.random();
  const type = roll < 0.58 ? "fish" : roll < 0.86 ? "can" : "pepper";
  foods.push({
    side,
    type,
    x: side === 0 ? -40 : canvas.width + 40,
    y: 334,
    speed: side === 0 ? 3.6 : -3.6,
    r: type === "can" ? 20 : 17
  });
}

function eat(playerIndex) {
  unlockAudio();
  if (!running || gameOver) return;
  const player = players[playerIndex];
  if (player.stun > 0) {
    message = `${player.name} 还在喝水`;
    messageTimer = 45;
    return;
  }

  const mouthX = playerIndex === 0 ? player.x - 35 : player.x + 35;
  const candidates = foods.filter((food) => food.side === playerIndex && Math.abs(food.x - mouthX) < 42);
  if (candidates.length === 0) {
    message = `${player.name} 咬空了`;
    messageTimer = 35;
    return;
  }

  const food = candidates[0];
  food.dead = true;
  player.chew = 18;
  if (food.type === "pepper") {
    player.stun = 90;
    message = `${player.name} 吃到辣椒！`;
    sound("spicy");
  } else {
    const point = food.type === "can" ? 2 : 1;
    player.score += point;
    message = `${player.name} +${point}`;
    sound("eat");
  }
  messageTimer = 55;
  updateHud();
}

function endGame() {
  running = false;
  gameOver = true;
  if (players[0].score > players[1].score) message = "橘猫是大胃王！";
  else if (players[1].score > players[0].score) message = "蓝猫是大胃王！";
  else message = "平局，都是大胃王！";
  tipText.textContent = message;
  messageTimer = 9999;
  sound("win");
}

function update() {
  if (!running || gameOver) return;
  const now = Date.now();
  timeLeft -= (now - lastTick) / 1000;
  lastTick = now;

  spawnTimer -= 1;
  if (spawnTimer <= 0) {
    spawnFood();
    spawnTimer = Math.max(18, 44 - Math.max(players[0].score, players[1].score));
  }

  foods.forEach((food) => {
    food.x += food.speed;
    if (food.x < -80 || food.x > canvas.width + 80) food.dead = true;
  });
  foods = foods.filter((food) => !food.dead);

  players.forEach((player) => {
    if (player.stun > 0) player.stun -= 1;
    if (player.chew > 0) player.chew -= 1;
  });

  if (timeLeft <= 0) endGame();
  if (messageTimer > 0) messageTimer -= 1;
  updateHud();
}

function drawFood(food) {
  if (food.type === "fish") {
    const body = ctx.createLinearGradient(food.x - 17, food.y - 10, food.x + 22, food.y + 10);
    body.addColorStop(0, "#ffe38d");
    body.addColorStop(0.5, "#f6c445");
    body.addColorStop(1, "#c47a1a");
    ctx.fillStyle = body;
    ctx.strokeStyle = "#815d14";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(food.x, food.y, 17, 10, 0, 0, Math.PI * 2);
    ctx.moveTo(food.x + 15, food.y);
    ctx.lineTo(food.x + 31, food.y - 10);
    ctx.lineTo(food.x + 31, food.y + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (food.type === "can") {
    ctx.fillStyle = "#63b6a7";
    ctx.strokeStyle = "#2a685f";
    ctx.lineWidth = 3;
    ctx.fillRect(food.x - 17, food.y - 18, 34, 36);
    ctx.strokeRect(food.x - 17, food.y - 18, 34, 36);
    ctx.fillStyle = "#fff1ca";
    ctx.fillRect(food.x - 11, food.y - 6, 22, 11);
  }
  if (food.type === "pepper") {
    ctx.fillStyle = "#d94b42";
    ctx.strokeStyle = "#81212b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(food.x, food.y, 10, 22, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#3f7c4a";
    ctx.beginPath();
    ctx.moveTo(food.x - 2, food.y - 20);
    ctx.lineTo(food.x + 8, food.y - 30);
    ctx.stroke();
  }
}

function drawCat(player, facing) {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.scale(facing, 1);
  ctx.fillStyle = "rgba(31,41,51,0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 45, 56, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(-38, -42, 42, 44);
  body.addColorStop(0, "#fff0bd");
  body.addColorStop(0.35, player.stun > 0 ? "#f8f8f8" : player.color);
  body.addColorStop(1, "#7f4a3a");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-28, -14);
  ctx.lineTo(-18, -45);
  ctx.lineTo(-2, -20);
  ctx.lineTo(12, -20);
  ctx.lineTo(28, -45);
  ctx.lineTo(34, -12);
  ctx.quadraticCurveTo(44, 35, 0, 45);
  ctx.quadraticCurveTo(-44, 35, -28, -14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-12, 0, 4, 0, Math.PI * 2);
  ctx.arc(12, 0, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#513321";
  ctx.lineWidth = player.chew > 0 ? 5 : 3;
  ctx.beginPath();
  ctx.arc(0, 16, player.chew > 0 ? 12 : 7, 0.1, Math.PI - 0.1);
  ctx.stroke();

  if (player.stun > 0) {
    ctx.fillStyle = "#5ac8fa";
    ctx.font = "900 24px Microsoft YaHei, sans-serif";
    ctx.fillText("水!", -16, -58);
  }
  ctx.restore();
}

function drawBanner() {
  if (messageTimer <= 0) return;
  ctx.fillStyle = "rgba(31,41,51,0.74)";
  ctx.fillRect(290, 34, 380, 58);
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.font = "800 25px Microsoft YaHei, sans-serif";
  ctx.fillText(message, 480, 72);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
  bg.addColorStop(0, "#bde9ff");
  bg.addColorStop(0.55, "#fff0bd");
  bg.addColorStop(1, "#f6d7b8");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#b7834d";
  ctx.fillRect(80, 362, 800, 36);
  ctx.fillStyle = "#7a5a3e";
  for (let x = 92; x < 870; x += 42) ctx.fillRect(x, 373, 22, 7);

  ctx.fillStyle = "#fffdf8";
  ctx.strokeStyle = "#b7834d";
  ctx.lineWidth = 4;
  ctx.fillRect(170, 398, 160, 62);
  ctx.fillRect(630, 398, 160, 62);
  ctx.strokeRect(170, 398, 160, 62);
  ctx.strokeRect(630, 398, 160, 62);

  foods.forEach(drawFood);
  drawCat(players[0], 1);
  drawCat(players[1], -1);

  if (!running && !gameOver) {
    ctx.fillStyle = "rgba(31,41,51,0.72)";
    ctx.fillRect(230, 178, 500, 130);
    ctx.fillStyle = "#fffdf8";
    ctx.textAlign = "center";
    ctx.font = "800 36px Microsoft YaHei, sans-serif";
    ctx.fillText("小猫大胃王比赛", 480, 232);
    ctx.font = "700 22px Microsoft YaHei, sans-serif";
    ctx.fillText("橘猫 F，蓝猫 L，食物到嘴边再吃", 480, 274);
  }

  drawBanner();
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

window.addEventListener("keydown", (event) => {
  unlockAudio();
  if (event.code === players[0].key) eat(0);
  if (event.code === players[1].key) eat(1);
});

window.addEventListener("pointerdown", unlockAudio, { once: true });
startBtn.addEventListener("click", startGame);
restartBtn.addEventListener("click", () => {
  unlockAudio();
  resetGame();
  startGame();
});
p1EatBtn.addEventListener("click", () => eat(0));
p2EatBtn.addEventListener("click", () => eat(1));

resetGame();
loop();
