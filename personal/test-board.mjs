// node test-board.mjs — board diff / animation / trail logic (v3.4 smooth moves + 2 s trail).
import assert from "assert";
import { Chess } from "./vendor/chess.js?v=3.4";
import { diffBoards, positionOf, shouldAnimate, TrailState, TRAIL_MS, SLIDE_MS, trailGeometry, squareXY, MAX_AUTO_SLIDES } from "./anim.js?v=3.4";

const after = (fen, ...sans) => { const g = new Chess(fen); let m; for (const s of sans) m = g.move(s); return { g, m }; };
const START = new Chess().fen();
function diffFor(fen, san) {
  const before = positionOf(new Chess(fen));
  const { g, m } = after(fen, san);
  return { d: diffBoards(before, positionOf(g), { from: m.from, to: m.to }), m };
}

// quiet move: one piece travels, the other 31 are untouched (no re-created <img>)
{
  const { d } = diffFor(START, "e4");
  assert.deepStrictEqual(d.moves, [{ from: "e2", to: "e4", code: "wP" }]);
  assert.strictEqual(d.keep.length, 31); assert.deepStrictEqual(d.removes, []); assert.deepStrictEqual(d.adds, []);
}
// capture: mover travels, captured piece removed, nothing added
{
  const { d } = diffFor("rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "exd5");
  assert.deepStrictEqual(d.moves, [{ from: "e4", to: "d5", code: "wP" }]);
  assert.deepStrictEqual(d.removes, ["d5"]); assert.deepStrictEqual(d.adds, []);
}
// castling: king (hint) and rook both glide
{
  const { d } = diffFor("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", "O-O");
  assert.deepStrictEqual(d.moves.map((m) => m.from + m.to).sort(), ["e1g1", "h1f1"]);
  const q = diffFor("r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1", "O-O-O").d;
  assert.deepStrictEqual(q.moves.map((m) => m.from + m.to).sort(), ["a8d8", "e8c8"]);
  assert.deepStrictEqual(q.removes, []); assert.deepStrictEqual(q.adds, []);
}
// en passant: captured pawn is on a different square than the destination
{
  const { d } = diffFor("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2", "exd6");
  assert.deepStrictEqual(d.moves, [{ from: "e5", to: "d6", code: "wP" }]);
  assert.deepStrictEqual(d.removes, ["d5"]);
}
// promotion (with capture): the pawn element travels and becomes a queen
{
  const { d } = diffFor("1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1", "axb8=Q");
  assert.deepStrictEqual(d.moves, [{ from: "a7", to: "b8", code: "wQ" }]);
  assert.deepStrictEqual(d.removes, ["b8"]); assert.deepStrictEqual(d.adds, []);
}
// reset after a failed Openings try: pieces glide back (no hint needed)
{
  const { g } = after(START, "e4", "e5", "Nf3");
  const d = diffBoards(positionOf(g), positionOf(new Chess(START)));
  assert.deepStrictEqual(d.moves.map((m) => m.from + m.to).sort(), ["e4e2", "e5e7", "f3g1"]);
  assert.ok(shouldAnimate(d, { animate: true }));
  assert.ok(!shouldAnimate(d, { animate: true, reducedMotion: true }), "prefers-reduced-motion → no glide");
  assert.ok(!shouldAnimate(d, { animate: false }), "untagged renders never glide");
}
// a totally different position (new puzzle/tab) is not animated piece-by-piece
{
  const d = diffBoards({}, positionOf(new Chess(START)));
  assert.strictEqual(d.adds.length, 32);
  const big = { moves: Array.from({ length: MAX_AUTO_SLIDES + 1 }, () => ({})) };
  assert.ok(!shouldAnimate(big, { animate: true }));
}
// geometry
assert.deepStrictEqual(squareXY("a1", "w"), { col: 0, row: 7 });
assert.deepStrictEqual(squareXY("a1", "b"), { col: 7, row: 0 });
{
  const g = trailGeometry("e2", "e4", "w");
  assert.strictEqual(g.x1, 56.25); assert.strictEqual(g.y1, 81.25); assert.strictEqual(g.y2, 56.25);
  assert.strictEqual(g.length, 25); assert.strictEqual(g.angle, -90);
  assert.strictEqual(trailGeometry("e2", "e4", "b").angle, 90);
}
// trail timing: 2 s, one per side, fades linearly, a new move restarts that side only
{
  assert.strictEqual(TRAIL_MS, 2000);
  assert.ok(SLIDE_MS >= 150 && SLIDE_MS <= 250);
  const t = new TrailState();
  const you = t.show("you", "e2", "e4", 0);
  assert.strictEqual(t.opacity(you, 0), 1);
  assert.strictEqual(t.opacity(you, 1000), 0.5);
  assert.strictEqual(t.opacity(you, 2000), 0);
  t.show("them", "e7", "e5", 500);
  assert.deepStrictEqual(t.active(1999).map((x) => x.side).sort(), ["them", "you"]);
  assert.deepStrictEqual(t.active(2000).map((x) => x.side), ["them"], "your trail gone after 2 s");
  t.show("them", "b8", "c6", 2100);
  assert.deepStrictEqual(t.active(2600).map((x) => x.from), ["b8"], "same side replaced, not stacked");
  assert.deepStrictEqual(t.active(4100), []);
}

// ---------- DOM: piece <img> nodes persist across moves (no flash) ----------
function installDom() {
  const mk = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), children: [], parentNode: null, style: {}, dataset: {}, className: "",
      textContent: "", src: "",
      classList: {
        add(c) { const s = new Set(el.className.split(" ").filter(Boolean)); s.add(c); el.className = [...s].join(" "); },
        remove(c) { el.className = el.className.split(" ").filter((x) => x && x !== c).join(" "); },
        contains(c) { return el.className.split(" ").includes(c); },
      },
      appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = el; el.children.push(c); return c; },
      remove() { if (el.parentNode) { const p = el.parentNode; p.children.splice(p.children.indexOf(el), 1); el.parentNode = null; } },
      setAttribute() {},
      getBoundingClientRect() { return { left: 0, top: 0, width: 10, height: 10 }; },
      get offsetWidth() { return 640; },
    };
    Object.defineProperty(el, "textContent", {
      get() { return el._t || ""; },
      set(v) { el._t = v; if (v === "") { for (const c of [...el.children]) c.parentNode = null; el.children = []; } },
    });
    return el;
  };
  globalThis.document = { createElement: mk };
  return mk;
}
const mk = installDom();
const { renderBoard, pieceImg, clearTrails } = await import("./board.js?v=3.4");
{
  const board = mk("div");
  const g = new Chess();
  renderBoard(board, { game: g, orientation: "w" });
  const sqs = board.children.filter((c) => c.dataset.sq);
  assert.strictEqual(sqs.length, 64);
  const before = new Map(sqs.map((s) => [s, s]));
  const e2 = pieceImg(board, "e2"), g8 = pieceImg(board, "g8"), a1 = pieceImg(board, "a1");
  const m = g.move("e4");
  renderBoard(board, { game: g, orientation: "w", hint: m, animate: true, trail: { side: "you", from: m.from, to: m.to } });
  assert.strictEqual(pieceImg(board, "e4"), e2, "the moved piece is the same <img> node");
  assert.strictEqual(e2.parentNode.dataset.sq, "e4");
  assert.strictEqual(pieceImg(board, "a1"), a1, "untouched pieces are not re-created");
  assert.strictEqual(pieceImg(board, "e2"), null);
  assert.ok(board.children.filter((c) => c.dataset.sq).every((s) => before.has(s)), "squares persist");
  assert.ok(e2.parentNode.className.includes("moving"), "destination square lets the glide overflow");
  assert.ok(e2.style.transition.includes(`${SLIDE_MS}ms`));
  const layer = board.children.find((c) => c.className === "trail-layer");
  assert.strictEqual(layer.children.length, 1);
  assert.strictEqual(layer.children[0].className, "trail trail-you");
  // computer reply: second trail (other side) coexists
  const r = g.move("Nf6");
  renderBoard(board, { game: g, orientation: "w", hint: r, animate: true, trail: { side: "them", from: r.from, to: r.to } });
  assert.strictEqual(pieceImg(board, "f6"), g8);
  assert.deepStrictEqual(layer.children.map((c) => c.className), ["trail trail-you", "trail trail-them"]);
  // decorate classes only; status renders do not touch the pieces
  renderBoard(board, { game: g, orientation: "w", decorate: (sq) => [sq === "e4" && "sel"] });
  assert.ok(pieceImg(board, "e4").parentNode.className.split(" ").includes("sel"));
  assert.strictEqual(pieceImg(board, "e4"), e2);
  // capture + castling keep nodes
  for (const s of ["Nf3", "Nxe4", "Bc4", "e6"]) g.move(s);
  renderBoard(board, { game: g, orientation: "w" });
  const f1Bishop = pieceImg(board, "c4"), knight = pieceImg(board, "e4");
  assert.strictEqual(knight, g8, "capturing knight is still the original node");
  renderBoard(board, { game: g, orientation: "w" });
  const rook = pieceImg(board, "h1"), king = pieceImg(board, "e1");
  const c = g.move("O-O");
  renderBoard(board, { game: g, orientation: "w", hint: c, animate: true });
  assert.strictEqual(pieceImg(board, "g1"), king); assert.strictEqual(pieceImg(board, "f1"), rook);
  assert.ok(f1Bishop && knight);
  clearTrails(board);
  assert.strictEqual(layer.children.length, 0);
  // flipping the board rebuilds once
  renderBoard(board, { game: g, orientation: "b" });
  assert.strictEqual(board.children[1].dataset.sq, "h1");
}
console.log("board diff, glide and 2 s trail tests passed ✓");
process.exit(0); // don't wait for the 2 s trail timers
