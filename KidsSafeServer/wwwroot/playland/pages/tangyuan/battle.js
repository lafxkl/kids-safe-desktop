const canvas = document.querySelector("#battle");
const ctx = canvas.getContext("2d");
const scoreText = document.querySelector("#scoreText");
const waveText = document.querySelector("#waveText");
const hpText = document.querySelector("#hpText");
const battleTip = document.querySelector("#battleTip");
const startBtn = document.querySelector("#startBtn");
const fireBtn = document.querySelector("#fireBtn");
const restartBtn = document.querySelector("#restartBtn");

const keys = new Set();
const player = {
  x: 120,
  y: 270,
  r: 22,
  hp: 5,
  speed: 4.7,
  cooldown: 0,
  invincible: 0
};

let score = 0;
let wave = 1;
let running = false;
let gameOver = false;
let bullets = [];
let enemies = [];
let sparks = [];
let spawnTimer = 0;
let enemiesLeft = 0;
let audioContext;
let audioReady = false;

function unlockAudio() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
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
  if (name === "fire") {
    tone(620, 0.08, "triangle", 0.055, 0, 920);
  }
  if (name === "hit") {
    tone(180, 0.12, "sawtooth", 0.065, 0, 120);
  }
  if (name === "win") {
    tone(520, 0.09, "sine", 0.06);
    tone(700, 0.12, "sine", 0.06, 0.09);
    tone(920, 0.16, "sine", 0.065, 0.2);
  }
  if (name === "hurt") {
    tone(150, 0.18, "square", 0.055, 0, 90);
  }
}

function resetGame() {
  player.x = 120;
  player.y = 270;
  player.hp = 5;
  player.cooldown = 0;
  player.invincible = 0;
  score = 0;
  wave = 1;
  bullets = [];
  enemies = [];
  sparks = [];
  spawnTimer = 0;
  enemiesLeft = 4;
  running = false;
  gameOver = false;
  battleTip.textContent = "守住小鱼干仓库";
  updateHud();
}

function startGame() {
  unlockAudio();
  if (gameOver) resetGame();
  running = true;
  battleTip.textContent = "怪兽僵尸来袭，发射鱼干能量";
}

function updateHud() {
  scoreText.textContent = `分数 ${score}`;
  waveText.textContent = `第 ${wave} 波`;
  hpText.textContent = `爱心 ${player.hp}`;
}

function fire() {
  unlockAudio();
  if (!running || player.cooldown > 0 || gameOver) return;
  bullets.push({
    x: player.x + 26,
    y: player.y,
    r: 7,
    vx: 9.5
  });
  player.cooldown = 14;
  sound("fire");
}

function spawnEnemy() {
  const isZombie = Math.random() < 0.55;
  const size = isZombie ? Math.max(20, 28 - wave * 0.5) : Math.max(24, 34 - wave * 0.4);
  enemies.push({
    type: isZombie ? "zombie" : "monster",
    x: canvas.width + 30,
    y: 80 + Math.random() * 380,
    r: size,
    hp: (isZombie ? 1 : 2) + Math.floor(wave / 3),
    speed: (isZombie ? 1.25 : 1.75) + wave * 0.24 + Math.random() * 0.5,
    bob: Math.random() * Math.PI * 2
  });
}

function burst(x, y, color) {
  for (let i = 0; i < 9; i += 1) {
    sparks.push({
      x,
      y,
      vx: -2 + Math.random() * 4,
      vy: -2 + Math.random() * 4,
      life: 24,
      color
    });
  }
}

function circleHit(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const range = a.r + b.r;
  return dx * dx + dy * dy < range * range;
}

function nextWave() {
  wave += 1;
  enemiesLeft = 3 + wave * 2;
  spawnTimer = 40;
  battleTip.textContent = wave >= 6 ? "最后几波更快，小心！" : "下一波来了";
  sound("win");
  updateHud();
}

function hurtPlayer() {
  if (player.invincible > 0) return;
  player.hp -= 1;
  player.invincible = 70;
  sound("hurt");
  updateHud();
  if (player.hp <= 0) {
    running = false;
    gameOver = true;
    battleTip.textContent = "大战结束，点重来再挑战";
  }
}

function update() {
  if (!running || gameOver) return;

  if (keys.has("ArrowLeft") || keys.has("KeyA")) player.x -= player.speed;
  if (keys.has("ArrowRight") || keys.has("KeyD")) player.x += player.speed;
  if (keys.has("ArrowUp") || keys.has("KeyW")) player.y -= player.speed;
  if (keys.has("ArrowDown") || keys.has("KeyS")) player.y += player.speed;
  if (keys.has("Space")) fire();

  player.x = Math.max(player.r, Math.min(canvas.width - player.r, player.x));
  player.y = Math.max(player.r + 45, Math.min(canvas.height - player.r, player.y));
  if (player.cooldown > 0) player.cooldown -= 1;
  if (player.invincible > 0) player.invincible -= 1;

  spawnTimer -= 1;
  if (spawnTimer <= 0 && enemiesLeft > 0) {
    spawnEnemy();
    enemiesLeft -= 1;
    spawnTimer = Math.max(22, 72 - wave * 6);
  }

  bullets.forEach((bullet) => {
    bullet.x += bullet.vx;
  });
  bullets = bullets.filter((bullet) => bullet.x < canvas.width + 40);

  enemies.forEach((enemy) => {
    enemy.bob += 0.07;
    enemy.x -= enemy.speed;
    enemy.y += Math.sin(enemy.bob) * 0.7;
  });

  for (const bullet of bullets) {
    for (const enemy of enemies) {
      if (!enemy.dead && circleHit(bullet, enemy)) {
        bullet.dead = true;
        enemy.hp -= 1;
        burst(enemy.x, enemy.y, "#f6c445");
        if (enemy.hp <= 0) {
          enemy.dead = true;
          score += 10 + wave * 2;
          sound("hit");
        }
      }
    }
  }

  bullets = bullets.filter((bullet) => !bullet.dead);

  enemies.forEach((enemy) => {
    if (circleHit(player, enemy)) {
      enemy.dead = true;
      burst(player.x, player.y, "#d94b42");
      hurtPlayer();
    }
    if (enemy.x < -40) {
      enemy.dead = true;
      hurtPlayer();
    }
  });
  enemies = enemies.filter((enemy) => !enemy.dead);

  sparks.forEach((spark) => {
    spark.x += spark.vx;
    spark.y += spark.vy;
    spark.life -= 1;
  });
  sparks = sparks.filter((spark) => spark.life > 0);

  if (enemiesLeft <= 0 && enemies.length === 0) {
    nextWave();
  }

  updateHud();
}

function drawCat() {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.fillStyle = "rgba(31, 41, 51, 0.2)";
  ctx.beginPath();
  ctx.ellipse(0, 25, 30, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(-24, -26, 26, 26);
  body.addColorStop(0, "#ffbd7d");
  body.addColorStop(0.55, "#f28d55");
  body.addColorStop(1, "#b75c35");
  ctx.fillStyle = player.invincible > 0 && Math.floor(player.invincible / 6) % 2 === 0 ? "rgba(255,255,255,0.6)" : body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-18, -10);
  ctx.lineTo(-12, -27);
  ctx.lineTo(-3, -10);
  ctx.lineTo(7, -10);
  ctx.lineTo(17, -27);
  ctx.lineTo(21, -9);
  ctx.quadraticCurveTo(28, 24, 0, 28);
  ctx.quadraticCurveTo(-28, 24, -18, -10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fff0c9";
  ctx.beginPath();
  ctx.ellipse(0, 9, 12, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-8, -1, 3, 0, Math.PI * 2);
  ctx.arc(8, -1, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#513321";
  ctx.beginPath();
  ctx.moveTo(0, 5);
  ctx.lineTo(-3, 10);
  ctx.moveTo(0, 5);
  ctx.lineTo(4, 10);
  ctx.stroke();
  ctx.restore();
}

function drawEnemy(enemy) {
  ctx.save();
  ctx.translate(enemy.x, enemy.y);

  if (enemy.type === "zombie") {
    ctx.fillStyle = "rgba(31, 41, 51, 0.2)";
    ctx.beginPath();
    ctx.ellipse(0, enemy.r + 8, enemy.r * 0.9, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    const body = ctx.createLinearGradient(-enemy.r, -enemy.r, enemy.r, enemy.r);
    body.addColorStop(0, "#9bd47b");
    body.addColorStop(0.55, "#5b9f64");
    body.addColorStop(1, "#2f6549");
    ctx.fillStyle = body;
    ctx.strokeStyle = "#1f4936";
    ctx.lineWidth = 3;
    ctx.fillRect(-enemy.r * 0.72, -enemy.r * 0.1, enemy.r * 1.44, enemy.r * 1.3);
    ctx.strokeRect(-enemy.r * 0.72, -enemy.r * 0.1, enemy.r * 1.44, enemy.r * 1.3);
    ctx.beginPath();
    ctx.arc(0, -enemy.r * 0.55, enemy.r * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fff0c9";
    ctx.beginPath();
    ctx.arc(-enemy.r * 0.28, -enemy.r * 0.62, 3, 0, Math.PI * 2);
    ctx.arc(enemy.r * 0.28, -enemy.r * 0.62, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#244532";
    ctx.beginPath();
    ctx.moveTo(-enemy.r * 0.3, -enemy.r * 0.25);
    ctx.lineTo(enemy.r * 0.3, -enemy.r * 0.2);
    ctx.stroke();
  } else {
    const body = ctx.createRadialGradient(-8, -8, 5, 0, 0, enemy.r + 10);
    body.addColorStop(0, "#a97be6");
    body.addColorStop(1, "#3b2668");
    ctx.fillStyle = body;
    ctx.strokeStyle = "#1c173a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-enemy.r * 0.75, -enemy.r * 0.15);
    ctx.lineTo(-enemy.r * 1.05, -enemy.r * 0.92);
    ctx.lineTo(-enemy.r * 0.25, -enemy.r * 0.55);
    ctx.lineTo(enemy.r * 0.25, -enemy.r * 0.55);
    ctx.lineTo(enemy.r * 1.05, -enemy.r * 0.92);
    ctx.lineTo(enemy.r * 0.75, -enemy.r * 0.15);
    ctx.arc(0, 0, enemy.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffe08a";
    ctx.beginPath();
    ctx.arc(-enemy.r * 0.28, -enemy.r * 0.12, 3.5, 0, Math.PI * 2);
    ctx.arc(enemy.r * 0.28, -enemy.r * 0.12, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#1c173a";
    ctx.beginPath();
    ctx.moveTo(-enemy.r * 0.25, enemy.r * 0.28);
    ctx.quadraticCurveTo(0, enemy.r * 0.48, enemy.r * 0.28, enemy.r * 0.22);
    ctx.stroke();
  }

  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, "#89d4f2");
  sky.addColorStop(0.6, "#f8dfa0");
  sky.addColorStop(1, "#8dcc86");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  for (const cloud of [{ x: 130, y: 90 }, { x: 420, y: 68 }, { x: 740, y: 110 }]) {
    ctx.beginPath();
    ctx.arc(cloud.x, cloud.y, 28, 0, Math.PI * 2);
    ctx.arc(cloud.x + 35, cloud.y + 7, 22, 0, Math.PI * 2);
    ctx.arc(cloud.x - 32, cloud.y + 10, 20, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#6fbf73";
  ctx.fillRect(0, 482, canvas.width, 58);
  ctx.fillStyle = "#b7834d";
  ctx.fillRect(0, 496, canvas.width, 44);

  bullets.forEach((bullet) => {
    ctx.fillStyle = "#f6c445";
    ctx.strokeStyle = "#815d14";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(bullet.x, bullet.y, 15, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  enemies.forEach(drawEnemy);

  sparks.forEach((spark) => {
    ctx.globalAlpha = spark.life / 24;
    ctx.fillStyle = spark.color;
    ctx.beginPath();
    ctx.arc(spark.x, spark.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });

  drawCat();

  if (!running && !gameOver) {
    drawBanner("汤圆大战", "点开始，方向键移动，空格发射");
  }
  if (gameOver) {
    drawBanner("大战结束", "点重来再保护小鱼干");
  }
}

function drawBanner(title, subtitle) {
  ctx.fillStyle = "rgba(24,34,47,0.68)";
  ctx.fillRect(250, 188, 460, 132);
  ctx.fillStyle = "#fffdf8";
  ctx.textAlign = "center";
  ctx.font = "800 42px Microsoft YaHei, sans-serif";
  ctx.fillText(title, 480, 242);
  ctx.font = "700 22px Microsoft YaHei, sans-serif";
  ctx.fillText(subtitle, 480, 282);
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

window.addEventListener("keydown", (event) => {
  unlockAudio();
  keys.add(event.code);
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) {
    event.preventDefault();
  }
});

window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("pointerdown", unlockAudio, { once: true });
startBtn.addEventListener("click", startGame);
fireBtn.addEventListener("click", fire);
restartBtn.addEventListener("click", () => {
  unlockAudio();
  resetGame();
  startGame();
});

resetGame();
loop();
