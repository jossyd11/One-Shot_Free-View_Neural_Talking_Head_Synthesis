import { CanvasTexture, Color, DataTexture, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, type Object3D, type Texture } from 'three';

/** A ground rectangle in world units: x/y are the lower-left corner (platformer boxes). */
export interface GroundBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The top of the highest box under x that is at or below y (feet height), or `floor` when there is
 * none. Used to drop a contact shadow onto the surface below a jumping actor.
 */
export function groundBelow(boxes: readonly GroundBox[], x: number, y: number, floor = Number.NEGATIVE_INFINITY): number {
  let best = floor;
  for (const b of boxes) {
    const top = b.y + b.h;
    if (x >= b.x && x <= b.x + b.w && top <= y + 0.05 && top > best) best = top;
  }
  return best;
}

/**
 * Size and darkness of a contact shadow for something `height` metres above its ground: full at
 * the feet, shrinking and fading as it rises, gone by 3 m.
 */
export function blobFor(height: number, radius: number, strength: number): { r: number; a: number } {
  const h = Math.max(0, height);
  const k = Math.max(0, 1 - h / 3);
  return { r: radius * (0.55 + 0.45 * k), a: strength * k * k };
}

const GEO = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

/** A soft round falloff (canvas in a browser, a small data texture headless). */
function blobTexture(): Texture {
  if (typeof document === 'undefined') {
    const n = 16;
    const data = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
        data.set([0, 0, 0, Math.round(255 * Math.max(0, 1 - d) ** 1.6)], (y * n + x) * 4);
      }
    const t = new DataTexture(data, n, n);
    t.needsUpdate = true;
    return t;
  }
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.6)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

const VERT = /* glsl */ `
varying vec2 vUv;
varying float vA;
void main() {
  vUv = uv;
  vA = 1.0;
  vec4 p = vec4(position, 1.0);
#ifdef USE_INSTANCING
  p = instanceMatrix * p;
#endif
#ifdef USE_INSTANCING_COLOR
  vA = instanceColor.r;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`;

const FRAG = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying float vA;
void main() {
  gl_FragColor = vec4(0.0, 0.0, 0.0, texture2D(map, vUv).a * vA);
}`;

/** Most blobs drawn at once (one draw call for all of them). */
export const MAX_CONTACTS = 160;
const m4 = new Matrix4();
const alpha = new Color();

/**
 * Soft dark blobs under actors and monsters: the grounding that survives on Low (no shadow map),
 * and a contact darkening under the real shadow on Medium and High. All of them are one instanced
 * draw: call begin(), add() one per thing, then end().
 */
export class ContactShadows {
  private readonly tex = blobTexture();
  private readonly mat = new ShaderMaterial({
    uniforms: { map: { value: this.tex } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly mesh = new InstancedMesh(GEO, this.mat, MAX_CONTACTS);
  private used = 0;
  /** Darkness at the feet (higher on Low, where these are the only shadows). */
  strength = 0.4;

  constructor(parent: Object3D) {
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
    // Allocates the per-instance colour buffer (its red channel is each blob's opacity).
    this.mesh.setColorAt(0, alpha.setRGB(0, 0, 0));
    parent.add(this.mesh);
  }

  begin(): void {
    this.used = 0;
  }

  /** A blob on the ground at (x, groundY, z) for something whose feet are at feetY. */
  add(x: number, groundY: number, z: number, feetY: number, radius: number): void {
    if (this.used >= MAX_CONTACTS) return;
    const { r, a } = blobFor(feetY - groundY, radius, this.strength);
    if (a <= 0.01) return;
    m4.makeScale(r * 2, 1, r * 1.3).setPosition(x, groundY + 0.015, z);
    this.mesh.setMatrixAt(this.used, m4);
    this.mesh.setColorAt(this.used, alpha.setRGB(a, a, a));
    this.used++;
  }

  end(): void {
    this.mesh.count = this.used;
    this.mesh.visible = this.used > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
