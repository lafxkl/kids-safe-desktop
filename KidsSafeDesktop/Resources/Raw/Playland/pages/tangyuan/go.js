const boardCanvas = document.getElementById("board");
const ctx = boardCanvas.getContext("2d");
const statusText = document.getElementById("statusText");
const turnText = document.getElementById("turnText");
const captureText = document.getElementById("captureText");
const scoreText = document.getElementById("scoreText");
const undoBtn = document.getElementById("undoBtn");
const hintBtn = document.getElementById("hintBtn");
const passBtn = document.getElementById("passBtn");
const restartBtn = document.getElementById("restartBtn");

const size = 9;
const empty = 0;
const human = 1;
const ai = 2;
const komi = 3.5;
const dirs = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

let board = createBoard();
let captures = { [human]: 0, [ai]: 0 };
let history = [];
let positionHashes = new Set([hashBoard(board)]);
let gameOver = false;
let waitingForAi = false;
let consecutivePasses = 0;
let hintCell = null;
let lastMove = null;
let wins = Number(localStorage.getItem("goWins") || 0);
let losses = Number(localStorage.getItem("goLosses") || 0);

function createBoard() {
  return Array.from({ length: size }, () => Array(size).fill(empty));
}

function cloneBoard(source) {
  return source.map((row) => row.slice());
}

function hashBoard(source) {
  return source.map((row) => row.join("")).join("/");
}

function cellMetrics() {
  const px = boardCanvas.width;
  const margin = px * 0.08;
  const gap = (px - margin * 2) / (size - 1);
  return { px, margin, gap, stone: gap * 0.38 };
}

function draw() {
  const { px, margin, gap, stone } = cellMetrics();
  ctx.clearRect(0, 0, px, px);

  const wood = ctx.createLinearGradient(0, 0, px, px);
  wood.addColorStop(0, "#f5d18a");
  wood.addColorStop(0.55, "#e0af62");
  wood.addColorStop(1, "#c98d45");
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, px, px);

  ctx.strokeStyle = "rgba(71, 44, 20, 0.74)";
  ctx.lineWidth = 2.2;
  for (let i = 0; i < size; i += 1) {
    const p = margin + i * gap;
    ctx.beginPath();
    ctx.moveTo(margin, p);
    ctx.lineTo(px - margin, p);
    ctx.moveTo(p, margin);
    ctx.lineTo(p, px - margin);
    ctx.stroke();
  }

  drawStar(2, 2);
  drawStar(6, 2);
  drawStar(4, 4);
  drawStar(2, 6);
  drawStar(6, 6);

  if (hintCell && !gameOver) {
    drawRing(hintCell[1], hintCell[0], "#2a82a8", gap * 0.32);
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (board[r][c]) drawStone(c, r, board[r][c], stone);
    }
  }

  if (lastMove) drawMarker(lastMove.c, lastMove.r, lastMove.piece);
}

function drawStar(c, r) {
  const { margin, gap } = cellMetrics();
  ctx.beginPath();
  ctx.fillStyle = "rgba(52, 33, 16, 0.88)";
  ctx.arc(margin + c * gap, margin + r * gap, gap * 0.095, 0, Math.PI * 2);
  ctx.fill();
}

function drawRing(c, r, color, radius) {
  const { margin, gap } = cellMetrics();
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.arc(margin + c * gap, margin + r * gap, radius, 0, Math.PI * 2);
  ctx.stroke();
}

function drawMarker(c, r, piece) {
  const { margin, gap } = cellMetrics();
  ctx.beginPath();
  ctx.strokeStyle = piece === human ? "rgba(255,255,255,0.84)" : "rgba(37,42,45,0.68)";
  ctx.lineWidth = 3;
  ctx.arc(margin + c * gap, margin + r * gap, gap * 0.13, 0, Math.PI * 2);
  ctx.stroke();
}

function drawStone(c, r, piece, radius) {
  const { margin, gap } = cellMetrics();
  const x = margin + c * gap;
  const y = margin + r * gap;
  const gradient = ctx.createRadialGradient(x - radius * 0.35, y - radius * 0.35, radius * 0.18, x, y, radius);

  if (piece === human) {
    gradient.addColorStop(0, "#686b70");
    gradient.addColorStop(0.36, "#202327");
    gradient.addColorStop(1, "#050607");
  } else {
    gradient.addColorStop(0, "#ffffff");
    gradient.addColorStop(0.46, "#f0eadf");
    gradient.addColorStop(1, "#c8bba5");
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
  captureText.textContent = `提子 ${captures[human]} : ${captures[ai]}`;
  scoreText.textContent = `胜 ${wins} / 负 ${losses}`;
  undoBtn.disabled = waitingForAi || history.length < 2 || gameOver;
  hintBtn.disabled = waitingForAi || gameOver;
  passBtn.disabled = waitingForAi || gameOver;
}

function nearestCell(event) {
  const rect = boardCanvas.getBoundingClientRect();
  const scale = boardCanvas.width / rect.width;
  const x = (event.clientX - rect.left) * scale;
  const y = (event.clientY - rect.top) * scale;
  const { margin, gap } = cellMetrics();
  const c = Math.round((x - margin) / gap);
  const r = Math.round((y - margin) / gap);
  if (!inside(r, c)) return null;
  const snapX = margin + c * gap;
  const snapY = margin + r * gap;
  if (Math.hypot(x - snapX, y - snapY) > gap * 0.5) return null;
  return [r, c];
}

function inside(r, c) {
  return r >= 0 && c >= 0 && r < size && c < size;
}

function opponent(piece) {
  return piece === human ? ai : human;
}

function groupAt(source, r, c) {
  const piece = source[r][c];
  const stack = [[r, c]];
  const stones = [];
  const liberties = new Set();
  const seen = new Set([`${r},${c}`]);

  while (stack.length) {
    const [cr, cc] = stack.pop();
    stones.push([cr, cc]);
    for (const [dr, dc] of dirs) {
      const nr = cr + dr;
      const nc = cc + dc;
      if (!inside(nr, nc)) continue;
      if (source[nr][nc] === empty) {
        liberties.add(`${nr},${nc}`);
      } else if (source[nr][nc] === piece && !seen.has(`${nr},${nc}`)) {
        seen.add(`${nr},${nc}`);
        stack.push([nr, nc]);
      }
    }
  }

  return { stones, liberties };
}

function simulateMove(r, c, piece) {
  if (!inside(r, c) || board[r][c] !== empty) return { legal: false, reason: "这里已经有棋子了。" };

  const next = cloneBoard(board);
  next[r][c] = piece;
  const captured = [];

  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (inside(nr, nc) && next[nr][nc] === opponent(piece)) {
      const group = groupAt(next, nr, nc);
      if (group.liberties.size === 0) {
        for (const [gr, gc] of group.stones) {
          next[gr][gc] = empty;
          captured.push([gr, gc]);
        }
      }
    }
  }

  if (groupAt(next, r, c).liberties.size === 0) return { legal: false, reason: "这手没有气，不能这样下。" };
  if (positionHashes.has(hashBoard(next))) return { legal: false, reason: "这手会重复以前的局面。" };
  return { legal: true, board: next, captured };
}

function commitMove(r, c, piece, result) {
  history.push({
    board: cloneBoard(board),
    captures: { ...captures },
    consecutivePasses,
    lastMove: lastMove ? { ...lastMove } : null,
  });

  board = result.board;
  captures[piece] += result.captured.length;
  consecutivePasses = 0;
  hintCell = null;
  lastMove = { r, c, piece };
  rebuildHashes();
  draw();
}

function handleHumanMove(r, c) {
  if (gameOver || waitingForAi) return;
  const result = simulateMove(r, c, human);
  if (!result.legal) {
    updateHud(result.reason);
    draw();
    return;
  }

  commitMove(r, c, human, result);
  waitingForAi = true;
  updateHud(result.captured.length ? `你提掉了 ${result.captured.length} 颗白子。` : "电脑正在找活路。");
  setTimeout(aiMove, 360);
}

function aiMove() {
  const move = bestAiMove();
  if (!move) {
    passTurn(ai, true);
    return;
  }

  const result = simulateMove(move[0], move[1], ai);
  if (!result.legal) {
    passTurn(ai, true);
    return;
  }

  commitMove(move[0], move[1], ai, result);
  waitingForAi = false;
  updateHud(result.captured.length ? `电脑提掉了 ${result.captured.length} 颗黑子。` : "轮到你了，找地盘大的地方落子。");
  draw();
}

function passTurn(piece, fromAi = false) {
  if (gameOver) return;
  history.push({
    board: cloneBoard(board),
    captures: { ...captures },
    consecutivePasses,
    lastMove: lastMove ? { ...lastMove } : null,
  });

  consecutivePasses += 1;
  hintCell = null;
  lastMove = null;

  if (consecutivePasses >= 2 || emptyCount() === 0) {
    finishByScore();
    return;
  }

  if (piece === human) {
    waitingForAi = true;
    updateHud("你选择停一手，电脑继续下。");
    setTimeout(aiMove, 320);
  } else {
    waitingForAi = false;
    updateHud(fromAi ? "电脑停一手，轮到你。" : "轮到你。");
  }
  draw();
}

function bestAiMove() {
  const candidates = legalCandidates(ai);
  let best = null;
  let bestScore = -Infinity;

  for (const [r, c] of candidates) {
    const result = simulateMove(r, c, ai);
    if (!result.legal) continue;
    const score = evaluateMove(result.board, r, c, ai, result.captured.length);
    if (score > bestScore) {
      bestScore = score;
      best = [r, c];
    }
  }

  return bestScore < 8 && history.length > 20 ? null : best;
}

function bestHumanMove() {
  const candidates = legalCandidates(human);
  let best = null;
  let bestScore = -Infinity;

  for (const [r, c] of candidates) {
    const result = simulateMove(r, c, human);
    if (!result.legal) continue;
    const score = evaluateMove(result.board, r, c, human, result.captured.length);
    if (score > bestScore) {
      bestScore = score;
      best = [r, c];
    }
  }

  return best;
}

function legalCandidates(piece) {
  const cells = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (board[r][c] === empty && hasNeighborInterest(r, c)) {
        const result = simulateMove(r, c, piece);
        if (result.legal) cells.push([r, c]);
      }
    }
  }
  if (!cells.length && board[4][4] === empty && simulateMove(4, 4, piece).legal) return [[4, 4]];
  return cells.sort((a, b) => distanceToCenter(a) - distanceToCenter(b));
}

function hasNeighborInterest(r, c) {
  if (history.length < 2) return true;
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const nr = r + dr;
      const nc = c + dc;
      if (inside(nr, nc) && board[nr][nc] !== empty) return true;
    }
  }
  return r === 0 || c === 0 || r === size - 1 || c === size - 1;
}

function evaluateMove(source, r, c, piece, capturedCount) {
  const other = opponent(piece);
  const group = groupAt(source, r, c);
  let pressure = 0;
  let friendly = 0;

  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (!inside(nr, nc)) continue;
    if (source[nr][nc] === piece) friendly += 1;
    if (source[nr][nc] === other) {
      const enemyGroup = groupAt(source, nr, nc);
      pressure += Math.max(0, 5 - enemyGroup.liberties.size) * enemyGroup.stones.length;
    }
  }

  const edge = r === 0 || c === 0 || r === size - 1 || c === size - 1 ? 2 : 0;
  const center = 7 - distanceToCenter([r, c]);
  const safety = group.liberties.size * 4;
  const captureValue = capturedCount * 22;
  const randomNudge = Math.random() * 2;

  return captureValue + pressure * 6 + friendly * 5 + safety + center - edge + randomNudge;
}

function distanceToCenter([r, c]) {
  return Math.abs(4 - r) + Math.abs(4 - c);
}

function emptyCount() {
  return board.flat().filter((cell) => cell === empty).length;
}

function scoreBoard() {
  const seen = new Set();
  const scores = { [human]: 0, [ai]: komi };

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (board[r][c] === human) scores[human] += 1;
      if (board[r][c] === ai) scores[ai] += 1;
      if (board[r][c] !== empty || seen.has(`${r},${c}`)) continue;

      const region = [];
      const borders = new Set();
      const stack = [[r, c]];
      seen.add(`${r},${c}`);

      while (stack.length) {
        const [cr, cc] = stack.pop();
        region.push([cr, cc]);
        for (const [dr, dc] of dirs) {
          const nr = cr + dr;
          const nc = cc + dc;
          if (!inside(nr, nc)) continue;
          if (board[nr][nc] === empty && !seen.has(`${nr},${nc}`)) {
            seen.add(`${nr},${nc}`);
            stack.push([nr, nc]);
          } else if (board[nr][nc] !== empty) {
            borders.add(board[nr][nc]);
          }
        }
      }

      if (borders.size === 1) scores[[...borders][0]] += region.length;
    }
  }

  return scores;
}

function finishByScore() {
  gameOver = true;
  waitingForAi = false;
  const scores = scoreBoard();
  const black = scores[human];
  const white = scores[ai];
  if (black > white) {
    wins += 1;
    updateHud(`数地结束：黑 ${black} 目，白 ${white} 目，你赢了。`);
  } else {
    losses += 1;
    updateHud(`数地结束：黑 ${black} 目，白 ${white} 目，电脑赢了。`);
  }
  localStorage.setItem("goWins", String(wins));
  localStorage.setItem("goLosses", String(losses));
  draw();
}

function undo() {
  if (waitingForAi || history.length < 2 || gameOver) return;
  history.pop();
  const previous = history.pop();
  if (!previous) return;

  board = cloneBoard(previous.board);
  captures = { ...previous.captures };
  consecutivePasses = previous.consecutivePasses;
  lastMove = previous.lastMove ? { ...previous.lastMove } : null;
  hintCell = null;
  gameOver = false;
  waitingForAi = false;
  rebuildHashes();
  updateHud("已悔棋一轮，继续下黑棋。");
  draw();
}

function rebuildHashes() {
  positionHashes = new Set();
  for (const item of history) positionHashes.add(hashBoard(item.board));
  positionHashes.add(hashBoard(board));
}

function showHint() {
  if (waitingForAi || gameOver) return;
  hintCell = bestHumanMove();
  updateHud(hintCell ? "蓝圈是推荐落点，想围地或提子都可以试试。" : "暂时没有好点，可以停一手数地。");
  draw();
}

function restart() {
  board = createBoard();
  captures = { [human]: 0, [ai]: 0 };
  history = [];
  positionHashes = new Set([hashBoard(board)]);
  gameOver = false;
  waitingForAi = false;
  consecutivePasses = 0;
  hintCell = null;
  lastMove = null;
  updateHud("你执黑棋先手，围地盘，也要小心被提子。");
  draw();
}

boardCanvas.addEventListener("click", (event) => {
  const cell = nearestCell(event);
  if (cell) handleHumanMove(cell[0], cell[1]);
});

undoBtn.addEventListener("click", undo);
hintBtn.addEventListener("click", showHint);
passBtn.addEventListener("click", () => passTurn(human));
restartBtn.addEventListener("click", restart);

restart();
