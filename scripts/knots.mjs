// Draw the Celtic knotwork used on the title page.
//
// Each knot is one or more closed parametric curves. We find every place the
// curves cross, give the crossings a proper alternating over/under weave, and
// draw the result as an inked ribbon. Output: site/knots/*.svg
//
//   npm run knots

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "site", "knots");

const INK = "#33241a";
const GILT = "#c39643";
const RUBRIC = "#8b2e1f";
const VERDIGRIS = "#4f6b47";
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- geometry

function sampleCurve(fn, n) {
  const pts = [];
  for (let k = 0; k < n; k++) pts.push(fn((k / n) * TAU));
  const len = [0];
  for (let k = 1; k <= n; k++) {
    const a = pts[k - 1], b = pts[k % n];
    len.push(len[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return { pts, len, total: len[n] };
}

function segIntersect(p, p2, q, q2) {
  const rx = p2[0] - p[0], ry = p2[1] - p[1];
  const sx = q2[0] - q[0], sy = q2[1] - q[1];
  const d = rx * sy - ry * sx;
  if (Math.abs(d) < 1e-12) return null;
  const t = ((q[0] - p[0]) * sy - (q[1] - p[1]) * sx) / d;
  const u = ((q[0] - p[0]) * ry - (q[1] - p[1]) * rx) / d;
  if (t < 0 || t >= 1 || u < 0 || u >= 1) return null;
  return [t, u];
}

const arcAt = (c, pos) => {
  const n = c.pts.length;
  const i = Math.floor(pos) % n;
  return c.len[i] + (c.len[i + 1] - c.len[i]) * (pos - Math.floor(pos));
};

function pointAtArc(c, s) {
  s = ((s % c.total) + c.total) % c.total;
  let lo = 0, hi = c.pts.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (c.len[mid] <= s) lo = mid; else hi = mid;
  }
  const a = c.pts[lo], b = c.pts[(lo + 1) % c.pts.length];
  const f = (s - c.len[lo]) / (c.len[lo + 1] - c.len[lo] || 1);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

function findCrossings(curves) {
  const crossings = [];
  for (let a = 0; a < curves.length; a++) {
    for (let b = a; b < curves.length; b++) {
      const A = curves[a].pts, B = curves[b].pts;
      const na = A.length, nb = B.length;
      for (let i = 0; i < na; i++) {
        const p = A[i], p2 = A[(i + 1) % na];
        const minx = Math.min(p[0], p2[0]), maxx = Math.max(p[0], p2[0]);
        const miny = Math.min(p[1], p2[1]), maxy = Math.max(p[1], p2[1]);
        for (let j = a === b ? i + 2 : 0; j < nb; j++) {
          if (a === b && i === 0 && j === nb - 1) continue; // closing neighbours
          const q = B[j], q2 = B[(j + 1) % nb];
          if (Math.max(q[0], q2[0]) < minx || Math.min(q[0], q2[0]) > maxx) continue;
          if (Math.max(q[1], q2[1]) < miny || Math.min(q[1], q2[1]) > maxy) continue;
          const hit = segIntersect(p, p2, q, q2);
          if (hit) crossings.push({ ev: [{ c: a, pos: i + hit[0] }, { c: b, pos: j + hit[1] }] });
        }
      }
    }
  }
  return crossings;
}

// Alternate over, under, over… along every curve. For a closed planar curve
// this is always consistent; for several curves we pick each curve's phase to
// agree with the curves already woven.
function weave(curves, crossings) {
  const events = curves.map(() => []);
  crossings.forEach((x, id) => x.ev.forEach((e, k) => events[e.c].push({ id, k, pos: e.pos })));
  events.forEach((list) => list.sort((a, b) => a.pos - b.pos));
  const over = new Map(); // crossing id -> index (0/1) of the event that goes over
  let conflicts = 0;
  events.forEach((list) => {
    let phase = 0;
    const known = list.findIndex((e) => over.has(e.id));
    if (known >= 0) {
      const e = list[known];
      const isOver = over.get(e.id) === e.k;
      phase = (known % 2 === 0) === isOver ? 0 : 1;
    }
    list.forEach((e, idx) => {
      const isOver = (idx + phase) % 2 === 0;
      if (over.has(e.id)) {
        if ((over.get(e.id) === e.k) !== isOver) conflicts++;
      } else over.set(e.id, isOver ? e.k : 1 - e.k);
    });
  });
  return { over, events, conflicts };
}

// ---------------------------------------------------------------- drawing

const fmt = (v) => (Math.round(v * 10) / 10).toString();
const polyline = (pts, closed) =>
  "M" + pts.map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join("L") + (closed ? "Z" : "");

function knotSVG({ curves: fns, samples = 1600, width = 9, colours, margin = 8, viewBox }) {
  const curves = fns.map((fn) => sampleCurve(fn, samples));
  const crossings = findCrossings(curves);
  const { over, events, conflicts } = weave(curves, crossings);
  if (conflicts) console.warn(`  ! ${conflicts} weave conflict(s)`);

  const outer = width + 4.2;
  let pid = 0;
  const pieceDefs = [];
  const ribbon = (d, colour) => {
    const id = `p${pid++}`;
    pieceDefs.push(`<path id="${id}" d="${d}"/>`);
    return `<use href="#${id}" stroke="${INK}" stroke-width="${fmt(outer)}"/><use href="#${id}" stroke="${colour}" stroke-width="${width}"/><use href="#${id}" stroke="#fff6dc" stroke-opacity=".35" stroke-width="${fmt(width * 0.18)}"/>`;
  };

  // Base: every curve, outlines first so the fills merge at crossings.
  const defs = curves.map((c, i) => `<path id="c${i}" d="${polyline(c.pts.filter((_, k) => k % 2 === 0), true)}"/>`).join("");
  const base = curves.map((c, i) => `<use href="#c${i}" stroke="${INK}" stroke-width="${fmt(outer)}"/>`).join("")
    + curves.map((c, i) => `<use href="#c${i}" stroke="${colours[i % colours.length]}" stroke-width="${width}"/>`).join("")
    + curves.map((c, i) => `<use href="#c${i}" stroke="#fff6dc" stroke-opacity=".35" stroke-width="${fmt(width * 0.18)}"/>`).join("");

  // Over-pieces: redraw a short length of the upper strand at each crossing,
  // which paints its inked edges across the strand beneath.
  const pieces = [];
  crossings.forEach((x, id) => {
    const e = x.ev[over.get(id)];
    const c = curves[e.c];
    const s0 = arcAt(c, e.pos);
    // keep clear of this curve's neighbouring crossings
    const list = events[e.c];
    const k = list.findIndex((ev) => ev.id === id && ev.k === over.get(id));
    const near = [list[(k - 1 + list.length) % list.length], list[(k + 1) % list.length]]
      .map((ev) => {
        const d = Math.abs(arcAt(c, ev.pos) - s0);
        return Math.min(d, c.total - d);
      })
      .filter((d) => d > 1e-6);
    const L = Math.min(outer * 1.6, ...near.map((d) => d * 0.48));
    const pts = [];
    const steps = 10;
    for (let q = 0; q <= steps; q++) pts.push(pointAtArc(c, s0 - L + (2 * L * q) / steps));
    pieces.push(ribbon(polyline(pts, false), colours[e.c % colours.length]));
  });

  let vb = viewBox;
  if (!vb) {
    const all = curves.flatMap((c) => c.pts);
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const m = margin + outer / 2;
    vb = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) - Math.min(...xs) + 2 * m, Math.max(...ys) - Math.min(...ys) + 2 * m];
  }
  console.log(`  ${crossings.length} crossings`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.map(fmt).join(" ")}" fill="none" stroke-linejoin="round" stroke-linecap="butt">
<defs>${defs}${pieceDefs.join("")}</defs>
<g>${base}</g>
<g>${pieces.join("")}</g>
</svg>
`;
}


// A point that goes `laps` times round a stadium (two straights joined by
// semicircles), pushed in and out from it by a wave of `twists` cycles.
function stadiumCord({ length, radius, amp, twists, laps = 2 }) {
  const arc = Math.PI * radius;
  const perim = 2 * length + 2 * arc;
  const base = (s) => {
    s = ((s % perim) + perim) % perim;
    const h = length / 2;
    if (s < length) return { p: [-h + s, -radius], n: [0, -1] };
    s -= length;
    if (s < arc) { const a = -Math.PI / 2 + s / radius; return { p: [h + radius * Math.cos(a), radius * Math.sin(a)], n: [Math.cos(a), Math.sin(a)] }; }
    s -= arc;
    if (s < length) return { p: [h - s, radius], n: [0, 1] };
    s -= length;
    const a = Math.PI / 2 + s / radius;
    return { p: [-h + radius * Math.cos(a), radius * Math.sin(a)], n: [Math.cos(a), Math.sin(a)] };
  };
  return (t) => {
    const { p, n } = base((t / TAU) * laps * perim);
    const o = amp * Math.cos(twists * t);
    return [p[0] + n[0] * o, p[1] + n[1] * o];
  };
}

// ---------------------------------------------------------------- the knots

const knots = {
  // Trefoil knot: the three-lobed triquetra.
  triquetra: {
    curves: [
      (t) => [50 * (Math.sin(t) + 2 * Math.sin(2 * t)), 50 * (Math.cos(t) - 2 * Math.cos(2 * t))],
      (t) => [92 * Math.cos(t), 92 * Math.sin(t) - 0],
    ],
    width: 13,
    colours: [VERDIGRIS, GILT],
  },

  // A two-stranded cable closed into a ring (torus knot T(2, 21)).
  ring: {
    curves: [
      (t) => {
        const r = 150 + 16 * Math.cos(21 * t);
        return [r * Math.cos(2 * t), r * Math.sin(2 * t)];
      },
    ],
    samples: 3000,
    width: 9,
    colours: [RUBRIC],
  },

  // Long border band: a cord that goes twice round a long, thin stadium
  // (racetrack) shape, weaving in and out as it goes. Moving at an even pace
  // along the stadium keeps every twist the same size, ends included.
  band: {
    curves: [stadiumCord({ length: 600, radius: 13, amp: 14, twists: 33 })],
    samples: 5000,
    width: 7,
    colours: [GILT],
  },

  // Four-lobed rosette for the page corners (torus knot T(3, 4)).
  corner: {
    curves: [
      (t) => {
        const r = 52 + 34 * Math.cos(4 * t);
        return [r * Math.cos(3 * t), r * Math.sin(3 * t)];
      },
    ],
    samples: 1600,
    width: 8,
    colours: [RUBRIC],
  },
};

fs.mkdirSync(outDir, { recursive: true });
const only = process.argv.slice(2);
for (const [name, spec] of Object.entries(knots)) {
  if (only.length && !only.includes(name)) continue;
  console.log(name);
  fs.writeFileSync(path.join(outDir, `${name}.svg`), knotSVG(spec));
}
