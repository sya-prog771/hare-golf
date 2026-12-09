// インパクトチェック: 打球音を見つける検出器
// AudioWorklet の中でも、ふつうのページ（ScriptProcessor の代わり）でも同じコードを使う。
// 静かな状態から急に大きな音がしたら「打球」とみなし、その前後の音（約2ms前〜80ms後）をページへ送る。
class ImpactListener {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.n = 0;
    this.envF = 0; this.envS = 0;
    this.relF = Math.exp(-1 / (0.002 * sampleRate));
    this.attS = 1 - Math.exp(-1 / (0.15 * sampleRate));
    this.thr = 0.16;
    this.armed = false;
    this.pre = Math.round(0.004 * sampleRate);
    this.post = Math.round(0.08 * sampleRate);
    this.hist = new Float32Array(this.pre);   // 直前の音
    this.hi = 0;
    this.rec = null;                          // 打球後の録音中
    this.refractoryUntil = 0;
    this.levelMax = 0; this.levelCnt = 0;
  }
  config(c) {
    if (c.thr != null) this.thr = c.thr;
    if (c.armed != null) { this.armed = c.armed; if (!c.armed) this.rec = null; }
  }
  process(buf, blockTime) {
    const out = [];
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i], a = x < 0 ? -x : x;
      const bg = this.envS;
      this.envF = a > this.envF ? a : this.envF * this.relF;
      this.envS += (a - this.envS) * this.attS;
      const n = this.n++;
      if (a > this.levelMax) this.levelMax = a;
      if (this.rec) {
        this.rec.data[this.rec.i++] = x;
        if (this.rec.i >= this.rec.data.length) {
          out.push({type: "impact", time: this.rec.time, sr: this.sr, data: this.rec.data, onset: this.pre, peak: this.rec.peak});
          this.rec = null;
        } else if (a > this.rec.peak) this.rec.peak = a;
      } else if (this.armed && n >= this.refractoryUntil && this.envF >= this.thr && this.envF > bg * 6) {
        const data = new Float32Array(this.pre + this.post);
        for (let k = 0; k < this.pre; k++) data[k] = this.hist[(this.hi + k) % this.pre];
        data[this.pre] = x;
        this.rec = {data, i: this.pre + 1, time: blockTime + i / this.sr, peak: a};
        this.refractoryUntil = n + Math.round(1.2 * this.sr);
      }
      this.hist[this.hi] = x; this.hi = (this.hi + 1) % this.pre;
    }
    if (++this.levelCnt >= 4) { out.push({type: "level", v: this.levelMax}); this.levelMax = 0; this.levelCnt = 0; }
    return out;
  }
}

if (typeof AudioWorkletProcessor !== "undefined") {
  class ImpactProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.d = new ImpactListener(sampleRate);
      this.port.onmessage = e => this.d.config(e.data);
    }
    process(inputs) {
      const ch = inputs[0] && inputs[0][0];
      if (ch) for (const m of this.d.process(ch, currentTime)) this.port.postMessage(m);
      return true;
    }
  }
  registerProcessor("impact-listener", ImpactProcessor);
} else if (typeof self !== "undefined") {
  self.ImpactListener = ImpactListener;
}
