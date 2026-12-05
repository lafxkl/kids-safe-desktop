const canvas = document.querySelector("#schoolGame");
const ctx = canvas.getContext("2d");
const tipText = document.querySelector("#tipText");
const keyText = document.querySelector("#keyText");
const braveText = document.querySelector("#braveText");
const timeText = document.querySelector("#timeText");
const startBtn = document.querySelector("#startBtn");
const restartBtn = document.querySelector("#restartBtn");

const tile = 36;
const keys = new Set();
const map = [
  "##########################",
  "#P....#......#.....K.....#",
  "#.##..#.####.#.#####.###.#",
  "#..#..#....#.#.....#...#.#",
  "##.#.####..#.#####.###.#.#",
  "#..#....#..#.....#.....#.#",
  "#.####..#.######.#######.#",
  "#....#..#......#....K....#",
  "####.#.########.#######..#",
  "#....#......#...#.....#..#",
  "#.#########.#.###.###.#.##",
  "#.....K.....#.....#...E..#",
  "##########################"
];

const player = { x: 0, y: 0, r: 13, brave: 3, invincible: 0 };
const start = { x: 0, y: 0 };
const keyItems = [];
const ghosts = [
  { x: 450, y: 90, r: 16, route: [[450, 90], [700, 90], [700, 210], [450, 210]], step: 0, speed: 1.5 },
  { x: 160, y: 300, r: 16, route: [[160, 300], [340, 300], [340, 420], [120, 420]], step: 0, speed: 1.35 },
  { x: 730, y: 375, r: 16, route: [[730, 375], [850, 375], [850, 190], [720, 190]], step: 0, speed: 1.65 }
];

let running = false;
let gameOver = false;
let escaped = false;
let collectedKeys = 0;
let elapsed = 0;
let lastTick = Date.now();
let message = "灯很暗，小心巡逻影子";
let messageTimer = 160;
let audioContext;
let audioReady = false;

function unlockAudio() {
  if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state === "suspended") audioContext.resume();
  audioReady = true;
}

function tone(freq, duration, type = "sine", volume = 0.055, delay = 0, end = freq) {
  if (!audioReady || !audioContext) return;
  const startTime = audioContext.currentTime + delay;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  osc.frequency.exponentialRampToValueAtTime(end, startTime + duration);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  osc.connect(gain);
  gain.connect(audioContext.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

function sound(name) {
  if (name === "key") {
    tone(720, 0.08, "triangle", 0.06, 0, 980);
    tone(980, 0.11, "triangle", 0.06, 0.1, 1280);
  }
  if (name === "caught") tone(130, 0.22, "sawtooth", 0.065, 0, 80);
  if (name === "escape") {
    tone(520, 0.09, "sine", 0.06);
    tone(700, 0.1, "sine", 0.06, 0.1);
    tone(1040, 0.2, "sine", 0.07, 0.25);
  }
}

function parseMap() {
  keyItems.length = 0;
  map.forEach((row, y) => {
    [...row].forEach((cell, x) => {
      if (cell === "P") {
        start.x = x * tile + tile / 2;
        start.y = y * tile + tile / 2;
      }
      if (cell === "K") {
        keyItems.push({ x: x * tile + tile / 2, y: y * tile + tile / 2, taken: false });
      }
    });
  });
}

function resetGame() {
  parseMap();
  player.x = start.x;
  player.y = start.y;
  player.brave = 3;
  player.invincible = 0;
  ghosts[0].x = 450;
  ghosts[0].y = 90;
  ghosts[0].step = 0;
  ghosts[1].x = 160;
  ghosts[1].y = 300;
  ghosts[1].step = 0;
  ghosts[2].x = 730;
  ghosts[2].y = 375;
  ghosts[2].step = 0;
  collectedKeys = 0;
  elapsed = 0;
  running = false;
  gameOver = false;
  escaped = false;
  lastTick = Date.now();
  message = "灯很暗，小心巡逻影子";
  messageTimer = 160;
  tipText.textContent = "找到 3 把钥匙，打开校门逃出去";
  updateHud();
}

function startGame() {
  unlockAudio();
  if (gameOver || escaped) resetGame();
  running = true;
  lastTick = Date.now();
  tipText.textContent = "WASD 或方向键移动";
}

function updateHud() {
  keyText.textContent = `钥匙 ${collectedKeys}/3`;
  braveText.textContent = `胆量 ${player.brave}`;
  timeText.textContent = `时间 ${Math.floor(elapsed)}`;
}

function cellAtPixel(x, y) {
  const col = Math.floor(x / tile);
  const row = Math.floor(y / tile);
  return map[row]?.[col] || "#";
}

function canMoveTo(x, y) {
  const points = [
    [x - player.r, y - player.r],
    [x + player.r, y - player.r],
    [x - player.r, y + player.r],
    [x + player.r, y + player.r]
  ];
  return points.every(([px, py]) => cellAtPixel(px, py) !== "#");
}

function circleHit(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const range = a.r + b.r;
  return dx * dx + dy * dy < range * range;
}

function hurtPlayer() {
  if (player.invincible > 0) return;
  player.brave -= 1;
  player.invincible = 120;
  player.x = start.x;
  player.y = start.y;
  message = "被影子发现了！";
  messageTimer = 90;
  sound("caught");
  if (player.brave <= 0) {
    running = false;
    gameOver = true;
    message = "胆量用完了，点重来";
    messageTimer = 9999;
    tipText.textContent = "胆量用完了，点重来";
  }
  updateHud();
}

function updateGhost(ghost) {
  const target = ghost.route[(ghost.step + 1) % ghost.route.length];
  const dx = target[0] - ghost.x;
  const dy = target[1] - ghost.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 3) {
    ghost.step = (ghost.step + 1) % ghost.route.length;
    return;
  }
  ghost.x += (dx / distance) * ghost.speed;
  ghost.y += (dy / distance) * ghost.speed;
}

function update() {
  if (!running || gameOver || escaped) return;

  const now = Date.now();
  elapsed += (now - lastTick) / 1000;
  lastTick = now;

  let nx = player.x;
  let ny = player.y;
  const speed = 3.2;
  if (keys.has("KeyW") || keys.has("ArrowUp")) ny -= speed;
  if (keys.has("KeyS") || keys.has("ArrowDown")) ny += speed;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) nx -= speed;
  if (keys.has("KeyD") || keys.has("ArrowRight")) nx += speed;
  if (canMoveTo(nx, player.y)) player.x = nx;
  if (canMoveTo(player.x, ny)) player.y = ny;

  keyItems.forEach((key) => {
    if (!key.taken && circleHit(player, { ...key, r: 14 })) {
      key.taken = true;
      collectedKeys += 1;
      message = `拿到钥匙 ${collectedKeys}/3`;
      messageTimer = 70;
      sound("key");
    }
  });

  ghosts.forEach((ghost) => {
    updateGhost(ghost);
    if (circleHit(player, ghost)) hurtPlayer();
  });

  if (cellAtPixel(player.x, player.y) === "E") {
    if (collectedKeys >= 3) {
      running = false;
      escaped = true;
      message = "逃出学校啦！";
      messageTimer = 9999;
      tipText.textContent = "猫咪成功逃出恐怖学校！";
      sound("escape");
    } else {
      message = "还差钥匙";
      messageTimer = 45;
    }
  }

  if (player.invincible > 0) player.invincible -= 1;
  if (messageTimer > 0) messageTimer -= 1;
  updateHud();
}

function drawMap() {
  ctx.fillStyle = "#0e1119";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  map.forEach((row, y) => {
    [...row].forEach((cell, x) => {
      const px = x * tile;
      const py = y * tile;
      if (cell === "#") {
        const wall = ctx.createLinearGradient(px, py, px + tile, py + tile);
        wall.addColorStop(0, "#3a3f52");
        wall.addColorStop(1, "#181b27");
        ctx.fillStyle = wall;
        ctx.fillRect(px, py, tile, tile);
        ctx.strokeStyle = "#4d556d";
        ctx.strokeRect(px, py, tile, tile);
      } else {
        ctx.fillStyle = "#1b1f2e";
        ctx.fillRect(px, py, tile, tile);
        ctx.strokeStyle = "rgba(255,255,255,0.035)";
        ctx.strokeRect(px, py, tile, tile);
      }
      if (cell === "E") {
        ctx.fillStyle = collectedKeys >= 3 ? "#66c98f" : "#5f4b35";
        ctx.fillRect(px + 6, py + 4, tile - 12, tile - 8);
        ctx.fillStyle = "#f6c445";
        ctx.beginPath();
        ctx.arc(px + tile - 12, py + tile / 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  });
}

function drawKey(key) {
  if (key.taken) return;
  ctx.save();
  ctx.translate(key.x, key.y);
  ctx.strokeStyle = "#f6c445";
  ctx.fillStyle = "#ffe38d";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(-6, 0, 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(1, 0);
  ctx.lineTo(16, 0);
  ctx.lineTo(16, 7);
  ctx.moveTo(9, 0);
  ctx.lineTo(9, 5);
  ctx.stroke();
  ctx.restore();
}

function drawCat() {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.globalAlpha = player.invincible > 0 && Math.floor(player.invincible / 8) % 2 === 0 ? 0.45 : 1;
  const body = ctx.createLinearGradient(-15, -16, 16, 18);
  body.addColorStop(0, "#ffbd7d");
  body.addColorStop(0.55, "#f28d55");
  body.addColorStop(1, "#b75c35");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-13, -4);
  ctx.lineTo(-8, -18);
  ctx.lineTo(-1, -7);
  ctx.lineTo(5, -7);
  ctx.lineTo(12, -18);
  ctx.lineTo(15, -3);
  ctx.quadraticCurveTo(18, 16, 0, 19);
  ctx.quadraticCurveTo(-18, 16, -13, -4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-6, 1, 2, 0, Math.PI * 2);
  ctx.arc(6, 1, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGhost(ghost) {
  ctx.save();
  ctx.translate(ghost.x, ghost.y);
  const body = ctx.createRadialGradient(-6, -6, 4, 0, 0, 26);
  body.addColorStop(0, "rgba(210,220,255,0.88)");
  body.addColorStop(1, "rgba(80,90,150,0.56)");
  ctx.fillStyle = body;
  ctx.strokeStyle = "rgba(220,230,255,0.75)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, -4, 16, Math.PI, 0);
  ctx.lineTo(16, 14);
  ctx.lineTo(8, 8);
  ctx.lineTo(0, 14);
  ctx.lineTo(-8, 8);
  ctx.lineTo(-16, 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#11141c";
  ctx.beginPath();
  ctx.arc(-5, -3, 2.5, 0, Math.PI * 2);
  ctx.arc(6, -3, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDarkness() {
  const gradient = ctx.createRadialGradient(player.x, player.y, 70, player.x, player.y, 240);
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(0.45, "rgba(0,0,0,0.28)");
  gradient.addColorStop(1, "rgba(0,0,0,0.76)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawMessage() {
  if (messageTimer <= 0) return;
  ctx.fillStyle = "rgba(12,14,22,0.82)";
  ctx.fillRect(310, 24, 340, 54);
  ctx.fillStyle = "#fff2d8";
  ctx.textAlign = "center";
  ctx.font = "800 24px Microsoft YaHei, sans-serif";
  ctx.fillText(message, 480, 58);
}

function drawIntro() {
  if (running || gameOver || escaped) return;
  ctx.fillStyle = "rgba(12,14,22,0.82)";
  ctx.fillRect(248, 182, 464, 128);
  ctx.fillStyle = "#fff2d8";
  ctx.textAlign = "center";
  ctx.font = "800 34px Microsoft YaHei, sans-serif";
  ctx.fillText("猫咪逃离恐怖学校", 480, 232);
  ctx.font = "700 21px Microsoft YaHei, sans-serif";
  ctx.fillText("找钥匙，躲影子，打开校门", 480, 274);
}

function draw() {
  drawMap();
  keyItems.forEach(drawKey);
  ghosts.forEach(drawGhost);
  drawCat();
  drawDarkness();
  drawMessage();
  drawIntro();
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
