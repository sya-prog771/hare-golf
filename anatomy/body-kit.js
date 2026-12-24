// 手以外の部位をつくる道具。標準図（1000×1300の座標）で描いた組織を、写真の体型に合わせてなめらかに変形する。
//   Kit.part({ id, name, group, view, guide, pts, anchors, skin, fade, draw, fit })
//     pts   … 目印 [名前, x, y]。写真側の同じ目印へ図全体を引き寄せる
//     skin  … 皮膚を開く範囲の輪郭、fade … [x1,y1,x2,y2] の区間で消えていく端
//     draw  … (D) => D.bone(id, 重なり順, 図形…) など。図形は L 線、F 面、M 筋肉、B 長い骨、X 左右対称
//     fit   … 写真での目印の求め方（limb 腕や脚、foot 足、face 顔、または関数）
{
const nums = s => { const v = s.trim().split(/[\s,]+/).map(Number), o = []; for (let i = 0; i < v.length; i += 2) o.push([v[i], v[i + 1]]); return o; };
const L = (w, s, o) => ({ w, pts: nums(s), ...o }), F = (s, o) => ({ closed: 1, pts: nums(s), ...o });
const M = (axis, s, penn = 0) => ({ closed: 1, pts: nums(s), axis: nums(axis), penn });
const B = (s, a, m, b) => { // 長い骨：両端と、根元・中ほど・先の幅
  const [p, q] = nums(s), l = Math.hypot(q[0] - p[0], q[1] - p[1]), u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], at = (t, w) => [p[0] + u[0] * l * t - u[1] * w / 2, p[1] + u[1] * l * t + u[0] * w / 2];
  const r = Math.min(.12, Math.max(a, b) / l * .5), prof = [[0, a * .72], [r * .6, a], [r * 2, m * 1.15], [.5, m], [1 - r * 2, m * 1.12], [1 - r * .6, b], [1, b * .7]];
  return { closed: 1, pts: [...prof.map(([t, w]) => at(t, w)), ...prof.reverse().map(([t, w]) => at(t, -w))], ends: [[p, a * .5], [q, b * .5]] };
};
const mirror = s => ({ ...s, pts: s.pts.map(([x, y]) => [1000 - x, y]), axis: s.axis?.map(([x, y]) => [1000 - x, y]), ends: s.ends?.map(([p, r]) => [[1000 - p[0], p[1]], r]) });
const X = (...a) => a.flat().flatMap(s => [s, mirror(s)]);

function curve(p, closed) {
  const n = p.length, at = i => closed ? p[(i + n) % n] : p[Math.max(0, Math.min(n - 1, i))], f = x => x.toFixed(1); let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) { const a = at(i - 1), b = at(i), c = at(i + 1), e = at(i + 2); d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`; }
  return closed ? d + 'Z' : d;
}
// 薄い板を曲げるように、目印の組 a → b へなめらかに変形する（薄板スプライン）
function warp(a, b, soft = 2e-3) {
  const n = a.length, N = n + 3, U = (p, q) => { const r = ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) / 1e6; return r ? r * Math.log(r) : 0; };
  const A = Array.from({ length: N }, (_, i) => { const r = new Float64Array(N + 2); if (i < n) { for (let j = 0; j < n; j++) r[j] = U(a[i], a[j]); r[i] += soft; r[n] = 1; r[n + 1] = a[i][0] / 1e3; r[n + 2] = a[i][1] / 1e3; r[N] = b[i][0]; r[N + 1] = b[i][1]; } else for (let j = 0; j < n; j++) r[j] = i === n ? 1 : a[j][i - n - 1] / 1e3; return r; });
  for (let c = 0; c < N; c++) { let p = c; for (let r = c + 1; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; if (Math.abs(A[c][c]) < 1e-12) continue; for (let r = 0; r < N; r++) if (r !== c) { const f = A[r][c] / A[c][c]; if (f) for (let j = c; j < N + 2; j++) A[r][j] -= f * A[c][j]; } }
  const W = A.map((r, i) => [r[N] / r[i], r[N + 1] / r[i]]);
  return p => { const o = [0, 1].map(k => W[n][k] + W[n + 1][k] * p[0] / 1e3 + W[n + 2][k] * p[1] / 1e3); for (let i = 0; i < n; i++) { const u = U(p, a[i]); o[0] += W[i][0] * u; o[1] += W[i][1] * u; } return o; };
}

// ---- 写真への自動合わせ ----
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = a => Math.hypot(a[0], a[1]), mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], go = (a, n, d) => [a[0] + n[0] * d, a[1] + n[1] * d], unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const median = v => v.sort((a, b) => a - b)[v.length >> 1];

// 腕・脚：関節を結ぶ線から両側の輪郭まで測る。levels は [線に沿った位置 t]、目印は各位置の両ふち
function placeLevels(part, at, sign, scale, edge) {
  const { joints: J, levels } = part.fit, S = part.sample, tAt = t => { const i = Math.max(0, Math.min(J.length - 2, Math.floor(t))); return [mix(J[i], J[i + 1], t - i), unit(sub(J[i + 1], J[i]))]; };
  const rows = levels.map((t, i) => { const [tc, td] = tAt(t), tn = [-td[1], td[0]], [c, d] = at(t), n = [-d[1] * sign, d[0] * sign]; return { c, n, o: [0, 1].map(k => { const e = sub(S[i * 2 + k], tc); return e[0] * tn[0] + e[1] * tn[1]; }) }; });
  const got = rows.map(r => r.o.map(o => { const e = edge?.(r.c, o < 0 ? [-r.n[0], -r.n[1]] : r.n, Math.abs(o) * scale * 2.1); return e && e > Math.abs(o) * scale * .5 ? e / Math.abs(o) : null; }));
  const all = got.flat().filter(Boolean), g = all.length > 2 ? median(all) : scale;
  return rows.flatMap((r, i) => r.o.map((o, k) => { const f = got[i][k]; return go(r.c, r.n, o * (f && f > g * .6 && f < g * 1.5 ? f : g)); }));
}
const poseLine = q => t => { const i = Math.max(0, Math.min(q.length - 2, Math.floor(t))); return [mix(q[i], q[i + 1], t - i), unit(sub(q[i + 1], q[i]))]; };
function limb(part, pose) {
  const f = part.fit, J = f.joints; let best = null;
  for (const s of [0, 1]) { // 0 右、1 左。はっきり写っている方を選ぶ
    const q = f.pose.map(i => pose.p[i - s]), seen = Math.min(...q.slice(f.need?.[0] ?? 0, f.need?.[1] ?? 9).map(a => a[2])), l = len(sub(q[f.main], q[f.main + 1]));
    if (!best || seen * Math.sqrt(l) > best.v) best = { v: seen * Math.sqrt(l), seen, q, s, l };
  }
  if (best.seen < .5) return null;
  const { q, s } = best, scale = best.l / len(sub(J[f.main], J[f.main + 1]));
  let sign = s ? -1 : 1;
  if (f.thumb) { const w = pose.p[16 - s], d = sub(w, pose.p[14 - s]), h = sub(pose.p[22 - s], pose.p[18 - s]), c = d[0] * h[1] - d[1] * h[0]; if (Math.abs(c) > len(d) * len(h) * .25 && len(h) > len(d) * .08) sign = Math.sign(c) * f.thumb; }
  return { points: placeLevels(part, poseLine(q), sign, scale, pose.edge), note: facing(part, pose) };
}
function facing(part, pose) { // 前から撮るべき部位を後ろから撮っていないか
  const [r, l] = [pose.p[12], pose.p[11]], w = (l[0] - r[0]) / (len(sub(pose.p[12], pose.p[24])) || 1);
  if (Math.min(r[2], l[2]) < .6 || Math.abs(w) < .3 || !/front|back/.test(part.view)) return '';
  return (w > 0) === (part.view === 'front') ? '' : part.view === 'front' ? '後ろから撮った写真のようです。この図は体の前側です。' : '前から撮った写真のようです。この図は体の後ろ側です。';
}
// 大写し：写真の中央の形をたどって合わせる
function closeLimb(part, b) {
  const f = part.fit, J = f.joints, S = part.sample; let c = [b.W / 2, b.H / 2], mx = 0, my = 0, a = 0, d = 0, e = 0; for (const p of b.pts) { mx += p[0]; my += p[1]; } mx /= b.pts.length; my /= b.pts.length; for (const p of b.pts) { const x = p[0] - mx, y = p[1] - my; a += x * x; d += y * y; e += x * y; }
  const th = .5 * Math.atan2(2 * e, a - d), long = (a + d + Math.hypot(a - d, 2 * e)) / Math.max(1, a + d - Math.hypot(a - d, 2 * e)); let dir = long > 1.6 ? [Math.cos(th), Math.sin(th)] : [0, 1]; if (dir[1] < 0) dir = [-dir[0], -dir[1]];
  const centre = (p, u, w) => { const n = [-u[1], u[0]], i = b.edge(p, n, w), j = b.edge(p, [-n[0], -n[1]], w); return i && j ? [go(p, n, (i - j) / 2), i + j] : null; };
  const m0 = centre(c, dir, b.W); const mid = f.close ?? (f.levels[0] + f.levels.at(-1)) / 2, k = f.levels.reduce((p, t, i) => Math.abs(t - mid) < Math.abs(f.levels[p] - mid) ? i : p, 0), tw = len(sub(S[k * 2], S[k * 2 + 1]));
  const width = m0 ? m0[1] : b.W * .6, scale = width / tw; if (m0) c = m0[0];
  const run = sg => { const path = [[0, c]]; let p = c, u = [dir[0] * sg, dir[1] * sg]; for (let s = 1; s < 30; s++) { const q = go(p, u, width * .15), r = centre(q, u, width * 1.1); p = r && r[1] < width * 1.8 ? mix(q, r[0], .7) : q; u = unit(mix(u, unit(sub(p, path[Math.max(0, path.length - 4)][1])), .4)); path.push([s * width * .15, p]); } return path; };
  const dn = run(1), up = run(-1), on = s => { const P = s < 0 ? up : dn, x = Math.min(P.length - 1.001, Math.abs(s) / (width * .15)), i = Math.floor(x); return mix(P[i][1], P[i + 1][1], x - i); };
  const dist = t => { let s = 0; const o = Math.min(t, mid), z = Math.max(t, mid); for (let i = 0; i < J.length - 1; i++) { const lo = i ? Math.max(o, i) : o, hi = i < J.length - 2 ? Math.min(z, i + 1) : z; if (hi > lo) s += (hi - lo) * len(sub(J[i + 1], J[i])); } return (t < mid ? -s : s) * scale; };
  return placeLevels(part, t => { const s = dist(t); return [on(s), unit(sub(on(s + width * .2), on(s - width * .2)))]; }, 1, scale, b.edge);
}
// 足：形の長い向きを調べ、すね側（写真のふちに続く側か細い側）と反対をつま先とみなす
function closeFoot(part, b) {
  let mx = 0, my = 0, a = 0, d = 0, e = 0; for (const p of b.pts) { mx += p[0]; my += p[1]; } mx /= b.pts.length; my /= b.pts.length; for (const p of b.pts) { const x = p[0] - mx, y = p[1] - my; a += x * x; d += y * y; e += x * y; }
  const th = .5 * Math.atan2(2 * e, a - d); let u = [Math.cos(th), Math.sin(th)]; const along = p => (p[0] - mx) * u[0] + (p[1] - my) * u[1], rim = p => Math.min(p[0], p[1], b.W - p[0], b.H - p[1]) < b.W * .02;
  let v = b.pts.map(along), lo = Math.min(...v), hi = Math.max(...v), A = 0, Z = 0, wa = 0, wz = 0; b.pts.forEach((p, i) => { const t = (v[i] - lo) / (hi - lo); if (rim(p)) t < .5 ? A++ : Z++; if (t < .3) wa++; if (t > .7) wz++; });
  if (part.fit.leg && Math.abs(A - Z) > 4 ? Z > A : wa > wz) { u = [-u[0], -u[1]]; [lo, hi] = [-hi, -lo]; }
  const n = [-u[1], u[0]], S = part.sample, y0 = part.fit.heel, L = hi - lo, k = L / (y0 - Math.min(...S.map(p => p[1])));
  const tip = b.pts.filter(p => along(p) > hi - L * .06), side = tip.reduce((s, p) => s + (p[0] - mx) * n[0] + (p[1] - my) * n[1], 0) / tip.length;
  const flip = side * (part.fit.big - 500) < 0 ? -1 : 1; // 最も前に出たつま先の側を親指とみなす
  return S.map(([x, y]) => { const c = go([mx, my], u, lo + (y0 - y) * k), w = (x - 500) * flip * k, m = [n[0] * Math.sign(w), n[1] * Math.sign(w)], t = Math.abs(w), e = t > 60 * k && y > part.fit.toes ? b.edge(c, m, t * 1.8) : null; return go(c, m, e && e > t * .6 && e < t * 1.5 ? e : t); });
}
// 足首の横顔：足の裏は写真の下、すねは上にあるとみなす。足のつま先側は、すねから遠くへ伸びている方
function closeSide(part, b) {
  const ys = b.pts.map(p => p[1]).sort((p, q) => p - q), bot = ys.at(Math.floor(ys.length * .995)), top = ys[0], h = bot - top; if (h < b.H * .25) return null;
  const xs = f => b.pts.filter(f).map(p => p[0]).sort((p, q) => p - q), low = xs(p => p[1] > bot - h * .22), up = xs(p => p[1] < top + h * .2), a = low[Math.floor(low.length * .005)], z = low.at(Math.floor(low.length * .995)), leg = up[up.length >> 1], right = z - leg > leg - a;
  const f = part.fit, k = (z - a) / Math.abs(f.toe - f.heel), dir = (right ? 1 : -1), heel = right ? a : z;
  return part.pts.map(([, x, y, ox]) => { const at = v => heel + Math.abs(v - f.heel) * k * dir * Math.sign((v - f.heel) * (f.toe - f.heel) || 1), Y = bot - (f.sole - y) * k; if (ox === undefined) return [at(x), Y]; const c = [at(ox), Y], n = [Math.sign(at(x) - c[0]), 0], t = Math.abs(at(x) - c[0]), e = b.edge(c, n, t * 1.8); return go(c, n, e && e > t * .6 && e < t * 1.5 ? e : t); });
}
// 見つからないとき：形の大きさだけ合わせて中央に置く
function rough(part, b, cv) {
  const S = part.sample, xs = S.map(p => p[0]), ys = S.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), cx = Math.min(...xs) + w / 2, cy = Math.min(...ys) + h / 2;
  let k = Math.min(cv.width / w, cv.height / h) * .92, x = cv.width / 2, y = cv.height / 2;
  if (b) { const row = b.pts.filter(p => Math.abs(p[1] - y) < b.H * .1).map(p => p[0]).sort((p, q) => p - q), ww = row.at(Math.floor(row.length * .97)) - row[Math.floor(row.length * .03)]; if (ww > cv.width * .2) { k = Math.min(ww / w * 1.02, cv.height / h * 1.5); x = (row.at(Math.floor(row.length * .97)) + row[Math.floor(row.length * .03)]) / 2; } }
  return S.map(p => [x + (p[0] - cx) * k, y + (p[1] - cy) * k]);
}
async function locate(part, cv, progress) {
  if (part.fit.face) { const p = await BodyDetect.face(cv, progress); if (p) return { points: part.fit.face.map(i => p[i]) }; return { points: rough(part, null, cv), lost: true }; }
  let r = null;
  if (part.fit.type !== 'foot' && part.fit.type !== 'side') { const pose = await BodyDetect.pose(cv, progress); if (pose) r = part.fit.type === 'limb' ? limb(part, pose) : framed(part, pose); if (r) return r; }
  const b = BodyDetect.blob(cv), how = part.fit.type;
  if (b && how === 'limb') return { points: closeLimb(part, b), side: true };
  if (b && how === 'foot') return { points: closeFoot(part, b), side: true };
  if (b && how === 'side') { const points = closeSide(part, b); if (points) return { points, side: true }; }
  return { points: rough(part, b, cv), lost: true };
}
// 胴体・肩・ももの付け根：いくつかの骨組み（枠）に分けて合わせる
//   frames … { 名前: [[図の点…], [姿勢の番号…]] }。番号の組は中点。3点なら引き伸ばしも合わせ、2点なら向きと大きさ
//   目印の4番目は枠の名前、5・6番目があればその点から外へ測った輪郭に合わせる
const swap = i => i < 11 ? (i === 7 ? 8 : i === 8 ? 7 : i) : i % 2 ? i + 1 : i - 1;
function framed(part, pose) {
  const { frames, side } = part.fit; let s = 0; const vis = l => Math.min(...l.map(i => pose.p[i][2]));
  if (side) { const o = side.map(swap), a = vis(side), b = vis(o); if (Math.max(a, b) < .5) return null; if (b > a + .02) s = 1; }
  const P = i => Array.isArray(i) ? mix(P(i[0]), P(i[1]), .5) : pose.p[s ? swap(i) : i];
  const ids = Object.values(frames).flatMap(f => f[1].flat()).map(i => s ? swap(i) : i); if (vis(ids) < .3) return null;
  const maps = Object.fromEntries(Object.entries(frames).map(([k, [from, to]]) => {
    const a = from, b = to.map(P);
    if (a.length === 3) { const u = sub(a[1], a[0]), v = sub(a[2], a[0]), U = sub(b[1], b[0]), V = sub(b[2], b[0]), D = u[0] * v[1] - u[1] * v[0]; return [k, p => { const x = p[0] - a[0][0], y = p[1] - a[0][1], m = (x * v[1] - y * v[0]) / D, n = (u[0] * y - u[1] * x) / D; return [b[0][0] + m * U[0] + n * V[0], b[0][1] + m * U[1] + n * V[1]]; }]; }
    const u = sub(a[1], a[0]), U = sub(b[1], b[0]), q = u[0] ** 2 + u[1] ** 2, r = s ? -1 : 1; return [k, p => { const x = p[0] - a[0][0], y = p[1] - a[0][1], m = (x * u[0] + y * u[1]) / q, n = (u[0] * y - u[1] * x) / q * r; return [b[0][0] + m * U[0] - n * U[1], b[0][1] + m * U[1] + n * U[0]]; }];
  }));
  return { note: facing(part, pose), points: part.pts.map(([, x, y, k, ox, oy]) => { const q = maps[k]([x, y]); if (ox === undefined) return q; const o = maps[k]([ox, oy]), d = len(sub(q, o)), e = pose.edge(o, unit(sub(q, o)), d * 1.7); return go(o, unit(sub(q, o)), e && e > d * .65 && e < d * 1.55 ? e : d); }) };
}
const LAYERS = [['bone', '骨'], ['muscle', '筋肉'], ['tendon', '腱'], ['ligament', '靱帯'], ['organ', '内臓'], ['vessel', '血管'], ['nerve', '神経']];
const UNIT = 5.4; // 図の1mm相当
function part(d) {
  const list = [], put = l => (id, z, ...s) => list.push({ id, layer: tones[l] ?? l, tone: tones[l] ? l : undefined, z, shapes: s.flat() });
  const tones = Object.fromEntries(['lung', 'heart', 'liver', 'stomach', 'gut', 'colon', 'kidney', 'gall', 'pancreas', 'bladder', 'gland', 'airway', 'eye', 'iris'].map(t => [t, 'organ'])); tones.vein = tones.artery = 'vessel';
  d.draw(Object.fromEntries(['bone', 'muscle', 'tendon', 'ligament', 'organ', 'nerve', ...Object.keys(tones)].map(l => [l, put(l)]))); list.sort((a, b) => a.z - b.z);
  const sample = d.pts.map(p => [p[1], p[2]]), skin = d.skin.map(s => s.trim().split(/[\s,]+/).length ? nums(s) : s), spread = p => { let s = 0, n = 0; for (let i = 0; i < p.length; i++) for (let j = 0; j < i; j++) { s += len(sub(p[i], p[j])); n++; } return s / n; }, base = spread(sample);
  const p = {
    ...d, detector: 'body', size: [1000, 1300], sample, points: d.pts.map(q => q[0]), info: INFO, layers: LAYERS.filter(l => list.some(s => s.layer === l[0])),
    build(lm) {
      const f = warp(sample, lm), k = spread(lm) / base;
      return list.map(s => ({ ...s, shapes: s.shapes.map(q => ({ d: curve(q.pts.map(f), q.closed), w: q.w && q.w * k, sheer: q.sheer, penn: q.penn, big: 1, axis: q.axis?.map(f) ?? (q.sheer ? [f(q.pts[0]), f(q.pts[1])] : undefined), ends: q.ends?.map(([e, r]) => [f(e), r / UNIT]) })) }));
    },
    outline(lm) { const f = warp(sample, lm); return { paths: skin.map(s => curve(s.map(f), true)), fades: d.fade.map(([a, b, c, e]) => [f([a, b]), f([c, e])]), mm: UNIT * spread(lm) / base }; },
    drawSample() { return `<g fill="#e3a987">${skin.map(s => `<path d="${curve(s, true)}"/>`).join('')}</g>${d.extra ?? ''}`; }
  };
  p.locate = (cv, progress) => locate(p, cv, progress); PARTS.push(p); return p;
}
window.INFO = {};
window.Kit = { L, F, M, B, X, mirror, part, info(o) { for (const [id, s] of Object.entries(o)) { const [name, kana, en, place, role, ...inj] = s.split('|'); INFO[id] = { name, kana, en, place, role, inj: inj.map(i => { const k = i.indexOf('：'); return [i.slice(0, k), i.slice(k + 1)]; }) }; } } };
}
