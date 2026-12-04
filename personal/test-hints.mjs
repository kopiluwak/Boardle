// node test-hints.mjs — hint limits, progression, reset, persistence; and start-up never waits for the API.
import assert from "assert";
import { readFileSync } from "fs";
import { Chess } from "./vendor/chess.js?v=3.5";
import { MAX_HINTS, hintsUsed, hintsLeft, hintLevel, puzzleHintTarget, canHint, takeHint, hintView, hintLabel } from "./hints.js?v=3.5";

assert.strictEqual(MAX_HINTS, 2);
const answer = ["e4", "e5", "Nf3", "Nc6", "Bb5"];
// target = first missing / wrong move of the row being entered
assert.deepStrictEqual(puzzleHintTarget(answer, []), { ply: 0, rewind: false });
assert.deepStrictEqual(puzzleHintTarget(answer, ["e4", "e5"]), { ply: 2, rewind: false });
assert.deepStrictEqual(puzzleHintTarget(answer, ["e4", "d5", "exd5"]), { ply: 1, rewind: true }, "wrong move → rewind to it");
assert.strictEqual(puzzleHintTarget(answer, answer), null, "row already right → no hint");

// progression on one move: piece, then piece + destination; then that move is fully revealed
let st = { id: "p1", guesses: [], results: [], done: false, won: false }; // pre-3.5 state has no hintLog
assert.strictEqual(hintsLeft(st), 2); assert.strictEqual(hintLabel(st), "💡 Hint (2 left)");
let r = takeHint(st, 0); st = r.st;
assert.strictEqual(r.level, 1); assert.strictEqual(hintsUsed(st), 1); assert.strictEqual(hintLabel(st), "💡 Hint (1 left)");
const g = new Chess(); const e4 = new Chess().move("e4");
let v = hintView(st, 0, e4);
assert.deepStrictEqual(v.marks, [{ sq: "e2", cls: "hint-from" }]);
assert.match(v.text, /White: move the piece on e2/);
assert.ok(!v.text.includes("e4"), "level 1 does not give the move away");
r = takeHint(st, 0); st = r.st;
assert.strictEqual(r.level, 2);
v = hintView(st, 0, e4);
assert.deepStrictEqual(v.marks.map((m) => m.sq + ":" + m.cls), ["e2:hint-from", "e4:hint-to"]);
assert.match(v.text, /plays e4 \(e2 → e4\)/);
// limit: 2 per puzzle in total
assert.strictEqual(hintsLeft(st), 0);
assert.strictEqual(canHint(st, 1), false); assert.strictEqual(takeHint(st, 1), null);
// a move that is fully revealed can't burn a hint
assert.strictEqual(canHint({ hintLog: [{ ply: 0, level: 2 }] }, 0), false);
// spread over two moves: one level-1 hint each
let s3 = takeHint({}, 0).st; s3 = takeHint(s3, 3).st;
assert.strictEqual(hintLevel(s3, 0), 1); assert.strictEqual(hintLevel(s3, 3), 1); assert.strictEqual(hintsLeft(s3), 0);
// finished puzzles never take hints
assert.strictEqual(canHint({ done: true }, 0), false);
// takeHint is pure (state saved by the caller) and survives a JSON round trip (localStorage / server)
const before = { id: "p2", guesses: [] };
const after = takeHint(before, 0).st;
assert.ok(!("hintLog" in before));
const reloaded = JSON.parse(JSON.stringify(after));
assert.strictEqual(hintsLeft(reloaded), 1); assert.strictEqual(hintLevel(reloaded, 0), 1);
// reset per puzzle: a new puzzle state starts with no log
assert.strictEqual(hintsLeft({ id: "p3", guesses: [], results: [] }), 2);
// Black to move
const bl = new Chess("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1").move("c6");
assert.match(hintView({ hintLog: [{ ply: 0, level: 1 }] }, 0, bl).text, /Black: move the piece on c7/);
void g;

// persistence through the real store (guest localStorage)
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
let release;
let calls = [];
globalThis.fetch = (path) => { calls.push(path); return new Promise((res) => { release = () => res({ ok: true, status: 200, json: async () => ({ server: true, user: { username: "pete" } }) }); }); };
const S = await import("./storage.js?v=3.5");
S.store.set("boardle:classic:day7", takeHint({ id: "x", guesses: [], results: [] }, 0).st);
assert.strictEqual(hintsLeft(S.store.get("boardle:classic:day7")), 1, "hint count persisted");

// ---- start-up never waits for the network ----
// signed-in device: the cached profile is usable synchronously, before /api/me answers
mem.set("boardle:lastUser", JSON.stringify("pete"));
mem.set("boardle:u:pete", JSON.stringify({ data: { "boardle:classic:day9": { id: "y", hintLog: [{ ply: 0, level: 1 }] } }, rev: 3, dirty: [] }));
const st0 = S.bootFromCache();
assert.strictEqual(st0.user, "pete");
assert.strictEqual(hintsUsed(S.store.get("boardle:classic:day9")), 1, "cached profile readable immediately");
S.store.set("boardle:classic:day9", { id: "y", hintLog: [{ ply: 0, level: 1 }, { ply: 0, level: 2 }] });
const pending = S.initStorage(); // /api/me hangs (Lambda cold start)
let settled = false; pending.then(() => { settled = true; });
await new Promise((r) => setTimeout(r, 20));
assert.strictEqual(settled, false, "init is still waiting on the API…");
assert.strictEqual(hintsUsed(S.store.get("boardle:classic:day9")), 2, "…but the app keeps reading and writing");
assert.ok(calls.every((c) => c === "/api/me"), "no PUT before the session is confirmed");
// server answers: me → history (history returns the old copy; the offline edit is kept)
globalThis.fetch = async (path, opts = {}) => {
  calls.push(path + ":" + (opts.method || "GET"));
  if (path === "/api/history" && !opts.method) return { ok: true, status: 200, json: async () => ({ data: { "boardle:classic:day9": { id: "y", hintLog: [] } }, rev: 3 }) };
  return { ok: true, status: 200, json: async () => ({ rev: 4 }) };
};
release();
const res = await pending;
assert.strictEqual(res.status.user, "pete");
assert.strictEqual(hintsUsed(S.store.get("boardle:classic:day9")), 2, "edit made during cache boot survives activation");

// the app must not await the API before its first render
const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
assert.ok(!/await\s+initStorage\s*\(/.test(app), "app.js must not await initStorage() before start()");
assert.ok(/bootFromCache\(\)/.test(app), "app.js boots from the offline cache");
const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
assert.ok(/<html lang="en" class="booting">/.test(html) && /id="controls" class="row boot-hide"/.test(html), "Undo/Submit hidden until the first render");
assert.ok(html.includes('id="hintBtn"'), "hint button in the page");
console.log("hint limits/progression/persistence + non-blocking start-up tests passed ✓");
process.exit(0);
