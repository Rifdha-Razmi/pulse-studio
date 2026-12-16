// Peak/RMS meter on the real-time audio thread.
// Passes audio through unchanged and posts levels to the main thread at ~30 Hz.

class MeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.peak = [0, 0];
    this.sumSq = [0, 0];
    this.count = 0;
    this.interval = Math.round(sampleRate / 30);
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0) return true;
    const n = input[0].length;
    for (let c = 0; c < output.length; c++) {
      const src = input[Math.min(c, input.length - 1)];
      output[c].set(src);
    }
    for (let c = 0; c < 2; c++) {
      const ch = input[Math.min(c, input.length - 1)];
      let pk = this.peak[c];
      let sq = this.sumSq[c];
      for (let i = 0; i < n; i++) {
        const v = ch[i];
        const a = v < 0 ? -v : v;
        if (a > pk) pk = a;
        sq += v * v;
      }
      this.peak[c] = pk;
      this.sumSq[c] = sq;
    }
    this.count += n;
    if (this.count >= this.interval) {
      const toDb = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
      this.port.postMessage({
        peakL: toDb(this.peak[0]),
        peakR: toDb(this.peak[1]),
        rmsL: toDb(Math.sqrt(this.sumSq[0] / this.count)),
        rmsR: toDb(Math.sqrt(this.sumSq[1] / this.count)),
      });
      this.peak[0] = this.peak[1] = 0;
      this.sumSq[0] = this.sumSq[1] = 0;
      this.count = 0;
    }
    return true;
  }
}

registerProcessor('meter-processor', MeterProcessor);
