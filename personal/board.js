// Persistent chess board view shared by the puzzle tabs (app.js) and the Openings panel.
//
// Why: the old renderers rebuilt all 64 squares and every <img> (innerHTML = "") on each render —
// selecting a piece, every move, every status update. The browser then had to re-create and
// re-decode the piece images, so the board blinked, and the slide animation started by the
// previous render was thrown away by the next one (jerky, teleporting pieces).
// Now squares are built once per orientation and piece <img> nodes are reused: a move relocates
// the same node and glides it (FLIP transform), captured pieces fade, and only changed classes
// are written. A 2-second fading "trail" marks the last move of each side.
import { SLIDE_MS, TRAIL_MS, diffBoards, positionOf, shouldAnimate, squareXY, trailGeometry, TrailState } from "./anim.js?v=3.5";

const FILES = "abcdefgh";
const views = new WeakMap();
const now = () => (globalThis.performance && performance.now ? performance.now() : Date.now());
export const reducedMotion = () => {
  try { return !!(globalThis.matchMedia && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch { return false; }
};

function squaresInOrder(orientation) {
  const out = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const rank = orientation === "w" ? 8 - r : r + 1;
    const file = orientation === "w" ? f : 7 - f;
    out.push(FILES[file] + rank);
  }
  return out;
}

function makeImg(code) {
  const img = document.createElement("img");
  img.src = `pieces/${code}.svg`; img.draggable = false; img.alt = "";
  img.dataset.code = code;
  img.className = "piece";
  return img;
}

function build(el, orientation, old) {
  if (old) { for (const t of old.timers) clearTimeout(t); }
  el.textContent = "";
  const layer = document.createElement("div");
  layer.className = "trail-layer";
  layer.setAttribute?.("aria-hidden", "true");
  el.appendChild(layer);
  const markLayer = document.createElement("div");
  markLayer.className = "mark-layer";
  el.appendChild(markLayer);
  const sqEls = {}, base = {};
  squaresInOrder(orientation).forEach((sq, i) => {
    const d = document.createElement("div");
    const fileIdx = FILES.indexOf(sq[0]), rank = +sq[1];
    base[sq] = "sq " + ((fileIdx + rank) % 2 ? "light" : "dark");
    d.className = base[sq];
    d.dataset.sq = sq;
    if (i % 8 === 0) { const s = document.createElement("span"); s.className = "coord r"; s.textContent = String(rank); d.appendChild(s); }
    if (i >= 56) { const s = document.createElement("span"); s.className = "coord f"; s.textContent = sq[0]; d.appendChild(s); }
    el.appendChild(d);
    sqEls[sq] = d;
  });
  const view = { el, orientation, layer, markLayer, markKey: "", sqEls, base, imgs: {}, pos: {}, moving: new Set(), trails: new TrailState(), trailEls: {}, timers: new Set() };
  views.set(el, view);
  return view;
}

function later(view, fn, ms) {
  const t = setTimeout(() => { view.timers.delete(t); fn(); }, ms);
  view.timers.add(t);
  return t;
}

/** Draw (or replace) one side's last-move trail; it fades out over TRAIL_MS and removes itself. */
function drawTrail(view, { side, from, to }) {
  if (!from || !to) return;
  const t = view.trails.show(side, from, to, now());
  const oldEl = view.trailEls[side];
  if (oldEl) oldEl.remove();
  const wrap = document.createElement("div");
  wrap.className = `trail trail-${side === "them" ? "them" : "you"}`;
  wrap.dataset.from = from; wrap.dataset.to = to;
  for (const [sq, cls] of [[from, "trail-sq from"], [to, "trail-sq to"]]) {
    const { col, row } = squareXY(sq, view.orientation);
    const d = document.createElement("div");
    d.className = cls;
    d.style.left = `${col * 12.5}%`; d.style.top = `${row * 12.5}%`;
    wrap.appendChild(d);
  }
  const g = trailGeometry(from, to, view.orientation);
  const line = document.createElement("div");
  line.className = "trail-line";
  line.style.left = `${g.x1}%`; line.style.top = `${g.y1}%`;
  // stop the arrow short of the destination centre so the arriving piece doesn't hide its head
  const back = Math.min(3.8, g.length / 4), rad = g.angle * Math.PI / 180;
  const tipX = g.x2 - Math.cos(rad) * back, tipY = g.y2 - Math.sin(rad) * back;
  line.style.width = `${Math.max(0, g.length - back - 3.2)}%`;
  line.style.transform = `translateY(-50%) rotate(${g.angle}deg)`;
  const head = document.createElement("div");
  head.className = "trail-head";
  head.style.left = `${tipX}%`; head.style.top = `${tipY}%`;
  head.style.transform = `translate(-100%, -50%) rotate(${g.angle}deg)`;
  head.style.transformOrigin = "100% 50%";
  wrap.appendChild(line); wrap.appendChild(head);
  view.layer.appendChild(wrap);
  view.trailEls[side] = wrap;
  later(view, () => {
    if (view.trailEls[side] === wrap) { wrap.remove(); delete view.trailEls[side]; view.trails.active(t.start + TRAIL_MS); }
  }, TRAIL_MS);
}

/**
 * Render `game` (chess.js) onto `el`.
 *  orientation  "w" | "b"
 *  decorate(sq, piece) → extra classes for a square (last, sel, target, capture, check, suggest …)
 *  hint         {from, to} of the move just played (matched first in the diff)
 *  animate      glide moved pieces (ignored for big jumps and under prefers-reduced-motion)
 *  trail        {side: "you" | "them", from, to} → start a 2 s last-move trail
 *  marks        [{sq, cls}] persistent square markers (hint rings); redrawn only when they change
 * Returns the diff (tests / debugging).
 */
export function renderBoard(el, { game, orientation = "w", decorate = () => [], hint = null, animate = false, trail = null, marks = [] } = {}) {
  if (!el || !game) return null;
  let view = views.get(el);
  if (!view || view.orientation !== orientation || (view.layer.parentNode !== undefined && view.layer.parentNode !== el)) {
    view = build(el, orientation, view);
  }
  const next = positionOf(game);
  const diff = diffBoards(view.pos, next, hint);
  const anim = shouldAnimate(diff, { animate, reducedMotion: reducedMotion() });
  const old = view.imgs, imgs = {};
  for (const sq of diff.keep) imgs[sq] = old[sq];
  // FLIP "first": where each moving piece is drawn right now (mid-flight positions included)
  const first = anim ? diff.moves.map((m) => old[m.from].getBoundingClientRect()) : [];
  const captureSquares = new Set(diff.moves.map((m) => m.to));
  for (const sq of diff.removes) {
    const img = old[sq];
    if (!img) continue;
    if (anim && captureSquares.has(sq)) {   // captured piece fades under the arriving one
      img.classList.add("captured");
      later(view, () => img.remove(), SLIDE_MS);
    } else img.remove();
  }
  for (const m of diff.moves) {
    const img = old[m.from];
    if (img.dataset.code !== m.code) { img.src = `pieces/${m.code}.svg`; img.dataset.code = m.code; } // promotion
    view.sqEls[m.to].appendChild(img);
    imgs[m.to] = img;
  }
  for (const a of diff.adds) { const img = makeImg(a.code); view.sqEls[a.sq].appendChild(img); imgs[a.sq] = img; }
  view.imgs = imgs; view.pos = next;
  for (const img of Object.values(imgs)) if (img.style.opacity) img.style.opacity = ""; // drag dimming

  if (anim) for (const m of diff.moves) view.moving.add(m.to);
  // classes: write only what changed (no restyle of untouched squares)
  for (const [sq, d] of Object.entries(view.sqEls)) {
    const extra = decorate(sq, game.get(sq)) || [];
    const cls = [view.base[sq], ...extra.filter(Boolean), ...(view.moving.has(sq) ? ["moving"] : [])].join(" ");
    if (d.className !== cls) d.className = cls;
  }

  if (anim) {
    diff.moves.forEach((m, i) => {
      const img = imgs[m.to];
      img.style.transition = "none"; img.style.transform = "";
      const last = img.getBoundingClientRect();
      const dx = first[i].left - last.left, dy = first[i].top - last.top;
      img.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : "";
    });
    void el.offsetWidth; // commit the start offsets before the transition (one reflow for all pieces)
    diff.moves.forEach((m) => {
      const img = imgs[m.to];
      img.style.transition = `transform ${SLIDE_MS}ms cubic-bezier(.25,.8,.35,1)`;
      img.style.transform = "";
      later(view, () => {
        if (view.imgs[m.to] === img) img.style.transition = "";
        view.moving.delete(m.to);
        const d = view.sqEls[m.to];
        if (d && d.classList.contains("moving")) d.classList.remove("moving");
      }, SLIDE_MS + 40);
    });
  } else {
    for (const m of diff.moves) { const img = imgs[m.to]; img.style.transition = ""; img.style.transform = ""; }
  }
  if (trail) drawTrail(view, trail);
  drawMarks(view, marks || []);
  return diff;
}

/** Hint rings etc. — absolutely positioned above the trail, below the pieces. */
function drawMarks(view, marks) {
  const key = marks.map((m) => `${m.sq}:${m.cls}`).join(",");
  if (key === view.markKey) return;
  view.markKey = key;
  view.markLayer.textContent = "";
  for (const m of marks) {
    const { col, row } = squareXY(m.sq, view.orientation);
    const d = document.createElement("div");
    d.className = `mark ${m.cls}`;
    d.dataset.mark = m.sq;
    d.style.left = `${col * 12.5}%`; d.style.top = `${row * 12.5}%`;
    view.markLayer.appendChild(d);
  }
}

/** Remove both trails at once (e.g. leaving a test). */
export function clearTrails(el) {
  const view = el && views.get(el);
  if (!view) return;
  for (const w of Object.values(view.trailEls)) w.remove();
  view.trailEls = {}; view.trails.clear();
}

/** The persistent <img> for a square (drag code dims it). */
export const pieceImg = (el, sq) => views.get(el)?.imgs[sq] || null;
