// 立体データ（Z-Anatomy、CC BY-SA 4.0）から、部位ごとの solid/*.json を作る。
//   npm pack @authorod/svitylo-3d-anatomy-data@1.2.0 を展開し、meshoptimizer を入れてから
//   node tools/build-solid.mjs <package/releases/1.2.0> <meshopt_decoder.mjs> [部位…]
// 立体は、部位の標準の図（1000×1300）の骨の位置に合わせて置く。奥行きも同じ縮尺。
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const [src, dec, ...only] = process.argv.slice(2), { MeshoptDecoder: D } = await import(pathToFileURL(path.resolve(dec))); await D.ready;
const M = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'))), out = path.join(import.meta.dirname, '../solid');
const owner = new Map(); for (const s of M.structures) for (const k of s.meshes ?? []) owner.set(k, s.id);
const kind = M.materials.map(m => m.kind), cache = new Map();
function chunk(c) {
  if (cache.has(c.id)) return cache.get(c.id);
  const f = fs.readFileSync(path.join(src, c.files.standard.path)), jl = f.readUInt32LE(12), j = JSON.parse(f.subarray(20, 20 + jl)), bin = f.subarray(28 + jl);
  const view = n => { const e = j.bufferViews[n].extensions.EXT_meshopt_compression, o = new Uint8Array(e.count * e.byteStride); D.decodeGltfBuffer(o, e.count, e.byteStride, bin.subarray(e.byteOffset, e.byteOffset + e.byteLength), e.mode, e.filter); return [new DataView(o.buffer), e.byteStride, o]; };
  const p = j.meshes[0].primitives[0], n = j.nodes[0], A = j.accessors, [pv, ps] = view(A[p.attributes.POSITION].bufferView), [iv, is] = view(A[p.attributes._ID].bufferView), [, xs, xo] = view(A[p.indices].bufferView);
  const X = xs === 2 ? new Uint16Array(xo.buffer) : new Uint32Array(xo.buffer), T = n.translation ?? [0, 0, 0], K = n.scale ?? [1, 1, 1], N = A[p.attributes.POSITION].count, pos = [], id = [], mat = [], tris = new Map();
  for (let i = 0; i < N; i++) { pos.push([0, 1, 2].map(k => Math.max(-1, pv.getInt16(i * ps + k * 2, true) / 32767) * K[k] + T[k])); id.push(iv.getUint16(i * is, true)); mat.push(kind[iv.getUint16(i * is + 2, true)]); }
  for (let t = 0; t < X.length; t += 3) { const o = owner.get(id[X[t]]); if (!tris.has(o)) tris.set(o, []); tris.get(o).push([X[t], X[t + 1], X[t + 2]]); }
  const r = { pos, mat, tris }; cache.set(c.id, r); return r;
}
// 構造ひとつの頂点と三角形。同じ位置の頂点はまとめる
function mesh(id) {
  for (const c of M.chunks.filter(c => id.startsWith(c.system + '.'))) { const g = chunk(c), t = g.tris.get(id); if (!t) continue;
    const at = new Map(), v = [], ten = [], f = []; for (const tri of t) { const q = tri.map(i => { const k = g.pos[i].map(x => Math.round(x * 2e5)).join(); let n = at.get(k); if (n === undefined) { at.set(k, n = v.length); v.push(g.pos[i]); ten.push([0, 0]); } ten[n][g.mat[i] === 'tendon' ? 1 : 0]++; return n; }); if (new Set(q).size === 3) f.push(q); }
    return { v, f, ten: ten.map(([a, b]) => b / (a + b)) }; }
  throw Error('ない構造: ' + id);
}
const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), mean = l => l[0].map((_, k) => l.reduce((s, p) => s + p[k], 0) / l.length);
function solve(A, B) { const n = A.length; A = A.map((r, i) => [...r, ...B[i]]); for (let i = 0; i < n; i++) { let p = i; for (let r = i; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; for (let r = 0; r < n; r++) if (r !== i) { const k = A[r][i] / A[i][i]; for (let c = i; c < A[r].length; c++) A[r][c] -= k * A[i][c]; } } return A.map((r, i) => r.slice(n).map(x => x / r[i])); }
function plate(S, T, soft) { // 薄板スプライン（soft で少しなめらかに）
  const U = r2 => r2 ? r2 * Math.log(r2) / 2 : 0, n = S.length, d = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2, A = S.map((p, i) => [...S.map((q, j) => U(d(p, q)) + (i === j ? soft : 0)), 1, ...p]); for (let k = 0; k < 3; k++) A.push([...S.map(p => k ? p[k - 1] : 1), 0, 0, 0]);
  const W = solve(A, [...T, [0, 0], [0, 0], [0, 0]]); return p => [0, 1].map(k => S.reduce((s, q, i) => s + W[i][k] * U(d(p, q)), W[n][k] + W[n + 1][k] * p[0] + W[n + 2][k] * p[1]));
}
const main = v => { const c = mean(v), C = [0, 1, 2].map(i => [0, 1, 2].map(j => v.reduce((s, p) => s + (p[i] - c[i]) * (p[j] - c[j]), 0))); let a = [.3, .8, .5]; for (let k = 0; k < 60; k++) { a = C.map(r => dot(r, a)); const l = Math.hypot(...a) || 1; a = a.map(x => x / l); } return a; };
// 骨の両端の中心（前後方向）
const ends = id => { const v = mesh(id).v.slice().sort((a, b) => a[2] - b[2]), n = Math.max(3, Math.round(v.length * .1)); return [mean(v.slice(0, n)), mean(v.slice(-n))]; };

const F = ['first', 'second', 'third', 'fourth', 'fifth'], foot = {
  tilt: 35, // 真上から少し前へ傾けて見る（すねが手前に伸びて見える）
  cut: p => p[1] < .30,
  marks() {
    const toe = [[[400, 780], [372, 490], [385, 330], [385, 178]], [[455, 790], [468, 440], [488, 300], [492, 232], [495, 172]], [[505, 800], [538, 460], [556, 325], [561, 265], [565, 210]], [[555, 815], [602, 500], [619, 370], [624, 315], [628, 263]], [[600, 840], [660, 555], [679, 440], [684, 392], [688, 347]]], r = [];
    F.forEach((n, i) => { const B = [`skeletal.${n}_metatarsal_bone_r`, ...(i ? ['proximal', 'middle', 'distal'] : ['proximal', 'distal']).map(k => `skeletal.${k}_phalanx_of_${n}_finger_of_foot_r`)].map(ends); toe[i].forEach((t, k) => r.push([k === 0 ? B[0][0] : k === B.length ? B[k - 1][1] : mean([B[k - 1][1], B[k][0]]), t])); });
    r.push([mean(mesh('skeletal.talus_r').v), [492, 985]], [mean(mesh('skeletal.tibia_r').v.filter(p => p[1] < .17 && p[1] > .13)), [480, 1235]]); return r;
  },
  items: {
    bone: { calcaneus: ['calcaneus'], talus: ['talus'], navicular: ['navicular_bone'], cuboid: ['cuboid_bone'], cuneiforms: ['medial', 'intermediate', 'lateral'].map(k => k + '_cuneiform_bone'), metatarsals: F.map(n => n + '_metatarsal_bone'), toes: [...F.flatMap((n, i) => (i ? ['proximal', 'middle', 'distal'] : ['proximal', 'distal']).map(k => `${k}_phalanx_of_${n}_finger_of_foot`)), 'sesamoid_bones_of_foot'], tibia: ['tibia'], fibula: ['fibula'] },
    muscle: { edb: ['*extensor_digitorum_brevis'], ehb: ['*extensor_hallucis_brevis'], 'di-foot': ['dorsal_interossei_muscles_of_foot'], 'adm-foot': ['abductor_digiti_minimi_of_foot'] },
    tendon: { 't-edl': ['tendon_of_extensor_digitorum_longus', 'extensor_digitorum_longus'], 't-ehl': ['extensor_hallucis_longus'], 't-tibant': ['tibialis_anterior_muscle'], 't-fibtert': ['fibularis_tertius_muscle'], 't-fibbrev': ['fibularis_brevis_muscle'], 't-edb': ['+extensor_digitorum_brevis', '+extensor_hallucis_brevis'] },
    ligament: { 'ext-ret': ['muscular.inferior_extensor_retinaculum_of_ankle'], atfl: ['anterior_talofibular_ligament'], lisfranc: ['cuneometatarsal_interosseous_ligaments'], 'tarsal-d': ['dorsal_calcaneocuboid_ligament', 'dorsal_cuboideonavicular_ligament', 'dorsal_cuneocuboid_ligament', 'dorsal_cuneonavicular_ligaments', 'dorsal_intercuneiform_ligaments', 'dorsal_metatarsal_ligaments', 'dorsal_tarsometatarsal_ligaments', 'talonavicular_ligament', 'calcaneonavicular_ligament', 'calcaneocuboid_ligament'], 'mtp-col': ['collateral_metatarsophalangeal_ligaments', 'collateral_interphalangeal_ligaments_of_foot'] },
    artery: { 'dorsalis-a': ['anterior_tibial_artery', 'dorsalis_pedis_artery', 'arcuate_artery', 'dorsal_metatarsal_arteries', 'dorsal_digital_arteries_of_foot', 'lateral_tarsal_artery', 'deep_plantar_artery'] },
    vein: { dva: ['dorsal_venous_arch_of_foot', 'dorsal_metatarsal_veins', 'dorsal_digital_veins_of_foot', 'great_saphenous_vein'] },
    nerve: { dfn: ['deep_fibular_nerve', 'dorsal_digital_branches_of_deep_fibular_nerve', 'muscular_branches_of_deep_fibular_nerve'], sfn: ['superficial_fibular_nerve', 'medial_dorsal_cutaneous_nerve_of_foot', 'intermediate_dorsal_cutaneous_nerve_of_foot', 'dorsal_digital_branches_of_superficial_fibular_nerve'], 'sural-n': ['sural_nerve'] }
  }
};
const SYS = { bone: 'skeletal', muscle: 'muscular', tendon: 'muscular', ligament: 'joints', artery: 'cardiovascular', vein: 'cardiovascular', nerve: 'nervous' };
const VIEWS = { 'foot-top': foot };

for (const [name, view] of Object.entries(VIEWS)) {
  if (only.length && !only.includes(name)) continue;
  const c = Math.cos(view.tilt * Math.PI / 180), s = Math.sin(view.tilt * Math.PI / 180), look = p => [-p[0], s * p[1] - c * p[2], c * p[1] + s * p[2]]; // 右・下・手前
  const marks = view.marks(), S = marks.map(([p]) => look(p).slice(0, 2).map(x => x * 1000)), f = plate(S, marks.map(m => m[1]), 60), area = l => Math.sqrt(l.reduce((t, p) => t + Math.hypot(...sub(p, mean(l))) ** 2, 0)), k = area(marks.map(m => m[1])) / area(S);
  const items = []; let pos = [], idx = [], ten = [], axis = [];
  for (const [layer, group] of Object.entries(view.items)) for (const [id, list] of Object.entries(group)) {
    const v0 = pos.length, i0 = idx.length;
    for (const raw of list) {
      const part = raw[0] === '*' ? 0 : raw[0] === '+' ? 1 : -1, base = raw.replace(/^[*+]/, ''), g = mesh((base.includes('.') ? base : `${SYS[layer]}.${base}`) + '_r'), n0 = pos.length, map = new Map(), root = g.v.map((_, i) => i), top = i => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
      let tri = g.f.filter(t => t.every(i => view.cut(g.v[i]))); if (part >= 0) tri = tri.filter(t => (t.reduce((q, i) => q + g.ten[i], 0) > 1.5) === !!part); // 1つの筋を、筋腹と腱に分ける
      for (const t of tri) { root[top(t[1])] = top(t[0]); root[top(t[2])] = top(t[0]); }
      const lump = new Map(); for (const i of new Set(tri.flat())) { const r = top(i); if (!lump.has(r)) lump.set(r, []); lump.get(r).push(i); }
      for (const l of lump.values()) { const P = l.map(i => { const q = look(g.v[i]), [x, y] = f([q[0] * 1000, q[1] * 1000]); return [x, y, q[2] * 1000 * k]; }), a = main(P); l.forEach((i, j) => { map.set(i, pos.length); pos.push(P[j]); axis.push(a); ten.push(layer === 'tendon' && part < 0 ? g.ten[i] : part === 1 ? 1 : 0); }); }
      for (const t of tri) idx.push(...t.map(i => map.get(i)));
    }
    items.push({ id, layer, from: i0, count: idx.length - i0 }); if (idx.length === i0) console.warn('空', id);
  }
  const z = pos.map(p => p[2]), z0 = (Math.min(...z) + Math.max(...z)) / 2, b64 = a => Buffer.from(a.buffer).toString('base64');
  if (pos.length > 65535) throw Error('頂点が多すぎます');
  fs.mkdirSync(out, { recursive: true });
  const o = JSON.stringify({ source: 'Z-Anatomy (CC BY-SA 4.0), based on BodyParts3D © The Database Center for Life Science (CC BY 4.0); adapted', items, unit: 16, pos: b64(Int16Array.from(pos.flatMap(p => [p[0], p[1], p[2] - z0].map(x => Math.round(x * 16))))), axis: b64(Int8Array.from(axis.flat().map(x => Math.round(x * 127)))), tendon: b64(Uint8Array.from(ten.map(x => Math.round(x * 255)))), index: b64(Uint16Array.from(idx)) });
  fs.writeFileSync(path.join(out, name + '.json'), o); console.log(name, pos.length, '頂点', idx.length / 3, '面', o.length, 'bytes', 'y', Math.min(...pos.map(p => p[1])) | 0, Math.max(...pos.map(p => p[1])) | 0, '縮尺', k.toFixed(2));
}
