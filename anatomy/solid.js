// 立体の骨・筋肉を、写真に合わせて曲げ、陰影をつけて描く（WebGL2）。データは solid/<部位>.json
//   Solid.load(id) → 形。 new Solid.Scene(形, 曲げる関数, 拡大率, box, k) → .compose(表示中の層, 選択) は canvas、.pick(x, y) は重なる組織、.bounds(id)
{
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), cache = {};
// 面を4つに分けてなめらかにする（Loop 分割）
function smooth(g) {
  const { pos, tri, ten, axis } = g, n = pos.length / 3, edge = new Map(), key = (a, b) => a < b ? a * 65536 + b : b * 65536 + a;
  for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) { const a = tri[t + k], b = tri[t + (k + 1) % 3], c = tri[t + (k + 2) % 3], q = key(a, b), e = edge.get(q); if (e) { e.d = c; e.n++; } else edge.set(q, { a, b, c, d: -1, n: 1, i: n + edge.size }); }
  const m = n + edge.size, P = new Float32Array(m * 3), T = new Float32Array(m), A = new Float32Array(m * 3), sum = new Float32Array(n * 3), deg = new Uint16Array(n), rim = new Float32Array(n * 3), rn = new Uint8Array(n);
  for (const e of edge.values()) {
    for (let k = 0; k < 3; k++) {
      const a = pos[e.a * 3 + k], b = pos[e.b * 3 + k]; sum[e.a * 3 + k] += b; sum[e.b * 3 + k] += a; if (e.n !== 2) { rim[e.a * 3 + k] += b; rim[e.b * 3 + k] += a; }
      P[e.i * 3 + k] = e.n === 2 ? (a + b) * .375 + (pos[e.c * 3 + k] + pos[e.d * 3 + k]) * .125 : (a + b) / 2; A[e.i * 3 + k] = (axis[e.a * 3 + k] + axis[e.b * 3 + k]) / 2;
    }
    deg[e.a]++; deg[e.b]++; if (e.n !== 2) { rn[e.a]++; rn[e.b]++; } T[e.i] = (ten[e.a] + ten[e.b]) / 2;
  }
  for (let i = 0; i < n; i++) {
    const d = deg[i], w = d === 3 ? .1875 : .375 / d; T[i] = ten[i];
    for (let k = 0; k < 3; k++) { const p = pos[i * 3 + k]; P[i * 3 + k] = rn[i] === 2 ? p * .75 + rim[i * 3 + k] * .125 : rn[i] || !d ? p : p * (1 - d * w) + sum[i * 3 + k] * w; A[i * 3 + k] = axis[i * 3 + k]; }
  }
  const F = new Uint32Array(tri.length * 4); for (let t = 0; t < tri.length; t += 3) { const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]], x = edge.get(key(a, b)).i, y = edge.get(key(b, c)).i, z = edge.get(key(c, a)).i; F.set([a, x, z, x, b, y, z, y, c, x, y, z], t * 4); }
  return { pos: P, tri: F, ten: T, axis: A, items: g.items.map(i => ({ ...i, from: i.from * 4, count: i.count * 4 })) };
}
async function load(id) {
  return cache[id] ??= (async () => {
    const r = await fetch(`solid/${id}.json`); if (!r.ok) throw Error('solid ' + r.status); const j = await r.json();
    const pos = Float32Array.from(new Int16Array(bytes(j.pos).buffer), v => v / j.unit), ten = Float32Array.from(bytes(j.tendon), v => v / 255), axis = Float32Array.from(new Int8Array(bytes(j.axis).buffer), v => v / 127);
    return smooth({ pos, ten, axis, tri: new Uint16Array(bytes(j.index).buffer), items: j.items });
  })().catch(e => { delete cache[id]; throw e; });
}

const LOOK = { bone: [.76, .665, .50], muscle: [.50, .075, .05], tendon: [.83, .79, .70], ligament: [.66, .60, .47], nerve: [.80, .56, .09], artery: [.62, .035, .03], vein: [.085, .16, .42] }, KIND = Object.keys(LOOK);
const LAMPS = 40, MAP = 1024;
const HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2DShadow;\n';
const VS = HEAD + `layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec4 a;layout(location=3) in vec3 r;uniform mat4 cam,sun;uniform float off;out vec3 N,R;out vec4 A,L;invariant gl_Position;
void main(){gl_Position=cam*vec4(p,1.);N=n;R=r;A=a;L=sun*vec4(p+n*off,1.);}`;
const DEPTH = HEAD + 'void main(){}';
const LIT = HEAD + `in vec3 N;in vec4 L;uniform vec3 dir;uniform sampler2DShadow map;uniform float gain;out vec4 o;void main(){vec3 n=normalize(N);if(n.z<0.)n=-n;float d=dot(n,dir);vec3 q=L.xyz*.5+.5;float s=d>0.?texture(map,vec3(q.xy,q.z-.0015)):0.;o=vec4(s*gain*smoothstep(0.,.25,d));}`;
const SKIN = HEAD + `in vec3 N,R;in vec4 A,L;uniform vec3 tint,tendon,key;uniform sampler2D ao;uniform sampler2DShadow map;uniform int kind;uniform float hot,pale,alpha,tone;out vec4 o;
float h(vec3 p){p=fract(p*.3183+vec3(.1,.17,.13));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fibre(vec3 p,vec3 a){vec3 q=p-a*dot(p,a)*.965;return noise(q*.42)*.5+noise(q*.95+9.)*.32+noise(q*2.1+31.)*.18;}
void main(){
  vec3 n=normalize(N);if(n.z<0.)n=-n;vec3 a=normalize(A.xyz+1e-4);float t=smoothstep(.25,.75,A.w+(noise(R*.12)-.5)*.35);
  bool strand=kind==1||kind==2;float e=.6,f,fx,fy;vec3 c;
  if(strand){f=fibre(R,a);fx=fibre(R+vec3(e,0,0),a)-f;fy=fibre(R+vec3(0,e,0),a)-f;}
  else if(kind==3){f=fibre(R*1.2,a);fx=fibre(R*1.2+vec3(e,0,0),a)-f;fy=fibre(R*1.2+vec3(0,e,0),a)-f;}
  else if(kind==0){f=noise(R*.05)*.5+noise(R*.19)*.3+noise(R*.7)*.2;fx=(noise((R+vec3(e,0,0))*.55)-noise(R*.55))*.35;fy=(noise((R+vec3(0,e,0))*.55)-noise(R*.55))*.35;}
  else{f=noise(R*.15);fx=fy=0.;}
  float bump=kind==1?1.15:kind==2?mix(1.,.45,t):kind==3?.6:.35;n=normalize(n-vec3(fx,fy,0.)*bump);
  c=strand?mix(vec3(tint*(kind==2?1.:1.)),tendon,kind==2?t:0.):tint;
  if(kind==2)c=mix(vec3(.50,.075,.05),tendon,t);
  float m=strand?1.-(kind==2?t:0.):0.;c*=mix(.86+.28*f,.52+.96*f,m);c=mix(c,c*vec3(1.25,1.9,1.9)+vec3(.03,.012,.01),m*smoothstep(.62,.85,f)*.5);
  if(kind==0)c=mix(c*vec3(.86,.78,.68),c*1.06,smoothstep(.25,.7,f));
  float occ=texelFetch(ao,ivec2(gl_FragCoord.xy),0).r;occ=clamp(occ*1.12,0.,1.);
  vec3 q=L.xyz*.5+.5;float s=0.;for(int i=-1;i<2;i++)for(int j=-1;j<2;j++)s+=texture(map,vec3(q.xy+vec2(i,j)/1024.*1.3,q.z-.002));s/=9.;
  float d=max(0.,dot(n,key)),amb=occ*occ*.75+occ*.25;
  // 光が当たらない所は、組織の色が濃くにじむ
  vec3 lit=c*(amb*(.40+.16*n.z)+s*d*.72)*mix(vec3(1.),vec3(1.,.93,.88),1.-occ);
  vec3 half_=normalize(key+vec3(0,0,1));float g=kind==0?14.:kind==1?22.:34.,w=kind==0?.05:kind==1?.13:kind==4?.2:.17;
  lit+=pow(max(0.,dot(n,half_)),g)*w*(.35+.65*s)*occ;lit+=pow(1.-n.z,3.)*.05*occ;
  lit=lit*mix(1.,1.3,hot);float y=dot(lit,vec3(.3,.55,.15));lit=mix(lit,vec3(y)*vec3(1.04,1.,.93)*.36,pale);
  lit=lit*(1.+lit*.12)/(1.+lit*.35)*1.22;o=vec4(pow(clamp(lit,0.,1.),vec3(1./2.2)),1.)*alpha;}`;
let G; // 描く道具は1つを使い回す
function tools() {
  if (G && !G.gl.isContextLost()) return G;
  const cv = document.createElement('canvas'), gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }); if (!gl) throw Error('WebGL2 が使えません');
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
  const map = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, map); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, MAP, MAP);
  for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const dark = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, dark); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0); gl.drawBuffers([gl.NONE]);
  return G = { cv, gl, map, dark, depth: prog(VS, DEPTH), lit: prog(VS, LIT), skin: prog(VS, SKIN), aoTex: null, aoFb: gl.createFramebuffer(), rb: gl.createRenderbuffer(), size: '', vao: gl.createVertexArray(), buf: [0, 1, 2, 3, 4].map(() => gl.createBuffer()), owner: null };
}

class Scene {
  constructor(g, bend, scale, box, k) {
    const n = g.pos.length / 3, P = this.pos = new Float32Array(n * 3), N = this.nor = new Float32Array(n * 3), { tri } = g; Object.assign(this, { g, box, k });
    for (let i = 0; i < n; i++) { const q = bend([g.pos[i * 3], g.pos[i * 3 + 1]]); P[i * 3] = q[0]; P[i * 3 + 1] = q[1]; P[i * 3 + 2] = g.pos[i * 3 + 2] * scale; }
    for (let t = 0; t < tri.length; t += 3) { const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const i of [a, b, c]) { N[i] += x; N[i + 1] += y; N[i + 2] += z; } }
    let out = 0; for (let i = 0; i < n * 3; i++) out += P[i] * N[i]; out = out < 0 ? -1 : 1; // 左右を裏返した写真でも、面の向きを外側にそろえる
    for (let i = 0; i < n * 3; i += 3) { const l = (Math.hypot(N[i], N[i + 1], N[i + 2]) || 1) * out; N[i] /= l; N[i + 1] /= -l; N[i + 2] /= l; } // 画面の下向きを、光の計算では上向きにそろえる
    this.unit = scale; let r = 0; const c = [box.x + box.w / 2, box.y + box.h / 2]; for (let i = 0; i < n * 3; i += 3) r = Math.max(r, Math.hypot(P[i] - c[0], P[i + 1] - c[1], P[i + 2])); this.c = c; this.r = r;
    // 画像の外は描かなくてよいので、影の範囲も図の大きさに合わせる
    this.r = Math.min(r, Math.hypot(box.w, box.h) * .75);
  }
  has(id) { return this.g.items.some(i => i.id === id && i.count); }
  upload(t) {
    const { gl } = t, n = this.pos.length / 3, q = new Float32Array(this.pos); for (let i = 1; i < n * 3; i += 3) q[i] = -q[i];
    const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) { a.set(this.g.axis.subarray(i * 3, i * 3 + 3), i * 4); a[i * 4 + 3] = this.g.ten[i]; }
    gl.bindVertexArray(t.vao); [[q, 3], [this.nor, 3], [a, 4], [this.g.pos, 3]].forEach(([d, s], i) => { gl.bindBuffer(gl.ARRAY_BUFFER, t.buf[i]); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, t.buf[4]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.g.tri, gl.STATIC_DRAW); t.owner = this;
  }
  // 光の向き d から見た行列（列優先）
  from(d) {
    const s = 1 / this.r, up = Math.abs(d[1]) < .9 ? [0, 1, 0] : [1, 0, 0]; let x = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]]; const l = Math.hypot(...x); x = x.map(v => v / l);
    const y = [d[1] * x[2] - d[2] * x[1], d[2] * x[0] - d[0] * x[2], d[0] * x[1] - d[1] * x[0]], c = [this.c[0], -this.c[1], 0], at = v => -(v[0] * c[0] + v[1] * c[1]) * s;
    return [x[0] * s, y[0] * s, -d[0] * s * .5, 0, x[1] * s, y[1] * s, -d[1] * s * .5, 0, x[2] * s, y[2] * s, -d[2] * s * .5, 0, at(x), at(y), -at(d) * .5, 1];
  }
  compose(on, sel) {
    const t = tools(), { gl } = t, { box, k } = this, lim = Math.min(3000, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)), W0 = Math.ceil(box.w * k), H0 = Math.ceil(box.h * k), ss = Math.min(2, lim / Math.max(W0, H0)), W = Math.round(W0 * ss), H = Math.round(H0 * ss);
    const list = this.g.items.filter(i => i.count && (on.has(layer(i)) || i.id === sel)), draw = l => { for (const i of l) gl.drawElements(gl.TRIANGLES, i.count, gl.UNSIGNED_INT, i.from * 4); };
    if (t.owner !== this) this.upload(t);
    gl.bindVertexArray(t.vao); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.depthMask(true); gl.disable(gl.BLEND);
    if (t.size !== W + 'x' + H) {
      t.size = W + 'x' + H; t.key = ''; t.cv.width = W; t.cv.height = H; if (t.aoTex) gl.deleteTexture(t.aoTex); t.aoTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t.aoTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindRenderbuffer(gl.RENDERBUFFER, t.rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H); gl.bindFramebuffer(gl.FRAMEBUFFER, t.aoFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.aoTex, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.rb);
    }
    const cam = [2 / box.w, 0, 0, 0, 0, 2 / box.h, 0, 0, 0, 0, -.5 / this.r, 0, -2 * box.x / box.w - 1, 2 * box.y / box.h + 1, 0, 1], off = this.unit * 1.6;
    const shade = m => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.dark); gl.viewport(0, 0, MAP, MAP); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(t.depth.p); gl.uniformMatrix4fv(t.depth.u.cam, false, m); draw(list); };
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.map);
    // やわらかい影：空の40方向から光を当て、届いた割合を足し合わせる
    const id = list.map(i => i.id + i.layer).join();
    if (t.key !== id || t.for !== this) {
      gl.bindTexture(gl.TEXTURE_2D, t.map); gl.bindFramebuffer(gl.FRAMEBUFFER, t.aoFb); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.useProgram(t.depth.p); gl.uniformMatrix4fv(t.depth.u.cam, false, cam); gl.colorMask(false, false, false, false); draw(list); gl.colorMask(true, true, true, true);
      for (let i = 0; i < LAMPS; i++) {
        const u = (i + .5) / LAMPS, a = i * 2.39996, s = Math.sqrt(u) * .97, d = [Math.cos(a) * s, Math.sin(a) * s, Math.sqrt(1 - s * s)], m = this.from(d); shade(m);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.aoFb); gl.viewport(0, 0, W, H); gl.depthMask(false); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); const { p, u: q } = t.lit; gl.useProgram(p); gl.uniformMatrix4fv(q.cam, false, cam); gl.uniformMatrix4fv(q.sun, false, m); gl.uniform3fv(q.dir, d); gl.uniform1f(q.off, off); gl.uniform1f(q.gain, 1 / LAMPS); gl.uniform1i(q.map, 0); draw(list);
      }
      t.key = id; t.for = this;
    }
    const key = [-.44, .56, .70], m = this.from(key); shade(m);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.depthMask(true); gl.clearColor(0, 0, 0, 0);
    // 既定の画面には奥行きがあるので、そのまま使う
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); const { p, u } = t.skin; gl.useProgram(p); gl.uniformMatrix4fv(u.cam, false, cam); gl.uniformMatrix4fv(u.sun, false, m); gl.uniform3fv(u.key, key); gl.uniform1f(u.off, off); gl.uniform1i(u.map, 0); gl.uniform1i(u.ao, 1); gl.uniform3fv(u.tendon, LOOK.tendon); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t.aoTex);
    const put = (i, alpha, pale) => { gl.uniform3fv(u.tint, LOOK[i.layer]); gl.uniform1i(u.kind, KIND.indexOf(i.layer)); gl.uniform1f(u.hot, i.id === sel ? 1 : 0); gl.uniform1f(u.pale, pale); gl.uniform1f(u.alpha, alpha); draw([i]); };
    gl.disable(gl.BLEND); for (const i of list) put(i, 1, sel && i.id !== sel ? .7 : 0);
    if (sel) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.depthFunc(gl.GREATER); for (const i of list) if (i.id === sel) put(i, .24, 0); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); } // 奥に隠れた部分は透かして見せる
    const o = document.createElement('canvas'); o.width = W0; o.height = H0; const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(t.cv, 0, 0, W0, H0); if (gl.getError()) throw Error('描画に失敗しました'); return o;
  }
  // (x, y) の近くに重なっている組織を、手前から順に
  pick(x, y, near, on, sel) {
    const P = this.pos, { tri } = this.g, spots = [[0, 0]]; for (const r of [.5, 1]) for (let a = 0; a < 8; a++) spots.push([Math.cos(a * Math.PI / 4) * near * r, Math.sin(a * Math.PI / 4) * near * r]);
    const got = new Map();
    for (const i of this.g.items) if (on.has(layer(i)) || i.id === sel) for (let t = i.from; t < i.from + i.count; t += 3) {
      const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3, ax = P[a], ay = P[a + 1], bx = P[b], by = P[b + 1], cx = P[c], cy = P[c + 1]; if (Math.min(ax, bx, cx) > x + near || Math.max(ax, bx, cx) < x - near || Math.min(ay, by, cy) > y + near || Math.max(ay, by, cy) < y - near) continue;
      const D = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (!D) continue;
      spots.forEach(([dx, dy], s) => { const X = x + dx, Y = y + dy, u = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / D, v = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / D; if (u < 0 || v < 0 || u + v > 1) return; const ring = s ? s < 9 ? 1 : 2 : 0, z = u * P[a + 2] + v * P[b + 2] + (1 - u - v) * P[c + 2], o = got.get(i.id); if (!o || ring < o[0] || ring === o[0] && z > o[1]) got.set(i.id, [ring, z]); });
    }
    return [...got].sort((a, b) => a[1][0] - b[1][0] || b[1][1] - a[1][1]).map(e => e[0]);
  }
  bounds(id) { let b = [1e9, 1e9, -1e9, -1e9]; for (const i of this.g.items) if (i.id === id) for (let t = i.from; t < i.from + i.count; t++) { const v = this.g.tri[t] * 3, x = this.pos[v], y = this.pos[v + 1]; b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; } return b; }
}
const layer = i => i.layer === 'artery' || i.layer === 'vein' ? 'vessel' : i.layer;
window.Solid = { load, Scene };
}
