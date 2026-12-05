const boardCanvas = document.getElementById("board");
const ctx = boardCanvas.getContext("2d");
const statusText = document.getElementById("statusText");
const turnText = document.getElementById("turnText");
const scoreText = document.getElementById("scoreText");
const undoBtn = document.getElementById("undoBtn");
const hintBtn = document.getElementById("hintBtn");
const restartBtn = document.getElementById("restartBtn");

const size = 15;
const human = 1;
const ai = 2;
const dirs = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

let board = createBoard();
let history = [];
let gameOver = false;
let waitingForAi = false;
let hintCell = null;
let wins = Number(localStorage.getItem("gomokuWins") || 0);
let losses = Number(localStorage.getItem("gomokuLosses") || 0);

function createBoard() {
  return Array.from({ length: size }, () => Array(size).fill(0));
}

function cellMetrics() {
  const px = boardCanvas.width;
  const margin = px * 0.065;
  const gap = (px - margin * 2) / (size - 1);
  return { px, margin, gap, stone: gap * 0.39 };
}

function draw() {
  const { px, margin, gap, stone } = cellMetrics();
  ctx.clearRect(0, 0, px, px);

  const wood = ctx.createLinearGradient(0, 0, px, px);
  wood.addColorStop(0, "#f4cd88");
  wood.addColorStop(0.58, "#e2af62");
  wood.addColorStop(1, "#ca8f48");
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, px, px);

  ctx.strokeStyle = "rgba(79, 50, 23, 0.72)";
  ctx.lineWidth = 2;
  for (let i = 0; i < size; i += 1) {
    const p = margin + i * gap;
    ctx.beginPath();
    ctx.moveTo(margin, p);
    ctx.lineTo(px - margin, p);
    ctx.moveTo(p, margin);
    ctx.lineTo(p, px - margin);
    ctx.stroke();
  }

  drawStar(3, 3);
  drawStar(11, 3);
  drawStar(7, 7);
  drawStar(3, 11);
  drawStar(11, 11);

  if (hintCell && !gameOver) {
    const [r, c] = hintCell;
    drawRing(c, r, "#2a82a8");
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (board[r][c]) {
        drawStone(c, r, board[r][c], stone);
      }
    }
  }
}

function drawStar(c, r) {
  const { margin, gap } = cellMetrics();
  ctx.beginPath();
  ctx.fillStyle = "rgba(55, 35, 18, 0.86)";
  ctx.arc(margin + c * gap, margin + r * gap, gap * 0.11, 0, Math.PI * 2);
  ctx.fill();
}

function drawRing(c, r, color) {
  const { margin, gap } = cellMetrics();
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.arc(margin + c * gap, margin + r * gap, gap * 0.34, 0, Math.PI * 2);
  ctx.stroke();
}

function drawStone(c, r, piece, radius) {
  const { margin, gap } = cellMetrics();
  const x = margin + c * gap;
  const y = margin + r * gap;
  const gradient = ctx.createRadialGradient(x - radius * 0.35, y - radius * 0.35, radius * 0.18, x, y, radius);

  if (piece === human) {
    gradient.addColorStop(0, "#65686c");
    gradient.addColorStop(0.35, "#202327");
    gradient.addColorStop(1, "#050607");
  } else {
    gradient.addColorStop(0, "#ffffff");
    gradient.addColorStop(0.45, "#f1eadf");
    gradient.addColorStop(1, "#c9bca7");
  }

  ctx.beginPath();
  ctx.fillStyle = gradient;
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = piece === human ? "rgba(255,255,255,0.2)" : "rgba(88,69,45,0.35)";
  ctx.stroke();
}

function updateHud(message) {
  statusText.textContent = message;
  turnText.textContent = gameOver ? "本局结束" : waitingForAi ? "白棋思考" : "黑棋行动";
  scoreText.textContent = `胜 ${wins} / 负 ${losses}`;
  undoBtn.disabled = waitingForAi || history.length < 2 || gameOver;
  hintBtn.disabled = waitingForAi || gameOver;
}

function nearestCell(event) {
  const rect = boardCanvas.getBoundingClientRect();
  const scale = boardCanvas.width / rect.width;
  const x = (event.clientX - rect.left) * scale;
  const y = (event.clientY - rect.top) * scale;
  const { margin, gap } = cellMetrics();
  const c = Math.round((x - margin) / gap);
  const r = Math.round((y - margin) / gap);
  if (r < 0 || c < 0 || r >= size || c >= size) return null;
  const snapX = margin + c * gap;
  const snapY = margin + r * gap;
  if (Math.hypot(x - snapX, y - snapY) > gap * 0.48) return null;
  return [r, c];
}

function place(r, c, piece) {
  board[r][c] = piece;
  history.push({ r, c, piece });
  hintCell = null;
}

function handleMove(r, c) {
  if (gameOver || waitingForAi || board[r][c]) return;
  place(r, c, human);
  draw();

  if (checkWin(r, c, human)) {
    finish("你赢了，黑棋连成五子。", human);
    return;
  }

  if (isFull()) {
    finish("棋盘下满了，这局平手。", 0);
    return;
  }

  waitingForAi = true;
  updateHud("电脑正在想下一步。");
  setTimeout(aiMove, 320);
}

function aiMove() {
  const [r, c] = bestMove();
  place(r, c, ai);
  waitingForAi = false;

  if (checkWin(r, c, ai)) {
    finish("电脑连成五子了，再来一局抢回来。", ai);
    return;
  }

  if (isFull()) {
    finish("棋盘下满了，这局平手。", 0);
    return;
  }

  updateHud("轮到你了，找机会连五，也要小心电脑的白棋。");
  draw();
}

function bestMove() {
  const candidates = candidateCells();
  let best = candidates[0] || [7, 7];
  let bestScore = -Infinity;

  for (const [r, c] of candidates) {
    board[r][c] = ai;
    const attack = scoreCell(r, c, ai);
    const aiWins = checkWin(r, c, ai);
    board[r][c] = 0;

    board[r][c] = human;
    const defend = scoreCell(r, c, human);
    const humanWins = checkWin(r, c, human);
    board[r][c] = 0;

    const center = 18 - Math.abs(7 - r) - Math.abs(7 - c);
    let score = attack * 1.08 + defend * 1.18 + center;
    if (aiWins) score += 1000000;
    if (humanWins) score += 850000;

    if (score > bestScore) {
      bestScore = score;
      best = [r, c];
    }
  }

  return best;
}

function candidateCells() {
  if (history.length === 0) return [[7, 7]];
  const seen = new Set();
  const cells = [];

  for (const move of history) {
    for (let dr = -2; dr <= 2; dr += 1) {
      for (let dc = -2; dc <= 2; dc += 1) {
        const r = move.r + dr;
        const c = move.c + dc;
        const key = `${r},${c}`;
        if (r >= 0 && c >= 0 && r < size && c < size && !board[r][c] && !seen.has(key)) {
          seen.add(key);
          cells.push([r, c]);
        }
      }
    }
  }

  return cells.sort((a, b) => distanceToCenter(a) - distanceToCenter(b));
}

function distanceToCenter([r, c]) {
  return Math.abs(7 - r) + Math.abs(7 - c);
}

function scoreCell(r, c, piece) {
  let total = 0;
  for (const [dr, dc] of dirs) {
    const a = countLine(r, c, dr, dc, piece);
    const b = countLine(r, c, -dr, -dc, piece);
    const count = a.count + b.count + 1;
    const open = a.open + b.open;
    total += patternScore(count, open);
  }
  return total;
}

function countLine(r, c, dr, dc, piece) {
  let count = 0;
  let nr = r + dr;
  let nc = c + dc;

  while (nr >= 0 && nc >= 0 && nr < size && nc < size && board[nr][nc] === piece) {
    count += 1;
    nr += dr;
    nc += dc;
  }

  const open = nr >= 0 && nc >= 0 && nr < size && nc < size && board[nr][nc] === 0 ? 1 : 0;
  return { count, open };
}

function patternScore(count, open) {
  if (count >= 5) return 1000000;
  if (count === 4 && open === 2) return 120000;
  if (count === 4 && open === 1) return 18000;
  if (count === 3 && open === 2) return 7000;
  if (count === 3 && open === 1) return 900;
  if (count === 2 && open === 2) return 480;
  if (count === 2 && open === 1) return 90;
  if (count === 1 && open === 2) return 24;
  return 6;
}

function checkWin(r, c, piece) {
  return dirs.some(([dr, dc]) => {
    const total = countLine(r, c, dr, dc, piece).count + countLine(r, c, -dr, -dc, piece).count + 1;
    return total >= 5;
  });
}

function isFull() {
  return board.every((row) => row.every(Boolean));
}

function finish(message, winner) {
  gameOver = true;
  waitingForAi = false;
  if (winner === human) wins += 1;
  if (winner === ai) losses += 1;
  localStorage.setItem("gomokuWins", String(wins));
  localStorage.setItem("gomokuLosses", String(losses));
  updateHud(message);
  draw();
}

function restart() {
  board = createBoard();
  history = [];
  gameOver = false;
  waitingForAi = false;
  hintCell = null;
  updateHud("你执黑棋先手，点击棋盘下子。");
  draw();
}

function undo() {
  if (waitingForAi || history.length < 2 || gameOver) return;
  for (let i = 0; i < 2; i += 1) {
    const move = history.pop();
    if (move) board[move.r][move.c] = 0;
  }
  hintCell = null;
  updateHud("已悔棋一步，继续下黑棋。");
  draw();
}

function showHint() {
  if (waitingForAi || gameOver) return;
  hintCell = bestHumanMove();
  updateHud("蓝圈是推荐落点，你也可以自己选更喜欢的位置。");
  draw();
}

function bestHumanMove() {
  const candidates = candidateCells();
  let best = candidates[0] || [7, 7];
  let bestScore = -Infinity;
  for (const [r, c] of candidates) {
    board[r][c] = human;
    const attack = scoreCell(r, c, human);
    const winsNow = checkWin(r, c, human);
    board[r][c] = 0;

    board[r][c] = ai;
    const block = scoreCell(r, c, ai);
    const aiWins = checkWin(r, c, ai);
    board[r][c] = 0;

    let score = attack * 1.12 + block + (18 - distanceToCenter([r, c]));
    if (winsNow) score += 1000000;
    if (aiWins) score += 850000;
    if (score > bestScore) {
      bestScore = score;
      best = [r, c];
    }
  }
  return best;
}

boardCanvas.addEventListener("click", (event) => {
  const cell = nearestCell(event);
  if (cell) handleMove(cell[0], cell[1]);
});

undoBtn.addEventListener("click", undo);
hintBtn.addEventListener("click", showHint);
restartBtn.addEventListener("click", restart);

restart();
