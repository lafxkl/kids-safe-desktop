const canvas = document.getElementById("court");
const ctx = canvas.getContext("2d");
const statusText = document.getElementById("statusText");
const scoreText = document.getElementById("scoreText");
const serveText = document.getElementById("serveText");
const rallyText = document.getElementById("rallyText");
const restartBtn = document.getElementById("restartBtn");
const controlButtons = Array.from(document.querySelectorAll(".control-btn"));

const world = {
  width: canvas.width,
  height: canvas.height,
  leftLine: 74,
  rightLine: canvas.width - 74,
  midX: canvas.width / 2,
  netHeight: 184,
  floorY: 456,
};

const controls = {
  left: false,
  right: false,
  jump: false,
};

const aiBalance = {
  speed: 4.0,
  jumpPower: 10.5,
  reach: 64,
  smashChance: 0.06,
  landingError: 84,
  missChance: 0.22,
};

const player = createPlayer("player", world.leftLine + 120, false);
const ai = createPlayer("ai", world.rightLine - 120, true);

const shuttle = {
  x: world.midX - 140,
  y: world.floorY - 180,
  vx: 0,
  vy: 0,
  radius: 7,
  trail: [],
};

let playerScore = 0;
let aiScore = 0;
let rally = 0;
let server = "player";
let gameOver = false;
let roundMessage = "\u5de6\u53f3\u79fb\u52a8\uff0c\u8df3\u8d77\u540e\u7528\u8f7b\u6311\u6216\u6263\u6740\u548c AI \u5bf9\u6253\u3002";
let waitingForServe = true;
let lastHitBy = "player";
let lastTime = performance.now();
let aiErrorOffset = 0;

function createPlayer(side, x, isAi) {
  return {
    side,
    isAi,
    x,
    y: world.floorY,
    vx: 0,
    vy: 0,
    width: 34,
    height: 108,
    speed: isAi ? aiBalance.speed : 5.9,
    jumpPower: isAi ? aiBalance.jumpPower : 12.8,
    reach: isAi ? aiBalance.reach : 82,
    swingTimer: 0,
    cooldown: 0,
    charge: 0,
    desiredShot: "lob",
    color: isAi ? "#ef8f78" : "#65a5db",
    accent: isAi ? "#bf533d" : "#2b648f",
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function updateHud(message = roundMessage) {
  roundMessage = message;
  statusText.textContent = message;
  scoreText.textContent = `${playerScore} : ${aiScore}`;
  serveText.textContent = server === "player" ? "\u4f60\u53d1\u7403" : "AI \u53d1\u7403";
  rallyText.textContent = `\u56de\u5408 ${rally}`;
}

function restartMatch() {
  playerScore = 0;
  aiScore = 0;
  rally = 0;
  server = "player";
  gameOver = false;
  waitingForServe = true;
  lastHitBy = "player";
  resetRally("\u6bd4\u8d5b\u91cd\u5f00\uff0c\u4f60\u5148\u53d1\u7403\u3002");
}

function resetRally(message) {
  const serveLeft = server === "player";
  const actor = serveLeft ? player : ai;
  const enemy = serveLeft ? ai : player;

  actor.x = serveLeft ? world.leftLine + 110 : world.rightLine - 110;
  actor.y = world.floorY;
  actor.vx = 0;
  actor.vy = 0;
  actor.swingTimer = 0;
  actor.cooldown = 0;
  actor.charge = 0;

  enemy.x = serveLeft ? world.rightLine - 130 : world.leftLine + 130;
  enemy.y = world.floorY;
  enemy.vx = 0;
  enemy.vy = 0;
  enemy.swingTimer = 0;
  enemy.cooldown = 0;
  enemy.charge = 0;

  shuttle.x = serveLeft ? actor.x + 40 : actor.x - 40;
  shuttle.y = actor.y - 84;
  shuttle.vx = 0;
  shuttle.vy = 0;
  shuttle.trail.length = 0;

  waitingForServe = true;
  lastHitBy = server;
  aiErrorOffset = (Math.random() - 0.5) * aiBalance.landingError * 2;
  updateHud(message);
}

function pointTo(side, message) {
  if (gameOver) return;

  if (side === "player") {
    playerScore += 1;
    server = "player";
  } else {
    aiScore += 1;
    server = "ai";
  }

  const finished =
    (playerScore >= 21 || aiScore >= 21) &&
    Math.abs(playerScore - aiScore) >= 2;

  if (finished) {
    gameOver = true;
    waitingForServe = true;
    updateHud(
      side === "player"
        ? `\u4f60\u62ff\u4e0b\u4e86\u6bd4\u8d5b\uff0c${playerScore} \u6bd4 ${aiScore}\u3002`
        : `AI \u8d62\u4e0b\u4e86\u6bd4\u8d5b\uff0c${aiScore} \u6bd4 ${playerScore}\u3002`
    );
    return;
  }

  resetRally(message);
}

function performSwing(actor, shot) {
  if (gameOver) return;
  if (actor.cooldown > 0) return;
  actor.swingTimer = shot === "smash" ? 0.18 : 0.16;
  actor.cooldown = shot === "smash" ? 0.2 : 0.16;
  actor.desiredShot = shot;

  if (waitingForServe && server === actor.side) {
    const dir = actor.side === "player" ? 1 : -1;
    shuttle.x = actor.x + dir * 34;
    shuttle.y = actor.y - 92;
    shuttle.vx = dir * (shot === "smash" ? 6.8 : 4.8);
    shuttle.vy = shot === "smash" ? -8.7 : -10.8;
    shuttle.trail.length = 0;
    waitingForServe = false;
    rally += 1;
    lastHitBy = actor.side;
    updateHud(
      actor.side === "player"
        ? "\u4f60\u5df2\u53d1\u7403\uff0c\u8ffd\u4e0a\u4e0b\u4e00\u677f\u3002"
        : "AI \u53d1\u7403\uff0c\u51c6\u5907\u63a5\u7403\u3002"
    );
  }
}

function attemptHit(actor, shot) {
  performSwing(actor, shot);
  if (waitingForServe) return false;

  const dir = actor.side === "player" ? 1 : -1;
  const hitX = actor.x + dir * 34;
  const hitY = actor.y - actor.height * 0.63;
  const distance = Math.hypot(shuttle.x - hitX, shuttle.y - hitY);
  if (distance > actor.reach || shuttle.y > world.floorY + 20) return false;

  const incoming = shuttle.vx * dir < 5 ? 1 : 0;
  const horizontalBoost =
    shot === "smash"
      ? dir * (11.6 + incoming * 1.3)
      : dir * (7.8 + incoming * 0.9);
  const verticalBoost =
    shot === "smash"
      ? actor.y < world.floorY - 18
        ? -3.8
        : -5.1
      : actor.y < world.floorY - 18
        ? -10.9
        : -9.3;

  shuttle.x = hitX;
  shuttle.y = hitY;
  shuttle.vx = horizontalBoost;
  shuttle.vy = verticalBoost;
  lastHitBy = actor.side;
  rally += 1;
  updateHud(
    actor.side === "player"
      ? shot === "smash"
        ? "\u6263\u4e0b\u53bb\uff0c\u522b\u7ed9 AI \u8ffd\u4e0a\u3002"
        : "\u8f7b\u6311\u8fc7\u7f51\uff0c\u51c6\u5907\u63a5\u4e0b\u4e00\u677f\u3002"
      : shot === "smash"
        ? "AI \u6253\u4e86\u4e00\u677f\u5feb\u7403\uff0c\u7acb\u5373\u56de\u4f4d\u3002"
        : "AI \u628a\u7403\u9001\u4e86\u56de\u6765\uff0c\u627e\u65f6\u673a\u53cd\u51fb\u3002"
  );
  return true;
}

function handlePlayerInput() {
  if (gameOver) return;

  if (controls.left && !controls.right) {
    player.vx = -player.speed;
  } else if (controls.right && !controls.left) {
    player.vx = player.speed;
  } else {
    player.vx *= 0.7;
    if (Math.abs(player.vx) < 0.1) player.vx = 0;
  }

  if (controls.jump && player.y >= world.floorY - 1) {
    player.vy = -player.jumpPower;
  }
}

function updateBody(actor, dt) {
  actor.x += actor.vx * dt * 60;
  actor.y += actor.vy * dt * 60;
  actor.vy += 0.55 * dt * 60;

  if (actor.y > world.floorY) {
    actor.y = world.floorY;
    actor.vy = 0;
  }

  const minX = actor.side === "player" ? world.leftLine + 22 : world.midX + 34;
  const maxX = actor.side === "player" ? world.midX - 34 : world.rightLine - 22;
  actor.x = clamp(actor.x, minX, maxX);

  actor.swingTimer = Math.max(0, actor.swingTimer - dt);
  actor.cooldown = Math.max(0, actor.cooldown - dt);
}

function predictLandingX() {
  let px = shuttle.x;
  let py = shuttle.y;
  let vx = shuttle.vx;
  let vy = shuttle.vy;

  for (let i = 0; i < 200; i += 1) {
    px += vx;
    py += vy;
    vy += 0.55;
    vx *= 0.997;
    if (py >= world.floorY - shuttle.radius) {
      return clamp(px, world.leftLine, world.rightLine);
    }
  }

  return clamp(px, world.leftLine, world.rightLine);
}

function updateAi() {
  if (gameOver) return;

  const aiOwnsServe = waitingForServe && server === "ai";
  if (aiOwnsServe && ai.cooldown <= 0) {
    performSwing(ai, Math.random() > 0.88 ? "smash" : "lob");
  }

  const landingX = predictLandingX();
  const shouldAttack = shuttle.x > world.midX - 50 || lastHitBy === "player";
  let targetX = world.rightLine - 124;

  if (!waitingForServe && shouldAttack) {
    targetX = landingX > world.midX ? landingX - 10 + aiErrorOffset : world.midX + 58;
  }

  const delta = targetX - ai.x;
  if (Math.abs(delta) > 18) {
    ai.vx = Math.sign(delta) * ai.speed * (Math.abs(delta) > 96 ? 1 : 0.58);
  } else {
    ai.vx *= 0.62;
    if (Math.abs(ai.vx) < 0.1) ai.vx = 0;
  }

  const contactSoon =
    !waitingForServe &&
    shuttle.x > world.midX - 8 &&
    shuttle.x < world.rightLine + 24 &&
    shuttle.y < ai.y - 18 &&
    shuttle.y > ai.y - 165;

  if (contactSoon && ai.y >= world.floorY - 1 && shuttle.y < ai.y - 98) {
    ai.vy = -ai.jumpPower;
  }

  const hitX = ai.x - 34;
  const hitY = ai.y - ai.height * 0.63;
  const distance = Math.hypot(shuttle.x - hitX, shuttle.y - hitY);
  const comingToAi = shuttle.vx > -1 || shuttle.x > world.midX + 10;

  if (comingToAi && distance < ai.reach && ai.cooldown <= 0 && shuttle.x > world.midX + 24) {
    if (Math.random() < aiBalance.missChance && shuttle.y < ai.y - 10) {
      return;
    }
    const smashChance =
      shuttle.y < ai.y - 74 &&
      shuttle.x > world.midX + 42 &&
      Math.random() < aiBalance.smashChance;
    attemptHit(ai, smashChance ? "smash" : "lob");
  }
}

function updateShuttle(dt) {
  if (waitingForServe) {
    const actor = server === "player" ? player : ai;
    const dir = server === "player" ? 1 : -1;
    shuttle.x = actor.x + dir * 38;
    shuttle.y = actor.y - 90;
    return;
  }

  shuttle.x += shuttle.vx * dt * 60;
  shuttle.y += shuttle.vy * dt * 60;
  shuttle.vy += 0.55 * dt * 60;
  shuttle.vx *= 0.998;

  shuttle.trail.push({ x: shuttle.x, y: shuttle.y });
  if (shuttle.trail.length > 10) shuttle.trail.shift();

  if (shuttle.x < world.leftLine - 26 || shuttle.x > world.rightLine + 26) {
    pointTo(
      shuttle.x < world.midX ? "ai" : "player",
      shuttle.x < world.midX
        ? "\u4f60\u628a\u7403\u6253\u51fa\u4e86\u5de6\u8fb9\u7ebf\uff0cAI \u62ff\u5206\u3002"
        : "AI \u628a\u7403\u6253\u51fa\u4e86\u53f3\u8fb9\u7ebf\uff0c\u4f60\u5f97\u5206\u3002"
    );
    return;
  }

  const crossingNet =
    Math.abs(shuttle.x - world.midX) < 10 &&
    shuttle.y + shuttle.radius > world.floorY - world.netHeight;
  if (crossingNet) {
    const hitter = lastHitBy === "player" ? "ai" : "player";
    pointTo(
      hitter,
      hitter === "player"
        ? "\u4f60\u538b\u4f4f\u4e86\u7f51\u53e3\uff0c\u8fd9\u5206\u662f\u4f60\u7684\u3002"
        : "AI \u628a\u7403\u6321\u5728\u7f51\u53e3\u524d\uff0c\u8fd9\u5206\u7ed9\u5b83\u3002"
    );
    return;
  }

  if (shuttle.y >= world.floorY - shuttle.radius) {
    const winner = shuttle.x < world.midX ? "ai" : "player";
    pointTo(
      winner,
      winner === "player"
        ? "\u7403\u843d\u5728 AI \u534a\u573a\uff0c\u4f60\u5f97\u5206\u3002"
        : "\u7403\u843d\u5728\u4f60\u8fd9\u8fb9\uff0cAI \u5f97\u5206\u3002"
    );
  }
}

function drawCourt() {
  const sky = ctx.createLinearGradient(0, 0, 0, world.height);
  sky.addColorStop(0, "#bfe6ff");
  sky.addColorStop(0.58, "#eef8ff");
  sky.addColorStop(1, "#d7efc9");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, world.width, world.height);

  ctx.fillStyle = "#d9f1d0";
  ctx.fillRect(0, world.floorY - 22, world.width, world.height - world.floorY + 22);

  ctx.fillStyle = "#4fa86b";
  ctx.fillRect(world.leftLine, world.floorY - 8, world.rightLine - world.leftLine, 8);

  ctx.fillStyle = "#6dc382";
  ctx.fillRect(world.leftLine, world.floorY - 148, world.rightLine - world.leftLine, 140);

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 4;
  ctx.strokeRect(world.leftLine, world.floorY - 148, world.rightLine - world.leftLine, 140);
  ctx.beginPath();
  ctx.moveTo(world.midX, world.floorY - 148);
  ctx.lineTo(world.midX, world.floorY);
  ctx.stroke();

  ctx.fillStyle = "#74543a";
  ctx.fillRect(world.midX - 4, world.floorY - world.netHeight, 8, world.netHeight);

  ctx.fillStyle = "rgba(255,255,255,0.72)";
  for (let i = 0; i < 14; i += 1) {
    const y = world.floorY - world.netHeight + i * 12;
    ctx.fillRect(world.midX - 90, y, 180, 2);
  }
  for (let i = -6; i <= 6; i += 1) {
    const x = world.midX + i * 14;
    ctx.fillRect(x, world.floorY - world.netHeight, 2, 154);
  }
}

function drawPlayer(actor) {
  const x = actor.x;
  const y = actor.y;
  const armSwing = actor.swingTimer > 0 ? Math.sin(actor.swingTimer * 34) * 16 : 0;
  const dir = actor.side === "player" ? 1 : -1;

  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = actor.color;
  ctx.beginPath();
  ctx.roundRect(-18, -76, 36, 46, 10);
  ctx.fill();

  ctx.fillStyle = "#f6d2bc";
  ctx.beginPath();
  ctx.arc(0, -92, 16, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = actor.accent;
  ctx.lineWidth = 7;
  ctx.lineCap = "round";

  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.lineTo(-10, 0);
  ctx.moveTo(0, -30);
  ctx.lineTo(10, 0);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-8, -58);
  ctx.lineTo(-24, -38);
  ctx.moveTo(10, -58);
  ctx.lineTo(20 + armSwing * dir * 0.35, -42 - Math.abs(armSwing) * 0.28);
  ctx.stroke();

  const racketX = 28 + armSwing * dir * 0.4;
  const racketY = -56 - Math.abs(armSwing) * 0.35;
  ctx.strokeStyle = "#835b39";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(14, -58);
  ctx.lineTo(racketX * dir, racketY);
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse((racketX + 12) * dir, racketY - 12, 18, 24, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawShuttle() {
  for (let i = 0; i < shuttle.trail.length; i += 1) {
    const trail = shuttle.trail[i];
    const alpha = (i + 1) / shuttle.trail.length * 0.18;
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.beginPath();
    ctx.arc(trail.x, trail.y, shuttle.radius - 1, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(shuttle.x, shuttle.y);
  ctx.rotate(Math.atan2(shuttle.vy, shuttle.vx || 0.01) + Math.PI / 2);

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(0, 0, shuttle.radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f4f0e6";
  ctx.beginPath();
  ctx.moveTo(0, shuttle.radius - 1);
  ctx.lineTo(-9, 18);
  ctx.lineTo(9, 18);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(80, 80, 80, 0.18)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, shuttle.radius + 1);
  ctx.lineTo(0, 18);
  ctx.moveTo(-4, shuttle.radius + 2);
  ctx.lineTo(-6, 17);
  ctx.moveTo(4, shuttle.radius + 2);
  ctx.lineTo(6, 17);
  ctx.stroke();

  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, world.width, world.height);
  drawCourt();
  drawPlayer(player);
  drawPlayer(ai);
  drawShuttle();

  if (waitingForServe && !gameOver) {
    ctx.fillStyle = "rgba(34,49,58,0.14)";
    ctx.fillRect(0, 0, world.width, 74);
    ctx.fillStyle = "#22313a";
    ctx.font = "800 24px Microsoft YaHei, PingFang SC, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(
      server === "player"
        ? "\u6309 J \u53d1\u8f7b\u6311\uff0c\u6309 K \u53d1\u5feb\u7403"
        : "AI \u6b63\u5728\u51c6\u5907\u53d1\u7403",
      world.width / 2,
      46
    );
  }
}

function tick(now) {
  const dt = Math.min(0.02, (now - lastTime) / 1000);
  lastTime = now;

  handlePlayerInput();
  updateAi();
  updateBody(player, dt);
  updateBody(ai, dt);
  updateShuttle(dt);
  draw();
  requestAnimationFrame(tick);
}

function setActionState(action, pressed) {
  if (action in controls) {
    controls[action] = pressed;
  }
}

function pressShot(shot) {
  if (shot === "lob") {
    attemptHit(player, "lob");
  } else if (shot === "smash") {
    attemptHit(player, "smash");
  }
}

const keyMap = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  ArrowUp: "jump",
  KeyW: "jump",
};

document.addEventListener("keydown", (event) => {
  if (event.repeat && (event.code === "KeyJ" || event.code === "KeyK")) return;

  if (event.code in keyMap) {
    setActionState(keyMap[event.code], true);
    event.preventDefault();
    return;
  }

  if (event.code === "KeyJ") {
    pressShot("lob");
    event.preventDefault();
  }

  if (event.code === "KeyK" || event.code === "Space") {
    pressShot("smash");
    event.preventDefault();
  }
});

document.addEventListener("keyup", (event) => {
  if (event.code in keyMap) {
    setActionState(keyMap[event.code], false);
    event.preventDefault();
  }
});

for (const button of controlButtons) {
  const action = button.dataset.key;
  const press = (event) => {
    event.preventDefault();
    button.classList.add("is-down");
    if (action === "lob" || action === "smash") {
      pressShot(action);
    } else {
      setActionState(action, true);
    }
  };
  const release = (event) => {
    event.preventDefault();
    button.classList.remove("is-down");
    if (action in controls) {
      setActionState(action, false);
    }
  };

  button.addEventListener("pointerdown", press);
  button.addEventListener("pointerup", release);
  button.addEventListener("pointerleave", release);
  button.addEventListener("pointercancel", release);
}

restartBtn.addEventListener("click", restartMatch);

resetRally("\u6bd4\u8d5b\u5f00\u59cb\uff0c\u4f60\u5148\u53d1\u7403\u3002");
requestAnimationFrame((time) => {
  lastTime = time;
  tick(time);
});
