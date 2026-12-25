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
  return { points: placeLevels(part, poseLine(q), sign, scale, pose.edge), note: facing(part, pose) || bent(part, pose, s) };
}
// 図と大きく違う姿勢なら知らせる
function bent(part, pose, s) { const l = part.fit.line; if (!l) return ''; const [a, b, c, d] = l.slice(0, 4).map(i => pose.p[i - s]), u = unit(sub(b, a)), v = unit(sub(d, c)); return u[0] * v[0] + u[1] * v[1] < .77 ? l[4] : ''; }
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
  if (!endUp(b, c, dir)) dir = [-dir[0], -dir[1]]; // 自分で見下ろした写真では、先の方が上に写る
  const m0 = centre(c, dir, b.W); const mid = f.close ?? (f.levels[0] + f.levels.at(-1)) / 2, k = f.levels.reduce((p, t, i) => Math.abs(t - mid) < Math.abs(f.levels[p] - mid) ? i : p, 0), tw = len(sub(S[k * 2], S[k * 2 + 1]));
  const width = m0 ? m0[1] : b.W * .6, scale = width / tw; if (m0) c = m0[0];
  const run = sg => { const path = [[0, c]]; let p = c, pw = width, u = [dir[0] * sg, dir[1] * sg]; for (let s = 1; s < 30; s++) { const q = go(p, u, width * .15), r = centre(q, u, width * 1.1); const ok = r && r[1] < pw * 1.15 && r[1] > pw * .8; if (ok) pw = r[1]; p = ok ? mix(q, r[0], .6) : q; /* 急に太さが変わる所（服のすそ、写真のふち）には寄せない */ u = unit(mix(u, unit(sub(p, path[Math.max(0, path.length - 5)][1])), .3)); path.push([s * width * .15, p]); } return path; };
  const dn = run(1), up = run(-1), on = s => { const P = s < 0 ? up : dn, x = Math.min(P.length - 1.001, Math.abs(s) / (width * .15)), i = Math.floor(x); return mix(P[i][1], P[i + 1][1], x - i); };
  const dist = t => { let s = 0; const o = Math.min(t, mid), z = Math.max(t, mid); for (let i = 0; i < J.length - 1; i++) { const lo = i ? Math.max(o, i) : o, hi = i < J.length - 2 ? Math.min(z, i + 1) : z; if (hi > lo) s += (hi - lo) * len(sub(J[i + 1], J[i])); } return (t < mid ? -s : s) * scale; };
  return placeLevels(part, t => { const s = dist(t); return [on(s), unit(sub(on(s + width * .2), on(s - width * .2)))]; }, 1, scale, b.edge);
}
// 腕や脚は先ほど細い。dir の向きが先の方を向いているか（はっきりしなければ、下が先とみなす）
function endUp(b, c, dir) {
  const n = [-dir[1], dir[0]], loc = b.pts.map(p => { const x = p[0] - c[0], y = p[1] - c[1]; return [x * dir[0] + y * dir[1], x * n[0] + y * n[1]]; }), ts = loc.map(p => p[0]).sort((p, q) => p - q), lo = ts[Math.floor(ts.length * .005)], hi = ts[Math.floor(ts.length * .995)], K = 24, step = (hi - lo) / K || 1, R = Array.from({ length: K }, () => [1e9, -1e9]);
  for (const [t, w] of loc) { const r = R[Math.floor((t - lo) / step)]; if (r) { r[0] = Math.min(r[0], w); r[1] = Math.max(r[1], w); } }
  const W = R.map(r => r[1] - r[0]).slice(3, -4), s = []; for (let i = 0; i < W.length; i++) for (let j = i + 4; j < W.length; j++) s.push((W[j] - W[i]) / (j - i)); // 服や写真のふちで切れる両端は使わない
  return median(s) * K < median(W) * .25;
}
// 太もも：付け根から細い方（ひざ）までの全体をたどる。見下ろした写真のように、縦に縮んで写っていてもよい
function closeLong(part, b) {
  const q = spine(b.pts), tall = [0, 1], el = Math.abs(q.u[1]) > .5 ? q.u : tall; let d = el[1] < 0 ? [-el[0], -el[1]] : el; if (!endUp(b, q.c, d)) d = [-d[0], -d[1]];
  const n = [-d[1], d[0]], K = 26, rows = Array.from({ length: K }, () => [1e9, -1e9, 0]), loc = b.pts.map(p => { const x = p[0] - q.c[0], y = p[1] - q.c[1]; return [x * d[0] + y * d[1], x * n[0] + y * n[1]]; }), ts = loc.map(p => p[0]).sort((x, y) => x - y), lo = ts[Math.floor(ts.length * .005)], hi = ts[Math.floor(ts.length * .995)], step = (hi - lo) / K;
  for (const [t, w] of loc) { const r = rows[Math.floor((t - lo) / step)]; if (r) { r[0] = Math.min(r[0], w); r[1] = Math.max(r[1], w); r[2]++; } }
  // 両ふちにまっすぐな線を当て、反対の脚や服のはみ出しを除く
  const line = k => { const P = rows.map((r, i) => [i + .5, r[k]]).filter((_, i) => rows[i][2] > 3), s = []; for (let i = 0; i < P.length; i++) for (let j = i + 4; j < P.length; j++) s.push((P[j][1] - P[i][1]) / (P[j][0] - P[i][0])); const m = median(s), c = median(P.map(p => p[1] - m * p[0])); return i => m * i + c; };
  const L0 = line(0), L1 = line(1), wide = i => Math.max(step, L1(i) - L0(i)), rim = (i, k) => { const r = rows[Math.max(0, Math.min(K - 1, Math.floor(i)))], l = k ? L1(i) : L0(i), m = wide(i) * .13; return r[2] > 3 ? Math.max(l - m, Math.min(l + m, r[k])) : l; };
  let over = [0, 0]; for (let i = 0; i < K * .45; i++) if (rows[i][2] > 3) { over[0] += Math.max(0, L0(i + .5) - rows[i][0] - wide(i) * .05); over[1] += Math.max(0, rows[i][1] - L1(i + .5) - wide(i) * .05); }
  // 図の外側がどちらに来るか。付け根で大きくはみ出している側（反対の脚）を内側とみなす
  const S = part.sample, outer = Math.sign(500 - S[4][0]), clear = Math.abs(over[0] - over[1]) > wide(K / 2) * .6; // 右脚なら、外側は n の向き×outer
  const leftLeg = (clear ? (over[outer > 0 ? 1 : 0] > over[outer > 0 ? 0 : 1]) : false) !== !!part.invert, sideOf = (outer > 0) !== leftLeg ? 1 : 0; part.which = leftLeg ? '左' : '右';
  const out = S.map(() => null); for (let i = 4; i < 12; i++) { const f = (S[i][1] - 330) / 895 * K, k = i % 2 ? 1 - sideOf : sideOf; const v = [rim(f - 1, k), rim(f, k), rim(f + 1, k)].sort((x, y) => x - y)[1] * .5 + (k ? L1(f) : L0(f)) * .5; out[i] = go(go(q.c, d, lo + f * step), n, v); }
  // 骨盤のまわりは、ももに合わせた大きさと向きのまま延ばす
  const A = S.slice(4, 12), B2 = out.slice(4, 12), mean = p => [0, 1].map(k => p.reduce((s, z) => s + z[k], 0) / p.length), a = mean(A), o = mean(B2), mir = leftLeg ? -1 : 1; let c = 0, s = 0, z = 0; A.forEach((p, i) => { const x = (p[0] - a[0]) * mir, y = p[1] - a[1], X = B2[i][0] - o[0], Y = B2[i][1] - o[1]; c += x * X + y * Y; s += x * Y - y * X; z += x * x + y * y; }); c /= z; s /= z;
  return out.map((p, i) => p ?? (() => { const x = (S[i][0] - a[0]) * mir, y = S[i][1] - a[1]; return [o[0] + c * x - s * y, o[1] + s * x + c * y]; })());
}
// 足：写真の形と標準の足形の、中心・向き・長さをそろえる。すね側（写真のふちに続く側か細い側）と反対をつま先とみなす
const spine = pts => { // 点の集まりの中心と長い向き
  let mx = 0, my = 0, a = 0, d = 0, e = 0; for (const p of pts) { mx += p[0]; my += p[1]; } mx /= pts.length; my /= pts.length; for (const p of pts) { const x = p[0] - mx, y = p[1] - my; a += x * x; d += y * y; e += x * y; }
  const th = .5 * Math.atan2(2 * e, a - d), u = [Math.cos(th), Math.sin(th)], along = p => (p[0] - mx) * u[0] + (p[1] - my) * u[1]; return { c: [mx, my], u, along, ends() { let lo = 1e9, hi = -1e9; for (const p of pts) { const t = along(p); lo = Math.min(lo, t); hi = Math.max(hi, t); } return [lo, hi]; } };
};
const within = (g, x, y) => { let r = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) if (g[i][1] > y !== g[j][1] > y && x < (g[j][0] - g[i][0]) * (y - g[i][1]) / (g[j][1] - g[i][1]) + g[i][0]) r = !r; return r; };
function closeFoot(part, b) {
  const q = spine(b.pts), rim = p => Math.min(p[0], p[1], b.W - p[0], b.H - p[1]) < b.W * .02; let [lo, hi] = q.ends(), A = 0, Z = 0, wa = 0, wz = 0, u = q.u;
  for (const p of b.pts) { const t = (q.along(p) - lo) / (hi - lo); if (rim(p)) t < .5 ? A++ : Z++; if (t < .3) wa++; if (t > .7) wz++; }
  if (part.fit.leg && Math.abs(A - Z) > 4 ? Z > A : wa > wz) { u = [-u[0], -u[1]]; [lo, hi] = [-hi, -lo]; }
  const poly = nums(part.skin[0]), T = []; for (let y = 140; y < 1210; y += 12) for (let x = 300; x < 730; x += 12) if (within(poly, x, y)) T.push([x, y]);
  const t = spine(T); let [tl, th] = t.ends(), v = t.u; if (v[1] > 0) { v = [-v[0], -v[1]]; [tl, th] = [-th, -tl]; } // v はかかと→つま先
  const k = (hi - lo) / (th - tl), n = [-u[1], u[0]], m = [-v[1], v[0]], tip = b.pts.filter(p => (p[0] - q.c[0]) * u[0] + (p[1] - q.c[1]) * u[1] > hi - (hi - lo) * .06), side = tip.reduce((s, p) => s + (p[0] - q.c[0]) * n[0] + (p[1] - q.c[1]) * n[1], 0), big = (part.fit.big - t.c[0]) * m[0] + (part.sample[7][1] - t.c[1]) * m[1];
  const flip = (side * big < 0 ? -1 : 1) * (part.invert ? -1 : 1), put = (x, y) => { const X = x - t.c[0], Y = y - t.c[1], s = X * v[0] + Y * v[1] - tl, w = (X * m[0] + Y * m[1]) * flip; return go(go(q.c, u, lo + s * k), n, w * k); }; // 最も前に出たつま先の側を親指とみなす
  return part.sample.map(([x, y]) => { const e0 = put(x, y); if (y < part.fit.toes || Math.abs(x - 500) < 60) return e0; const c = put(500, y), d = len(sub(e0, c)), w = unit(sub(e0, c)), e = b.edge(c, w, d * 1.8); return go(c, w, e && e > d * .6 && e < d * 1.5 ? e : d); });
}
// 足首の横顔：足の裏は写真の下、すねは上にあるとみなす。足のつま先側は、すねから遠くへ伸びている方
function closeSide(part, b) {
  const ys = b.pts.map(p => p[1]).sort((p, q) => p - q), bot = ys.at(Math.floor(ys.length * .995)), top = ys[0], h = bot - top; if (h < b.H * .25) return null;
  const xs = f => b.pts.filter(f).map(p => p[0]).sort((p, q) => p - q), low = xs(p => p[1] > bot - h * .22), up = xs(p => p[1] < top + h * .2), a = low[Math.floor(low.length * .005)], z = low.at(Math.floor(low.length * .995)), leg = up[up.length >> 1], right = z - leg > leg - a;
  const f = part.fit, k = (z - a) / Math.abs(f.toe - f.heel), ahead = right !== !!part.invert, dir = ahead ? 1 : -1, heel = ahead ? a : z;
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
  part.invert = false; part.last = null;
  if (part.fit.face) { const p = await BodyDetect.face(cv, progress); if (p) return { points: part.fit.face.map(i => p[i]) }; return { points: rough(part, null, cv), lost: true }; }
  const how = part.fit.type; let b;
  let hand = null; if (part.fit.thumb) hand = await HandDetect.find(cv, progress).catch(e => (console.warn(e), null)); // 前腕は、写っている手も手がかりにする
  if (how !== 'foot' && how !== 'side') {
    const pose = await BodyDetect.pose(cv, progress), r = pose && (how === 'limb' ? limb(part, pose) : framed(part, pose));
    if (r && !hand) return r;
    if (r) { // 体の検出と手の検出が食い違うときは、手の方を信じる
      const w = hand.points[0], l = len(sub(hand.points[9], w)), near = [15, 16].some(i => { const f = len(sub(pose.p[i], pose.p[i - 2])); return len(sub(pose.p[i], w)) < l * .8 && f > l * 1.1 && f < l * 4.5; });
      if (near) return r;
    }
  }
  b = part.last = await BodyDetect.blob(cv, progress, how === 'side');
  if (hand) { // 手首の位置・向き・太さから前腕を合わせる
    const [w, f, a, c] = [0, 21, 22, 23].map(i => hand.points[i]), d = unit(sub(w, f)), k = len(sub(a, c)) / 210, x = mix(a, c, .5), t = sub(a, c), sign = Math.sign(-d[1] * t[0] + d[0] * t[1]) * part.fit.thumb;
    const out = go(x, d, -700 * k), cut = out[0] < 0 || out[1] < 0 || out[0] > cv.width || out[1] > cv.height;
    return { points: placeLevels(part, s => [go(x, d, (s - 2) * 900 * k), d], sign, k, b?.edge), note: cut ? '前腕が途中で切れています。ひじまで入れて撮ると、全体が合います。' : '' };
  }
  if (b && how === 'limb') return { points: closeLimb(part, b), side: true };
  if (b && how === 'foot') return { points: closeFoot(part, b), side: true };
  if (b && how === 'side') { const points = closeSide(part, b); if (points) return { points, side: true }; }
  if (b && part.fit.long) return { points: closeLong(part, b), side: true };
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
  return { note: facing(part, pose) || bent(part, pose, s), points: part.pts.map(([, x, y, k, ox, oy]) => { const q = maps[k]([x, y]); if (ox === undefined) return q; const o = maps[k]([ox, oy]), d = len(sub(q, o)), e = pose.edge(o, unit(sub(q, o)), d * 1.7); return go(o, unit(sub(q, o)), e && e > d * .65 && e < d * 1.55 ? e : d); }) };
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
    bend(lm) { return { f: warp(sample, lm), k: spread(lm) / base }; }, // 立体を写真に合わせて曲げる
    drawSample() { return `<g fill="#e3a987">${skin.map(s => `<path d="${curve(s, true)}"/>`).join('')}</g>${d.extra ?? ''}`; }
  };
  p.locate = (cv, progress) => locate(p, cv, progress);
  // 左右を逆にして、輪郭に合わせ直す
  p.turn = () => { p.invert = !p.invert; const b = p.last; return b && (d.fit.long ? closeLong(p, b) : d.fit.type === 'foot' ? closeFoot(p, b) : d.fit.type === 'side' ? closeSide(p, b) : null); };
  PARTS.push(p); return p;
}
window.INFO = {};
window.Kit = { L, F, M, B, X, mirror, part, info(o) { for (const [id, s] of Object.entries(o)) { const [name, kana, en, place, role, ...inj] = s.split('|'); INFO[id] = { name, kana, en, place, role, inj: inj.map(i => { const k = i.indexOf('：'); return [i.slice(0, k), i.slice(k + 1)]; }) }; } } };
}
