// リアル表示：図形1つずつに厚みを計算し、光・影・質感を付けた絵（スプライト）を作る
//   RealView.build(shapes, skin, box, mm) → 絵の一覧。RealView.compose(絵, 表示中の層, 選択) → 1枚のcanvas
{
// ---- 模様のもと（なめらかな乱数） ----
const R = new Float32Array(65536); { let s = 7; for (let i = 0; i < R.length; i++) { s = (s * 16807) % 2147483647; R[i] = s / 2147483647; } }
const h2 = (x, y) => R[(x * 73 + y * 1291) & 65535];
function noise(x, y) { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const a = h2(i, j), b = h2(i + 1, j), c = h2(i, j + 1), d = h2(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
const fbm = (x, y) => noise(x, y) * .55 + noise(x * 2.1 + 9, y * 2.1) * .3 + noise(x * 4.3, y * 4.3 + 5) * .15;
const step = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

// ふちからの距離（正確なユークリッド距離）
function distance(inside, w, h) {
  const INF = 1e9, g = new Float32Array(w * h), n = Math.max(w, h), f = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1);
  const pass = (len, get, set) => {
    for (let i = 0; i < len; i++) f[i] = get(i);
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) { let s; do { const r = v[k]; s = (f[q] + q * q - f[r] - r * r) / (2 * q - 2 * r); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
    k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; set(q, (q - v[k]) ** 2 + f[v[k]]); }
  };
  for (let i = 0; i < w * h; i++) g[i] = inside[i] ? 1e6 : 0;
  for (let x = 0; x < w; x++) pass(h, y => g[y * w + x], (y, d) => g[y * w + x] = d);
  for (let y = 0; y < h; y++) pass(w, x => g[y * w + x], (x, d) => g[y * w + x] = d);
  for (let i = 0; i < w * h; i++) g[i] = Math.sqrt(g[i]);
  return g;
}
function blur(a, w, h, r) { // 箱ぼかし2回
  if (r < 1) return a; let s = a, t = new Float32Array(w * h); const k = 2 * r + 1;
  for (let it = 0; it < 2; it++) {
    for (let y = 0; y < h; y++) { let c = 0; const o = y * w; for (let x = -r; x < w; x++) { if (x + r < w) c += s[o + x + r]; if (x - r - 1 >= 0) c -= s[o + x - r - 1]; if (x >= 0) t[o + x] = c / k; } }
    const u = new Float32Array(w * h);
    for (let x = 0; x < w; x++) { let c = 0; for (let y = -r; y < h; y++) { if (y + r < h) c += t[(y + r) * w + x]; if (y - r - 1 >= 0) c -= t[(y - r - 1) * w + x]; if (y >= 0) u[y * w + x] = c / k; } }
    s = u;
  }
  return s;
}
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const ctx = c => c.getContext('2d', { willReadFrequently: true });

// ---- 組織ごとの見た目 ----  thick 厚み、round 丸みの幅(mm)、gloss つや
const LOOK = {
  bone: { thick: .85, round: 5, gloss: .14, sharp: 10, shade: .55 }, muscle: { thick: .5, round: 5, gloss: .2, sharp: 14, shade: .5 }, organ: { thick: .5, round: 6, gloss: .32, sharp: 20, shade: .5, wide: 1 },
  tendon: { thick: .42, round: 1.1, gloss: .2, sharp: 12, shade: .5, wide: 1.4 }, ligament: { thick: .32, round: 1.4, gloss: .12, sharp: 12, shade: .4, wide: 1.25 }, vein: { thick: .7, round: 1.4, gloss: .26, sharp: 18, shade: .5, wide: 1.05 }, artery: { thick: .85, round: 1.4, gloss: .3, sharp: 18, shade: .55, wide: 1.1 }, nerve: { thick: .6, round: .9, gloss: .2, sharp: 14, shade: .5, wide: 1.15 }
};
const o0 = c => c[0] / 255 * 2 - .9;
// 内臓ごとの色（暗い所, 明るい所）
const ORGAN = { lung: [[176, 104, 104], [236, 176, 168]], heart: [[118, 30, 28], [196, 76, 60]], liver: [[92, 34, 28], [150, 70, 54]], stomach: [[178, 98, 84], [232, 164, 142]], gut: [[182, 104, 88], [238, 172, 148]], colon: [[164, 104, 78], [222, 168, 130]], kidney: [[112, 36, 34], [172, 74, 62]], gall: [[64, 88, 44], [122, 142, 74]], pancreas: [[190, 140, 88], [234, 196, 140]], bladder: [[196, 142, 112], [240, 200, 168]], gland: [[146, 70, 60], [204, 124, 102]], airway: [[176, 160, 146], [234, 224, 208]], eye: [[222, 216, 208], [252, 250, 244]], iris: [[30, 20, 16], [92, 62, 42]] };
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// x,y,d は mm。返り値は色と、表面のでこぼこ
function skinOf(layer, x, y, d, q) {
  if (layer === 'bone') {
    const n = fbm(x * .35, y * .35), pore = noise(x * 3.2, y * 3.2);
    let c = mixc([222, 200, 158], [243, 230, 200], n * 1.3 - .1); c = mixc(c, [176, 138, 98], step(.62, .95, fbm(x * .22 + 40, y * .22)) * .45);
    if (pore > .84) c = mixc(c, [150, 115, 80], (pore - .84) * 1.5);
    let cap = 0; if (q.ends) for (const [e, r] of q.ends) cap = Math.max(cap, 1 - step(r * .5, r * .95, Math.hypot(x - e[0], y - e[1]) + noise(x * .8, y * .8) * r * .12));
    return [mixc(c, [226, 234, 232], cap * .8), (pore - .5) * .05 * (1 - cap) + (n - .5) * .4, cap * .5];
  }
  if (layer === 'muscle') {
    const [a, u] = q.dir, along = (x - a[0]) * u[0] + (y - a[1]) * u[1], cross = -(x - a[0]) * u[1] + (y - a[1]) * u[0];
    const s = (q.penn ? Math.abs(cross) * .86 - along * .5 : cross) + (noise(x * .12, y * .12) - .5) * 1.3;
    const fine = noise(s * 3, along * .07 + 3), wide = noise(s * .9 + 20, along * .04), seam = q.penn ? Math.exp(-((cross / .55) ** 2)) : 0;
    let c = mixc([112, 26, 22], [188, 66, 52], fine * .55 + wide * .5); c = mixc(c, [214, 150, 130], step(.74, .95, noise(s * 2.1 + 7, along * .1)) * .5);
    c = mixc(c, [226, 206, 186], Math.max(seam * .6, step(.8, 1, Math.abs(along / q.len - .5) * 2) * .6)); // 両端は腱に移っていく
    return [c, (fine - .5) * .22 + (wide - .5) * .4, 0];
  }
  if (layer === 'nerve') { const s = noise(d * 7, (x + y) * .12), k = noise((x + y) * .5, (x - y) * .5); return [mixc([222, 176, 62], [255, 234, 150], s * .7 + k * .35), (s - .5) * .16, 0]; }
  if (layer === 'organ') { const n = fbm(x * .22, y * .22), v = noise(x * 1.4, y * 1.4); return [mixc(mixc([134, 62, 54], [206, 122, 104], n * 1.2 - .1), [226, 160, 140], v * .25), (n - .5) * .7, 0]; }
  if (ORGAN[layer]) { const [lo, hi] = ORGAN[layer], n = fbm(x * .22, y * .22), v = noise(x * 1.4, y * 1.4); return [mixc(mixc(lo, hi, n * 1.1 - .05), [240, 190, 170], v * (layer === 'iris' || layer === 'eye' ? 0 : .16)), (n - .5) * (layer === 'eye' || layer === 'iris' ? .05 : .55), 0]; }
  if (layer === 'vein') { const n = fbm(x * .5, y * .5), v = noise(x * 2.2, y * 2.2); return [mixc([44, 58, 104], [104, 122, 172], n * .9 + v * .25), (n - .5) * .4, 0]; }
  if (layer === 'artery') { const n = fbm(x * .5, y * .5), v = noise(d * 6, (x + y) * .2); return [mixc([146, 24, 22], [218, 74, 60], n * .7 + v * .35), (n - .5) * .25, 0]; }
  if (q.dir) d = 20 + Math.abs(400 - (x - q.dir[0][0]) * q.dir[1][1] + (y - q.dir[0][1]) * q.dir[1][0]) * .8; // 膜は決まった向きの線維
  const f = noise(d * 4 + noise(x * .15, y * .15) * 1.5, (x + y) * .05), g = noise(d * 9, (x - y) * .06);
  if (layer === 'tendon') return [mixc(mixc([198, 196, 188], [247, 244, 234], f * .7 + g * .4), [232, 204, 182], fbm(x * .2, y * .2) * .3), (f - .5) * .09 + (g - .5) * .05, 0];
  return [mixc([176, 146, 128], [234, 216, 196], f * .7 + g * .4), (f - .5) * .12 + (g - .5) * .06, 0];
}

// ---- 図形1つを描く ----
const LX = -.46, LY = -.58, LZ = .67, HX = LX / 1.827, HY = LY / 1.827, HZ = (LZ + 1) / 1.827; // 左上からの光
function paint(shape, layer, path, box, k, mm) {
  const L = LOOK[layer] ?? LOOK.organ, one = mm * k, pad = Math.ceil(one * 2.4), b = shape.box, x0 = Math.max(0, Math.floor((b[0] - box.x) * k) - pad), y0 = Math.max(0, Math.floor((b[1] - box.y) * k) - pad);
  const w = Math.min(Math.ceil(box.w * k), Math.ceil((b[2] - box.x) * k) + pad) - x0, h = Math.min(Math.ceil(box.h * k), Math.ceil((b[3] - box.y) * k) + pad) - y0;
  if (w < 3 || h < 3) return null;
  const c = canvas(w, h), g = ctx(c); g.setTransform(k, 0, 0, k, -box.x * k - x0, -box.y * k - y0); g.lineCap = g.lineJoin = 'round';
  if (shape.w) { g.lineWidth = shape.w * (L.wide ?? 1); g.stroke(path); } else g.fill(path);
  const img = g.getImageData(0, 0, w, h), px = img.data, inside = new Uint8Array(w * h), cover = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { cover[i] = px[i * 4 + 3] / 255; inside[i] = px[i * 4 + 3] > 127; }
  const d = blur(distance(inside, w, h), w, h, shape.w ? 1 : 0); let deep = 0; for (let i = 0; i < w * h; i++) if (d[i] > deep) deep = d[i];
  const round = Math.min(deep, shape.big && !shape.w ? Math.max(L.round * one, deep * .8) : L.round * one) * (shape.sheer ? .35 : 1), H = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const t = 1 - Math.min(1, d[i] / round); H[i] = Math.sqrt(1 - t * t) * round * L.thick * (shape.sheer ? .35 : 1); }
  const S = blur(H, w, h, Math.max(1, Math.round(shape.w ? one * .12 : one * .45)));
  const q = {}; const O = [box.x + x0 / k, box.y + y0 / k];
  if (shape.ends) q.ends = shape.ends.map(([p, r]) => [[p[0] / mm, p[1] / mm], r]);
  if (shape.axis) { const [a, e] = shape.axis, l = Math.hypot(e[0] - a[0], e[1] - a[1]); q.dir = [[a[0] / mm, a[1] / mm], [(e[0] - a[0]) / l, (e[1] - a[1]) / l]]; q.len = l / mm; q.penn = shape.penn; }
  const bump = new Float32Array(w * h), col = new Array(w * h), wet = new Float32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (cover[i]) { const r = skinOf(layer, (O[0] + x / k) / mm, (O[1] + y / k) / mm, d[i] / one, q); col[i] = r[0]; bump[i] = S[i] + r[1] * one * .8 * Math.min(1, d[i] / one); wet[i] = r[2]; }
  // 腱や靱帯の端は、骨や隣の組織へ溶け込ませる（神経は先だけ）
  const keep = new Float32Array(w * h).fill(1);
  if (shape.w) {
    const v = shape.d.match(/-?[\d.]+/g).map(Number), half = shape.w * (L.wide ?? 1) / 2 * k, soft = layer === 'nerve' || layer === 'vein' || layer === 'artery', far = one * (soft ? 3 : layer === 'tendon' ? 3.4 : 2.2);
    const tips = [[v.at(-2), v.at(-1), v.at(-4), v.at(-3)]]; if (!soft) tips.push(v.slice(0, 4)); // 端の点と、その手前の点
    for (const [a, b, a2, b2] of tips) {
      const X = (a - box.x) * k - x0, Y = (b - box.y) * k - y0, l = Math.hypot(a2 - a, b2 - b) || 1, ux = (a2 - a) / l, uy = (b2 - b) / l, r = far + half * 2 + one;
      for (let y = Math.max(0, Math.floor(Y - r)); y < Math.min(h, Y + r); y++) for (let x = Math.max(0, Math.floor(X - r)); x < Math.min(w, X + r); x++) {
        const t = (x - X) * ux + (y - Y) * uy, c = Math.abs((y - Y) * ux - (x - X) * uy); if (c > half * 1.6 + one || t > far) continue;
        const i = y * w + x; keep[i] = Math.min(keep[i], step(-half * .6, far, t + (noise(c / one * 4, 7) - .5) * far * .5));
      }
    }
    for (let i = 0; i < w * h; i++) cover[i] *= keep[i];
  }
  const solid = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) solid[i] = cover[i] > .02;
  const drop = blur(cover, w, h, Math.max(1, Math.round(one * .55))), sx = Math.round(one * .5), sy = Math.round(one * .7);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const j = i * 4, a = cover[i], sh = shape.sheer ? .12 : L.shade, s = x >= sx && y >= sy ? drop[i - sx - sy * w] * sh * keep[i] : 0; // 下の組織に落ちる影
    if (!a) { px[j] = 24; px[j + 1] = 6; px[j + 2] = 4; px[j + 3] = s * 255; continue; }
    const at = (e, z) => solid[e] ? bump[e] : z, m = bump[i], gx = (at(x < w - 1 ? i + 1 : i, m) - at(x ? i - 1 : i, m)) / 2, gy = (at(y < h - 1 ? i + w : i, m) - at(y ? i - w : i, m)) / 2;
    const n = 1 / Math.sqrt(gx * gx + gy * gy + 1), nx = -gx * n, ny = -gy * n;
    const dif = Math.max(0, nx * LX + ny * LY + n * LZ), sp = Math.max(0, nx * HX + ny * HY + n * HZ) ** (L.sharp * (1 + wet[i])) * (L.gloss + wet[i] * .3);
    const rim = .62 + .38 * Math.min(1, d[i] / (one * (layer === 'bone' || layer === 'muscle' ? 1.5 : .5))), lum = (.34 + .92 * dif) * rim, o = col[i];
    const v = a * (shape.sheer ? shape.sheer === 2 ? .5 : .5 + .25 * (o0(col[i]) - .8) : 1), out = v + s * (1 - v);
    for (let t = 0; t < 3; t++) px[j + t] = (Math.min(255, o[t] * lum + 255 * sp) * v + [24, 6, 4][t] * s * (1 - v)) / out;
    px[j + 3] = out * 255;
  }
  g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(img, 0, 0);
  return { c, x: x0, y: y0 };
}

// ---- 皮膚を開いた窓 ----
function opening(skin, box, k, mm) {
  const w = Math.ceil(box.w * k), h = Math.ceil(box.h * k), one = mm * k, c = canvas(w, h), g = ctx(c);
  g.setTransform(k, 0, 0, k, -box.x * k, -box.y * k); for (const p of skin.paths) g.fill(new Path2D(p));
  const img = g.getImageData(0, 0, w, h), px = img.data, inside = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) inside[i] = px[i * 4 + 3] > 127;
  const d = distance(inside, w, h), hole = canvas(w, h), hg = ctx(hole), him = hg.createImageData(w, h), fades = skin.fades ?? [skin.fade];
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const X = box.x + x / k, Y = box.y + y / k, mx = X / mm, my = Y / mm, e = d[i] / one - 1.3 - fbm(mx * .3, my * .3) * 1.1, j = i * 4;
    let far = -9; for (const [fa, fb] of fades) far = Math.max(far, ((X - fa[0]) * (fb[0] - fa[0]) + (Y - fa[1]) * (fb[1] - fa[1])) / ((fb[0] - fa[0]) ** 2 + (fb[1] - fa[1]) ** 2)); far += (fbm(mx * .25, my * .25) - .5) * .3;
    const open = 1 - step(.35, .85, far), a = step(0, .7, e) * open;
    // 奥の組織（筋膜と脂肪）。ふちは皮下脂肪の黄色みを帯び、段差の影が落ちる
    const n = fbm(mx * .32, my * .32), fat = noise(mx * 1.5, my * 1.5), web = noise(mx * .5 + my * 1.7, my * .35 - mx * .1);
    let o = mixc([92, 34, 30], [150, 74, 60], n * .8 + web * .3); o = mixc(o, [206, 160, 104], step(.6, .9, fat * .6 + n * .5) * .35);
    const rim = 1 - step(.2, 1.7, e); o = mixc(o, [232, 190, 132], rim * .75);
    const dark = 1 - .42 * step(.4, 1.6, e) * (1 - step(1.6, 4.5, e)), lum = (.72 + .4 * fat * rim + .22 * web) * dark;
    for (let t = 0; t < 3; t++) px[j + t] = Math.min(255, o[t] * lum);
    px[j + 3] = 255 * a; him.data[j + 3] = 255 * step(.3, 1.2, e) * open;
  }
  g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(img, 0, 0); hg.putImageData(him, 0, 0);
  return { c, hole };
}

function bounds(d, w = 0) { const v = d.match(/-?[\d.]+/g).map(Number), xs = v.filter((_, i) => !(i % 2)), ys = v.filter((_, i) => i % 2); return [Math.min(...xs) - w / 2, Math.min(...ys) - w / 2, Math.max(...xs) + w / 2, Math.max(...ys) + w / 2]; }

window.RealView = {
  build(shapes, skin, mm) {
    const all = skin.paths.map(p => bounds(p)), x = Math.min(...all.map(b => b[0])), y = Math.min(...all.map(b => b[1])), box = { x, y, w: Math.max(...all.map(b => b[2])) - x, h: Math.max(...all.map(b => b[3])) - y };
    const k = Math.min(6 / mm, 1400 / Math.max(box.w, box.h)), base = opening(skin, box, k, mm);
    const items = shapes.map(s => ({ id: s.id, layer: s.layer, look: s.tone ?? s.layer, shapes: s.shapes, art: null }));
    return { box, k, mm, base, items };
  },
  // 表示する層の絵だけを作り、重ねて1枚にする
  compose(v, shown, sel) {
    const { box, k, mm } = v, out = canvas(v.base.c.width, v.base.c.height), g = out.getContext('2d'), top = canvas(out.width, out.height), t = top.getContext('2d');
    const put = (to, it) => { it.art ??= it.shapes.map(s => { s.box = bounds(s.d, (s.w ?? 0) * 1.4); return paint(s, it.look, new Path2D(s.d), box, k, mm); }); for (const a of it.art) if (a) to.drawImage(a.c, a.x, a.y); };
    for (const it of v.items) if (shown.has(it.layer) || it.id === sel) put(t, it);
    const hot = sel && v.items.find(i => i.id === sel);
    if (hot) {
      t.globalCompositeOperation = 'source-atop'; t.fillStyle = 'rgba(20,8,8,.5)'; t.fillRect(0, 0, top.width, top.height); t.globalCompositeOperation = 'source-over';
      t.save(); t.setTransform(k, 0, 0, k, -box.x * k, -box.y * k); t.lineJoin = t.lineCap = 'round'; t.strokeStyle = '#fff'; t.shadowColor = '#fff'; t.shadowBlur = mm * k * 2;
      for (const s of hot.shapes) { t.lineWidth = (s.w ?? 0) * ((LOOK[hot.look] ?? LOOK.organ).wide ?? 1) + mm; t.stroke(new Path2D(s.d)); } t.restore(); put(t, hot);
    }
    t.globalCompositeOperation = 'destination-in'; t.drawImage(v.base.hole, 0, 0);
    g.drawImage(v.base.c, 0, 0); if (hot) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(20,8,8,.35)'; g.fillRect(0, 0, out.width, out.height); g.globalCompositeOperation = 'source-over'; }
    g.drawImage(top, 0, 0); return out;
  }
};
}
