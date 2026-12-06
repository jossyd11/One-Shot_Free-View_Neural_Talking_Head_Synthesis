import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  NormalBlending,
  Points,
  PointsMaterial,
  type Scene,
} from 'three';

const MAX = 1600;

/** Soft round dot texture for particles. */
function dotTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

/**
 * One pooled particle system for every effect: snow puffs (landing, stomps, losing a life),
 * sparkles (checkpoints) and fireworks (reaching the goal, like the original's win zone).
 */
export class Effects {
  private readonly pos = new Float32Array(MAX * 3);
  private readonly col = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX);
  private readonly maxLife = new Float32Array(MAX);
  private readonly drag = new Float32Array(MAX);
  private readonly grav = new Float32Array(MAX);
  private readonly base = new Float32Array(MAX * 3);
  private next = 0;
  private readonly geo = new BufferGeometry();
  readonly points: Points;
  private readonly tmp = new Color();
  private readonly fade = new Color(0, 0, 0);
  private readonly mat: PointsMaterial;

  constructor(scene: Scene) {
    this.geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new BufferAttribute(this.col, 3));
    const map = dotTexture();
    const mat = new PointsMaterial({
      size: 0.35,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      ...(map ? { map } : {}),
    });
    this.mat = mat;
    this.points = new Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.pos.fill(-9999);
  }

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: string, gravity: number, drag: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.tmp.set(color);
    this.base.set([this.tmp.r, this.tmp.g, this.tmp.b], i * 3);
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = gravity;
    this.drag[i] = drag;
  }

  /** A puff of snow: landing, stomping, being caught. */
  puff(x: number, y: number, count = 18, color = '#e8f1ff', speed = 3, z = 0): void {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.emit(x, y, z + (Math.random() - 0.5) * 0.8, Math.cos(a) * s, Math.abs(Math.sin(a)) * s * 0.8 + 0.5, (Math.random() - 0.5) * s * 0.5, 0.5 + Math.random() * 0.4, color, -6, 2.5);
    }
  }

  sparkle(x: number, y: number, color = '#ffe066', z = 0.2): void {
    for (let k = 0; k < 26; k++) {
      const a = (k / 26) * Math.PI * 2;
      this.emit(x, y, z, Math.cos(a) * 2.2, Math.sin(a) * 2.2 + 1.5, 0, 0.9, color, -2, 1.5);
    }
  }

  /** One short-lived particle (projectile trails). */
  dot(x: number, y: number, z: number, color: string): void {
    this.emit(x, y, z, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, 0, 0.25, color, 0, 3);
  }

  /** Several bursts of coloured sparks above (x, y). */
  fireworks(x: number, y: number, bursts = 4): void {
    const colors = ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#f783ac', '#ffffff'];
    for (let b = 0; b < bursts; b++) {
      const cx = x + (Math.random() - 0.5) * 6;
      const cy = y + 4 + Math.random() * 3;
      const color = colors[(Math.random() * colors.length) | 0]!;
      for (let k = 0; k < 70; k++) {
        const a = Math.random() * Math.PI * 2;
        const e = Math.acos(2 * Math.random() - 1);
        const s = 4 + Math.random() * 2.5;
        this.emit(cx, cy, -1, Math.sin(e) * Math.cos(a) * s, Math.cos(e) * s, Math.sin(e) * Math.sin(a) * s * 0.4, 1.2 + Math.random() * 0.6, color, -4, 1.2);
      }
    }
  }

  /**
   * Night: additive glow fading to black. Day: normal blending fading into the sky colour
   * (additive white would vanish against a bright sky).
   */
  setTheme(dark: boolean, sky: string): void {
    this.mat.blending = dark ? AdditiveBlending : NormalBlending;
    this.fade.set(dark ? '#000000' : sky);
    this.mat.needsUpdate = true;
  }

  update(dt: number): void {
    const { pos, vel, life, col, base, fade } = this;
    for (let i = 0; i < MAX; i++) {
      if (life[i]! <= 0) continue;
      life[i]! -= dt;
      const j = i * 3;
      if (life[i]! <= 0) {
        pos[j] = pos[j + 1] = pos[j + 2] = -9999;
        continue;
      }
      const d = Math.max(0, 1 - this.drag[i]! * dt);
      vel[j]! *= d;
      vel[j + 1] = vel[j + 1]! * d + this.grav[i]! * dt;
      vel[j + 2]! *= d;
      pos[j]! += vel[j]! * dt;
      pos[j + 1]! += vel[j + 1]! * dt;
      pos[j + 2]! += vel[j + 2]! * dt;
      const f = Math.min(1, (life[i]! / this.maxLife[i]!) * 1.6);
      col[j] = base[j]! * f + fade.r * (1 - f);
      col[j + 1] = base[j + 1]! * f + fade.g * (1 - f);
      col[j + 2] = base[j + 2]! * f + fade.b * (1 - f);
    }
    this.geo.attributes.position!.needsUpdate = true;
    this.geo.attributes.color!.needsUpdate = true;
  }
}
