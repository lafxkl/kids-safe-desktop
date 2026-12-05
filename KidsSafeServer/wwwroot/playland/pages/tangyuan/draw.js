(function () {
  const canvas = document.getElementById("drawCanvas");
  const ctx = canvas.getContext("2d");

  const els = {
    roundText: document.getElementById("roundText"),
    subjectText: document.getElementById("subjectText"),
    twistText: document.getElementById("twistText"),
    ruleText: document.getElementById("ruleText"),
    timeText: document.getElementById("timeText"),
    scoreText: document.getElementById("scoreText"),
    sizeRange: document.getElementById("sizeRange"),
    palette: document.getElementById("palette"),
    resultPanel: document.getElementById("resultPanel"),
    resultTitle: document.getElementById("resultTitle"),
    resultText: document.getElementById("resultText"),
    newRoundBtn: document.getElementById("newRoundBtn"),
    randomToolBtn: document.getElementById("randomToolBtn"),
    undoBtn: document.getElementById("undoBtn"),
    clearBtn: document.getElementById("clearBtn"),
    finishBtn: document.getElementById("finishBtn"),
    saveBtn: document.getElementById("saveBtn"),
    continueBtn: document.getElementById("continueBtn")
  };

  const subjects = [
    "会飞的房子", "爱吃西瓜的小猫", "月亮上的游乐场", "戴帽子的太阳",
    "海底小火车", "会跳舞的树", "云朵做的城堡", "机器人开花店",
    "彩色恐龙", "睡觉的小星星", "雨伞船", "背书包的小鱼"
  ];
  const twists = [
    "下雨天", "正在过生日", "旁边有一条河", "有三颗星星",
    "遇到彩虹", "在夜晚发光", "身边有朋友", "吹来大风",
    "地上有影子", "加一个惊喜礼物", "加一扇圆窗", "旁边有小路"
  ];
  const rules = [
    "只能用三种颜色", "要画一个很大的圆", "必须有一条弯线",
    "加五个小点点", "不能画直线太多", "最后加一个红色东西",
    "要有一个笑脸", "用粗笔画一部分", "画面要有高低", "加一块绿色"
  ];
  const palettes = [
    ["#22313f", "#e65f5c", "#f2c75c", "#4f9d80", "#5a91c8", "#9c6ade", "#ffffff", "#f49ac2"],
    ["#2f4858", "#ff7f50", "#ffd166", "#06d6a0", "#118ab2", "#ef476f", "#f7f7f2", "#7b2cbf"],
    ["#1d3557", "#e63946", "#f1fa8c", "#2a9d8f", "#457b9d", "#f4a261", "#ffffff", "#8d99ae"]
  ];

  const state = {
    round: 1,
    timeLeft: 90,
    score: 0,
    color: "#22313f",
    tool: "brush",
    drawing: false,
    lastPoint: null,
    strokes: 0,
    colorsUsed: new Set(),
    history: [],
    timerId: null,
    roundStarted: false,
    palette: palettes[0]
  };

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function saveHistory() {
    if (state.history.length >= 16) {
      state.history.shift();
    }
    state.history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  }

  function clearCanvas(save) {
    if (save) {
      saveHistory();
    }
    ctx.fillStyle = "#fffdf9";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawPaperTexture();
  }

  function drawPaperTexture() {
    ctx.save();
    ctx.globalAlpha = 0.14;
    for (let x = 22; x < canvas.width; x += 44) {
      ctx.fillStyle = x % 88 === 0 ? "#f2c75c" : "#8ec5c0";
      ctx.fillRect(x, 0, 1, canvas.height);
    }
    for (let y = 20; y < canvas.height; y += 40) {
      ctx.fillStyle = y % 80 === 0 ? "#d95c4c" : "#5a91c8";
      ctx.fillRect(0, y, canvas.width, 1);
    }
    ctx.restore();
  }

  function renderPalette() {
    els.palette.innerHTML = "";
    state.palette.forEach((color) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `swatch${color === state.color ? " is-active" : ""}`;
      btn.style.background = color;
      btn.setAttribute("aria-label", `选择颜色 ${color}`);
      btn.addEventListener("click", () => {
        state.color = color;
        renderPalette();
      });
      els.palette.appendChild(btn);
    });
  }

  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll(".tool-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.tool === tool);
    });
  }

  function updateHud() {
    els.roundText.textContent = `第 ${state.round} 轮`;
    els.timeText.textContent = String(state.timeLeft);
    els.scoreText.textContent = String(state.score);
  }

  function startTimer() {
    if (state.roundStarted) {
      return;
    }
    state.roundStarted = true;
    clearInterval(state.timerId);
    state.timerId = setInterval(() => {
      state.timeLeft -= 1;
      updateHud();
      if (state.timeLeft <= 0) {
        finishRound();
      }
    }, 1000);
  }

  function newRound() {
    clearInterval(state.timerId);
    state.roundStarted = false;
    state.timeLeft = 90;
    state.score = 0;
    state.strokes = 0;
    state.colorsUsed = new Set();
    state.history = [];
    state.palette = pick(palettes);
    state.color = state.palette[0];
    els.subjectText.textContent = pick(subjects);
    els.twistText.textContent = pick(twists);
    els.ruleText.textContent = pick(rules);
    els.resultPanel.hidden = true;
    setTool("brush");
    clearCanvas(false);
    renderPalette();
    updateHud();
  }

  function randomTool() {
    const tools = ["brush", "rainbow", "stamp", "eraser"];
    setTool(pick(tools));
    state.color = pick(state.palette);
    els.sizeRange.value = String(6 + Math.floor(Math.random() * 32));
    renderPalette();
  }

  function pointFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const clientX = event.clientX ?? event.touches?.[0]?.clientX;
    const clientY = event.clientY ?? event.touches?.[0]?.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height
    };
  }

  function drawStamp(point) {
    const size = Number(els.sizeRange.value) * 1.8;
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.fillStyle = state.color;
    ctx.strokeStyle = "#22313f";
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const angle = -Math.PI / 2 + i * (Math.PI * 2 / 5);
      const x = Math.cos(angle) * size;
      const y = Math.sin(angle) * size;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      const inner = angle + Math.PI / 5;
      ctx.lineTo(Math.cos(inner) * size * 0.45, Math.sin(inner) * size * 0.45);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function strokeTo(point) {
    if (!state.lastPoint) {
      state.lastPoint = point;
      return;
    }

    const size = Number(els.sizeRange.value);
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = state.tool === "eraser" ? size * 1.8 : size;
    ctx.strokeStyle = state.tool === "eraser" ? "#fffdf9" : state.color;

    if (state.tool === "rainbow") {
      const gradient = ctx.createLinearGradient(state.lastPoint.x, state.lastPoint.y, point.x, point.y);
      state.palette.slice(1, 6).forEach((color, index) => {
        gradient.addColorStop(index / 4, color);
      });
      ctx.strokeStyle = gradient;
    }

    ctx.beginPath();
    ctx.moveTo(state.lastPoint.x, state.lastPoint.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    ctx.restore();
    state.lastPoint = point;
  }

  function beginDraw(event) {
    event.preventDefault();
    startTimer();
    saveHistory();
    state.drawing = true;
    const point = pointFromEvent(event);
    state.lastPoint = point;
    state.strokes += 1;
    state.colorsUsed.add(state.color);

    if (state.tool === "stamp") {
      drawStamp(point);
      state.drawing = false;
      state.lastPoint = null;
      scoreActivity(8);
    }
  }

  function moveDraw(event) {
    if (!state.drawing) {
      return;
    }
    event.preventDefault();
    strokeTo(pointFromEvent(event));
    scoreActivity(1);
  }

  function endDraw() {
    state.drawing = false;
    state.lastPoint = null;
  }

  function scoreActivity(points) {
    state.score = Math.min(999, state.score + points);
    updateHud();
  }

  function estimateCoverage() {
    const sample = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let marked = 0;
    const total = Math.floor(sample.length / 4 / 32);
    for (let i = 0; i < sample.length; i += 4 * 32) {
      const r = sample[i];
      const g = sample[i + 1];
      const b = sample[i + 2];
      if (Math.abs(r - 255) + Math.abs(g - 253) + Math.abs(b - 249) > 28) {
        marked += 1;
      }
    }
    return marked / Math.max(1, total);
  }

  function finishRound() {
    clearInterval(state.timerId);
    state.roundStarted = false;
    const coverage = estimateCoverage();
    const variety = Math.min(6, state.colorsUsed.size) * 12;
    const coverageScore = Math.min(55, Math.round(coverage * 160));
    const strokeScore = Math.min(35, state.strokes * 3);
    state.score = Math.min(999, state.score + variety + coverageScore + strokeScore);
    updateHud();

    let title = "大胆小画家";
    if (state.score >= 240) {
      title = "神奇画画大师";
    } else if (state.score >= 150) {
      title = "创意小画家";
    }

    els.resultTitle.textContent = title;
    els.resultText.textContent = `用了 ${state.colorsUsed.size} 种颜色，画了 ${state.strokes} 笔。下一轮可以试试把题目里的三个要求都放进画面。`;
    els.resultPanel.hidden = false;
  }

  function undo() {
    const image = state.history.pop();
    if (!image) {
      return;
    }
    ctx.putImageData(image, 0, 0);
  }

  function saveImage() {
    const link = document.createElement("a");
    link.download = `random-drawing-round-${state.round}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  canvas.addEventListener("pointerdown", beginDraw);
  canvas.addEventListener("pointermove", moveDraw);
  window.addEventListener("pointerup", endDraw);
  canvas.addEventListener("pointerleave", endDraw);

  document.querySelectorAll(".tool-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });

  els.newRoundBtn.addEventListener("click", () => {
    state.round += 1;
    newRound();
  });
  els.randomToolBtn.addEventListener("click", randomTool);
  els.undoBtn.addEventListener("click", undo);
  els.clearBtn.addEventListener("click", () => clearCanvas(true));
  els.finishBtn.addEventListener("click", finishRound);
  els.saveBtn.addEventListener("click", saveImage);
  els.continueBtn.addEventListener("click", () => {
    els.resultPanel.hidden = true;
    startTimer();
  });

  newRound();
}());
