const canvas = document.querySelector("#makeupCanvas");
const ctx = canvas.getContext("2d");
const scoreText = document.querySelector("#styleScore");
const sizeRange = document.querySelector("#sizeRange");
const swatches = document.querySelector("#swatches");
const randomBtn = document.querySelector("#randomBtn");
const undoBtn = document.querySelector("#undoBtn");
const clearBtn = document.querySelector("#clearBtn");
const toolButtons = [...document.querySelectorAll(".tool-btn")];

const colors = ["#f56f9f", "#ff9f7a", "#f7c948", "#9b7bea", "#5ab7d4", "#78c26d", "#ffffff", "#513321", "#e84d4f", "#f7a6b8"];
const stamps = [];
let currentTool = "blush";
let currentColor = colors[0];
let currentSize = Number(sizeRange.value);

function setTool(tool) {
  currentTool = tool;
  toolButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tool === tool);
  });
}

function setColor(color) {
  currentColor = color;
  [...swatches.children].forEach((button) => {
    button.classList.toggle("is-active", button.dataset.color === color);
  });
}

function buildSwatches() {
  colors.forEach((color) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "swatch";
    button.dataset.color = color;
    button.style.background = color;
    button.setAttribute("aria-label", `选择颜色 ${color}`);
    button.addEventListener("click", () => setColor(color));
    swatches.appendChild(button);
  });
  setColor(currentColor);
}

function addStamp(x, y) {
  stamps.push({
    tool: currentTool,
    color: currentColor,
    size: currentSize,
    x,
    y,
    angle: -0.18 + Math.random() * 0.36
  });
  updateScore();
  draw();
}

function updateScore() {
  const tools = new Set(stamps.map((stamp) => stamp.tool));
  const colorsUsed = new Set(stamps.map((stamp) => stamp.color));
  const score = Math.min(100, stamps.length * 8 + tools.size * 10 + colorsUsed.size * 5);
  scoreText.textContent = `可爱值 ${score}`;
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (canvas.width / rect.width),
    y: (event.clientY - rect.top) * (canvas.height / rect.height)
  };
}

function drawBackground() {
  const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
  bg.addColorStop(0, "#f7e6cf");
  bg.addColorStop(0.55, "#fff8ee");
  bg.addColorStop(1, "#f3d4df");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255,255,255,0.48)";
  for (const light of [{ x: 120, y: 90 }, { x: 560, y: 110 }, { x: 630, y: 420 }]) {
    ctx.beginPath();
    ctx.arc(light.x, light.y, 54, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCatBase() {
  ctx.save();
  ctx.translate(360, 342);

  ctx.fillStyle = "rgba(58, 40, 24, 0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 190, 178, 32, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(-130, -180, 150, 170);
  body.addColorStop(0, "#ffbd7d");
  body.addColorStop(0.48, "#f28d55");
  body.addColorStop(1, "#b75c35");
  ctx.fillStyle = body;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 8;

  ctx.beginPath();
  ctx.moveTo(-118, -92);
  ctx.lineTo(-78, -190);
  ctx.lineTo(-20, -112);
  ctx.lineTo(28, -112);
  ctx.lineTo(84, -190);
  ctx.lineTo(118, -86);
  ctx.quadraticCurveTo(158, 126, 0, 174);
  ctx.quadraticCurveTo(-158, 126, -118, -92);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f7a898";
  ctx.beginPath();
  ctx.moveTo(-78, -166);
  ctx.lineTo(-55, -112);
  ctx.lineTo(-96, -105);
  ctx.closePath();
  ctx.moveTo(84, -166);
  ctx.lineTo(62, -112);
  ctx.lineTo(100, -104);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(255, 239, 211, 0.9)";
  ctx.beginPath();
  ctx.ellipse(0, 55, 76, 56, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#513321";
  ctx.beginPath();
  ctx.arc(-48, -18, 12, 0, Math.PI * 2);
  ctx.arc(48, -18, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(-52, -22, 4, 0, Math.PI * 2);
  ctx.arc(44, -22, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#513321";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.lineTo(-12, 28);
  ctx.moveTo(0, 8);
  ctx.lineTo(14, 28);
  ctx.moveTo(-70, 26);
  ctx.lineTo(-132, 8);
  ctx.moveTo(-70, 44);
  ctx.lineTo(-134, 48);
  ctx.moveTo(70, 26);
  ctx.lineTo(132, 8);
  ctx.moveTo(70, 44);
  ctx.lineTo(134, 48);
  ctx.stroke();

  ctx.restore();
}

function drawStamp(stamp) {
  ctx.save();
  ctx.translate(stamp.x, stamp.y);
  ctx.rotate(stamp.angle);
  ctx.fillStyle = stamp.color;
  ctx.strokeStyle = "#513321";
  ctx.lineWidth = Math.max(2, stamp.size / 10);

  if (stamp.tool === "blush") {
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.ellipse(0, 0, stamp.size * 1.2, stamp.size * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (stamp.tool === "eyeshadow") {
    ctx.globalAlpha = 0.62;
    ctx.beginPath();
    ctx.ellipse(0, 0, stamp.size * 1.15, stamp.size * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (stamp.tool === "lip") {
    ctx.beginPath();
    ctx.ellipse(-stamp.size * 0.32, 0, stamp.size * 0.42, stamp.size * 0.24, 0, 0, Math.PI * 2);
    ctx.ellipse(stamp.size * 0.32, 0, stamp.size * 0.42, stamp.size * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (stamp.tool === "sparkle") {
    ctx.beginPath();
    ctx.moveTo(0, -stamp.size);
    ctx.lineTo(stamp.size * 0.24, -stamp.size * 0.24);
    ctx.lineTo(stamp.size, 0);
    ctx.lineTo(stamp.size * 0.24, stamp.size * 0.24);
    ctx.lineTo(0, stamp.size);
    ctx.lineTo(-stamp.size * 0.24, stamp.size * 0.24);
    ctx.lineTo(-stamp.size, 0);
    ctx.lineTo(-stamp.size * 0.24, -stamp.size * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (stamp.tool === "bow") {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.ellipse(-stamp.size * 0.62, 0, stamp.size * 0.62, stamp.size * 0.44, 0, 0, Math.PI * 2);
    ctx.ellipse(stamp.size * 0.62, 0, stamp.size * 0.62, stamp.size * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fffdf8";
    ctx.beginPath();
    ctx.arc(0, 0, stamp.size * 0.23, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (stamp.tool === "hat") {
    ctx.beginPath();
    ctx.ellipse(0, stamp.size * 0.38, stamp.size * 1.45, stamp.size * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(-stamp.size * 0.7, -stamp.size * 0.9, stamp.size * 1.4, stamp.size * 1.2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBackground();
  drawCatBase();
  stamps.forEach(drawStamp);
}

function randomLook() {
  stamps.length = 0;
  const picks = [
    { tool: "blush", x: 282, y: 350, size: 24 },
    { tool: "blush", x: 438, y: 350, size: 24 },
    { tool: "eyeshadow", x: 312, y: 318, size: 20 },
    { tool: "eyeshadow", x: 408, y: 318, size: 20 },
    { tool: "lip", x: 360, y: 388, size: 18 },
    { tool: "bow", x: 260, y: 196, size: 28 },
    { tool: "sparkle", x: 500, y: 246, size: 18 }
  ];

  picks.forEach((pick) => {
    stamps.push({
      ...pick,
      color: colors[Math.floor(Math.random() * colors.length)],
      angle: -0.16 + Math.random() * 0.32
    });
  });
  updateScore();
  draw();
}

toolButtons.forEach((button) => {
  button.addEventListener("click", () => setTool(button.dataset.tool));
});

sizeRange.addEventListener("input", () => {
  currentSize = Number(sizeRange.value);
});

canvas.addEventListener("pointerdown", (event) => {
  const point = canvasPoint(event);
  addStamp(point.x, point.y);
});

randomBtn.addEventListener("click", randomLook);
undoBtn.addEventListener("click", () => {
  stamps.pop();
  updateScore();
  draw();
});
clearBtn.addEventListener("click", () => {
  stamps.length = 0;
  updateScore();
  draw();
});

buildSwatches();
setTool(currentTool);
updateScore();
draw();
