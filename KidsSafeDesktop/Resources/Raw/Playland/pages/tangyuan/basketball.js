const canvas = document.getElementById("court");
const ctx = canvas.getContext("2d");
const statusText = document.getElementById("statusText");
const scoreText = document.getElementById("scoreText");
const timeText = document.getElementById("timeText");
const streakText = document.getElementById("streakText");
const shootBtn = document.getElementById("shootBtn");
const restartBtn = document.getElementById("restartBtn");

const W = canvas.width;
const H = canvas.height;
const gravity = 720;
const keys = new Set();

const text = {
  ready: "\u62d6\u52a8\u7784\u51c6\u7ebf\uff0c\u677e\u624b\u6216\u6309\u7a7a\u683c\u6295\u7bee\u3002",
  flying: "\u7403\u51fa\u624b\u4e86\u3002",
  made: "\u547d\u4e2d\uff01\u8fde\u8fdb\u4f1a\u52a0\u5206\u3002",
  miss: "\u6ca1\u8fdb\uff0c\u8c03\u4e00\u4e0b\u529b\u91cf\u548c\u89d2\u5ea6\u3002",
  ended: "\u65f6\u95f4\u5230\uff0c\u70b9\u91cd\u5f00\u518d\u6765\u4e00\u5c40\u3002",
  score: "\u5f97\u5206 ",
  time: "\u65f6\u95f4 ",
  streak: "\u8fde\u8fdb "
};

const state = {
  phase: "ready",
  score: 0,
  streak: 0,
  secondsLeft: 60,
  hasStarted: false,
  lastTime: 0,
  timerCarry: 0,
  aim: {
    x: 226,
    y: 392,
    angle: -0.82,
    power: 790,
    charging: false,
    chargeDir: 1
  },
  ball: {
    x: 226,
    y: 392,
    radius: 17,
    vx: 0,
    vy: 0,
    spin: 0
  },
  hoop: {
    x: 742,
    y: 188,
    rimWidth: 86,
    rimHeight: 12,
    backboardX: 790,
    backboardY: 104,
    backboardW: 18,
    backboardH: 112
  },
  feedback: []
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function resetBall() {
  state.phase = state.secondsLeft <= 0 ? "ended" : "ready";
  state.ball.x = state.aim.x;
  state.ball.y = state.aim.y;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.spin = 0;
  state.aim.charging = false;
  statusText.textContent = state.phase === "ended" ? text.ended : text.ready;
  updateHud();
}

function restartGame() {
  state.phase = "ready";
  state.score = 0;
  state.streak = 0;
  state.secondsLeft = 60;
  state.hasStarted = false;
  state.timerCarry = 0;
  state.aim.angle = -0.82;
  state.aim.power = 790;
  state.feedback = [];
  resetBall();
}

function updateHud() {
  scoreText.textContent = `${text.score}${state.score}`;
  timeText.textContent = `${text.time}${Math.ceil(state.secondsLeft)}`;
  streakText.textContent = `${text.streak}${state.streak}`;
}

function addFeedback(label, x, y, color = "#ffffff") {
  state.feedback.push({ label, x, y, age: 0, color });
}

function shoot() {
  if (state.phase === "ended") {
    restartGame();
    return;
  }
  if (state.phase !== "ready") {
    return;
  }
  const angle = state.aim.angle;
  const power = state.aim.power;
  state.hasStarted = true;
  state.ball.x = state.aim.x;
  state.ball.y = state.aim.y;
  state.ball.vx = Math.cos(angle) * power;
  state.ball.vy = Math.sin(angle) * power;
  state.ball.spin = 0.22;
  state.phase = "flying";
  state.aim.charging = false;
  statusText.textContent = text.flying;
}

function finishShot(made) {
  if (made) {
    state.streak += 1;
    const points = state.streak >= 3 ? 3 : 2;
    state.score += points;
    statusText.textContent = text.made;
    addFeedback(`+${points}`, state.hoop.x, state.hoop.y - 52, "#fff4b8");
  } else {
    state.streak = 0;
    statusText.textContent = text.miss;
    addFeedback("\u5dee\u4e00\u70b9", state.ball.x, clamp(state.ball.y, 80, H - 80), "#ffe1d2");
  }

  setTimeout(() => {
    if (state.phase === "settling") {
      resetBall();
    }
  }, 620);
  state.phase = "settling";
  updateHud();
}

function updateTimer(dt) {
  if (state.phase === "ended" || !state.hasStarted) {
    return;
  }
  state.timerCarry += dt;
  state.secondsLeft = Math.max(0, state.secondsLeft - dt);
  if (state.secondsLeft <= 0 && state.phase === "ready") {
    state.phase = "ended";
    statusText.textContent = text.ended;
  }
}

function updateAim(dt) {
  if (state.phase !== "ready") {
    return;
  }

  if (keys.has("ArrowLeft") || keys.has("KeyA")) {
    state.aim.angle -= 1.45 * dt;
  }
  if (keys.has("ArrowRight") || keys.has("KeyD")) {
    state.aim.angle += 1.45 * dt;
  }
  if (keys.has("ArrowUp") || keys.has("KeyW")) {
    state.aim.power += 260 * dt;
  }
  if (keys.has("ArrowDown") || keys.has("KeyS")) {
    state.aim.power -= 260 * dt;
  }

  if (state.aim.charging) {
    state.aim.power += state.aim.chargeDir * 420 * dt;
    if (state.aim.power >= 820 || state.aim.power <= 470) {
      state.aim.chargeDir *= -1;
    }
  }

  state.aim.angle = clamp(state.aim.angle, -1.32, -0.55);
  state.aim.power = clamp(state.aim.power, 450, 840);
  state.ball.x = state.aim.x;
  state.ball.y = state.aim.y;
}

function updateBall(dt) {
  if (state.phase !== "flying") {
    return;
  }

  const ball = state.ball;
  const prevX = ball.x;
  const prevY = ball.y;

  ball.vy += gravity * dt;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.spin += dt * 8;

  const board = state.hoop;
  const hitsBoard = ball.x + ball.radius > board.backboardX &&
    prevX + ball.radius <= board.backboardX &&
    ball.y > board.backboardY &&
    ball.y < board.backboardY + board.backboardH;

  if (hitsBoard) {
    ball.x = board.backboardX - ball.radius;
    ball.vx *= -0.62;
    ball.vy *= 0.9;
  }

  const rimLeft = board.x - board.rimWidth / 2;
  const rimRight = board.x + board.rimWidth / 2;
  const rimY = board.y;
  const crossedRimDown = prevY < rimY && ball.y >= rimY && ball.vy > 0;
  if (crossedRimDown && ball.x > rimLeft + 12 && ball.x < rimRight - 12) {
    finishShot(true);
    return;
  }

  const rimHit = Math.abs(ball.y - rimY) < ball.radius + 6 &&
    (Math.abs(ball.x - rimLeft) < ball.radius || Math.abs(ball.x - rimRight) < ball.radius);
  if (rimHit) {
    ball.vx *= -0.45;
    ball.vy *= -0.35;
  }

  if (ball.y + ball.radius > H - 35) {
    ball.y = H - 35 - ball.radius;
    ball.vy *= -0.42;
    ball.vx *= 0.72;
    if (Math.abs(ball.vy) < 120) {
      finishShot(false);
    }
  } else if (ball.x < -80 || ball.x > W + 80 || ball.y < -140 || ball.y > H + 80) {
    finishShot(false);
  }
}

function updateFeedback(dt) {
  state.feedback.forEach((item) => {
    item.age += dt;
    item.y -= 26 * dt;
  });
  state.feedback = state.feedback.filter((item) => item.age < 1.05);
}

function step(dt) {
  updateTimer(dt);
  updateAim(dt);
  updateBall(dt);
  updateFeedback(dt);
  updateHud();
}

function drawCourt() {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#b9dde8");
  sky.addColorStop(0.55, "#f2cf94");
  sky.addColorStop(1, "#c87e45");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#d18a4a";
  ctx.fillRect(0, H - 170, W, 170);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.82)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(742, H - 170, 138, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(642, H - 170, 200, 132);
  ctx.beginPath();
  ctx.arc(272, H - 50, 94, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();

  ctx.fillStyle = "rgba(77, 88, 95, 0.16)";
  ctx.fillRect(0, H - 35, W, 35);
}

function drawHoop() {
  const hoop = state.hoop;
  ctx.fillStyle = "#f7fbff";
  ctx.fillRect(hoop.backboardX, hoop.backboardY, hoop.backboardW, hoop.backboardH);
  ctx.strokeStyle = "#2d3b43";
  ctx.lineWidth = 4;
  ctx.strokeRect(hoop.backboardX, hoop.backboardY, hoop.backboardW, hoop.backboardH);

  ctx.strokeStyle = "#2d3b43";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(hoop.backboardX, hoop.backboardY + 72);
  ctx.lineTo(hoop.x + hoop.rimWidth / 2, hoop.y);
  ctx.stroke();

  ctx.strokeStyle = "#e95f37";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.ellipse(hoop.x, hoop.y, hoop.rimWidth / 2, hoop.rimHeight, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
  ctx.lineWidth = 2;
  for (let i = -3; i <= 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(hoop.x + i * 12, hoop.y + 8);
    ctx.quadraticCurveTo(hoop.x + i * 8, hoop.y + 42, hoop.x + i * 5, hoop.y + 72);
    ctx.stroke();
  }
}

function drawPlayer() {
  ctx.fillStyle = "#2d3b43";
  ctx.beginPath();
  ctx.arc(188, 350, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#4f8ec4";
  ctx.fillRect(164, 374, 48, 76);
  ctx.fillStyle = "#263238";
  ctx.fillRect(166, 448, 15, 56);
  ctx.fillRect(195, 448, 15, 56);
  ctx.strokeStyle = "#263238";
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(172, 392);
  ctx.lineTo(state.aim.x - 18, state.aim.y - 6);
  ctx.moveTo(208, 392);
  ctx.lineTo(state.aim.x - 4, state.aim.y + 8);
  ctx.stroke();
}

function drawAim() {
  if (state.phase !== "ready") {
    return;
  }

  const aim = state.aim;
  const powerRatio = (aim.power - 450) / (840 - 450);
  const lineLength = 88 + powerRatio * 90;
  const endX = aim.x + Math.cos(aim.angle) * lineLength;
  const endY = aim.y + Math.sin(aim.angle) * lineLength;

  ctx.strokeStyle = "#1f2428";
  ctx.lineWidth = 4;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(aim.x, aim.y);
  ctx.lineTo(endX, endY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#fff4d7";
  ctx.fillRect(72, H - 86, 190, 18);
  ctx.fillStyle = powerRatio > 0.72 ? "#ef7d32" : "#9bd279";
  ctx.fillRect(72, H - 86, 190 * powerRatio, 18);
  ctx.strokeStyle = "#2d3b43";
  ctx.lineWidth = 3;
  ctx.strokeRect(72, H - 86, 190, 18);

  ctx.fillStyle = "#2d3b43";
  ctx.font = "900 18px Microsoft YaHei, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText("\u529b\u91cf", 72, H - 94);
}

function drawBall() {
  const ball = state.ball;
  ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
  ctx.beginPath();
  ctx.ellipse(ball.x + 7, ball.y + 9, ball.radius + 4, ball.radius * 0.78, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(ball.x, ball.y);
  ctx.rotate(ball.spin);
  ctx.fillStyle = "#ef7d32";
  ctx.beginPath();
  ctx.arc(0, 0, ball.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#8f3f1b";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, ball.radius - 3, 0, Math.PI * 2);
  ctx.moveTo(-ball.radius, 0);
  ctx.lineTo(ball.radius, 0);
  ctx.moveTo(0, -ball.radius);
  ctx.lineTo(0, ball.radius);
  ctx.arc(-ball.radius * 0.72, 0, ball.radius * 0.72, -Math.PI / 2, Math.PI / 2);
  ctx.arc(ball.radius * 0.72, 0, ball.radius * 0.72, Math.PI / 2, Math.PI * 1.5);
  ctx.stroke();
  ctx.restore();
}

function drawFeedback() {
  state.feedback.forEach((item) => {
    ctx.globalAlpha = 1 - item.age / 1.05;
    ctx.fillStyle = item.color;
    ctx.font = "900 30px Microsoft YaHei, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(item.label, item.x, item.y);
    ctx.globalAlpha = 1;
  });
}

function drawCenterMessage() {
  if (state.phase !== "ended") {
    return;
  }
  const message = `${text.ended} \u6700\u7ec8\u5f97\u5206 ${state.score}`;
  ctx.font = "900 27px Microsoft YaHei, sans-serif";
  const boxWidth = clamp(ctx.measureText(message).width + 52, 360, W - 80);
  ctx.fillStyle = "rgba(31, 36, 40, 0.74)";
  ctx.fillRect(W / 2 - boxWidth / 2, H / 2 - 42, boxWidth, 84);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(message, W / 2, H / 2);
}

function draw() {
  drawCourt();
  drawHoop();
  drawPlayer();
  drawAim();
  drawBall();
  drawFeedback();
  drawCenterMessage();
}

function frame(now) {
  const dt = Math.min(0.032, (now - state.lastTime) / 1000 || 0);
  state.lastTime = now;
  step(dt);
  draw();
  requestAnimationFrame(frame);
}

function setButtonState(action, isDown) {
  const btn = document.querySelector(`[data-action="${action}"]`);
  if (btn) {
    btn.classList.toggle("is-down", isDown);
  }
}

function bindHoldButton(btn) {
  const action = btn.dataset.action;
  const code = action === "left" ? "ArrowLeft" : "ArrowRight";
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

function setAimFromPointer(event) {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * W;
  const y = ((event.clientY - rect.top) / rect.height) * H;
  const dx = x - state.aim.x;
  const dy = y - state.aim.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 24) {
    return;
  }
  state.aim.angle = clamp(Math.atan2(dy, dx), -1.32, -0.55);
  state.aim.power = clamp(distance * 4.1, 450, 840);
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
  if (state.phase !== "ready") {
    return;
  }
  canvas.setPointerCapture(event.pointerId);
  setAimFromPointer(event);
  state.aim.charging = true;
});

canvas.addEventListener("pointermove", (event) => {
  if (state.phase === "ready" && event.buttons > 0) {
    setAimFromPointer(event);
  }
});

canvas.addEventListener("pointerup", (event) => {
  if (state.phase !== "ready") {
    return;
  }
  setAimFromPointer(event);
  shoot();
});

document.querySelectorAll(".control-btn").forEach(bindHoldButton);
shootBtn.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  state.aim.charging = true;
});
shootBtn.addEventListener("pointerup", (event) => {
  event.preventDefault();
  shoot();
});
shootBtn.addEventListener("pointerleave", () => {
  state.aim.charging = false;
});
restartBtn.addEventListener("click", restartGame);

restartGame();
requestAnimationFrame(frame);
