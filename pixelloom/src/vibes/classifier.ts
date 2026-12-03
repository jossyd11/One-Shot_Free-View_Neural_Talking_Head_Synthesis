/**
 * Small, dependency-free classifier for Vibes.
 *
 * MJ-Cat-Core trains LightGBM on clip embeddings from a large private dataset. Here a streamer
 * labels a handful of songs, so the model must work with ~2-20 songs in 3072 dimensions. A
 * discriminative model (logistic regression, boosted trees) memorises each song's fingerprint at
 * that size; a nearest-shrunken-centroid classifier (diagonal LDA with soft-thresholded
 * t-statistics, Tibshirani et al. 2002) generalises far better:
 *   1. class centroids averaged per *song*, so long songs don't dominate;
 *   2. pooled within-class variance per dimension;
 *   3. t-statistics shrunk toward 0, so only dimensions that separate the classes count;
 *   4. a 1-D logistic calibration of the resulting score into a probability.
 * Validation keeps MJ-Cat's key idea: split by song, never by clip.
 */

export interface Sample {
  x: Float32Array;
  y: 0 | 1;
  /** Song the clip came from (for song-level validation). */
  group: string;
}

/** p = sigmoid(sum_j w_j * (x_j - mean_j) * scale_j + b) */
export interface Model {
  mean: Float32Array;
  scale: Float32Array;
  w: Float32Array;
  b: number;
}

export interface TrainOptions {
  /** Soft threshold on standardised centroid differences (higher = fewer, stronger dims). */
  shrink?: number;
}

const sigmoid = (z: number): number => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

export function train(samples: readonly Sample[], opts: TrainOptions = {}): Model {
  const d = samples[0]?.x.length ?? 0;
  const empty = (): Model => ({ mean: new Float32Array(d), scale: new Float32Array(d).fill(1), w: new Float32Array(d), b: 0 });
  if (!samples.length || !d) return empty();

  // Song means.
  const songs = new Map<string, { y: 0 | 1; sum: Float64Array; n: number }>();
  for (const s of samples) {
    let g = songs.get(s.group);
    if (!g) songs.set(s.group, (g = { y: s.y, sum: new Float64Array(d), n: 0 }));
    for (let j = 0; j < d; j++) g.sum[j]! += s.x[j]!;
    g.n++;
  }
  const centroid = (y: 0 | 1): { c: Float64Array; k: number } => {
    const c = new Float64Array(d);
    let k = 0;
    for (const g of songs.values()) {
      if (g.y !== y) continue;
      for (let j = 0; j < d; j++) c[j]! += g.sum[j]! / g.n;
      k++;
    }
    if (k) for (let j = 0; j < d; j++) c[j] = c[j]! / k;
    return { c, k };
  };
  const pos = centroid(1);
  const neg = centroid(0);
  if (!pos.k || !neg.k) {
    // One class only: constant prediction for that class.
    const m = empty();
    m.b = pos.k ? 3 : -3;
    return m;
  }

  // Pooled within-class variance around each clip's class centroid, with a variance floor
  // (median-based) so near-constant dimensions can't explode.
  const v = new Float64Array(d);
  for (const s of samples) {
    const c = s.y === 1 ? pos.c : neg.c;
    for (let j = 0; j < d; j++) v[j]! += (s.x[j]! - c[j]!) ** 2;
  }
  for (let j = 0; j < d; j++) v[j] = v[j]! / Math.max(1, samples.length - 2);
  const sorted = Array.from(v).sort((a, b) => a - b);
  const floor = Math.max(1e-8, (sorted[Math.floor(sorted.length / 2)] ?? 0) * 0.1);

  // 0.5 was best across the synthetic regimes benchmarked during development (88-100% on
  // unseen songs with >= 2 songs per class).
  const shrink = opts.shrink ?? 0.5;
  const scale = new Float32Array(d);
  for (let j = 0; j < d; j++) scale[j] = 1 / Math.sqrt(v[j]! + floor);

  /** Midpoint + shrunken standardised difference for a pair of class centroids. */
  const build = (pc: ArrayLike<number>, nc: ArrayLike<number>, kp: number, kn: number): { mean: Float32Array; w: Float32Array } => {
    const mean = new Float32Array(d);
    const w = new Float32Array(d);
    const se = Math.sqrt(1 / kp + 1 / kn);
    for (let j = 0; j < d; j++) {
      mean[j] = (pc[j]! + nc[j]!) / 2;
      const t = ((pc[j]! - nc[j]!) * scale[j]!) / se;
      w[j] = Math.sign(t) * Math.max(0, Math.abs(t) - shrink) * se;
    }
    // Nothing survived the threshold: fall back to the unshrunk direction.
    if (w.every((x) => x === 0)) for (let j = 0; j < d; j++) w[j] = (pc[j]! - nc[j]!) * scale[j]!;
    return { mean, w };
  };
  const full = build(pos.c, neg.c, pos.k, neg.k);
  const model: Model = { mean: full.mean, scale, w: full.w, b: 0 };

  // Calibrate on *leave-one-song-out* scores: in-sample scores are inflated because each song
  // pulls its own class centroid toward itself, which made unseen songs look less confident.
  const pts = [...songs.values()].map((g) => {
    const x = new Float32Array(d);
    for (let j = 0; j < d; j++) x[j] = g.sum[j]! / g.n;
    const own = g.y === 1 ? pos : neg;
    if (own.k < 2) return { s: rawScore(model, x), y: g.y };
    const loo = new Float32Array(d);
    for (let j = 0; j < d; j++) loo[j] = (own.c[j]! * own.k - x[j]!) / (own.k - 1);
    const m = g.y === 1 ? build(loo, neg.c, pos.k - 1, neg.k) : build(pos.c, loo, pos.k, neg.k - 1);
    return { s: rawScore({ mean: m.mean, scale, w: m.w, b: 0 }, x), y: g.y };
  });
  // Fit p = sigmoid(alpha * u + c) with u = score / spread. Balanced weights; the L2 term on
  // alpha keeps tiny, perfectly separable sets from producing 0% / 100% certainties.
  const spread = Math.max(1e-6, Math.max(...pts.map((p) => Math.abs(p.s))));
  let alpha = 4;
  let c = 0;
  const wPos = 0.5 / pos.k;
  const wNeg = 0.5 / neg.k;
  for (let it = 0; it < 300; it++) {
    let ga = 0.02 * alpha;
    let gc = 0;
    for (const p of pts) {
      const u = p.s / spread;
      const e = (sigmoid(alpha * u + c) - p.y) * (p.y ? wPos : wNeg);
      ga += e * u;
      gc += e;
    }
    alpha = Math.max(0.5, alpha - 2 * ga);
    c -= 2 * gc;
  }
  const a = alpha / spread;
  const w = model.w;
  for (let j = 0; j < d; j++) w[j] = w[j]! * a;
  model.b = c;
  return model;
}

function rawScore(m: Model, x: ArrayLike<number>): number {
  let z = 0;
  for (let j = 0; j < m.w.length; j++) z += m.w[j]! * (x[j]! - m.mean[j]!) * m.scale[j]!;
  return z;
}

export function predict(m: Model, x: ArrayLike<number>): number {
  let z = m.b;
  for (let j = 0; j < m.w.length; j++) z += m.w[j]! * (x[j]! - m.mean[j]!) * m.scale[j]!;
  return sigmoid(z);
}

/** Song-level score: the average clip probability. */
export function predictSong(m: Model, clips: readonly ArrayLike<number>[]): number {
  if (!clips.length) return 0;
  return clips.reduce((s, c) => s + predict(m, c), 0) / clips.length;
}

export interface Validation {
  /** Leave-one-song-out accuracy at a 0.5 threshold, or null with too few songs. */
  accuracy: number | null;
  songs: number;
}

/**
 * Leave-one-song-out cross-validation: train without one song, predict it, repeat. Needs at
 * least 2 "yes" and 2 "no" songs to mean anything.
 */
export function validate(samples: readonly Sample[], opts: TrainOptions = {}): Validation {
  const groups = [...new Set(samples.map((s) => s.group))];
  const label = new Map(samples.map((s) => [s.group, s.y]));
  const pos = groups.filter((g) => label.get(g) === 1).length;
  const neg = groups.length - pos;
  if (pos < 2 || neg < 2) return { accuracy: null, songs: groups.length };
  let correct = 0;
  for (const g of groups) {
    const m = train(
      samples.filter((s) => s.group !== g),
      opts,
    );
    const p = predictSong(m, samples.filter((s) => s.group === g).map((s) => s.x));
    if ((p >= 0.5 ? 1 : 0) === label.get(g)) correct++;
  }
  return { accuracy: correct / groups.length, songs: groups.length };
}

/** Plain-array form for postMessage / storage. */
export const serialize = (m: Model) => ({ mean: Array.from(m.mean), scale: Array.from(m.scale), w: Array.from(m.w), b: m.b });
export const deserialize = (o: ReturnType<typeof serialize>): Model => ({
  mean: Float32Array.from(o.mean),
  scale: Float32Array.from(o.scale),
  w: Float32Array.from(o.w),
  b: o.b,
});
