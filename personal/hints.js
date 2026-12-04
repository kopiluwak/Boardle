// Hint logic (pure, no DOM) for the puzzle tabs and Openings Test — unit-tested in test-hints.mjs.
//
// Each puzzle (or Openings Test run) allows MAX_HINTS hint clicks in total. Hints are progressive
// per move: the first click on a move shows which piece to move (from-square), a second click on
// the same move also shows where it goes (to-square + the move). The log lives in the per-puzzle
// state object (st.hintLog) so it is saved with the puzzle and survives reloads.

export const MAX_HINTS = 2;

const log = (st) => (st && Array.isArray(st.hintLog) ? st.hintLog : []);
export const hintsUsed = (st) => log(st).length;
export const hintsLeft = (st) => Math.max(0, MAX_HINTS - hintsUsed(st));

/** Highest hint level already revealed for move `ply` (0 = none, 1 = piece, 2 = piece + square). */
export function hintLevel(st, ply) {
  return log(st).filter((h) => h.ply === ply).reduce((m, h) => Math.max(m, h.level), 0);
}

/**
 * Puzzle tabs: which move of the answer the next hint is about — the first move of the row being
 * entered that is missing or wrong. Returns { ply, rewind } where rewind=true means the row
 * already contains a wrong move at `ply` (the app undoes back to it before showing the hint),
 * or null when the row already matches the whole answer.
 */
export function puzzleHintTarget(answer, current) {
  let ply = 0;
  while (ply < current.length && ply < answer.length && current[ply] === answer[ply]) ply++;
  if (ply >= answer.length) return null;
  return { ply, rewind: ply < current.length };
}

/** Can a hint be taken now for move `ply`? (hints left, and that move isn't fully revealed yet) */
export function canHint(st, ply) {
  if (!st || st.done || ply == null) return false;
  return hintsLeft(st) > 0 && hintLevel(st, ply) < 2;
}

/** Record one hint click for move `ply`. Returns { st, level } (new object) or null if not allowed. */
export function takeHint(st, ply) {
  if (!canHint(st, ply)) return null;
  const level = hintLevel(st, ply) + 1;
  return { st: { ...st, hintLog: [...log(st), { ply, level }] }, level };
}

/**
 * Board marks + text for the move the board is waiting on.
 * move = chess.js verbose move ({from, to, san, color}) of the correct answer at `ply`.
 */
export function hintView(st, ply, move) {
  const level = hintLevel(st, ply);
  if (!level || !move) return { level: 0, marks: [], text: "" };
  const side = move.color === "w" ? "White" : "Black";
  const marks = [{ sq: move.from, cls: "hint-from" }];
  if (level >= 2) marks.push({ sq: move.to, cls: "hint-to" });
  const text = level >= 2
    ? `💡 ${side} plays ${move.san} (${move.from} → ${move.to}).`
    : `💡 ${side}: move the piece on ${move.from}.`;
  return { level, marks, text };
}

/** Button label: "💡 Hint (2 left)". */
export const hintLabel = (st) => `💡 Hint (${hintsLeft(st)} left)`;
