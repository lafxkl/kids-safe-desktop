const canvas = document.querySelector("#catchGame");
const ctx = canvas.getContext("2d");
const scoreText = document.querySelector("#scoreText");
const comboText = document.querySelector("#comboText");
const hpText = document.querySelector("#hpText");
const tipText = document.querySelector("#tipText");
const quizCard = document.querySelector("#quizCard");
const quizType = document.querySelector("#quizType");
const quizTitle = document.querySelector("#quizTitle");
const quizChoices = document.querySelector("#quizChoices");
const quizFeedback = document.querySelector("#quizFeedback");
const leftBtn = document.querySelector("#leftBtn");
const rightBtn = document.querySelector("#rightBtn");
const startBtn = document.querySelector("#startBtn");
const restartBtn = document.querySelector("#restartBtn");

const keys = new Set();
const player = {
  x: 480,
  y: 455,
  w: 86,
  h: 48,
  speed: 7
};

const quizzes = [
  { type: "数学奖励", text: "17 - 9 = ?", choices: ["7", "8", "9"], answer: "8" },
  { type: "语文奖励", text: "“高”的反义词是？", choices: ["低", "远", "热"], answer: "低" },
  { type: "数学奖励", text: "35 + 40 = ?", choices: ["65", "75", "85"], answer: "75" },
  { type: "语文奖励", text: "一（ ）白云", choices: ["朵", "只", "本"], answer: "朵" },
  { type: "数学奖励", text: "90 - 50 = ?", choices: ["30", "40", "50"], answer: "40" }
];

let score = 0;
let combo = 0;
let hp = 3;
let drops = [];
let sparkles = [];
let running = false;
let gameOver = false;
let quizOpen = false;
let spawnTimer = 0;
let nextQuizScore = 80;
let activeQuiz = null;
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
  if (name === "catch") {
    tone(760, 0.08, "triangle", 0.07, 0, 1060);
    tone(1060, 0.1, "triangle", 0.075, 0.12, 1320);
  }
  if (name === "bad") tone(160, 0.18, "square", 0.055, 0, 90);
  if (name === "bonus") {
    tone(520, 0.08, "sine", 0.06);
    tone(700, 0.1, "sine", 0.06, 0.09);
    tone(920, 0.14, "sine", 0.065, 0.2);
  }
}

function resetGame() {
  score = 0;
  combo = 0;
  hp = 3;
  drops = [];
  sparkles = [];
  running = false;
  gameOver = false;
  quizOpen = false;
  spawnTimer = 0;
  nextQuizScore = 80;
  player.x = 480;
  quizCard.hidden = true;
  tipText.textContent = "接住鱼干，躲开坏罐头";
  updateHud();
}

function startGame() {
  unlockAudio();
  if (gameOver) resetGame();
  running = true;
  tipText.textContent = "连击越高，加分越多";
}

function updateHud() {
  scoreText.textContent = `分数 ${score}`;
  comboText.textContent = `连击 ${combo}`;
  hpText.textContent = `爱心 ${hp}`;
}

function spawnDrop() {
  const badChance = Math.min(0.36, 0.16 + score / 900);
  drops.push({
    x: 40 + Math.random() * (canvas.width - 80),
    y: -30,
    r: 18,
    type: Math.random() < badChance ? "bad" : "fish",
    speed: 2.8 + Math.random() * 1.8 + score / 260
  });
}

function rectCircleHit(rect, circle) {
  const px = Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
  const py = Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
  const dx = circle.x - px;
  const dy = circle.y - py;
  return dx * dx + dy * dy < circle.r * circle.r;
}

function burst(x, y, color) {
  for (let i = 0; i < 10; i += 1) {
    sparkles.push({
      x,
      y,
      vx: -2 + Math.random() * 4,
      vy: -2 + Math.random() * 4,
      life: 22,
      color
    });
  }
}

function openQuiz() {
  quizOpen = true;
  running = false;
  keys.clear();
  activeQuiz = quizzes[Math.floor(Math.random() * quizzes.length)];
  quizType.textContent = activeQuiz.type;
  quizTitle.textContent = activeQuiz.text;
  quizFeedback.textContent = "";
  quizChoices.innerHTML = "";
  activeQuiz.choices.forEach((choice) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = choice;
    button.addEventListener("click", () => answerQuiz(choice));
    quizChoices.appendChild(button);
  });
  quizCard.hidden = false;
}

function answerQuiz(choice) {
  unlockAudio();
  if (choice === activeQuiz.answer) {
    score += 30;
    quizFeedback.textContent = "答对啦，加 30 分！";
    sound("bonus");
    updateHud();
    setTimeout(() => {
      quizOpen = false;
      quizCard.hidden = true;
      running = true;
      nextQuizScore += 100;
    }, 550);
    return;
  }
  quizFeedback.textContent = "再想想。";
  sound("bad");
}

function update() {
  if (!running || quizOpen || gameOver) return;

  if (keys.has("ArrowLeft") || keys.has("KeyA")) player.x -= player.speed;
  if (keys.has("ArrowRight") || keys.has("KeyD")) player.x += player.speed;
  player.x = Math.max(12, Math.min(canvas.width - player.w - 12, player.x));

  spawnTimer -= 1;
  if (spawnTimer <= 0) {
    spawnDrop();
    spawnTimer = Math.max(18, 52 - Math.floor(score / 45));
  }

  const basket = { x: player.x, y: player.y, w: player.w, h: player.h };
  drops.forEach((drop) => {
    drop.y += drop.speed;
    if (rectCircleHit(basket, drop)) {
      drop.dead = true;
      if (drop.type === "fish") {
        combo += 1;
        score += 10 + Math.min(20, combo);
        burst(drop.x, drop.y, "#f6c445");
        sound("catch");
      } else {
        hp -= 1;
        combo = 0;
        burst(drop.x, drop.y, "#d94b42");
        sound("bad");
        if (hp <= 0) {
          gameOver = true;
          running = false;
          tipText.textContent = "游戏结束，点重来再接鱼干";
        }
      }
      updateHud();
    }
    if (drop.y > canvas.height + 40) {
      drop.dead = true;
      if (drop.type === "fish") combo = 0;
    }
  });
  drops = drops.filter((drop) => !drop.dead);

  sparkles.forEach((spark) => {
    spark.x += spark.vx;
    spark.y += spark.vy;
    spark.life -= 1;
  });
  sparkles = sparkles.filter((spark) => spark.life > 0);

  if (score >= nextQuizScore) openQuiz();
  updateHud();
}

function drawFish(x, y) {
  const body = ctx.createLinearGradient(x - 18, y - 12, x + 24, y + 12);
  body.addColorStop(0, "#ffe38d");
  body.addColorStop(0.5, "#f6c445");
  body.addColorStop(1, "#c47a1a");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#815d14";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y, 17, 10, 0, 0, Math.PI * 2);
  ctx.moveTo(x + 15, y);
  ctx.lineTo(x + 31, y - 10);
  ctx.lineTo(x + 31, y + 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.beginPath();
  ctx.ellipse(x - 5, y - 4, 7, 3, -0.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawBadCan(drop) {
  ctx.save();
  ctx.translate(drop.x, drop.y);
  ctx.fillStyle = "#8b2331";
  ctx.strokeStyle = "#4d121a";
  ctx.lineWidth = 3;
  ctx.fillRect(-17, -18, 34, 36);
  ctx.strokeRect(-17, -18, 34, 36);
  ctx.fillStyle = "#f2d3d6";
  ctx.fillRect(-12, -7, 24, 10);
  ctx.strokeStyle = "#4d121a";
  ctx.beginPath();
  ctx.moveTo(-8, -1);
  ctx.lineTo(8, -1);
  ctx.moveTo(-5, 9);
  ctx.lineTo(5, 9);
  ctx.stroke();
  ctx.restore();
}

function drawCatBasket() {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.fillStyle = "rgba(31,41,51,0.2)";
  ctx.beginPath();
  ctx.ellipse(player.w / 2, 52, 48, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#cf9354";
  ctx.strokeStyle = "#79512e";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(0, 20, player.w, 34, 8);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#79512e";
  ctx.beginPath();
  ctx.arc(player.w / 2, 22, 35, Math.PI, Math.PI * 2);
  ctx.stroke();

  const cat = ctx.createLinearGradient(18, -14, 68, 32);
  cat.addColorStop(0, "#ffbd7d");
  cat.addColorStop(0.55, "#f28d55");
  cat.addColorStop(1, "#bd5f35");
  ctx.fillStyle = cat;
  ctx.strokeStyle = "#513321";
  ctx.beginPath();
  ctx.moveTo(22, 4);
  ctx.lineTo(28, -12);
  ctx.lineTo(38, 4);
  ctx.lineTo(50, 4);
  ctx.lineTo(60, -12);
  ctx.lineTo(65, 6);
  ctx.quadraticCurveTo(70, 34, 43, 37);
  ctx.quadraticCurveTo(16, 34, 22, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(36, 14, 2.8, 0, Math.PI * 2);
  ctx.arc(52, 14, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBanner(title, subtitle) {
  ctx.fillStyle = "rgba(31,41,51,0.68)";
  ctx.fillRect(250, 185, 460, 138);
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.font = "800 42px Microsoft YaHei, sans-serif";
  ctx.fillText(title, 480, 240);
  ctx.font = "700 22px Microsoft YaHei, sans-serif";
  ctx.fillText(subtitle, 480, 282);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#8bd6f6");
  sky.addColorStop(0.62, "#fff0bd");
  sky.addColorStop(1, "#8fcc87");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  for (const cloud of [{ x: 140, y: 82 }, { x: 470, y: 64 }, { x: 760, y: 108 }]) {
    ctx.beginPath();
    ctx.arc(cloud.x, cloud.y, 28, 0, Math.PI * 2);
    ctx.arc(cloud.x + 34, cloud.y + 7, 22, 0, Math.PI * 2);
    ctx.arc(cloud.x - 32, cloud.y + 10, 20, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#6fbf73";
  ctx.fillRect(0, 495, canvas.width, 45);

  drops.forEach((drop) => {
    if (drop.type === "fish") drawFish(drop.x, drop.y);
    else drawBadCan(drop);
  });

  sparkles.forEach((spark) => {
    ctx.globalAlpha = spark.life / 22;
    ctx.fillStyle = spark.color;
    ctx.beginPath();
    ctx.arc(spark.x, spark.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });

  drawCatBasket();

  if (!running && !quizOpen && !gameOver) {
    drawBanner("汤圆接鱼干", "点开始，左右移动接鱼干");
  }
  if (gameOver) {
    drawBanner("游戏结束", "点重来再挑战");
  }
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

function bindHold(button, code) {
  const press = (event) => {
    event.preventDefault();
    unlockAudio();
    keys.add(code);
    button.classList.add("is-down");
  };
  const release = (event) => {
    event.preventDefault();
    keys.delete(code);
    button.classList.remove("is-down");
  };
  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("pointerleave", release);
}

window.addEventListener("keydown", (event) => {
  unlockAudio();
  keys.add(event.code);
  if (["ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
});

window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("pointerdown", unlockAudio, { once: true });
startBtn.addEventListener("click", startGame);
restartBtn.addEventListener("click", () => {
  unlockAudio();
  resetGame();
  startGame();
});
bindHold(leftBtn, "ArrowLeft");
bindHold(rightBtn, "ArrowRight");

resetGame();
loop();
