const canvas = document.querySelector("#blocksGame");
const ctx = canvas.getContext("2d");
const scoreText = document.querySelector("#scoreText");
const levelText = document.querySelector("#levelText");
const goalText = document.querySelector("#goalText");
const tipText = document.querySelector("#tipText");
const leftBtn = document.querySelector("#leftBtn");
const rightBtn = document.querySelector("#rightBtn");
const dropBtn = document.querySelector("#dropBtn");
const restartBtn = document.querySelector("#restartBtn");

const keys = new Set();
const colors = ["#f28d55", "#f6c445", "#63b6a7", "#7aa7e8", "#d88be8", "#ef6f7a"];
const groundY = 486;

let stack = [];
let current;
let score = 0;
let level = 1;
let goal = 6;
let gameOver = false;
let message = "左右移动，空格落下";
let messageTimer = 130;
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
  if (name === "place") {
    tone(360, 0.08, "triangle", 0.055);
    tone(520, 0.1, "triangle", 0.05, 0.06);
  }
  if (name === "perfect") {
    tone(640, 0.08, "sine", 0.06);
    tone(840, 0.12, "sine", 0.065, 0.09);
  }
  if (name === "fail") tone(120, 0.22, "sawtooth", 0.06, 0, 80);
  if (name === "level") {
    tone(520, 0.08, "sine", 0.06);
    tone(700, 0.1, "sine", 0.06, 0.09);
    tone(960, 0.16, "sine", 0.065, 0.2);
  }
}

function resetGame() {
  stack = [];
  score = 0;
  level = 1;
  goal = 6;
  gameOver = false;
  message = "左右移动，空格落下";
  messageTimer = 130;
  spawnBlock();
  updateHud();
}

function updateHud() {
  scoreText.textContent = `分数 ${score}`;
  levelText.textContent = `第 ${level} 关`;
  goalText.textContent = `目标 ${goal} 层`;
}

function spawnBlock() {
  const width = Math.max(58, 116 - level * 6);
  current = {
    x: 480 - width / 2,
    y: 70,
    w: width,
    h: 34,
    vy: 1.5 + level * 0.15,
    color: colors[(stack.length + level) % colors.length],
    dropping: false
  };
}

function topBlock() {
  return stack[stack.length - 1];
}

function landingY() {
  return stack.length === 0 ? groundY - current.h : topBlock().y - current.h;
}

function overlapAmount(a, b) {
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.w, b.x + b.w);
  return Math.max(0, right - left);
}

function placeBlock() {
  const base = topBlock() || { x: 250, w: 460 };
  const overlap = overlapAmount(current, base);
  const need = current.w * Math.max(0.34, 0.58 - level * 0.025);

  if (overlap < need) {
    gameOver = true;
    message = "塔倒啦，点重来再试";
    messageTimer = 9999;
    sound("fail");
    return;
  }

  current.y = landingY();
  current.x += (Math.random() - 0.5) * Math.max(0, current.w - overlap) * 0.08;
  stack.push({ ...current });

  const centerGap = Math.abs((current.x + current.w / 2) - (base.x + base.w / 2));
  const perfect = centerGap < 12;
  score += perfect ? 30 : 12 + Math.round(overlap / 8);
  message = perfect ? "完美对齐！" : "搭稳啦";
  messageTimer = 70;
  sound(perfect ? "perfect" : "place");

  if (stack.length >= goal) {
    level += 1;
    goal += 2;
    stack = [];
    message = "汤圆搭得真高！下一关";
    messageTimer = 120;
    sound("level");
  }

  spawnBlock();
  updateHud();
}

function update() {
  if (gameOver) return;

  if (keys.has("ArrowLeft") || keys.has("KeyA")) current.x -= 5.6;
  if (keys.has("ArrowRight") || keys.has("KeyD")) current.x += 5.6;
  if (keys.has("Space") || current.dropping) {
    current.dropping = true;
    current.vy = 10.5;
  }

  current.x = Math.max(18, Math.min(canvas.width - current.w - 18, current.x));
  current.y += current.vy;
  current.vy += current.dropping ? 0.2 : 0.03;

  if (current.y >= landingY()) placeBlock();
  if (messageTimer > 0) messageTimer -= 1;
}

function drawBlock(block, shadow = true) {
  if (shadow) {
    ctx.fillStyle = "rgba(58, 40, 24, 0.18)";
    ctx.fillRect(block.x + 8, block.y + block.h + 4, block.w, 7);
  }

  const body = ctx.createLinearGradient(block.x, block.y, block.x + block.w, block.y + block.h);
  body.addColorStop(0, "#fff4cf");
  body.addColorStop(0.18, block.color);
  body.addColorStop(1, "#8b5d43");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 3;
  ctx.fillRect(block.x, block.y, block.w, block.h);
  ctx.strokeRect(block.x, block.y, block.w, block.h);

  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(block.x + 8, block.y + 7, block.w * 0.45, 6);
}

function drawCat() {
  ctx.save();
  ctx.translate(104, 430);
  ctx.fillStyle = "rgba(31,41,51,0.2)";
  ctx.beginPath();
  ctx.ellipse(22, 50, 42, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(0, -18, 58, 50);
  body.addColorStop(0, "#ffbd7d");
  body.addColorStop(0.55, "#f28d55");
  body.addColorStop(1, "#b75c35");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.lineTo(12, -22);
  ctx.lineTo(26, 0);
  ctx.lineTo(34, 0);
  ctx.lineTo(48, -22);
  ctx.lineTo(55, 2);
  ctx.quadraticCurveTo(62, 44, 30, 50);
  ctx.quadraticCurveTo(-3, 44, 4, 0);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(21, 17, 3, 0, Math.PI * 2);
  ctx.arc(39, 17, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#513321";
  ctx.beginPath();
  ctx.moveTo(30, 24);
  ctx.lineTo(25, 31);
  ctx.moveTo(30, 24);
  ctx.lineTo(36, 31);
  ctx.stroke();
  ctx.restore();
}

function drawBanner() {
  if (messageTimer <= 0 && !gameOver) return;
  ctx.fillStyle = "rgba(31,41,51,0.72)";
  ctx.fillRect(312, 38, 336, 58);
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.font = "800 24px Microsoft YaHei, sans-serif";
  ctx.fillText(message, 480, 75);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#8fd6f4");
  sky.addColorStop(0.62, "#fff0bd");
  sky.addColorStop(1, "#93c979");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  for (const cloud of [{ x: 150, y: 90 }, { x: 470, y: 70 }, { x: 780, y: 108 }]) {
    ctx.beginPath();
    ctx.arc(cloud.x, cloud.y, 28, 0, Math.PI * 2);
    ctx.arc(cloud.x + 34, cloud.y + 8, 22, 0, Math.PI * 2);
    ctx.arc(cloud.x - 32, cloud.y + 10, 20, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#6fbf73";
  ctx.fillRect(0, groundY, canvas.width, 54);
  ctx.fillStyle = "#b7834d";
  ctx.fillRect(250, groundY - 12, 460, 16);
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 3;
  ctx.strokeRect(250, groundY - 12, 460, 16);

  drawCat();
  stack.forEach((block) => drawBlock(block));
  drawBlock(current, false);

  ctx.strokeStyle = "rgba(81, 51, 33, 0.35)";
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(current.x + current.w / 2, current.y + current.h);
  ctx.lineTo(current.x + current.w / 2, landingY() + current.h);
  ctx.stroke();
  ctx.setLineDash([]);

  drawBanner();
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
  if (["ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
});

window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("pointerdown", unlockAudio, { once: true });
dropBtn.addEventListener("click", () => {
  unlockAudio();
  current.dropping = true;
});
restartBtn.addEventListener("click", () => {
  unlockAudio();
  resetGame();
});
bindHold(leftBtn, "ArrowLeft");
bindHold(rightBtn, "ArrowRight");

resetGame();
loop();
