/** Deterministic synthetic audio for analysis tests. */
export const SR = 22050;

export function rng(seed = 1): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

export interface GrooveOptions {
  bpm: number;
  seconds: number;
  /** Seconds before the first beat. */
  start?: number;
  /** Gain multiplier over time (for crescendos / sections). */
  gain?: (t: number) => number;
  noise?: number;
  /** Add a sustained chord (pitch classes as Hz) for key tests. */
  chord?: number[];
  hats?: boolean;
  seed?: number;
}

/** Kick on 1 and 3, snare on 2 and 4, optional eighth-note hats, louder kick on the downbeat. */
export function groove(o: GrooveOptions): { samples: Float32Array; beats: number[] } {
  const n = Math.round(o.seconds * SR);
  const x = new Float32Array(n);
  const rand = rng(o.seed ?? 7);
  const ibi = 60 / o.bpm;
  const beats: number[] = [];
  const gain = o.gain ?? (() => 1);
  const add = (t0: number, len: number, f: (dt: number) => number): void => {
    const a = Math.round(t0 * SR);
    for (let i = 0; i < len * SR && a + i < n; i++) if (a + i >= 0) x[a + i]! += f(i / SR) * gain(t0);
  };
  for (let b = 0, t = o.start ?? 0.5; t < o.seconds - 0.05; b++, t += ibi) {
    beats.push(t);
    const inBar = b % 4;
    if (inBar === 0 || inBar === 2) {
      const amp = inBar === 0 ? 0.9 : 0.6;
      add(t, 0.18, (dt) => amp * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-dt * 30)) * dt) * Math.exp(-dt * 18));
    } else {
      add(t, 0.12, (dt) => 0.45 * rand() * Math.exp(-dt * 30) + 0.2 * Math.sin(2 * Math.PI * 190 * dt) * Math.exp(-dt * 25));
    }
    if (o.hats) for (const h of [0, 0.5]) add(t + h * ibi, 0.03, (dt) => 0.12 * rand() * Math.exp(-dt * 120));
  }
  if (o.chord) {
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      let s = 0;
      for (const [k, hz] of o.chord.entries()) s += (k === 0 ? 0.12 : 0.05) * Math.sin(2 * Math.PI * hz * t);
      x[i]! += s * gain(t);
    }
  }
  if (o.noise) for (let i = 0; i < n; i++) x[i]! += o.noise * rand();
  return { samples: x, beats };
}

export function whiteNoise(seconds: number, amp = 0.3, seed = 3): Float32Array {
  const r = rng(seed);
  return Float32Array.from({ length: Math.round(seconds * SR) }, () => amp * r());
}

export function tones(seconds: number, hz: number[], weights: number[]): Float32Array {
  const n = Math.round(seconds * SR);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    hz.forEach((f, k) => (s += weights[k]! * Math.sin((2 * Math.PI * f * i) / SR)));
    x[i] = 0.2 * s;
  }
  return x;
}
