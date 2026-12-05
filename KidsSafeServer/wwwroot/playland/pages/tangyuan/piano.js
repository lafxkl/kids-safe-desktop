const canvas = document.querySelector("#pianoGame");
const ctx = canvas.getContext("2d");
const scoreText = document.querySelector("#scoreText");
const comboText = document.querySelector("#comboText");
const timeText = document.querySelector("#timeText");
const moodText = document.querySelector("#moodText");
const startBtn = document.querySelector("#startBtn");
const restartBtn = document.querySelector("#restartBtn");

const lanes = [
  { key: "KeyA", label: "A", name: "C", hz: 261.63, color: "#e86f5c" },
  { key: "KeyS", label: "S", name: "D", hz: 293.66, color: "#f1c75b" },
  { key: "KeyD", label: "D", name: "E", hz: 329.63, color: "#57b894" },
  { key: "KeyF", label: "F", name: "F", hz: 349.23, color: "#55a6d9" },
  { key: "KeyJ", label: "J", name: "G", hz: 392.0, color: "#8c79d6" },
  { key: "KeyK", label: "K", name: "A", hz: 440.0, color: "#e884aa" },
  { key: "KeyL", label: "L", name: "B", hz: 493.88, color: "#70b56e" }
];

const song = [
  0, 0, 4, 4, 5, 5, 4, 3, 3, 2, 2, 1, 1, 0,
  4, 4, 3, 3, 2, 2, 1, 4, 4, 3, 3, 2, 2, 1,
  0, 0, 4, 4, 5, 5, 4, 3, 3, 2, 2, 1, 1, 0
];

let audioContext;
let audioReady = false;
let running = false;
let finished = false;
let lastTime = 0;
let spawnTimer = 0;
let songIndex = 0;
let notes = [];
let sparkles = [];
let pressed = new Set();
let score = 0;
let combo = 0;
let bestCombo = 0;
let timeLeft = 60;
let totalHit = 0;
let totalMiss = 0;

function unlockAudio() {
  if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state === "suspended") audioContext.resume();
  audioReady = true;
}

function playTone(hz, duration = 0.22, volume = 0.075) {
  if (!audioReady || !audioContext) return;
  const start = audioContext.currentTime;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const filter = audioContext.createBiquadFilter();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(hz, start);
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(1600, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(filter);
  filter.connect(gain);
  gain.connect(audioContext.destination);
  osc.start(start);
  osc.stop(start + duration + 0.04);
}

function playMiss() {
  if (!audioReady || !audioContext) return;
  const start = audioContext.currentTime;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(110, start);
  osc.frequency.exponentialRampToValueAtTime(70, start + 0.18);
  gain.gain.setValueAtTime(0.04, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
  osc.connect(gain);
  gain.connect(audioContext.destination);
  osc.start(start);
  osc.stop(start + 0.22);
}

function updateHud() {
  scoreText.textContent = `得分 ${score}`;
  comboText.textContent = `连击 ${combo}`;
  timeText.textContent = `时间 ${Math.max(0, Math.ceil(timeLeft))}`;
}

function resetGame() {
  running = false;
  finished = false;
  lastTime = performance.now();
  spawnTimer = 0;
  songIndex = 0;
  notes = [];
  sparkles = [];
  pressed.clear();
  score = 0;
  combo = 0;
  bestCombo = 0;
  timeLeft = 60;
  totalHit = 0;
  totalMiss = 0;
  moodText.textContent = "等待开演";
  updateHud();
}

function startGame() {
  unlockAudio();
  if (finished) resetGame();
  running = true;
  moodText.textContent = "正在演奏";
}

function spawnNote() {
  const lane = song[songIndex % song.length];
  notes.push({
    lane,
    y: -54,
    speed: 250 + Math.min(110, songIndex * 2.2),
    hit: false,
    missed: false
  });
  songIndex += 1;
}

function burst(x, y, color) {
  for (let i = 0; i < 16; i += 1) {
    sparkles.push({
      x,
      y,
      vx: -3 + Math.random() * 6,
      vy: -4 + Math.random() * 5,
      life: 28,
      color
    });
  }
}

function finishGame(text) {
  running = false;
  finished = true;
  moodText.textContent = text;
}

function hitLane(laneIndex) {
  unlockAudio();
  const lane = lanes[laneIndex];
  pressed.add(laneIndex);
  window.setTimeout(() => pressed.delete(laneIndex), 120);
  playTone(lane.hz);

  if (!running || finished) return;

  const targetY = 386;
  let best = null;
  let bestDistance = Infinity;
  notes.forEach((note) => {
    if (note.lane !== laneIndex || note.hit || note.missed) return;
    const distance = Math.abs(note.y - targetY);
    if (distance < bestDistance) {
      best = note;
      bestDistance = distance;
    }
  });

  if (!best || bestDistance > 64) {
    combo = 0;
    totalMiss += 1;
    moodText.textContent = "跑调了";
    playMiss();
    updateHud();
    return;
  }

  const perfect = bestDistance < 28;
  best.hit = true;
  combo += 1;
  bestCombo = Math.max(bestCombo, combo);
  totalHit += 1;
  score += (perfect ? 120 : 80) + Math.min(80, combo * 4);
  moodText.textContent = perfect ? "漂亮" : "弹中了";
  const x = laneCenter(laneIndex);
  burst(x, targetY + 16, lane.color);
  updateHud();
}

function laneCenter(index) {
  const left = 96;
  const width = 768 / lanes.length;
  return left + width * index + width / 2;
}

function update(dt) {
  sparkles.forEach((sparkle) => {
    sparkle.x += sparkle.vx;
    sparkle.y += sparkle.vy;
    sparkle.vy += 0.08;
    sparkle.life -= 1;
  });
  sparkles = sparkles.filter((sparkle) => sparkle.life > 0);

  if (!running || finished) return;
  timeLeft -= dt;
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnNote();
    spawnTimer = Math.max(0.46, 0.72 - songIndex * 0.003);
  }

  notes.forEach((note) => {
    note.y += note.speed * dt;
    if (!note.hit && note.y > 466) {
      note.missed = true;
      combo = 0;
      totalMiss += 1;
      moodText.textContent = "漏音了";
      playMiss();
    }
  });
  notes = notes.filter((note) => !note.hit && !note.missed);

  if (timeLeft <= 0) {
    timeLeft = 0;
    finishGame("演出结束");
  }
  updateHud();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.stroke();
}

function drawStage() {
  const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
  bg.addColorStop(0, "#b9e2f3");
  bg.addColorStop(0.58, "#f5dfad");
  bg.addColorStop(1, "#b8d5ab");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  [{ x: 130, y: 76 }, { x: 456, y: 58 }, { x: 774, y: 84 }].forEach((cloud) => {
    ctx.beginPath();
    ctx.arc(cloud.x, cloud.y, 24, 0, Math.PI * 2);
    ctx.arc(cloud.x + 30, cloud.y + 7, 19, 0, Math.PI * 2);
    ctx.arc(cloud.x - 28, cloud.y + 9, 17, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "#f7f0df";
  ctx.strokeStyle = "#3d4a58";
  ctx.lineWidth = 3;
  roundRect(76, 108, 808, 350, 8);

  const laneWidth = 768 / lanes.length;
  for (let i = 0; i < lanes.length; i += 1) {
    const x = 96 + i * laneWidth;
    ctx.fillStyle = i % 2 ? "#fff7e8" : "#eff7fb";
    ctx.fillRect(x, 126, laneWidth, 252);
    ctx.strokeStyle = "#a7b2ba";
    ctx.beginPath();
    ctx.moveTo(x, 126);
    ctx.lineTo(x, 378);
    ctx.stroke();
  }
  ctx.strokeStyle = "#3d4a58";
  ctx.strokeRect(96, 126, 768, 252);

  ctx.fillStyle = "#202832";
  ctx.fillRect(94, 378, 772, 9);
  ctx.fillStyle = "rgba(232,111,92,0.18)";
  ctx.fillRect(96, 352, 768, 34);
}

function drawNotes() {
  const laneWidth = 768 / lanes.length;
  notes.forEach((note) => {
    const lane = lanes[note.lane];
    const x = 96 + note.lane * laneWidth + 12;
    ctx.fillStyle = lane.color;
    ctx.strokeStyle = "#202832";
    ctx.lineWidth = 3;
    roundRect(x, note.y, laneWidth - 24, 48, 8);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = "900 22px Microsoft YaHei, sans-serif";
    ctx.fillText(lane.name, x + (laneWidth - 24) / 2, note.y + 31);
  });
}

function drawKeyboard() {
  const laneWidth = 768 / lanes.length;
  for (let i = 0; i < lanes.length; i += 1) {
    const x = 96 + i * laneWidth;
    const down = pressed.has(i);
    ctx.fillStyle = down ? lanes[i].color : "#fffdf8";
    ctx.strokeStyle = "#202832";
    ctx.lineWidth = 3;
    roundRect(x + 4, 392 + (down ? 3 : 0), laneWidth - 8, 84, 7);
    ctx.fillStyle = down ? "#ffffff" : "#202832";
    ctx.textAlign = "center";
    ctx.font = "900 18px Microsoft YaHei, sans-serif";
    ctx.fillText(lanes[i].label, x + laneWidth / 2, 424);
    ctx.font = "900 24px Microsoft YaHei, sans-serif";
    ctx.fillText(lanes[i].name, x + laneWidth / 2, 458);
  }
}

function drawTangyuan() {
  ctx.save();
  ctx.translate(94, 486);
  ctx.fillStyle = "#fffdf8";
  ctx.strokeStyle = "#3d4a58";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 31, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#3d4a58";
  ctx.beginPath();
  ctx.arc(-10, -6, 3, 0, Math.PI * 2);
  ctx.arc(10, -6, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#3d4a58";
  ctx.beginPath();
  ctx.moveTo(-9, 7);
  ctx.quadraticCurveTo(0, 14, 10, 7);
  ctx.stroke();
  ctx.fillStyle = "#e86f5c";
  ctx.beginPath();
  ctx.arc(-18, 4, 5, 0, Math.PI * 2);
  ctx.arc(18, 4, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSparkles() {
  sparkles.forEach((sparkle) => {
    ctx.globalAlpha = sparkle.life / 28;
    ctx.fillStyle = sparkle.color;
    ctx.beginPath();
    ctx.arc(sparkle.x, sparkle.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
}

function drawBanner(title, subtitle) {
  ctx.fillStyle = "rgba(32,40,50,0.76)";
  ctx.fillRect(244, 150, 472, 144);
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.font = "900 40px Microsoft YaHei, sans-serif";
  ctx.fillText(title, 480, 205);
  ctx.font = "800 20px Microsoft YaHei, sans-serif";
  ctx.fillText(subtitle, 480, 248);
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawStage();
  drawNotes();
  drawSparkles();
  drawKeyboard();
  drawTangyuan();

  if (!running && !finished) {
    drawBanner("钢琴室", "A S D F J K L");
  }
  if (finished) {
    drawBanner("演出结束", `得分 ${score}  最佳连击 ${bestCombo}`);
  }
}

function loop(now) {
  const dt = Math.min(0.04, (now - lastTime) / 1000 || 0);
  lastTime = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

startBtn.addEventListener("click", startGame);
restartBtn.addEventListener("click", () => {
  resetGame();
  startGame();
});

window.addEventListener("keydown", (event) => {
  const laneIndex = lanes.findIndex((lane) => lane.key === event.code);
  if (laneIndex === -1) return;
  event.preventDefault();
  hitLane(laneIndex);
});

canvas.addEventListener("pointerdown", (event) => {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
  const laneWidth = 768 / lanes.length;
  const laneIndex = Math.floor((x - 96) / laneWidth);
  if (laneIndex >= 0 && laneIndex < lanes.length) hitLane(laneIndex);
});

window.addEventListener("pointerdown", unlockAudio, { once: true });

resetGame();
requestAnimationFrame(loop);
