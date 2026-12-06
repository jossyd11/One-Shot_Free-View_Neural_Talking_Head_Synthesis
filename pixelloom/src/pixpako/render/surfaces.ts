import { CanvasTexture, RepeatWrapping, type MeshStandardMaterial, type Texture } from 'three';

/** Surface kinds with generated detail maps. */
export type SurfaceKind = 'rock' | 'snow' | 'ice' | 'wood';

export interface SurfaceMaps {
  normal: Texture;
  roughness: Texture;
  /** How strong the bumps read (MeshStandardMaterial.normalScale). */
  bump: number;
}

const N = 256;

/** Seeded random in [0, 1). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Tileable value noise: a random lattice of `cells` x `cells` that wraps, smoothly interpolated.
 * Several octaves summed give fractal noise that repeats seamlessly every texture.
 */
function fbm(seed: number, baseCells: number, octaves: number, gain = 0.5): Float32Array {
  const out = new Float32Array(N * N);
  let amp = 1;
  let total = 0;
  const r = rng(seed);
  for (let o = 0; o < octaves; o++) {
    const cells = baseCells << o;
    const lat = new Float32Array(cells * cells);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    const step = N / cells;
    for (let y = 0; y < N; y++) {
      const gy = y / step;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      const r0 = (y0 % cells) * cells;
      const r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < N; x++) {
        const gx = x / step;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const c0 = x0 % cells;
        const c1 = (x0 + 1) % cells;
        const a = lat[r0 + c0]! + (lat[r0 + c1]! - lat[r0 + c0]!) * sx;
        const b = lat[r1 + c0]! + (lat[r1 + c1]! - lat[r1 + c0]!) * sx;
        out[y * N + x]! += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= total;
  return out;
}

/** Height field and roughness (0..1) for each kind. */
export function surfaceFields(kind: SurfaceKind): { height: Float32Array; rough: Float32Array } {
  const height = new Float32Array(N * N);
  const rough = new Float32Array(N * N);
  if (kind === 'rock') {
    const big = fbm(11, 4, 5, 0.55);
    const ridge = fbm(23, 8, 3);
    for (let i = 0; i < height.length; i++) {
      const rd = 1 - Math.abs(ridge[i]! * 2 - 1);
      height[i] = big[i]! * 0.7 + rd * rd * 0.3;
      rough[i] = 0.78 + big[i]! * 0.2;
    }
  } else if (kind === 'snow') {
    const soft = fbm(31, 2, 4, 0.45);
    const grain = fbm(37, 64, 1);
    for (let i = 0; i < height.length; i++) {
      height[i] = soft[i]! * 0.85 + grain[i]! * 0.15;
      rough[i] = 0.55 + soft[i]! * 0.15 - (grain[i]! > 0.92 ? 0.3 : 0);
    }
  } else if (kind === 'ice') {
    const frost = fbm(41, 4, 4);
    const crack = fbm(47, 6, 3);
    for (let i = 0; i < height.length; i++) {
      const line = Math.abs(crack[i]! - 0.5) < 0.012 ? 1 : 0;
      height[i] = frost[i]! * 0.25 - line * 0.6;
      rough[i] = 0.06 + Math.max(0, frost[i]! - 0.55) * 0.6 + line * 0.3;
    }
  } else {
    // Wood: planks along x (32 px wide), long grain within each, a dark gap between them.
    const grain = fbm(53, 4, 4);
    const r = rng(59);
    const offsets = Array.from({ length: N / 32 }, () => r());
    for (let y = 0; y < N; y++) {
      const plank = (y / 32) | 0;
      const inPlank = y % 32;
      const gap = inPlank < 2 ? 1 : 0;
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const g = grain[(y * N + ((x + ((offsets[plank]! * N) | 0)) % N))]!;
        const rings = Math.sin((y + g * 40) * 0.35) * 0.5 + 0.5;
        height[i] = 0.6 + rings * 0.15 + g * 0.2 - gap * 0.6;
        rough[i] = 0.62 + g * 0.2 + gap * 0.15;
      }
    }
  }
  return { height, rough };
}

/** Tangent-space normals from a height field (central differences, wrapping), as RGB bytes. */
export function normalsFrom(height: Float32Array, strength: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const h = (xx: number, yy: number): number => height[((yy + N) % N) * N + ((xx + N) % N)]!;
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * N + x) * 4;
      px[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      px[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      px[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      px[i + 3] = 255;
    }
  return px;
}

const STRENGTH: Record<SurfaceKind, { slope: number; bump: number }> = {
  rock: { slope: 14, bump: 0.6 },
  snow: { slope: 6, bump: 0.35 },
  ice: { slope: 10, bump: 0.4 },
  wood: { slope: 6, bump: 0.5 },
};

function canvasTexture(px: Uint8ClampedArray): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const img = g.createImageData(N, N);
  img.data.set(px);
  g.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const cache = new Map<SurfaceKind, SurfaceMaps>();

/** The detail maps for a kind (made once per page, shared by every material). Null when headless. */
export function surfaceMaps(kind: SurfaceKind): SurfaceMaps | null {
  if (typeof document === 'undefined') return null;
  let m = cache.get(kind);
  if (!m) {
    const { height, rough } = surfaceFields(kind);
    const s = STRENGTH[kind];
    const rpx = new Uint8ClampedArray(N * N * 4);
    for (let i = 0; i < rough.length; i++) {
      const v = Math.max(0, Math.min(1, rough[i]!)) * 255;
      rpx[i * 4] = rpx[i * 4 + 1] = rpx[i * 4 + 2] = v;
      rpx[i * 4 + 3] = 255;
    }
    m = { normal: canvasTexture(normalsFrom(height, s.slope)), roughness: canvasTexture(rpx), bump: s.bump };
    cache.set(kind, m);
  }
  return m;
}

/**
 * Puts a kind's detail maps on a material, or takes them off (kind null, or Low quality).
 * `baseRoughness` is the plain value used without a map; with one, the map carries it.
 */
export function applySurface(mat: MeshStandardMaterial, kind: SurfaceKind | null, baseRoughness: number): void {
  const maps = kind ? surfaceMaps(kind) : null;
  const had = !!mat.normalMap;
  mat.normalMap = maps?.normal ?? null;
  mat.roughnessMap = maps?.roughness ?? null;
  mat.roughness = maps ? 1 : baseRoughness;
  if (maps) mat.normalScale.set(maps.bump, maps.bump);
  if (had !== !!maps) mat.needsUpdate = true;
}
