const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const fishCount = document.querySelector("#fishCount");
const lifeCount = document.querySelector("#lifeCount");
const levelName = document.querySelector("#levelName");
const questionCard = document.querySelector("#questionCard");
const questionType = document.querySelector("#questionType");
const questionTitle = document.querySelector("#questionTitle");
const answerChoices = document.querySelector("#answerChoices");
const questionFeedback = document.querySelector("#questionFeedback");
const restartBtn = document.querySelector("#restartBtn");

const keys = new Set();
const gravity = 0.72;
const friction = 0.82;
let audioContext;
let audioReady = false;
let musicTimer;
let musicStep = 0;
const questions = [
  {
    type: "数学小挑战",
    text: "13 - 7 = ?",
    choices: ["5", "6", "7"],
    answer: "6"
  },
  {
    type: "语文小挑战",
    text: "“大”的反义词是？",
    choices: ["小", "多", "上"],
    answer: "小"
  },
  {
    type: "数学小挑战",
    text: "46 + 20 = ?",
    choices: ["56", "66", "76"],
    answer: "66"
  },
  {
    type: "语文小挑战",
    text: "一（ ）小鱼干",
    choices: ["条", "朵", "本"],
    answer: "条"
  },
  {
    type: "数学小挑战",
    text: "80 - 30 = ?",
    choices: ["40", "50", "60"],
    answer: "50"
  }
];
const levels = [
  {
    name: "屋顶小路",
    start: { x: 70, y: 390 },
    goal: { x: 860, y: 320, w: 54, h: 76 },
    platforms: [
      { x: 0, y: 482, w: 960, h: 58 },
      { x: 160, y: 392, w: 170, h: 24 },
      { x: 420, y: 332, w: 160, h: 24 },
      { x: 660, y: 395, w: 170, h: 24 },
      { x: 785, y: 314, w: 130, h: 24 }
    ],
    fish: [
      { x: 215, y: 352 },
      { x: 482, y: 292 },
      { x: 720, y: 355 },
      { x: 842, y: 274 }
    ],
    spikes: [
      { x: 346, y: 462, w: 54, h: 20 },
      { x: 602, y: 462, w: 54, h: 20 }
    ],
    movers: []
  },
  {
    name: "厨房高台",
    start: { x: 55, y: 410 },
    goal: { x: 830, y: 178, w: 58, h: 78 },
    platforms: [
      { x: 0, y: 482, w: 960, h: 58 },
      { x: 122, y: 404, w: 136, h: 24 },
      { x: 318, y: 344, w: 150, h: 24 },
      { x: 535, y: 284, w: 140, h: 24 },
      { x: 760, y: 256, w: 145, h: 24 }
    ],
    fish: [
      { x: 170, y: 364 },
      { x: 378, y: 304 },
      { x: 594, y: 244 },
      { x: 828, y: 216 }
    ],
    spikes: [
      { x: 270, y: 462, w: 70, h: 20 },
      { x: 692, y: 462, w: 70, h: 20 }
    ],
    movers: []
  },
  {
    name: "窄桥练习",
    start: { x: 55, y: 410 },
    goal: { x: 846, y: 218, w: 58, h: 78 },
    platforms: [
      { x: 0, y: 482, w: 960, h: 58 },
      { x: 130, y: 398, w: 110, h: 22 },
      { x: 310, y: 342, w: 96, h: 22 },
      { x: 490, y: 292, w: 96, h: 22 },
      { x: 660, y: 338, w: 100, h: 22 },
      { x: 820, y: 296, w: 104, h: 22 }
    ],
    fish: [
      { x: 184, y: 358 },
      { x: 356, y: 302 },
      { x: 536, y: 252 },
      { x: 710, y: 298 },
      { x: 872, y: 256 }
    ],
    spikes: [
      { x: 252, y: 462, w: 74, h: 20 },
      { x: 438, y: 462, w: 74, h: 20 },
      { x: 610, y: 462, w: 74, h: 20 }
    ],
    movers: []
  },
  {
    name: "会跑的扫帚",
    start: { x: 56, y: 410 },
    goal: { x: 850, y: 188, w: 58, h: 78 },
    platforms: [
      { x: 0, y: 482, w: 960, h: 58 },
      { x: 120, y: 394, w: 130, h: 22 },
      { x: 330, y: 330, w: 124, h: 22 },
      { x: 555, y: 276, w: 120, h: 22 },
      { x: 792, y: 266, w: 130, h: 22 }
    ],
    fish: [
      { x: 180, y: 354 },
      { x: 390, y: 290 },
      { x: 615, y: 236 },
      { x: 852, y: 226 }
    ],
    spikes: [
      { x: 270, y: 462, w: 64, h: 20 },
      { x: 700, y: 462, w: 72, h: 20 }
    ],
    movers: [
      { x: 420, y: 452, w: 42, h: 30, minX: 358, maxX: 580, speed: 2.1 },
      { x: 710, y: 236, w: 38, h: 28, minX: 676, maxX: 792, speed: 1.5 }
    ]
  },
  {
    name: "猫猫终点冲刺",
    start: { x: 54, y: 410 },
    goal: { x: 858, y: 166, w: 58, h: 78 },
    platforms: [
      { x: 0, y: 482, w: 960, h: 58 },
      { x: 110, y: 410, w: 96, h: 22 },
      { x: 270, y: 354, w: 86, h: 22 },
      { x: 440, y: 304, w: 84, h: 22 },
      { x: 610, y: 250, w: 82, h: 22 },
      { x: 792, y: 244, w: 128, h: 22 }
    ],
    fish: [
      { x: 154, y: 370 },
      { x: 314, y: 314 },
      { x: 482, y: 264 },
      { x: 652, y: 210 },
      { x: 850, y: 204 }
    ],
    spikes: [
      { x: 220, y: 462, w: 80, h: 20 },
      { x: 380, y: 462, w: 82, h: 20 },
      { x: 540, y: 462, w: 82, h: 20 },
      { x: 706, y: 462, w: 82, h: 20 }
    ],
    movers: [
      { x: 232, y: 438, w: 40, h: 32, minX: 160, maxX: 330, speed: 2.4 },
      { x: 538, y: 270, w: 38, h: 28, minX: 520, maxX: 706, speed: 1.8 },
      { x: 750, y: 438, w: 42, h: 32, minX: 680, maxX: 860, speed: 2.7 }
    ]
  }
];

let levelIndex = 0;
let player;
let collected;
let lives;
let message = "";
let messageTimer = 0;
let activeQuestion = null;
let questionOpen = false;

function unlockAudio() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
  audioReady = true;
  startMusic();
}

function playTone(frequency, duration, type = "sine", volume = 0.08, delay = 0, endFrequency = frequency) {
  if (!audioReady || !audioContext) return;

  const start = audioContext.currentTime + delay;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

function playSound(name) {
  const sounds = {
    jump: () => {
      playTone(360, 0.08, "triangle", 0.07);
      playTone(560, 0.11, "triangle", 0.06, 0.045);
    },
    fish: () => {
      playTone(760, 0.09, "triangle", 0.075, 0, 1040);
      playTone(1040, 0.12, "triangle", 0.08, 0.13, 1320);
    },
    hurt: () => {
      playTone(180, 0.18, "sawtooth", 0.08);
      playTone(120, 0.18, "square", 0.045, 0.06);
    },
    door: () => {
      playTone(440, 0.08, "triangle", 0.07);
      playTone(660, 0.1, "triangle", 0.07, 0.08);
      playTone(880, 0.14, "triangle", 0.075, 0.17);
    },
    win: () => {
      playTone(520, 0.09, "sine", 0.07);
      playTone(660, 0.09, "sine", 0.07, 0.09);
      playTone(780, 0.09, "sine", 0.07, 0.18);
      playTone(1040, 0.2, "sine", 0.08, 0.29);
    },
    restart: () => {
      playTone(300, 0.08, "triangle", 0.055);
      playTone(240, 0.11, "triangle", 0.055, 0.07);
    },
    locked: () => {
      playTone(210, 0.08, "square", 0.045);
      playTone(210, 0.08, "square", 0.045, 0.12);
    }
  };

  sounds[name]?.();
}

function showQuestion() {
  if (questionOpen) return;

  activeQuestion = questions[levelIndex % questions.length];
  questionOpen = true;
  keys.clear();
  questionType.textContent = activeQuestion.type;
  questionTitle.textContent = activeQuestion.text;
  questionFeedback.textContent = "";
  answerChoices.innerHTML = "";

  activeQuestion.choices.forEach((choice) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = choice;
    button.addEventListener("click", () => checkAnswer(choice));
    answerChoices.appendChild(button);
  });

  questionCard.hidden = false;
}

function hideQuestion() {
  questionOpen = false;
  questionCard.hidden = true;
}

function checkAnswer(choice) {
  unlockAudio();
  if (!activeQuestion) return;

  if (choice === activeQuestion.answer) {
    questionFeedback.textContent = "答对啦，开门！";
    playSound("door");
    setTimeout(() => {
      hideQuestion();
      nextLevel();
    }, 450);
    return;
  }

  questionFeedback.textContent = "再想想，汤圆等你一起过关。";
  playSound("locked");
}

function startMusic() {
  if (!audioReady || musicTimer) return;

  const melody = [392, 440, 523, 587, 659, 587, 523, 440, 494, 587, 698, 784, 698, 659, 587, 523];
  const bass = [196, 196, 220, 220, 262, 262, 220, 220, 247, 247, 294, 294, 262, 262, 247, 247];

  const playMusicStep = () => {
    const index = musicStep % melody.length;
    playTone(bass[index], 0.22, "sine", 0.018, 0, bass[index] * 1.01);
    playTone(melody[index], 0.18, "triangle", 0.026, 0.02, melody[index] * 1.015);

    if (musicStep % 4 === 1 || musicStep % 4 === 3) {
      playTone(melody[index] * 1.5, 0.1, "sine", 0.014, 0.13);
    }

    musicStep += 1;
  };

  playMusicStep();
  musicTimer = setInterval(playMusicStep, 310);
}

function resetGame() {
  hideQuestion();
  playSound("restart");
  lives = 3;
  levelIndex = 0;
  loadLevel();
}

function loadLevel() {
  const level = levels[levelIndex];
  player = {
    x: level.start.x,
    y: level.start.y,
    w: 42,
    h: 36,
    vx: 0,
    vy: 0,
    grounded: false,
    invincible: 0
  };
  level.movers.forEach((mover) => {
    mover.dir = 1;
  });
  collected = new Set();
  message = "";
  levelName.textContent = level.name;
  updateHud();
}

function updateHud() {
  const level = levels[levelIndex];
  fishCount.textContent = `鱼干 ${collected.size}/${level.fish.length}`;
  lifeCount.textContent = `爱心 ${lives}`;
}

function rectsTouch(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function circleTouchRect(circle, rect) {
  const px = Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
  const py = Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
  const dx = circle.x - px;
  const dy = circle.y - py;
  return dx * dx + dy * dy < circle.r * circle.r;
}

function hurtPlayer() {
  if (player.invincible > 0) return;
  playSound("hurt");
  lives -= 1;
  updateHud();
  if (lives <= 0) {
    message = "再来一次！";
    messageTimer = 90;
    levelIndex = 0;
    lives = 3;
    setTimeout(loadLevel, 700);
    return;
  }
  const level = levels[levelIndex];
  player.x = level.start.x;
  player.y = level.start.y;
  player.vx = 0;
  player.vy = 0;
  player.invincible = 90;
  message = "小心尖刺";
  messageTimer = 70;
}

function nextLevel() {
  levelIndex += 1;
  if (levelIndex >= levels.length) {
    playSound("win");
    levelIndex = 0;
    message = "汤圆你真棒！";
    messageTimer = 120;
    setTimeout(loadLevel, 900);
    return;
  }
  playSound("door");
  message = "下一关";
  messageTimer = 80;
  setTimeout(loadLevel, 500);
}

function update() {
  const level = levels[levelIndex];
  const left = keys.has("ArrowLeft") || keys.has("KeyA");
  const right = keys.has("ArrowRight") || keys.has("KeyD");
  const jump = keys.has("ArrowUp") || keys.has("KeyW") || keys.has("Space");

  if (left) player.vx -= 0.55;
  if (right) player.vx += 0.55;
  player.vx = Math.max(-6.2, Math.min(6.2, player.vx));

  if (jump && player.grounded) {
    player.vy = -14.5;
    player.grounded = false;
    playSound("jump");
  }

  player.vy += gravity;
  player.x += player.vx;
  player.y += player.vy;
  player.vx *= friction;
  player.grounded = false;

  for (const p of level.platforms) {
    const wasAbove = player.y + player.h - player.vy <= p.y;
    if (rectsTouch(player, p) && player.vy >= 0 && wasAbove) {
      player.y = p.y - player.h;
      player.vy = 0;
      player.grounded = true;
    }
  }

  if (player.x < 0) {
    player.x = 0;
    player.vx = 0;
  }
  if (player.x + player.w > canvas.width) {
    player.x = canvas.width - player.w;
    player.vx = 0;
  }
  if (player.y > canvas.height + 80) hurtPlayer();

  level.fish.forEach((fish, index) => {
    if (!collected.has(index) && circleTouchRect({ x: fish.x, y: fish.y, r: 18 }, player)) {
      collected.add(index);
      playSound("fish");
      message = "鱼干 +1";
      messageTimer = 45;
      updateHud();
    }
  });

  for (const spike of level.spikes) {
    if (rectsTouch(player, spike)) hurtPlayer();
  }

  for (const mover of level.movers) {
    mover.x += mover.speed * mover.dir;
    if (mover.x < mover.minX || mover.x + mover.w > mover.maxX) {
      mover.dir *= -1;
      mover.x = Math.max(mover.minX, Math.min(mover.x, mover.maxX - mover.w));
    }
    if (rectsTouch(player, mover)) hurtPlayer();
  }

  if (rectsTouch(player, level.goal)) {
    if (collected.size === level.fish.length) {
      showQuestion();
    } else {
      playSound("locked");
      message = "先收齐鱼干";
      messageTimer = 45;
    }
  }

  if (player.invincible > 0) player.invincible -= 1;
  if (messageTimer > 0) messageTimer -= 1;
}

function drawCat(x, y, blink) {
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = "rgba(58, 40, 24, 0.2)";
  ctx.beginPath();
  ctx.ellipse(22, 38, 24, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(0, -4, 42, 38);
  body.addColorStop(0, blink ? "rgba(255,255,255,0.55)" : "#ffb06f");
  body.addColorStop(0.48, blink ? "rgba(255,255,255,0.48)" : "#f28d55");
  body.addColorStop(1, blink ? "rgba(255,255,255,0.4)" : "#bd5f35");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.moveTo(7, 10);
  ctx.lineTo(13, -2);
  ctx.lineTo(20, 11);
  ctx.lineTo(30, 11);
  ctx.lineTo(37, -2);
  ctx.lineTo(41, 12);
  ctx.quadraticCurveTo(44, 36, 22, 36);
  ctx.quadraticCurveTo(0, 36, 7, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(255, 230, 185, 0.9)";
  ctx.beginPath();
  ctx.ellipse(22, 26, 11, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f6b6a0";
  ctx.beginPath();
  ctx.moveTo(13, 5);
  ctx.lineTo(16, 12);
  ctx.lineTo(9, 11);
  ctx.closePath();
  ctx.moveTo(36, 5);
  ctx.lineTo(34, 12);
  ctx.lineTo(29, 11);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.beginPath();
  ctx.ellipse(16, 9, 7, 4, -0.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(15, 19, 2.6, 0, Math.PI * 2);
  ctx.arc(29, 19, 2.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#513321";
  ctx.beginPath();
  ctx.moveTo(22, 23);
  ctx.lineTo(20, 27);
  ctx.moveTo(22, 23);
  ctx.lineTo(25, 27);
  ctx.moveTo(10, 25);
  ctx.lineTo(1, 22);
  ctx.moveTo(34, 25);
  ctx.lineTo(43, 22);
  ctx.stroke();

  ctx.restore();
}

function drawFish(fish) {
  ctx.save();
  ctx.translate(fish.x, fish.y);

  ctx.fillStyle = "rgba(58, 40, 24, 0.18)";
  ctx.beginPath();
  ctx.ellipse(7, 12, 23, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#b9841e";
  ctx.beginPath();
  ctx.ellipse(2, 3, 16, 10, 0, 0, Math.PI * 2);
  ctx.moveTo(15, 3);
  ctx.lineTo(30, -7);
  ctx.lineTo(28, 14);
  ctx.closePath();
  ctx.fill();

  const fishBody = ctx.createLinearGradient(-15, -10, 18, 12);
  fishBody.addColorStop(0, "#ffe38d");
  fishBody.addColorStop(0.45, "#f6c445");
  fishBody.addColorStop(1, "#c47a1a");
  ctx.fillStyle = fishBody;
  ctx.strokeStyle = "#815d14";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 16, 10, 0, 0, Math.PI * 2);
  ctx.moveTo(14, 0);
  ctx.lineTo(29, -10);
  ctx.lineTo(29, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.beginPath();
  ctx.ellipse(-5, -4, 7, 3, -0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(129, 93, 20, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(5, -8);
  ctx.lineTo(1, 8);
  ctx.moveTo(12, -6);
  ctx.lineTo(8, 7);
  ctx.stroke();

  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-7, -2, 1.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function draw() {
  const level = levels[levelIndex];
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#9bd4ec");
  sky.addColorStop(0.68, "#f9e9bf");
  sky.addColorStop(1, "#b9ddb1");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  for (const cloud of [{ x: 110, y: 95 }, { x: 520, y: 76 }, { x: 760, y: 118 }]) {
    ctx.beginPath();
    ctx.arc(cloud.x, cloud.y, 28, 0, Math.PI * 2);
    ctx.arc(cloud.x + 34, cloud.y + 6, 24, 0, Math.PI * 2);
    ctx.arc(cloud.x - 33, cloud.y + 10, 20, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#cf9354";
  ctx.strokeStyle = "#79512e";
  ctx.lineWidth = 3;
  for (const p of level.platforms) {
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.strokeRect(p.x, p.y, p.w, p.h);
    ctx.fillStyle = "#6fbf73";
    ctx.fillRect(p.x, p.y, p.w, 6);
    ctx.fillStyle = "#cf9354";
  }

  for (const spike of level.spikes) {
    ctx.fillStyle = "#8b2331";
    ctx.beginPath();
    for (let x = spike.x; x < spike.x + spike.w; x += 18) {
      ctx.moveTo(x, spike.y + spike.h);
      ctx.lineTo(x + 9, spike.y);
      ctx.lineTo(x + 18, spike.y + spike.h);
    }
    ctx.fill();
  }

  for (const mover of level.movers) {
    ctx.fillStyle = "#5e4a8f";
    ctx.strokeStyle = "#2f2552";
    ctx.lineWidth = 3;
    ctx.fillRect(mover.x, mover.y, mover.w, mover.h);
    ctx.strokeRect(mover.x, mover.y, mover.w, mover.h);
    ctx.fillStyle = "#f9e9bf";
    ctx.fillRect(mover.x + 8, mover.y + 8, mover.w - 16, 5);
  }

  level.fish.forEach((fish, index) => {
    if (collected.has(index)) return;
    drawFish(fish);
  });

  ctx.fillStyle = "#63b6a7";
  ctx.strokeStyle = "#2a685f";
  ctx.lineWidth = 4;
  ctx.fillRect(level.goal.x, level.goal.y, level.goal.w, level.goal.h);
  ctx.strokeRect(level.goal.x, level.goal.y, level.goal.w, level.goal.h);
  ctx.fillStyle = "#fff";
  ctx.fillRect(level.goal.x + 13, level.goal.y + 22, 12, 18);

  drawCat(player.x, player.y, player.invincible > 0 && Math.floor(player.invincible / 6) % 2 === 0);

  if (messageTimer > 0 && message) {
    ctx.fillStyle = "rgba(31,41,51,0.82)";
    ctx.fillRect(355, 34, 250, 52);
    ctx.fillStyle = "#fffdf8";
    ctx.font = "700 26px Microsoft YaHei, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(message, 480, 68);
  }
}

function loop() {
  if (!questionOpen) update();
  draw();
  requestAnimationFrame(loop);
}

function setButtonKey(buttonId, code) {
  const button = document.querySelector(buttonId);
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
  if (["ArrowUp", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
    event.preventDefault();
  }
});

window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keyup", (event) => keys.delete(event.code));
restartBtn.addEventListener("click", () => {
  unlockAudio();
  resetGame();
});
setButtonKey("#leftBtn", "ArrowLeft");
setButtonKey("#rightBtn", "ArrowRight");
setButtonKey("#jumpBtn", "Space");

resetGame();
loop();
