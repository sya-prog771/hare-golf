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
  // 少しずらして見直し、位置が定まらない関節は見えていないものとして扱う（体でない物への誤認を防ぐ）
  const r0 = top.roi, again = await body(src, { ...r0, x: r0.x + r0.size * .05, y: r0.y - r0.size * .04, size: r0.size * 1.12 }); top.p.forEach((q, i) => { if (Math.hypot(q[0] - again.p[i][0], q[1] - again.p[i][1]) > r0.size * .045 || again.score < .5) q[2] *= .3; });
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
  // 似た色をまとめ、中央寄りに多い色を体、ふちに多い色を背景とみなす。肌らしい色は体に寄せる
  const N = W * H, lab = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const [r, q, b] = at(i), y = .3 * r + .59 * q + .11 * b; lab[i * 3] = y * .55; lab[i * 3 + 1] = (r - y) * 1.6; lab[i * 3 + 2] = (b - y) * 1.3; }
  const K = 14, near = i => { let m = 0, bd = 1e9; for (let c = 0; c < K; c++) { const e = (lab[i * 3] - cen[c][0]) ** 2 + (lab[i * 3 + 1] - cen[c][1]) ** 2 + (lab[i * 3 + 2] - cen[c][2]) ** 2; if (e < bd) { bd = e; m = c; } } return m; };
  const cen = Array.from({ length: K }, (_, c) => { const i = Math.floor((c + .5) / K * H) * W + Math.floor((c * .618 % 1) * W); return [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]; });
  for (let t = 0; t < 8; t++) { const s = cen.map(() => [0, 0, 0, 0]); for (let i = 0; i < N; i += 5) { const q = s[near(i)]; q[0] += lab[i * 3]; q[1] += lab[i * 3 + 1]; q[2] += lab[i * 3 + 2]; q[3]++; } s.forEach((q, c) => { if (q[3]) cen[c] = [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; }); }
  const mid = new Float32Array(K), rim = new Float32Array(K), who = new Uint8Array(N); let nm = 0, nr = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, c = who[i] = near(i), u = (x / W - .5) / .3, v = (y / H - .5) / .36, r = u * u + v * v; if (r < 1) { mid[c] += 1.2 - r; nm += 1.2 - r; } if (Math.min(x, y, W - 1 - x, H - 1 - y) < 7) { rim[c]++; nr++; } }
  const w = cen.map((c, k) => { const skin = c[1] > 12 && c[2] < -8 && c[1] < 110 ? 1.1 : 0; return Math.max(-3, Math.min(3, Math.log((mid[k] / nm + .004) / (rim[k] / nr + .004)))) + skin - .35; });
  const raw = Float32Array.from(who, c => w[c]), mask = new Uint8Array(N), seen = new Uint8Array(N);
  const ok = i => { const x = i % W, y = (i - x) / W; let s = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) s += raw[Math.max(0, Math.min(H - 1, y + b)) * W + Math.max(0, Math.min(W - 1, x + a))]; return s > 0; };
  let n = 0; for (let st = 0; st < N; st += 3) if (!seen[st] && ok(st)) { const got = [st]; seen[st] = 1; for (let h = 0; h < got.length; h++) { const i = got[h], x = i % W; for (const j of [x && i - 1, x < W - 1 && i + 1, i - W, i + W]) if (j > 0 && j < N && !seen[j] && ok(j)) { seen[j] = 1; got.push(j); } } if (got.length > n) { n = got.length; mask.fill(0); for (const i of got) mask[i] = 1; } }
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
