import * as T from './three/three.module.min.js';
import { JOINTS, EX, INFO, SPINE, weights } from './data.js';

const $ = id => document.getElementById(id), K = 16, RAD = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
const TENDON = new Set(['FJ1423M', 'FJ1405M', 'FJ1392M', 'FJ1476M', 'FJ1424M']);   // 全体が腱・靱帯・膜
const HIDE = new Set(['FJ1431M', 'FJ1423M']);
const store = { get(k) { try { return localStorage.getItem(k) } catch { } }, set(k, v) { try { localStorage.setItem(k, v) } catch { } } };

// ---------- 画面と光 ----------
const cv = $('gl');
const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
R.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.12;
R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(26, 1, .05, 20), root = new T.Group(); scene.add(root);
{ // 映り込み用の簡単なスタジオ
  const s = new T.Scene(), box = (x, y, z, w, h, d, c, i) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i) })); m.position.set(x, y, z); s.add(m); };
  s.background = new T.Color(0x0c0a0a);
  box(0, 6, 0, 5, .1, 5, 0xfff1e4, 5); box(-6, 1, 3, .1, 6, 2.4, 0xffe9da, 5); box(6, 1, -2, .1, 7, 2.4, 0xa9d4ff, 5); box(0, 1, -7, 6, 5, .1, 0x9cc4ea, 1.4); box(0, 0, 7, 3, 1.4, .1, 0xffffff, 2);
  scene.environment = new T.PMREMGenerator(R).fromScene(s, .03).texture; scene.environmentIntensity = .42;
}
const rig = new T.Group(); scene.add(rig);   // 光はカメラについて動かす
const key = new T.DirectionalLight(0xfff0e2, 3.3); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0004; key.shadow.normalBias = .0025; key.shadow.radius = 5;
const rimA = new T.DirectionalLight(0x9fd0ff, 2.6), rimB = new T.DirectionalLight(0xbcd9ff, 1.7), fill = new T.HemisphereLight(0xffeee2, 0x3a2622, .5);
key.position.set(-.9, 1.5, 1.7); rimA.position.set(1.7, .7, -1.4); rimB.position.set(-1.8, .2, -1.3);
for (const l of [key, rimA, rimB]) { rig.add(l); rig.add(l.target); } scene.add(fill);

// ---------- 筋肉の見た目（シェーダー） ----------
const VDEF = `
attribute vec4 jw; attribute vec3 rc; attribute vec3 fib; attribute vec3 st;
uniform vec3 uJc[4]; uniform vec3 uJa[4]; uniform float uJt[4];
uniform vec4 uC[${K}]; uniform mat3 uCR; uniform float uSpine, uBulge;
vec3 rot(vec3 v, vec3 k, float a){ float c=cos(a), s=sin(a); return v*c+cross(k,v)*s+k*dot(k,v)*(1.-c); }
void bend(inout vec3 p, inout vec3 n, int i, float w){ if(w<=0.)return; float a=uJt[i]*w; p=uJc[i]+rot(p-uJc[i],uJa[i],a); n=rot(n,uJa[i],a); }
void deform(inout vec3 p, inout vec3 n){
  float belly=sin(3.14159*clamp(st.x,0.,1.)); belly*=belly*(1.-st.y);
  vec3 o=(p-rc)*(1.+uBulge*belly);
  if(uSpine>.5){
    float f=clamp(st.x,0.,1.)*${K - 1}.; int i=int(min(floor(f),${K - 2}.)); vec4 a=mix(uC[i],uC[i+1],f-float(i));
    p=a.xyz+uCR*o*a.w; n=uCR*n;
  } else { p=rc+o; bend(p,n,0,jw.x); bend(p,n,1,jw.y); bend(p,n,2,jw.z); }
  bend(p,n,3,jw.w);
}`;
const NOISE = `
float h3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float ns(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
const J = { uJc: { value: [0, 1, 2, 3].map(() => new T.Vector3()) }, uJa: { value: [0, 1, 2, 3].map(() => new T.Vector3(1, 0, 0)) }, uJt: { value: [0, 0, 0, 0] } };
function inject(sh, u, depth) {
  Object.assign(sh.uniforms, u, J);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VDEF + (depth ? '' : 'varying vec3 vFib; varying vec4 vS; attribute float ao;'));
  if (depth) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 dP=position,dN=vec3(0.,1.,0.); deform(dP,dN); vec3 transformed=dP;');
  else {
    sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 dP=position,dN=normal; deform(dP,dN); vec3 objectNormal=dN; vFib=fib; vS=vec4(st,ao);')
      .replace('#include <begin_vertex>', 'vec3 transformed=dP;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFib; varying vec4 vS; uniform float uAct,uSel,uKind; uniform vec3 uGlow;\n' + NOISE)
      .replace('#include <color_fragment>', `
      float hgt, ten=0.;
      if(uKind<.5){ float a=ns(vFib*90.), b=ns(vFib*420.); hgt=a*.5+b*.3; diffuseColor.rgb=mix(vec3(.60,.50,.39),vec3(.90,.84,.73),a*.6+b*.4); }
      else {
        vec3 q=vFib; q+= .16*(ns(vec3(q.xy*2.,vS.z*2.5))-.5); float fp=length(fwidth(q.xy)); float f2=smoothstep(.055,.012,fp), f3=smoothstep(.024,.005,fp);
        float a=ns(vec3(q.xy*8.,vS.z*1.6)), b=mix(.5,ns(vec3(q.xy*21.,vS.z*2.6+4.)),f2), c=mix(.5,ns(vec3(q.xy*50.,vS.z*4.5+9.)),f3);
        ten=uKind>1.5?1.:smoothstep(.34,.66,vS.y+(b-.5)*.55+(a-.5)*.35);
        float line=smoothstep(.60,.86,b)*.75*f2+smoothstep(.62,.9,c)*.5*f3;
        vec3 red=mix(vec3(.13,.007,.007),vec3(.50,.052,.036),a*.45+b*.35+c*.2);
        red=mix(red,vec3(.74,.33,.26),line*.42); red*=mix(.72,1.22,uAct); red.r+=.05*uAct;
        vec3 tnd=mix(vec3(.58,.52,.47),vec3(.93,.90,.86),b*.5+c*.5);
        diffuseColor.rgb=mix(red,tnd,ten); hgt=a*.6+b*.5+c*.22;
      }
      float occ=mix(.30,1.,vS.w); diffuseColor.rgb*=mix(vec3(occ*occ,occ*occ*.92,occ*occ*.9),vec3(1.),.12);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = uKind<.5 ? .62 : mix(.44,.33,ten)+(1.-hgt)*.14;')
      .replace('#include <normal_fragment_maps>', `
      { vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition); vec3 r1=cross(sy,normal), r2=cross(normal,sx); float det=dot(sx,r1);
        float px=length(sx)+length(sy); float k=(uKind<.5?.0005:.0011)*smoothstep(.0012,.00025,px);
        vec3 g=sign(det)*(dFdx(hgt)*r1+dFdy(hgt)*r2)*k; normal=normalize(abs(det)*normal-g); }`)
      .replace('#include <emissivemap_fragment>', `
      { float fr=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),4.2); float o=vS.w;
        totalEmissiveRadiance+=vec3(.30,.44,.62)*fr*.30*o+uGlow*(uSel*(.05+fr*.9)); 
        if(uKind>.5) totalEmissiveRadiance+=vec3(.42,.035,.02)*uAct*uAct*.16*(1.-ten); }`);
  }
}
function material(p) {
  const u = { uC: { value: Array.from({ length: K }, () => new T.Vector4()) }, uCR: { value: new T.Matrix3() }, uSpine: { value: 0 }, uBulge: { value: 0 }, uAct: { value: 0 }, uSel: { value: 0 }, uKind: { value: p.kind === 'bone' ? 0 : TENDON.has(p.id) ? 2 : 1 }, uGlow: { value: new T.Color(0xff7f63) } };
  const m = new T.MeshStandardMaterial({ roughness: .5, metalness: 0 }); m.onBeforeCompile = s => inject(s, u); m.customProgramCacheKey = () => 'body';
  const d = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }); d.onBeforeCompile = s => inject(s, u, 1); d.customProgramCacheKey = () => 'bodyD';
  return { m, d, u };
}

// ---------- 読み込み ----------
const bytes = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < a.length; i++)a[i] = b.charCodeAt(i); return a; };
const limbs = {};
async function fetchJSON(url, size) {
  const r = await fetch(url); if (!r.ok) throw new Error(url);
  if (!r.body) return r.json();
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (; ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; $('waitb').style.width = Math.min(100, n / size * 100) + '%'; }
  return JSON.parse(await new Blob(parts).text());
}
async function loadLimb(name) {
  if (limbs[name]) return limbs[name];
  const js = await fetchJSON(name + '.json', name === 'arm' ? 2231297 : 2666305), g = new T.Group(), parts = {}; g.visible = false; root.add(g);
  for (const p of js.parts) {
    if (HIDE.has(p.id)) continue;
    const n = p.n, q = new Uint16Array(bytes(p.p).buffer), pos = new Float32Array(n * 3), rc = new Float32Array(n * 3), fib = new Float32Array(n * 3), st = new Float32Array(n * 3), jw = new Float32Array(n * 4), aob = bytes(p.a), ao = new Float32Array(n);
    for (let i = 0; i < n * 3; i++)pos[i] = p.lo[i % 3] + q[i] / 65535 * (p.hi[i % 3] - p.lo[i % 3]);
    let ten = p.t, len = 0, rm = 0;
    if (p.kind === 'muscle') { // 腱は両端から続く部分だけ
      const a = [], b = []; let m = 1; for (let k = 0; k < K; k++)a[k] = m = Math.min(m, p.t[k]); m = 1; for (let k = K - 1; k >= 0; k--)b[k] = m = Math.min(m, p.t[k]); ten = p.ten = a.map((x, k) => Math.max(x, b[k]));
      for (let k = 1; k < K; k++)len += Math.hypot(p.c[k * 3] - p.c[k * 3 - 3], p.c[k * 3 + 1] - p.c[k * 3 - 2], p.c[k * 3 + 2] - p.c[k * 3 - 1]); rm = Math.max(...p.r);
    }
    const sb = p.s && new Uint16Array(bytes(p.s).buffer), F = Math.sqrt(rm / .016);
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; let s = 0; ao[i] = aob[i] / 255;
      if (sb) {
        s = sb[i] / 65535; const f = s * (K - 1), k = Math.min(K - 2, Math.floor(f)), t = f - k, r = Math.max(.001, mix(p.r[k], p.r[k + 1], t));
        for (let j = 0; j < 3; j++) { rc[i * 3 + j] = mix(p.c[k * 3 + j], p.c[k * 3 + 3 + j], t); fib[i * 3 + j] = (pos[i * 3 + j] - rc[i * 3 + j]) / r * F; }
        // 繊維は長さ方向に走るので、縦(y)のずれは使わない
        if (Math.abs(p.c[1] - p.c[K * 3 - 2]) > len * .6) { fib[i * 3 + 1] = fib[i * 3 + 2]; fib[i * 3 + 2] = 0; } else { fib[i * 3] = fib[i * 3 + 1]; fib[i * 3 + 1] = fib[i * 3 + 2]; fib[i * 3 + 2] = 0; }
        st[i * 3] = s; st[i * 3 + 1] = mix(ten[k], ten[k + 1], t); st[i * 3 + 2] = s * len * 10;
      } else { rc[i * 3] = x; rc[i * 3 + 1] = y; rc[i * 3 + 2] = z; fib[i * 3] = x; fib[i * 3 + 1] = y; fib[i * 3 + 2] = z; }
      jw.set(weights(name, p, x, y, z, s), i * 4);
    }
    const geo = new T.BufferGeometry(), A = (k, a, d) => geo.setAttribute(k, new T.BufferAttribute(a, d));
    A('position', pos, 3); A('rc', rc, 3); A('fib', fib, 3); A('st', st, 3); A('jw', jw, 4); A('ao', ao, 1);
    geo.setIndex(new T.BufferAttribute(new Uint16Array(bytes(p.f).buffer), 1)); geo.computeVertexNormals();
    const mt = material(p), me = new T.Mesh(geo, mt.m); me.customDepthMaterial = mt.d; me.castShadow = me.receiveShadow = true; me.frustumCulled = false; g.add(me);
    parts[p.id] = { ...p, me, u: mt.u, pos, rc, st, jw, len, act: 0, show: 1, spine: SPINE.has(p.id) }; delete parts[p.id].f; delete parts[p.id].p;
  }
  return limbs[name] = { g, parts, list: Object.values(parts), J: JOINTS[name].map(j => ({ ...j, cv: new T.Vector3(...j.c), av: new T.Vector3(...j.axis).normalize() })) };
}

// ---------- 姿勢 ----------
let ex, L, phase = 0, playing = !matchMedia('(prefers-reduced-motion:reduce)').matches, speed = 1, bones = false, sel = null, focus = 0, loadV = .6, cur = [];
const V = () => new T.Vector3(), t1 = V(), t2 = V();
const turn = (p, i, w) => { const j = L.J[i]; return w ? p.sub(j.cv).applyAxisAngle(j.av, J.uJt.value[i] * w).add(j.cv) : p; };
const pt = (x, w) => { const p = x.isVector3 ? x.clone() : new T.Vector3(...x); for (let i = 0; i < 4; i++)turn(p, i, w[i]); return p; };
const prog = f => (1 - Math.cos(f * 2 * Math.PI)) / 2, up = f => { const x = clamp(Math.sin(f * 2 * Math.PI) / .7 + .5, 0, 1); return x * x * (3 - 2 * x); }; // 1=力を出して動かす側
const act = (m, f) => clamp(m[2](prog(f), up(f), ex.max || ex.loadName ? loadV : .5), .02, 1);
function spine(p) { // 起始と停止を結ぶ線にそって縮め、縮んだ分だけ太くする
  const c = k => new T.Vector3(p.c[k * 3], p.c[k * 3 + 1], p.c[k * 3 + 2]), A = c(0), B = c(K - 1), B1 = turn(turn(B.clone(), 1, 0), 2, 1);
  const d0 = B.clone().sub(A), d1 = B1.clone().sub(A), L0 = d0.length(), L1 = d1.length(), q = new T.Quaternion().setFromUnitVectors(d0.clone().normalize(), d1.clone().normalize());
  const m = p.ten.map(x => 1 - x); let sum = 0; const seg = []; for (let k = 1; k < K; k++) { seg[k] = (m[k] + m[k - 1]) / 2; sum += seg[k] / (K - 1); }
  const r = clamp((1 - L1 / L0) / sum, -.5, .5), t = [0]; for (let k = 1; k < K; k++)t[k] = t[k - 1] + (1 - seg[k] * r); const e = t[K - 1];
  p.u.uCR.value.setFromMatrix4(new T.Matrix4().makeRotationFromQuaternion(q)); p.q = q;
  for (let k = 0; k < K; k++) {
    const u = k / (K - 1), o = c(k).sub(t1.copy(A).addScaledVector(d0, u)).applyQuaternion(q), x = A.clone().addScaledVector(d1, t[k] / e).add(o);
    p.u.uC.value[k].set(x.x, x.y, x.z, 1 / Math.sqrt(1 - m[k] * r * .9));
  }
}
function pose() {
  const p = prog(phase), a = ex.pose(p); root.rotation.set(0, 0, 0); root.position.set(0, 0, 0);
  L.J.forEach((j, i) => { J.uJc.value[i].copy(j.cv); J.uJa.value[i].copy(j.av); J.uJt.value[i] = (a[j.key] || 0) * RAD; });
  if (a.root || ex.pin) {
    const i = L.J.findIndex(j => j.key === ex.pin), w = [0, 0, 0, 0]; for (let k = i + 1; k < 4; k++)w[k] = 1;
    const s = pt(L.J[i].cv, w); root.rotation.x = (a.root || 0) * RAD; root.position.copy(L.J[i].cv).sub(s.applyEuler(root.rotation));
  }
  root.updateMatrixWorld(true);
  const acts = {}; ex.mus.forEach((m, i) => { const v = act(m, phase); cur[i] = v; for (const id of m[0]) if (!(id in acts) || m[0].length === 1) acts[id] = v; });
  for (const q of L.list) {
    if (q.kind !== 'muscle') continue; q.act = acts[q.id] ?? .06;
    q.u.uAct.value = q.act; q.u.uBulge.value = q.act * (q.spine ? .30 : .16) - .02; q.u.uSpine.value = q.spine ? 1 : 0; if (q.spine) spine(q);
  }
}
function vertex(q, i) { // シェーダーと同じ変形をCPUで（ラベル位置とタップ判定用）
  const s = q.st[i * 3], b = Math.sin(Math.PI * s) ** 2 * (1 - q.st[i * 3 + 1]), k = 1 + q.u.uBulge.value * b, w = q.jw.subarray(i * 4, i * 4 + 4), c = t1.fromArray(q.rc, i * 3), p = t2.fromArray(q.pos, i * 3).sub(c).multiplyScalar(q.kind === 'muscle' ? k : 1);
  if (q.u.uSpine.value > .5) { const f = s * (K - 1), n = Math.min(K - 2, Math.floor(f)), a = q.u.uC.value[n], d = q.u.uC.value[n + 1], t = f - n; p.applyQuaternion(q.q).multiplyScalar(mix(a.w, d.w, t)); p.x += mix(a.x, d.x, t); p.y += mix(a.y, d.y, t); p.z += mix(a.z, d.z, t); }
  else { p.add(c); turn(p, 0, w[0]); turn(p, 1, w[1]); turn(p, 2, w[2]); }
  return root.localToWorld(turn(p, 3, w[3]).clone());
}
const jointW = i => [0, 1, 2, 3].map(k => k > i ? 1 : 0);
const joint = key => { const i = L.J.findIndex(j => j.key === key); return root.localToWorld(pt(L.J[i].cv, jointW(i))); };
const local = (x, w) => root.localToWorld(pt(x, w));
const SPOT = { // カメラの注目点
  wrist2: () => joint('elbow').lerp(joint('wrist'), .42), tri: () => local([-.19, 1.25, -.045], [0, 0, 0, 1]),
  quad: () => local([-.1, .66, .01], [0, 0, 0, 1]), ham: () => local([-.08, .63, -.05], [0, 0, 0, 1]),
  shin: () => joint('knee').lerp(joint('ankle'), .4), calf: () => local([-.075, .34, -.05], [0, 0, 1, 1]), heel: () => local([-.075, .13, -.05], [0, 0, 1, 1]) };

// ---------- カメラ ----------
const view = { yaw: 0, pitch: 0, dist: 2, at: V() }, want = { yaw: 0, pitch: 0, R: .3, zoom: 1, pan: V() }; let W = 1, H = 1, free = { t: 0, b: 0 };
function size() { W = innerWidth; H = innerHeight; R.setSize(W, H, false); cam.aspect = W / H; free.t = $('top').offsetHeight; free.b = $('bottom').offsetHeight; document.body.style.setProperty('--bh', free.b + 'px'); $('over').setAttribute('viewBox', `0 0 ${W} ${H}`); drawCharts(); }
function target() { const f = ex.focus[focus]; if (!f || !f[1]) return new T.Vector3(...ex.at); return typeof f[1] === 'string' ? (SPOT[f[1]] ? SPOT[f[1]]() : joint(f[1])) : local(f[1], [0, 0, ex.limb === 'leg' ? 1 : 0, 1]); }
function camera(dt) {
  const k = dt < 0 ? 1 : 1 - Math.exp(-dt * 7), h = Math.max(120, H - free.t - free.b), tan = Math.tan(cam.fov / 2 * RAD);
  const need = want.R * want.zoom / tan * Math.max(H / h, H / Math.min(W, 1100) * .82);
  view.yaw = mix(view.yaw, want.yaw, k); view.pitch = mix(view.pitch, want.pitch, k); view.dist = mix(view.dist, need, k); view.at.lerp(target().add(want.pan), k);
  const y = view.yaw * RAD, p = view.pitch * RAD; cam.position.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(view.dist).add(view.at); cam.lookAt(view.at);
  cam.setViewOffset(W, H, 0, (free.b - free.t) / 2, W, H); cam.updateMatrixWorld();
  rig.position.copy(view.at); rig.rotation.y = y;
  const c = key.shadow.camera, r = Math.max(.3, ex.R * 1.35); if (c.right !== r) { c.left = c.bottom = -r; c.right = c.top = r; c.near = .2; c.far = 5; c.updateProjectionMatrix(); }
}
const scr = v => { const p = v.clone().project(cam); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H, p.z]; };

// ---------- 重ねて出す線・ラベル ----------
let tags = [];
function makeTags() {
  $('tags').innerHTML = ''; tags = [];
  const add = (name, c, val, pos) => { const el = document.createElement('div'), b = document.createElement('b'); el.className = 'tag'; el.style.setProperty('--c', c); el.append(name + ' ', b); $('tags').append(el); tags.push({ el, b, val, pos, c, w: 0 }); };
  ex.mus.slice(0, 3).forEach((m, i) => { const ids = m[0].filter(x => L.parts[x]); add(m[1], i === 1 ? '#86cbdc' : '#ff7f63', () => Math.round(cur[i] * 100) + '%', () => anchor(ids)); });
  add(ex.joint, '#ffd9a0', () => ex.angle(prog(phase)).toFixed(0) + '°', () => joint(ex.jk));
  tags.forEach(t => { t.b.textContent = '100%'; t.w = Math.ceil(t.el.getBoundingClientRect().width) + 1; t.el.style.width = t.w + 'px'; });
}
function anchor(ids) { // 筋腹の頂点のうち、いちばん手前に出ているもの
  let best = null, bd = 1e9; for (const id of ids) { const q = L.parts[id]; q.mid ||= Array.from(q.act !== undefined ? q.st : []).reduce((a, _, i) => (i % 3 === 0 && Math.abs(q.st[i] - .5) < .1 && a.push(i / 3), a), []).filter((_, i, a) => i % Math.ceil(a.length / 24) === 0);
    for (const i of q.mid) { const p = vertex(q, i), d = p.distanceTo(cam.position); if (d < bd) { bd = d; best = p; } } } return best;
}
const JP = { elbow: ['shoulder', 'wrist'], shoulder: [null, 'elbow'], knee: ['hip', 'ankle'], ankle: ['knee', 'toe'] };
function overlay() {
  let s = ''; const [a, b] = JP[ex.jk], c = scr(joint(ex.jk)), P = a ? scr(joint(a)) : [c[0], c[1] + 100], Q = scr(joint(b));
  const u = v => { const x = v[0] - c[0], y = v[1] - c[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; }, r = Math.min(46, H * .05), A = u(P), B = u(Q);
  if (a) s += `<path d="M${P[0]} ${P[1]}L${c[0]} ${c[1]}" stroke="#86cbdc" stroke-width="2"/><circle cx="${P[0]}" cy="${P[1]}" r="5" fill="none" stroke="#86cbdc" stroke-width="2"/>`;
  // 肘・膝は「まっすぐ」からの曲がり角、肩は体の横からの開き
  const F = a && ex.jk !== 'ankle' ? [-A[0], -A[1]] : A; if (ex.jk !== 'ankle') s += `<path d="M${c[0]} ${c[1]}l${F[0] * r * 1.7} ${F[1] * r * 1.7}" stroke="#ffd9a0" stroke-width="1.5" stroke-dasharray="3 4"/><path d="M${c[0] + F[0] * r} ${c[1] + F[1] * r}A${r} ${r} 0 0 ${F[0] * B[1] - F[1] * B[0] > 0 ? 1 : 0} ${c[0] + B[0] * r} ${c[1] + B[1] * r}" fill="none" stroke="#ffd9a0" stroke-width="2.5"/>`;
  s += `<path d="M${c[0]} ${c[1]}L${Q[0]} ${Q[1]}" stroke="#ffd9a0" stroke-width="2"/><circle cx="${c[0]}" cy="${c[1]}" r="6" fill="#ffd9a0" stroke="#0f0d0d" stroke-width="2"/>`;
  const lo = free.t + 10, hi = H - free.b - 34, put = [];
  const mid = W / 2, g = Math.min(W * .47, 330);
  const it = tags.map(t => { const v = t.pos(); let p = v ? scr(v) : [0, -99]; if (t.sp && Math.hypot(p[0] - t.sp[0], p[1] - t.sp[1]) < 160 && t.val !== tags.at(-1).val) p = [mix(t.sp[0], p[0], .3), mix(t.sp[1], p[1], .3)]; t.sp = p; return { t, p }; }).filter(o => { const on = o.p[1] > free.t - 10 && o.p[1] < H - free.b + 10 && o.p[0] > 0 && o.p[0] < W; o.t.el.style.visibility = on ? '' : 'hidden'; return on; });
  it.sort((m, n) => m.p[0] - n.p[0]); it.forEach((o, i) => { if (o.t.side === undefined || o.t.side === null) o.t.side = i < it.length / 2 ? -1 : 1; });
  for (const sd of [-1, 1]) {
    const col = it.filter(o => o.t.side === sd).sort((m, n) => m.p[1] - n.p[1] + (ex.off ? ex.off[tags.indexOf(m.t)] - ex.off[tags.indexOf(n.t)] : 0)); let y = lo;
    for (const o of col) { o.y = Math.max(y, Math.min(hi, o.p[1] - 14 + (ex.off ? ex.off[tags.indexOf(o.t)] : -26))); y = o.y + 34; }
    for (let i = col.length - 1, y = hi; i >= 0; i--) { col[i].y = Math.min(col[i].y, y); y = col[i].y - 34; }
    for (const o of col) { const t = o.t; t.b.textContent = t.val(); const x = sd < 0 ? Math.max(8, mid - g) : Math.min(W - 8, mid + g) - t.w; t.sy = t.sy === undefined ? o.y : mix(t.sy, o.y, .25); t.el.style.transform = `translate(${x}px,${t.sy}px)`;
      const ex0 = sd < 0 ? x + t.w : x; s += `<path d="M${ex0} ${t.sy + 14}L${o.p[0]} ${o.p[1]}" stroke="#f5eee6" stroke-opacity=".75"/><circle cx="${o.p[0]}" cy="${o.p[1]}" r="4.5" fill="${t.c}" stroke="#0f0d0d" stroke-width="1.5"/>`; }
  }
  $('over').innerHTML = s;
}

// ---------- 上のグラフ ----------
function buildTop() {
  $('exname').textContent = ex.name;
  $('charts').innerHTML = ex.mus.slice(0, 2).map((m, i) => `<div class="chart"><div><span>${m[1]}</span><b id="cv${i}"></b></div><svg id="ch${i}" aria-hidden="true"></svg></div>`).join('');
  $('bars').innerHTML = ex.mus.slice(2).map((m, i) => `<div id="br${i}"><span>${m[1]}</span><em></em><i></i></div>`).join('');
}
function drawCharts() {
  if (!ex) return; [0, 1].forEach(i => {
    const el = $('ch' + i), w = el.clientWidth, h = 42; if (!w) return; let d = ''; for (let k = 0; k <= 60; k++) { const f = Math.min(.9999, k / 60); d += (k ? 'L' : 'M') + (f * w).toFixed(1) + ' ' + (h - 3 - act(ex.mus[i], f) * (h - 8)).toFixed(1); }
    const c = i ? '#86cbdc' : '#ff7f63'; el.innerHTML = `<path d="M0 ${h - 1}H${w}M${w / 2} 4V${h}" stroke="#ffffff2e"/><path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/><circle id="dt${i}" r="5" fill="${c}" stroke="#0f0d0d" stroke-width="2"/>`;
  });
}
function readouts() {
  [0, 1].forEach(i => { $('cv' + i).textContent = Math.round(cur[i] * 100) + '%'; const d = $('dt' + i), w = $('ch' + i).clientWidth; if (d) { d.setAttribute('cx', phase * w); d.setAttribute('cy', 39 - cur[i] * 34); } });
  ex.mus.slice(2).forEach((m, i) => { const e = $('br' + i), v = cur[i + 2]; e.children[1].textContent = Math.round(v * 100) + '%'; e.children[2].style.setProperty('--v', v); });
  $('phase').value = phase * 1000; if (sel) $('cact').textContent = '力の入り具合 ' + Math.round(sel.act * 100) + '%';
}

// ---------- 操作 ----------
const ICON = { pause: '<svg viewBox="0 0 18 18"><path d="M3 2h4v14H3zM11 2h4v14h-4z"/></svg>', play: '<svg viewBox="0 0 18 18"><path d="M4 1.5v15l12-7.5z"/></svg>' };
function setPlay(v) { playing = v; $('play').innerHTML = v ? ICON.pause : ICON.play; $('play').setAttribute('aria-label', v ? '一時停止' : '再生'); }
function setFocus(i) { focus = i; const f = ex.focus[i]; want.yaw = f[3] ?? ex.yaw; want.pitch = ex.pitch; want.R = f[2] || ex.R; want.zoom = 1; want.pan.set(0, 0, 0); while (want.yaw - view.yaw > 180) want.yaw -= 360; while (want.yaw - view.yaw < -180) want.yaw += 360; [...$('focus').children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); tags.forEach(t => t.side = null); clearTimeout(settle); settle = setTimeout(() => tags.forEach(t => t.side = null), 700); }
function select(q) {
  sel = q; const I = q && INFO[q.id]; $('card').hidden = !q; if (!q) return;
  $('cname').textContent = I ? I[0] : q.kind === 'bone' ? '骨' : 'その他の筋・腱'; $('cread').textContent = I ? I[1] : ''; $('cdesc').textContent = I ? I[2] : '';
}
function setLoad() { loadV = $('load').value / 100; $('loadv').textContent = ex.loadName ? ex.loadName(loadV) : Math.round(ex.max * loadV) + ex.unit; drawCharts(); }
let ticket = 0, settle = 0;
async function setEx(id) {
  const n = ++ticket, e = EX.find(x => x.id === id) || EX[0]; if (!limbs[e.limb]) { $('waitb').style.width = 0; $('wait').classList.remove('done'); }
  let l; try { l = await loadLimb(e.limb); } catch (err) { console.error(err); if (n === ticket) { $('wait').classList.remove('done'); $('waitt').textContent = '読み込めませんでした。電波のよい所で開き直してください'; } return; }
  if (n !== ticket) return; const first = !ex; ex = e; L = l; for (const k in limbs) limbs[k].g.visible = limbs[k] === l; phase = 0; cur = []; select(null);
  buildTop(); $('endA').textContent = e.ends[0]; $('endB').textContent = e.ends[1]; $('endC').textContent = e.ends[0]; $('phase').setAttribute('aria-valuetext', e.ends.join('から'));
  $('focus').innerHTML = e.focus.map((f, i) => `<button data-i="${i}">${f[0]}</button>`).join(''); [...$('chips').children].forEach(b => { const on = b.dataset.id === e.id; b.setAttribute('aria-pressed', on); if (on) $('chips').scrollTo({ left: b.offsetLeft - ($('chips').clientWidth - b.offsetWidth) / 2, behavior: first ? 'auto' : 'smooth' }); });
  $('loadn').textContent = e.loadName ? 'きつさ' : '重さ';
  size(); makeTags(); setLoad(); pose(); setFocus(0); if (first) { view.yaw = want.yaw; } camera(-1); store.set('body-ex', e.id); history.replaceState(null, '', '#' + e.id); $('wait').classList.add('done');
}
$('chips').innerHTML = EX.map(e => `<button data-id="${e.id}"><img src="thumb/${e.id}.webp" alt="" width="42" height="42">${e.name}</button>`).join('');
$('chips').onclick = e => { const b = e.target.closest('button'); b && setEx(b.dataset.id); };
$('focus').onclick = e => { const b = e.target.closest('button'); b && setFocus(+b.dataset.i); };
$('play').onclick = () => setPlay(!playing);
$('slow').onclick = () => { speed = speed === 1 ? .35 : 1; $('slow').setAttribute('aria-pressed', speed !== 1); };
$('bone').onclick = () => { bones = !bones; $('bone').setAttribute('aria-pressed', bones); };
$('phase').oninput = e => { setPlay(false); phase = Math.min(.9999, e.target.value / 1000); };
$('load').oninput = () => { setLoad(); store.set('body-load', $('load').value); };
$('cardx').onclick = () => select(null);
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (ex && h !== ex.id && EX.some(e => e.id === h)) setEx(h); });
addEventListener('keydown', e => { if (e.target.matches('input,button')) return; if (e.key === ' ') { e.preventDefault(); setPlay(!playing); } if (e.key === 'ArrowLeft') want.yaw -= 15; if (e.key === 'ArrowRight') want.yaw += 15; });

const fingers = new Map(); let moved = 0, pinch = 0;
cv.onpointerdown = e => { try { cv.setPointerCapture(e.pointerId); } catch { } fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = 0; pinch = 0; };
cv.onpointermove = e => {
  const o = fingers.get(e.pointerId); if (!o) return; const dx = e.clientX - o[0], dy = e.clientY - o[1]; o[0] = e.clientX; o[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
  if (fingers.size === 1) { want.yaw -= dx * .45; want.pitch = clamp(want.pitch + dy * .35, -70, 80); }
  else { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) want.zoom = clamp(want.zoom * pinch / d, .3, 2.2); pinch = d; const k = view.dist * Math.tan(13 * RAD) / H; want.pan.addScaledVector(t1.setFromMatrixColumn(cam.matrixWorld, 0), -dx * k).addScaledVector(t2.setFromMatrixColumn(cam.matrixWorld, 1), dy * k); }
};
cv.onpointerup = cv.onpointercancel = e => { const had = fingers.delete(e.pointerId); pinch = 0; if (had && !fingers.size && moved < 8 && e.type === 'pointerup' && ex) pick(e.clientX, e.clientY); else if (had && !fingers.size && moved >= 8) tags.forEach(t => t.side = null); };
cv.addEventListener('wheel', e => { e.preventDefault(); want.zoom = clamp(want.zoom * Math.exp(e.deltaY * .001), .3, 2.2); }, { passive: false });
function pick(x, y) { // 変形後の三角形に光線を当てて、手前の部品を選ぶ
  const ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam); let best = null, bd = 1e9; const h = V();
  for (const q of L.list) {
    if (bones && q.kind === 'muscle') continue; const n = q.pos.length / 3, v = []; for (let i = 0; i < n; i++)v[i] = vertex(q, i); const ix = q.me.geometry.index.array;
    for (let i = 0; i < ix.length; i += 3) if (ray.ray.intersectTriangle(v[ix[i]], v[ix[i + 1]], v[ix[i + 2]], false, h)) { const d = h.distanceTo(ray.ray.origin); if (d < bd) { bd = d; best = q; } }
  }
  select(best && best !== sel ? best : null);
}

// ---------- 毎フレーム ----------
let last = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; if (!ex) return;
  if (playing && !document.hidden) phase = (phase + dt * speed / 4.4) % 1;
  pose();
  for (const q of L.list) {
    const to = q.kind === 'muscle' && bones ? .1 : 1; if (q.show !== to) { q.show = Math.abs(q.show - to) < .02 ? to : mix(q.show, to, 1 - Math.exp(-dt * 9)); const m = q.me.material, tr = q.show < 1; if (m.transparent !== tr) { m.transparent = tr; m.depthWrite = !tr; q.me.castShadow = !tr; m.needsUpdate = true; } m.opacity = q.show; }
    q.u.uSel.value = mix(q.u.uSel.value, q === sel ? 1 : 0, .2);
  }
  camera(dt); R.render(scene, cam); overlay(); readouts();
}
addEventListener('resize', () => { if (ex) { size(); tags.forEach(t => t.side = null); } });
$('load').value = store.get('body-load') ?? 60; setPlay(playing);
window.__body = { set: (p, y, z) => { setPlay(false); phase = p; if (y !== undefined) { want.yaw = y; } if (z) want.zoom = z; pose(); camera(-1); }, setEx };
setEx(location.hash.slice(1) || store.get('body-ex') || 'curl'); requestAnimationFrame(frame);
