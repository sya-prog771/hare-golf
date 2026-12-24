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
  return { points: [...top.points, forearm(src, top.points)], hand: { categoryName: top.right > .5 ? 'Right' : 'Left', score: Math.max(top.right, 1 - top.right) } };
}

// 前腕の向き：手の甲の肌色に近い色が、手首の先のどちらへ続いているかを調べる
function forearm(src, p) {
  const g = src.getContext('2d', { willReadFrequently: true }), { data, width: W, height: H } = g.getImageData(0, 0, src.width, src.height);
  const px = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return null; const i = (y * W + x) * 4, s = data[i] + data[i + 1] + data[i + 2] + 1; return [data[i] / s, data[i + 1] / s, s / 765]; };
  const skin = [];
  for (const k of [5, 9, 13, 17]) for (let t = .15; t < .95; t += .05) { const q = px(p[0][0] + (p[k][0] - p[0][0]) * t, p[0][1] + (p[k][1] - p[0][1]) * t); if (q) skin.push(q); }
  const [ox, oy] = p[0], ax = ox - p[9][0], ay = oy - p[9][1], len = Math.hypot(ax, ay), base = Math.atan2(ay, ax), straight = [ox + ax * .4, oy + ay * .4];
  if (skin.length < 20) return straight;
  const med = [0, 1, 2].map(k => skin.map(q => q[k]).sort((a, b) => a - b)[skin.length >> 1]);
  const like = q => Math.exp(-(((q[0] - med[0]) / .045) ** 2 + ((q[1] - med[1]) / .03) ** 2 + ((q[2] - med[2]) / .3) ** 2) / 2);
  const deg = [], val = [];
  for (let a = -80; a <= 80; a += 4) {
    let s = 0, n = 0; const r = base + a * Math.PI / 180;
    for (let d = .28; d <= .62; d += .02) { const q = px(ox + Math.cos(r) * len * d, oy + Math.sin(r) * len * d); if (q) { s += like(q); n++; } }
    deg.push(a); val.push(n > 12 ? s / n : 0); // 手首の先がほとんど写っていない向きは使わない
  }
  const fair = deg.map((a, i) => Math.abs(a) <= 60 ? val[i] : 0), top = Math.max(...fair); if (top < .35) return straight;
  let lo = fair.indexOf(top), hi = lo; while (lo > 0 && val[lo - 1] > top * .55) lo--; while (hi < val.length - 1 && val[hi + 1] > top * .55) hi++;
  if (val.filter(v => v).length < 30 || deg[hi] - deg[lo] > 120) return straight; // 背景も肌に近い色で、見分けられない
  const r = base + Math.max(-45, Math.min(45, (deg[lo] + deg[hi]) / 2)) * Math.PI / 180;
  return [ox + Math.cos(r) * len * .4, oy + Math.sin(r) * len * .4];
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
