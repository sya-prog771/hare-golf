// 全身の姿勢33点と人の輪郭、または顔の478点を写真から見つける。
//   BodyDetect.pose(canvas, onProgress) → { p:[[x,y,見え具合]…33], edge(点, 向き, 上限), score } か null
//   BodyDetect.face(canvas, onProgress) → [[x,y]…478] か null
//   BodyDetect.blob(canvas) → 写真の中央にある物（足・ひざなどの大写し）の輪郭 か null
{
const { crop, back, upright } = Engine, sig = x => 1 / (1 + Math.exp(-x));
let M, FD, FL;

async function body(src, roi) {
  const [v, pres, seg] = await M.run(crop(src, roi, M.size)), at = i => [...back(roi, v[i * 5] / 256, v[i * 5 + 1] / 256), sig(v[i * 5 + 3])];
  const p = Array.from({ length: 33 }, (_, i) => at(i)), c = at(33), e = at(34), rot = upright(c, e);
  return { p, score: pres[0], seg, roi, next: { x: c[0], y: c[1], size: Math.hypot(e[0] - c[0], e[1] - c[1]) * 2.5, rot } };
}
async function searchPose(src) {
  const W = src.width, H = src.height, m = Math.max(W, H); let top = null;
  for (const [x, y, s] of [[.5, .5, 1.05], [.5, .6, 1.4], [.5, .9, 2], [.5, .5, .75], [.5, .1, 1.8]]) {
    let h = await body(src, { x: W * x, y: H * y, size: m * s, rot: 0 });
    for (let i = 0; i < 3 && h.score > .2; i++) { const n = await body(src, h.next); if (n.score < h.score - .15) break; h = n; }
    if (!top || h.score > top.score) top = h; if (top.score > .95) break;
  }
  if (!top || top.score < .6) return null;
  const { roi, seg } = top, c = Math.cos(-roi.rot), s = Math.sin(-roi.rot);
  const inside = (x, y) => { const a = x - roi.x, b = y - roi.y, u = Math.round(((a * c - b * s) / roi.size + .5) * 256), v = Math.round(((a * s + b * c) / roi.size + .5) * 256); return u >= 0 && v >= 0 && u < 256 && v < 256 && x >= 0 && y >= 0 && x < W && y < H && seg[v * 256 + u] > 0; };
  return { p: top.p, score: top.score, inside, edge: tracer(inside, roi.size / 256) };
}
// 点から n の向きへ、輪郭までの距離。続きすぎるか、すぐ外なら null
const tracer = (inside, step) => (a, n, max) => { let out = 0; for (let t = 0; t <= max; t += step) { if (inside(a[0] + n[0] * t, a[1] + n[1] * t)) out = 0; else if (++out > 2) return t < step * 5 ? null : t - 3 * step; } return null; };

const FA = []; for (const [n, k] of [[16, 2], [8, 6]]) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let i = 0; i < k; i++) FA.push([(x + .5) / n, (y + .5) / n]);
async function searchFace(src) {
  const W = src.width, H = src.height, m = Math.max(W, H); let top = null;
  for (const [s, rot] of [[1, 0], [.6, 0], [1.6, 0], [1, .6], [1, -.6]]) {
    const box = { x: W / 2, y: H / 2, size: m * s, rot }, [r, q] = await FD.run(crop(src, box, 128)); let b = 0; for (let i = 1; i < q.length; i++) if (q[i] > q[b]) b = i;
    if (sig(q[b]) < .4) continue;
    const at = k => back(box, r[b * 16 + k] / 128 + FA[b][0], r[b * 16 + k + 1] / 128 + FA[b][1]), a = at(4), e = at(6), c = at(0), w = Math.max(r[b * 16 + 2], r[b * 16 + 3]) / 128 * box.size;
    let roi = { x: c[0], y: c[1], size: w * 1.5, rot: Math.atan2(e[1] - a[1], e[0] - a[0]) }, h = null;
    for (let i = 0; i < 3; i++) {
      const [v, ...o] = await FL.run(crop(src, roi, 256)), p = Array.from({ length: 478 }, (_, j) => back(roi, v[j * 3] / 256, v[j * 3 + 1] / 256)); h = { p, score: Math.max(...o.map(z => z[0])) };
      const xs = p.map(z => z[0]), ys = p.map(z => z[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      roi = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) * 1.5, rot: Math.atan2(p[263][1] - p[33][1], p[263][0] - p[33][0]) };
    }
    if (!top || h.score > top.score) top = h; if (top.score > .8) break;
  }
  return top && top.score > .5 ? top.p : null;
}

// 大写しの部位：中央の色と、写真のふちの色の違いから形を切り出す
function blob(src) {
  const k = Math.min(1, 220 / Math.max(src.width, src.height)), W = Math.round(src.width * k), H = Math.round(src.height * k), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data, at = i => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
  const fg = [], rim = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = (x / W - .5) / .13, v = (y / H - .5) / .22, i = y * W + x; if (u * u + v * v < 1) fg.push(at(i)); else if (Math.min(x, y, W - 1 - x, H - 1 - y) < 7) rim.push(at(i)); }
  const F = Colors.clusters(fg, 4), bg = rim.filter(c => Colors.fits(F, c) < -15); if (bg.length < rim.length * .12) return null;
  const B = Colors.clusters(bg, 8), raw = new Float32Array(W * H), mask = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) { const c = at(i); raw[i] = Math.max(-6, Math.min(6, Colors.fits(F, c) - Colors.fits(B, c) + 1)); }
  const ok = i => { const x = i % W, y = (i - x) / W; let s = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) s += raw[Math.max(0, Math.min(H - 1, y + b)) * W + Math.max(0, Math.min(W - 1, x + a))]; return s > 0; };
  const start = Math.round(H / 2) * W + Math.round(W / 2), todo = [start]; mask[start] = 1; let n = 0;
  while (todo.length) { const i = todo.pop(), x = i % W; n++; for (const j of [x && i - 1, x < W - 1 && i + 1, i - W, i + W]) if (j > 0 && j < W * H && !mask[j] && ok(j)) { mask[j] = 1; todo.push(j); } }
  if (n < W * H * .05 || n > W * H * .85) return null;
  const inside = (x, y) => { x = Math.round(x * k); y = Math.round(y * k); return x >= 0 && y >= 0 && x < W && y < H && !!mask[y * W + x]; }, pts = []; for (let i = 0; i < W * H; i++) if (mask[i]) pts.push([i % W / k, Math.floor(i / W) / k]);
  return { inside, edge: tracer(inside, .7 / k), pts, W: src.width, H: src.height };
}
const POSE = ['pose-landmark'], FACE = ['face-detector', 'face-landmark'];
window.BodyDetect = {
  async pose(src, progress) { [M] = await Engine.load(POSE, progress); return Engine.safely(POSE, () => searchPose(src)); },
  async face(src, progress) { [FD, FL] = await Engine.load(FACE, progress); return Engine.safely(FACE, () => searchFace(src)); },
  blob
};
}
