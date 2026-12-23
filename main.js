/* Astra Sky 9: the vault as one small glass planet you can turn any way you like, with a glowing Claude-shaped remnant of a star in its middle. Every note is a flat Claude-style burst, and so is every group and every speck of dust.
   Each ray has two cords of light twisted round each other inside it, like the Double Helix Nebula, and every star has a hot middle.
   A line is only ever drawn for a real link between two notes. The number of links and the distance between two groups decide
   what it looks like: a broken thread, a cosmic web, a tidal bridge, or loops like the ones on the sun.
   Reads note names and links only. Never edits notes and never goes online. */
"use strict";
const { Plugin, ItemView, PluginSettingTab, Setting, setIcon, debounce } = require("obsidian");

const VIEW = "astra-sky-view";
const DEFAULTS = {
  palette: "claude", glow: 1, starSize: 1, dust: 1, spin: 1, comets: 1,
  glass: 0.5, names: false, openOnStart: false, places: null,
};
// bg = upper sky, lower sky. rim = glow, hot = brightest light. stars = colours given to folders, biggest first. white = one note in four.
const PALETTES = {
  claude:   { label: "Claude orange and black", bg: ["#0f0d0c", "#060505"], rim: "#e85c1f", hot: "#ffd3a1", dust: ["#b8481a", "#e0692f", "#ff9552"], stars: ["#ea5a1c", "#f4732a", "#cf4412", "#ff8540"], white: "#fff9f0" },
  astra:    { label: "Astra blue",  bg: ["#04122b", "#020916"], rim: "#2f86ff", hot: "#e9f4ff", dust: ["#2c78e6", "#cfe5ff", "#ffc890"], stars: ["#1f7dff", "#ffa448", "#ff5a26", "#8fc4ff"] },
  midnight: { label: "Black and white", bg: ["#0b0b0d", "#030304"], rim: "#a9adb8", hot: "#ffffff", dust: ["#8d929e", "#ffffff", "#c9ced9"], stars: ["#ffffff", "#c4cad6", "#e8ebf2", "#aab2c2"] },
  rose:     { label: "Rose",        bg: ["#1f0616", "#0b0208"], rim: "#ff3d84", hot: "#fff0f4", dust: ["#f0447f", "#ffd3df", "#ffc26b"], stars: ["#ff5f95", "#ffc67d", "#ffb0c8", "#c79bff"] },
};
const LENS = 2.6, SIZE = 0.76;                    // lens length outside, and how much of the window the planet fills
const CORE_LENS = 1.32, CORE_D = 0.86, LOGO = 0.30; // inside: a wider lens, how far you stand from the middle, and the size of the solid mark there
let F = LENS;                                     // the lens right now
const K = 2.5;                                    // how far the notes of a group spread over the planet
const START = [0.9701, 0.1201, -0.2107, 0];         // the side of the planet you see first
const MAP = 620;                                  // one unit of planet in pixels, so grain and gas keep their size when you zoom
// ---------------------------------------------------------------- small helpers
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const angle = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));
const frame = (d, a) => { const e = unit(Math.abs(d[1]) < 0.95 ? cross([0, 1, 0], d) : cross([1, 0, 0], d)), n = cross(d, e), c = Math.cos(a), s = Math.sin(a); return [e.map((v, i) => v * c + n[i] * s), n.map((v, i) => v * c - e[i] * s)]; }; // two directions along the ground
const go = (d, t, a) => { const c = Math.cos(a), s = Math.sin(a); return unit([d[0] * c + t[0] * s, d[1] * c + t[1] * s, d[2] * c + t[2] * s]); }; // walk from d over the planet
// turning in any direction, without ever getting stuck at a pole
const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
const qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map((v) => v / l); };
const qturn = (x, y, z) => { const a = Math.hypot(x, y, z), s = a < 1e-9 ? 0.5 : Math.sin(a / 2) / a; return [Math.cos(a / 2), x * s, y * s, z * s]; };
const qfrom = (a, b) => { const w = 1 + dot(a, b); return w < 1e-5 ? qnorm([0, ...(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]))]) : qnorm([w, ...cross(a, b)]); };
const qmix = (a, b, t) => { let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], k = 1; if (c < 0) { c = -c; k = -1; } if (c > 0.9995) return qnorm(a.map((v, i) => mix(v, b[i] * k, t))); const w = Math.acos(c), p = Math.sin((1 - t) * w) / Math.sin(w), q = (Math.sin(t * w) / Math.sin(w)) * k; return qnorm(a.map((v, i) => v * p + b[i] * q)); };
const qinv = ([w, x, y, z]) => [w, -x, -y, -z];
const qmat = ([w, x, y, z]) => [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
const flat = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const light = (h) => flat(h).map((v) => Math.pow(v, 1.6));
function rng(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(s) {                                // the same text always gives the same number from 0 to 1
  let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- the mark: twelve uneven, hand-cut rays
// measured from the Claude mark: angle, sideways shift, length at each corner of the tip, half width at the root, middle and tip
const RAYS = [[11.4, -0.041, 0.977, 0.98, 0.079, 0.078, 0.072], [52.1, -0.079, 0.997, 0.997, 0.125, 0.123, 0.102], [82.3, -0.049, 0.955, 0.953, 0.074, 0.079, 0.082],
  [117.9, -0.035, 1.063, 1.068, 0.103, 0.105, 0.111], [144.0, 0.015, 0.987, 1.0, 0.091, 0.093, 0.095], [176.6, 0.045, 0.965, 0.99, 0.057, 0.058, 0.06],
  [212.4, 0.032, 0.922, 0.923, 0.073, 0.077, 0.072], [232.1, 0.1, 0.975, 0.98, 0.066, 0.068, 0.061], [261.6, 0.089, 0.972, 0.967, 0.062, 0.069, 0.083],
  [303.7, -0.029, 0.965, 0.965, 0.083, 0.084, 0.078], [318.9, 0.008, 1.007, 1.025, 0.063, 0.06, 0.049], [352.0, -0.07, 0.985, 0.988, 0.057, 0.071, 0.078]]
  .map(([deg, off, l1, l2, w0, w1, w2]) => { const a = (deg * Math.PI) / 180; return { x: Math.cos(a), y: Math.sin(a), off, l1, l2, l: (l1 + l2) / 2, w0, w1, w2 }; });
const RAY4 = new Float32Array(RAYS.flatMap((r) => [r.x, r.y, r.l, r.off])), WID3 = new Float32Array(RAYS.flatMap((r) => [r.w0, r.w1, r.w2]));
const onRay = (r, h, v) => { const o = r.off * Math.min(1, h / 0.42) + v; return [h * r.x - o * r.y, h * r.y + o * r.x]; };
const cut = (r) => [[0, r.w0 * 0.62], [0.42, r.w0], [0.66, r.w1], [r.l1, r.w2], [r.l2, -r.w2], [0.66, -r.w1], [0.42, -r.w0], [0, -r.w0 * 0.62]].map(([h, v]) => onRay(r, h, v));
// under about ten pixels twelve rays blur into a dot, so the tiniest marks keep eight and stay open
const EIGHT = [8, 52, 92, 136, 179, 224, 267, 314].map((deg, i) => { const a = (deg * Math.PI) / 180, l = i % 3 === 1 ? 1.04 : 0.98, w = i % 2 ? 0.125 : 0.105; return [[0, w * 0.8], [l, w], [l, -w], [0, -w * 0.8]].map(([h, v]) => [h * Math.cos(a) - v * Math.sin(a), h * Math.sin(a) + v * Math.cos(a)]); });
function edge(P, x, y) {                          // distance to the edge of a cut-out, negative inside
  let d = 1e9, s = 1;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const ex = P[j][0] - P[i][0], ey = P[j][1] - P[i][1], wx = x - P[i][0], wy = y - P[i][1], t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1), bx = wx - ex * t, by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by); const a = y >= P[i][1], b = y < P[j][1], c = ex * wy > ey * wx; if ((a && b && c) || (!a && !b && !c)) s = -s;
  }
  return s * Math.sqrt(d);
}
const TEX = 256, TEX_R = 1.25, STREAM = 34;        // STREAM = little marks drifting along one tidal bridge
// Silhouette of the core. One contiguous, asymmetrical twelve-ray mark.
const SUN = [[.7,112],[4,105],[17,105],[81,112],[85,111],[83,107],[60,91],[29,72],[9,58],[8,54],[14,43],[19,41],[27,43],[65,69],[90,82],[94,83],[93,78],[68,18],[68,11],[76,5],[86,2],[96,2],[100,9],[116,72],[122,86],[124,81],[127,56],[127,11],[131,5],[138,1],[148,6],[150,10],[145,44],[138,84],[141,84],[152,74],[172,44],[186,25],[191,20],[198,20],[205,26],[209,33],[206,38],[181,69],[166,88],[168,90],[184,85],[233,65],[243,66],[248,69],[249,78],[241,85],[193,104],[173,113],[173,116],[195,118],[247,121],[254,125],[255,131],[253,139],[247,140],[187,135],[170,135],[168,138],[172,141],[219,150],[243,156],[245,159],[245,171],[241,176],[237,177],[178,158],[168,156],[166,159],[178,175],[207,212],[209,218],[205,224],[192,234],[185,235],[178,229],[150,181],[146,177],[145,181],[147,212],[152,244],[151,249],[144,252],[133,254],[126,246],[126,213],[127,181],[125,177],[123,180],[112,207],[100,242],[94,251],[89,254],[71,248],[67,242],[68,238],[93,184],[99,170],[98,168],[94,168],[55,213],[44,224],[38,226],[32,222],[26,214],[31,206],[60,175],[80,149],[82,145],[77,145],[17,169],[10,168],[5,161],[3,154],[8,147],[32,141],[73,130],[77,127],[73,124],[53,123],[14,119],[3,116]].map(([x,y])=>[(x-128)/128,(y-128)/128]);


// ---- the mark in the middle: the outline with its corners rounded off, and half its thickness
const THICK = 0.125, CORE_TEX = 256, CORE_R = 1.12;
function coreMap() {
  let P = SUN.map(([x, y]) => [x, -y]);
  for (const [most, share] of [[0.13, 0.34], [0.05, 0.25], [0.02, 0.25], [0.01, 0.25]]) { // cut every corner a little, a gentle bend more than a sharp corner, four times over
    const n = P.length, len = P.map((p, i) => Math.hypot(P[(i + 1) % n][0] - p[0], P[(i + 1) % n][1] - p[1])), bend = P.map((p, i) => { const a = P[(i + n - 1) % n], b = P[(i + 1) % n], u = [p[0] - a[0], p[1] - a[1]], w = [b[0] - p[0], b[1] - p[1]]; return Math.abs(Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1])); }), take = (i, l) => Math.min(share * l, most * mix(1, 0.34, smooth(0.35, 0.9, bend[i]))), out = [];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, l = len[i]; if (l < 1e-5) continue; const a = take(i, l) / l, b = 1 - take(j, l) / l; out.push([mix(P[i][0], P[j][0], a), mix(P[i][1], P[j][1], a)], [mix(P[i][0], P[j][0], b), mix(P[i][1], P[j][1], b)]); } P = out;
  }
  { const thin = [P[0]]; for (const p of P) { const q = thin[thin.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.011) thin.push(p); } P = thin; }
  const out = new Float32Array(CORE_TEX * CORE_TEX); for (let j = 0; j < CORE_TEX; j++) for (let i = 0; i < CORE_TEX; i++) out[j * CORE_TEX + i] = edge(P, ((i + 0.5) / CORE_TEX * 2 - 1) * CORE_R, ((j + 0.5) / CORE_TEX * 2 - 1) * CORE_R); return out;
}
const FACE = qnorm(qmul(qturn(0.20, 0, 0), qturn(0, -0.46, 0))); // how the mark stands when you arrive: turned a little, so you see its side

function markMap() {                              // one small map of edge distances keeps the mark crisp at every size
  const out = new Float32Array(TEX * TEX * 2);
  for (let j = 0; j < TEX; j++) for (let i = 0; i < TEX; i++) {
    const x = ((i + 0.5) / TEX * 2 - 1) * TEX_R, y = ((j + 0.5) / TEX * 2 - 1) * TEX_R, l = Math.hypot(x, y); let a = l - 0.07, b = l - 0.09;
    a=edge(SUN,x,y);
    for (const P of EIGHT) b = Math.min(b, edge(P, x, y));
    out[(j * TEX + i) * 2] = a; out[(j * TEX + i) * 2 + 1] = b;
  }
  return out;
}
// places for the notes of one group: single file along the rays, most linked note in the middle, next twelve at the tips
function insideSpots(n) {
  const out = [[0, 0, n > 1 ? 0.092 : 0.16]], m = n - 1, per = new Array(12).fill(0), where = [];
  for (let j = 0; j < m; j++) { const r = m < 12 ? Math.floor((j * 12) / m) : j % 12; where.push([r, per[r]++]); }
  for (const [i, k] of where) { const r = RAYS[i], c = per[i], tip = 0.895 * r.l, root = c > 3 ? 0.35 : c > 2 ? 0.42 : 0.56, gap = c > 1 ? (tip - root) / (c - 1) : 0.4, h = c > 1 ? tip - k * gap : 0.80 * r.l, p = onRay(r, h, 0); out.push([p[0], p[1], Math.min(0.42 * gap, 0.074, 0.21 * h)]); }
  return out;
}
// places for every note at once: packed side by side in rows that follow each ray, with the gaps between rays left black
function bigSpots(n) {
  const pack = (s) => {
    const out = [], grid = new Map(), cell = s * 0.94, key = (x, y) => Math.floor(x / cell) * 4096 + Math.floor(y / cell);
    const free = (x, y) => { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const c = grid.get(key(x + a * cell, y + b * cell)); if (c) for (const p of c) if (Math.hypot(p[0] - x, p[1] - y) < cell) return false; } return true; };
    RAYS.forEach((r, k) => { const w = Math.max(0, r.w1 - s * 0.45), rows = Math.max(1, Math.floor((2 * w) / (s * 0.94) + 1.15));
      for (let j = 0; j < rows; j++) { const v = rows === 1 ? 0 : (j / (rows - 1) * 2 - 1) * w; for (let h = r.l - s * (0.5 + 0.5 * (j % 2)); h > 0.02; h -= s) { const [x, y] = onRay(r, h, v); if (!free(x, y)) continue; const g = key(x, y); if (!grid.has(g)) grid.set(g, []); const p = [x, y, k, h]; grid.get(g).push(p); out.push(p); } } });
    return out;
  };
  let s = Math.min(0.30, 1.35 * Math.sqrt(1.58 / Math.max(1, n))), all = null, size = s;
  for (let i = 0, more = 26; i < 400 && more > 0; i++, s *= 0.994) { const p = pack(s); if (p.length < n) continue; more--; if (!all || p.length < all.length) { all = p; size = s; } if (all.length - n <= n * 0.003) break; }
  if (all.length > n) { const gone = new Set([...all].sort((a, b) => (RAYS[a[2]].l - a[3]) - (RAYS[b[2]].l - b[3])).slice(0, all.length - n)); all = all.filter((p) => !gone.has(p)); }
  return { spots: all, r: size * 0.485 };
}

// ---------------------------------------------------------------- turn the vault into groups, and its links into strands
function buildSky(notes, links, before) {
  const N = notes.length, near = Array.from({ length: N }, () => []);
  for (const [a, b] of links) { near[a].push(b); near[b].push(a); }
  const deg = near.map((x) => x.length), MAX = clamp(Math.round(N / 33), 12, 48), MIN = N > 300 ? 5 : 4;

  // groups follow your folders. A folder that is too big is split so notes about the same thing stay together
  const root = { name: "Vault", path: "", files: [], kids: new Map() };
  notes.forEach((n, i) => {
    let at = root;
    for (const part of n.path.split("/").slice(0, -1)) {
      if (!at.kids.has(part)) at.kids.set(part, { name: part, path: at.path ? at.path + "/" + part : part, files: [], kids: new Map(), up: at });
      at = at.kids.get(part);
    }
    at.files.push(i);
  });
  const all = (n) => [...n.files, ...[...n.kids.values()].flatMap(all)];
  const make = (n, ids, more) => Object.assign({ name: n.name === "_archive" ? "Archive" : n.name, ids, key: n.path, family: n.path.split("/").slice(0, 2).join("/"), top: n.path.split("/")[0], sub: n.up && n.up.path ? `In ${n.up.name}` : "", long: false }, more);
  // a long note and the small notes cut from it stay together: a folder named after a note right beside it, where nearly every note links to that note
  function families(n) {
    const out = [], used = new Set(), here = new Set(n.files), plain = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    for (const [name, kid] of [...n.kids]) {
      if (kid.kids.size || kid.files.length < 2) continue; const tally = new Map(); for (const i of kid.files) for (const j of near[i]) if (here.has(j) && !used.has(j) && plain(notes[j].name).startsWith(plain(name))) tally.set(j, (tally.get(j) || 0) + 1);
      const [hub, c] = [...tally].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] || [-1, 0]; if (c < kid.files.length * 0.8) continue; used.add(hub); n.kids.delete(name); out.push({ hub, ids: [hub, ...kid.files], path: kid.path });
    }
    n.files = n.files.filter((i) => !used.has(i)); return out;
  }
  function split(n, units) {                        // units are single notes, or a long note with its small notes
    const total = units.reduce((t, u) => t + u.ids.length, 0), seen = new Map(), pick = new Map(), piles = new Map(), out = [];
    for (const u of units) for (const j of near[u.hub]) seen.set(j, (seen.get(j) || 0) + 1);
    for (const u of units) {
      let best = -1, score = 3;
      for (const j of near[u.hub]) { const c = seen.get(j); if (c <= units.length * 0.5 && c > score) { score = c; best = j; } }
      pick.set(u, best); if (!piles.has(best)) piles.set(best, []); piles.get(best).push(u);
    }
    const line = [...piles.entries()].sort((a, b) => (a[0] < 0) - (b[0] < 0) || b[1].length - a[1].length).flatMap((x) => x[1]), k = Math.ceil(total / MAX); let part = [], sum = 0;
    const close = () => { const tally = new Map(); for (const u of part) tally.set(pick.get(u), (tally.get(pick.get(u)) || 0) + 1); const [t, c2] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0], base = make(n, part.flatMap((u) => u.ids), { key: n.path + "#" + (out.length + 1) }); if (t >= 0 && c2 > part.length * 0.45) base.sub = `Mostly ${notes[t].name}`; out.push(base); part = []; };
    for (const u of line) { if (part.length && sum + u.ids.length / 2 > ((out.length + 1) * total) / k) close(); part.push(u); sum += u.ids.length; } if (part.length) close();
    return out;
  }
  // a folder of very busy notes, like a list of topics, is dealt out over a few groups, so its strands spread over the whole sky
  function deal(n, ids) {
    const k = Math.ceil(ids.length / 5), hands = Array.from({ length: k }, () => []); [...ids].sort((a, b) => deg[b] - deg[a] || a - b).forEach((id, i) => hands[i % k].push(id));
    return hands.map((h, c) => make(n, h, { key: n.path + "#" + (c + 1), sub: h.slice(0, 2).map((i) => notes[i].name).join(", "), whole: true }));
  }
  function walk(n) {
    const ids = all(n); if (!ids.length) return [];
    if (ids.length <= MAX && n !== root && ids.reduce((t, i) => t + deg[i], 0) < ids.length * 40) return [make(n, ids)];
    const out = [], units = [], one = (i) => ({ hub: i, ids: [i] });
    for (const f of families(n)) f.ids.length >= 13 ? out.push(make(n, f.ids, { name: notes[f.hub].name, key: f.path, sub: n.path ? `In ${n.name}` : "", long: true })) : units.push(f);
    for (const i of n.files) units.push(one(i));
    for (const kid of n.kids.values()) for (const b of walk(kid)) b.ids.length < MIN && !b.whole ? units.push(...b.ids.map(one)) : out.push(b);
    const loose = units.flatMap((u) => u.ids); if (!loose.length) return out;
    if (loose.length > 9 && loose.reduce((t, i) => t + deg[i], 0) > loose.length * 40) out.push(...deal(n, loose)); else if (loose.length <= MAX) out.push(make(n, loose)); else out.push(...split(n, units));
    return out;
  }
  const groups = walk(root), G = groups.length, home = new Int32Array(N), linkKey = (a, b) => Math.min(a, b) * N + Math.max(a, b);
  groups.forEach((g, i) => { g.inner = []; g.sum = 0; g.ids.forEach((id) => (home[id] = i)); });
  for (const g of groups) if (g.long) { let p = notes[g.ids[1]].name; for (const i of g.ids.slice(2)) { const t = notes[i].name; let k = 0; while (k < p.length && p[k] === t[k]) k++; p = p.slice(0, k); } g.cut = p.lastIndexOf(" - ") + 1 ? p.lastIndexOf(" - ") + 3 : 0; }

  // sort every real link: inside one group, or between two groups. Sharing a group or a topic is never drawn as a link
  const pairs = new Map();
  for (const [a, b] of links) {
    const p = home[a], q = home[b]; if (p === q) { groups[p].inner.push([a, b]); continue; }
    const k = Math.min(p, q) * G + Math.max(p, q); if (!pairs.has(k)) pairs.set(k, { a: Math.min(p, q), b: Math.max(p, q), links: [] });
    pairs.get(k).links.push(p < q ? [a, b] : [b, a]); groups[p].sum++; groups[q].sum++;
  }
  const strong = [...pairs.values()].sort((x, y) => y.links.length - x.links.length || x.a - y.a || x.b - y.b);
  const rich = G > 40, good = !!before && /^6[|]/.test(before.roles || ""), had = good ? before.roles.split("|").slice(1) : [], keyAt = new Map(groups.map((g, i) => [g.key, i])), was = (c) => had.filter((r) => r.startsWith(c)).map((r) => r.slice(2).split(">").map((q) => keyAt.get(q))).filter((r) => r.every((i) => i !== undefined));
  // what stood in a special place before stays there as long as it still fits, so one new note never reshuffles the sky
  const top = groups.map((g, i) => i).sort((a, b) => groups[b].sum - groups[a].sum || a - b), ranked = [...new Set([...was("k:").map((r) => r[0]).filter((i) => top.indexOf(i) < 6), ...top])];
  // knots: the most linked groups. They stand evenly round the planet, so every view has one with cosmic webs running into it
  const knots = G >= 6 ? ranked.slice(0, rich ? 4 : G > 18 ? 2 : 1).filter((i) => groups[i].sum > 0.2 * groups[top[0]].sum) : [], knot = (i) => knots.includes(i);

  // tidal bridges: the strongest ties between different parts of the vault, never two on the same group
  const busy = new Set(knots), tides = [];
  const again = was("t:").map(([x, y]) => pairs.get(Math.min(x, y) * G + Math.max(x, y))).filter(Boolean);
  for (const p of [...again, ...strong]) { const a = groups[p.a], b = groups[p.b]; if (tides.length >= (rich ? 9 : 3)) break; if (p.links.length < 5 || a.family === b.family || busy.has(p.a) || busy.has(p.b)) continue; busy.add(p.a); busy.add(p.b);
    const swap = a.ids.length < b.ids.length; tides.push({ a: swap ? p.b : p.a, b: swap ? p.a : p.b, links: swap ? p.links.map(([x, y]) => [y, x]) : p.links, pair: p, seed: hash(a.key + b.key), open: 0 }); }
  // in a big vault every knot also gets a bridge of its own, to a group it shares many links with
  const free4 = tides.length; if (rich) for (const k of knots) { const p = [...again, ...strong].find((p) => (p.a === k || p.b === k) && p.links.length >= 8 && !busy.has(p.a === k ? p.b : p.a) && groups[p.a === k ? p.b : p.a].ids.length > 9); if (!p) continue; const o = p.a === k ? p.b : p.a; busy.add(o); tides.push({ a: o, b: k, knot: k, links: p.a === o ? p.links : p.links.map(([x, y]) => [y, x]), pair: p, seed: hash(groups[o].key + groups[k].key), open: 0 }); }
  // loops: groups where one note is linked to many of its own neighbours, such as a long note and its small notes
  const inside = groups.map((g) => { const m = new Map(); for (const [a, b] of g.inner) { m.set(a, (m.get(a) || 0) + 1); m.set(b, (m.get(b) || 0) + 1); } return [...m].sort((x, y) => y[1] - x[1] || deg[y[0]] - deg[x[0]])[0] || [-1, 0]; });
  const sunWas = new Set(was("o:").map((r) => r[0])), sunny = groups.map((g, i) => i).filter((i) => inside[i][1] >= 4 && !busy.has(i)).sort((x, y) => sunWas.has(y) - sunWas.has(x) || inside[y][1] - inside[x][1] || x - y), suns = [];

  // ---- a place on the planet for every group, all the way round
  const size = new Map(); for (const g of groups) size.set(g.family, (size.get(g.family) || 0) + g.ids.length);
  const order = [...size.keys()].sort((a, b) => size.get(b) - size.get(a) || (a < b ? -1 : 1)), most = Math.max(...groups.map((g) => g.ids.length), 1);
  const dots = Array.from({ length: 900 }, (_, i) => { const y = 1 - (2 * i + 1) / 900, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
  groups.forEach((g) => { g.seed = hash(g.key || "/"); g.colour = order.indexOf(g.family) % 4; g.mark = 13 + 27 * Math.pow(g.ids.length / most, 0.9) * mix(0.72, 1.12, (g.seed * 13.7) % 1); g.r = K * (0.011 + 0.0056 * Math.sqrt(g.ids.length) + 0.00016 * g.mark); g.alt = 1; g.at = dots[Math.floor(hash(g.key + "x") * 900)]; g.pin = false; });
  // the special places are shared out evenly, so there is something to see from every side: knots first, then bridges, then the big loops
  const taken4 = [], claim = (g, d, r) => { g.at = d; g.pin = true; taken4.push([d, r]); }, roomy = () => { let best = dots[0], gap = -9; for (const d of dots) { let m = 9; for (const [t, r] of taken4) m = Math.min(m, angle(d, t) - r); if (m > gap + 1e-6) { gap = m; best = d; } } return [best, gap]; };
  const FOUR = [[0, 0, 1], [0, 0.9428, -0.3333], [-0.8165, -0.4714, -0.3333], [0.8165, -0.4714, -0.3333]], sideways = (d, w) => { const [e, n] = frame(d, 0); return e.map((v, i) => v * Math.cos(w) + n[i] * Math.sin(w)); };
  const arms = [], armed = new Set(); knots.forEach((k, i) => { const g = groups[k]; g.mark = i ? 40 : 47; g.r = Math.max(g.r, 0.045 * K); claim(g, FOUR[i], 0.44); g.arms = []; });
  tides.forEach((t) => { if (t.knot === undefined) return; const a = groups[t.a], b = groups[t.b]; claim(a, go(b.at, sideways(b.at, t.seed * 6.283), 0.60), a.r + 0.06); });
  tides.forEach((t, i) => { if (t.knot !== undefined) return; const a = groups[t.a], b = groups[t.b], c = roomy()[0], d = sideways(c, t.seed * 6.283), w = i < 4 ? 0.37 : 0.29; claim(a, go(c, d, -w), a.r + 0.05); claim(b, go(c, d, w), b.r + 0.05); taken4.push([c, 0.10]); });
  for (const i of sunny) { if (suns.length >= (rich ? 14 : 4)) break; const [d, gap] = roomy(), g = groups[i]; if (gap < g.r + 0.05) break; suns.push(i); claim(g, d, g.r + 0.08); }
  // each knot takes the groups it shares most links with, in turns, so all of them get their arms
  for (let n = 0; n < 6; n++) for (const k of knots) { const p = strong.find((p) => (p.a === k || p.b === k) && p.links.length >= 5 && !knot(p.a === k ? p.b : p.a) && !groups[p.a === k ? p.b : p.a].pin && !armed.has(p.a === k ? p.b : p.a)); if (p) { armed.add(p.a === k ? p.b : p.a); arms.push(p); groups[k].arms.push(p.a === k ? p.b : p.a); } }
  for (const k of knots) groups[k].arms.forEach((j, i, l) => { const g = groups[k]; groups[j].at = go(g.at, sideways(g.at, ((i + 0.25 + 0.3 * g.seed) / l.length) * 6.283), 0.46); });
  const roleList = [...knots.map((i) => "k:" + groups[i].key), ...tides.map((t) => "t:" + groups[t.a].key + ">" + groups[t.b].key), ...suns.map((i) => "o:" + groups[i].key)], roles = "6|" + roleList.join("|"), part = (list) => { const m = new Map(); for (const r of list) for (const q of r.slice(2).split(">")) m.set(q, r); return m; }, now = part(roleList), then = part(had);
  const old = good ? new Proxy(before.spots || {}, { get: (s, q) => (before.loading || now.get(q) === then.get(q) ? s[q] : undefined) }) : null;
  const tied = new Set(arms.map((p) => p.a * G + p.b)), kept = groups.map((g) => { const k = old && old[g.key]; if (k && k.length === 3) { g.at = unit(k); g.save = k; } return !!g.save; });
  const pull = [...arms, ...strong.filter((p) => !knot(p.a) && !knot(p.b) && !tides.some((t) => t.pair === p)).slice(0, rich ? 40 : 14)];
  for (let n = 0, steps = 420; n < steps; n++) {        // push groups apart until each has its own patch of planet, and let linked ones drift together
    const heat = 1 - n / steps, move = new Float64Array(G * 3), push = (i, j, x, y, z, f) => { move[i * 3] += x * f; move[i * 3 + 1] += y * f; move[i * 3 + 2] += z * f; move[j * 3] -= x * f; move[j * 3 + 1] -= y * f; move[j * 3 + 2] -= z * f; };
    for (let i = 0; i < G; i++) for (let j = i + 1; j < G; j++) {
      const a = groups[i], b = groups[j], x = a.at[0] - b.at[0], y = a.at[1] - b.at[1], z = a.at[2] - b.at[2], want = a.r + b.r + (tied.has(i * G + j) ? 0.13 : 0.040), reach = want * 1.5; if (Math.abs(x) > reach || Math.abs(y) > reach || Math.abs(z) > reach) continue;
      const d = Math.hypot(x, y, z); if (d < 1e-5) { push(i, j, 0.6, 0.7, 0.4, 0.01); continue; } if (d < reach) push(i, j, x / d, y / d, z / d, d < want ? (want - d) * 0.42 : 0.004 * heat);
    }
    for (const p of pull) { const a = groups[p.a], b = groups[p.b], x = a.at[0] - b.at[0], y = a.at[1] - b.at[1], z = a.at[2] - b.at[2], d = Math.hypot(x, y, z) || 1e-6, f = Math.min(0.05, (d - a.r - b.r - 0.14) * 0.012 * Math.sqrt(p.links.length)) * heat; if (f > 0) push(p.a, p.b, -x / d, -y / d, -z / d, f); }
    groups.forEach((g, i) => { if (g.pin || kept[i]) return; const x = move[i * 3], y = move[i * 3 + 1], z = move[i * 3 + 2], l = Math.hypot(x, y, z), k = l > 0.10 ? 0.10 / l : 1; g.at = unit([g.at[0] + x * k, g.at[1] + y * k, g.at[2] + z * k]); });
  }
  for (const g of groups) { g.save = g.save || g.at.map((v) => +v.toFixed(4)); g.at = unit(g.save); }
  const flares = groups.map((g, i) => i).filter((i) => inside[i][1] >= 6 && !suns.includes(i) && !knot(i) && (groups[i].seed * 11.7) % 1 < 0.62);
  // ---- where each note floats: thick in the middle of its group, thinning out to single stars at the edge
  const dir = new Float32Array(N * 3), alt = new Float32Array(N), px = new Float32Array(N), phase = new Float32Array(N), white = new Uint8Array(N), calm = new Float32Array(N), rank = new Uint16Array(N), loops = [];
  notes.forEach((n, i) => { const h = hash(n.path); white[i] = h < 0.25 ? 1 : 0; phase[i] = (h * 61.7) % 1; px[i] = 4.9 + 4.1 * Math.min(1, Math.sqrt(deg[i]) / 9); });
  groups.forEach((g, gi) => {
    const high = suns.includes(gi), sun = high || flares.includes(gi) ? inside[gi][0] : -1, big = high ? mix(1.0, 1.35, (g.seed * 5.3) % 1) : mix(0.42, 0.98, Math.pow((g.seed * 5.3) % 1, 1.4)); g.ids.sort((x, y) => (y === sun) - (x === sun) || deg[y] - deg[x] || x - y);
    const n = g.ids.length, hole = 0.0066 + g.mark * 0.00055, tilt = g.seed * 6.283, thin = mix(0.62, 1, (g.seed * 7.3) % 1), P = [], r = rng((g.seed * 1e9) | 0);
    const feet = sun >= 0 ? near[sun].filter((j) => home[j] === gi).sort((x, y) => deg[y] - deg[x] || x - y).slice(0, high ? 5 + Math.floor((g.seed * 17) % 3) : 2 + Math.floor((g.seed * 17) % 5)) : [], side = g.seed < 0.5 ? 1 : -1, fan = (f) => ((f * 0.618 + 0.15) % 1) * 1.45 - 0.12, lift = hole * (high ? 0.75 : 0.55) + 0.006, [E, U] = (g.lie = frame(g.at, g.seed * 6.283));
    g.ids.forEach((id, k) => {
      if (id === sun) { P.push([-side * 0.034 * big, lift, 1]); return; }
      const f = feet.indexOf(id); if (f >= 0) { const w = fan(f), l = (0.018 + f * 0.0125 + 0.003 * r()) * big; P.push([side * (l * Math.cos(w) - 0.034 * big), lift + l * Math.sin(w) - 0.002, 1]); return; }
      const a = k * 2.39996 + 0.7 * r(), d = hole + Math.max(0.010, g.r - hole) * Math.pow((k + 0.6) / n, 0.86) * mix(0.9, 1.14, r()), x = Math.cos(a) * d, y = Math.sin(a) * d * thin; let ox = x * Math.cos(tilt) - y * Math.sin(tilt), oy = x * Math.sin(tilt) + y * Math.cos(tilt);
      P.push([ox, oy, 0]);
    });
    for (let s = 0; s < 40; s++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const dx = P[i][0] - P[j][0], dy = P[i][1] - P[j][1], d = Math.hypot(dx, dy) || 1e-5, w = 0.0092; if (d >= w) continue; const f = ((w - d) * 0.5) / d; if (!P[i][2]) { P[i][0] += dx * f; P[i][1] += dy * f; } if (!P[j][2]) { P[j][0] -= dx * f; P[j][1] -= dy * f; } }
    const S = insideSpots(n); g.spots = S;
    g.ids.forEach((id, k) => { rank[id] = k; const l = Math.hypot(P[k][0], P[k][1]) || 1e-9; dir.set(go(g.at, E.map((v, c) => (v * P[k][0] + U[c] * P[k][1]) / l), l * K), id * 3); alt[id] = P[k][2] ? 1.006 : 1.004 + 0.034 * phase[id] * phase[id];
      let c = 0; for (const o of P) c += Math.max(0, 1 - Math.hypot(o[0] - P[k][0], o[1] - P[k][1]) / 0.024); calm[id] = 1 / (1 + 0.55 * (c - 1)); });
    if (sun >= 0) loops.push({ g: gi, hub: sun, high, feet: feet.map((id, k, l) => ({ id, up: ((w, q) => unit(g.at.map((v, c) => v * Math.cos(w) + (U[c] * Math.cos(q) - E[c] * side * Math.sin(q)) * Math.sin(w))))(((k * 0.618 + 0.55) % 1 - 0.34) * (high ? 1.5 : 1.2), fan(k)), h: mix(0.62, high ? 1.12 : 1.05, hash(notes[id].path + "h")) * (k % 3 === 1 ? 0.8 : 1) * (high ? 1 : mix(0.55, 1.15, (g.seed * 3.1) % 1)), seed: hash(notes[id].path + "l") })) });
  });

  // ---- cosmic webs: pairs of groups with many real links between them. Every fibre is one link
  const held = new Array(G).fill(0), webs = [], route = new Map(), taken = new Set(tides.map((t) => t.pair)), lane = (list, a, b, kind, idx) => {
    const A = groups[a].at, B = groups[b].at, lat = unit(cross(A.map((v, c) => v + B[c]), B.map((v, c) => v - A[c]))), sg = kind === 3 && tides[idx].seed >= 0.5 ? -1 : 1, sidew = (id) => sg * ((dir[id * 3] - A[0]) * lat[0] + (dir[id * 3 + 1] - A[1]) * lat[1] + (dir[id * 3 + 2] - A[2]) * lat[2]);
    const s = list.map(([x, y]) => ({ a: x, z: y, seed: hash(notes[x].path + "|" + notes[y].path), at: sidew(x) })).sort((x, y) => x.at - y.at || x.seed - y.seed);
    s.forEach((f, i) => { f.slot = s.length > 1 ? (i / (s.length - 1)) * 2 - 1 : 0; route.set(linkKey(f.a, f.z), [kind, idx, f.slot, f.seed]); }); return s; };
  const far = (p) => angle(groups[p.a].at, groups[p.b].at), score = (p) => (arms.includes(p) ? 100 : 1) * (p.links.length / (0.22 + far(p)));
  const room = (i) => (knot(i) ? 7 : 3), limit = rich ? 48 : 14, least = rich ? 5 : 8;
  for (const p of strong.filter((p) => p.links.length >= least && !taken.has(p)).sort((x, y) => score(y) - score(x))) {
    if (webs.length >= limit) break; if (far(p) > 1.05 || held[p.a] >= room(p.a) || held[p.b] >= room(p.b)) continue;
    held[p.a]++; held[p.b]++; taken.add(p); const fibres = lane(p.links, p.a, p.b, 1, webs.length), show = Math.min(fibres.length, clamp(Math.round(1.8 * Math.sqrt(fibres.length)), 6, 15));
    fibres.forEach((f, i) => (f.calm = Math.floor((i * show) / fibres.length) !== Math.floor(((i - 1) * show) / fibres.length))); webs.push({ a: p.a, b: p.b, fibres, show, soft: knot(p.a) || knot(p.b) ? 0.72 : 1, seed: hash(groups[p.a].key + groups[p.b].key), bend: mix(-0.055, 0.055, hash(groups[p.b].key + groups[p.a].key)), thick: 0, open: 0 });
  }
  tides.forEach((t, i) => { t.fibres = lane(t.links, t.a, t.b, 3, i); });

  loops.forEach((l, i) => l.feet.forEach((f, k) => route.set(linkKey(l.hub, f.id), [2, i, k, f.seed])));

  // ---- everything else stays a hairline: links inside a group, plus a few to the strongest partner of any group left without a strand
  const loop = new Set(loops.flatMap((l) => l.feet.map((f) => linkKey(l.hub, f.id)))), hair = [];
  for (const g of groups) for (const [a, b] of g.inner) if (!loop.has(linkKey(a, b))) hair.push([a, b, 1]);
  const alone = new Set(groups.map((_, i) => i)); for (const w of [...webs, ...tides]) { alone.delete(w.a); alone.delete(w.b); }
  for (const p of strong) { if (taken.has(p) || (!alone.has(p.a) && !alone.has(p.b)) || far(p) > 1.4) continue; alone.delete(p.a); alone.delete(p.b); const n = Math.min(far(p) > 0.9 ? 2 : 3, p.links.length); for (let i = 0; i < n; i++) { const [a, b] = p.links[Math.floor((i * p.links.length) / n)]; hair.push([a, b, far(p) > 0.9 ? 0.55 : 0.8]); } }

  const spots = {}; for (const g of groups) spots[g.key] = g.save;
  const count = { knots: knots.length, knotPairs: strong.filter((p) => knot(p.a) && knot(p.b)).map((p) => p.links.length).join(), links: links.length, insideGroups: groups.reduce((s, g) => s + g.inner.length, 0), hairlines: hair.length, webs: webs.length, webLinks: webs.reduce((s, w) => s + w.fibres.length, 0), webFibresShown: webs.reduce((s, w) => s + w.show, 0), tides: tides.length, tideLinks: tides.reduce((s, t) => s + t.fibres.length, 0), loops: loops.length, loopLinks: loop.size, white: white.reduce((s, v) => s + v, 0) };
  return { knots, notes, links, near, deg, groups, home, rank, dir, alt, px, phase, white, calm, webs, tides, loops, hair, route, linkKey, places: { roles, spots }, count };
}

// ---------------------------------------------------------------- shaders
const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uSh; uniform float uD,uA,uH,uT,uM,uFoc,uI,uPx; uniform sampler2D uS;
uniform float uF,uSee,uIn; uniform sampler2D uL;
#define F uF
const float PI=3.14159265;
float gap(float back){ return 1.-back*texelFetch(uL,ivec2(gl_FragCoord.xy),0).a; } // what is behind the solid mark is covered by it
float ez(float t){ t=clamp(t,0.,1.); return t*t*t*(t*(t*6.-15.)+10.); }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y); }
float fbm(vec2 p){ return (.5*noise(p)+.25*noise(p*2.03+7.1)+.125*noise(p*4.1+3.7))/.875; }
`;
const VERT = HEAD.replace(/float gap[^\n]*\n/, "");
const FULL_V = VERT + `out vec2 v; void main(){ v=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(v*2.-1.,0.,1.); }`;
const CORE_F = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uText; uniform float uDive,uReveal;
void main(){ vec2 p=(v*2.-1.-uSh)*vec2(uA,1.)/uReveal, t=vec2(p.x/.98,(-p.y-1.40)/.49)+.5; if(any(lessThan(t,vec2(-.4)))||any(greaterThan(t,vec2(1.4)))) discard;
  float text=texture(uText,clamp(t,vec2(0.),vec2(1.))).r; vec2 e=(t-.5)*2.; float soft=.86*exp(-dot(e*vec2(1.25,1.1),e*vec2(1.25,1.1))*1.6);
  o=vec4(mix(vec3(1.,.958,.90),vec3(.93,.64,.49),smoothstep(.56,.61,t.y))*text,max(text,soft))*uDive; }`;
// The core is modelled on a real object, the supernova remnant Pa 30: straight threads of gas flung out by one white-hot star that survived,
// an empty pocket round that star with a sharp inner edge, no clumps, and a faint halo. Here the threads fill the shape of the mark, and all of it turns with the planet
const LOGO_F = HEAD + `in vec2 v; out vec4 o; uniform mat3 uR; uniform sampler2D uMap; uniform vec3 uLamp,uClay,uDeep; uniform float uLight,uShow,uPix,uPhoto;
const float Z=${THICK};
// the layers of the real photograph, in shades of Claude's orange only: an ivory star, a cream glow, a clay body, tan and burnt threads, and a rust haze
vec3 ink(float r,float g,float b){ return pow(vec3(r,g,b)/255.,vec3(1.75)); }
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float sd(vec2 q){ return texture(uMap,q/(2.*${CORE_R})+.5).r; }
// one family of threads: n of them round the circle, m deep. They run straight out and each ends where it likes
float threads(float a,float r,float w,float n,float m,float seed){ float B=w*m, lb=floor(B), A=a*n/(2.*PI)+.5*mod(lb,2.); A+=.22*sin(r*9.+lb*2.+seed); float la=mod(floor(A),n); vec2 id=vec2(la+seed*17.,lb+seed*5.); float h=h1(id), g=h1(id+31.7);
  vec2 f=vec2(fract(A)-.5+(g-.5)*.34,(fract(B)-.5)*.9); float run=fract(r*.55-uT*.055-h*7.), puff=1.+1.1*exp(-pow((run-.5)*9.,2.));
  return exp(-dot(f,f)*19.)*(.16+1.5*h*h*h)*puff*smoothstep(mix(.94,1.22,g),mix(.80,1.08,g),r); }
void main(){ vec2 s=v*2.-1.-uSh; vec3 O=transpose(uR)*vec3(0.,0.,uD/${LOGO}), D=normalize(transpose(uR)*vec3(s.x*uA/F,s.y/F,-1.));
  float tc=-dot(O,D); vec3 C=O+D*tc; float b=length(C), px=uPix; vec3 sum=vec3(0.); float left=1., star=1.; if(b>1.75) discard;
  vec3 hot=pow(uLamp,vec3(1.5))*vec3(1.08,.88,.66), mid=pow(uClay,vec3(1.75))*vec3(1.30,1.22,.70), low=pow(uDeep,vec3(1.25))+mid*.05;
  vec3 ivory=ink(250.,249.,245.), cream=ink(255.,222.,178.)*1.10, peach=ink(246.,160.,98.)*1.15, clay=ink(228.,106.,48.)*1.35, tan=ink(255.,176.,98.)*1.12, burnt=ink(176.,58.,18.)*1.20, rust=ink(150.,50.,16.)*1.10, ember=ink(104.,32.,10.);
  // through the slab the mark fills
  float dz=abs(D.z)<1e-3?1e-3:D.z, t0=(-Z-O.z)/dz, t1=(Z-O.z)/dz, span=sqrt(max(0.,1.21-b*b)); if(t0>t1){ float x=t0; t0=t1; t1=x; } t0=max(t0,tc-span); t1=min(t1,tc+span); float lit=-1., wall=0.;
  if(t1>t0&&b<1.1){ float n=clamp((t1-t0)/.0125,14.,64.), st=(t1-t0)/n, t=t0+st*.5; for(int i=0;i<64;i++){ if(t>t1||left<.02) break; vec3 p=O+D*t; if(t>tc&&star==1.) star=left; vec2 q=p.xy; float e=sd(q)+.006*smoothstep(.25,.6,length(q));
      if(e>.03){ t+=max(st,(e-.02)*.8); continue; }
      vec2 c=vec2(e+.03,abs(p.z)-Z+.03); float d=min(max(c.x,c.y),0.)+length(max(c,0.))-.03, in1=smoothstep(.004,-mix(.026,.085,smoothstep(.74,1.02,length(p))),d); if(in1<=0.){ t+=st; continue; }
      if(lit<0.){ float k=.012; vec2 g=vec2(sd(q+vec2(k,0.))-sd(q-vec2(k,0.)),sd(q+vec2(0.,k))-sd(q-vec2(0.,k)))/(2.*k); vec2 cm=max(c,vec2(1e-4)); cm/=length(cm); vec3 N=normalize(vec3(g/max(length(g),1e-3)*cm.x,sign(p.z)*cm.y)); N=uR*N; wall=smoothstep(.55,.85,cm.x); lit=.5+.5*dot(N,normalize(vec3(-.50,.62,.60))); }
      float r=length(p), a=atan(q.y,q.x), w=p.z/(Z*mix(.55,1.,smoothstep(0.,.8,r))), pocket=smoothstep(.070,.120,r), lip=exp(-pow((r-.125)/.020,2.));
      float fine=mix(.42,1.,smoothstep(.12,.26,r)), th=threads(a,r,w,132.,3.,1.)*1.25+threads(a,r,w,286.,6.,2.)*.85; th=mix(.36,th,fine);
      float dens=in1*pocket, f=exp(-max(0.,r-.10)*3.6), rim=exp(-pow((e+.016)/.011,2.))*smoothstep(.35,.95,abs(p.z)/Z)*smoothstep(.22,.40,r)*(1.-wall); vec3 col=mix(mix(low*1.5,mid,smoothstep(.0,.30,f+.30*th)),hot,smoothstep(.50,1.15,f+.10*th)); col=mix(col,hot*.8,.55*smoothstep(.75,1.7,th));
      if(uPhoto>.5){ float hue=.5+.5*sin(a*41.+2.2*sin(a*17.+1.)+w*2.6), hu2=.5+.5*sin(a*29.+1.7*sin(a*11.)-w*3.1);
        vec3 c1=mix(peach,clay,smoothstep(.13,.37,r+.20*(hue-.5))); c1=mix(c1,tan,.85*smoothstep(.58,1.04,r+.46*(hue-.5))); c1=mix(c1,burnt,.80*smoothstep(.62,.95,hu2)*smoothstep(.50,.88,r)); c1=mix(c1,peach,.42*smoothstep(.80,.98,1.-hu2)*smoothstep(1.05,.50,r)); c1=mix(cream,c1,smoothstep(.07,.16,r));
        col=mix(c1*.26,c1,smoothstep(.0,.30,f+.30*th)); col=mix(col,ivory*.85,.34*smoothstep(.85,1.8,th)+.30*smoothstep(.75,1.05,f)); }
      vec3 S=col*(th*(1.10+.85*f*f)+.075+.13*f+lip*.16+rim*(.75+.5*f))*mix(.24,1.70,lit*lit*.6+lit*.4)*mix(1.,mix(.16,.62,smoothstep(.30,.95,r)),wall); float ab=dens*(26.+16.*th), k=exp(-ab*st); sum+=left*S*(1.-k); left*=k; t+=st; } }
  float solid=max(1.-left,smoothstep(.17,.12,b)*step(0.,t1-t0)*mix(1.,0.,step(1.1,b)));
  // the star that survived, and the wind that fills the pocket
  float bb=b*b; sum+=(vec3(1.,.93,.82)*(3.*exp(-bb/.00060)+.45*exp(-bb/.0032))+mix(hot*.26*exp(-bb/.016),cream*.62*exp(-bb/.0055)+peach*.20*exp(-bb/.030),uPhoto)+mix(mid*.07,peach*.10,uPhoto)*exp(-bb/.12))*mix(.25,1.,star);
  // the halo: the same threads, thinned out in every direction round it
  vec3 q=C/max(b,1e-3); float el=asin(clamp(q.z,-1.,1.)), az=atan(q.y,q.x), fall=smoothstep(.62,1.02,b)*exp(-max(0.,b-.95)*3.4)*smoothstep(1.75,1.2,b), fz=threads(az,.45,el*1.3,150.,9.,3.)+.7*threads(az,.5,el*1.3,310.,17.,4.); vec3 far=mix(mid,low*2.,smoothstep(.6,1.4,b)); far=mix(far,mix(mix(clay*.8,rust,smoothstep(.85,1.10,b)),ember,smoothstep(1.10,1.55,b))*1.15,uPhoto); sum+=left*far*(fz*.22+mix(.022,.040,uPhoto))*fall;
  o=vec4(sum*uLight,solid*.96)*uShow; }`;
const PUT_F = HEAD + `in vec2 v; out vec4 o; void main(){ o=texelFetch(uL,ivec2(gl_FragCoord.xy),0); }`;
const SKY_F = HEAD + `in vec2 v; out vec4 o; uniform vec3 uBg0,uBg1,uRim,uHot;
void main(){ vec2 p=(v*2.-1.)*vec2(uA,1.); float Rs=F/sqrt(max(.025,uD*uD-1.)); vec2 q=p-uSh*vec2(uA,1.); float r=length(q), d=r-Rs, up=max(d,0.), dn=min(d,0.), an=atan(q.x,q.y), sz=clamp(Rs/.76,.45,1.6), on=(1.-uM)*(1.-uFoc*.96)*smoothstep(1.03,1.45,uD);
  float open=ez(uI*1.9-abs(an)*.27), lit=.30+.70*pow(.5+.5*cos(an+.55),1.4), edge=smoothstep(-.0015,.0015,d), px=d*uH*.5/uPx/sz;
  vec3 c=mix(uBg1,uBg0,smoothstep(-1.2,.9,p.y)); c*=mix(1.,mix(.34,1.,edge),on);
  vec2 u=q/Rs; float lam=max(0.,dot(vec3(u,sqrt(max(0.,1.-dot(u,u)))),vec3(-.46,.62,.635))); // the planet is lit from the top left, so it reads as a ball
  c+=uRim*uIn*exp(-dot(q,q)*1.5)*.030; c+=on*uRim*open*(edge*(exp(-up*5.4/sz)*.046+exp(-up*17./sz)*.200*lit)+(1.-edge)*(.004+.030*lam*lam+exp(dn*6.5/sz)*.060*lit+exp(dn*24./sz)*.170*lit));
  float line=exp(-px*px*.75), veil=0., fog=0.; vec2 ring=vec2(sin(an),cos(an)); if(px>-8.&&px<60.) for(int i=0;i<6;i++){ float f=float(i), b=smoothstep(.40,.76,noise(ring*(1.7+.25*f)+vec2(f*17.,f*5.+uT*.014)));
    float y=(px-(5.+f*2.7+(2.6+1.7*f)*sin(an*(6.+2.*f)+f*2.1+uT*.03)+(1.3+.8*f)*sin(an*(16.-f)+f*4.3-uT*.02)+6.*(noise(ring*3.4+vec2(f*9.,f*3.))-.5)))/(.80+.15*f); veil+=exp(-y*y)*b*(.60-.06*f); fog+=exp(-y*y*.020)*b*.050; }
  c+=on*open*(mix(uRim,uHot,.42)*line*(.10+.78*lit)+(mix(uRim,uHot,.45)*veil+uRim*fog)*(.05+1.05*lit*lit)); o=vec4(c,1.); }`;
// ---- strands. Each one is a ribbon along a path; the kind decides both the path and the texture
const PATH = VERT + `in vec4 iA,iZ,iG,iH,iK,iE; uniform float uSeg; out float vT,vX,vF,vW,vZ; flat out vec4 vK,vE; flat out float vL;
vec4 proj(vec3 p){ float z=uD-p.z; return vec4(p.x*F/uA+uSh.x*z,p.y*F+uSh.y*z,z<.012?2.*abs(z)+1.:0.,z); }
float facing(vec3 p){ return dot(normalize(p),normalize(vec3(0.,0.,uD)-p)); }
float see(vec3 p){ return uSee<.01?0.:mix(max(uSee*.62,iE.x>.5?.55:0.)*smoothstep(.18,.62,-facing(p)),1.,uIn); }
float seen(vec3 p){ vec3 c=vec3(0.,0.,uD), v=p-c; float L=length(v), tc=dot(-c,v/L), h=uD*uD-tc*tc; return 1.-smoothstep(0.,.02,L-tc)*(1.-smoothstep(.985,1.0,h))*(1.-see(p)); }
// over the edge of the planet a strand runs straight away from you: there it thins out instead of doubling back on itself
float brim(vec3 p,vec3 run){ vec3 v=p-vec3(0.,0.,uD); float L=length(v), tc=-uD*v.z/L, h=uD*uD-tc*tc, slant=length(cross(run,v))/max(L*length(run),1e-7); return smoothstep(.07,.32,slant)*(1.-smoothstep(0.,.12,L-tc)*(1.-smoothstep(1.045,1.10,h))*(1.-see(p))); }
vec3 across(){ return normalize(cross(iG.xyz+iH.xyz,iH.xyz-iG.xyz)+vec3(1e-7)); } // sideways over the ground. It belongs to the planet, so nothing flips over while you turn it
vec3 ride(vec3 a,vec3 z,float t,float h){ float la=length(a), lz=length(z); vec3 p=a/la, q=z/lz; float w=acos(clamp(dot(p,q),-.9996,.9996)); vec3 d=w<.04?mix(p,q,t):sin((1.-t)*w)*p+sin(t*w)*q; h=min(h,(iE.x>.5?.6:mix(.06,1.,uFoc))*length(z-a)); return normalize(d+vec3(0.,1e-5,0.))*mix(la,lz,t)*(1.+h*4.*t*(1.-t)); }
// cosmic web: fibres leave their own notes, squeeze through a shared narrow middle and fan out again
vec3 spine(float t){ float L=length(iH.xyz-iG.xyz), b=iE.w; return ride(iG.xyz,iH.xyz,t,.012)+across()*L*(iH.w*sin(PI*t)+.020*sin(2.*PI*t+b*6.)); }
vec3 web(float t){ vec3 d=iH.xyz-iG.xyz; float q=max(dot(d,d),1e-8), ta=clamp(dot(iA.xyz-iG.xyz,d)/q,0.,.49), tz=1.+clamp(dot(iZ.xyz-iH.xyz,d)/q,-.49,0.), T=mix(ta,tz,t), b=iE.w*40.;
  float k=smoothstep(.0,.42,t)*smoothstep(1.,.58,t), x=iK.y+.42*sin(T*8.+iK.y*4.+b)+.20*sin(T*19.+iK.z*40.); // each fibre joins the band at the point nearest to its own note, so it never has to turn back
  return spine(T)+(iA.xyz-spine(ta))*(1.-smoothstep(0.,.42,t))+(iZ.xyz-spine(tz))*smoothstep(.58,1.,t)+across()*x*iG.w*k; }
// coronal loop: half an ellipse standing on two notes
vec3 loop(float t){ float c=.5-.5*cos(PI*t); return mix(iA.xyz,iZ.xyz,c)+iG.xyz*iG.w*sin(PI*t); }
// tidal bridge: an arm unwinds from behind the bigger group, sweeps over with one bend and breaks up round the other.
// It is a bent sheet that stands up from the planet and leans over to one side, so you can look at it from all round
const float T1=.24, T2=.84;
vec2 ends(){ vec2 e=vec2(iG.w,iH.w); return e*min(1.,length(iH.xyz-iG.xyz)/(4.4*(e.x+e.y))); }
vec2 arm(float t,float L,float a,float b){ const float a0=4.35,a1=2.15,b0=.92,b1=-1.25;
  if(t<T1){ float u=t/T1, g=mix(a0,a1,u); return a*mix(.70,1.12,u)*vec2(cos(g),sin(g)); }
  if(t>T2){ float u=(t-T2)/(1.-T2), g=mix(b0,b1,u); return vec2(L,0.)+b*mix(1.05,.72,u)*vec2(cos(g),sin(g)); }
  float u=(t-T1)/(T2-T1), v=u*u, w=v*u; vec2 p0=a*1.12*vec2(cos(a1),sin(a1)), p1=vec2(L,0.)+b*1.05*vec2(cos(b0),sin(b0)), m0=(vec2(sin(a1),-cos(a1))+.17*vec2(cos(a1),sin(a1)))*L*1.45, m1=(vec2(sin(b0),-cos(b0))-.145*vec2(cos(b0),sin(b0)))*L*1.45;
  return (2.*w-3.*v+1.)*p0+(w-2.*v+u)*m0+(3.*v-2.*w)*p1+(w-v)*m1; }
float armW(float t,float a,float b){ float fan=smoothstep(.0,.33,t)*(1.-smoothstep(.31,.70,t)); return .0080+a*.64*fan+b*.40*smoothstep(T2-.04,1.,t); }
vec3 lay(vec2 q,float L){ float up=.5*(q.y+sqrt(q.y*q.y+.0016)); return normalize(mix(iG.xyz,iH.xyz,q.x/L)+across()*(iE.w<.5?1.:-1.)*q.y*.62)*(1.010+.80*up); }
vec3 tide(float t,float off){ vec2 e=ends(); float L=max(length(iH.xyz-iG.xyz),1e-4); vec2 q=arm(t,L,e.x,e.y); q.y+=off; return lay(q,L); }
const float TA=.24, TZ=.80;
vec3 held(float T){ vec2 r=ends(); return tide(T,iK.y*max(.7*armW(T,r.x,r.y),.016)); }
vec3 path(float t){ int k=int(iK.x+.5); if(k==6) return mix(iA.xyz,iZ.xyz,t); if(k==1) return web(t); if(k==2) return loop(t); if(k==3) return held(mix(TA,TZ,t))+(iA.xyz-held(TA))*(1.-smoothstep(0.,.40,t))+(iZ.xyz-held(TZ))*smoothstep(.56,1.,t); if(k==4) return spine(t); if(k==5) return tide(t,0.); return ride(iA.xyz,iZ.xyz,t,iG.w); }
void main(){ int k=int(iK.x+.5); float t=float(gl_VertexID>>1)/uSeg, s=float(gl_VertexID&1)*2.-1., e=.6/uSeg; vec3 p=path(t), pn=path(min(t+e,1.)), pm=path(max(t-e,0.)); vec4 C=proj(p); float w, big=F*uH*.5/max(C.w,.03), show;
  if(k==4){ float pinch=smoothstep(.0,.42,t)*smoothstep(1.,.58,t), wide=mix(iG.w,iK.y,pinch); vec3 P=normalize(p+across()*s*wide)*length(p); C=proj(P); w=wide*big; show=seen(P)*smoothstep(.02,.45,mix(facing(P),abs(facing(P)),step(.01,uSee))); }
  else if(k==5){ vec2 r=ends(); float L=max(length(iH.xyz-iG.xyz),1e-4), wide=1.25*armW(t,r.x,r.y); vec2 n=normalize(arm(min(t+e,1.),L,r.x,r.y)-arm(max(t-e,0.),L,r.x,r.y)); vec3 P=lay(arm(t,L,r.x,r.y)+vec2(-n.y,n.x)*s*wide,L); C=proj(P); w=wide*big; show=seen(P); }
  else { vec4 N=proj(pn), M=proj(pm); vec2 dir=(N.xy/max(N.w,.01)-M.xy/max(M.w,.01))*vec2(uA,1.); dir=normalize(dir+vec2(1e-6)); w=iE.x>.5?8.*uPx:k==2?5.0*uPx:2.*uPx; C.xy+=vec2(-dir.y,dir.x)*s*w/uH*2./vec2(uA,1.)*C.w; show=seen(p)*(k==0||k==1?brim(p,pn-pm):1.); }
  if(k==6) show=1.; vF=iE.z*mix(show,1.,uM)*smoothstep(.012,.06,C.w); gl_Position=iE.z<.004?vec4(9.,9.,9.,1.):C; vZ=p.z; vT=t; vX=s; vW=w; vK=iK; vE=iE; vL=(k==4||k==5||k==1||k==3?length(iH.xyz-iG.xyz):length(iZ.xyz-iA.xyz)*(k==2?1.7:1.))*620.; }`;
const FINE_F = HEAD + `in float vT,vX,vF,vW,vZ; flat in vec4 vK,vE; flat in float vL; uniform vec3 uHair,uWeb,uLoop,uHot; uniform float uWave,uCalm; out vec4 o;
void main(){ int k=int(vK.x+.5); float x=vX*vW/uPx, s=vT*vL, I=0., tip=smoothstep(0.,.02,vT)*smoothstep(1.,.98,vT); vec3 c=uHair;
  if(k==6){float speed=.07+.085*vK.z;float t=fract(vK.z+uT*speed);float pulse=exp(-abs(vT-t)*55.); float w=.53+.25*vK.w; float l=exp(-abs(x)/w);float strength=vK.w>1.5?1.7:vK.w>.5?.93:.17; o=vec4(mix(uLoop,uHot,.36+.59*pulse)*vF*l*strength*(.79+.26*sin(s*.043+vK.z*34.)+pulse*2.30)*gap(step(vZ,0.)),0.);return;}
  if(vE.x<.5){
    if(k==0){ float w=.50+.10*sin(vT*9.+vK.z*40.)+.08*sin(vT*23.+vK.z*90.); float bead=smoothstep(.34,.76,noise(vec2(s*.050+vK.z*60.,vK.z*9.))); I=exp(-x*x/(w*w))*(.055+.36*bead); c=mix(uHair,uHot,.32*bead); }
    else if(k==1||k==3){ float b=vE.w*31., lump=smoothstep(.30,.74,noise(vec2(s*.016+b,vK.y*1.3+b))), knot=smoothstep(.70,.93,noise(vec2(s*.028+b*2.,vK.y*.8+9.))), mid=smoothstep(0.,.4,vT)*smoothstep(1.,.6,vT), w=.52+.16*lump;
      I=exp(-x*x/(w*w))*(.10+.40*lump+.62*knot)*mix(1.,.80,mid); c=mix(uWeb,uHot,.16*lump+.50*knot); }
    else if(k==2){ float up=sin(PI*vT), gap=mix(.55,2.5,up), foot=pow(1.-up,1.6); for(int i=0;i<3;i++){ float f=float(i)-1., y=(x-f*gap-.5*sin(vT*7.+f*4.+vK.z*30.)*up)/.56; I+=exp(-y*y)*(i==1?.95:.42); }
      I*=.30+.85*foot+.26*noise(vec2(s*.03+vK.z*40.,1.)); c=mix(uLoop,uHot,.15+.55*foot);
      // now and then one bright clump slides down a leg, a little faster as it falls, and fades at the foot
      float every=24.+24.*fract(vK.z*37.3), last=3.4+1.7*fract(vK.z*11.7), u=mod(uT+fract(vK.z*5.1)*every,every)/last, leg=fract(vK.z*71.9)<.5?1.:-1.;
      if(u<1.&&uT>.01){ float at=.5+leg*.47*u*(.55+.45*u), y=(vT-at)*leg*vL, tail=y>0.?exp(-y*y/18.):exp(y/13.); I+=tail*exp(-x*x/(2.2*2.2))*smoothstep(0.,.16,u)*smoothstep(1.,.80,u)*1.5; c=mix(c,uHot,tail); } }
    I*=uCalm; }
  else { // light echo: the grain never moves, only the light passes over it
    float tt=vE.y<0.?1.-vT:vT, go=uWave/abs(vE.y), lit=smoothstep(tt-.02,tt+.16,go*1.18), crest=exp(-pow((tt-go*1.05)/.085,2.))*smoothstep(1.35,1.05,go);
    float lay=noise(vec2(s*.016+vK.z*50.,vX*1.4)), wood=pow(.5+.5*cos(x*1.55+7.*lay+vK.z*9.),3.), dust=smoothstep(.28,.72,noise(vec2(s*.032+vK.z*20.,vX*1.3+3.)))*exp(-vX*vX*3.2), w=.62+.12*sin(vT*21.+vK.z*30.), core=exp(-x*x/(w*w));
    I=(lit*(core*.34+wood*dust*.36)+crest*(core*.70+wood*dust*1.15))*vK.w; c=mix(mix(uWeb,uLoop,.5),uHot,.30*core+.55*crest); }
  o=vec4(c*I*vF*tip*gap(step(vZ,0.)),0.); }`;
const WIDE_F = HEAD + `in float vT,vX,vF,vW,vZ; flat in vec4 vK,vE; flat in float vL; uniform vec3 uGas,uWeb,uTide,uHot; uniform float uCalm; out vec4 o;
void main(){ float s=vT*vL, b=vE.w*57., I; vec3 c;
  if(vK.x<4.5){ // gas of a cosmic web: lumpy at both ends, pinched in the middle, with dark holes
    float n=fbm(vec2(s*.013+b,vX*1.5+b*.3)), m=fbm(vec2(s*.040+b*2.,vX*3.4+9.)), body=1.-vX*vX, a=smoothstep(.24,.74,n*body*1.30+.20*(m-.5)); I=a*(.036+.135*m)*smoothstep(0.,.10,vT)*smoothstep(1.,.90,vT)*vK.w; c=mix(uGas,uWeb,smoothstep(.52,.86,m)*.55); }
  else { // tidal bridge: a broad grainy fan with one dark dust lane, a bright narrow neck, then loose grains that thin out to nothing
    float fan=1.-smoothstep(.26,.66,vT), neck=smoothstep(.42,.70,vT), loose=smoothstep(.80,.97,vT), y=vX*1.12, w=vW/uPx;
    float flow=fbm(vec2(s*.0075+b,y*3.4+b)), streak=noise(vec2(s*.030+b,y*w*.16)), grain=noise(vec2(s*.30+b,y*w*.62+b)), speck=pow(grain,5.)*2.6;
    float side=mix(exp(-y*y*2.6),smoothstep(-1.05,.42,y)*smoothstep(1.02,.74,y),fan), lane=1.-.80*fan*exp(-pow((y+.20+.13*sin(s*.010+b))/.12,2.));
    I=side*(.35+.85*flow)*(.55+.60*streak)*mix(.55+speck,smoothstep(.62+.22*loose,.98,grain)*3.4,loose)*lane*mix(.340,.80,neck);
    I*=smoothstep(0.,.17,vT)*smoothstep(1.,.88,vT)*vK.w; c=mix(uTide,uGas*1.6,.55*smoothstep(.45,1.,vT)+.25*(1.-flow)); c=mix(c,uHot,.22*speck*fan); }
  o=vec4(c*I*vF*uCalm*gap(step(vZ,0.)),0.); }`;
// ---- marks. Flat, solid and always facing you; drawn after the glow so their colours stay exact
const MARK = VERT + `in vec4 aP,aC,aH; out vec2 vQ; flat out vec4 vC,vP,vG; flat out float vB; uniform vec2 uWH; uniform float uWide;
void main(){ vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; float m=uWide>0.?aP.z*uWide+3.*uPx:aP.z*1.30+2.; vQ=k*m/aP.z; vC=aC; vP=aP; vG=aH; vB=step(9.,aH.z); vG.z-=10.*vB; vec2 p=aP.xy+k*vec2(1.,-1.)*m; gl_Position=aP.w<.004?vec4(9.,9.,9.,1.):vec4(p.x/uWH.x*2.-1.,1.-p.y/uWH.y*2.,0.,1.); }`;
// The outline stays flat. Inside it two cords of light twist round each other along every ray, a wave runs out now and then, and the middle is hot
const MARK_F = HEAD + `in vec2 vQ; flat in vec4 vC,vP,vG; flat in float vB; uniform vec4 uRay[12]; uniform vec3 uWid[12]; uniform vec3 uLamp,uInk; uniform float uEmit; out vec4 o;
void main(){ float R=vP.z, thin=.10*(1.-smoothstep(7.,13.,R)), pick=smoothstep(6.0,7.2,R), c=0., d=9.; // R = half the size in screen pixels
  if(any(greaterThan(abs(vQ),vec2(1.24)))){ if(uEmit>0.) discard; } else { for(int i=0;i<4;i++){ vec2 e=vec2(i==0?-.125:i==1?.375:i==2?-.375:.125,i==0?-.375:i==1?-.125:i==2?.125:.375); vec2 s=texture(uS,(vQ+e/R)/2.5+.5).rg; float q=mix(s.g,s.r,pick)*R+thin; c+=clamp(.5-q*1.35,0.,1.); d=min(d,q); } c=min(1.,c*.25*mix(1.45,1.,smoothstep(6.,17.,R))); }
  float l=length(vQ), pale=smoothstep(.70,.84,min(vC.r,min(vC.g,vC.b))), glass=vG.w, deep=smoothstep(12.,30.,R), huge=smoothstep(90.,320.,R), a1=exp(-l*l*mix(mix(7.,17.,deep),46.,huge)), a2=exp(-l*l*mix(mix(30.,95.,deep),210.,huge)); vec3 col=vC.rgb;
  if(c>.002){
    if(R>9.){ float best=-9., X=0., U=0., hw=.08, id=0.;
      for(int i=0;i<12;i++){ vec4 r=uRay[i]; float u=dot(vQ,r.xy); if(u<0.) continue; vec3 w=uWid[i]; float v=vQ.y*r.x-vQ.x*r.y-r.w*min(1.,u/.42), h=u<.42?mix(w.x*.62,w.x,u/.42):u<.66?mix(w.x,w.y,(u-.42)/.24):mix(w.y,w.z,clamp((u-.66)/(r.z-.66),0.,1.)), t=h-abs(v); if(t>best){ best=t; X=v/h; U=u/r.z; hw=h; id=float(i); } }
      float sg=max(.17,.62/(hw*R)), ph=U*15.-uT*1.1+id*1.7, am=.54*smoothstep(0.,.20,U)*smoothstep(1.6,3.2,hw*R), z1=.5+.5*cos(ph), h1=(X-am*sin(ph))/sg, h2=(X+am*sin(ph))/sg, g1=exp(-h1*h1), g2=exp(-h2*h2);
      g1*=mix(1.,1.-.85*g2,step(z1,.5)); g2*=mix(1.,1.-.85*g1,step(.5,z1)); float cord=(g1*(.50+.50*z1)+g2*(1.-.50*z1))*smoothstep(.02,.16,l)*smoothstep(1.005,.95,U), k=U-fract(uT*.16+id*.383)*2.2, wave=exp(-k*k*70.), rim=exp(-pow((d+1.15)/.85,2.))*deep;
      vec3 base=mix(vC.rgb,vC.rgb*mix(.56,.17,glass),deep*(1.-pale)), glow=mix(mix(vC.rgb,uLamp,.62),uInk,pale); base+=(1.-pale)*vC.rgb*deep*.20*(exp(-h1*h1*.10)+exp(-h2*h2*.10));
      col=mix(base,glow,min(1.,cord*mix(.55,1.,deep)*mix(1.,.62*deep,pale))); col=mix(col,uLamp,min(1.,wave*cord*.75)*(1.-pale)); col=mix(col,mix(vC.rgb,uLamp,.22),rim*.75*(1.-pale)); }
    col=mix(col,uLamp,a1*mix(.62,.86,deep)*(1.-pale)); col=mix(col,vec3(1.,.985,.955),a2*mix(.55,1.,deep)*mix(1.,step(R,9.),pale)); }
  if(uEmit>0.){ o=vec4(pow(col,vec3(1.7))*c*vP.w*uEmit*(1.+.9*deep)*mix(1.,.62,pale)*mix(1.,.30,smoothstep(90.,320.,R))*gap(vB),0.); return; }
  float lg=(1.-vB)*texelFetch(uL,ivec2(gl_FragCoord.xy),0).a, moat=(1.-lg)*vC.a*.50*exp(-max(d,0.)/(1.1+.030*R))*(1.-smoothstep(1.,1.24,l)), A=c*mix(1.,.88,glass); o=vec4(col*A,A+moat*(1.-A))*vP.w*gap(vB)*mix(1.,mix(.46,1.,uIn),lg); }`;
// the light round a star. A long note with small notes also gets shells with one sharp outer edge, like the galaxy NGC 1316
const HALO_F = HEAD + `in vec2 vQ; flat in vec4 vC,vP,vG; flat in float vB; uniform vec3 uTint; out vec4 o; void main(){ float r=length(vQ), I=vG.x*mix(1.,.30,smoothstep(90.,320.,vP.z))*(exp(-r*r*.62)*.150+exp(-r*r*.16)*.042);
  if(vG.y>.001){ float an=atan(vQ.y,vQ.x), aa=1.6/vP.z, n=noise(vQ*3.1+vG.z*40.); for(int i=0;i<3;i++){ float f=float(i), e=1.72+.50*f+.10*sin(vG.z*50.+f*3.), q=min(r/e,1.), m=smoothstep(.10,.85,cos(an-vG.z*6.283-f*2.55)); I+=vG.y*m*(.125-.022*f)*smoothstep(.25,.75,n)*(pow(q,26.)+.22*pow(q,9.))*smoothstep(e+aa,e-aa,r); } }
  o=vec4(pow(vC.rgb*uTint,vec3(1.6))*I*vP.w*(1.-smoothstep(1.6,3.4,r))*gap(vB),0.); }`;
const DOWN_F = HEAD + `in vec2 v; uniform sampler2D uX; uniform vec2 uStep; uniform float uFirst; out vec4 o; vec3 g(vec2 d){ vec3 c=texture(uX,v+d*uStep).rgb; return (any(isnan(c))||any(isinf(c)))?vec3(0.):min(c,vec3(12.)); }
void main(){ vec3 c=g(vec2(0.))*.25+(g(vec2(1.,1.))+g(vec2(-1.,1.))+g(vec2(1.,-1.))+g(vec2(-1.,-1.)))*.125+(g(vec2(2.,0.))+g(vec2(-2.,0.))+g(vec2(0.,2.))+g(vec2(0.,-2.)))*.0625; if(uFirst>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.22,1.1,l); } o=vec4(c,1.); }`;
const UP_F = HEAD + `in vec2 v; uniform sampler2D uX; uniform vec2 uStep; uniform float uK; out vec4 o; vec3 g(float x,float y){ return texture(uX,v+vec2(x,y)*uStep).rgb; }
void main(){ o=vec4((g(0.,0.)*4.+(g(1.,0.)+g(-1.,0.)+g(0.,1.)+g(0.,-1.))*2.+g(1.,1.)+g(-1.,1.)+g(1.,-1.)+g(-1.,-1.))/16.*uK,1.); }`;
const END_F = HEAD + `in vec2 v; uniform sampler2D uX,uG; uniform float uGlow; out vec4 o; void main(){ vec3 c=texture(uX,v).rgb; if(any(isnan(c))||any(isinf(c))) c=vec3(0.); c+=texture(uG,v).rgb*uGlow*.42;
  vec2 q=v*2.-1.; c*=1.-.26*smoothstep(.55,1.5,length(q)); float pk=max(c.r,max(c.g,c.b))+1e-4; c=mix(1.-exp(-c*1.5),c/pk*(1.-exp(-pk*1.5)),.78); c=pow(c,vec3(1./1.6));
  c+=(hash(gl_FragCoord.xy)-.5)/200.; o=vec4(c,1.); }`;

// ---------------------------------------------------------------- the renderer
class Sky {
  constructor(canvas, sky, opts) {
    this.cv = canvas; this.o = opts;
    const gl = (this.gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: !!opts.keep }));
    if (!gl) throw new Error("3D graphics are turned off on this computer");
    this.hdr = !!gl.getExtension("EXT_color_buffer_float");
    this.p = { core:this.prog(FULL_V,CORE_F), logo: this.prog(FULL_V, LOGO_F), put: this.prog(FULL_V, PUT_F), sky: this.prog(FULL_V, SKY_F), fine: this.prog(PATH, FINE_F), wide: this.prog(PATH, WIDE_F), mark: this.prog(MARK, MARK_F), halo: this.prog(MARK, HALO_F), down: this.prog(FULL_V, DOWN_F), up: this.prog(FULL_V, UP_F), end: this.prog(FULL_V, END_F) };
    this.coreShape = this.tex(gl.R16F, CORE_TEX, CORE_TEX, gl.RED, gl.FLOAT, coreMap(), gl.LINEAR); this.qL = qmul(qinv(START), FACE); this.see = 0; this.goal = null; this.depthV = 0;
    this.empty = gl.createVertexArray(); this.shape = this.tex(gl.RG16F, TEX, TEX, gl.RG, gl.FLOAT, markMap(), gl.LINEAR);
    this.s = {}; for (const [k, v] of Object.entries({ turn: 1, dist: 0, shift: 0, foc: 0, bz: 0, bx: 0, by: 0 })) this.s[k] = { x: v, v: 0, t: v };
    this.q = START; this.R = qmat(START);this.sxOffset=0; this.vel = [0, 0]; this.push = [0, 0]; this.to = this.home = this.pin = null; this.T = 0; this.I = 0; this.M = 0; this.focus = this.hover = this.note = -1; this.mode = 0; this.zoom = 1; this.pan = [0, 0]; this.fresh = true; this.quiet = 0; this.keep = 0; this.wave = 0; this.key = this.want = ""; this.linked = []; this.v3 = [0, 0, 0];
    this.depth=this.inner=this.coreFade=0; this.anchor=this.target=-1; this.tour=this.flight=null; this.setSky(sky); this.setPalette();
  }
  prog(v, f) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s);
    }
    ["iA", "iZ", "iG", "iH", "iK", "iE"].forEach((n, i) => gl.bindAttribLocation(p, i, n)); ["aP", "aC", "aH"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); } return { p, u };
  }
  tex(fmt, w, h, f, type, data, filter) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, f, type, data);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return t;
  }
  pool(fields, cap) {                             // a list of things to draw that is refilled every frame
    const gl = this.gl, v = gl.createVertexArray(), b = gl.createBuffer(), W = fields * 4, d = new Float32Array(Math.max(1, cap) * W); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < fields; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, W * 4, i * 16); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null); return { v, b, d, W, n: 0, cap: Math.max(1, cap) };
  }
  drop(o) { if (o) { this.gl.deleteVertexArray(o.v); this.gl.deleteBuffer(o.b); } }
  put(p, a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, q, r, s, t, u, v, w, x, y) { if (p.n >= p.cap) return; const D = p.d, z = p.n++ * 24; D[z] = a; D[z + 1] = b; D[z + 2] = c; D[z + 3] = d; D[z + 4] = e; D[z + 5] = f; D[z + 6] = g; D[z + 7] = h; D[z + 8] = i; D[z + 9] = j; D[z + 10] = k; D[z + 11] = l; D[z + 12] = m; D[z + 13] = n; D[z + 14] = o; D[z + 15] = q; D[z + 16] = r; D[z + 17] = s; D[z + 18] = t; D[z + 19] = u; D[z + 20] = v; D[z + 21] = w; D[z + 22] = x; D[z + 23] = y; }

  setSky(sky) {
    const was = this.sky, id = (S, a, z) => [S.notes[a].path, S.notes[z].path].sort().join("|"), had = was && new Set(was.links.map(([a, z]) => id(was, a, z))), born = had ? sky.links.filter(([a, z]) => !had.has(id(sky, a, z))) : [];
    this.born = born.length <= 120 ? born.map(([a, z], i) => ({ a, z, t: (this.T || 0) + 0.6 + 2.4 * Math.sqrt(i / Math.max(1, born.length)) })) : [];
    this.depth=this.depth||0;this.anchor=this.target=-1;this.flight=this.tour=null;this.to=this.pin=null; this.sky = sky; this.focus = this.hover = this.note = -1; this.key = this.want = ""; this.linked = []; this.keep = 0; if (this.s.foc.t) this.unfocus();
    const N = sky.notes.length, G = sky.groups.length, r = rng(5);
    this.P = new Float32Array(N * 3); this.C = new Float32Array(G * 3); this.sx = new Float32Array(N); this.sy = new Float32Array(N); this.nr = new Float32Array(N); this.na = new Float32Array(N); this.lit = new Float32Array(N); this.big = null;
    this.live = sky.groups.map((g) => ({ sx: 0, sy: 0, px: 0, a: 0, hov: 0, g: 0, gg: 0, near: 0, face: 1, z: 1 }));
    const nd = (this.nDust = 1500), D = (this.dust = new Float32Array(nd * 5)); for (let i = 0; i < nd; i++) { const y = r() * 2 - 1, q = Math.sqrt(1 - y * y), w = r() * 6.283, k = r(), l = k < 0.42 ? 1 : k < 0.60 ? 1.03 + 0.26 * r() * r() : 3.4 + 4.4 * r(); D.set([Math.cos(w) * q * l, y * l, Math.sin(w) * q * l, r(), r()], i * 5); }
    for (const k of ["chord","marks", "hair", "fibres", "arcs", "wide", "echo"]) this.drop(this[k]);
    const webF = sky.webs.reduce((s, w) => s + w.show, 0), top = sky.deg.reduce((m, v) => Math.max(m, v), 1), sums = Math.max(1, ...sky.groups.map((g) => g.sum));
    this.interiorLinks=sky.links.filter(([a,z])=>{const i=a*3,j=z*3,R=sky.dir;return Math.hypot(R[i]-R[j],R[i+1]-R[j+1],R[i+2]-R[j+2])>1.20;}).sort((a,b)=>sky.phase[a[0]]+sky.phase[a[1]]-sky.phase[b[0]]-sky.phase[b[1]]).filter((a,i,L)=>i%Math.max(1,Math.ceil(L.length/360))===0);this.chord=this.pool(6,this.interiorLinks.length+top+4); this.marks = this.pool(3, nd + N + G + sky.tides.length * STREAM + 4); this.hair = this.pool(6, sky.hair.length + 192); this.fibres = this.pool(6, webF * 2); this.arcs = this.pool(6, sky.loops.reduce((s, l) => s + l.feet.length, 0) + 8); this.wide = this.pool(6, (sky.webs.length + sky.tides.length) * 2); this.echo = this.pool(6, Math.min(1200, Math.max(top, sums)) + 8); this.setPalette();
  }
  setPalette() {
    const p = PALETTES[this.o.set.palette] || PALETTES.claude, rim = light(p.rim), hot = light(p.hot), m = (t, k) => rim.map((v, i) => mix(v, hot[i], t) * k), S = this.sky; this.pal = p;
    this.c = { bg: p.bg.map(light), rim, hot, dust: p.dust.map(flat), stars: p.stars.map(flat), lamp: p.white ? [1, 0.87, 0.66] : flat(p.hot), photo: p.white ? 1 : 0, clay: p.white ? [0.880, 0.405, 0.235] : flat(p.stars[0]).map((v) => v * 0.94), deep: p.white ? [0.150, 0.030, 0.008] : flat(p.rim).map((v) => v * 0.26), ink: flat(p.white ? "#f39a45" : p.rim), hair: m(0.22, 0.95), web: m(0.24, 1.10), gas: m(0.04, 0.80), loop: m(0.42, 1.20), tide: m(0.46, 1.05), tint: p.white ? [1, 0.74, 0.5] : [0.8, 0.8, 0.8], up: p.white ? [1, 0.8, 0.55] : flat(p.hot) };
    if (!S) return; const w = p.white && flat(p.white); this.col = new Float32Array(S.notes.length * 3);
    for (let i = 0; i < S.notes.length; i++) { const c = w && S.white[i] ? w : this.c.stars[S.groups[S.home[i]].colour], k = w && S.white[i] ? 1 : mix(0.93, 1.05, S.phase[i]); this.col.set(c.map((v) => Math.min(1, v * k)), i * 3); }
  }

  // ---------- moving around
// The distance is measured from the centre of the sphere. A unit radius
  // is the surface. The interior remains navigable with the same trackball.
  tourStart() {
    this.setMode(0); this.unfocus(); this.zoom=1;this.M=0;this.foc=0;for(const L of this.live)L.g=L.gg=0; this.q=START.slice();this.to=this.pin=null;
    this.vel=[0,0];this.hover=this.note=-1;this.target=this.anchor=-1;
    this.T=this.T0=this.tour=0;this.flight=null;this.pace=1;this.quiet=this.wave=this.keep=0;this.linked=[];this.key=this.want="";this.lit.fill(0);this.born=[];this.fresh=true;this.held=false;this.goal=null;this.depthV=0;this.depth=0;
    for(let i=0;i<450;i++){this.T+=1/60;this.cameraAt(this.T);this.spinStep(1/60,[0,0]);}
    this.qL=qmul(qinv(this.q),FACE);this.q=START.slice();this.T=0;this.depth=0;this.driftX=this.driftY=this.pullback=0;
  }
  leaveFlight(){
    if(this.flight||this.tour!=null)this.goal=this.depth>.45?1:0; // taking hold halfway ends the trip softly
    this.tour=null;this.flight=null;this.pin=null;this.to=null;this.vel=[0,0];
  }
  travel(depth,rotation=0,endNote=-1){
    const from=this.depth||0;
    this.leaveFlight();this.unfocus();this.setMode(0);this.to=null;
    this.note=this.hover=-1;
    const dest=endNote<0?null:this.front(this.sky.dir.subarray(endNote*3,endNote*3+3));
    const through=!!dest&&from<.4;
    this.goal=null;
    this.flight={start:this.T,from,depth,q:this.q.slice(),rotation,dest,endNote,through,zoom:this.zoom,face:depth>=1&&endNote<0?qnorm(qmul(FACE,qinv(this.qL))):null,
      span:this.o.still?.001:through?2.45:depth>from?2.05:2.26};
  }
  // A short exploratory push, a more decisive move, then a small correction.
  // Each stroke has its own timing. The count stays level as the stars bank.
  stroke(t,a,b){
    const x=clamp((t-a)/(b-a),0,1);
    return x*x*x*(10+x*(6*x-15));
  }
  cameraAt(t) {
    const s=(a,b)=>this.stroke(t,a,b);
    const enter=.105*s(4.39,5.11)+.63*s(4.81,6.43)+.285*s(5.52,6.86)-.020*s(6.77,7.31);
    const exit=.195*s(8.10,9.05)+.69*s(8.72,10.35)+.115*s(9.86,10.83);
    this.depth=clamp(enter-exit,0,1.02);
    // Off-axis approach, small counter-steer before the core, and a wider
    // reframe on the way back. Measure offsets as fractions of frame height.
    this.driftX=-.065*s(.26,2.10)+.142*s(1.88,3.84)-.046*s(3.58,4.32)
      +.153*s(4.29,5.48)-.227*s(5.32,6.58)+.057*s(6.37,7.6)
      -.029*s(7.34,8.49)-.157*s(8.32,9.64)+.22*s(9.40,10.96)
      -.133*s(10.82,12.24)+.096*s(12.04,13.69)-.011*s(13.49,14.96);
    this.driftY=.026*s(.63,2.39)-.054*s(2.11,3.7)+.044*s(3.54,4.67)
      -.114*s(4.55,5.81)+.128*s(5.64,6.69)-.031*s(6.47,7.67)
      +.018*s(7.56,8.78)+.072*s(8.68,9.61)-.12*s(9.44,10.9)
      +.048*s(10.82,12.73)-.036*s(12.35,13.65)+.019*s(13.57,14.91);
    this.pullback=.031*s(10.04,10.96)-.031*s(10.91,11.94);
  }
  spinStep(dt,v) {
    const t=this.T,base=.045*this.o.set.spin*this.pace*(1-.72*this.depth);
    const blend=this.tour==null?1:smooth(13.68,15,t);
    // Idle rotation traces broad changing arcs. Hover, drag and spin speed
    // remain under user control, independent of the recorded gestures.
    const heading=.7+.99*Math.sin(.79*t-.35)+.45*Math.sin(1.47*t+.23);
    const speed=blend*base*dt*(.94+.24*Math.sin(1.16*t)+.11*Math.cos(1.93*t));
    let pitch=clamp(v[0],-5,5)*dt+Math.sin(heading)*speed;
    let yaw=clamp(v[1],-5,5)*dt+Math.cos(heading)*speed,roll=0;
    if(this.tour!=null){
      // Integrate degree increments in camera space. Overlap strokes so the
      // trajectory curves even when one axis briefly changes direction.
      const turn=(a,b,x,y,z)=>{
        if(t<=a||t-dt>=b)return;
        const u=(this.stroke(t,a,b)-this.stroke(t-dt,a,b))*Math.PI/180;
        pitch+=x*u;yaw+=y*u;roll+=z*u;
      };
      turn(-.45,2.49,  9, 47,-3);
      turn(1.22,3.90, 54,  5, 6);
      turn(2.43,4.51, -6,-32,-4);
      turn(3.51,4.39, -5,  2, 0);
      turn(3.94,5.94, 27, 19, 4);
      turn(4.94,6.91, -7, 17,-3);
      turn(5.68,8.71,  6, -7, 1);
      turn(7.74,9.73,-13, -6,-3);
      turn(8.79,10.92,-8,-34, 6);
      turn(9.83,12.82,58, -3,-8);
      turn(11.46,13.95,4, 52, 5);
      turn(12.63,14.52,-22,-3, 3);
      turn(13.63,15,   7, -9,-2);
    }
    this.q=qnorm(qmul(qturn(pitch,yaw,roll),this.q));
  }

  navigate(dt){
    const state=this.flight,was=this.depth;
    this.pullback=this.driftX=this.driftY=0;
    if(this.tour!=null){
      const t=this.T-this.tour;
      this.cameraAt(t);
      if(t>=15)this.tour=null;
    }else if(state){
      const u=clamp((this.T-state.start)/state.span,0,1);
      const t=.67*smooth(0,.91,u)+.33*smooth(.19,1,u);
      if(!state.dest&&!state.rotation&&!this.o.still){
        // A hand-guided arc for the C shortcut, with endpoints fixed.
        const arc=this.stroke(u,0,.45)-1.21*this.stroke(u,.34,.86)+.21*this.stroke(u,.79,1);
        this.driftX=(state.depth>state.from?.14:-.115)*arc;
        this.driftY=.074*(this.stroke(u,.03,.52)-this.stroke(u,.48,.98));
      }
      this.depth=state.through?.81*Math.pow(Math.sin(Math.PI*t),2):mix(state.from,state.depth,t);
      this.zoom=mix(state.zoom,state.dest?1.48:1,t);
      this.q=state.face?qmix(state.q,state.face,t):state.dest?qmix(state.q,state.dest,t):qnorm(qmul(qturn(0,state.rotation*t,0),state.q));
      if(u>=1){this.flight=null;this.depth=state.depth;if(state.endNote>=0)this.target=state.endNote;}
    }
    if(this.focus>=0||this.mode)this.goal=0;
    // the wheel only sets where you want to be; a soft spring takes you there, so no step is ever a jump
    if(this.tour==null&&!this.flight){
      if(this.goal!=null){
        if(this.o.still){this.depth=this.goal;this.depthV=0;}
        else for(let i=0;i<4;i++){const h=dt/4,w=8.5;this.depthV+=(w*w*(this.goal-this.depth)-2*w*this.depthV)*h;this.depth+=this.depthV*h;}
        if(Math.abs(this.goal-this.depth)<.0004&&Math.abs(this.depthV)<.002){this.depth=this.goal;this.depthV=0;this.goal=null;}
      }else this.depthV=0;
    }else this.depthV=clamp((this.depth-was)/Math.max(dt,1e-3),-2,2);
  }

  setDepth(){
    const d=clamp(this.depth||0,0,1.02);
    F=this.lens=mix(LENS,CORE_LENS,ease(d));        // the lens opens as you go in, so the inside is all round you
    if(d>0){this.D=Math.exp(mix(Math.log(this.D),Math.log(CORE_D),d));this.sh*=1-Math.min(1,d);}
    this.D*=1+(this.pullback||0);this.sh+=this.driftY||0;this.sxOffset=(this.driftX||0)/this.a;this.inner=smooth(.10,.77,d);
    this.coreFade=smooth(.55,.95,d);
    this.see=mix(.56*this.o.set.glass,1,this.inner)*(1-smooth(0,.6,this.foc))*(1-ease(this.M*2));
    this.logoShow=(this.o.still?1:smooth(.22,.62,this.I))*(1-smooth(0,.5,this.foc))*(1-ease(this.M*2.4))*(this.o.set.glass>.01?1:smooth(0,.35,d));
    this.trace=this.anchor>=0&&this.focus<0&&!this.mode;
  }
  coreLabel(){
    const n=this.sky.notes.length;if(this.labelCount===n)return;
    this.labelCount=n;
    const gl=this.gl,doc=this.cv.ownerDocument,cv=doc.createElement('canvas');
    cv.width=1024;cv.height=512;
    const c=cv.getContext('2d');c.fillStyle='#000';c.fillRect(0,0,1024,512);
    c.textAlign='center';c.textBaseline='middle';c.fillStyle='#fff';
    c.font='600 246px "Segoe UI", sans-serif';c.fillText(n.toLocaleString('en-US'),512,178,845);
    c.font='600 76px "Segoe UI", sans-serif';c.fillText('N  O  T  E  S',512,388);
    const pixels=c.getImageData(0,0,1024,512).data;
    if(this.labelTex)gl.deleteTexture(this.labelTex);
    this.labelTex=this.tex(gl.RGBA8,1024,512,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength),gl.LINEAR);
  }
  // where the solid mark is on screen: its turn, its middle and its size in pixels
  logoAt() { const w = this.w, h = this.h, k = (F * LOGO * h * 0.5) / this.D; return { m: qmat(qmul(this.q, this.qL)), x: (0.5 + (this.sxOffset || 0) * 0.5) * w, y: (0.5 - this.sh * 0.5) * h, r: k, a: this.logoShow || 0 }; }
  onLogo(x, y) {                                  // is the pointer on the mark itself? A line from your eye is followed to its front and its back
    if (!(this.logoShow > 0.3)) return false; const L = this.logoAt(); if (Math.hypot(x - L.x, y - L.y) > L.r * 1.6) return false;
    const m = L.m, X = ((x / this.w) * 2 - 1 - (this.sxOffset || 0)) * this.a / F, Y = (1 - (y / this.h) * 2 - this.sh) / F, turn = (v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]], o = turn([0, 0, this.D / LOGO]), d = turn([X, Y, -1]);
    for (let i = 0; i <= 8; i++) { const z = THICK * (i / 4 - 1), t = (z - o[2]) / (Math.abs(d[2]) < 1e-4 ? 1e-4 : d[2]); if (t > 0 && edge(SUN, o[0] + d[0] * t, -(o[1] + d[1] * t)) < 0) return true; } return false;
  }
  drawLogo() {
    const gl = this.gl, ms = this.ms, on = this.logoShow > 0.01; if (!on && this.msEmpty) return; const W = this.cv.width, H = this.cv.height; gl.bindFramebuffer(gl.FRAMEBUFFER, ms.o); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.msEmpty = !on; if (!on) return;
    const p = this.p.logo, u = this.use(p), m = qmat(qmul(this.q, this.qL)), L = this.logoAt(), k = W / this.w, R = L.r * 1.95 * k; gl.uniformMatrix3fv(p.u.uR, true, m); gl.uniform3fv(p.u.uClay, this.c.clay); gl.uniform3fv(p.u.uDeep, this.c.deep); gl.uniform1i(p.u.uMap, 5); u.f("uShow", this.logoShow); u.f("uPhoto", this.c.photo); u.f("uLight", mix(1.25, 1.05, this.inner));
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.coreShape); gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.max(0, Math.floor(L.x * k - R)), Math.max(0, Math.floor(H - L.y * k - R)), Math.ceil(R * 2), Math.ceil(R * 2)); gl.disable(gl.BLEND); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
  }
  showCore(){
    const gl=this.gl, p=this.p.core;
    if(this.coreFade<.002&&this.warm)return; this.warm=true; // drawn once, unseen, at the start, so going in never waits for it
    gl.activeTexture(gl.TEXTURE2);this.coreLabel();gl.bindTexture(gl.TEXTURE_2D,this.labelTex);gl.activeTexture(gl.TEXTURE0);
    const u=this.use(p);gl.uniform1i(p.u.uText,2);
    u.f('uReveal',Math.min(1,this.a)*F*LOGO/this.D);u.f('uDive',this.coreFade);
    gl.bindVertexArray(this.empty);gl.drawArrays(gl.TRIANGLES,0,3);
  }
  chords(){
    const S=this.sky,P=this.P, bright=this.trace;
    if(!bright&&this.inner<.02&&this.note<0)return;
    const segment=(a,z,amount,focus)=>{
      const i=a*3,j=z*3;
      if(this.D-Math.min(P[i+2],P[j+2])<.035)return;
      this.put(this.chord,P[i],P[i+1],P[i+2],0,P[j],P[j+1],P[j+2],0,
        0,0,0,0,0,0,0,0,6,0,S.phase[a],focus,0,0,amount,0);
    };
    if(this.inner>.02){
      for(const [a,z] of this.interiorLinks)segment(a,z,this.inner*(bright?.10:.11),0);
    }
    const i=bright?this.anchor:this.note;
    if(i>=0&&this.focus<0&&!this.mode){
      const list=S.near[i], power=Math.min(1,4/Math.sqrt(list.length+1));
      for(const z of list)if(z!==this.target&&(bright||Math.hypot(P[i*3]-P[z*3],P[i*3+1]-P[z*3+1],P[i*3+2]-P[z*3+2])>1.45))segment(i,z,(bright?1:.65)*power*(this.target>=0?.20:1),1);
      if(bright&&this.target>=0)segment(i,this.target,1.3,2);
    }
  }


  replay() { this.leaveFlight(); this.goal=null; this.depthV=0; this.depth=0; this.anchor=this.target=-1; this.zoom=1; this.T0 = this.T; this.I = 0; this.unfocus(); this.setMode(0); }
  setMode(m) { if (m === this.mode) return; this.mode = m; this.note = this.hover = -1; if (m) { this.unfocus(); if (this.M < 0.02) this.pack(); this.s.bz.t = 0; this.pan = [0, 0]; } else { this.s.bz.t = 0; this.pan = [0, 0]; } }
  pack() {                                        // give every note a seat in the big star, close to the side of the sky it comes from
    const S = this.sky, { spots, r } = bigSpots(S.notes.length), ang = (x, y) => Math.atan2(y, x), seats = spots.map((p) => p).sort((a, b) => ang(RAYS[a[2]].x, RAYS[a[2]].y) - ang(RAYS[b[2]].x, RAYS[b[2]].y) || b[3] - a[3]);
    const from = S.groups.map((g, i) => [i, ang(this.live[i].sx - this.w / 2, this.h * 0.5 - this.live[i].sy)]).sort((a, b) => a[1] - b[1]), B = (this.big = new Float32Array(S.notes.length * 6)); let k = 0;
    for (const [g] of from) for (const id of S.groups[g].ids) { const p = seats[k++]; if (p) { const q = RAYS[p[2]], v = p[1] * q.x - p[0] * q.y - q.off * Math.min(1, p[3] / 0.42); B.set([p[0], p[1], r, p[2], clamp(v / Math.max(0.03, q.w1), -1, 1), p[3] / q.l], id * 6); } }
  }
  front(d, w) { const R = qmat(this.q), v = [R[0] * d[0] + R[1] * d[1] + R[2] * d[2], R[3] * d[0] + R[4] * d[1] + R[5] * d[2], R[6] * d[0] + R[7] * d[1] + R[8] * d[2]]; return qnorm(qmul(qfrom(v, w || [0, 0, 1]), this.q)); } // the shortest turn that brings this place to the front
  turnTo(q) { this.to = [this.q, q]; const t = this.s.turn; t.x = 0; t.v = 0; t.t = 1; this.vel = [0, 0]; this.pin = null; }
  turnBy(x, y) { this.q = qnorm(qmul(qturn(x, y, 0), this.q)); }
  fly(i) { this.setMode(0); if (this.focus < 0) this.home = [this.to ? this.to[1] : this.q, this.zoom]; this.focus = i; this.zoom = 1; this.hover = this.note = -1; this.turnTo(this.front(this.sky.groups[i].at)); }
  unfocus() { if (this.focus >= 0 && this.home) { this.turnTo(this.home[0]); this.zoom = this.home[1]; } this.focus = this.note = -1; }
  drag(dx, dy) {                                  // the ground under the pointer follows the pointer, in every direction
    if (this.mode) { this.pan[0] += dx; this.pan[1] += dy; return; }
    this.leaveFlight(); const k = (2 * Math.max(.01, .62 * Math.min(1, this.depth * 3), this.D - 1)) / (F * this.h), x = dy * k, y = dx * k; this.pin = null;
    if (this.focus >= 0) { const t = qturn(x, y, 0), b = qnorm(qmul(t, this.to ? this.to[1] : this.q)), g = this.sky.groups[this.focus].at, m = qmat(b); if (m[6] * g[0] + m[7] * g[1] + m[8] * g[2] > 0.9985) this.to = [qnorm(qmul(t, this.to ? this.to[0] : this.q)), b]; return; }
    this.to = null; this.turnBy(x, y); this.push[0] += x; this.push[1] += y;
  }
  hit(x, y) { const X = ((x / this.w) * 2 - 1) * this.a / F, Y = (1 - (y / this.h) * 2 - this.sh) / F, l = Math.hypot(X, Y, 1), b = this.D / l, h = b * b - this.D * this.D + 1; if (h < 0) return null; const t = b - Math.sqrt(h); return [(X / l) * t, (Y / l) * t, this.D - t / l]; } // the place on the planet under the pointer
  wheel(d, x, y) {
    if (this.mode) { const S = this.s.bz, was = Math.exp(S.t); S.t = clamp(S.t - d * 0.0016, Math.log(0.6), Math.log(14)); const k = Math.exp(S.t) / was, mx = (x === undefined ? this.w / 2 : x) - this.w / 2, my = (y === undefined ? this.h / 2 : y) - this.h / 2; this.pan = [mx - (mx - this.pan[0]) * k, my - (my - this.pan[1]) * k]; return; }
    this.leaveFlight(); const at=this.goal!=null?this.goal:this.depth; if(this.focus<0&&(at>0 || (this.zoom>=2.6&&d<0))){this.goal=clamp(at-clamp(d,-240,240)*.0013,0,1);this.pin=null;if(this.zoom>2.6)this.zoom=2.6;return;}
    const z = this.zoom * Math.exp(-d * 0.0012); if (this.focus >= 0 && z < 0.42) { this.unfocus(); return; }
    this.zoom = clamp(z, this.focus >= 0 ? 0.3 : 0.6, this.focus >= 0 ? 3 : 2.6);
    if (this.focus < 0) { const h = d < 0 && x !== undefined && !this.to ? this.hit(x, y) : null, R = this.R; this.pin = h ? { x, y, d: [R[0] * h[0] + R[3] * h[1] + R[6] * h[2], R[1] * h[0] + R[4] * h[1] + R[7] * h[2], R[2] * h[0] + R[5] * h[1] + R[8] * h[2]] } : null; } // zooming in goes to what you point at
  }
  spring(k, w, dt) { const s = this.s[k]; s.v += (w * w * (s.t - s.x) - 2 * w * s.v) * dt; s.x += s.v * dt; }

  step(dt) {
    const S = this.s, still = this.o.still, W = this.cv.clientWidth || 1, H = this.cv.clientHeight || 1, a = W / H; this.w = W; this.h = H; this.a = a;
    if (this.T > 5 && !this.slow && !this.o.keep) { this.lag = mix(this.lag || 0.012, dt, 0.02); if (this.lag > 0.026) this.slow = true; }
    this.T += dt; this.navigate(dt);this.I = still ? 1 : clamp((this.T - (this.T0 || 0)) / 3.0, 0, 1);
    const Rs = SIZE * Math.min(1, a * 1.08), D0 = (this.D0 = Math.sqrt(1 + (LENS / Rs) ** 2)); this.Rs = Rs; if (this.lens === undefined) this.lens = LENS; F = this.lens;
    const busy = this.note >= 0 || this.hover >= 0 || this.anchor>=0; this.pace = mix(this.pace === undefined ? 1 : this.pace, busy || this.mode ? 0 : 1, 1 - Math.exp(-dt * 5));
    const v = this.vel, p = this.push, f = this.focus >= 0 ? this.sky.groups[this.focus] : null;
    if (this.held) { const k = 1 - Math.exp(-dt * 18); v[0] = mix(v[0], p[0] / Math.max(dt, 1e-3), k); v[1] = mix(v[1], p[1] / Math.max(dt, 1e-3), k); }
    else if (!f && !this.to && !this.mode && !still && !this.flight && this.anchor<0) { this.spinStep(dt,v); const k = Math.exp(-dt * 2.2); v[0] *= k; v[1] *= k; } // let go and it glides on, then turns slowly by itself
    p[0] = p[1] = 0;
    if (f) { S.dist.t = Math.log((0.030 * LENS) / (0.66 * Math.min(1, a * 0.9)) / this.zoom); S.shift.t = -0.03; S.foc.t = 1; } else { S.dist.t = Math.log(D0 - 1) - Math.log(this.zoom); S.shift.t = 0; S.foc.t = 0; }
    S.bx.t = this.pan[0]; S.by.t = this.pan[1]; if (this.fresh || still) { for (const k in S) { S[k].x = S[k].t; S[k].v = 0; } this.fresh = false; }
    else for (let n = Math.ceil(dt / 0.012), i = 0; i < n; i++) for (const k in S) this.spring(k, k[0] === "b" ? 14 : k === "dist" ? (f ? 3.6 : this.to ? 3.2 : 7) : k === "turn" ? (f ? 5 : 3.4) : f ? 6.5 : 3.2, dt / n);
    this.M = still ? this.mode : clamp(this.M + clamp(this.mode - this.M, -dt / 2.1, dt / 2.4), 0, 1);
    this.D = 1 + Math.exp(S.dist.x); this.foc = clamp(S.foc.x, 0, 1); this.sh = S.shift.x;
    if (this.to) { this.q = qmix(this.to[0], this.to[1], S.turn.x); if (!f && S.turn.x > 0.9995) this.to = null; }
    if (this.pin) { if (Math.abs(S.dist.x - S.dist.t) < 0.002 || this.held) this.pin = null; else { const h = this.hit(this.pin.x, this.pin.y); if (h) this.q = this.front(this.pin.d, h); } }
    this.R=qmat(this.q); this.setDepth(); this.aim(dt); this.layout(dt);
  }
  // hovering starts one soft wave of light. It runs along real links only, reaches close notes first and stays until you move away
  aim(dt) {
    const S = this.sky, key = this.note >= 0 ? "n" + this.note : this.hover >= 0 && this.focus < 0 ? "g" + this.hover : ""; if (key !== this.want) { this.want = key; this.rest = 0; } else this.rest += dt; this.wave += dt;
    if (key !== this.key && (!key || this.rest > 0.06 || this.o.still)) {
      this.key = key; if (key) {
        for (const l of this.linked) this.lit[l.id] = 0; this.wave = 0; this.keep = 1; const list = [], add = (a, z) => { const p = a * 3, q = z * 3, P = this.P; list.push({ from: a, id: z, d: Math.hypot(P[p] - P[q], P[p + 1] - P[q + 1], P[p + 2] - P[q + 2]), route: S.route.get(S.linkKey(a, z)) || [0, 0, 0, S.phase[z]], arr: 1 }); };
        if (this.note >= 0) for (const j of S.near[this.note]) add(this.note, j); else for (const i of S.groups[this.hover].ids) for (const j of S.near[i]) if (S.home[j] !== this.hover) add(i, j);
        list.sort((x, y) => x.d - y.d); const far = Math.max(1e-4, list.length ? list[list.length - 1].d : 1), many = clamp(5 / Math.sqrt(Math.max(1, list.length)), 0.07, 1), turn = new Map(); for (const l of list) { l.arr = 0.16 + 0.95 * Math.pow(l.d / far, 0.75); l.str = many; } this.linked = list;
        if (this.note >= 0 && list.length > 40) { for (const l of list) turn.set(S.home[l.id], (turn.get(S.home[l.id]) || 0) + 1); for (const l of list) l.str = many * clamp(2.6 / Math.sqrt(turn.get(S.home[l.id])), 0.42, 1); }
        if (this.note < 0 && list.length > 40) for (const l of [...list].sort((x, y) => x.route[2] - y.route[2])) { const r = l.route, key = r[0] ? r[0] * 1000 + r[1] : -S.home[l.id], w = r[0] === 1 ? S.webs[r[1]] : r[0] === 3 ? S.tides[r[1]] : null, every = Math.max(1, Math.ceil((w ? w.fibres.length : S.groups[S.home[l.id]].ids.length) / (w ? 26 : 9))), n = turn.get(key) || 0; turn.set(key, n + 1); l.str = n % every ? many * 0.16 : clamp(many * 2.1, 0.3, 0.7); }
      }
    }
    const go = 1 - Math.exp(-dt * (this.key ? 7 : 4.5)); this.quiet = this.o.still ? (this.key ? 1 : 0) : mix(this.quiet, this.key ? 1 : 0, go); if (!this.key) this.keep = this.o.still ? 0 : mix(this.keep, 0, go);
    if (this.o.still) this.wave = 9; if (!this.key && this.keep < 0.01 && this.linked.length) { for (const l of this.linked) this.lit[l.id] = 0; this.linked = []; }
    for (const l of this.linked) this.lit[l.id] = 0; for (const l of this.linked) this.lit[l.id] = Math.max(this.lit[l.id], smooth(l.arr - 0.05, l.arr + 0.22, this.wave) * this.keep);
  }
  behind(x, y, z) { const D = this.D, vz = z - D, l = Math.hypot(x, y, vz), tc = (-D * vz) / l, h = D * D - tc * tc; return smooth(0, 0.02, l - tc) * (1 - smooth(0.95, 0.99, h)); }

  layout(dt) {
    const S = this.sky, { P, C, D, T, foc, live, v3: o, R } = this, G = S.groups, NB = G.length, N = S.notes.length, W = this.w, H = this.h, still = this.o.still, set = this.o.set, dir = S.dir;
    const base = this.D0 - 1, grow = set.starSize * clamp(Math.sqrt((this.Rs * H) / 814), 0.6, 1.2), at = (z) => 0.60 * clamp(Math.pow(base / Math.max(0.05, z), 0.82), 0.72, 3.0), I = this.I, open = (x, s) => (still ? 1 : clamp((I * 3 - 0.5 - Math.min(1, Math.abs(x / W - 0.5) * 1.6) - s * 0.4) / 0.6, 0, 1));
    const px = (x, y, z) => { const w = D - z; o[0] = (((x * F) / this.a / w + (this.sxOffset||0)) * 0.5 + 0.5) * W; o[1] = (0.5 - ((y * F) / w + this.sh) * 0.5) * H; };
    // a star near the edge of the planet is seen from the side: it gets smaller and dimmer, so the middle always stands out and the planet looks round
    const facing = (x, y, z, l) => (D * z - l * l) / (l * Math.hypot(x, y, D - z));
    for (let i = 0; i < NB; i++) {
      const g = G[i], L = live[i], d = g.at, x = R[0] * d[0] + R[1] * d[1] + R[2] * d[2], y = R[3] * d[0] + R[4] * d[1] + R[5] * d[2], z = R[6] * d[0] + R[7] * d[1] + R[8] * d[2];
      C[i * 3] = x; C[i * 3 + 1] = y; C[i * 3 + 2] = z; px(x, y, z); L.sx = o[0]; L.sy = o[1]; L.z = D - z; L.face = facing(x, y, z, 1); const far = this.behind(x, y, z), hid = far * (1 - this.see * mix(smooth(0.05, 0.5, Math.abs(L.face)), 1, this.inner)), m = ease(this.M * 1.6), turn = mix(smooth(0, 0.42, mix(L.face, Math.abs(L.face), far)), 1, foc); L.far = z < 0 ? 1 : 0;
      L.g = still ? (this.focus === i ? 1 : 0) : clamp(L.g + clamp((this.focus === i ? 1 : 0) - L.g, -dt / 1.0, dt / 1.5), 0, 1); L.gg = ease(L.g); L.hov = mix(L.hov, this.hover === i ? 1 : 0, 1 - Math.exp(-dt * 12)); L.near = smooth(0.55, 0.95, L.g);
      const pop = open(L.sx, g.seed); L.s = (0.030 * F * H * 0.5) / Math.max(0.03, L.z); L.px = mix(g.mark * grow * at(L.z) * mix(0.62, 1, turn), L.s, L.gg) * (0.3 + 0.7 * ease(pop)) * (1 + 0.10 * L.hov);
      L.a = pop * (1 - hid) * mix(0.45, 1, turn) * (1 - m) * (this.focus >= 0 && this.focus !== i ? mix(1, 0.25, foc) : 1); L.a *= (1-.12*this.inner)*(1-smooth(.0,.1,this.trace?.08:0)*.54)*smooth(.12,.53,L.z);if(this.focus<0)L.px=Math.min(L.px,mix(128,40,this.inner))*(1-.22*this.inner); L.show = L.a; if (L.z < 0.04) L.a = L.show = 0;
    }
    const M = this.M, B = this.big, bz = Math.exp(this.s.bz.x), R0 = 0.435 * H * Math.min(1, this.a), cx = W / 2 + this.s.bx.x, cy = H / 2 + this.s.by.x, dim = 1 - 0.45 * this.quiet * (1 + 0.45 * M);
    for (let i = 0; i < N; i++) {
      const gi = S.home[i], g = G[gi], L = live[gi], j = i * 3, l = S.alt[i], d0 = dir[j] * l, d1 = dir[j + 1] * l, d2 = dir[j + 2] * l; let x = R[0] * d0 + R[1] * d1 + R[2] * d2, y = R[3] * d0 + R[4] * d1 + R[5] * d2, z = R[6] * d0 + R[7] * d1 + R[8] * d2, a, r;
      const far = this.behind(x, y, z), fc = facing(x, y, z, l), hot = i === this.note ? 1 : this.lit[i], turn = mix(smooth(-0.05, 0.42, mix(fc, Math.abs(fc), far)), 1, foc); a = (1 - far * (1 - mix(this.see * mix(smooth(0.05, 0.5, Math.abs(fc)), 1, this.inner), this.see > 0.01 ? 0.95 : 0, hot))) * mix(0.32, 1, turn); r = Math.min(S.px[i] * grow * at(D - z), 12 * grow) * mix(0.66, 1, turn); if (this.focus !== gi) a *= mix(1, 0.30, foc);
      if (L.g > 0) { const q = g.spots[S.rank[i]], k = ease(clamp(L.g * 1.5 - 0.5 * S.phase[i], 0, 1)); x = mix(x, C[gi * 3] + q[0] * 0.030, k); y = mix(y, C[gi * 3 + 1] + q[1] * 0.030, k); z = mix(z, C[gi * 3 + 2], k); a = mix(a, 1, k); r = mix(r, q[2] * L.s, k); }
      if (M > 0 && B) {
        const b = i * 6, late = 0.46 * ((B[b + 3] * 5) % 12) / 11 + 0.30 * (1 - B[b + 5]) + 0.24 * S.phase[i], k = still ? 1 : ease(clamp(M * 1.75 - 0.75 * late, 0, 1)), sx = cx + B[b] * R0 * bz, sy = cy - B[b + 1] * R0 * bz, bow = k * (1 - k) * 0.55 * (S.phase[i] - 0.5);
        x = mix(x, ((sx / W) * 2 - 1) * this.a / F, k) + bow; y = mix(y, (1 - (sy / H) * 2 - this.sh) / F, k) + bow * 0.5; z = mix(z, D - 1, k); a = mix(a, 1, smooth(0, 0.5, k)); r = mix(r, B[b + 2] * R0 * bz, k) * (1 + 1.1 * k * (1 - k));
      }
      if(this.inner>0){a=mix(a,.86,this.inner)*smooth(.075,.55,D-z);r=mix(r,Math.min(r*.62,8.5),this.inner);}
      const pin=this.trace&&(i===this.anchor||i===this.target||this.pinnedNeighbors.has(i)); if(pin){a=smooth(.06,.23,D-z);r*=i===this.target||i===this.anchor?1.7:1.12;}else if(this.trace)a*=.24;
      P[j] = x; P[j + 1] = y; P[j + 2] = z; px(x, y, z); this.sx[i] = o[0]; this.sy[i] = o[1]; const w = D - z, pop = M > 0.3 ? 1 : open(o[0], S.phase[i]); if (w < 0.03) a = 0;
      const lit = i === this.note ? 1 : this.lit[i]; this.nr[i] = r * (0.4 + 0.6 * pop) * (1 + (i === this.note ? 0.32 : 0.20 * lit)); this.na[i] = a * pop * mix(dim, 1, lit) * (still ? 1 : 0.97 + 0.03 * Math.sin(T * (0.6 + S.phase[i]) + S.phase[i] * 50));
    }
  }
  dpr0() { return this.cv.width / (this.w || 1); }
  noteAt(id) { return [this.sx[id], this.sy[id], this.na[id], this.nr[id]]; }
  // The star right under the pointer wins, near or far. Only when nothing is right under it does the closest one count, and then a near star goes first
  pickBunch(x, y) { let best = -1, bd = 1e9; if (this.trace || this.M > 0.3) return -1; const logo = this.onLogo(x, y); this.live.forEach((L, i) => { if (L.a < 0.12 || (logo && L.far)) return; const d = Math.hypot(L.sx - x, L.sy - y); if (d > Math.max(L.px * 1.05, 13)) return; const c = Math.max(0, d - L.px * 0.8) + (L.z > this.D ? 1.5 : 0) + d * 0.02; if (c < bd) { bd = c; best = i; } }); this.bunchD = bd; return best; }
  pickNote(x, y) {
    const inside = this.focus >= 0; let best = -1, bd = 1e9; if ((this.M > 0.02 && this.M < 0.9) || (inside && this.live[this.focus].near < 0.5)) return -1;
    const S = this.sky, ids = inside ? S.groups[this.focus].ids : null, n = ids ? ids.length : S.notes.length, logo = !inside && !this.mode && this.onLogo(x, y), over = inside || this.mode || this.trace ? [] : this.live.filter((L) => L.show > 0.3 && L.px > 9 && Math.hypot(L.sx - x, L.sy - y) < L.px * 0.8);
    for (let k = 0; k < n; k++) { const i = ids ? ids[k] : k; if (this.na[i] < 0.10 || (this.trace && i !== this.anchor && !S.near[this.anchor].includes(i))) continue; const dx = this.sx[i] - x, dy = this.sy[i] - y; if (Math.abs(dx) > 90 || Math.abs(dy) > 90) continue; const z = this.P[i * 3 + 2], far = !inside && !this.mode && z < 0, d = Math.hypot(dx, dy), out = Math.max(0, d - this.nr[i] * 1.05), reach = inside ? 20 : this.mode ? 6 : far && this.inner < 0.5 ? 5 : 9;
      if (out > reach || (far && logo) || over.some((L) => L.z < this.D - z + 0.12)) continue; const c = (out > 0 ? out + 2 : 0) + (far && this.inner < 0.5 ? (out > 0 ? 1.5 : 0.5) : 0) + d * 0.02; if (c < bd) { bd = c; best = i; } }
    if (!inside && best >= 0 && !this.mode && !this.trace) { this.pickBunch(x, y); if (this.bunchD < bd) return -1; } return best;
  }

  // ---------- drawing
  size() {
    const gl = this.gl, dp = this.cv.ownerDocument.defaultView.devicePixelRatio || 1, d = this.slow ? 1 : clamp(dp, 1.5, 2), W = Math.max(2, Math.round(this.cv.clientWidth * d)), H = Math.max(2, Math.round(this.cv.clientHeight * d));
    if (W === this.cv.width && H === this.cv.height && this.fb) return; this.cv.width = W; this.cv.height = H; if (this.fb) this.fb.forEach((x) => { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); });
    if (this.ms) { gl.deleteFramebuffer(this.ms.o); gl.deleteTexture(this.ms.t); }
    const ms = (this.ms = { o: gl.createFramebuffer(), t: this.hdr ? this.tex(gl.RGBA16F, W, H, gl.RGBA, gl.HALF_FLOAT, null, gl.NEAREST) : this.tex(gl.RGBA8, W, H, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST) }); gl.bindFramebuffer(gl.FRAMEBUFFER, ms.o); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ms.t, 0); this.msEmpty = false;
    this.fb = []; for (let i = 0, w = W, h = H; i < 7 && Math.min(w, h) > 6; i++, w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) {
      const t = this.hdr ? this.tex(gl.RGBA16F, w, h, gl.RGBA, gl.HALF_FLOAT, null, gl.LINEAR) : this.tex(gl.RGBA8, w, h, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR), f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); this.fb.push({ t, f, w, h }); }
  }
  use(p) {
    const gl = this.gl, u = p.u, f = (n, v) => u[n] && gl.uniform1f(u[n], v), c = (n, v) => u[n] && gl.uniform3fv(u[n], v); gl.useProgram(p.p); if (u["uRay[0]"]) { gl.uniform4fv(u["uRay[0]"], RAY4); gl.uniform3fv(u["uWid[0]"], WID3); } if (u.uS) gl.uniform1i(u.uS, 3); if (u.uWH) gl.uniform2f(u.uWH, this.cv.width, this.cv.height);
    f("uF", F); f("uSee", this.see); f("uIn", this.inner); if (u.uL) gl.uniform1i(u.uL, 4); f("uD", this.D); f("uPx", this.dpr0()); f("uA", this.a); if (u.uSh) gl.uniform2f(u.uSh, this.sxOffset||0, this.sh); f("uH", this.cv.height); f("uT", this.o.still ? 0 : this.T); f("uM", ease(this.M)); f("uFoc", this.foc); f("uI", this.I); f("uWave", this.wave); f("uCalm", mix(1, 0.24, this.quiet)); f("uWide", 0);
    c("uBg0", this.c.bg[0]); c("uBg1", this.c.bg[1]); c("uRim", this.c.rim); c("uHot", this.c.hot); c("uHair", this.c.hair); c("uWeb", this.c.web); c("uGas", this.c.gas); c("uLoop", this.c.loop); c("uTide", this.c.tide); c("uTint", this.c.tint); c("uLamp", this.c.lamp); c("uInk", this.c.ink); f("uEmit", 0); return { f };
  }
  strands() {                                     // hand every strand its two ends for this frame
    const S = this.sky, { P, C, na, live, foc } = this, G = S.groups, M = 1 - ease(this.M * 2.2), born = this.o.still ? 1 : smooth(0.50, 0.62, this.I), str = this.o.set.comets * (1-.52*this.inner)*(this.trace?.28:1) * born * M * clamp(Math.sqrt(Math.min(this.w, this.h * 1.4) / 1150), 0.62, 1); for (const k of ["hair", "fibres", "arcs", "wide", "echo"]) this[k].n = 0; if (!this.trace&&(this.key || this.keep > 0.01)) this.echoes(); if (str < 0.01) return;
    const out = 1 - smooth(0, 0.8, foc), mine = (g) => (this.focus === g ? 1 : out);
    for (const [a, z, k] of S.hair) { const al = Math.min(na[a], na[z]) * k * str * (k === 1 ? mine(S.home[a]) : out); if (al > 0.02) this.put(this.hair, P[a * 3], P[a * 3 + 1], P[a * 3 + 2], 0, P[z * 3], P[z * 3 + 1], P[z * 3 + 2], 0, 0, 0, 0, 0.02, 0, 0, 0, 0, 0, 0, S.phase[a], 1, 0, 0, al, 0); }
    for (const b of this.born) { const age = this.T - b.t; if (age < 0 || age > 24) continue; const al = Math.min(na[b.a], na[b.z]) * str * out * smooth(0, 0.18, age) * (9 * Math.exp(-age * 1.6) + 1.6 * (1 - smooth(14, 24, age))); if (al > 0.02) this.put(this.hair, P[b.a * 3], P[b.a * 3 + 1], P[b.a * 3 + 2], 0, P[b.z * 3], P[b.z * 3 + 1], P[b.z * 3 + 2], 0, 0, 0, 0, 0.03, 0, 0, 0, 0, 0, 0, S.phase[b.a], 1, 0, 0, al, 0); }
    for (const l of S.loops) { const L = live[l.g], al = smooth(0, 0.25, L.a) * str * mine(l.g) * (l.high ? 1 : 0.60) * this.dawn(0.62 + 0.25 * G[l.g].seed); if (al > 0.02) for (const f of l.feet) this.arch(this.arcs, l, f, 1, 0, 0, al); }
    const both = (w, tide) => {
      const a = G[w.a], z = G[w.b], on = this.hover === w.a || this.hover === w.b; w.open = this.o.still ? +on : mix(w.open, on ? 1 : 0, 0.10); const see = str * out * this.dawn(tide ? 0.84 : 0.70 + 0.16 * w.seed), low = this.see > 0.02 ? -9 : tide ? -0.75 : -0.12; if (see < 0.01 || (live[w.a].face < low && live[w.b].face < low)) return;
      const i = w.a * 3, j = w.b * 3, n = w.fibres.length, l = Math.hypot(C[j] - C[i], C[j + 1] - C[i + 1], C[j + 2] - C[i + 2]);
      if (tide) this.put(this.wide, 0, 0, 0, 0, 0, 0, 0, 0, C[i], C[i + 1], C[i + 2], a.r * 0.94, C[j], C[j + 1], C[j + 2], z.r * 0.86, 5, 0, w.seed, 1.15, 0, 0, see, w.seed);
      else this.put(this.wide, 0, 0, 0, 0, 0, 0, 0, 0, C[i], C[i + 1], C[i + 2], Math.min(Math.max(a.r, z.r) * 0.86, 0.26 * l), C[j], C[j + 1], C[j + 2], w.bend, 4, 0.024, w.seed, clamp(0.55 + n / 90, 0.6, 1.35) * w.soft, 0, 0, see, w.seed);
      const thick = w.thick = tide ? a.r * 0.94 : Math.min(mix(0.0115 + 0.00024 * w.show, 0.036 + 0.0003 * n, w.open), 0.13 * l);
      if (!tide) for (const f of w.fibres) { if (!f.calm) continue; const p = f.a * 3, q = f.z * 3; this.put(this.fibres, P[p], P[p + 1], P[p + 2], 0, P[q], P[q + 1], P[q + 2], 0, C[i], C[i + 1], C[i + 2], thick, C[j], C[j + 1], C[j + 2], w.bend, 1, f.slot, f.seed, 1, 0, 0, see, w.seed); }
    };
    for (const w of S.webs) both(w, false); for (const t of S.tides) both(t, true);
  }
  // the opening goes like that avalanche too: threads first, then loops and webs one by one with a short flash, the big bridges last
  dawn(at) { if (this.o.still || this.I >= 1 && this.T - (this.T0 || 0) > 6) return 1; const age = (this.T - (this.T0 || 0)) / 3 - at; return age <= 0 ? 0 : smooth(0, 0.10, age) * (1 + 1.6 * Math.exp(-age * 7)); }
  // the same sweep the graphics card draws for a tidal bridge, so little marks can drift along it like a stream of stars
  sweep(w) {                                      // where a bridge is at every point along it, and how wide
    const C = this.C, S = this.sky, a = w.a * 3, b = w.b * 3, A3 = [C[a], C[a + 1], C[a + 2]], B3 = [C[b], C[b + 1], C[b + 2]], L = Math.max(Math.hypot(B3[0] - A3[0], B3[1] - A3[1], B3[2] - A3[2]), 1e-4);
    let ea = S.groups[w.a].r * 0.94, eb = S.groups[w.b].r * 0.86; const k = Math.min(1, L / (4.4 * (ea + eb))), side = unit(cross(A3.map((v, c) => v + B3[c]), B3.map((v, c) => v - A3[c]))).map((v) => (w.seed < 0.5 ? v : -v) * 0.62); ea *= k; eb *= k; const T1 = 0.24, T2 = 0.84, a0 = 4.35, a1 = 2.15, b0 = 0.92, b1 = -1.25;
    return { top: Math.max(A3[2], B3[2]), wide: (t) => 0.008 + ea * 0.64 * smooth(0, 0.33, t) * (1 - smooth(0.31, 0.70, t)) + eb * 0.40 * smooth(T2 - 0.04, 1, t), at: (t, off) => { let x, y;
      if (t < T1) { const u = t / T1, g = mix(a0, a1, u), r = ea * mix(0.70, 1.12, u); x = r * Math.cos(g); y = r * Math.sin(g); } else if (t > T2) { const u = (t - T2) / (1 - T2), g = mix(b0, b1, u), r = eb * mix(1.05, 0.72, u); x = L + r * Math.cos(g); y = r * Math.sin(g); }
      else { const u = (t - T1) / (T2 - T1), v = u * u, q = v * u, m = L * 1.45, A = 2 * q - 3 * v + 1, B = q - 2 * v + u, E = 3 * v - 2 * q, F2 = q - v; x = A * ea * 1.12 * Math.cos(a1) + B * (Math.sin(a1) + 0.17 * Math.cos(a1)) * m + E * (L + eb * 1.05 * Math.cos(b0)) + F2 * (Math.sin(b0) - 0.145 * Math.cos(b0)) * m; y = A * ea * 1.12 * Math.sin(a1) + B * (-Math.cos(a1) + 0.17 * Math.sin(a1)) * m + E * eb * 1.05 * Math.sin(b0) + F2 * (-Math.cos(b0) - 0.145 * Math.sin(b0)) * m; }
      y += off; const m = x / L, p = unit([0, 1, 2].map((c) => mix(A3[c], B3[c], m) + side[c] * y)), h = 1.010 + 0.40 * (y + Math.sqrt(y * y + 0.0016)); return [p[0] * h, p[1] * h, p[2] * h]; } };
  }
  stream(w, add, al) {
    const s = this.sweep(w); if (s.top < -0.75 && this.see < 0.02) return;
    for (let i = 0; i < STREAM; i++) {
      const s1 = hash(i + "s" + w.seed), s2 = (s1 * 97.3) % 1, t = (s1 + (this.o.still ? 0 : this.T * (0.008 + 0.006 * s2))) % 1, [X, Y, Z] = s.at(t, (s2 - 0.42) * 1.5 * s.wide(t)), z = this.D - Z, e = smooth(0.03, 0.16, t) * (1 - smooth(0.82, 0.97, t)) * (1 - this.behind(X, Y, Z) * (1 - this.see)); if (e * al < 0.02 || z < 0.05) continue;
      add((((X * F) / this.a / z + (this.sxOffset||0)) * 0.5 + 0.5) * this.w, (0.5 - ((Y * F) / z + this.sh) * 0.5) * this.h, 2.2 + 2.2 * s2 * s2, Math.min(1, e * al * (0.45 + 0.55 * s1)), s1 < 0.25, Z < 0);
    }
  }
  hairpin(s, a, z, slot) {                        // a bridge seen from its narrow side: would a route along it double back on screen?
    const P = this.P, held = (T) => s.at(T, slot * Math.max(0.7 * s.wide(T), 0.016)), h0 = held(0.24), h1 = held(0.80); let x0, y0, dx, dy;
    for (let i = 0; i <= 18; i++) {
      const t = i / 18, h = held(mix(0.24, 0.80, t)), u = 1 - smooth(0, 0.40, t), v = smooth(0.56, 1, t), q = [0, 1, 2].map((c) => h[c] + (P[a + c] - h0[c]) * u + (P[z + c] - h1[c]) * v), k = 1 / (this.D - q[2]), x = q[0] * k, y = q[1] * k;
      if (i) { const ex = x - x0, ey = y - y0, l = Math.hypot(ex, ey); if (l < 0.0016) continue; if (dx !== undefined && (dx * ex + dy * ey) / l < 0.42) return true; dx = ex / l; dy = ey / l; } x0 = x; y0 = y;
    }
    return false;
  }
  arch(pool, l, f, str, lit, arr, al) {           // half an ellipse from a hub note to one linked neighbour, standing up on the planet
    const { P, R } = this, u = f.up, h = l.hub * 3, j = f.id * 3, L = this.live[l.g], d = Math.hypot(P[h] - P[j], P[h + 1] - P[j + 1], P[h + 2] - P[j + 2]);
    this.put(pool, P[h], P[h + 1], P[h + 2], 0, P[j], P[j + 1], P[j + 2], 0, R[0] * u[0] + R[1] * u[1] + R[2] * u[2], R[3] * u[0] + R[4] * u[1] + R[5] * u[2], R[6] * u[0] + R[7] * u[1] + R[8] * u[2], d * f.h * (1 - 0.92 * L.gg), 0, 0, 0, 0, L.gg > 0.9 ? 0 : 2, 0, f.seed, str, lit, arr, al, 0);
  }
  echoes() {                                      // the lit routes of whatever you point at, along the same paths as the quiet sky
    const S = this.sky, { P, C } = this, G = S.groups, scale = (F * this.h * 0.5) / (this.D - 1), swept = {};
    for (const l of this.linked) {
      const [kind, idx, slot, seed] = l.route, w = kind === 1 ? S.webs[idx] : kind === 3 ? S.tides[idx] : null, back = w ? S.home[l.from] !== w.a : false, a = (back ? l.id : l.from) * 3, z = (back ? l.from : l.id) * 3, far = Math.hypot(P[a] - P[z], P[a + 1] - P[z + 1], P[a + 2] - P[z + 2]), k = this.M > 0.5 || this.focus >= 0 || (w && Math.min(this.live[w.a].face, this.live[w.b].face) < (kind === 3 ? -0.2 : 0.12)) || (kind === 1 && Math.hypot(this.sx[l.id] - this.sx[l.from], this.sy[l.id] - this.sy[l.from]) < 0.64 * far * scale) || (kind === 3 && this.hairpin(swept[idx] || (swept[idx] = this.sweep(w)), a, z, slot)) ? 0 : kind, arr = back ? -l.arr : l.arr, ga = w ? w.a * 3 : 0, gz = w ? w.b * 3 : 0;
      const al = this.keep; if (kind === 2 && this.M < 0.5) { const s = S.loops[idx], f = s.feet[slot]; this.arch(this.echo, s, f, l.str, 1, l.from === s.hub ? l.arr : -l.arr, al); continue; }
      if (k) this.put(this.echo, P[a], P[a + 1], P[a + 2], 0, P[z], P[z + 1], P[z + 2], 0, C[ga], C[ga + 1], C[ga + 2], w.thick, C[gz], C[gz + 1], C[gz + 2], k === 3 ? G[w.b].r * 0.86 : w.bend, k, slot, seed, l.str, 1, arr, al, w.seed);
      else this.put(this.echo, P[a], P[a + 1], P[a + 2], 0, P[z], P[z + 1], P[z + 2], 0, 0, 0, 0, this.M > 0.5 || this.focus >= 0 ? 0.02 : 0.02 + 0.04 * far, 0, 0, 0, 0, 0, 0, seed, l.str, 1, arr, al, 0);
    }
  }
  starList() {                                    // dust first, then notes, then the group marks on top
    const S = this.sky, m = this.marks, d = m.d, dp = this.dpr0(), W = this.w, H = this.h, o = this.v3, st = this.o.set, room = clamp((W * H) / 1900000, 0.25, 1.3), nd = Math.round(this.nDust * Math.min(1, 0.62 * st.dust * room)), D = this.dust, R = this.R, fade = (1 - 0.70 * this.foc) * (1 - ease(this.M)) * (1 - 0.45 * this.quiet) * smooth(0.1, 0.8, this.I), c0 = this.c.dust[0]; let n = 0;
    const add = (x, y, r, a, cr, cg, cb, moat, halo, shell, seed, glass, far) => { const k = n++ * 12; d[k + 9] = shell || 0; d[k + 10] = (seed || 0) + (far ? 10 : 0); d[k + 11] = glass || 0; d[k] = x * dp; d[k + 1] = y * dp; d[k + 2] = r * dp; d[k + 3] = a; d[k + 4] = cr; d[k + 5] = cg; d[k + 6] = cb; d[k + 7] = moat; d[k + 8] = halo; };
    for (let i = 0; i < nd; i++) { const k = i * 5, p = D[k], q = D[k + 1], t = D[k + 2], x = R[0] * p + R[1] * q + R[2] * t, y = R[3] * p + R[4] * q + R[5] * t, z = R[6] * p + R[7] * q + R[8] * t, w = this.D - z; if (w < 0.15) continue; const deep = p * p + q * q + t * t > 4, a = (1 - this.behind(x, y, z) * (1 - this.see)) * fade * (deep ? 0.16 + 0.30 * D[k + 3] * D[k + 3] : 0.20 + 0.34 * D[k + 3] * D[k + 3]); if (a < 0.01 || (deep && w < 3)) continue;
      const sx = (((x * F) / this.a / w + (this.sxOffset||0)) * 0.5 + 0.5) * W, sy = (0.5 - ((y * F) / w + this.sh) * 0.5) * H; if (sx < -9 || sx > W + 9 || sy < -9 || sy > H + 9) continue; add(sx, sy, (deep ? 2.3 : 2.1) + 1.1 * D[k + 4], a, c0[0], c0[1], c0[2], 0, 0, 0, 0, 0, z < 0); }
    this.dustN = n; const g = st.glow, big = ease(this.M), col = this.col, lamp = this.c.lamp, B = this.big;
    const flow = (1-.5*this.inner)*(1 - smooth(0, 0.8, this.foc)) * (1 - ease(this.M * 2.2)) * (1 - 0.6 * this.quiet) * Math.min(1, st.comets), c1 = this.c.stars[3], cw = this.pal.white ? flat(this.pal.white) : this.c.stars[0]; if (flow > 0.02) for (const w of S.tides) this.stream(w, (x, y, r, a, pale, far) => { const q = pale ? cw : c1; add(x, y, r, a, q[0], q[1], q[2], 0, 0.5 * g, 0, 0, 0, far); }, flow * this.dawn(0.90));
    if (big > 0.02 && B) { const q = this.c.stars[0], bz = Math.exp(this.s.bz.x), R0 = 0.435 * H * Math.min(1, this.a); add(W / 2 + this.s.bx.x, H / 2 + this.s.by.x, R0 * bz, big * 0.95, q[0], q[1], q[2], 0, 0.9 * g, 0, 0, 1); }
    const group = (i) => { const L = this.live[i]; if (L.show < 0.01) return; const c = this.c.stars[S.groups[i].colour], k = 0.22 * L.hov, up = this.c.up; add(L.sx, L.sy, L.px, Math.min(1, L.show) * (1 - 0.35 * this.quiet * (1 - L.hov) * (1 - L.gg)), mix(c[0], up[0], k), mix(c[1], up[1], k), mix(c[2], up[2], k), 1 - L.gg, g * mix((L.far ? 0.42 : 1.15) + 1.2 * L.hov, 0.55, L.gg), S.groups[i].long ? g * (1 - L.gg) * (1 - 0.7 * this.quiet) : 0, S.groups[i].seed, L.gg, L.far); };
    this.live.forEach((L, i) => { if (L.gg > 0.3) group(i); });
    const front = this.foc < 0.5 && this.M < 0.3 ? this.live.filter((L) => L.show > 0.3 && L.px > 9) : [], hide = (x, y, i) => { let v = 1; const zn = this.D - this.P[i * 3 + 2] + 0.12; for (const L of front) { if (L.z > zn) continue; const dx = L.sx - x; if (dx > L.px || dx < -L.px) continue; const d = Math.hypot(dx, L.sy - y) / L.px; if (d < 1) v = Math.min(v, smooth(0.72, 1, d)); } return i === this.note || this.lit[i] > 0.1 ? 1 : v; };
    const order = S.groups.map((_, i) => i).filter((i) => this.live[i].gg <= 0.3).sort((a, b) => this.live[b].z - this.live[a].z);
    for (const back of [true, false]) { for (let i = 0; i < S.notes.length; i++) { if (this.P[i * 3 + 2] < 0 !== back) continue; const x = this.sx[i], y = this.sy[i], r = this.nr[i]; let a = this.na[i]; if (a > 0.01 && front.length && !(this.trace&&(i===this.anchor||i===this.target||this.pinnedNeighbors.has(i)))) a *= hide(x, y, i); if (a < 0.01 || x < -r * 3 || x > W + r * 3 || y < -r * 3 || y > H + r * 3) continue; const l = i === this.note ? 1 : this.lit[i]; let k1 = 0, k2 = 1; if (big > 0 && B) { const j = i * 6, U = B[j + 5], ph = U * 15 - this.T * 1.1 * (this.o.still ? 0 : 1) + B[j + 3] * 1.7, am = 0.58 * smooth(0, 0.2, U), s1 = am * Math.sin(ph), h1 = (B[j + 4] - s1) / 0.24, h2 = (B[j + 4] + s1) / 0.24, c = Math.min(1, Math.exp(-h1 * h1) + Math.exp(-h2 * h2) + 1.2 * Math.exp(-U * U * 34)); k1 = c * 0.62 * big * (S.white[i] ? 0 : 1); k2 = mix(1, mix(S.white[i] ? 0.96 : 0.70, 1, c), big); }
      add(x, y, r, Math.min(1, a), mix(col[i * 3], lamp[0], k1) * k2, mix(col[i * 3 + 1], lamp[1], k1) * k2, mix(col[i * 3 + 2], lamp[2], k1) * k2, 1 - big, g * (mix(S.calm[i] * mix(1, 0.55, this.foc), 0.10, big) * (back ? mix(0.35, 0.42, this.inner) : 1) + 1.7 * l), 0, 0, 0, back); }
    for (const i of order) if (!!this.live[i].far === back) group(i); }
    m.n = n;
  }
  draw() {
    F = this.lens; const gl = this.gl, st = this.o.set; this.size(); if (!this.fb.length || gl.isContextLost()) return; this.strands(); this.chord.n=0;this.chords();this.starList();
    const send = (p) => { if (!p.n) return; gl.bindBuffer(gl.ARRAY_BUFFER, p.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, p.d.subarray(0, p.n * p.W)); }, many = (p, verts) => { if (!p.n) return; gl.bindVertexArray(p.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, verts, p.n); };
    for (const k of ["chord","marks", "hair", "fibres", "arcs", "wide", "echo"]) send(this[k]);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.shape); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); this.drawLogo(); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.ms.t); gl.activeTexture(gl.TEXTURE0);
    const fb = this.fb; gl.bindFramebuffer(gl.FRAMEBUFFER, fb[0].f); gl.viewport(0, 0, fb[0].w, fb[0].h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); this.use(this.p.sky); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); if (this.logoShow > 0.01) { gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.use(this.p.put); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.blendFunc(gl.ONE, gl.ONE); if (this.wide.n) { this.use(this.p.wide).f("uSeg", 150); many(this.wide, 302); }
    const fine = (p, seg) => { if (p.n) { this.use(this.p.fine).f("uSeg", seg); many(p, seg * 2 + 2); } }; fine(this.chord, 16);fine(this.hair, 26); fine(this.fibres, 48); fine(this.arcs, 40); fine(this.echo, 56);
    if (st.glow > 0) { this.use(this.p.halo).f("uWide", 3.4); many(this.marks, 4); this.use(this.p.mark).f("uEmit", 0.62 * Math.min(1.4, st.glow)); many(this.marks, 4); }
    gl.disable(gl.BLEND); gl.bindVertexArray(this.empty);
    const pass = (p, from, to, extra) => { const u = this.use(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : this.cv.width, to ? to.h : this.cv.height); gl.bindTexture(gl.TEXTURE_2D, from.t); if (p.u.uX) gl.uniform1i(p.u.uX, 0); if (p.u.uStep) gl.uniform2f(p.u.uStep, 1 / from.w, 1 / from.h); extra(u); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    for (let i = 1; i < fb.length; i++) pass(this.p.down, fb[i - 1], fb[i], (u) => u.f("uFirst", i === 1 ? 1 : 0));
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = fb.length - 1; i > 1; i--) pass(this.p.up, fb[i], fb[i - 1], (u) => u.f("uK", 0.78)); gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fb[1].t); gl.activeTexture(gl.TEXTURE0); pass(this.p.end, fb[0], null, (u) => { gl.uniform1i(this.p.end.u.uG, 1); u.f("uGlow", st.glow); });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.use(this.p.mark); many(this.marks, 4);this.showCore(); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
  destroy() { const x = this.gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }
}

// ---------------------------------------------------------------- the tab inside Obsidian
class AstraView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.navigation = true; }
  getViewType() { return VIEW; }
  getDisplayText() { return "Astra Sky"; }
  getIcon() { return "sparkles"; }

  readVault() {
    const files = this.app.vault.getMarkdownFiles().slice().sort((a, b) => (a.path < b.path ? -1 : 1)), at = new Map(files.map((f, i) => [f.path, i])), seen = new Set(), links = [], res = this.app.metadataCache.resolvedLinks;
    for (const from in res) { const a = at.get(from); if (a === undefined) continue; for (const to in res[from]) { const b = at.get(to); if (b === undefined || a === b) continue; const k = Math.min(a, b) * files.length + Math.max(a, b); if (!seen.has(k)) { seen.add(k); links.push(a < b ? [a, b] : [b, a]); } } }
    links.sort((x, y) => x[0] - y[0] || x[1] - y[1]); this.files = files;
    // positions are saved only once Obsidian has read every note, so a half-read vault never decides where things stand
    const set = this.plugin.settings, done = files.length > 0 && files.every((f) => res[f.path]), sky = buildSky(files.map((f) => ({ path: f.path, name: f.basename })), links, done ? set.places : Object.assign({ loading: true, spots: {} }, set.places)); this.loading = !done;
    if (done && JSON.stringify(set.places) !== JSON.stringify(sky.places)) { set.places = sky.places; this.plugin.saveSettings(); }
    return sky;
  }
  async onOpen() {
    const root = this.contentEl, set = this.plugin.settings; root.empty(); root.addClass("astra-sky"); root.tabIndex = 0; const win = root.ownerDocument.defaultView, calm = win.matchMedia("(prefers-reduced-motion: reduce)");
    this.cv = root.createEl("canvas"); this.head = root.createDiv("astra-head"); this.tags = root.createDiv("astra-tags");
    this.tip = root.createDiv("astra-tip"); this.bar = root.createDiv("astra-bar"); this.panel = root.createDiv("astra-panel"); this.panel.hide();
    const btn = (icon, label, fn) => { const b = this.bar.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } }); setIcon(b, icon); b.onclick = (e) => { e.stopPropagation(); fn(b); }; return b; };
    this.back = btn("arrow-left", "Back to the planet (Esc)", () => (this.sky.mode ? this.sky.setMode(0) : this.sky.unfocus())); btn("star", "One big star (2)", () => this.sky.setMode(this.sky.mode ? 0 : 1)); btn("play", "Replay the opening (Space)", () => (this.clearLink(),this.sky.replay(),root.focus())); btn("maximize", "Full screen (F)", () => this.full()); btn("sliders-horizontal", "Customize", () => this.panel.toggle(!this.panel.isShown()));
    try { this.sky = new Sky(this.cv, this.readVault(), { set, still: calm.matches, keep: this.plugin.keep }); }
    catch (e) { console.error("Astra Sky", e); root.empty(); root.createDiv({ cls: "astra-error", text: "Astra Sky could not start: " + e.message }); return; }
    const turn = () => { if (this.sky) this.sky.o.still = calm.matches; }; calm.addEventListener("change", turn); this.unCalm = () => calm.removeEventListener("change", turn);
    this.fillPanel(); this.controls(root, win); this.navigationUI(root,btn);
    const sign = (s) => s.links.reduce((h, [a, b]) => (Math.imul(h, 31) + a * 7919 + b) | 0, s.links.length) + "|" + s.notes.map((n) => n.path).join("|"); let was = sign(this.sky.sky);
    const fresh = () => { if (!this.sky) return; if (this.sky.focus >= 0 || this.sky.mode) { again(); return; } const s = this.readVault(), now = sign(s); if (now !== was) { was = now; this.sky.setSky(s); } }, again = debounce(fresh, 4000, true);
    this.registerEvent(this.app.metadataCache.on("resolved", () => (this.loading ? fresh() : again()))); for (const ev of ["create", "delete", "rename"]) this.registerEvent(this.app.vault.on(ev, again));
    let last = 0; const loop = (now) => { this.raf = win.requestAnimationFrame(loop); if (this.recording||!this.cv.clientWidth) { last = 0; return; } const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now; this.sky.step(dt); this.sky.draw(); this.overlay();this.updateNavigation(); };
    if (!this.plugin.manual) this.raf = win.requestAnimationFrame(loop); this.win = win; root.focus({ preventScroll: true });
  }
  async onClose() { this.cancelRecord=true; if (this.win) this.win.cancelAnimationFrame(this.raf); if (this.unCalm) this.unCalm(); if (this.sky) this.sky.destroy(); this.sky = null; }

  full() { const d = this.contentEl.ownerDocument; if (d.fullscreenElement) d.exitFullscreen(); else this.contentEl.requestFullscreen().catch(() => {}); }

  overlay() {
    const k = this.sky, S = k.sky, f = k.focus >= 0 && k.foc > 0.35, root = this.contentEl, set = this.plugin.settings, state = k.focus >= 0 ? "g" + k.focus : k.mode ? "big" : "sky"; root.toggleClass("in-star", k.focus >= 0); root.toggleClass("in-big", !!k.mode);
    if (state !== this.state) { this.state = state; if (k.focus >= 0) { const b = S.groups[k.focus]; this.head.empty(); this.head.createDiv({ cls: "astra-name", text: b.name }); this.head.createDiv({ cls: "astra-sub", text: b.sub }); }
      if (this.hint) this.hint.remove(); this.hint = root.createDiv({ cls: "astra-hint", text: k.focus >= 0 ? "Click a note to open it. Esc to go back." : k.mode ? "Scroll to zoom in, click a star to open its note. Esc to go back." : "Drag to turn the planet, scroll to zoom. Click any star, front or back, to open its note. Click the logo to go inside." }); }
    // names. None may cover another name or a star that is lit up: first what you point at, then what it links to, then the rest
    const W = k.w, H = k.h, want = [], lit = k.key && k.note >= 0 ? k.linked.filter((l) => k.wave > l.arr && k.na[l.id] > 0.2).map((l) => l.id).sort((a, b) => S.deg[b] - S.deg[a]).slice(0, 40) : [];
    const used = [[W - 200, 0, 200, 48], ...lit.map((id) => [k.sx[id] - k.nr[id], k.sy[id] - k.nr[id], k.nr[id] * 2, k.nr[id] * 2]), ...(lit.length ? k.live.filter((L) => L.show > 0.25 && L.px > 8).map((L) => [L.sx - L.px * 0.75, L.sy - L.px * 0.75, L.px * 1.5, L.px * 1.5]) : [])], hits = (x, y, w, h) => used.some((u) => x < u[0] + u[2] && x + w > u[0] && y < u[1] + u[3] && y + h > u[1]);
    const spot = (o, w, h, low) => { for (const s of o.sides) { const x = s === "r" ? o.x + o.r : s === "l" ? o.x - o.r - w : o.x - w / 2, y = s === "b" ? o.y + o.r : s === "t" ? o.y - o.r - h : o.y - h / 2; if (x >= 4 && x + w <= W - 4 && y >= (k.focus >= 0 ? 60 : 6) && y + h <= H - low && (o.any || !hits(x, y, w, h)) && !(o.among && o.among.some((j) => j !== o.id && Math.abs(k.sx[j] - x - w / 2) < w / 2 + k.nr[j] * 0.85 && Math.abs(k.sy[j] - y - h / 2) < h / 2 + k.nr[j] * 0.85))) return [x, y]; } return null; };
    const title = (id) => { const g = f ? S.groups[k.focus] : null, t = S.notes[id].name; return g && g.cut && S.home[id] === k.focus && t !== g.name ? t.slice(g.cut) : t; }, star = (id, sides, extra) => want.push(Object.assign({ t: title(id), x: k.sx[id], y: k.sy[id], r: k.nr[id] * 1.12 + 4, sides }, extra));
    if (this.tip.hasClass("is-on") && (k.note >= 0 || k.hover >= 0)) { const n = k.note >= 0, L = n ? null : k.live[k.hover], [w, h] = this.tipBox, o = { x: n ? k.sx[k.note] : L.sx, y: n ? k.sy[k.note] : L.sy, r: (n ? k.nr[k.note] : L.px) * 1.1 + 8, sides: ["r", "l", "b", "t"] };
      const p = spot(o, w, h, 6) || spot(Object.assign({ any: true }, o), w, h, 6) || [clamp(o.x + o.r, 6, W - w - 6), clamp(o.y - h / 2, 6, H - h - 6)]; this.tip.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`; used.push([p[0], p[1], w, h]); }
    for (const id of lit) star(id, k.sx[id] >= k.sx[k.note] ? ["r", "b", "t", "l"] : ["l", "b", "t", "r"], { link: true });
    if (f && k.live[k.focus].near > 0.6) { const L = k.live[k.focus], ids = S.groups[k.focus].ids; ids.forEach((id, i) => { if (id === k.note || i > 12 || lit.includes(id)) return; const dx = k.sx[id] - L.sx, dy = k.sy[id] - L.sy; if (!i) { if (S.notes[id].name !== S.groups[k.focus].name) star(id, ["b", "r", "l", "t"], { id, among: ids }); } else star(id, Math.abs(dx) > Math.hypot(dx, dy) * 0.42 ? [dx > 0 ? "r" : "l"] : [dy > 0 ? "b" : "t"]); }); }
    else if (k.mode && k.M > 0.95) { const ids = []; for (let i = 0; i < S.notes.length; i++) if (k.nr[i] > 34 && k.sx[i] > 0 && k.sx[i] < W && k.sy[i] > 0 && k.sy[i] < H && i !== k.note) ids.push(i); const mid = (i) => Math.hypot(k.sx[i] - W / 2, k.sy[i] - H / 2); ids.sort((a, b) => mid(a) - mid(b)).slice(0, 40).forEach((id) => star(id, ["b"], { r: k.nr[id] * 0.46, room: k.nr[id] * 1.9 })); }
    else if (set.names && k.focus < 0 && k.I > 0.9 && !k.mode) k.live.map((L, i) => [L, i]).filter(([L]) => L.a > 0.45).sort((a, b) => b[0].px - a[0].px).forEach(([L, i]) => want.push({ t: S.groups[i].name, x: L.sx, y: L.sy, r: L.px * 1.12 + 4, sides: ["b"] }));
    let n = 0, links = 0, shown = 0; const wide = (t) => t.length * 6.6 + 8, short = (t, c) => (t.length > c ? t.slice(0, c - 1).trimEnd() + "…" : t);
    for (const o of want) {
      if (n >= 40) break; if (o.link && ++links > 60) continue; let p = null, text = ""; for (const c of o.room ? [Math.floor((o.room - 8) / 6.6)] : [46, 24]) { text = short(o.t, c); if (text.length < 6 && text !== o.t) break; p = spot(o, wide(text), 17, 30); if (p || o.t.length <= c) break; } if (!p) continue; used.push(o.link ? [p[0] - 8, p[1] - 9, wide(text) + 16, 35] : [p[0], p[1] - 1, wide(text), 19]); if (o.link && ++shown > 13) links = 99;
      const e = this.tags.children[n] || this.tags.createDiv(); n++; if (e.textContent !== text) e.textContent = text; e.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`; e.style.width = wide(text) + "px"; e.style.textAlign = p[0] > o.x ? "left" : p[0] + wide(text) < o.x ? "right" : "center"; e.className = o.link ? "is-link" : ""; e.style.display = "";
    }
    for (let i = n; i < this.tags.children.length; i++) this.tags.children[i].style.display = "none";
  }
  over(x, y) {
    const k = this.sky, S = k.sky; if(k.tour!=null||k.flight){k.note=k.hover=-1;this.tip.removeClass("is-on");return;} let a = "", b = ""; k.note = k.pickNote(x, y); k.hover = k.note < 0 ? k.pickBunch(x, y) : -1; if (k.focus >= 0 && k.hover === k.focus) k.hover = -1;
    if (k.note >= 0) { a = S.notes[k.note].name; b = S.notes[k.note].path.split("/").slice(-2, -1)[0] || ""; if (!S.deg[k.note]) b = b ? b + ", no links yet" : "No links yet"; } else if (k.hover >= 0) { a = S.groups[k.hover].name; b = S.groups[k.hover].sub; }
    this.cv.toggleClass("can-click", !!a || (k.focus < 0 && !k.mode && k.onLogo(x, y))); this.tip.toggleClass("is-on", !!a); if (a && this.tipFor !== a + b) { this.tipFor = a + b; this.tip.empty(); this.tip.createDiv({ text: a }); if (b) this.tip.createDiv({ cls: "astra-sub", text: b }); this.tipBox = [this.tip.offsetWidth, this.tip.offsetHeight]; }
  }
  clickAt(x, y, e) {
    const k = this.sky; this.over(x, y);
    if(k.note>=0 && (e.shiftKey||k.anchor>=0||this.selecting)){if(k.anchor<0||e.shiftKey)this.follow(k.note);else if(k.note!==k.anchor)this.goLink(k.note);return;}
    if (k.note >= 0) { const f = this.files[k.note]; if (f) this.app.workspace.getLeaf("tab").openFile(f); return; }
    if(k.anchor>=0){this.clearLink();return;}if (k.hover >= 0) k.fly(k.hover); else if (k.focus < 0 && !k.mode && k.onLogo(x, y)) { this.core(); return; } else if (k.focus >= 0 && k.pickBunch(x, y) !== k.focus) k.unfocus(); this.tip.removeClass("is-on");
  }
  async recordTour(){
    if(this.recording||!this.sky)return;
    const {Notice}=require("obsidian"), k=this.sky, root=this.navRoot, cv=this.cv, win=this.win;
    const old=[cv.style.cssText,k.o.still,k.o.keep,k.slow];
    this.recording=true;this.cancelRecord=false;
    const pause=ms=>new Promise(ok=>win.setTimeout(ok,ms));
    let encoder,error,stream;
    try{
      this.clearLink();this.panel.hide();root.focus();root.addClass("is-recording");
      const scale=Math.min(root.clientWidth/1920,root.clientHeight/1080);
      Object.assign(cv.style,{width:"1920px",height:"1080px",maxWidth:"none",maxHeight:"none",left:"50%",top:"50%",transform:"translate(-50%,-50%) scale("+scale+")"});
      k.o.still=false;k.o.keep=true;k.slow=false;k.tourStart();
      const canvas=cv.ownerDocument.createElement("canvas");canvas.width=1920;canvas.height=1080;
      const ctx=canvas.getContext("2d",{alpha:false});
      ctx.imageSmoothingQuality="high";
      const capture=dt=>{k.step(dt);k.draw();ctx.drawImage(cv,0,0,1920,1080)};
      let result;
      const config={codec:"vp8",width:1920,height:1080,bitrate:36000000,framerate:60,latencyMode:"realtime",hardwareAcceleration:"prefer-software"};
      if(win.VideoEncoder&&win.VideoFrame&&(await win.VideoEncoder.isConfigSupported(config)).supported){
        const blocks=[],B=(...a)=>new Uint8Array(a);
        const be=(n,w=4)=>B(...Array.from({length:w},(_,i)=>Math.floor(n/256**(w-i-1))&255));
        const el=(id,...parts)=>{
          const data=new Blob(parts),n=data.size,w=n<127?1:n<16383?2:n<2097151?3:4;
          if(n>=268435455)throw Error("Recording too large");
          return new Blob([be(id,Math.ceil(Math.log2(id+1)/8)),be(2**(7*w)+n,w),data]);
        };
        encoder=new win.VideoEncoder({error:e=>{error=e},output:chunk=>{
          const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);
          blocks.push(el(0xa3,B(129),be(Math.round(chunk.timestamp/1000),2),B(chunk.type==="key"?128:0),data));
        }});
        encoder.configure(config);
        for(let i=0;i<900;i++){
          if(this.cancelRecord)return;
          if(error)throw error;
          capture(1/60);
          const t=Math.round(i*1e6/60),frame=new win.VideoFrame(canvas,{timestamp:t,duration:Math.round((i+1)*1e6/60)-t});
          try{encoder.encode(frame,{keyFrame:i%120===0})}finally{frame.close()}
          if(i%3===0)await pause(0);
          while(encoder.encodeQueueSize>5&&!error&&!this.cancelRecord)await pause(5);
        }
        await encoder.flush();
        if(error)throw error;
        if(blocks.length!==900)throw Error("Missing frames");
        const duration=new DataView(new ArrayBuffer(8));duration.setFloat64(0,15000);
        const header=el(0x1a45dfa3,el(0x4286,B(1)),el(0x42f7,B(1)),el(0x42f2,B(4)),el(0x42f3,B(8)),el(0x4282,"webm"),el(0x4287,B(2)),el(0x4285,B(2)));
        const info=el(0x1549a966,el(0x2ad7b1,be(1000000)),el(0x4d80,"Astra"),el(0x5741,"Astra"),el(0x4489,duration));
        const track=el(0x1654ae6b,el(0xae,el(0xd7,B(1)),el(0x73c5,B(1)),el(0x83,B(1)),el(0x86,"V_VP8"),el(0x23e383,be(16666667)),el(0xe0,el(0xb0,be(1920,2)),el(0xba,be(1080,2)))));
        result=new Blob([header,el(0x18538067,info,track,el(0x1f43b675,el(0xe7,B(0)),...blocks))]);
      }else{
        stream=canvas.captureStream(60);
        const chunks=[],rec=new win.MediaRecorder(stream,{mimeType:"video/webm;codecs=vp8",videoBitsPerSecond:36000000});
        rec.ondataavailable=e=>chunks.push(e.data);
        const done=new Promise((ok,fail)=>{rec.onstop=ok;rec.onerror=fail});
        capture(1/60);rec.start();
        const start=win.performance.now();let last=start;
        while(!this.cancelRecord&&last-start<15000){
          await pause(12);const t=win.performance.now();if(this.cancelRecord)break;
          capture((t-last)/1000);last=t;
        }
        rec.stop();await done;result=new Blob(chunks);
      }
      if(this.cancelRecord)return;
      const vault=this.app.vault,folder=vault.getAbstractFileByPath("attachments")?"attachments/":"";
      const path=folder+"Astra-Sky-Flight-"+Date.now()+".webm";
      await vault.createBinary(path,await result.arrayBuffer());new Notice("Recording saved to "+path,8000);
    }catch(e){new Notice("Astra recording failed — "+e.message,15000)}
    finally{
      if(encoder&&encoder.state!=="closed")encoder.close();
      if(stream)stream.getTracks().forEach(t=>t.stop());
      [cv.style.cssText,k.o.still,k.o.keep,k.slow]=old;
      root.removeClass("is-recording");this.recording=false;
      if(this.sky===k){k.leaveFlight();k.depth=0;k.zoom=1;k.setDepth()}
    }
  }

  navigationUI(root,btn){
    this.navRoot=root;
    btn("orbit","Enter or leave the core (C)",()=>this.core());
    btn("waypoints","Follow connections (L or Shift-click a note)",()=>this.linkMode());
    btn("clapperboard","Play the 15-second flight (V)",()=>{this.clearLink();this.sky.tourStart();root.focus()});
    if(this.app.vault.createBinary)btn("video","Record tour in Obsidian (R)",()=>this.recordTour());
    this.browse=root.createDiv("astra-links");this.browse.hide();
    this.marker=root.createDiv("astra-destination");this.marker.hide();
    this.pass=root.createEl("button",{cls:"astra-cross",text:"Cross to the far side"});
    this.pass.hide();this.pass.onclick=()=>{this.sky.travel(0,Math.PI);root.focus()};
    this.selecting=false;this.navData=this.sky.sky;this.inCore=this.inTour=null;
    this.registerDomEvent(root,"keydown",e=>{
      if(e.key==="Escape"&&this.browse.contains(e.target)){e.stopImmediatePropagation();e.preventDefault();this.clearLink();root.focus()}
    },true);
  }
  core(){
    const k=this.sky;
    this.panel.hide();this.tip.removeClass("is-on");
    k.travel((k.flight?k.flight.depth:k.depth)>.4?0:1);this.navRoot.focus();
  }
  clearLink(){
    const k=this.sky;this.selecting=false;k.anchor=k.target=-1;
    this.browse.hide();this.browse.empty();this.marker.hide();
    if(k.flight?.dest)k.travel(0);
  }
  linkMode(){
    const k=this.sky;
    if(this.selecting||k.anchor>=0){this.clearLink();this.navRoot.focus();return}
    this.panel.hide();k.leaveFlight();k.setMode(0);this.selecting=true;
    this.browse.show();this.browse.empty();
    this.browse.createDiv({cls:"astra-cap",text:"FOLLOW CONNECTIONS"});
    this.browse.createDiv({cls:"astra-title",text:"Pick a note star"});
    this.browse.createDiv({cls:"astra-sub",text:"Click a small star or search by name. Esc closes this panel."});
    this.choices(k.sky.notes.map((_,i)=>i),true);this.browse.querySelector("input").focus();
  }
  choices(ids,select){
    const S=this.sky.sky,box=this.browse;
    const find=box.createEl("input",{type:"search",placeholder:select?"Find a note":"Filter connections"});
    const list=box.createDiv("astra-results");
    const ordered=ids.slice().sort((a,b)=>S.notes[a].name.localeCompare(S.notes[b].name));
    const render=()=>{
      const q=find.value.trim().toLowerCase(),hits=q?ordered.filter(i=>S.notes[i].path.toLowerCase().includes(q)):ordered;
      list.empty();let index=0;
      const page=()=>{
        const end=Math.min(index+75,hits.length);
        while(index<end){
          const i=hits[index++],n=S.notes[i],row=list.createEl("button",{text:n.name,attr:{title:n.path}});
          row.dataset.noteIndex=String(i);
          row.onclick=()=>select?this.follow(i):this.goLink(i);
        }
        if(index<hits.length){const more=list.createEl("button",{text:"Show more…"});more.onclick=()=>{more.remove();page()}}
        if(!hits.length)list.createDiv({cls:"astra-sub",text:ids.length?"No matches":"No linked notes yet."});
      };
      page();list.scrollTop=0;
    };
    find.oninput=render;
    find.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();list.querySelector("button")?.click()}};
    render();
  }
  follow(i){
    const k=this.sky,S=k.sky;
    if(!S.notes[i])return;
    this.clearLink();this.panel.hide();this.tip.removeClass("is-on");k.leaveFlight();
    k.unfocus();k.setMode(0);k.anchor=i;k.target=-1;k.pinnedNeighbors=new Set(S.near[i]);
    k.hover=k.note=-1;
    if(k.depth>0||k.na[i]<.15||Math.abs(k.sx[i]-k.w/2)>k.w*.47||Math.abs(k.sy[i]-k.h/2)>k.h*.47)k.travel(0,0,i);
    this.browse.show();this.browse.empty();
    const box=this.browse,close=box.createEl("button",{text:"×",cls:"astra-close",attr:{"aria-label":"Close connections"}});
    close.onclick=()=>{this.clearLink();this.navRoot.focus()};
    const count=S.near[i].length;
    box.createDiv({cls:"astra-cap",text:count.toLocaleString("en-US")+(count===1?" CONNECTION":" CONNECTIONS")});
    box.createDiv({cls:"astra-title",text:S.notes[i].name});
    this.route=box.createDiv("astra-route");
    this.route.createDiv({cls:"astra-sub",text:"Choose a linked note to fly to it."});
    box.createEl("button",{text:"Open source note",cls:"astra-open"}).onclick=()=>this.openNote(i);
    this.choices(S.near[i],false);this.navRoot.focus();
  }
  openNote(i){const file=this.files[i];if(file)this.app.workspace.getLeaf("tab").openFile(file)}
  goLink(i){
    const k=this.sky;
    if(k.anchor<0||!k.pinnedNeighbors.has(i))return;
    k.target=i;k.hover=k.note=-1;this.tip.removeClass("is-on");k.travel(0,0,i);
    this.route.empty();
    this.route.createDiv({cls:"astra-cap",text:"DESTINATION"});
    this.route.createDiv({cls:"astra-title",text:k.sky.notes[i].name});
    const row=this.route.createDiv("astra-actions");
    row.createEl("button",{text:"Open note"}).onclick=()=>this.openNote(i);
    row.createEl("button",{text:"Follow from here"}).onclick=()=>this.follow(i);
    for(const el of this.browse.querySelectorAll("[data-note-index]"))el.classList.toggle("is-current",el.dataset.noteIndex===String(i));
    this.navRoot.focus();
  }
  updateNavigation(){
    const k=this.sky;
    if(this.navData!==k.sky){this.clearLink();this.navData=k.sky;this.coreCount=null} if(this.cv&&this.coreCount!==k.sky.notes.length){this.coreCount=k.sky.notes.length;this.cv.setAttribute("aria-label","Astra Sky, "+this.coreCount.toLocaleString("en-US")+" notes. C for the core, L for connections, V for a tour.");}
    const tour=k.tour!=null,inside=k.depth>.94&&!k.flight&&!tour;
    if(this.inTour!==tour){this.navRoot.toggleClass("is-touring",tour);this.inTour=tour}
    if(this.inCore!==inside){if(inside)this.pass.show();else this.pass.hide();this.inCore=inside}
    if(k.mode&&(k.anchor>=0||this.selecting))this.clearLink();
    const id=k.target>=0?k.target:k.anchor;
    if(id>=0&&!tour&&k.na[id]>.15&&k.sx[id]>0&&k.sx[id]<k.w&&k.sy[id]>0&&k.sy[id]<k.h){
      const r=Math.max(12,k.nr[id]+6);this.marker.show();this.marker.style.width=this.marker.style.height=(2*r)+"px";
      this.marker.style.transform="translate("+(k.sx[id]-r)+"px,"+(k.sy[id]-r)+"px)";
    }else this.marker.hide();
  }

  controls(root, win) {
    const cv = this.cv, k = this.sky; let d = null; const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    this.registerDomEvent(cv, "pointerdown", (e) => { if (e.button) return; root.focus({ preventScroll: true }); d = { x: e.clientX, y: e.clientY, m: 0 }; k.held = true; k.fling = 0; try { cv.setPointerCapture(e.pointerId); } catch (_) {} });
    this.registerDomEvent(cv, "pointermove", (e) => { if (!d) return this.over(...pos(e)); const dx = e.clientX - d.x, dy = e.clientY - d.y; d.m += Math.abs(dx) + Math.abs(dy); d.x = e.clientX; d.y = e.clientY; if (d.m > 5) { this.tip.removeClass("is-on"); k.note = k.hover = -1; cv.addClass("is-held"); k.drag(dx, dy); } });
    const up = (e) => { const c = d && d.m <= 5; d = null; k.held = false; cv.removeClass("is-held"); if (c && e.type === "pointerup") this.clickAt(...pos(e), e); };
    this.registerDomEvent(cv, "pointerup", up); this.registerDomEvent(cv, "pointercancel", up); this.registerDomEvent(cv, "pointerleave", () => { this.tip.removeClass("is-on"); k.hover = k.note = -1; });
    this.registerDomEvent(cv, "wheel", (e) => { e.preventDefault(); k.wheel(e.deltaMode ? e.deltaY * 30 : e.deltaY, ...pos(e)); }, { passive: false });
    this.registerDomEvent(root, "keydown", (e) => { if (/INPUT|TEXTAREA|BUTTON|SELECT/.test(e.target.tagName) && e.key !== "Escape") return; if (e.ctrlKey || e.metaKey || e.altKey) return; const key = e.key.toLowerCase();
      if(this.recording){if(key==="escape")this.cancelRecord=true;return;} if(key==="r"&&this.app.vault.createBinary)this.recordTour();else if (key==="c") this.core();else if(key==="v"){this.clearLink();k.tourStart();}else if(key==="l"){if(k.note>=0)this.follow(k.note);else this.linkMode();}else if (key === "escape") { if(k.anchor>=0||this.selecting)this.clearLink();else if(k.depth>0||k.flight||k.tour!=null)k.travel(0);else if (this.panel.isShown()) this.panel.hide(); else if (k.focus >= 0) k.unfocus(); else k.setMode(0); } else if (key === "h") root.toggleClass("is-clean", !root.hasClass("is-clean")); else if (key === "f") this.full(); else if (key === " ") {this.clearLink();k.replay();} else if (key === "1") {this.clearLink();k.travel(0); } else if (key === "2") k.setMode(k.mode ? 0 : 1); else return; this.tip.removeClass("is-on"); e.preventDefault(); e.stopPropagation(); });
  }
  fillPanel() {
    const p = this.panel, s = this.plugin.settings; p.empty(); const save = () => this.plugin.saveSettings();
    const row = (label) => { const r = p.createEl("label", { cls: "astra-row" }); r.createSpan({ text: label }); return r; };
    const c = row("Colors").createDiv("astra-swatches"); for (const [id, q] of Object.entries(PALETTES)) { const b = c.createEl("button", { attr: { "aria-label": q.label, "aria-pressed": String(s.palette === id) } }); b.style.background = `linear-gradient(135deg, ${q.rim} 0 50%, ${q.stars[1]} 50%)`; b.onclick = (e) => { e.preventDefault(); s.palette = id; this.sky.setPalette(); save(); [...c.children].forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }; }
    const slide = (label, key, max) => { const i = row(label).createEl("input", { type: "range", attr: { min: key === "starSize" ? 0.5 : 0, max, step: 0.05 } }); i.value = String(s[key]); i.oninput = () => { s[key] = +i.value; save(); }; };
    slide("Glow", "glow", 2); slide("Star size", "starSize", 1.8); slide("Dust", "dust", 1.6); slide("Spin", "spin", 4); slide("See through", "glass", 1); slide("Space strands", "comets", 2);
    const tick = (label, key) => { const i = row(label).createEl("input", { type: "checkbox" }); i.checked = s[key]; i.onchange = () => { s[key] = i.checked; save(); }; }; tick("Group names", "names"); tick("Open when Obsidian starts", "openOnStart");
    p.createEl("button", { cls: "astra-reset", text: "Reset" }).onclick = () => { Object.assign(s, DEFAULTS); this.sky.setPalette(); save(); this.fillPanel(); };
  }
}

class AstraTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl).setName("Open Astra Sky").setDesc("Colors, glow, star size and the rest are under the sliders icon inside the view.").addButton((b) => b.setButtonText("Open").setCta().onClick(() => { this.app.setting.close(); this.plugin.open(); }));
    new Setting(this.containerEl).setName("Open when Obsidian starts").addToggle((t) => t.setValue(this.plugin.settings.openOnStart).onChange((v) => { this.plugin.settings.openOnStart = v; this.plugin.saveSettings(); }));
  }
}

module.exports = class AstraSky extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.registerView(VIEW, (leaf) => new AstraView(leaf, this));
    this.addRibbonIcon("sparkles", "Open Astra Sky", () => this.open());
    this.addCommand({ id: "open", name: "Open", callback: () => this.open() });
    const s = this.addStatusBarItem(); s.addClass("mod-clickable"); s.setAttribute("aria-label", "Open Astra Sky"); s.setAttribute("data-tooltip-position", "top"); setIcon(s.createSpan(), "sparkles"); this.registerDomEvent(s, "click", () => this.open());
    this.addSettingTab(new AstraTab(this.app, this));
    this.app.workspace.onLayoutReady(() => { if (this.settings.openOnStart) this.open(); });
  }
  onUserEnable() { this.open(); }
  async open() {
    const w = this.app.workspace;
    for (const old of w.getLeavesOfType(VIEW)) {      // a tab left over from before the plugin was reloaded is replaced
      if (old.loadIfDeferred) await old.loadIfDeferred();
      if (old.view instanceof AstraView && old.view.sky) { await w.revealLeaf(old); w.setActiveLeaf(old, { focus: true }); return; } old.detach();
    }
    const leaf = w.getLeaf("tab"); await leaf.setViewState({ type: VIEW, active: true }); await w.revealLeaf(leaf); w.setActiveLeaf(leaf, { focus: true });
  }
  saveSettings() { return this.saveData(this.settings); }
};
module.exports.parts = { coreMap, qmul, qturn, qnorm, qmat, buildSky, Sky, AstraView, DEFAULTS, RAYS, cut, bigSpots, insideSpots };

