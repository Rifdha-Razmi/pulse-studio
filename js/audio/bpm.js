// @ts-check
/**
 * Tempo estimation: onset-strength envelope + autocorrelation with a
 * multi-beat comb refinement. Pure function so it runs in the Worker and in unit tests.
 */

const FRAME_RATE = 172; // envelope frames per second, independent of sample rate

/**
 * @param {Float32Array} mono
 * @param {number} sampleRate
 * @param {{ min?: number, max?: number }} [opts]
 * @returns {number | null} BPM rounded to 0.1, or null when no clear pulse
 */
export function estimateBpm(mono, sampleRate, { min = 60, max = 180 } = {}) {
  const HOP = Math.max(64, Math.round(sampleRate / FRAME_RATE));
  const WIN = HOP * 4;
  // Analyse up to 60 s, skipping a quiet intro.
  const total = mono.length;
  const span = Math.min(total, sampleRate * 60);
  const start = total > span ? Math.floor(Math.min(total - span, sampleRate * 10)) : 0;
  const frames = Math.floor((span - WIN) / HOP);
  if (frames < 64) return null;
  const fr = sampleRate / HOP; // envelope frame rate

  // 1. Two envelopes per frame: low band (kick/bass — usually carries the beat) and
  //    first-difference energy (transients). Both log-compressed.
  const lowA = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate);
  const lowE = new Float32Array(frames);
  const hiE = new Float32Array(frames);
  let lp = 0;
  for (let f = 0; f < frames; f++) {
    const off = start + f * HOP;
    let sl = 0;
    let sh = 0;
    let prev = mono[off];
    for (let i = 0; i < WIN; i++) {
      const v = mono[off + i];
      lp += lowA * (v - lp);
      sl += lp * lp;
      const d = v - prev;
      sh += d * d;
      prev = v;
    }
    lowE[f] = Math.log1p(1000 * Math.sqrt(sl / WIN));
    hiE[f] = Math.log1p(1000 * Math.sqrt(sh / WIN));
  }

  // 2. Onset strength per band = positive change minus a local mean, half-wave rectified.
  const meanWin = Math.round(fr * 0.25);
  /** @param {Float32Array} e */
  const onsetEnv = (e) => {
    const out = new Float32Array(frames);
    let acc = 0;
    for (let f = 1; f < frames; f++) {
      const o = Math.max(0, e[f] - e[f - 1]);
      out[f] = o;
    }
    const env = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      acc += out[f];
      if (f >= meanWin) acc -= out[f - meanWin];
      env[f] = Math.max(0, out[f] - acc / Math.min(f + 1, meanWin));
    }
    return env;
  };
  const envLow = onsetEnv(lowE);
  const envHi = onsetEnv(hiE);

  // 3. Autocorrelation per band, normalised, then summed (low band weighted higher).
  //    Separate bands avoid kick↔hi-hat cross terms that make 2/3-tempo look periodic.
  const minLag = Math.floor((60 * fr) / max);
  const maxLag = Math.ceil((60 * fr) / min);
  const acfLen = Math.min(frames - 1, maxLag * 4 + 2);
  /** @param {Float32Array} env */
  const autocorr = (env) => {
    const out = new Float32Array(acfLen + 1);
    let zero = 0;
    for (let i = 0; i < frames; i++) zero += env[i] * env[i];
    zero = zero / frames || 1;
    for (let lag = 1; lag <= acfLen; lag++) {
      let s = 0;
      for (let i = lag; i < frames; i++) s += env[i] * env[i - lag];
      out[lag] = s / (frames - lag) / zero;
    }
    return out;
  };
  const acfLow = autocorr(envLow);
  const acfHi = autocorr(envHi);
  const acf = new Float32Array(acfLen + 1);
  for (let i = 0; i <= acfLen; i++) acf[i] = acfLow[i] + 0.5 * acfHi[i];
  /** Linear interpolation of acf at fractional lag. @param {number} l */
  const at = (l) => {
    const i = Math.floor(l);
    if (i + 1 > acfLen) return 0;
    const t = l - i;
    return acf[i] * (1 - t) + acf[i + 1] * t;
  };

  // 4. Comb score across beats 1..4 with a mild preference around 120 BPM.
  //    Known limit: very fast or slow tracks (> ~160 or < ~70) can read as half/double tempo.
  /** @param {number} bpm */
  const comb = (bpm) => {
    const lag = (60 * fr) / bpm;
    let score = 0;
    for (let k = 1; k <= 4; k++) score += at(lag * k) / k;
    return score;
  };
  let best = 0;
  let bestBpm = 0;
  for (let bpm = min; bpm <= max; bpm += 0.1) {
    if ((60 * fr) / bpm < minLag - 1) continue;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120), 2));
    const score = comb(bpm) * (0.8 + 0.2 * prior);
    if (score > best) {
      best = score;
      bestBpm = bpm;
    }
  }
  // Half-tempo check: a backbeat makes the half tempo look as periodic as the real one.
  // When double the tempo is (nearly) as strong and still in the usual range, prefer it.
  if (bestBpm && bestBpm * 2 <= 160 && comb(bestBpm * 2) >= 0.8 * comb(bestBpm)) {
    let b2 = bestBpm * 2;
    let bs = -1;
    for (let x = bestBpm * 2 - 1.5; x <= bestBpm * 2 + 1.5; x += 0.05) {
      const v = comb(x);
      if (v > bs) {
        bs = v;
        b2 = x;
      }
    }
    bestBpm = b2;
  }
  const baseline = acf.slice(1).reduce((a, b) => a + b, 0) / acfLen;
  if (!bestBpm || best < baseline * 1.2) return null;
  return Math.round(bestBpm * 10) / 10;
}
