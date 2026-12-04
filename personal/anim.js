// Pure board-animation logic shared by the puzzle board (app.js) and the Openings panel.
// No DOM here, so it is unit-tested in Node (test-board.mjs); board.js applies it to the page.

export const REPLY_DELAY_MS = 500; // pause before the computer plays its reply
export const SLIDE_MS = 200;       // piece glide from source to destination square
export const TRAIL_MS = 2000;      // last-move trail stays this long, fading out
export const MAX_AUTO_SLIDES = 8;  // larger position jumps (new puzzle, tab switch) just appear

const FILES = "abcdefgh";

/** "wP", "bK", … for a chess.js piece (or null). */
export const pieceCode = (p) => (p ? p.color + p.type.toUpperCase() : null);

/** {square: code} for every occupied square of a chess.js game. */
export function positionOf(g) {
  const out = {};
  for (const row of g.board()) for (const p of row) if (p) out[p.square] = pieceCode(p);
  return out;
}

/** Board row/column (0..7, top-left origin) of a square for the given orientation ("w" | "b"). */
export function squareXY(sq, orientation = "w") {
  const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
  return orientation === "w" ? { col: f, row: 7 - r } : { col: 7 - f, row: r };
}

const dist = (a, b) => Math.max(Math.abs(FILES.indexOf(a[0]) - FILES.indexOf(b[0])), Math.abs(+a[1] - +b[1]));

/**
 * Minimal set of DOM changes to go from `prev` to `next` (both {square: code}).
 *  keep    squares whose piece is unchanged (their <img> is left alone — no reload, no flash)
 *  moves   [{from, to, code}] an existing piece element travels from → to (code may change: promotion)
 *  removes [square] piece elements to drop (captures, incl. en passant)
 *  adds    [{sq, code}] new piece elements (only when no existing piece can be reused)
 * `hint` ({from, to}) is the move just played; it is matched first, so captures, promotion and
 * en passant animate the right piece. Castling's rook (and any other same-code relocation) is
 * matched to the nearest vacated square of the same piece.
 */
export function diffBoards(prev, next, hint = null) {
  const keep = [], srcs = [], dsts = [];
  for (const sq of Object.keys(prev)) {
    if (next[sq] === prev[sq]) keep.push(sq); else srcs.push(sq);
  }
  for (const sq of Object.keys(next)) if (prev[sq] !== next[sq]) dsts.push(sq);
  const moves = [];
  const take = (from, to) => {
    srcs.splice(srcs.indexOf(from), 1); dsts.splice(dsts.indexOf(to), 1);
    moves.push({ from, to, code: next[to] });
  };
  if (hint && srcs.includes(hint.from) && dsts.includes(hint.to)) take(hint.from, hint.to);
  // Pair the rest by identical piece, nearest first (castling rook, resets back to a start position)
  const pairs = [];
  for (const to of dsts) for (const from of srcs) if (prev[from] === next[to]) pairs.push([dist(from, to), from, to]);
  pairs.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1) || (a[2] < b[2] ? -1 : 1));
  for (const [, from, to] of pairs) if (srcs.includes(from) && dsts.includes(to)) take(from, to);
  return { keep: keep.sort(), moves, removes: srcs.sort(), adds: dsts.sort().map((sq) => ({ sq, code: next[sq] })) };
}

/** Should this update glide? Explicit moves always do (unless reduced motion); big jumps never do. */
export function shouldAnimate(diff, { animate = false, reducedMotion = false } = {}) {
  if (reducedMotion || !animate || !diff.moves.length) return false;
  return diff.moves.length <= MAX_AUTO_SLIDES;
}

/**
 * Last-move trail bookkeeping (one trail per side: "you" and "them"), clock injected for tests.
 * show() starts a fresh 2 s trail; opacity() fades 1 → 0 over TRAIL_MS; active() lists live trails.
 */
export class TrailState {
  constructor(ms = TRAIL_MS) { this.ms = ms; this.trails = new Map(); }
  show(side, from, to, now) { const t = { side, from, to, start: now }; this.trails.set(side, t); return t; }
  opacity(t, now) { const k = (now - t.start) / this.ms; return k >= 1 ? 0 : Math.max(0, 1 - k); }
  active(now) {
    for (const [side, t] of this.trails) if (now - t.start >= this.ms) this.trails.delete(side);
    return [...this.trails.values()];
  }
  clear() { this.trails.clear(); }
}

/** Geometry (percent of the board) for a trail arrow from → to: centre start, length, angle. */
export function trailGeometry(from, to, orientation = "w") {
  const a = squareXY(from, orientation), b = squareXY(to, orientation);
  const x1 = (a.col + 0.5) * 12.5, y1 = (a.row + 0.5) * 12.5, x2 = (b.col + 0.5) * 12.5, y2 = (b.row + 0.5) * 12.5;
  return { x1, y1, x2, y2, length: Math.hypot(x2 - x1, y2 - y1), angle: Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI };
}
