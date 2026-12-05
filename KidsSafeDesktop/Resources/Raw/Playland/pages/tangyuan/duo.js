const canvas = document.querySelector("#duoGame");
const ctx = canvas.getContext("2d");
const tipText = document.querySelector("#tipText");
const p1Score = document.querySelector("#p1Score");
const p2Score = document.querySelector("#p2Score");
const timerText = document.querySelector("#timerText");
const startBtn = document.querySelector("#startBtn");
const restartBtn = document.querySelector("#restartBtn");

const keys = new Set();
const targetScore = 10;
const players = [
  { name: "橘猫", x: 180, y: 300, r: 26, color: "#f28d55", score: 0, boost: 0, controls: ["KeyW", "KeyA", "KeyS", "KeyD"] },
  { name: "蓝猫", x: 780, y: 300, r: 26, color: "#5aa8e8", score: 0, boost: 0, controls: ["ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"] }
];

let items = [];
let running = false;
let gameOver = false;
let timeLeft = 60;
let spawnTimer = 0;
let lastTick = Date.now();
let message = "橘猫 WASD，蓝猫方向键";
let messageTimer = 160;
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
  if (name === "fish") {
    tone(760, 0.08, "triangle", 0.07, 0, 1060);
    tone(1060, 0.1, "triangle", 0.075, 0.12, 1320);
  }
  if (name === "bad") tone(150, 0.18, "square", 0.055, 0, 90);
  if (name === "star") {
    tone(520, 0.08, "sine", 0.06);
    tone(700, 0.1, "sine", 0.06, 0.09);
    tone(920, 0.14, "sine", 0.065, 0.2);
  }
  if (name === "win") {
    tone(520, 0.09, "sine", 0.06);
    tone(780, 0.12, "sine", 0.06, 0.1);
    tone(1040, 0.2, "sine", 0.07, 0.24);
  }
}

function resetGame() {
  players[0].x = 180;
  players[0].y = 300;
  players[0].score = 0;
  players[0].boost = 0;
  players[1].x = 780;
  players[1].y = 300;
  players[1].score = 0;
  players[1].boost = 0;
  items = [];
  running = false;
  gameOver = false;
  timeLeft = 60;
  spawnTimer = 0;
  lastTick = Date.now();
  message = "橘猫 WASD，蓝猫方向键";
  messageTimer = 160;
  tipText.textContent = "两只小猫抢鱼干，先到 10 分获胜";
  updateHud();
}

function startGame() {
  unlockAudio();
  if (gameOver) resetGame();
  running = true;
  lastTick = Date.now();
  tipText.textContent = "抢鱼干，加速星星很重要";
}

function updateHud() {
  p1Score.textContent = `${players[0].name} ${players[0].score}`;
  p2Score.textContent = `${players[1].name} ${players[1].score}`;
  timerText.textContent = `${Math.ceil(timeLeft)} 秒`;
}

function spawnItem() {
  const roll = Math.random();
  items.push({
    x: 70 + Math.random() * (canvas.width - 140),
    y: 92 + Math.random() * (canvas.height - 172),
    r: roll < 0.68 ? 18 : roll < 0.88 ? 20 : 17,
    type: roll < 0.68 ? "fish" : roll < 0.88 ? "bad" : "star",
    pulse: Math.random() * Math.PI * 2
  });
}

function circleHit(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const range = a.r + b.r;
  return dx * dx + dy * dy < range * range;
}

function endGame(text) {
  running = false;
  gameOver = true;
  message = text;
  messageTimer = 9999;
  tipText.textContent = text;
  sound("win");
}

function updatePlayer(player, up, left, down, right) {
  const speed = player.boost > 0 ? 6.6 : 4.8;
  if (keys.has(up)) player.y -= speed;
  if (keys.has(down)) player.y += speed;
  if (keys.has(left)) player.x -= speed;
  if (keys.has(right)) player.x += speed;
  player.x = Math.max(player.r + 8, Math.min(canvas.width - player.r - 8, player.x));
  player.y = Math.max(player.r + 62, Math.min(canvas.height - player.r - 12, player.y));
  if (player.boost > 0) player.boost -= 1;
}

function update() {
  if (!running || gameOver) return;

  const now = Date.now();
  const deltaSeconds = (now - lastTick) / 1000;
  lastTick = now;
  timeLeft -= deltaSeconds;

  updatePlayer(players[0], "KeyW", "KeyA", "KeyS", "KeyD");
  updatePlayer(players[1], "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight");

  spawnTimer -= 1;
  if (spawnTimer <= 0) {
    spawnItem();
    spawnTimer = Math.max(22, 48 - Math.max(players[0].score, players[1].score) * 2);
  }

  for (const player of players) {
    for (const item of items) {
      if (item.dead || !circleHit(player, item)) continue;
      item.dead = true;
      if (item.type === "fish") {
        player.score += 1;
        message = `${player.name} 吃到鱼干！`;
        messageTimer = 55;
        sound("fish");
      } else if (item.type === "bad") {
        player.score = Math.max(0, player.score - 1);
        message = `${player.name} 碰到坏罐头`;
        messageTimer = 55;
        sound("bad");
      } else {
        player.boost = 180;
        message = `${player.name} 加速啦！`;
        messageTimer = 55;
        sound("star");
      }
    }
  }

  items = items.filter((item) => !item.dead);
  if (items.length < 4) spawnItem();

  if (players[0].score >= targetScore) endGame("橘猫赢啦！");
  if (players[1].score >= targetScore) endGame("蓝猫赢啦！");
  if (timeLeft <= 0) {
    if (players[0].score > players[1].score) endGame("橘猫时间到获胜！");
    else if (players[1].score > players[0].score) endGame("蓝猫时间到获胜！");
    else endGame("平局，再来一局！");
  }

  if (messageTimer > 0) messageTimer -= 1;
  updateHud();
}

function drawCat(player) {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.fillStyle = "rgba(31,41,51,0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 30, 36, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(-26, -28, 28, 30);
  body.addColorStop(0, "#fff0bd");
  body.addColorStop(0.35, player.color);
  body.addColorStop(1, "#7f4a3a");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-19, -8);
  ctx.lineTo(-12, -28);
  ctx.lineTo(-2, -10);
  ctx.lineTo(8, -10);
  ctx.lineTo(18, -28);
  ctx.lineTo(22, -7);
  ctx.quadraticCurveTo(29, 24, 0, 29);
  ctx.quadraticCurveTo(-29, 24, -19, -8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fff8ee";
  ctx.beginPath();
  ctx.ellipse(0, 9, 13, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-8, -1, 3, 0, Math.PI * 2);
  ctx.arc(8, -1, 3, 0, Math.PI * 2);
  ctx.fill();

  if (player.boost > 0) {
    ctx.strokeStyle = "#f6c445";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 36 + Math.sin(Date.now() / 80) * 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawFish(item) {
  const body = ctx.createLinearGradient(item.x - 17, item.y - 10, item.x + 22, item.y + 10);
  body.addColorStop(0, "#ffe38d");
  body.addColorStop(0.5, "#f6c445");
  body.addColorStop(1, "#c47a1a");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#815d14";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(item.x, item.y, 17, 10, 0, 0, Math.PI * 2);
  ctx.moveTo(item.x + 15, item.y);
  ctx.lineTo(item.x + 31, item.y - 10);
  ctx.lineTo(item.x + 31, item.y + 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawBad(item) {
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.fillStyle = "#8b2331";
  ctx.strokeStyle = "#4d121a";
  ctx.lineWidth = 3;
  ctx.fillRect(-16, -18, 32, 36);
  ctx.strokeRect(-16, -18, 32, 36);
  ctx.fillStyle = "#fff1ca";
  ctx.fillRect(-10, -5, 20, 9);
  ctx.restore();
}

function drawStar(item) {
  const r = item.r + Math.sin(item.pulse) * 2;
  ctx.fillStyle = "#f6c445";
  ctx.strokeStyle = "#815d14";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const radius = i % 2 === 0 ? r : r * 0.44;
    ctx.lineTo(item.x + Math.cos(angle) * radius, item.y + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawBanner() {
  if (messageTimer <= 0) return;
  ctx.fillStyle = "rgba(31,41,51,0.74)";
  ctx.fillRect(300, 36, 360, 58);
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.font = "800 25px Microsoft YaHei, sans-serif";
  ctx.fillText(message, 480, 72);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#91d8f5");
  sky.addColorStop(0.62, "#fff0bd");
  sky.addColorStop(1, "#91c979");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.62)";
  for (const cloud of [{ x: 140, y: 86 }, { x: 480, y: 66 }, { x: 780, y: 108 }]) {
    ctx.beginPath();
    ctx.arc(cloud.x, cloud.y, 28, 0, Math.PI * 2);
    ctx.arc(cloud.x + 34, cloud.y + 8, 22, 0, Math.PI * 2);
    ctx.arc(cloud.x - 32, cloud.y + 10, 20, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#6fbf73";
  ctx.fillRect(0, 468, canvas.width, 72);
  ctx.strokeStyle = "rgba(81,51,33,0.22)";
  ctx.lineWidth = 2;
  for (let x = 0; x < canvas.width; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 88);
    ctx.lineTo(x, 468);
    ctx.stroke();
  }
  for (let y = 88; y < 468; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  items.forEach((item) => {
    item.pulse += 0.08;
    if (item.type === "fish") drawFish(item);
    if (item.type === "bad") drawBad(item);
    if (item.type === "star") drawStar(item);
  });

  players.forEach(drawCat);

  if (!running && !gameOver) {
    ctx.fillStyle = "rgba(31,41,51,0.7)";
    ctx.fillRect(240, 202, 480, 118);
    ctx.fillStyle = "#fffdf8";
    ctx.textAlign = "center";
    ctx.font = "800 36px Microsoft YaHei, sans-serif";
    ctx.fillText("双人抢鱼干", 480, 250);
    ctx.font = "700 22px Microsoft YaHei, sans-serif";
    ctx.fillText("橘猫 WASD，蓝猫方向键", 480, 286);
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
  keys.add(event.code);
  if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"].includes(event.code)) {
    event.preventDefault();
  }
});

window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("pointerdown", unlockAudio, { once: true });
startBtn.addEventListener("click", startGame);
restartBtn.addEventListener("click", () => {
  unlockAudio();
  resetGame();
  startGame();
});

resetGame();
loop();
