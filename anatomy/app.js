// 本体：写真の表示、目印の検出と手直し、重ね描き、タップ。部位ごとの内容は parts/ にある。
{
const $ = id => document.getElementById(id), svg = $('svg');
const COLOR = { bone: '--bone', muscle: '--muscle', tendon: '--tendon', ligament: '--ligament', nerve: '--nerve', organ: '--organ', vessel: '--vessel', vein: '--vein', artery: '--artery' };
const TINT = { lung: '#f2a9a4', heart: '#cf4a3d', liver: '#8f3d30', stomach: '#eba28c', gut: '#f0b29c', colon: '#d99b72', kidney: '#a5443b', gall: '#7f9a4a', pancreas: '#ecc98c', bladder: '#f0c8a8', gland: '#c97764', airway: '#e8dccb', eye: '#fbfaf5', iris: '#4d3322' };
const paint = t => TINT[t] ?? `var(${COLOR[t]})`;
const EDGE = { bone: '#8b7446', muscle: '#6d1410', tendon: '#14506b', ligament: '#4a2486', nerve: '#6b4e00', organ: '#6b2a22', vein: '#16265c', artery: '#5e0a0a' };
let photoCv = null, part = PARTS[0], lm = [], size = [1, 1], shapes = [], view, sel, here = [], editing = false, photoUrl, job = 0, job0 = 0, girth = null, real = true, scene, made, art, geo = null, body = null;
const on = new Set(['bone', 'muscle', 'tendon', 'vessel', 'organ']);
const layerOf = id => shapes.find(s => s.id === id)?.layer;
const toneOf = id => { const s = shapes.find(s => s.id === id); return s?.tone ?? s?.layer; };

// ---- 描画 ----
function draw() {
  shapes = part.build(lm, girth);
  if (real && geo) { // 立体があるときは、立体に含まれる組織だけを扱う
    const ids = new Map(geo.items.map(i => [i.id, i.layer])); shapes = shapes.filter(s => ids.has(s.id)); for (const s of shapes) ids.delete(s.id);
    for (const [id, l] of ids) shapes.push({ id, layer: l === 'artery' || l === 'vein' ? 'vessel' : l, tone: l, shapes: [] });
  }
  $('frame').setAttribute('width', size[0]); $('frame').setAttribute('height', size[1]);
  const px = Math.max(size[0], size[1]) / 1300;
  $('over').innerHTML = shapes.filter(s => on.has(s.layer) || s.id === sel).map(s => {
    const c = paint(s.tone ?? s.layer), e = EDGE[s.tone ?? s.layer] ?? EDGE.organ, hot = s.id === sel;
    const edge = (hot ? 3.4 : 1.6) * px;
    return `<g class="s${sel && !hot ? ' dim' : ''}" data-id="${s.id}">` + s.shapes.map(q => q.w
      ? `<path d="${q.d}" fill="none" stroke="${hot ? '#fff' : e}" stroke-width="${q.w + edge * 2}"/><path d="${q.d}" fill="none" stroke="${c}" stroke-width="${q.w}"/>`
      : `<path d="${q.d}" fill="${c}" fill-opacity="${q.sheer ? (hot ? .7 : .42) : 1}" stroke="${hot ? '#fff' : e}" stroke-width="${edge}"/>`).join('') + '</g>';
  }).join('');
  const live = real && !editing;
  $('over').style.opacity = live ? 0 : editing ? .55 : $('alpha').value / 100; // リアル表示でもタップの判定に使う
  if (live) {
    const key = JSON.stringify([part.id, lm, girth]);
    if (key !== made) { const o = part.outline(lm, girth); scene = RealView.build(shapes, o, o.mm); made = key; body = null; }
    if (geo && !body) try { const b = part.bend(lm); body = new Solid.Scene(geo, b.f, b.k, scene.box, scene.k); } catch (e) { noSolid(e); }
    try { art = body ? solidArt() : RealView.compose(scene, on, sel); } catch (e) { noSolid(e); return draw(); }
  } else art = null;
  overlay();
}
// 立体が使えない端末では、これまでの絵に戻す
function noSolid(e) { console.error(e); geo = body = null; made = ''; }
// 皮膚を開いた窓の中に、立体の絵を置く
function solidArt() {
  const { base, k, mm } = scene, w = base.c.width, h = base.c.height, top = document.createElement('canvas'), out = document.createElement('canvas'); top.width = out.width = w; top.height = out.height = h;
  const t = top.getContext('2d'), g = out.getContext('2d'); t.shadowColor = 'rgba(20,4,2,.75)'; t.shadowBlur = mm * k * 2.4; t.shadowOffsetX = mm * k * .7; t.shadowOffsetY = mm * k * .9; t.drawImage(body.compose(on, sel), 0, 0); t.shadowColor = 'transparent';
  t.globalCompositeOperation = 'destination-in'; t.drawImage(base.hole, 0, 0); g.drawImage(base.c, 0, 0); g.drawImage(top, 0, 0); return out;
}
// 部位の立体データを読む。届くまではこれまでの絵を出しておく
async function fetchSolid() {
  geo = body = null; const p = part; if (!p.solid) return;
  try { const g = await Solid.load(p.id); if (part !== p) return; geo = g; if (sel && !g.items.some(i => i.id === sel)) sel = null; draw(); show(); list(); } catch (e) { console.warn(e); }
}
// リアル表示の絵を、いまの拡大位置に合わせて画面へ写す
function blit() {
  const c = $('real'), r = $('stage').getBoundingClientRect(), dpr = Math.min(3, devicePixelRatio || 1), w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d'), m = svg.getScreenCTM(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); if (!art || !m) return;
  g.setTransform(m.a * dpr, 0, 0, m.d * dpr, (m.e - r.left) * dpr, (m.f - r.top) * dpr);
  g.beginPath(); g.rect(0, 0, ...size); g.save(); g.clip(); g.globalAlpha = $('alpha').value / 100; g.imageSmoothingQuality = 'high';
  g.drawImage(art, scene.box.x, scene.box.y, art.width / scene.k, art.height / scene.k); g.restore();
}
// 拡大率に左右されない大きさで描くもの（名札と目印）
function overlay() {
  const m = svg.getScreenCTM(); if (!m || !m.a) return;
  blit();
  const k = 1 / m.a;
  const g = sel && !editing && $('over').querySelector(`[data-id="${sel}"]`);
  $('tag').innerHTML = '';
  if (g) {
    const s = body && real && body.bounds(sel), b = s ? { x: s[0], y: s[1], width: s[2] - s[0], height: s[3] - s[1] } : g.getBBox(), name = part.info[sel].name, w = (name.length * 15 + 20) * k, h = 28 * k;
    const x = Math.max(view.x + 4 * k, Math.min(view.x + view.w - w - 4 * k, b.x + b.width / 2 - w / 2));
    const y = Math.max(view.y + 6 * k, b.y - h - 8 * k);
    $('tag').innerHTML = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${6 * k}"/><text x="${x + w / 2}" y="${y + 19.5 * k}" font-size="${15 * k}" text-anchor="middle">${name}</text>`;
    $('tag').style.pointerEvents = 'none';
  }
  $('dots').innerHTML = !editing ? '' : lm.map((p, i) => {
    const big = part.anchors.includes(i);
    return `<circle data-i="${i}" cx="${p[0]}" cy="${p[1]}" r="${(big ? 13 : 8) * k}" fill="${big ? '#ffd438' : '#fff'}" stroke="#093239" stroke-width="${2.5 * k}"><title>${part.points[i]}</title></circle>`;
  }).join('');
}
function setView(v) { view = v; for (const s of [svg, $('back')]) s.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`); overlay(); }
const fit = () => setView({ x: 0, y: 0, w: size[0], h: size[1] });
function focusOn() { // 写った手が小さいときは寄って表示する
  const xs = lm.map(p => p[0]), ys = lm.map(p => p[1]);
  // 写真の外にはみ出した分は数えない
  const cut = (v, max) => Math.max(0, Math.min(max, v)), x0 = cut(Math.min(...xs), size[0]), y0 = cut(Math.min(...ys), size[1]), w = cut(Math.max(...xs), size[0]) - x0, h = cut(Math.max(...ys), size[1]) - y0;
  if (w < size[0] * .04 || h < size[1] * .04) return fit();
  const m = Math.max(w, h) * .14; setView({ x: x0 - m, y: y0 - m, w: w + 2 * m, h: h + 2 * m });
}
function zoom(f, c = [view.x + view.w / 2, view.y + view.h / 2]) {
  const w = Math.max(size[0] / 10, Math.min(size[0] * 1.5, view.w / f)), r = w / view.w;
  setView({ x: c[0] - (c[0] - view.x) * r, y: c[1] - (c[1] - view.y) * r, w, h: view.h * r });
}

// ---- 説明 ----
const chip = id => `<button class="chip" data-go="${id}" style="--c:${paint(toneOf(id))}" aria-current="${id === sel}">${part.info[id].name}</button>`;
function show() {
  const t = sel && part.info[sel];
  $('here').hidden = here.length < 2;
  $('here').innerHTML = 'この場所で重なる組織 ' + here.map(chip).join('');
  $('detail').innerHTML = t ? `<h2>${t.name}</h2><p class="sub">${part.layers.find(l => l[0] === layerOf(sel))[1]}　${t.kana}　<span lang="en">${t.en}</span></p>
    <h3>場所</h3>${t.where ? `<dl class="where">${t.where.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>` : `<p>${t.place}</p>`}<h3>役割</h3><p>${t.role}</p><h3>よくあるけが・病気</h3><dl>${t.inj.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`
    : '<h2>組織をタップ</h2><p>図の気になるところをタップすると、名前・役割・よくあるけがが出ます。</p>';
}
function select(id, around = []) { sel = id; here = around; draw(); show(); }
function list() {
  $('list').innerHTML = part.layers.map(([k, n]) => `<h3>${n}</h3><div>${shapes.filter(s => s.layer === k).map(s => chip(s.id)).join('')}</div>`).join('');
}
function layers() {
  $('layers').innerHTML = part.layers.map(([k, n]) => `<button data-l="${k}" aria-pressed="${on.has(k)}" style="--c:var(${COLOR[k]})"><i></i>${n}</button>`).join('');
}
$('layers').onclick = e => {
  const k = e.target.closest('button')?.dataset.l; if (!k) return;
  on.has(k) ? on.delete(k) : on.add(k);
  if (sel && !on.has(layerOf(sel))) { sel = null; here = []; }
  layers(); draw(); show(); $('layers').querySelector(`[data-l="${k}"]`).focus();
};
$('panel').onclick = e => {
  const id = e.target.closest('[data-go]')?.dataset.go; if (!id) return;
  const inList = e.target.closest('#list');
  on.add(layerOf(id)); layers(); select(id, inList ? [] : here);
  if (inList) { $('stage').scrollIntoView({ block: 'start' }); $('panel').scrollTop = 0; list(); }
};
// タップした点のまわりも調べ、細い腱や神経を選びやすくする
function pickAt(x, y) {
  if (body && real) { const p = toSvg(x, y), got = body.pick(...p, 10 / svg.getScreenCTM().a, on, sel); return select(got[0] ?? null, got); }
  const found = [];
  for (const r of [0, 5, 10]) for (let a = 0; a < (r ? 8 : 1); a++)
    for (const el of document.elementsFromPoint(x + r * Math.cos(a * Math.PI / 4), y + r * Math.sin(a * Math.PI / 4))) {
      const id = el.closest?.('#over [data-id]')?.dataset.id;
      if (id && !found.includes(id)) found.push(id);
    }
  select(found[0] ?? null, found);
}

// ---- 指の操作 ----
const ptr = new Map(); let drag = null;
const toSvg = (x, y) => { const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
svg.onpointerdown = e => {
  try { svg.setPointerCapture(e.pointerId); } catch {}
  ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptr.size > 1) { drag = { kind: 'pinch' }; return; }
  drag = { kind: 'tap', x: e.clientX, y: e.clientY };
  if (editing) {
    const c = toSvg(e.clientX, e.clientY), r = 28 / svg.getScreenCTM().a;
    const d = lm.map(p => Math.hypot(p[0] - c[0], p[1] - c[1])), i = d.indexOf(Math.min(...d));
    if (d[i] < r) drag = { kind: 'dot', i };
  }
};
svg.onpointermove = e => {
  const old = ptr.get(e.pointerId); if (!old || !drag) return;
  const now = [e.clientX, e.clientY];
  if (drag.kind === 'pinch' && ptr.size === 2) {
    const o = [...ptr].find(([id]) => id !== e.pointerId)[1], gap = p => Math.hypot(p[0] - o[0], p[1] - o[1]);
    const a = toSvg((old[0] + o[0]) / 2, (old[1] + o[1]) / 2);
    ptr.set(e.pointerId, now);
    zoom(gap(now) / Math.max(1, gap(old)), a);
    const b = toSvg((now[0] + o[0]) / 2, (now[1] + o[1]) / 2);
    setView({ ...view, x: view.x + a[0] - b[0], y: view.y + a[1] - b[1] });
    return;
  }
  ptr.set(e.pointerId, now);
  if (drag.kind === 'dot') { movePoint(drag.i, toSvg(...now)); draw(); return; }
  if (drag.kind === 'tap' && Math.hypot(now[0] - drag.x, now[1] - drag.y) > 8) drag.kind = 'pan';
  if (drag.kind === 'pan') { const a = toSvg(...old), b = toSvg(...now); setView({ ...view, x: view.x + a[0] - b[0], y: view.y + a[1] - b[1] }); }
};
svg.onpointerup = svg.onpointercancel = e => {
  if (drag?.kind === 'tap' && e.type === 'pointerup' && !editing) pickAt(e.clientX, e.clientY);
  ptr.delete(e.pointerId); if (!ptr.size) drag = null;
};
svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, toSvg(e.clientX, e.clientY)); }, { passive: false });
$('zin').onclick = () => zoom(1.5); $('zout').onclick = () => zoom(1 / 1.5); $('zfit').onclick = fit;
$('alpha').oninput = () => { if (!art) $('over').style.opacity = editing ? .55 : $('alpha').value / 100; blit(); };
$('style').onclick = () => { real = !real; $('style').textContent = real ? '図解にする' : 'リアルにする'; $('style').setAttribute('aria-pressed', real); document.body.classList.toggle('real', real); draw(); if (sel && !layerOf(sel)) sel = null; draw(); show(); list(); };

// 黄色い2点は全体を回転・拡大しながら動かす。白い点は1つずつ動かす
function movePoint(i, to) {
  if (!part.anchors.includes(i)) { lm[i] = to; return; }
  const o = lm[part.anchors.find(a => a !== i)], p = lm[i];
  const a = [p[0] - o[0], p[1] - o[1]], b = [to[0] - o[0], to[1] - o[1]], q = a[0] ** 2 + a[1] ** 2;
  if (Math.hypot(...b) < size[0] / 20 || !q) return;
  const c = (a[0] * b[0] + a[1] * b[1]) / q, s = (a[0] * b[1] - a[1] * b[0]) / q;
  lm = lm.map(([x, y]) => [o[0] + c * (x - o[0]) - s * (y - o[1]), o[1] + s * (x - o[0]) + c * (y - o[1])]);
}
function flip() { // 左右を入れ替える
  const again = !editing && photoCv && part.turn?.(photoCv);
  if (again) lm = again;
  else if (part.fit?.type === 'limb') lm = lm.map((_, i) => lm[i ^ 1]); // 腕や脚は、両ふちの組を入れ替える
  else {
    let a = lm[part.anchors[0]], d = part.anchors.map(i => lm[i]).reduce((p, q) => [q[0] - p[0], q[1] - p[1]]); // 手は手首と中指の線が軸
    if (part.fit) { // ほかは、図の縦の線が写真でどちらを向いているかを調べて軸にする
      const mean = p => [0, 1].map(k => p.reduce((s, q) => s + q[k], 0) / p.length), S = part.sample, m = mean(S); a = mean(lm);
      const turn = r => S.reduce((s, q, i) => { const x = (q[0] - m[0]) * r, y = q[1] - m[1], X = lm[i][0] - a[0], Y = lm[i][1] - a[1]; return [s[0] + x * X + y * Y, s[1] + x * Y - y * X]; }, [0, 0]);
      const [c, s] = [turn(1), turn(-1)].sort((p, q) => Math.hypot(...q) - Math.hypot(...p))[0]; d = [-s, c];
    }
    const q = d[0] ** 2 + d[1] ** 2; lm = lm.map(([x, y]) => { const t = ((x - a[0]) * d[0] + (y - a[1]) * d[1]) / q; return [2 * (a[0] + t * d[0]) - x, 2 * (a[1] + t * d[1]) - y]; });
  }
  draw();
}
function setEdit(v, why = '') {
  editing = v; $('edit').setAttribute('aria-pressed', v); $('edit').textContent = v ? '完了' : '位置を直す';
  if (v) { message(why + '黄色の点で全体を合わせ、白い点で関節を微調整します。', ['左右を反転', flip]); } else message();
  draw();
}
$('edit').onclick = () => setEdit(!editing);
function message(text, action) {
  $('msg').hidden = !text; $('msg').textContent = '';
  if (!text) return;
  const s = document.createElement('span'); s.textContent = text; $('msg').append(s);
  if (action) { const b = document.createElement('button'); b.textContent = action[0]; b.onclick = action[1]; $('msg').append(b); }
}

// ---- 写真と検出 ----
const detectors = { hand: (cv, progress) => HandDetect.find(cv, progress), body: (cv, progress) => part.locate(cv, progress) };
async function load(file) {
  const my = ++job;
  message('写真を読み込んでいます');
  const url = URL.createObjectURL(file), img = new Image();
  try { img.src = url; await img.decode(); } catch { URL.revokeObjectURL(url); if (my === job) message('この画像は開けませんでした。別の写真を選んでください。'); return; }
  if (my !== job) return URL.revokeObjectURL(url);
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  if (photoUrl) URL.revokeObjectURL(photoUrl); photoUrl = url;
  photoCv = cv; size = [cv.width, cv.height]; editing = false; $('edit').textContent = '位置を直す';
  $('photo').innerHTML = `<image href="${url}" width="${size[0]}" height="${size[1]}" preserveAspectRatio="none"/>`;
  art = null; $('over').innerHTML = $('dots').innerHTML = $('tag').innerHTML = ''; sel = null; here = [];
  // 見つからないときのために、標準の形を写真の中央に置いておく
  const s = Math.min(size[0] / part.size[0], size[1] / part.size[1]) * .9;
  girth = null;
  lm = part.sample.map(p => [size[0] / 2 + (p[0] - part.size[0] / 2) * s, size[1] / 2 + (p[1] - part.size[1] / 2) * s]);
  fit(); show(); $('tag').innerHTML = '';
  let why = `${part.name}を見つけられませんでした。明るい場所で、部位全体が入るように撮った写真を選んでください。`;
  try {
    message('位置を調べています');
    const r = await detectors[part.detector](cv, n => my === job && message(n === null ? '位置を調べています' : `初回だけの準備中（${(n / 1e6).toFixed(1)} MB 受信）`));
    if (my !== job) return;
    if (r) { lm = r.points; girth = r.girth; focusOn(); draw();
      if (r.lost) message('自動で見つけられなかったので、写真の中央に置きました。ずれていれば「位置を直す」で合わせてください。', ['左右を反転', flip]);
      else if (r.side) message(`大写しの写真として${part.which ? `、${part.which}脚に` : ''}合わせました。左右が逆なら反転してください。`, ['左右を反転', flip]);
      else message(r.note || part.check?.(lm, r.hand)); return; }
  } catch (e) { console.error(e); why = '自動で合わせられませんでした。通信状態を確かめて、もう一度写真を選んでください。'; }
  if (my === job) message(why, ['自分で合わせる', () => setEdit(true)]);
}
// ---- カメラ ----
// ページ内のカメラを使う。使えない環境では端末のカメラか写真選択に任せる
let stream = null, ask = 0;
const noCam = 'この画面ではカメラを使えません。スマホのカメラで先に撮ってから、その写真を選んでください。', toPick = ['写真を選ぶ', () => $('pick').click()];
(async () => { // カメラが使えない画面だとわかれば、押しても動かないボタンは出さない
  try {
    const perm = await window.claude?.use?.('permissions');
    if (await perm?.state?.('camera') !== 'unavailable') return;
    $('shoot').hidden = true; $('pick').parentElement.classList.add('main');
    if (!job0 || job0 === job) message(noCam, toPick);
  } catch {}
})();
function stopCam() { stream?.getTracks().forEach(t => t.stop()); stream = null; $('video').srcObject = null; $('cam').hidden = true; }
$('shoot').onclick = async () => {
  if (stream) return;
  if (!navigator.mediaDevices?.getUserMedia) { $('native').click(); return; }
  const mine = ++ask, at = job; message('カメラを準備しています');
  const slow = setTimeout(() => mine === ask && at === job && message('カメラが起動しません。許可の確認が出ていなければ、先に撮っておいた写真を選んでください。', toPick), 4000);
  try {
    const got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
    if (mine !== ask || at !== job) { got.getTracks().forEach(t => t.stop()); return; } // 待つ間に別の写真を選んだ
    stream = got;
    $('video').srcObject = stream; $('cam').hidden = false; message(part.guide);
    await $('video').play();
  } catch (e) {
    if (mine !== ask || at !== job) return;
    stopCam();
    message(e.name === 'NotFoundError' ? 'カメラが見つかりませんでした。' : noCam, toPick);
  } finally { clearTimeout(slow); }
};
$('camStop').onclick = () => { stopCam(); message(); $('shoot').focus(); };
$('snap').onclick = () => {
  const v = $('video'); if (!v.videoWidth) return;
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0); stopCam();
  c.toBlob(b => b ? load(b) : message('撮影できませんでした。もう一度お試しください。'), 'image/jpeg', .92);
};
addEventListener('pagehide', stopCam);
for (const id of ['native', 'pick']) $(id).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) { stopCam(); load(f); } };

// ---- 開始 ----
function open(p) {
  job++; photoCv = null; part = p; geo = body = null; girth = null; lm = p.sample.map(q => [...q]); size = [...p.size]; editing = false; sel = p.start; here = [];
  $('layers').style.gridTemplateColumns = `repeat(${p.layers.length},minmax(0,1fr))`; $('photo').innerHTML = p.drawSample(lm);
  shapes = p.build(lm); layers(); p.fit ? focusOn() : fit(); draw(); show(); list();
  message(p.guide, ['閉じる', () => message()]); fetchSolid();
}
if (PARTS.length > 1) { // 部位が増えたら選択欄が出る
  $('part').hidden = false; $('part').innerHTML = [...new Set(PARTS.map(p => p.group))].map(g => `<optgroup label="${g}">${PARTS.map((p, i) => p.group === g ? `<option value="${i}">${p.name}</option>` : '').join('')}</optgroup>`).join('');
  $('part').onchange = e => { stopCam(); open(PARTS[e.target.value]); try { localStorage.setItem('part', part.id); } catch {} };
}
const stageSize = new ResizeObserver(() => overlay()); stageSize.observe($('stage'));
let first = 0; try { first = Math.max(0, PARTS.findIndex(p => p.id === localStorage.getItem('part'))); } catch {}
$('part').value = first; open(PARTS[first]);
job0 = job;
}
