"use strict";

const text = {
  round: "\u7b2c {n} \u5355",
  chooseOrder: "\u9009\u4e00\u5f20\u8ba2\u5355\uff0c\u518d\u5f00\u59cb\u505a\u8863\u670d\u3002",
  cutFirst: "\u5148\u88c1\u526a\uff0c\u5e03\u7247\u624d\u80fd\u8fdb\u7f1d\u7eab\u673a\u3002",
  cutDone: "\u88c1\u526a\u5b8c\u6210\uff0c\u73b0\u5728\u770b\u51c6\u4e0b\u65b9\u6307\u9488\u70b9\u201c\u7f1d\u5236\u201d\u3002",
  sewDone: "\u7f1d\u5236\u5b8c\u6210\uff0c\u53ef\u4ee5\u4ea4\u4ed8\u4e86\u3002",
  perfect: "\u5ba2\u4eba\u5f88\u6ee1\u610f\uff0c\u5956\u52b1 +{score}\u3002",
  good: "\u53ef\u4ee5\u4ea4\u5dee\uff0c\u5956\u52b1 +{score}\u3002",
  miss: "\u8981\u6c42\u6ca1\u5bf9\u4e0a\uff0c\u53ea\u6536\u5230 +{score}\u3002",
  noOrder: "\u5148\u70b9\u9009\u4e00\u4f4d\u5ba2\u4eba\u7684\u8ba2\u5355\u3002",
  done: "\u4eca\u5929\u6253\u70ca\u4e86\uff0c\u70b9\u201c\u91cd\u65b0\u5f00\u59cb\u201d\u518d\u6765\u4e00\u8f6e\u3002",
  timeUp: "\u65f6\u95f4\u5230\uff0c\u8fd9\u8f6e\u7ed3\u675f\u3002",
  styleTitle: "\u6b3e\u5f0f",
  colorTitle: "\u989c\u8272",
  patternTitle: "\u82b1\u7eb9",
  trimTitle: "\u88c5\u9970",
  cut: "\u5df2\u88c1\u526a",
  sew: "\u5df2\u7f1d\u5236",
  quality: "\u7f1d\u7ebf"
};

const styles = [
  { id: "dress", label: "\u8fde\u8863\u88d9" },
  { id: "shirt", label: "\u77ed\u8896" },
  { id: "coat", label: "\u5c0f\u5916\u5957" },
  { id: "skirt", label: "\u534a\u8eab\u88d9" }
];

const colors = [
  { id: "rose", label: "\u73ab\u7470\u7c89", value: "#ef8c98" },
  { id: "blue", label: "\u6e56\u6c34\u84dd", value: "#78b7d4" },
  { id: "green", label: "\u8349\u5730\u7eff", value: "#7ab783" },
  { id: "gold", label: "\u9633\u5149\u9ec4", value: "#f1c75b" },
  { id: "lilac", label: "\u6d45\u7d2b", value: "#b8a6df" }
];

const patterns = [
  { id: "plain", label: "\u7eaf\u8272" },
  { id: "stripe", label: "\u6761\u7eb9" },
  { id: "dot", label: "\u5706\u70b9" },
  { id: "star", label: "\u661f\u661f" }
];

const trims = [
  { id: "bow", label: "\u8774\u8776\u7ed3" },
  { id: "pocket", label: "\u53e3\u888b" },
  { id: "lace", label: "\u82b1\u8fb9" },
  { id: "button", label: "\u7ebd\u6263" }
];

const customers = [
  "\u5c0f\u7cd6",
  "\u5706\u5706",
  "\u9633\u9633",
  "\u82b1\u82b1",
  "\u661f\u661f",
  "\u5c0f\u6a59"
];

const canvas = document.getElementById("clothingCanvas");
const ctx = canvas.getContext("2d");
const orderCards = document.getElementById("orderCards");
const styleTools = document.getElementById("styleTools");
const colorTools = document.getElementById("colorTools");
const patternTools = document.getElementById("patternTools");
const trimTools = document.getElementById("trimTools");
const roundText = document.getElementById("roundText");
const timeText = document.getElementById("timeText");
const coinText = document.getElementById("coinText");
const skillText = document.getElementById("skillText");
const comboText = document.getElementById("comboText");
const messageText = document.getElementById("messageText");
const meterNeedle = document.getElementById("meterNeedle");
const cutBtn = document.getElementById("cutBtn");
const sewBtn = document.getElementById("sewBtn");
const deliverBtn = document.getElementById("deliverBtn");
const newGameBtn = document.getElementById("newGameBtn");

let state;
let timerId;
let meterFrame;
let meterPos = 0;
let meterDir = 1;

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function makeOrder(index) {
  return {
    id: `${Date.now()}-${index}-${Math.random()}`,
    customer: pick(customers),
    style: pick(styles).id,
    color: pick(colors).id,
    pattern: pick(patterns).id,
    trim: pick(trims).id,
    bonus: 28 + Math.floor(Math.random() * 20)
  };
}

function findById(list, id) {
  return list.find((item) => item.id === id);
}

function label(list, id) {
  const item = findById(list, id);
  return item ? item.label : "";
}

function resetState() {
  window.clearInterval(timerId);
  cancelAnimationFrame(meterFrame);
  state = {
    time: 120,
    coins: 0,
    skill: 0,
    combo: 0,
    round: 1,
    orders: [makeOrder(0), makeOrder(1), makeOrder(2)],
    activeOrderId: null,
    design: {
      style: styles[0].id,
      color: colors[0].id,
      pattern: patterns[0].id,
      trim: trims[0].id
    },
    cut: false,
    sewn: false,
    quality: 50,
    ended: false
  };
  setMessage(text.chooseOrder);
  timerId = window.setInterval(tick, 1000);
  startMeter();
  render();
}

function tick() {
  if (state.ended) {
    return;
  }
  state.time -= 1;
  if (state.time <= 0) {
    state.time = 0;
    state.ended = true;
    setMessage(text.timeUp);
  }
  render();
}

function setMessage(value) {
  messageText.textContent = value;
}

function startMeter() {
  function move() {
    meterPos += meterDir * 0.9;
    if (meterPos >= 100) {
      meterPos = 100;
      meterDir = -1;
    }
    if (meterPos <= 0) {
      meterPos = 0;
      meterDir = 1;
    }
    meterNeedle.style.left = `calc(${meterPos}% - 3px)`;
    meterFrame = requestAnimationFrame(move);
  }
  move();
}

function createChoiceButtons(container, list, key) {
  container.innerHTML = "";
  list.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = item.label;
    button.dataset.value = item.id;
    button.addEventListener("click", () => {
      if (state.ended) {
        return;
      }
      state.design[key] = item.id;
      state.cut = false;
      state.sewn = false;
      render();
    });
    container.appendChild(button);
  });
}

function createColorButtons() {
  colorTools.innerHTML = "";
  colors.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "swatch";
    button.title = item.label;
    button.style.background = item.value;
    button.dataset.value = item.id;
    button.addEventListener("click", () => {
      if (state.ended) {
        return;
      }
      state.design.color = item.id;
      state.cut = false;
      state.sewn = false;
      render();
    });
    colorTools.appendChild(button);
  });
}

function renderOrders() {
  orderCards.innerHTML = "";
  state.orders.forEach((order) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "order-card";
    if (order.id === state.activeOrderId) {
      button.classList.add("is-active");
    }
    button.innerHTML = `
      <strong>${order.customer}</strong>
      <span>${text.styleTitle}: ${label(styles, order.style)}</span>
      <span>${text.colorTitle}: ${label(colors, order.color)} / ${text.patternTitle}: ${label(patterns, order.pattern)}</span>
      <span>${text.trimTitle}: ${label(trims, order.trim)} / +${order.bonus}</span>
    `;
    button.addEventListener("click", () => {
      if (state.ended) {
        return;
      }
      state.activeOrderId = order.id;
      setMessage(`${order.customer}\u60f3\u8981${label(colors, order.color)}${label(patterns, order.pattern)}${label(styles, order.style)}\u3002`);
      render();
    });
    orderCards.appendChild(button);
  });
}

function renderButtons() {
  document.querySelectorAll("[data-value]").forEach((button) => {
    const value = button.dataset.value;
    button.classList.toggle("is-active", Object.values(state.design).includes(value));
  });
  cutBtn.disabled = state.ended;
  sewBtn.disabled = state.ended || !state.cut;
  deliverBtn.disabled = state.ended || !state.cut || !state.sewn;
}

function renderStats() {
  roundText.textContent = text.round.replace("{n}", state.round);
  timeText.textContent = state.time;
  coinText.textContent = state.coins;
  skillText.textContent = state.skill;
  comboText.textContent = state.combo;
}

function drawBackground() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#fbefe0";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#e6c8a4";
  ctx.fillRect(78, 670, 744, 34);

  ctx.fillStyle = "#9b744d";
  ctx.fillRect(140, 138, 18, 530);
  ctx.fillRect(120, 138, 130, 18);
  ctx.fillRect(118, 660, 80, 24);

  ctx.strokeStyle = "#b98f69";
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 10]);
  ctx.beginPath();
  ctx.moveTo(600, 96);
  ctx.lineTo(760, 96);
  ctx.lineTo(760, 250);
  ctx.lineTo(600, 250);
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#fffaf4";
  roundRect(598, 92, 164, 164, 8, true, false);
  ctx.fillStyle = "#6b523c";
  ctx.font = "700 26px sans-serif";
  ctx.fillText("\u6837\u677f\u7eb8", 632, 182);
}

function roundRect(x, y, width, height, radius, fill, stroke) {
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
  if (fill) {
    ctx.fill();
  }
  if (stroke) {
    ctx.stroke();
  }
}

function drawMannequin() {
  ctx.save();
  ctx.translate(360, 114);
  ctx.fillStyle = "#f1d6bd";
  ctx.strokeStyle = "#7e6044";
  ctx.lineWidth = 5;

  ctx.beginPath();
  ctx.arc(0, 58, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, 102);
  ctx.lineTo(0, 196);
  ctx.moveTo(-84, 176);
  ctx.quadraticCurveTo(-30, 142, 0, 148);
  ctx.quadraticCurveTo(30, 142, 84, 176);
  ctx.moveTo(-30, 430);
  ctx.lineTo(-50, 572);
  ctx.moveTo(30, 430);
  ctx.lineTo(50, 572);
  ctx.stroke();

  ctx.fillStyle = "#26384c";
  ctx.beginPath();
  ctx.arc(-14, 52, 4, 0, Math.PI * 2);
  ctx.arc(14, 52, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#26384c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 68, 14, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.restore();
}

function drawGarment() {
  const color = findById(colors, state.design.color).value;
  ctx.save();
  ctx.translate(360, 114);
  ctx.fillStyle = color;
  ctx.strokeStyle = "#473628";
  ctx.lineWidth = 5;

  if (state.design.style === "dress") {
    drawDress();
  } else if (state.design.style === "shirt") {
    drawShirt();
  } else if (state.design.style === "coat") {
    drawCoat();
  } else {
    drawSkirt();
  }

  ctx.clip();
  drawPattern();
  ctx.restore();

  drawTrim();
  drawProcessMarks();
}

function drawDress() {
  ctx.beginPath();
  ctx.moveTo(-58, 146);
  ctx.lineTo(58, 146);
  ctx.lineTo(118, 420);
  ctx.quadraticCurveTo(0, 462, -118, 420);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawShirt() {
  ctx.beginPath();
  ctx.moveTo(-70, 150);
  ctx.lineTo(-126, 220);
  ctx.lineTo(-88, 270);
  ctx.lineTo(-56, 232);
  ctx.lineTo(-48, 346);
  ctx.lineTo(48, 346);
  ctx.lineTo(56, 232);
  ctx.lineTo(88, 270);
  ctx.lineTo(126, 220);
  ctx.lineTo(70, 150);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawCoat() {
  ctx.beginPath();
  ctx.moveTo(-72, 142);
  ctx.lineTo(72, 142);
  ctx.lineTo(112, 440);
  ctx.lineTo(18, 458);
  ctx.lineTo(0, 194);
  ctx.lineTo(-18, 458);
  ctx.lineTo(-112, 440);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawSkirt() {
  ctx.beginPath();
  ctx.moveTo(-76, 248);
  ctx.lineTo(76, 248);
  ctx.lineTo(132, 454);
  ctx.quadraticCurveTo(0, 488, -132, 454);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fffaf4";
  ctx.fillRect(-70, 224, 140, 30);
  ctx.strokeRect(-70, 224, 140, 30);
}

function drawPattern() {
  ctx.globalAlpha = 0.36;
  ctx.strokeStyle = "#ffffff";
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 7;

  if (state.design.pattern === "stripe") {
    for (let x = -150; x <= 150; x += 34) {
      ctx.beginPath();
      ctx.moveTo(x, 120);
      ctx.lineTo(x + 72, 500);
      ctx.stroke();
    }
  } else if (state.design.pattern === "dot") {
    for (let y = 160; y < 460; y += 46) {
      for (let x = -108; x <= 108; x += 52) {
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (state.design.pattern === "star") {
    for (let y = 165; y < 450; y += 58) {
      for (let x = -92; x <= 92; x += 64) {
        drawStar(x, y, 13, 6);
      }
    }
  }
  ctx.globalAlpha = 1;
}

function drawStar(x, y, outer, inner) {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
  ctx.fill();
}

function drawTrim() {
  ctx.save();
  ctx.translate(360, 114);
  ctx.fillStyle = "#fffaf4";
  ctx.strokeStyle = "#473628";
  ctx.lineWidth = 4;

  if (state.design.style === "coat") {
    ctx.beginPath();
    ctx.moveTo(0, 150);
    ctx.lineTo(0, 444);
    ctx.stroke();
  }

  if (state.design.trim === "bow") {
    ctx.beginPath();
    ctx.ellipse(-24, 156, 28, 18, -0.2, 0, Math.PI * 2);
    ctx.ellipse(24, 156, 28, 18, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-8, 146, 16, 20);
    ctx.strokeRect(-8, 146, 16, 20);
  } else if (state.design.trim === "pocket") {
    roundRect(-54, 248, 46, 48, 7, true, true);
    roundRect(8, 248, 46, 48, 7, true, true);
  } else if (state.design.trim === "lace") {
    for (let x = -104; x <= 104; x += 26) {
      ctx.beginPath();
      ctx.arc(x, 416, 13, 0, Math.PI, false);
      ctx.stroke();
    }
  } else {
    for (let y = 188; y <= 330; y += 36) {
      ctx.beginPath();
      ctx.arc(0, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawProcessMarks() {
  ctx.save();
  ctx.fillStyle = "#26384c";
  ctx.font = "800 23px sans-serif";
  if (state.cut) {
    ctx.fillText(text.cut, 612, 328);
  }
  if (state.sewn) {
    ctx.fillText(`${text.quality} ${state.quality}`, 612, 366);
  }
  ctx.restore();
}

function drawScissors() {
  ctx.save();
  ctx.translate(650, 520);
  ctx.strokeStyle = "#26384c";
  ctx.fillStyle = "#eaf6fb";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(-22, 30, 18, 0, Math.PI * 2);
  ctx.arc(24, 30, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 18);
  ctx.lineTo(-96, -58);
  ctx.moveTo(0, 18);
  ctx.lineTo(96, -58);
  ctx.stroke();
  ctx.restore();
}

function drawScene() {
  drawBackground();
  drawMannequin();
  drawGarment();
  drawScissors();
}

function scoreOrder(order) {
  const matches = ["style", "color", "pattern", "trim"].reduce((sum, key) => {
    return sum + (state.design[key] === order[key] ? 1 : 0);
  }, 0);
  const qualityBonus = Math.round(state.quality / 10);
  const score = matches * 18 + qualityBonus + (matches === 4 ? order.bonus : 0);
  return { matches, score };
}

function deliver() {
  if (state.ended) {
    return;
  }
  const order = state.orders.find((item) => item.id === state.activeOrderId);
  if (!order) {
    setMessage(text.noOrder);
    return;
  }
  if (!state.cut || !state.sewn) {
    setMessage(text.cutFirst);
    return;
  }

  const result = scoreOrder(order);
  state.coins += result.score;
  if (result.matches === 4) {
    state.combo += 1;
    state.skill += 3;
    setMessage(text.perfect.replace("{score}", result.score));
  } else if (result.matches >= 2) {
    state.combo = 0;
    state.skill += 1;
    setMessage(text.good.replace("{score}", result.score));
  } else {
    state.combo = 0;
    setMessage(text.miss.replace("{score}", result.score));
  }

  state.round += 1;
  state.orders = state.orders.filter((item) => item.id !== order.id);
  state.orders.push(makeOrder(state.round));
  state.activeOrderId = state.orders[0].id;
  state.cut = false;
  state.sewn = false;
  state.quality = 50;

  if (state.round > 8) {
    state.ended = true;
    window.clearInterval(timerId);
    setMessage(text.done);
  }
  render();
}

function cutFabric() {
  if (state.ended) {
    return;
  }
  if (!state.activeOrderId) {
    setMessage(text.noOrder);
    return;
  }
  state.cut = true;
  state.sewn = false;
  state.quality = 50;
  setMessage(text.cutDone);
  render();
}

function sewFabric() {
  if (state.ended || !state.cut) {
    setMessage(text.cutFirst);
    return;
  }
  const distance = Math.abs(meterPos - 50);
  state.quality = Math.max(35, Math.round(100 - distance * 1.45));
  state.sewn = true;
  setMessage(text.sewDone);
  render();
}

function render() {
  renderStats();
  renderOrders();
  renderButtons();
  drawScene();
}

createChoiceButtons(styleTools, styles, "style");
createChoiceButtons(patternTools, patterns, "pattern");
createChoiceButtons(trimTools, trims, "trim");
createColorButtons();

cutBtn.addEventListener("click", cutFabric);
sewBtn.addEventListener("click", sewFabric);
deliverBtn.addEventListener("click", deliver);
newGameBtn.addEventListener("click", resetState);

resetState();
