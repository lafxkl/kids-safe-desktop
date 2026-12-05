const canvas = document.getElementById("table");
const ctx = canvas.getContext("2d");
const statusText = document.getElementById("statusText");
const turnText = document.getElementById("turnText");
const scoreText = document.getElementById("scoreText");
const ballText = document.getElementById("ballText");
const powerText = document.getElementById("powerText");
const shootBtn = document.getElementById("shootBtn");
const restartBtn = document.getElementById("restartBtn");

const W = canvas.width;
const H = canvas.height;
const ballRadius = 12;
const friction = 0.986;
const minSpeed = 4;
const totalObjectBalls = 10;
const keys = new Set();

const text = {
  ready: "\u8f6e\u5230 {player}\uff0c\u62d6\u52a8\u7784\u51c6\u7ebf\uff0c\u677e\u624b\u51fa\u6746\u3002",
  moving: "\u7b49\u7403\u505c\u7a33\u540e\u518d\u51fa\u4e00\u6746\u3002",
  pocket: "{player} \u8fdb\u7403\u5f97\u5206\uff0c\u7ee7\u7eed\u51fa\u6746\u3002",
  miss: "\u6ca1\u6709\u8fdb\u7403\uff0c\u6362 {player} \u51fa\u6746\u3002",
  foul: "\u767d\u7403\u8fdb\u888b\uff0c\u6362 {player} \u51fa\u6746\u3002",
  win: "\u6bd4\u8d5b\u7ed3\u675f\uff0c{winner}\u83b7\u80dc\u3002",
  draw: "\u6bd4\u8d5b\u7ed3\u675f\uff0c\u5e73\u5c40\u3002",
  turn: " \u51fa\u6746",
  score: "1P ",
  scoreMid: " : ",
  scoreEnd: " 2P",
  balls: "\u5269\u4f59 ",
  power: "\u529b\u5ea6 "
};

const rail = {
  left: 108,
  right: 852,
  top: 92,
  bottom: 448
};

const pockets = [
  { x: rail.left, y: rail.top, r: 27 },
  { x: (rail.left + rail.right) / 2, y: rail.top - 4, r: 25 },
  { x: rail.right, y: rail.top, r: 27 },
  { x: rail.left, y: rail.bottom, r: 27 },
  { x: (rail.left + rail.right) / 2, y: rail.bottom + 4, r: 25 },
  { x: rail.right, y: rail.bottom, r: 27 }
];

const colors = [
  "#f6cf44",
  "#4a8bd9",
  "#d84e40",
  "#6e55b7",
  "#ee8f39",
  "#43a86f",
  "#9c3d3d",
  "#25282c",
  "#f1d3a2",
  "#71c7c2"
];

const state = {
  balls: [],
  aimAngle: -0.12,
  aimPower: 0.45,
  dragging: false,
  pointer: { x: 0, y: 0 },
  currentPlayer: 0,
  playerScores: [0, 0],
  turnPocketed: 0,
  pocketed: 0,
  cuePocketed: false,
  phase: "ready",
  lastTime: 0,
  messageTimer: 0
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function makeBall(id, x, y, color, label, isCue = false) {
  return {
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    color,
    label,
    isCue,
    pocketed: false,
    spin: 0
  };
}

function rackBalls() {
  const startX = 626;
  const startY = (rail.top + rail.bottom) / 2;
  const gap = ballRadius * 2 + 2;
  const balls = [];
  let index = 0;

  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row <= col; row += 1) {
      if (index >= totalObjectBalls) {
        break;
      }
      const x = startX + col * gap * 0.9;
      const y = startY + (row - col / 2) * gap;
      balls.push(makeBall(index + 1, x, y, colors[index], String(index + 1)));
      index += 1;
    }
  }

  return balls;
}

function restartGame() {
  state.balls = [
    makeBall(0, 286, (rail.top + rail.bottom) / 2, "#f8f3e7", "", true),
    ...rackBalls()
  ];
  state.aimAngle = -0.12;
  state.aimPower = 0.45;
  state.dragging = false;
  state.currentPlayer = 0;
  state.playerScores = [0, 0];
  state.turnPocketed = 0;
  state.pocketed = 0;
  state.cuePocketed = false;
  state.phase = "ready";
  state.messageTimer = 0;
  statusText.textContent = readyMessage();
  updateHud();
}

function cueBall() {
  return state.balls.find((ball) => ball.isCue);
}

function activeBalls() {
  return state.balls.filter((ball) => !ball.pocketed);
}

function movingBalls() {
  return activeBalls().filter((ball) => Math.hypot(ball.vx, ball.vy) > minSpeed);
}

function updateHud() {
  turnText.textContent = `${playerName(state.currentPlayer)}${text.turn}`;
  scoreText.textContent = `${text.score}${state.playerScores[0]}${text.scoreMid}${state.playerScores[1]}${text.scoreEnd}`;
  ballText.textContent = `${text.balls}${totalObjectBalls - state.pocketed}`;
  powerText.textContent = `${text.power}${Math.round(state.aimPower * 100)}%`;
}

function playerName(index = state.currentPlayer) {
  return index === 0 ? "1P" : "2P";
}

function readyMessage() {
  return text.ready.replace("{player}", playerName());
}

function switchPlayer() {
  state.currentPlayer = state.currentPlayer === 0 ? 1 : 0;
}

function isReadyToShoot() {
  const cue = cueBall();
  return state.phase === "ready" && cue && !cue.pocketed && movingBalls().length === 0;
}

function placeCueBall() {
  const cue = cueBall();
  cue.x = 286;
  cue.y = (rail.top + rail.bottom) / 2;
  cue.vx = 0;
  cue.vy = 0;
  cue.pocketed = false;
  state.cuePocketed = false;

  let attempts = 0;
  while (attempts < 40) {
    const overlap = state.balls.some((ball) => {
      if (ball === cue || ball.pocketed) {
        return false;
      }
      return Math.hypot(ball.x - cue.x, ball.y - cue.y) < ballRadius * 2.4;
    });
    if (!overlap) {
      break;
    }
    cue.y += attempts % 2 === 0 ? 28 : -42;
    cue.y = clamp(cue.y, rail.top + ballRadius + 8, rail.bottom - ballRadius - 8);
    attempts += 1;
  }
}

function shoot() {
  if (state.phase === "ended") {
    restartGame();
    return;
  }
  if (!isReadyToShoot()) {
    return;
  }
  const cue = cueBall();
  const speed = 420 + state.aimPower * 820;
  cue.vx = Math.cos(state.aimAngle) * speed;
  cue.vy = Math.sin(state.aimAngle) * speed;
  state.turnPocketed = 0;
  state.phase = "moving";
  state.dragging = false;
  statusText.textContent = text.moving;
  updateHud();
}

function allObjectBallsPocketed() {
  return state.balls.every((ball) => ball.isCue || ball.pocketed);
}

function winnerMessage() {
  if (state.playerScores[0] === state.playerScores[1]) {
    return text.draw;
  }
  const winner = state.playerScores[0] > state.playerScores[1] ? "1P" : "2P";
  return text.win.replace("{winner}", winner);
}

function finishTurn() {
  if (state.phase !== "moving") {
    return;
  }
  if (allObjectBallsPocketed()) {
    state.phase = "ended";
    statusText.textContent = winnerMessage();
    updateHud();
    return;
  }
  if (state.cuePocketed) {
    switchPlayer();
    placeCueBall();
    statusText.textContent = text.foul.replace("{player}", playerName());
  } else if (state.turnPocketed > 0) {
    statusText.textContent = readyMessage();
  } else {
    switchPlayer();
    statusText.textContent = text.miss.replace("{player}", playerName());
  }
  state.phase = "ready";
  updateHud();
}

function pocketBall(ball) {
  ball.pocketed = true;
  ball.vx = 0;
  ball.vy = 0;
  if (ball.isCue) {
    state.cuePocketed = true;
    return;
  }
  state.pocketed += 1;
  state.turnPocketed += 1;
  state.playerScores[state.currentPlayer] += 1;
  statusText.textContent = allObjectBallsPocketed() ? winnerMessage() : text.pocket.replace("{player}", playerName());
}

function updateBall(ball, dt) {
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.vx *= friction;
  ball.vy *= friction;
  ball.spin += Math.hypot(ball.vx, ball.vy) * dt * 0.08;

  if (Math.hypot(ball.vx, ball.vy) < minSpeed) {
    ball.vx = 0;
    ball.vy = 0;
  }

  for (const pocket of pockets) {
    if (Math.hypot(ball.x - pocket.x, ball.y - pocket.y) < pocket.r) {
      pocketBall(ball);
      return;
    }
  }

  const nearPocketX = pockets.some((pocket) => Math.abs(ball.x - pocket.x) < pocket.r + 4 && Math.abs(ball.y - pocket.y) < pocket.r + 6);
  if (!nearPocketX) {
    if (ball.x - ballRadius < rail.left) {
      ball.x = rail.left + ballRadius;
      ball.vx = Math.abs(ball.vx) * 0.82;
    } else if (ball.x + ballRadius > rail.right) {
      ball.x = rail.right - ballRadius;
      ball.vx = -Math.abs(ball.vx) * 0.82;
    }
  }

  const nearPocketY = pockets.some((pocket) => Math.abs(ball.y - pocket.y) < pocket.r + 4 && Math.abs(ball.x - pocket.x) < pocket.r + 6);
  if (!nearPocketY) {
    if (ball.y - ballRadius < rail.top) {
      ball.y = rail.top + ballRadius;
      ball.vy = Math.abs(ball.vy) * 0.82;
    } else if (ball.y + ballRadius > rail.bottom) {
      ball.y = rail.bottom - ballRadius;
      ball.vy = -Math.abs(ball.vy) * 0.82;
    }
  }
}

function resolveCollisions() {
  const balls = activeBalls();
  for (let i = 0; i < balls.length; i += 1) {
    for (let j = i + 1; j < balls.length; j += 1) {
      const a = balls[i];
      const b = balls[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const minDist = ballRadius * 2;
      if (dist >= minDist) {
        continue;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      const tx = -ny;
      const ty = nx;
      const dpTanA = a.vx * tx + a.vy * ty;
      const dpTanB = b.vx * tx + b.vy * ty;
      const dpNormA = a.vx * nx + a.vy * ny;
      const dpNormB = b.vx * nx + b.vy * ny;

      a.vx = tx * dpTanA + nx * dpNormB * 0.96;
      a.vy = ty * dpTanA + ny * dpNormB * 0.96;
      b.vx = tx * dpTanB + nx * dpNormA * 0.96;
      b.vy = ty * dpTanB + ny * dpNormA * 0.96;
    }
  }
}

function updateAim(dt) {
  if (!isReadyToShoot()) {
    return;
  }
  if (keys.has("ArrowLeft") || keys.has("KeyA")) {
    state.aimAngle -= 1.8 * dt;
  }
  if (keys.has("ArrowRight") || keys.has("KeyD")) {
    state.aimAngle += 1.8 * dt;
  }
  if (keys.has("ArrowUp") || keys.has("KeyW")) {
    state.aimPower += 0.75 * dt;
  }
  if (keys.has("ArrowDown") || keys.has("KeyS")) {
    state.aimPower -= 0.75 * dt;
  }
  state.aimPower = clamp(state.aimPower, 0.18, 1);
}

function step(dt) {
  updateAim(dt);
  activeBalls().forEach((ball) => updateBall(ball, dt));
  for (let i = 0; i < 3; i += 1) {
    resolveCollisions();
  }
  if (state.phase === "moving" && movingBalls().length === 0) {
    finishTurn();
  }
  updateHud();
}

function drawTable() {
  const wood = ctx.createLinearGradient(62, 52, 898, 488);
  wood.addColorStop(0, "#c58946");
  wood.addColorStop(0.5, "#8c582d");
  wood.addColorStop(1, "#d09a54");
  ctx.fillStyle = wood;
  roundRect(56, 44, 848, 452, 36);
  ctx.fill();

  ctx.fillStyle = "#e0b25d";
  roundRect(84, 72, 792, 396, 26);
  ctx.fill();

  const cloth = ctx.createLinearGradient(rail.left, rail.top, rail.right, rail.bottom);
  cloth.addColorStop(0, "#2d8d82");
  cloth.addColorStop(1, "#15554f");
  ctx.fillStyle = cloth;
  roundRect(rail.left - 18, rail.top - 18, rail.right - rail.left + 36, rail.bottom - rail.top + 36, 22);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo((rail.left + rail.right) / 2, rail.top + 20);
  ctx.lineTo((rail.left + rail.right) / 2, rail.bottom - 20);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
  ctx.beginPath();
  ctx.arc(286, (rail.top + rail.bottom) / 2, 74, Math.PI / 2, Math.PI * 1.5);
  ctx.stroke();

  pockets.forEach((pocket) => {
    ctx.fillStyle = "#10171b";
    ctx.beginPath();
    ctx.arc(pocket.x, pocket.y, pocket.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
    ctx.lineWidth = 3;
    ctx.stroke();
  });
}

function roundRect(x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawAim() {
  if (!isReadyToShoot()) {
    return;
  }
  const cue = cueBall();
  const lineLength = 132 + state.aimPower * 120;
  const guideX = cue.x + Math.cos(state.aimAngle) * lineLength;
  const guideY = cue.y + Math.sin(state.aimAngle) * lineLength;
  const backX = cue.x - Math.cos(state.aimAngle) * (58 + state.aimPower * 48);
  const backY = cue.y - Math.sin(state.aimAngle) * (58 + state.aimPower * 48);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(cue.x, cue.y);
  ctx.lineTo(guideX, guideY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = "#6d3e1f";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(backX, backY);
  ctx.lineTo(cue.x - Math.cos(state.aimAngle) * 18, cue.y - Math.sin(state.aimAngle) * 18);
  ctx.stroke();

  ctx.strokeStyle = "#f1d08b";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(backX, backY);
  ctx.lineTo(cue.x - Math.cos(state.aimAngle) * 20, cue.y - Math.sin(state.aimAngle) * 20);
  ctx.stroke();

  ctx.fillStyle = "#fff5ce";
  ctx.fillRect(76, H - 64, 190, 18);
  ctx.fillStyle = state.aimPower > 0.74 ? "#e17a42" : "#8ed08f";
  ctx.fillRect(76, H - 64, 190 * state.aimPower, 18);
  ctx.strokeStyle = "#263940";
  ctx.lineWidth = 3;
  ctx.strokeRect(76, H - 64, 190, 18);
}

function drawBall(ball) {
  if (ball.pocketed) {
    return;
  }

  ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
  ctx.beginPath();
  ctx.ellipse(ball.x + 5, ball.y + 7, ballRadius + 4, ballRadius * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  const shine = ctx.createRadialGradient(ball.x - 5, ball.y - 5, 2, ball.x, ball.y, ballRadius + 2);
  shine.addColorStop(0, "#ffffff");
  shine.addColorStop(0.32, ball.isCue ? "#f8f3e7" : ball.color);
  shine.addColorStop(1, ball.isCue ? "#d8d0c2" : "#1d2529");
  ctx.fillStyle = shine;
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ballRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();

  if (!ball.isCue) {
    ctx.fillStyle = "#fff8e9";
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, 6.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#19242a";
    ctx.font = "900 9px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(ball.label, ball.x, ball.y + 0.4);
  }
}

function drawMessage() {
  if (state.phase !== "ended") {
    return;
  }
  const message = state.playerScores[0] === state.playerScores[1] ?
    `\u5e73\u5c40 ${state.playerScores[0]}:${state.playerScores[1]}` :
    `${state.playerScores[0] > state.playerScores[1] ? "1P" : "2P"} \u83b7\u80dc ${state.playerScores[0]}:${state.playerScores[1]}`;
  ctx.font = "900 34px Microsoft YaHei, sans-serif";
  const boxWidth = clamp(ctx.measureText(message).width + 62, 300, W - 80);
  ctx.fillStyle = "rgba(23, 36, 42, 0.78)";
  roundRect(W / 2 - boxWidth / 2, H / 2 - 48, boxWidth, 96, 8);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(message, W / 2, H / 2);
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  drawTable();
  drawAim();
  state.balls.forEach(drawBall);
  drawMessage();
}

function frame(now) {
  const dt = Math.min(0.026, (now - state.lastTime) / 1000 || 0);
  state.lastTime = now;
  step(dt);
  draw();
  requestAnimationFrame(frame);
}

function pointerToTable(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * W,
    y: ((event.clientY - rect.top) / rect.height) * H
  };
}

function updateAimFromPoint(point) {
  const cue = cueBall();
  const dx = cue.x - point.x;
  const dy = cue.y - point.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 8) {
    return;
  }
  state.aimAngle = Math.atan2(dy, dx);
  state.aimPower = clamp(distance / 230, 0.18, 1);
}

function setButtonState(action, isDown) {
  const btn = document.querySelector(`[data-action="${action}"]`);
  if (btn) {
    btn.classList.toggle("is-down", isDown);
  }
}

function bindHoldButton(btn) {
  const action = btn.dataset.action;
  const codeMap = {
    left: "ArrowLeft",
    right: "ArrowRight",
    up: "ArrowUp",
    down: "ArrowDown"
  };
  const code = codeMap[action];
  const press = (event) => {
    event.preventDefault();
    keys.add(code);
    setButtonState(action, true);
  };
  const release = (event) => {
    event.preventDefault();
    keys.delete(code);
    setButtonState(action, false);
  };
  btn.addEventListener("pointerdown", press);
  btn.addEventListener("pointerup", release);
  btn.addEventListener("pointerleave", release);
  btn.addEventListener("pointercancel", release);
}

document.addEventListener("keydown", (event) => {
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(event.code)) {
    event.preventDefault();
  }
  if (event.code === "Space") {
    shoot();
    return;
  }
  if (event.code === "KeyR") {
    restartGame();
    return;
  }
  keys.add(event.code);
});

document.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

canvas.addEventListener("pointerdown", (event) => {
  if (!isReadyToShoot()) {
    return;
  }
  canvas.setPointerCapture(event.pointerId);
  state.dragging = true;
  state.pointer = pointerToTable(event);
  updateAimFromPoint(state.pointer);
});

canvas.addEventListener("pointermove", (event) => {
  if (!state.dragging || !isReadyToShoot()) {
    return;
  }
  state.pointer = pointerToTable(event);
  updateAimFromPoint(state.pointer);
});

canvas.addEventListener("pointerup", (event) => {
  if (!state.dragging || !isReadyToShoot()) {
    return;
  }
  state.pointer = pointerToTable(event);
  updateAimFromPoint(state.pointer);
  shoot();
});

canvas.addEventListener("pointercancel", () => {
  state.dragging = false;
});

document.querySelectorAll(".control-btn").forEach(bindHoldButton);
shootBtn.addEventListener("click", shoot);
restartBtn.addEventListener("click", restartGame);

restartGame();
requestAnimationFrame(frame);
