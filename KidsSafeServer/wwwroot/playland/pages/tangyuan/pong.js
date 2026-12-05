const canvas = document.getElementById("table");
const ctx = canvas.getContext("2d");
const statusText = document.getElementById("statusText");
const scoreText = document.getElementById("scoreText");
const rallyText = document.getElementById("rallyText");
const speedText = document.getElementById("speedText");
const serveBtn = document.getElementById("serveBtn");
const pauseBtn = document.getElementById("pauseBtn");
const restartBtn = document.getElementById("restartBtn");

const W = canvas.width;
const H = canvas.height;
const keys = new Set();
const winScore = 11;

const text = {
  ready: "\u6309\u7a7a\u683c\u6216\u53d1\u7403\u5f00\u59cb\uff0c\u4e0a\u4e0b\u79fb\u52a8\u7403\u62cd\u3002",
  play: "\u63a5\u4f4f\u6765\u7403\uff0c\u7528\u7403\u62cd\u8fb9\u7f18\u53ef\u4ee5\u6539\u53d8\u89d2\u5ea6\u3002",
  pointYou: "\u5bf9\u624b\u6ca1\u63a5\u5230\uff0c\u4f60\u5f97\u5206\u3002",
  pointAi: "\u6ca1\u63a5\u5230\u7403\uff0c\u5bf9\u624b\u5f97\u5206\u3002",
  paused: "\u5df2\u6682\u505c\uff0c\u518d\u70b9\u4e00\u6b21\u7ee7\u7eed\u3002",
  win: "\u4f60\u5148\u5230 11 \u5206\uff0c\u6bd4\u8d5b\u80dc\u5229\u3002",
  lose: "\u5bf9\u624b\u5148\u5230 11 \u5206\uff0c\u70b9\u91cd\u5f00\u518d\u6765\u3002",
  serve: "\u53d1\u7403",
  pause: "\u6682\u505c",
  resume: "\u7ee7\u7eed",
  rally: "\u56de\u5408 ",
  speed: "\u7403\u901f "
};

const state = {
  phase: "ready",
  score: { player: 0, ai: 0 },
  rally: 0,
  lastTime: 0,
  ballSpeedBase: 430,
  paddle: {
    x: 34,
    y: H / 2 - 56,
    width: 18,
    height: 112,
    speed: 520
  },
  ai: {
    x: W - 52,
    y: H / 2 - 56,
    width: 18,
    height: 112,
    speed: 380
  },
  ball: {
    x: W / 2,
    y: H / 2,
    radius: 11,
    vx: 0,
    vy: 0
  }
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function resetBall(direction = 1) {
  state.phase = "ready";
  state.rally = 0;
  state.ball.x = W / 2;
  state.ball.y = H / 2;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ai.y = H / 2 - state.ai.height / 2;
  state.serveDirection = direction;
  serveBtn.textContent = text.serve;
  pauseBtn.textContent = text.pause;
  updateHud();
}

function restartGame() {
  state.score.player = 0;
  state.score.ai = 0;
  state.ballSpeedBase = 430;
  state.paddle.y = H / 2 - state.paddle.height / 2;
  statusText.textContent = text.ready;
  resetBall(1);
}

function serve() {
  if (state.phase === "ended") {
    restartGame();
    return;
  }
  if (state.phase === "paused") {
    togglePause();
    return;
  }
  if (state.phase === "playing") {
    return;
  }
  const direction = state.serveDirection || (Math.random() > 0.5 ? 1 : -1);
  const angle = (Math.random() * 0.55 - 0.275) * Math.PI;
  const speed = state.ballSpeedBase;
  state.ball.vx = Math.cos(angle) * speed * direction;
  state.ball.vy = Math.sin(angle) * speed;
  state.phase = "playing";
  statusText.textContent = text.play;
  updateHud();
}

function togglePause() {
  if (state.phase === "playing") {
    state.phase = "paused";
    statusText.textContent = text.paused;
    pauseBtn.textContent = text.resume;
  } else if (state.phase === "paused") {
    state.phase = "playing";
    statusText.textContent = text.play;
    pauseBtn.textContent = text.pause;
    state.lastTime = performance.now();
  }
}

function updateHud() {
  scoreText.textContent = `${state.score.player} : ${state.score.ai}`;
  rallyText.textContent = `${text.rally}${state.rally}`;
  const speed = Math.hypot(state.ball.vx, state.ball.vy) || state.ballSpeedBase;
  speedText.textContent = `${text.speed}${(speed / 430).toFixed(1)}x`;
}

function scorePoint(winner) {
  if (winner === "player") {
    state.score.player += 1;
    statusText.textContent = text.pointYou;
  } else {
    state.score.ai += 1;
    statusText.textContent = text.pointAi;
  }

  if (state.score.player >= winScore || state.score.ai >= winScore) {
    state.phase = "ended";
    state.ball.vx = 0;
    state.ball.vy = 0;
    statusText.textContent = state.score.player > state.score.ai ? text.win : text.lose;
    updateHud();
    return;
  }

  state.ballSpeedBase = Math.min(620, state.ballSpeedBase + 10);
  resetBall(winner === "player" ? -1 : 1);
}

function movePaddles(dt) {
  let direction = 0;
  if (keys.has("ArrowUp") || keys.has("KeyW")) {
    direction -= 1;
  }
  if (keys.has("ArrowDown") || keys.has("KeyS")) {
    direction += 1;
  }
  state.paddle.y = clamp(state.paddle.y + direction * state.paddle.speed * dt, 18, H - state.paddle.height - 18);

  const target = state.ball.vx > 0 ? state.ball.y - state.ai.height / 2 : H / 2 - state.ai.height / 2;
  const difficulty = clamp((state.score.ai + state.score.player) / 18, 0, 1);
  const aiSpeed = state.ai.speed + difficulty * 110;
  const diff = target - state.ai.y;
  state.ai.y += clamp(diff, -aiSpeed * dt, aiSpeed * dt);
  state.ai.y = clamp(state.ai.y, 18, H - state.ai.height - 18);
}

function collideWithPaddle(paddle, side) {
  const ball = state.ball;
  const left = paddle.x;
  const right = paddle.x + paddle.width;
  const top = paddle.y;
  const bottom = paddle.y + paddle.height;

  if (ball.x + ball.radius < left || ball.x - ball.radius > right || ball.y + ball.radius < top || ball.y - ball.radius > bottom) {
    return false;
  }

  const center = top + paddle.height / 2;
  const offset = clamp((ball.y - center) / (paddle.height / 2), -1, 1);
  const speed = Math.min(720, Math.hypot(ball.vx, ball.vy) + 22);
  const maxAngle = 0.72;
  ball.vx = Math.cos(offset * maxAngle) * speed * side;
  ball.vy = Math.sin(offset * maxAngle) * speed;
  ball.x = side > 0 ? right + ball.radius + 1 : left - ball.radius - 1;
  state.rally += 1;
  updateHud();
  return true;
}

function step(dt) {
  movePaddles(dt);

  if (state.phase !== "playing") {
    return;
  }

  const ball = state.ball;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  if (ball.y - ball.radius <= 16 || ball.y + ball.radius >= H - 16) {
    ball.y = clamp(ball.y, 16 + ball.radius, H - 16 - ball.radius);
    ball.vy *= -1;
  }

  collideWithPaddle(state.paddle, 1);
  collideWithPaddle(state.ai, -1);

  if (ball.x + ball.radius < 0) {
    scorePoint("ai");
  } else if (ball.x - ball.radius > W) {
    scorePoint("player");
  }
}

function drawTable() {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#36a194");
  g.addColorStop(1, "#23736f");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#d9aa6b";
  ctx.fillRect(0, H - 34, W, 34);
  ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
  ctx.fillRect(22, 22, W - 44, 4);
  ctx.fillRect(22, H - 40, W - 44, 4);
  ctx.fillRect(22, 22, 4, H - 58);
  ctx.fillRect(W - 26, 22, 4, H - 58);
  ctx.fillRect(W / 2 - 2, 22, 4, H - 58);

  ctx.setLineDash([12, 12]);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.62)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W / 2, 22);
  ctx.lineTo(W / 2, H - 36);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "rgba(10, 40, 44, 0.26)";
  ctx.fillRect(W / 2 - 8, 16, 16, H - 46);
}

function drawPaddle(paddle, color) {
  ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
  ctx.fillRect(paddle.x + 4, paddle.y + 5, paddle.width, paddle.height);
  ctx.fillStyle = color;
  ctx.fillRect(paddle.x, paddle.y, paddle.width, paddle.height);
  ctx.fillStyle = "rgba(255, 255, 255, 0.7)";
  ctx.fillRect(paddle.x + 3, paddle.y + 7, paddle.width - 6, 12);
}

function drawBall() {
  const ball = state.ball;
  ctx.beginPath();
  ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
  ctx.arc(ball.x + 4, ball.y + 5, ball.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.fillStyle = "#fff8df";
  ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#d96f5c";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ball.radius - 3, -0.6, 1.2);
  ctx.stroke();
}

function drawCenterMessage() {
  if (state.phase === "playing") {
    return;
  }
  const message = state.phase === "ended" ? statusText.textContent : "\u6309\u7a7a\u683c\u53d1\u7403";
  ctx.font = "900 28px Microsoft YaHei, sans-serif";
  const boxWidth = clamp(ctx.measureText(message).width + 52, 240, W - 80);
  ctx.fillStyle = "rgba(24, 36, 42, 0.72)";
  ctx.fillRect(W / 2 - boxWidth / 2, H / 2 - 40, boxWidth, 80);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(message, W / 2, H / 2);
}

function draw() {
  drawTable();
  drawPaddle(state.paddle, "#ffe2cf");
  drawPaddle(state.ai, "#d6efff");
  drawBall();
  drawCenterMessage();
}

function frame(now) {
  const dt = Math.min(0.032, (now - state.lastTime) / 1000 || 0);
  state.lastTime = now;
  step(dt);
  draw();
  requestAnimationFrame(frame);
}

function setButtonState(key, isDown) {
  const btn = document.querySelector(`[data-key="${key}"]`);
  if (btn) {
    btn.classList.toggle("is-down", isDown);
  }
}

function bindHoldButton(btn, keyCode, visualKey) {
  const press = (event) => {
    event.preventDefault();
    keys.add(keyCode);
    setButtonState(visualKey, true);
  };
  const release = (event) => {
    event.preventDefault();
    keys.delete(keyCode);
    setButtonState(visualKey, false);
  };
  btn.addEventListener("pointerdown", press);
  btn.addEventListener("pointerup", release);
  btn.addEventListener("pointerleave", release);
  btn.addEventListener("pointercancel", release);
}

document.addEventListener("keydown", (event) => {
  if (["ArrowUp", "ArrowDown", "Space"].includes(event.code)) {
    event.preventDefault();
  }
  if (event.code === "Space") {
    serve();
    return;
  }
  if (event.code === "KeyR") {
    restartGame();
    return;
  }
  if (event.code === "KeyP") {
    togglePause();
    return;
  }
  keys.add(event.code);
});

document.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

canvas.addEventListener("pointermove", (event) => {
  if (event.pointerType === "mouse" && event.buttons !== 1) {
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const y = ((event.clientY - rect.top) / rect.height) * H;
  state.paddle.y = clamp(y - state.paddle.height / 2, 18, H - state.paddle.height - 18);
});

document.querySelectorAll(".control-btn").forEach((btn) => {
  const key = btn.dataset.key === "up" ? "ArrowUp" : "ArrowDown";
  bindHoldButton(btn, key, btn.dataset.key);
});

serveBtn.addEventListener("click", serve);
pauseBtn.addEventListener("click", togglePause);
restartBtn.addEventListener("click", restartGame);

restartGame();
requestAnimationFrame(frame);
