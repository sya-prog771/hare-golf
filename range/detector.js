// 弾道ラボ: 打球音とネット音を聞き分ける検出器
// AudioWorklet の中でも、ふつうのページ（ScriptProcessor の代わり）でも同じコードを使う。
//
// しくみ
//   1) 静かな状態から急に大きな音（しきい値以上・背景の数倍）→ 打球音（インパクト）
//   2) インパクトの響きが減っていく途中で、もう一度音が急に大きくなる → ネットに当たった音
//   この2つの時間差（サンプル数）をページへ送る。ページ側で音の伝わる時間を差し引いてボール初速にする。
class ShotDetector {
  constructor(sampleRate) {
    this.sr = sampleRate;
    this.n = 0;                       // これまでのサンプル数
    this.envF = 0;                    // 速い包絡線（立ち上がりは即、減衰 2ms）
    this.envS = 0;                    // 背景の音量（ゆっくり追う）
    this.relF = Math.exp(-1 / (0.002 * sampleRate));
    this.attS = 1 - Math.exp(-1 / (0.15 * sampleRate));
    this.mode = "wait";
    this.armed = false;
    this.impactThr = 0.25;            // 打球音のしきい値（0〜1）
    this.netThr = 0.03;               // ネット音の最小音量
    this.netRatio = 2.5;              // 響きの谷から何倍に上がったらネット音とみなすか
    this.minGap = Math.round(0.008 * sampleRate);
    this.maxGap = Math.round(0.45 * sampleRate);
    this.refractoryUntil = 0;
    // 波形表示用: 8サンプルごとの最大値を 1.2 秒分ためておく
    this.dec = 8;
    this.ring = new Float32Array(Math.ceil(1.2 * sampleRate / this.dec));
    this.ri = 0; this.rmax = 0; this.rcnt = 0;
    this.levelMax = 0; this.levelCnt = 0;
    this.out = [];
  }

  config(c) {
    if (c.impactThr != null) this.impactThr = c.impactThr;
    if (c.netThr != null) this.netThr = c.netThr;
    if (c.netRatio != null) this.netRatio = c.netRatio;
    if (c.armed != null) { this.armed = c.armed; this.mode = "wait"; }
  }

  snippet(fromN) {
    // fromN 以降（最大 1.2 秒）の波形を古い順に返す
    const len = this.ring.length;
    const count = Math.min(len, Math.max(1, Math.floor((this.n - fromN) / this.dec)));
    const a = new Float32Array(count);
    for (let i = 0; i < count; i++) a[i] = this.ring[(this.ri - count + i + len) % len];
    return a;
  }

  process(buf) {
    const sr = this.sr;
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      const a = x < 0 ? -x : x;
      const bgBefore = this.envS;
      this.envF = a > this.envF ? a : this.envF * this.relF;
      this.envS += (a - this.envS) * this.attS;
      const n = this.n++;

      if (a > this.rmax) this.rmax = a;
      if (++this.rcnt >= this.dec) { this.ring[this.ri] = this.rmax; this.ri = (this.ri + 1) % this.ring.length; this.rmax = 0; this.rcnt = 0; }
      if (a > this.levelMax) this.levelMax = a;

      if (!this.armed || n < this.refractoryUntil) continue;

      if (this.mode === "wait") {
        if (this.envF >= this.impactThr && this.envF > bgBefore * 6) {
          this.mode = "after"; this.impactN = n; this.peak = this.envF; this.valley = this.envF; this.peakN = n;
        }
      } else if (this.mode === "after") {
        const gap = n - this.impactN;
        if (this.envF > this.peak && gap < this.minGap) { this.peak = this.envF; this.valley = this.envF; }
        if (this.envF < this.valley) this.valley = this.envF;
        if (gap >= this.minGap && this.envF >= this.netThr && this.envF >= this.valley * this.netRatio) {
          // ネット音を見つけた。少し後まで波形を入れてから送る
          this.mode = "tail"; this.netN = n; this.netPeak = this.envF; this.tailUntil = n + Math.round(0.08 * sr);
        } else if (gap > this.maxGap) {
          this.out.push({ type: "impactOnly", impactPeak: this.peak, sr });
          this.mode = "wait"; this.refractoryUntil = n + Math.round(0.3 * sr);
        }
      } else if (this.mode === "tail") {
        if (this.envF > this.netPeak) this.netPeak = this.envF;
        if (n >= this.tailUntil) {
          const from = this.impactN - Math.round(0.05 * sr);
          this.out.push({
            type: "shot", gap: this.netN - this.impactN, sr,
            impactPeak: this.peak, netPeak: this.netPeak,
            wave: this.snippet(from), waveStep: this.dec / sr,
            impactAt: (this.impactN - from) / sr, netAt: (this.netN - from) / sr,
          });
          this.mode = "wait"; this.refractoryUntil = n + Math.round(0.6 * sr);
        }
      }
    }
    if (++this.levelCnt >= 4) { this.out.push({ type: "level", v: this.levelMax }); this.levelMax = 0; this.levelCnt = 0; }
    const o = this.out; this.out = [];
    return o;
  }
}

if (typeof AudioWorkletProcessor !== "undefined") {
  class ShotProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.d = new ShotDetector(sampleRate);
      this.port.onmessage = e => this.d.config(e.data);
    }
    process(inputs) {
      const ch = inputs[0] && inputs[0][0];
      if (ch) for (const m of this.d.process(ch)) this.port.postMessage(m);
      return true;
    }
  }
  registerProcessor("shot-detector", ShotProcessor);
} else if (typeof self !== "undefined") {
  self.ShotDetector = ShotDetector;
}
