import { BoxGeometry, type BufferGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Corner radius for a box of this size: a soft bevel, never more than a fifth of the thin side. */
export function cornerRadius(w: number, h: number, d: number): number {
  return Math.min(0.07, Math.min(w, h, d) * 0.2);
}

/**
 * Box-projected UVs in metres / tile: each vertex takes the two coordinates across its dominant
 * normal axis, so detail maps keep the same scale on a 1 m brick and a 40 m floor.
 */
export function boxUV(g: BufferGeometry, tile = 2): void {
  const pos = g.attributes.position!;
  const nor = g.attributes.normal!;
  const uv = g.attributes.uv!;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ax >= ay && ax >= az) uv.setXY(i, z / tile, y / tile);
    else if (ay >= az) uv.setXY(i, x / tile, z / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
  uv.needsUpdate = true;
}

/** Sizes are cached to the centimetre (finer differences don't show). */
const q = (x: number): number => Math.round(x * 100) / 100;

/**
 * Rounded boxes built at their real size and shared by every box of that size. A unit rounded cube
 * scaled to size would stretch its corners into ovals; this keeps the bevel round, and the mesh
 * stays exactly the size of the box it draws (its hit box), with scale 1.
 */
export class RoundedBoxCache {
  private readonly cache = new Map<string, BufferGeometry>();

  get(w: number, h: number, d: number): BufferGeometry {
    const W = Math.max(0.01, q(w));
    const H = Math.max(0.01, q(h));
    const D = Math.max(0.01, q(d));
    const key = `${W}|${H}|${D}`;
    let g = this.cache.get(key);
    if (!g) {
      const r = cornerRadius(W, H, D);
      // Paper-thin tiles gain nothing from a bevel.
      g = r < 0.01 ? new BoxGeometry(W, H, D) : new RoundedBoxGeometry(W, H, D, 2, r);
      boxUV(g);
      this.cache.set(key, g);
    }
    return g;
  }

  get size(): number {
    return this.cache.size;
  }

  /** Frees sizes nothing uses any more (call now and then when sizes animate). */
  sweep(inUse: ReadonlySet<BufferGeometry>): void {
    for (const [k, g] of this.cache)
      if (!inUse.has(g)) {
        g.dispose();
        this.cache.delete(k);
      }
  }

  dispose(): void {
    for (const g of this.cache.values()) g.dispose();
    this.cache.clear();
  }
}
