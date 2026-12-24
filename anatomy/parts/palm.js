// 部位データ：手のひら（骨と形の計算は手の甲と共通）
{
const { geometry, curve, mix } = HandKit, back = PARTS.find(p => p.id === 'hand-dorsum');
Object.assign(INFO, back.info);
function build(lm, girth) {
  const { P, C, mm } = geometry(lm, girth), out = back.build(lm, girth).filter(s => s.layer === 'bone' || s.id === 'cl-ip' || s.id === 'cl-mp');
  const put = (id, layer, z, ...shapes) => out.push(/vein|artery/.test(layer) ? { id, layer: 'vessel', tone: layer, z, shapes } : { id, layer, z, shapes });
  const fill = pts => ({ d: curve(pts, true) }), line = (w, ...pts) => ({ d: curve(pts), w: w * mm }), belly = (a, b, pts, penn = 0) => ({ ...fill(pts), axis: [a, b], penn });
  const F4 = [1, 2, 3, 4], web = f => mix(C(f, -.1, 7), C(f + 1, -.1, -7), .5);
  put('pisiform', 'bone', 13, fill([P(.84, .06), P(.95, .06), P(.97, .14), P(.88, .17), P(.82, .12)]));
  put('vp', 'ligament', 21, ...F4.flatMap(f => [line(7, C(f, -.1), C(f, .08)), line(5.5, C(f, .9), C(f, 1.06))]));
  // 筋肉
  put('pi', 'muscle', 14, belly(C(1, -.7, 4), C(1, .1, 6), [C(1, -.85, 3), C(1, -.5, 7), C(1, .12, 7), C(1, -.4, 2)]), belly(C(3, -.7, -4), C(3, .1, -6), [C(3, -.85, -3), C(3, -.5, -7), C(3, .12, -7), C(3, -.4, -2)]), belly(C(4, -.7, -4), C(4, .1, -6), [C(4, -.85, -3), C(4, -.5, -7), C(4, .12, -7), C(4, -.4, -2)]));
  put('ap', 'muscle', 16, belly(C(2, -.5), C(0, .1, 6), [C(2, -.86, 0), C(2, -.5, 1), C(2, -.18, 0), mix(C(2, -.2), C(0, .1, 6), .55), C(0, .16, 6), C(0, .0, 6), mix(C(2, -.8), C(0, 0, 6), .5)]));
  put('opp', 'muscle', 24, belly(P(.2, .28), C(0, -.4, -3), [P(.1, .2), P(.26, .26), C(0, -.45, 7), C(0, -.08, 1), C(0, -.35, -7), C(0, -.9, -6)]));
  put('fpb', 'muscle', 27, belly(P(.3, .26), C(0, .08, 4), [P(.24, .22), P(.38, .3), mix(P(.38, .36), C(0, 0, 9), .6), C(0, .12, 6), C(0, -.02, 0), C(0, -.5, 4)]));
  put('apb', 'muscle', 28, belly(P(.1, .2), C(0, .06, -4), [P(.02, .13), P(.22, .2), C(0, -.5, 5), C(0, .08, -1), C(0, .12, -6), C(0, -.3, -9), C(0, -.85, -9)]));
  put('oppd', 'muscle', 23, belly(P(.75, .3), C(4, -.4, 5), [P(.7, .24), P(.84, .3), C(4, -.5, 0), C(4, -.12, 2), C(4, -.3, 8), P(1, .3)]));
  put('fdmb', 'muscle', 26, belly(P(.74, .26), C(4, .1, 3), [P(.68, .22), P(.8, .24), C(4, -.45, 6), C(4, .14, 6), C(4, .05, 1), C(4, -.5, -1)]));
  put('adm', 'muscle', 27, belly(P(.93, .15), C(4, .12, 8), [P(.86, .12), P(1.03, .16), C(4, -.6, 14), C(4, -.2, 13), C(4, .16, 8), C(4, -.05, 5), C(4, -.55, 6)]));
  put('lumb', 'muscle', 33, ...F4.map(f => belly(C(f, -.62, -1), C(f, .2, -7), [C(f, -.72, -1), C(f, -.45, -5), C(f, -.1, -8), C(f, .24, -7), C(f, -.05, -5), C(f, -.42, -1.5)])));
  // 腱
  put('fcr', 'tendon', 30, line(3.2, P(.1, -.44), P(.12, -.15), P(.1, .14), C(1, -.93, -2)));
  put('fcu', 'tendon', 30, line(3.2, P(.9, -.44), P(.92, -.15), P(.9, .1)));
  put('fpl', 'tendon', 31, line(2.8, P(.2, -.44), P(.24, -.1), P(.24, .16), C(0, -.6, 6), C(0, -.1, 2), C(0, .6), C(0, 1.18)));
  put('fdp', 'tendon', 31, ...F4.map(f => line(f === 4 ? 2.2 : 2.7, P(.36 + f * .07, -.44), P(.32 + f * .07, -.05), P(.3 + f * .08, .16), C(f, -.6), C(f, 0), C(f, 1), C(f, 2.16))));
  put('fds', 'tendon', 34, ...F4.flatMap(f => { const w = f === 4 ? 2 : 2.7, s = C(f, .32); return [line(w, P(.34 + f * .07, -.44), P(.3 + f * .07, -.05), P(.28 + f * .085, .16), C(f, -.6, 1), C(f, 0), s), line(1.4, C(f, .25), C(f, .5, 2.4), C(f, .9, 3), C(f, 1.3, 1.6)), line(1.4, C(f, .25), C(f, .5, -2.4), C(f, .9, -3), C(f, 1.3, -1.6))]; }));
  put('pl', 'tendon', 41, line(2.4, P(.42, -.44), P(.42, -.1), P(.42, .16)));
  // 靱帯・膜
  const band = (f, s, w, h) => ({ d: curve([C(f, s - h, -w), C(f, s - h, w), C(f, s + h, w), C(f, s + h, -w)], true), sheer: 1, axis: [C(f, s, -w), C(f, s, w)] });
  put('pulley', 'ligament', 37, ...F4.flatMap(f => [band(f, -.04, 5, .1), band(f, .45, 4.6, .14), band(f, 1.45, 4, .1)]), band(0, 0, 5, .12), band(0, .5, 4.6, .12));
  put('tcl', 'ligament', 40, { d: curve([P(.08, .12), P(.5, .1), P(.92, .1), P(.86, .3), P(.5, .33), P(.1, .28)], true), sheer: 1, axis: [P(.1, .2), P(.9, .2)] });
  put('pa', 'ligament', 42, ...F4.map(f => ({ d: curve([P(.36, .2), P(.34 + f * .04, .3), C(f, -.35, -3.6), C(f, -.08, -4.5), C(f, -.08, 4.5), C(f, -.35, 3.6), P(.5, .2)], true), sheer: 1, axis: [P(.42, .2), C(f, 0)] })));
  // 血管
  put('dpa', 'artery', 19, line(1.8, mix(C(0, -.84, 4), C(1, -.86, -4), .5), P(.25, .46), P(.5, .46), P(.74, .42), P(.84, .3)), ...[1, 2, 3].map(f => line(1, mix(C(f, -.78), C(f + 1, -.78), .5), mix(C(f, -.4), C(f + 1, -.4), .5), web(f))));
  put('ra', 'artery', 29, line(2.4, P(.0, -.44), P(-.02, -.18), P(-.1, .0), P(-.12, .14)), line(1.4, P(-.01, -.14), P(.1, .08), P(.2, .3), P(.3, .5)));
  put('ulna-a', 'artery', 35, line(2.4, P(.8, -.44), P(.8, -.12), P(.78, .12), P(.76, .32)));
  put('spa', 'artery', 36, line(2.2, P(.76, .3), P(.74, .5), P(.55, .62), P(.35, .6), P(.24, .48)));
  put('pda', 'artery', 36, ...[1, 2, 3].flatMap(f => [line(1.5, P([0, .32, .54, .7][f], .6), mix(C(f, -.35), C(f + 1, -.35), .5), web(f)), line(1.2, web(f), C(f, .3, 6), C(f, 1.2, 5), C(f, 2.5, 3.4)), line(1.2, web(f), C(f + 1, .3, -6), C(f + 1, 1.2, -5), C(f + 1, 2.5, -3.4))]), line(1.3, P(.73, .5), C(4, -.4, 5), C(4, .2, 7), C(4, 1.2, 5), C(4, 2.5, 3.4)), line(1.3, C(1, -.75, -4), C(1, -.2, -7), C(1, .4, -6), C(1, 1.3, -5), C(1, 2.5, -3.4)), line(1.3, C(0, -.5, 7), C(0, .1, 6), C(0, 1.5, 4)), line(1.3, C(0, -.5, 7), C(0, -.05, -6), C(0, 1.5, -4)));
  // 神経
  put('medn', 'nerve', 38, line(3.2, P(.34, -.44), P(.34, -.1), P(.34, .22), P(.33, .34)));
  put('recur', 'nerve', 39, line(1.4, P(.33, .32), P(.25, .37), P(.14, .32)));
  put('ulnn', 'nerve', 38, line(2.8, P(.86, -.44), P(.87, -.12), P(.84, .14), P(.8, .3)), line(1.4, P(.81, .24), P(.72, .36), P(.5, .42), P(.28, .42)));
  put('pdn', 'nerve', 38, line(1.6, P(.33, .32), mix(C(1, -.4), C(2, -.4), .5), web(1)), line(1.6, P(.35, .33), mix(C(2, -.4), C(3, -.4), .5), web(2)), line(1.6, P(.8, .28), mix(C(3, -.4), C(4, -.4), .5), web(3)),
    ...[1, 2, 3].flatMap(f => [line(1.2, web(f), C(f, .3, 4.8), C(f, 1.2, 4), C(f, 2.6, 2.4)), line(1.2, web(f), C(f + 1, .3, -4.8), C(f + 1, 1.2, -4), C(f + 1, 2.6, -2.4))]),
    line(1.3, P(.82, .28), C(4, -.4, 7), C(4, .2, 5.6), C(4, 1.2, 4), C(4, 2.6, 2.4)), line(1.4, P(.32, .33), C(1, -.4, -6), C(1, .3, -5), C(1, 1.2, -4), C(1, 2.6, -2.4)), line(1.3, P(.3, .33), C(0, -.3, 8), C(0, .5, 4.6), C(0, 1.6, 2.4)), line(1.3, P(.3, .33), C(0, -.4, 3), C(0, .2, -5), C(0, 1.6, -2.4)));
  return out.sort((a, b) => a.z - b.z);
}
PARTS.push({
  ...back, id: 'palm', name: '手のひら', start: 'medn', build, info: INFO, guide: '手のひらを上に向け、指を軽く開いて、手首まで入るように真上から撮ってください。',
  check(lm, hand) { return back.check(lm, hand) || hand.score <= .8 ? '' : '手の甲側が写っているようです。この図は手のひら用なので、手のひら側を撮るか、部位を「手の甲」に変えてください。'; },
  drawSample(lm) { const { C, mm } = geometry(lm), o = back.outline(lm), f = (i, s, w) => curve([C(i, s, -w), C(i, s + .02), C(i, s, w)]); return `<g fill="#ebb797">${o.paths.map(d => `<path d="${d}"/>`).join('')}</g><g fill="none" stroke="#c08263" stroke-width="${mm * .7}">${[1, 2, 3, 4].flatMap(i => [f(i, .22, 7), f(i, 1, 6), f(i, 2, 5)]).map(d => `<path d="${d}"/>`).join('')}</g>`; }
});
}
