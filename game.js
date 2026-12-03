'use strict';

/* =====================================================================
   Stackfall: a falling-block puzzle game built for phones.
   Everything lives in this one file: rules, drawing, touch controls.
   ===================================================================== */

// ---------- Board and pieces ----------

const COLS = 10;
const VISIBLE_ROWS = 20;
const HIDDEN_ROWS = 2;              // rows above the screen where pieces appear
const ROWS = VISIBLE_ROWS + HIDDEN_ROWS;

const TYPES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];

const COLORS = {
  I: '#3ad6f0',
  J: '#4c6bff',
  L: '#ff9a3c',
  O: '#ffd84f',
  S: '#4fe07a',
  T: '#b061ff',
  Z: '#ff5a7a',
};

// Each piece in its starting orientation.
const SHAPES = {
  I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
  J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
  L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
  O: [[1, 1], [1, 1]],
  S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
  T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
  Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
};

function rotateMatrixCW(m) {
  return m[0].map((_, c) => m.map(row => row[c]).reverse());
}

// For every piece, the list of filled cells [x, y] in each of the 4 rotations.
const CELLS = {};
for (const t of TYPES) {
  CELLS[t] = [];
  let m = SHAPES[t];
  for (let r = 0; r < 4; r++) {
    const cells = [];
    m.forEach((row, y) => row.forEach((v, x) => { if (v) cells.push([x, y]); }));
    CELLS[t].push(cells);
    m = rotateMatrixCW(m);
  }
}

// "Wall kicks": when a rotation is blocked, these nudges are tried in order,
// so a piece can rotate next to a wall or tuck into a gap. Values are
// [x, y] with y pointing up, as in the standard rotation tables.
const KICKS = {
  normal: {
    '01': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '10': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '12': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '21': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '23': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '32': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '30': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '03': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  },
  I: {
    '01': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '10': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '12': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    '21': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '23': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    '32': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    '30': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    '03': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  },
};

// ---------- Timing and scoring rules ----------

const LOCK_DELAY = 500;       // ms a piece can rest on the stack before it locks
const MAX_LOCK_RESETS = 15;   // moves/rotations that restart the lock timer
const CLEAR_ANIM = 220;       // ms the cleared rows flash
const LINES_PER_LEVEL = 10;
const LINE_POINTS = [0, 100, 300, 500, 800];

// Milliseconds per row of falling. Level 1 is one row per second and it
// speeds up every level until pieces drop almost instantly around level 20.
function gravityInterval(level) {
  const seconds = Math.pow(0.8 - (level - 1) * 0.007, level - 1);
  return Math.max(seconds * 1000, 1);
}

// ---------- Saved settings ----------

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('stackfall.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('stackfall.' + key, JSON.stringify(value)); } catch { /* private mode */ }
  },
};

let best = store.get('best', 0);
let vibrationOn = store.get('vibration', true);

// Difficulty only changes the starting speed: the game begins at a higher
// level and keeps speeding up from there.
const DIFFICULTIES = {
  easy:   { label: 'Easy',   startLevel: 1 },
  medium: { label: 'Medium', startLevel: 4 },
  hard:   { label: 'Hard',   startLevel: 7 },
};
let difficulty = store.get('difficulty', 'easy');
if (!DIFFICULTIES[difficulty]) difficulty = 'easy';

function haptic(ms) {
  if (vibrationOn && navigator.vibrate) navigator.vibrate(ms);
}

// ---------- Game state ----------

let state = 'menu';           // menu | playing | paused | over
let grid;                     // grid[y][x] = piece type letter or null
let piece;                    // { type, rot, x, y }
let pieceId = 0;              // increases with every new piece
let queue;                    // upcoming pieces
let holdType;
let holdUsed;
let score, lines, level, startLevel, combo, backToBack;
let gravityTimer, lockTimer, lockResets, lowestY;
let clearingRows = [];
let clearTimer = 0;
let softDropKey = false;      // keyboard down arrow held

function newGame() {
  grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  queue = [];
  fillQueue();
  holdType = null;
  holdUsed = false;
  score = 0;
  lines = 0;
  startLevel = DIFFICULTIES[difficulty].startLevel;
  level = startLevel;
  combo = -1;
  backToBack = false;
  clearingRows = [];
  clearTimer = 0;
  softDropKey = false;
  state = 'playing';
  spawn(queue.shift());
  fillQueue();
  updateHud();
  drawSidePieces();
  checkDanger();
  showOverlay(null);
  lastTime = performance.now();
  keepScreenOn(true);
}

// "7-bag": every set of 7 pieces contains each shape once, in random order,
// so you never wait forever for a long piece.
function fillQueue() {
  while (queue.length < 7) {
    const bag = TYPES.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    queue.push(...bag);
  }
}

function spawn(type) {
  piece = { type, rot: 0, x: type === 'O' ? 4 : 3, y: 0 };
  pieceId++;
  gravityTimer = 0;
  lockTimer = 0;
  lockResets = 0;
  if (collides(piece.type, piece.rot, piece.x, piece.y)) {
    gameOver();
    return;
  }
  // Step down once so the piece shows at the top of the visible board.
  if (!collides(piece.type, piece.rot, piece.x, piece.y + 1)) piece.y++;
  lowestY = piece.y;
}

function collides(type, rot, x, y) {
  for (const [cx, cy] of CELLS[type][rot]) {
    const bx = x + cx;
    const by = y + cy;
    if (bx < 0 || bx >= COLS || by >= ROWS) return true;
    if (by >= 0 && grid[by][bx]) return true;
  }
  return false;
}

function isGrounded() {
  return collides(piece.type, piece.rot, piece.x, piece.y + 1);
}

// Moving or rotating a piece that is resting on the stack gives you a bit
// more time before it locks, up to a limit.
function afterSuccessfulMove() {
  if (isGrounded() && lockResets < MAX_LOCK_RESETS) {
    lockTimer = 0;
    lockResets++;
  }
}

function canAct() {
  return state === 'playing' && clearTimer <= 0 && piece;
}

function move(dx) {
  if (!canAct()) return false;
  if (collides(piece.type, piece.rot, piece.x + dx, piece.y)) return false;
  piece.x += dx;
  afterSuccessfulMove();
  return true;
}

function stepDown() {
  if (collides(piece.type, piece.rot, piece.x, piece.y + 1)) return false;
  piece.y++;
  if (piece.y > lowestY) {
    lowestY = piece.y;
    lockResets = 0;
  }
  return true;
}

function softDrop() {
  if (!canAct()) return false;
  if (!stepDown()) return false;
  score += 1;
  gravityTimer = 0;
  updateHud();
  return true;
}

function rotate(dir) {
  if (!canAct() || piece.type === 'O') return false;
  const from = piece.rot;
  const to = (from + dir + 4) % 4;
  const kicks = (piece.type === 'I' ? KICKS.I : KICKS.normal)['' + from + to];
  for (const [kx, ky] of kicks) {
    if (!collides(piece.type, to, piece.x + kx, piece.y - ky)) {
      piece.x += kx;
      piece.y -= ky;
      piece.rot = to;
      if (piece.y > lowestY) { lowestY = piece.y; lockResets = 0; }
      afterSuccessfulMove();
      return true;
    }
  }
  return false;
}

function ghostY() {
  let y = piece.y;
  while (!collides(piece.type, piece.rot, piece.x, y + 1)) y++;
  return y;
}

function hardDrop() {
  if (!canAct()) return;
  const target = ghostY();
  score += (target - piece.y) * 2;
  piece.y = target;
  lockPiece();
}

function hold() {
  if (!canAct() || holdUsed) return;
  const current = piece.type;
  if (holdType) {
    spawn(holdType);
  } else {
    spawn(queue.shift());
    fillQueue();
  }
  holdType = current;
  holdUsed = true;
  haptic(10);
  drawSidePieces();
}

function lockPiece() {
  let allHidden = true;
  for (const [cx, cy] of CELLS[piece.type][piece.rot]) {
    const by = piece.y + cy;
    if (by >= 0) grid[by][piece.x + cx] = piece.type;
    if (by >= HIDDEN_ROWS) allHidden = false;
  }
  piece = null;
  haptic(12);

  // A piece that locks completely above the board ends the game.
  if (allHidden) {
    gameOver();
    return;
  }

  const full = [];
  for (let y = 0; y < ROWS; y++) {
    if (grid[y].every(Boolean)) full.push(y);
  }

  if (full.length) {
    scoreLines(full.length);
    clearingRows = full;
    clearTimer = CLEAR_ANIM;
    haptic(full.length === 4 ? [20, 40, 30] : 25);
  } else {
    combo = -1;
    nextPiece();
  }
  updateHud();
}

function scoreLines(n) {
  let points = LINE_POINTS[n] * level;
  const messages = [];

  if (n === 4) {
    if (backToBack) {
      points = Math.floor(points * 1.5);
      messages.push('Back-to-back!');
    }
    backToBack = true;
    messages.unshift('4 LINES!');
  } else {
    backToBack = false;
    if (n > 1) messages.unshift(n + ' lines');
  }

  combo++;
  if (combo > 0) {
    points += 50 * combo * level;
    messages.push('Combo ×' + combo);
  }

  score += points;
  lines += n;
  const newLevel = startLevel + Math.floor(lines / LINES_PER_LEVEL);
  if (newLevel > level) {
    level = newLevel;
    messages.push('Level ' + level);
  }
  if (messages.length) showToast(messages.join('\n'));
}

function finishClear() {
  for (const y of clearingRows) {
    grid.splice(y, 1);
    grid.unshift(Array(COLS).fill(null));
  }
  clearingRows = [];
  clearTimer = 0;
  nextPiece();
}

function nextPiece() {
  spawn(queue.shift());
  fillQueue();
  holdUsed = false;
  drawSidePieces();
  checkDanger();
}

function gameOver() {
  state = 'over';
  piece = null;
  gesture = null;
  keepScreenOn(false);
  const isBest = score > best;
  if (isBest) {
    best = score;
    store.set('best', best);
  }
  haptic([40, 60, 80]);
  $('finalScore').textContent = score.toLocaleString();
  $('finalLevel').textContent = level;
  $('finalLines').textContent = lines;
  $('finalBest').textContent = best.toLocaleString();
  $('newBest').classList.toggle('hidden', !isBest || score === 0);
  $('bestStart').textContent = best.toLocaleString();
  draw();
  setTimeout(() => showOverlay('overScreen'), 450);
}

function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  gesture = null;
  softDropKey = false;
  keyRepeat.dir = 0;
  keepScreenOn(false);
  showOverlay('pauseScreen');
}

function resume() {
  if (state !== 'paused') return;
  state = 'playing';
  showOverlay(null);
  keepScreenOn(true);
  lastTime = performance.now();
}

// ---------- Main loop ----------

let lastTime = performance.now();

function update(dt) {
  if (state !== 'playing') return;

  if (clearTimer > 0) {
    clearTimer -= dt;
    if (clearTimer <= 0) finishClear();
    return;
  }
  if (!piece) return;

  updateKeyRepeat(dt);

  // Gravity: the piece falls one row every `interval` milliseconds.
  let interval = gravityInterval(level);
  if (softDropKey) interval = Math.min(interval, 35);
  gravityTimer += dt;
  while (gravityTimer >= interval) {
    gravityTimer -= interval;
    if (!stepDown()) { gravityTimer = 0; break; }
    if (softDropKey) score += 1;
  }
  if (softDropKey) updateHud();

  // Lock delay: once resting on the stack, the piece locks after a moment.
  if (isGrounded()) {
    lockTimer += dt;
    if (lockTimer >= LOCK_DELAY) lockPiece();
  } else {
    lockTimer = 0;
  }
}

function loop(now) {
  const dt = Math.min(now - lastTime, 50);
  lastTime = now;
  update(dt);
  if (state === 'playing') draw();
  requestAnimationFrame(loop);
}

// ---------- Drawing ----------

const $ = id => document.getElementById(id);
const boardCanvas = $('board');
const bctx = boardCanvas.getContext('2d');
const holdCanvas = $('holdCanvas');
const nextCanvas = $('nextCanvas');
const playfield = $('playfield');

let cell = 30;    // size of one block in CSS pixels, set by resize()

function setupCanvas(canvas, width, height) {
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function resize() {
  const pad = 4;
  const w = playfield.clientWidth - pad * 2;
  const h = playfield.clientHeight - pad * 2;
  cell = Math.max(8, Math.floor(Math.min(w / COLS, h / VISIBLE_ROWS)));
  setupCanvas(boardCanvas, cell * COLS, cell * VISIBLE_ROWS);

  for (const c of [holdCanvas, nextCanvas]) {
    c.style.width = '';
    c.style.height = '';
    const r = c.getBoundingClientRect();
    setupCanvas(c, Math.floor(r.width), Math.floor(r.height));
  }
  draw();
  drawSidePieces();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBlock(ctx, x, y, size, color) {
  const inset = Math.max(1, size * 0.05);
  const s = size - inset * 2;
  const r = size * 0.18;
  roundRect(ctx, x + inset, y + inset, s, s, r);
  ctx.fillStyle = color;
  ctx.fill();
  const shine = ctx.createLinearGradient(0, y, 0, y + size);
  shine.addColorStop(0, 'rgba(255,255,255,0.35)');
  shine.addColorStop(0.45, 'rgba(255,255,255,0.05)');
  shine.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = shine;
  ctx.fill();
}

function drawGhostBlock(ctx, x, y, size, color) {
  const inset = Math.max(1.5, size * 0.08);
  const s = size - inset * 2;
  roundRect(ctx, x + inset, y + inset, s, s, size * 0.16);
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = Math.max(1.5, size * 0.06);
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function draw() {
  const W = cell * COLS;
  const H = cell * VISIBLE_ROWS;
  const ctx = bctx;

  ctx.fillStyle = '#0f1328';
  ctx.fillRect(0, 0, W, H);

  // Faint grid lines.
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 1; x < COLS; x++) { ctx.moveTo(x * cell + 0.5, 0); ctx.lineTo(x * cell + 0.5, H); }
  for (let y = 1; y < VISIBLE_ROWS; y++) { ctx.moveTo(0, y * cell + 0.5); ctx.lineTo(W, y * cell + 0.5); }
  ctx.stroke();

  if (!grid) return;

  // Blocks already on the board.
  for (let y = HIDDEN_ROWS; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const t = grid[y][x];
      if (t) drawBlock(ctx, x * cell, (y - HIDDEN_ROWS) * cell, cell, COLORS[t]);
    }
  }

  // Rows being cleared flash white.
  if (clearingRows.length) {
    ctx.fillStyle = `rgba(255,255,255,${Math.max(0, clearTimer / CLEAR_ANIM) * 0.85})`;
    for (const y of clearingRows) {
      ctx.fillRect(0, (y - HIDDEN_ROWS) * cell, W, cell);
    }
  }

  if (piece && state !== 'over') {
    const cells = CELLS[piece.type][piece.rot];
    const color = COLORS[piece.type];

    // Ghost: where the piece will land.
    const gy = ghostY();
    if (gy !== piece.y) {
      for (const [cx, cy] of cells) {
        const y = gy + cy - HIDDEN_ROWS;
        if (y >= 0) drawGhostBlock(ctx, (piece.x + cx) * cell, y * cell, cell, color);
      }
    }

    // The falling piece. It dims a little while it is about to lock.
    const fade = isGrounded() ? 1 - (lockTimer / LOCK_DELAY) * 0.35 : 1;
    ctx.globalAlpha = fade;
    for (const [cx, cy] of cells) {
      const y = piece.y + cy - HIDDEN_ROWS;
      if (y >= 0) drawBlock(ctx, (piece.x + cx) * cell, y * cell, cell, color);
    }
    ctx.globalAlpha = 1;
  }
}

// Draws a small piece centred in a box (used for HOLD and NEXT).
function drawMini(ctx, type, bx, by, bw, bh, size, dim) {
  const cells = CELLS[type][0];
  const xs = cells.map(c => c[0]);
  const ys = cells.map(c => c[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = (maxX - minX + 1) * size;
  const h = (maxY - minY + 1) * size;
  const ox = bx + (bw - w) / 2 - minX * size;
  const oy = by + (bh - h) / 2 - minY * size;
  ctx.globalAlpha = dim ? 0.35 : 1;
  for (const [cx, cy] of cells) drawBlock(ctx, ox + cx * size, oy + cy * size, size, COLORS[type]);
  ctx.globalAlpha = 1;
}

function drawSidePieces() {
  const hctx = holdCanvas.getContext('2d');
  const hw = parseFloat(holdCanvas.style.width) || 0;
  const hh = parseFloat(holdCanvas.style.height) || 0;
  hctx.clearRect(0, 0, hw, hh);
  if (holdType) {
    const size = Math.min(hw / 4.4, hh / 2.6);
    drawMini(hctx, holdType, 0, 0, hw, hh, size, holdUsed);
  }
  $('holdBox').classList.toggle('used', !!holdUsed);

  const nctx = nextCanvas.getContext('2d');
  const nw = parseFloat(nextCanvas.style.width) || 0;
  const nh = parseFloat(nextCanvas.style.height) || 0;
  nctx.clearRect(0, 0, nw, nh);
  if (!queue || state === 'menu') return;

  // The very next piece is big, the two after it are small.
  const mainW = nw * 0.58;
  const big = Math.min(mainW / 4.4, nh / 2.6);
  drawMini(nctx, queue[0], 0, 0, mainW, nh, big, false);
  const small = Math.min((nw - mainW) / 4.4, nh / 2 / 2.8);
  drawMini(nctx, queue[1], mainW, 0, nw - mainW, nh / 2, small, false);
  drawMini(nctx, queue[2], mainW, nh / 2, nw - mainW, nh / 2, small, false);
}

function checkDanger() {
  let high = false;
  for (let y = 0; y < HIDDEN_ROWS + 4; y++) {
    if (grid[y].some(Boolean)) { high = true; break; }
  }
  boardCanvas.classList.toggle('danger', high);
}

// ---------- Top bar, overlays, messages ----------

let shown = {};
function updateHud() {
  const vals = { score: score.toLocaleString(), level, lines };
  for (const k in vals) {
    if (shown[k] !== vals[k]) {
      $(k).textContent = vals[k];
      shown[k] = vals[k];
    }
  }
}

function showOverlay(id) {
  for (const o of document.querySelectorAll('.overlay')) {
    o.classList.toggle('visible', o.id === id);
  }
}

const toast = $('toast');
function showToast(text) {
  toast.textContent = '';
  text.split('\n').forEach((line, i) => {
    if (i) toast.appendChild(document.createElement('br'));
    toast.appendChild(document.createTextNode(line));
  });
  toast.classList.remove('show');
  void toast.offsetWidth;  // restart the animation
  toast.classList.add('show');
}

// ---------- Touch controls ----------
//
// Tap          rotate
// Drag sideways  move, the piece follows your finger
// Drag down    move down slowly
// Flick down   drop instantly
// Flick up     hold
//
// A gesture decides early whether it is sideways or vertical and sticks
// with that, so moving sideways never drops a piece by accident.

const TAP_SLOP = 10;            // px of movement still counted as a tap
const TAP_MAX_MS = 350;
const FLICK_SPEED = 0.7;        // px per ms
const FLICK_MIN_DIST = 40;      // px
const DRAG_STEP = 0.85;         // finger travel per column, in blocks

let gesture = null;

playfield.addEventListener('pointerdown', e => {
  if (state !== 'playing' || gesture) return;
  e.preventDefault();
  try { playfield.setPointerCapture(e.pointerId); } catch { /* keep going without capture */ }
  const now = performance.now();
  gesture = {
    id: e.pointerId,
    x0: e.clientX, y0: e.clientY, t0: now,
    ax: e.clientX, ay: e.clientY,
    axis: null,
    piece: piece ? pieceId : null,   // null while rows are being cleared
    samples: [{ x: e.clientX, y: e.clientY, t: now }],
  };
});

playfield.addEventListener('pointermove', e => {
  const g = gesture;
  if (!g || e.pointerId !== g.id || state !== 'playing') return;
  e.preventDefault();
  const now = performance.now();
  const x = e.clientX, y = e.clientY;
  g.samples.push({ x, y, t: now });
  while (g.samples.length > 2 && now - g.samples[0].t > 100) g.samples.shift();

  const dx = x - g.x0;
  const dy = y - g.y0;
  if (!g.axis) {
    if (Math.hypot(dx, dy) < TAP_SLOP) return;
    g.axis = Math.abs(dx) > Math.abs(dy) ? 'side' : (dy > 0 ? 'down' : 'up');
  }

  if (g.axis === 'side') {
    const step = cell * DRAG_STEP;
    while (x - g.ax >= step) { move(1); g.ax += step; }
    while (x - g.ax <= -step) { move(-1); g.ax -= step; }
  } else if (g.axis === 'down') {
    if (g.piece === null && piece) { g.piece = pieceId; g.ay = y; }
    if (g.piece !== pieceId) return;   // that piece already landed
    while (y - g.ay >= cell) { softDrop(); g.ay += cell; }
  }
});

function endGesture(e, cancelled) {
  const g = gesture;
  if (!g || e.pointerId !== g.id) return;
  gesture = null;
  if (cancelled || state !== 'playing') return;

  const now = performance.now();
  const first = g.samples[0];
  const dt = Math.max(1, now - first.t);
  const vy = (e.clientY - first.y) / dt;
  const dy = e.clientY - g.y0;

  if (!g.axis) {
    if (now - g.t0 <= TAP_MAX_MS) rotate(1);
  } else if (g.axis === 'down') {
    if (g.piece === pieceId && vy > FLICK_SPEED && dy > FLICK_MIN_DIST) hardDrop();
  } else if (g.axis === 'up') {
    if (vy < -FLICK_SPEED * 0.7 && dy < -FLICK_MIN_DIST) hold();
  }
}

playfield.addEventListener('pointerup', e => endGesture(e, false));
playfield.addEventListener('pointercancel', e => endGesture(e, true));

// Tapping the HOLD box also holds.
$('holdBox').addEventListener('pointerdown', e => {
  e.preventDefault();
  hold();
});

// No long-press menus or pinch zoom.
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());

// ---------- Keyboard (for playing on a computer) ----------
//
// ← →  move     ↓  move down     Space  drop
// ↑ X  rotate   Z  rotate back   C Shift  hold     P Esc  pause

const keyRepeat = { dir: 0, timer: 0, repeating: false };
const KEY_DELAY = 170;
const KEY_RATE = 45;

function updateKeyRepeat(dt) {
  if (!keyRepeat.dir) return;
  keyRepeat.timer += dt;
  let limit = keyRepeat.repeating ? KEY_RATE : KEY_DELAY;
  while (keyRepeat.timer >= limit) {
    keyRepeat.timer -= limit;
    keyRepeat.repeating = true;
    limit = KEY_RATE;
    if (!move(keyRepeat.dir)) { keyRepeat.timer = 0; break; }
  }
}

const heldKeys = new Set();

document.addEventListener('keydown', e => {
  const k = e.key;
  if (state !== 'playing') {
    if (k === 'Enter' || k === ' ') {
      if (state === 'paused') resume();
      else newGame();
      e.preventDefault();
    } else if ((k === 'Escape' || k === 'p' || k === 'P') && state === 'paused') {
      resume();
    }
    return;
  }
  if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  heldKeys.add(k);

  switch (k) {
    case 'ArrowLeft':
    case 'ArrowRight': {
      const dir = k === 'ArrowLeft' ? -1 : 1;
      move(dir);
      Object.assign(keyRepeat, { dir, timer: 0, repeating: false });
      break;
    }
    case 'ArrowDown': softDropKey = true; break;
    case 'ArrowUp': case 'x': case 'X': rotate(1); break;
    case 'z': case 'Z': case 'Control': rotate(-1); break;
    case ' ': hardDrop(); break;
    case 'c': case 'C': case 'Shift': hold(); break;
    case 'Escape': case 'p': case 'P': pause(); break;
  }
});

document.addEventListener('keyup', e => {
  const k = e.key;
  heldKeys.delete(k);
  if (k === 'ArrowDown') softDropKey = false;
  if ((k === 'ArrowLeft' && keyRepeat.dir === -1) || (k === 'ArrowRight' && keyRepeat.dir === 1)) {
    const other = k === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    if (heldKeys.has(other)) Object.assign(keyRepeat, { dir: -keyRepeat.dir, timer: 0, repeating: false });
    else keyRepeat.dir = 0;
  }
});

// ---------- Screen stays on while playing ----------

let wakeLock = null;
async function keepScreenOn(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { /* not supported or not allowed: fine */ }
}

// Pause when the app is switched away from or the phone is locked.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

// ---------- Buttons ----------

function updateVibeButton() {
  $('vibeBtn').textContent = 'Vibration: ' + (vibrationOn ? 'On' : 'Off');
}

$('playBtn').addEventListener('click', newGame);
$('againBtn').addEventListener('click', newGame);

// Easy / Medium / Hard picker, shown on the start and game-over screens.
function renderDifficulty() {
  for (const el of document.querySelectorAll('.difficulty')) {
    for (const btn of el.querySelectorAll('button')) {
      const on = btn.dataset.d === difficulty;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', on);
    }
    el.querySelector('.caption').textContent =
      'Starts at level ' + DIFFICULTIES[difficulty].startLevel;
  }
}

for (const el of document.querySelectorAll('.difficulty')) {
  const seg = document.createElement('div');
  seg.className = 'seg';
  seg.setAttribute('role', 'radiogroup');
  seg.setAttribute('aria-label', 'Difficulty');
  for (const [key, d] of Object.entries(DIFFICULTIES)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.d = key;
    btn.setAttribute('role', 'radio');
    btn.textContent = d.label;
    btn.addEventListener('click', () => {
      difficulty = key;
      store.set('difficulty', difficulty);
      renderDifficulty();
    });
    seg.appendChild(btn);
  }
  const caption = document.createElement('p');
  caption.className = 'caption';
  el.append(seg, caption);
}
renderDifficulty();
$('resumeBtn').addEventListener('click', resume);
$('restartBtn').addEventListener('click', newGame);
$('pauseBtn').addEventListener('click', pause);
$('vibeBtn').addEventListener('click', () => {
  vibrationOn = !vibrationOn;
  store.set('vibration', vibrationOn);
  updateVibeButton();
  haptic(20);
});

for (const el of document.querySelectorAll('.controls-guide')) {
  el.appendChild($('controlsTemplate').content.cloneNode(true));
}

// ---------- Install as an app ----------

const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
  || navigator.standalone === true;
let installPrompt = null;

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  $('installBtn').classList.remove('hidden');
  $('installHint').classList.add('hidden');
});

$('installBtn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $('installBtn').classList.add('hidden');
});

// iPhones and iPads (newer iPads report themselves as a Mac with touch).
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

if (!standalone && matchMedia('(pointer: coarse)').matches) {
  $('installHint').innerHTML = isApple
    ? 'Tip: tap the Share button <b>&#x2191;&#xFE0E;</b>, then <b>Add to Home Screen</b> to play full screen.'
    : 'Tip: in the browser menu <b>&#x22EE;</b>, choose <b>Add to Home screen</b> to play full screen.';
  $('installHint').classList.remove('hidden');
}

// Phones that can't vibrate from a web page (all iPhones) don't get the setting.
if (!('vibrate' in navigator)) $('vibeBtn').classList.add('hidden');

// Offline copy and automatic updates. When a new version has been
// downloaded, the app reloads itself if you're not in the middle of a game;
// otherwise you get it the next time you open the app.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadVersion = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadVersion && state === 'menu') location.reload();
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    // Look for updates again whenever the app comes back to the screen.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) reg.update().catch(() => {});
    });
  }).catch(() => {});
}

// ---------- Start ----------

$('bestStart').textContent = best.toLocaleString();
updateVibeButton();
new ResizeObserver(resize).observe(playfield);
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(loop);
