// 検出モデルを動かす土台。計算はすべて端末の中（TensorFlow.js）で行う。
//   Engine.load(['hand-detector', …], onProgress) → Model の配列。Engine.safely(仕事) は、描画チップで計算できない端末なら普通の計算に切り替えてやり直す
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
  async run(canvas, spot) { // spot: 切り出したい物の位置（0〜1）。4枚目の入力として渡す
    const outs = tf.tidy(() => {
      const v = { ...this.c, [this.m.input[0]]: tf.expandDims(this.m.low < 0 ? tf.sub(tf.div(tf.cast(tf.browser.fromPixels(canvas), 'float32'), 127.5), 1) : tf.div(tf.cast(tf.browser.fromPixels(canvas), 'float32'), 255)) };
      if (spot) { const n = canvas.width, h = new Float32Array(n * n); for (const [x, y] of spot) for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) if (i * i + j * j < 64) h[(Math.round(y * n) + j) * n + Math.round(x * n) + i] = 1; const q = this.m.input[0]; v[q] = tf.concat([v[q], tf.tensor(h, [1, n, n, 1])], 3); }
      const last = this.last ??= (() => { const l = {}; this.m.ops.forEach(([, i], n) => i.forEach(q => { l[q] = n; })); return l; })(); // もう使わない途中の結果はすぐ捨てる
      this.m.ops.forEach(([k, i, o, a], n) => { v[o] = tf.tidy(() => {
        const x = v[i[0]], y = v[i[1]]; let r;
        if (k === 'CONV_2D') r = tf.conv2d(x, tf.transpose(y, [1, 2, 3, 0]), a.stride, a.pad);
        else if (k === 'DEPTHWISE_CONV_2D') r = tf.depthwiseConv2d(x, y, a.stride, a.pad);
        else if (k === 'ADD') r = tf.add(x, y);
        else if (k === 'MUL') r = tf.mul(x, y);
        else if (k === 'PRELU') r = tf.prelu(x, y);
        else if (k === 'MAX_POOL_2D') r = tf.maxPool(x, a.size, a.stride, a.pad);
        else if (k === 'PAD') r = tf.pad(x, a.arg);
        else if (k === 'RESIZE_BILINEAR') r = tf.image.resizeBilinear(x, a.arg, a.align, a.half);
        else if (k === 'CONCATENATION') r = tf.concat(i.map(q => v[q]), a.axis);
        else if (k === 'RESHAPE') r = tf.reshape(x, a.shape);
        else if (k === 'MEAN') r = tf.mean(x, a.arg, a.keep);
        else if (k === 'FULLY_CONNECTED') r = tf.matMul(tf.reshape(x, [-1, y.shape[1]]), y, false, true);
        else if (k === 'LOGISTIC') r = tf.sigmoid(x);
        else if (k === 'RELU') r = tf.relu(x);
        else if (k === 'DEPTH_TO_SPACE') r = tf.depthToSpace(x, a.block);
        else throw Error('op ' + k);
        if (i[2] >= 0 && /CONV|FULLY/.test(k)) r = tf.add(r, v[i[2]]);
        if (a.act) r = tf[a.act](r);
        return r; });
        for (const q of new Set(i)) if (q >= 0 && last[q] === n && !this.c[q] && !this.m.outputs.includes(q)) { v[q]?.dispose(); delete v[q]; }
      });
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


const models = {}; let libs;
async function use(name) { if (!await tf.setBackend(name)) throw Error(name); await tf.ready(); }
window.Engine = {
  crop, back, upright,
  async load(names, progress) {
    got = 0;
    const lib = libs ??= (async () => { for (const s of LIBS) await script(s); try { await use('webgl'); } catch { await use('cpu'); } })().catch(e => { libs = null; throw e; });
    const list = await Promise.all(names.map(n => models[n] ??= json(`model/${n}.json`, progress).then(m => new Model(m)).catch(e => { delete models[n]; throw e; })));
    await lib; for (const m of list) if (m.on !== tf.getBackend()) { m.on = tf.getBackend(); m.prepare(); }
    progress?.(null); await new Promise(r => setTimeout(r, 30)); return list;
  },
  async safely(names, work) {
    try { return await work(); }
    catch (e) { if (tf.getBackend() === 'cpu') throw e; console.warn(e); await use('cpu'); await this.load(names); return work(); }
  }
};
}
