// 手の21個の関節を写真から見つける。計算はすべて端末の中（TensorFlow.js）で行う。
//   HandDetect.find(canvas, onProgress) → { points:[[x,y]…21], hand:{categoryName,score} } か null
{
const LIBS = ['tf-core', 'tf-backend-cpu', 'tf-backend-webgl'].map(n => `lib/${n}.min.js`);
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(Error('script ' + src)); document.head.append(s); });

let got = 0;
async function json(url, progress) {
  const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status);
  const rd = r.body.getReader(), dec = new TextDecoder(), out = [];
  for (;;) { const { done, value } = await rd.read(); if (done) break; out.push(dec.decode(value, { stream: true })); got += value.length; progress?.(got); }
  return JSON.parse(out.join(''));
}
// float16 → float32
function weights(b64) {
  const s = atob(b64), n = s.length / 2, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const h = s.charCodeAt(2 * i) | s.charCodeAt(2 * i + 1) << 8, e = h >> 10 & 31, f = h & 1023;
    out[i] = (h & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + f / 1024) : f * 2 ** -24);
  }
  return out;
}
class Model {
  constructor(m) { this.m = m; this.w = weights(m.float16_base64); m.float16_base64 = null; this.size = m.input[1]; this.c = {}; }
  prepare() { // 使う計算方式ごとに重みを置き直す
    for (const t of Object.values(this.c)) t.dispose();
    this.c = {};
    for (const [id, [shape, at]] of Object.entries(this.m.consts)) this.c[id] = tf.tensor(this.w.subarray(at, at + shape.reduce((a, b) => a * b, 1)), shape, 'float32');
    // 深さ方向の畳み込みは重みの並びが違う
    for (const [k, i] of this.m.ops) if (k === 'DEPTHWISE_CONV_2D') { const t = this.c[i[1]]; if (t.shape[0] === 1) { this.c[i[1]] = tf.transpose(t, [1, 2, 3, 0]); t.dispose(); } }
  }
  async run(canvas) {
    const outs = tf.tidy(() => {
      const v = { ...this.c, [this.m.input[0]]: tf.expandDims(tf.div(tf.cast(tf.browser.fromPixels(canvas), 'float32'), 255)) };
      for (const [k, i, o, a] of this.m.ops) {
        const x = v[i[0]], y = v[i[1]]; let r;
        if (k === 'CONV_2D') r = tf.conv2d(x, tf.transpose(y, [1, 2, 3, 0]), a.stride, a.pad);
        else if (k === 'DEPTHWISE_CONV_2D') r = tf.depthwiseConv2d(x, y, a.stride, a.pad);
        else if (k === 'ADD') r = tf.add(x, y);
        else if (k === 'PRELU') r = tf.prelu(x, y);
        else if (k === 'MAX_POOL_2D') r = tf.maxPool(x, a.size, a.stride, a.pad);
        else if (k === 'PAD') r = tf.pad(x, a.arg);
        else if (k === 'RESIZE_BILINEAR') r = tf.image.resizeBilinear(x, a.arg, a.align, a.half);
        else if (k === 'CONCATENATION') r = tf.concat(i.map(q => v[q]), a.axis);
        else if (k === 'RESHAPE') r = tf.reshape(x, a.shape);
        else if (k === 'MEAN') r = tf.mean(x, a.arg, a.keep);
        else if (k === 'FULLY_CONNECTED') r = tf.matMul(tf.reshape(x, [-1, y.shape[1]]), y, false, true);
        else if (k === 'LOGISTIC') r = tf.sigmoid(x);
        else throw Error('op ' + k);
        if (i[2] !== undefined && /CONV|FULLY/.test(k)) r = tf.add(r, v[i[2]]);
        if (a.act) r = tf[a.act](r);
        v[o] = r;
      }
      return this.m.outputs.map(o => v[o]);
    });
    const d = await Promise.all(outs.map(t => t.data())); outs.forEach(t => t.dispose());
    if (!d.every(a => Number.isFinite(a[0]))) throw Error('NaN');
    return d;
  }
}

// 写真の一部を、回転した正方形の枠で切り出す
const work = document.createElement('canvas');
function crop(src, { x, y, size, rot }, n) {
  work.width = work.height = n; const g = work.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, n, n); g.imageSmoothingQuality = 'high';
  g.translate(n / 2, n / 2); g.scale(n / size, n / size); g.rotate(-rot); g.translate(-x, -y); g.drawImage(src, 0, 0);
  return work;
}
const back = ({ x, y, size, rot }, u, v) => { const a = (u - .5) * size, b = (v - .5) * size, c = Math.cos(rot), s = Math.sin(rot); return [x + a * c - b * s, y + a * s + b * c]; };
const upright = (a, b) => Math.atan2(b[0] - a[0], a[1] - b[1]); // a→b を真上に向ける角度

const anchors = [];
for (const [n, k] of [[24, 2], [12, 6]]) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let i = 0; i < k; i++) anchors.push([(x + .5) / n, (y + .5) / n]);

async function palm(src, rot) { // 手のひらのおおよその位置
  const box = { x: src.width / 2, y: src.height / 2, size: Math.max(src.width, src.height) * (rot % (Math.PI / 2) ? 1.25 : 1), rot };
  const [reg, raw] = await P.run(crop(src, box, P.size));
  let best = 0; for (let i = 1; i < raw.length; i++) if (raw[i] > raw[best]) best = i;
  const o = best * 18, [ax, ay] = anchors[best], N = P.size, score = 1 / (1 + Math.exp(-raw[best]));
  const at = k => back(box, reg[o + k] / N + ax, reg[o + k + 1] / N + ay);
  const c = at(0), w = Math.max(reg[o + 2], reg[o + 3]) / N * box.size, r = upright(at(4), at(8));
  return { score, roi: { x: c[0] + Math.sin(r) * w * .5, y: c[1] - Math.cos(r) * w * .5, size: w * 2.6, rot: r } };
}
async function joints(src, roi) {
  const [xyz, pres, right] = await L.run(crop(src, roi, L.size)), N = L.size;
  return { score: pres[0], right: right[0], points: Array.from({ length: 21 }, (_, i) => back(roi, xyz[i * 3] / N, xyz[i * 3 + 1] / N)) };
}
function around(p) { // 見つけた関節から枠を取り直す
  const m = [0, 1].map(k => (p[5][k] + 2 * p[9][k] + p[13][k]) / 4), rot = upright(p[0], m), c = Math.cos(rot), s = Math.sin(rot);
  const u = p.map(q => q[0] * c + q[1] * s), v = p.map(q => -q[0] * s + q[1] * c);
  const x0 = Math.min(...u), x1 = Math.max(...u), y0 = Math.min(...v), y1 = Math.max(...v), size = Math.max(x1 - x0, y1 - y0) * 1.5;
  const a = (x0 + x1) / 2, b = (y0 + y1) / 2 - size * .03;
  return { x: a * c - b * s, y: a * s + b * c, size, rot };
}
async function search(src) {
  let top = null;
  for (const rot of [0, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4, -Math.PI / 4]) {
    const q = await palm(src, rot);
    if (q.score < .3) continue;
    let h = await joints(src, q.roi);
    for (let i = 0; i < 2 && h.score > .3; i++) { const n = await joints(src, around(h.points)); if (n.score < h.score - .2) break; h = n; }
    if (!top || h.score > top.score) top = h;
    if (top.score > .9) break;
  }
  // 手のひらとして見つからなければ、写真の中央に大きく写っているとみなして直接あてはめる
  if (!top || top.score < .5) for (const k of [1, .75]) for (const rot of [0, .5, -.5, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    let h = await joints(src, { x: src.width / 2, y: src.height / 2, size: Math.max(src.width, src.height) * k, rot });
    for (let i = 0; i < 3 && h.score > .2; i++) { const n = await joints(src, around(h.points)); if (n.score < h.score - .2) break; h = n; }
    if (!top || h.score > top.score) top = h;
    if (top.score > .9) break;
  }
  if (!top || top.score < .5) return null;
  // 枠を少しずつ変えて何度も測り、中央の値をとる
  const seen = [top.points], b0 = around(top.points);
  for (const [k, r, x, y] of [[1, .12, 0, 0], [1, -.12, 0, 0], [1.12, 0, .03, 0], [.93, 0, -.03, 0], [1.05, .06, 0, .03], [1.05, -.06, 0, -.03]]) {
    const h = await joints(src, { x: b0.x + x * b0.size, y: b0.y + y * b0.size, size: b0.size * k, rot: b0.rot + r }); if (h.score > .5) seen.push(h.points);
  }
  const mid = top.points.map((_, i) => [0, 1].map(k => { const v = seen.map(p => p[i][k]).sort((a, b) => a - b), n = v.length; return (v[(n - 1) >> 1] + v[n >> 1]) / 2; }));
  return { ...refine(src, mid), hand: { categoryName: top.right > .5 ? 'Right' : 'Left', score: Math.max(top.right, 1 - top.right) } };
}

// ---- 輪郭合わせ ----
// 関節の近くの色と背景の色を写真ごとに学び、手の形を切り出す
function clusters(px, K = 5) {
  let c = Array.from({ length: K }, (_, i) => px[Math.floor((i + .5) * px.length / K)].slice()), g;
  for (let it = 0; it < 8; it++) {
    g = c.map(() => ({ n: 0, s: [0, 0, 0], q: [0, 0, 0] }));
    for (const p of px) { let b = 0, bd = 1e9; c.forEach((m, i) => { const d = (p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2 + (p[2] - m[2]) ** 2; if (d < bd) { bd = d; b = i; } }); const t = g[b]; t.n++; for (let k = 0; k < 3; k++) { t.s[k] += p[k]; t.q[k] += p[k] ** 2; } }
    c = c.map((m, i) => g[i].n ? g[i].s.map(v => v / g[i].n) : m);
  }
  return c.map((m, i) => { const v = m.map((x, k) => Math.max(18, g[i].n ? g[i].q[k] / g[i].n - x * x : 18)); return { m, v, w: Math.log((g[i].n + 1) / px.length) - .5 * v.reduce((a, x) => a + Math.log(x), 0) }; }).filter((_, i) => g[i].n > 5);
}
const fits = (gs, p) => { let b = -1e9; for (const { m, v, w } of gs) b = Math.max(b, w - .5 * ((p[0] - m[0]) ** 2 / v[0] + (p[1] - m[1]) ** 2 / v[1] + (p[2] - m[2]) ** 2 / v[2])); return b; };
const segDist = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); };
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [0, 9], [9, 10], [10, 11], [11, 12], [0, 13], [13, 14], [14, 15], [15, 16], [0, 17], [17, 18], [18, 19], [19, 20], [1, 5], [5, 9], [9, 13], [13, 17]];

function silhouette(src, p) { // 手の長さ（手首〜中指の付け根）が160pxになる大きさで調べる
  const L = Math.hypot(p[9][0] - p[0][0], p[9][1] - p[0][1]), k = Math.min(1, 160 / L), W = Math.round(src.width * k), H = Math.round(src.height * k), l = L * k;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data, q = p.map(a => [a[0] * k, a[1] * k]);
  const at = i => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]], ax = [(q[9][0] - q[0][0]) / l, (q[9][1] - q[0][1]) / l];
  const zone = new Uint8Array(W * H), fg = [], bg = []; // 1 手、2 背景、0 未定
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let m = 1e9, thin = 1e9; BONES.forEach(([a, b], i) => { const e = segDist(x, y, q[a], q[b]); m = Math.min(m, e); if (i > 0) thin = Math.min(thin, e); });
    const ahead = (x - q[0][0]) * ax[0] + (y - q[0][1]) * ax[1], i = y * W + x;
    if (thin < l * .045) { zone[i] = 1; if ((x + y) % 2) fg.push(at(i)); }
    else if (m > l * .32 && ahead > -l * .05) { zone[i] = 2; if (!(x % 3) && !(y % 3)) bg.push(at(i)); }
  }
  if (fg.length < 200 || bg.length < 200) return null;
  const F = clusters(fg), B = clusters(bg, 8), raw = new Float32Array(W * H), soft = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { const c = at(i); raw[i] = zone[i] === 1 ? 6 : Math.max(-6, Math.min(6, fits(F, c) - fits(B, c))); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (x + a >= 0 && x + a < W && y + b >= 0 && y + b < H) { s += raw[(y + b) * W + x + a]; n++; } soft[y * W + x] = s / n; }
  // 手らしさが strict を超える範囲の輪郭。背景に似た色があるときは厳しくして使う
  const cut = strict => {
  const mask = new Uint8Array(W * H), todo = []; for (let i = 0; i < W * H; i++) if (zone[i] === 1) { mask[i] = 1; todo.push(i); } // 手とつながった部分だけ残す
  while (todo.length) { const i = todo.pop(), x = i % W; for (const j of [x && i - 1, x < W - 1 && i + 1, i - W, i + W]) if (j > 0 && j < W * H && soft[j] > strict && !mask[j]) { mask[j] = 1; todo.push(j); } }
  // c から n の向きへ進み、輪郭までの距離（元の写真のpx）。写真の外や上限まで続けば null
  const edge = (c, n, max) => {
    for (let t = 0, out = 0; t <= max * k; t += .5) { const x = Math.round(c[0] * k + n[0] * t), y = Math.round(c[1] * k + n[1] * t); if (x < 0 || y < 0 || x >= W || y >= H) return null; if (mask[y * W + x]) out = 0; else if ((out += .5) >= 2) return (t - 1.5) / k; }
    return null;
  };
  return edge;
  };
  return [0, .7, 1.4, 2.2, 3].map(cut);
}

function refine(src, p) {
  const U = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; }, go = (a, n, d) => [a[0] + n[0] * d, a[1] + n[1] * d];
  const axis = U(p[0], p[9]), W = Math.hypot(p[17][0] - p[5][0], p[17][1] - p[5][1]), L = Math.hypot(p[9][0] - p[0][0], p[9][1] - p[0][1]);
  const sg = axis[0] * (p[17][1] - p[5][1]) - axis[1] * (p[17][0] - p[5][0]) >= 0 ? 1 : -1, ulnar = v => [-v[1] * sg, v[0] * sg], neg = v => [-v[0], -v[1]];
  const plain = () => { const n = ulnar(axis); return { points: [...p, go(p[0], axis, -.4 * L), go(p[0], n, -.5 * W), go(p[0], n, .5 * W)], girth: null }; };
  let sets = null; try { sets = silhouette(src, p); } catch (e) { console.warn(e); }
  if (!sets) return plain(); // 輪郭が取れなければ関節の位置だけで合わせる
  const s = { edge: sets[0] }, q = p.map(a => [...a]), clamp = (v, m) => Math.max(-m, Math.min(m, v)), girth = [];
  // 指：両側の輪郭の真ん中へ関節を寄せ、太さも測る
  for (let f = 0; f < 5; f++) {
    const j = f * 4 + 1, w = W * (f ? .27 : .32), sizes = [];
    const centre = (c, dir) => { const n = ulnar(dir), a = s.edge(c, n, w * 1.1), b = s.edge(c, neg(n), w * 1.1); if (a === null || b === null || a + b < w * .55 || a + b > w * 1.45) return null; sizes.push(a + b); return go(c, n, clamp((a - b) / 2, w * .3)); };
    for (const i of f ? [j + 1, j + 2] : [j + 2]) q[i] = centre(p[i], U(p[i - 1], p[i + 1])) ?? q[i];
    for (const t of [.35, .5, .65]) centre([0, 1].map(k => p[j + 1][k] + (p[j + 2][k] - p[j + 1][k]) * t), U(p[j + 1], p[j + 2]));
    const last = U(q[j + 2], p[j + 3]), pad = go(p[j + 3], last, -w * .25), mid = centre(pad, last) ?? pad, dir = U(q[j + 2], mid), end = s.edge(mid, dir, w * 1.4);
    q[j + 3] = go(mid, dir, end === null ? w * .25 : Math.max(w * .05, Math.min(w * .7, end - w * .22)));
    sizes.sort((a, b) => a - b); girth.push(sizes.length > 1 ? Math.max(.8, Math.min(1.3, sizes[sizes.length >> 1] / w)) : 1);
  }
  // 手のひらの両ふち：付け根の関節が輪郭に寄りすぎ・離れすぎなら直す
  const n9 = ulnar(axis);
  for (const [i, n] of [[17, n9], [5, neg(n9)]]) { const e = s.edge(p[i], n, W * .4); if (e !== null) q[i] = go(p[i], n, clamp(e - W * .18, W * .07)); }
  // 前腕：手首から先へ、両側の輪郭の真ん中をたどる
  const runs = []; // 厳しさごとの結果。長くたどれたものの中央の向きを使う
  const bend = u => Math.atan2(-axis[0] * u[1] + axis[1] * u[0], -axis[0] * u[0] - axis[1] * u[1]);
  for (const edge of sets) {
    let c = p[0], dir = neg(axis); const path = [];
    for (let d = .1; d <= .65; d += .06) {
      const x = go(c, dir, L * .06 * (path.length ? 1 : 1.7)), n = ulnar(neg(dir)), a = edge(x, n, W * 1.1), b = edge(x, neg(n), W * 1.1);
      if (a === null || b === null || a + b < W * .6 || a + b > W * 1.8) break;
      c = go(x, n, clamp((a - b) / 2, W * .16)); path.push(c);
      dir = U(path.length > 3 ? path[path.length - 4] : p[0], c);
    }
    if (path.length >= 2) runs.push({ n: path.length, a: bend(U(p[0], c)), edge });
  }
  const most = Math.max(...runs.map(x => x.n)), good = runs.filter(x => x.n >= most - 1).sort((a, b) => a.a - b.a), pick = good[good.length >> 1];
  const wristEdge = pick?.edge ?? sets[0], t = clamp(pick?.a ?? 0, .75), fore = go(p[0], [-axis[0] * Math.cos(t) + axis[1] * Math.sin(t), -axis[1] * Math.cos(t) - axis[0] * Math.sin(t)], .4 * L);
  // 手首の幅：手と前腕の中間の向きで測る
  const across = ulnar(U(fore, go(p[0], axis, .4 * L))); let r = wristEdge(p[0], neg(across), W * .95), u = wristEdge(p[0], across, W * .95);
  const sane = v => v !== null && v > W * .36 && v < W * .75 ? v : W * .5; r = sane(r); u = sane(u);
  return { points: [...q, fore, go(p[0], across, -r), go(p[0], across, u)], girth };
}

let P, L, ready;
async function use(name) { if (!await tf.setBackend(name)) throw Error(name); await tf.ready(); P.prepare(); L.prepare(); }
const boot = progress => ready ??= (async () => {
  got = 0;
  const [a, b] = await Promise.all([json('model/hand-detector.json', progress), json('model/hand-landmark.json', progress), (async () => { for (const s of LIBS) await script(s); })()]);
  P = new Model(a); L = new Model(b);
  try { await use('webgl'); } catch { await use('cpu'); }
})().catch(e => { ready = null; throw e; });

window.HandDetect = {
  async find(src, progress) {
    await boot(progress);
    progress?.(null); await new Promise(r => setTimeout(r, 30));
    try { return await search(src); }
    catch (e) { if (tf.getBackend() === 'cpu') throw e; console.warn(e); await use('cpu'); return search(src); } // 描画チップで計算できない端末
  }
};
}
