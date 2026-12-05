const canvas = document.querySelector("#raceGame");
const ctx = canvas.getContext("2d");
const roundText = document.querySelector("#roundText");
const p1Text = document.querySelector("#p1Text");
const p2Text = document.querySelector("#p2Text");
const timeText = document.querySelector("#timeText");
const roundLabels = [document.querySelector("#round1"), document.querySelector("#round2"), document.querySelector("#round3")];
const startBtn = document.querySelector("#startBtn");
const restartBtn = document.querySelector("#restartBtn");
const reviveCard = document.querySelector("#reviveCard");
const reviveType = document.querySelector("#reviveType");
const reviveQuestion = document.querySelector("#reviveQuestion");
const reviveChoices = document.querySelector("#reviveChoices");
const reviveFeedback = document.querySelector("#reviveFeedback");

const keys = new Set();
const rounds = [
  { name: "抢鱼干赛", detail: "吃鱼干 +1，罐头 -1" },
  { name: "躲罐头赛", detail: "活着加分，碰罐头扣分" },
  { name: "星星冲刺赛", detail: "星星 +2，鱼干 +1" }
];

const players = [
  { name: "橘猫", x: 180, y: 305, r: 26, color: "#f28d55", score: 0, total: 0, hit: 0, down: false, biteCooldown: 0 },
  { name: "蓝猫", x: 780, y: 305, r: 26, color: "#5aa8e8", score: 0, total: 0, hit: 0, down: false, biteCooldown: 0 }
];

const reviveQuestions = [
  { type: "数学复活题", text: "12 - 5 = ?", choices: ["6", "7", "8"], answer: "7" },
  { type: "数学复活题", text: "30 + 40 = ?", choices: ["60", "70", "80"], answer: "70" },
  { type: "语文复活题", text: "“上”的反义词是？", choices: ["下", "大", "多"], answer: "下" },
  { type: "语文复活题", text: "一（ ）小猫", choices: ["只", "本", "朵"], answer: "只" },
  { type: "英语复活题", text: "cat 是什么意思？", choices: ["小猫", "小狗", "小鱼"], answer: "小猫" },
  { type: "英语复活题", text: "red 是什么颜色？", choices: ["红色", "蓝色", "绿色"], answer: "红色" }
];

let currentRound = 0;
let timeLeft = 30;
let running = false;
let finished = false;
let items = [];
let hazards = [];
let spawnTimer = 0;
let hazardTimer = 0;
let lastTick = Date.now();
let message = "橘猫 WASD，蓝猫方向键";
let messageTimer = 180;
let reviveOpen = false;
let revivePlayerIndex = 0;
let activeQuestion = null;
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
  if (name === "good") {
    tone(760, 0.08, "triangle", 0.07, 0, 1060);
    tone(1060, 0.1, "triangle", 0.075, 0.12, 1320);
  }
  if (name === "bad") tone(150, 0.18, "square", 0.055, 0, 90);
  if (name === "bite") {
    tone(300, 0.06, "square", 0.045);
    tone(620, 0.08, "triangle", 0.055, 0.07, 840);
  }
  if (name === "round") {
    tone(520, 0.08, "sine", 0.06);
    tone(700, 0.1, "sine", 0.06, 0.1);
    tone(960, 0.14, "sine", 0.065, 0.22);
  }
}

function resetGame() {
  players.forEach((player, index) => {
    player.x = index === 0 ? 180 : 780;
    player.y = 305;
    player.score = 0;
    player.total = 0;
    player.hit = 0;
    player.down = false;
    player.biteCooldown = 0;
  });
  currentRound = 0;
  timeLeft = 30;
  running = false;
  finished = false;
  items = [];
  hazards = [];
  spawnTimer = 0;
  hazardTimer = 0;
  message = "橘猫 WASD，蓝猫方向键";
  messageTimer = 180;
  reviveOpen = false;
  reviveCard.hidden = true;
  roundLabels.forEach((label, index) => {
    label.textContent = `第 ${index + 1} 回合：-`;
  });
  updateHud();
}

function startGame() {
  unlockAudio();
  if (finished) resetGame();
  running = true;
  lastTick = Date.now();
  message = `${rounds[currentRound].name} 开始！`;
  messageTimer = 90;
  roundText.textContent = `${rounds[currentRound].detail}；靠近后橘猫 F、蓝猫 L 可以咬一口`;
}

function updateHud() {
  p1Text.textContent = `${players[0].name} ${players[0].total + players[0].score}`;
  p2Text.textContent = `${players[1].name} ${players[1].total + players[1].score}`;
  timeText.textContent = `${Math.ceil(timeLeft)} 秒`;
  if (!running && !finished) roundText.textContent = `第 ${currentRound + 1} 回合：${rounds[currentRound].name}`;
}

function spawnItem() {
  const round = currentRound;
  let type = "fish";
  if (round === 0 && Math.random() < 0.25) type = "bad";
  if (round === 2) type = Math.random() < 0.45 ? "star" : "fish";
  items.push({
    x: 70 + Math.random() * (canvas.width - 140),
    y: 94 + Math.random() * (canvas.height - 180),
    r: type === "star" ? 18 : 17,
    type,
    pulse: Math.random() * Math.PI * 2
  });
}

function spawnHazard() {
  hazards.push({
    x: 60 + Math.random() * (canvas.width - 120),
    y: -30,
    r: 20,
    vy: 3.5 + currentRound * 0.7 + Math.random() * 1.2
  });
}

function circleHit(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const range = a.r + b.r;
  return dx * dx + dy * dy < range * range;
}

function updatePlayer(player, up, left, down, right) {
  if (player.down) return;
  const speed = currentRound === 2 ? 5.6 : 4.9;
  if (keys.has(up)) player.y -= speed;
  if (keys.has(down)) player.y += speed;
  if (keys.has(left)) player.x -= speed;
  if (keys.has(right)) player.x += speed;
  player.x = Math.max(player.r + 8, Math.min(canvas.width - player.r - 8, player.x));
  player.y = Math.max(player.r + 70, Math.min(canvas.height - player.r - 12, player.y));
  if (player.hit > 0) player.hit -= 1;
  if (player.biteCooldown > 0) player.biteCooldown -= 1;
}

function knockDown(playerIndex) {
  const player = players[playerIndex];
  player.down = true;
  player.hit = 80;
  player.score = 0;
  message = `${player.name} 倒下了，需要答题复活`;
  messageTimer = 100;
  showReviveQuestion(playerIndex);
}

function showReviveQuestion(playerIndex) {
  reviveOpen = true;
  revivePlayerIndex = playerIndex;
  activeQuestion = reviveQuestions[Math.floor(Math.random() * reviveQuestions.length)];
  keys.clear();
  reviveType.textContent = `${players[playerIndex].name} 的${activeQuestion.type}`;
  reviveQuestion.textContent = activeQuestion.text;
  reviveFeedback.textContent = "";
  reviveChoices.innerHTML = "";
  activeQuestion.choices.forEach((choice) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = choice;
    button.addEventListener("click", () => answerRevive(choice));
    reviveChoices.appendChild(button);
  });
  reviveCard.hidden = false;
}

function answerRevive(choice) {
  unlockAudio();
  const player = players[revivePlayerIndex];
  if (choice !== activeQuestion.answer) {
    reviveFeedback.textContent = "再想想，答对才能复活。";
    sound("bad");
    return;
  }

  player.down = false;
  player.hit = 0;
  player.score += 1;
  player.x = revivePlayerIndex === 0 ? 180 : 780;
  player.y = 305;
  reviveOpen = false;
  reviveCard.hidden = true;
  message = `${player.name} 复活成功！`;
  messageTimer = 80;
  sound("round");
}

function bite(attackerIndex) {
  if (!running || finished || reviveOpen) return;
  const attacker = players[attackerIndex];
  const victim = players[attackerIndex === 0 ? 1 : 0];
  if (attacker.down || victim.down || attacker.biteCooldown > 0) return;

  const dx = attacker.x - victim.x;
  const dy = attacker.y - victim.y;
  if (dx * dx + dy * dy > 72 * 72) {
    message = `${attacker.name} 离太远，咬不到`;
    messageTimer = 45;
    attacker.biteCooldown = 24;
    return;
  }

  const stolen = Math.min(2, Math.max(1, Math.floor(victim.score)));
  victim.score = Math.max(0, victim.score - stolen);
  attacker.score += stolen;
  attacker.biteCooldown = 80;
  victim.hit = 70;
  message = `${attacker.name} 咬一口，抢 ${stolen} 分！`;
  messageTimer = 70;
  sound("bite");
  if (victim.score <= 0) knockDown(attackerIndex === 0 ? 1 : 0);
}

function endRound() {
  const p1 = players[0].score;
  const p2 = players[1].score;
  const label = roundLabels[currentRound];
  if (p1 > p2) label.textContent = `第 ${currentRound + 1} 回合：橘猫胜 ${p1}:${p2}`;
  else if (p2 > p1) label.textContent = `第 ${currentRound + 1} 回合：蓝猫胜 ${p2}:${p1}`;
  else label.textContent = `第 ${currentRound + 1} 回合：平局 ${p1}:${p2}`;

  players.forEach((player) => {
    player.total += player.score;
    player.score = 0;
    player.hit = 0;
    player.down = false;
    player.biteCooldown = 0;
  });

  currentRound += 1;
  items = [];
  hazards = [];
  timeLeft = 30;
  sound("round");

  if (currentRound >= rounds.length) {
    running = false;
    finished = true;
    const p1Total = players[0].total;
    const p2Total = players[1].total;
    message = p1Total > p2Total ? "橘猫是冠军！" : p2Total > p1Total ? "蓝猫是冠军！" : "冠军并列！";
    roundText.textContent = message;
    messageTimer = 9999;
    return;
  }

  players[0].x = 180;
  players[0].y = 305;
  players[1].x = 780;
  players[1].y = 305;
  message = `准备第 ${currentRound + 1} 回合`;
  messageTimer = 120;
  running = false;
  updateHud();
}

function update() {
  if (!running || finished || reviveOpen) return;

  const now = Date.now();
  timeLeft -= (now - lastTick) / 1000;
  lastTick = now;

  updatePlayer(players[0], "KeyW", "KeyA", "KeyS", "KeyD");
  updatePlayer(players[1], "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight");

  spawnTimer -= 1;
  if (spawnTimer <= 0) {
    spawnItem();
    spawnTimer = currentRound === 2 ? 22 : 34;
  }

  hazardTimer -= 1;
  if ((currentRound === 1 || currentRound === 2) && hazardTimer <= 0) {
    spawnHazard();
    hazardTimer = currentRound === 1 ? 26 : 38;
  }

  hazards.forEach((hazard) => {
    hazard.y += hazard.vy;
  });
  hazards = hazards.filter((hazard) => hazard.y < canvas.height + 40);

  for (const player of players) {
    if (currentRound === 1) player.score += 0.01;
    for (const item of items) {
      if (item.dead || !circleHit(player, item)) continue;
      item.dead = true;
      if (item.type === "bad") {
        player.score = Math.max(0, player.score - 1);
        player.hit = 40;
        message = `${player.name} 扣 1 分`;
        sound("bad");
        if (player.score <= 0) knockDown(players.indexOf(player));
      } else {
        const points = item.type === "star" ? 2 : 1;
        player.score += points;
        message = `${player.name} +${points}`;
        sound("good");
      }
      messageTimer = 50;
    }
    for (const hazard of hazards) {
      if (!hazard.dead && circleHit(player, hazard)) {
        hazard.dead = true;
        player.score = Math.max(0, player.score - 2);
        player.hit = 50;
        message = `${player.name} 被罐头砸到`;
        messageTimer = 50;
        sound("bad");
        if (player.score <= 0) knockDown(players.indexOf(player));
      }
    }
  }

  items = items.filter((item) => !item.dead);
  hazards = hazards.filter((hazard) => !hazard.dead);

  if (timeLeft <= 0) endRound();
  if (messageTimer > 0) messageTimer -= 1;
  updateHud();
}

function drawCat(player) {
  ctx.save();
  ctx.translate(player.x, player.y);
  if (player.down) ctx.rotate(Math.PI / 2);
  ctx.fillStyle = "rgba(31,41,51,0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 30, 36, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(-26, -28, 28, 30);
  body.addColorStop(0, "#fff0bd");
  body.addColorStop(0.35, player.hit > 0 ? "#ffffff" : player.color);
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

  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-8, -1, 3, 0, Math.PI * 2);
  ctx.arc(8, -1, 3, 0, Math.PI * 2);
  ctx.fill();
  if (player.down) {
    ctx.fillStyle = "#513321";
    ctx.font = "900 22px Microsoft YaHei, sans-serif";
    ctx.fillText("答题复活", -44, -44);
  } else if (player.biteCooldown <= 0 && running) {
    ctx.strokeStyle = "rgba(246,196,69,0.85)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 35, 0, Math.PI * 2);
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

function drawBad(x, y) {
  ctx.save();
  ctx.translate(x, y);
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
  ctx.fillRect(280, 34, 400, 60);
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

  ctx.fillStyle = "#6fbf73";
  ctx.fillRect(0, 468, canvas.width, 72);
  ctx.strokeStyle = "rgba(81,51,33,0.2)";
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
    if (item.type === "bad") drawBad(item.x, item.y);
    if (item.type === "star") drawStar(item);
  });
  hazards.forEach((hazard) => drawBad(hazard.x, hazard.y));
  players.forEach(drawCat);

  if (!running && !finished) {
    ctx.fillStyle = "rgba(31,41,51,0.72)";
    ctx.fillRect(220, 190, 520, 136);
    ctx.fillStyle = "#fffdf8";
    ctx.textAlign = "center";
    ctx.font = "800 36px Microsoft YaHei, sans-serif";
    ctx.fillText(`第 ${currentRound + 1} 回合：${rounds[currentRound].name}`, 480, 242);
    ctx.font = "700 22px Microsoft YaHei, sans-serif";
    ctx.fillText(rounds[currentRound].detail, 480, 286);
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
  if (event.code === "KeyF") bite(0);
  if (event.code === "KeyL") bite(1);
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
