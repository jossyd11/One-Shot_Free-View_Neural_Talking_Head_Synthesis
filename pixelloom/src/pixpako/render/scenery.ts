import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Color,
  Euler,
  Quaternion,
  Vector3,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneryKind, SceneryModel } from '../arcade/types';

/** What a set piece needs to know about the arena it stands in. */
export interface SceneryArena {
  width: number;
  depth: number;
  top: boolean;
}

/**
 * A game's signature set piece, built in code and purely visual (no collision, outside the play
 * area): braziers for the raid, a snow fort for the showdown, a disco ball for the dance-off...
 * `energy` (0..1, from the game) drives how hard it glows or moves.
 */
interface Piece {
  root: Group;
  /** Materials not always attached to a mesh (swapped in and out), freed with the piece. */
  extra?: Material[];
  update(t: number, energy: number, model: SceneryModel): void;
}

/** Glowing material: emissive past the bloom threshold when `k` is high. */
const glow = (color: string, k = 3): MeshStandardMaterial => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: k, roughness: 0.4 });

const at = <T extends Object3D>(o: T, x: number, y: number, z: number): T => {
  o.position.set(x, y, z);
  return o;
};

/** Merges geometries made in place (each already translated) and frees the parts. */
function merge(parts: BufferGeometry[]): BufferGeometry {
  const nonIndexed = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  for (const p of parts) if (!nonIndexed.includes(p)) p.dispose();
  const g = mergeGeometries(nonIndexed) ?? nonIndexed[0]!;
  for (const p of nonIndexed) if (p !== g) p.dispose();
  return g;
}

function braziers(a: SceneryArena): Piece {
  const root = new Group();
  const iron = new MeshStandardMaterial({ color: '#2b2b2b', metalness: 0.9, roughness: 0.4 });
  const flame = glow('#ff7a1a', 3);
  const core = glow('#ffd166', 4);
  const flames: Mesh[] = [];
  for (const s of [-1, 1]) {
    // Inside the usual view (wide arenas pan, so the far ends are rarely on screen).
    const x = s * Math.min(a.width / 2 - 1.2, 8.5);
    root.add(at(new Mesh(new CylinderGeometry(0.08, 0.12, 1.4, 8), iron), x, 0.7, -1.1));
    root.add(at(new Mesh(new CylinderGeometry(0.42, 0.22, 0.32, 12), iron), x, 1.5, -1.1));
    const f = at(new Mesh(new ConeGeometry(0.42, 1.4, 10), flame), x, 2.3, -1.1);
    const c = at(new Mesh(new ConeGeometry(0.22, 0.8, 8), core), x, 2.0, -1.1);
    flames.push(f, c);
    root.add(f, c);
  }
  return {
    root,
    update(t, e) {
      flames.forEach((f, i) => {
        const k = 1 + Math.sin(t * 13 + i * 2.1) * 0.12 + Math.sin(t * 7.3 + i) * 0.08;
        f.scale.set(1, k * (0.9 + e * 0.5), 1);
      });
      flame.emissiveIntensity = 2.5 + e * 2;
    },
  };
}

function snowFort(a: SceneryArena): Piece {
  const root = new Group();
  const snow = new MeshStandardMaterial({ color: '#f8fbff', roughness: 0.7 });
  const x0 = Math.min(a.width / 2 - 2.6, 7.5);
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const g = new BoxGeometry(0.6, 1 + (i % 2) * 0.35, 0.7);
    g.translate(x0 + i * 0.62 - 1.2, (1 + (i % 2) * 0.35) / 2, -1.25);
    parts.push(g);
  }
  root.add(new Mesh(merge(parts), snow));
  const pole = new MeshStandardMaterial({ color: '#8d6e63', roughness: 0.8 });
  const cloth = new MeshStandardMaterial({ color: '#4dabf7', side: DoubleSide, roughness: 0.6 });
  root.add(at(new Mesh(new CylinderGeometry(0.03, 0.03, 1.6, 6), pole), x0 + 1.3, 2.1, -1.25));
  const flagGeo = new PlaneGeometry(0.7, 0.4, 6, 1);
  flagGeo.translate(0.35, 0, 0);
  const flag = at(new Mesh(flagGeo, cloth), x0 + 1.33, 2.7, -1.25);
  root.add(flag);
  const base = (flagGeo.attributes.position!.array as Float32Array).slice();
  return {
    root,
    update(t) {
      const p = flagGeo.attributes.position!;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(t * 6 + base[i * 3]! * 6) * 0.08 * base[i * 3]!);
      p.needsUpdate = true;
    },
  };
}

function neon(a: SceneryArena): Piece {
  const root = new Group();
  const cyan = glow('#22d3ee', 2.5);
  const pink = glow('#f472b6', 2.5);
  const parts: BufferGeometry[] = [];
  for (let x = -a.width / 2 + 1; x <= a.width / 2 - 1; x += 2) {
    const g = new BoxGeometry(0.04, 0.02, a.depth - 0.4);
    g.translate(x, 0.012, 0);
    parts.push(g);
  }
  root.add(new Mesh(merge(parts), cyan));
  // An arch of neon over the back of the arena.
  for (const s of [-1, 1]) root.add(at(new Mesh(new BoxGeometry(0.1, 5, 0.1), pink), s * 7, 2.5, -1.4));
  root.add(at(new Mesh(new BoxGeometry(14.1, 0.1, 0.1), pink), 0, 5, -1.4));
  return {
    root,
    update(t, e) {
      cyan.emissiveIntensity = 1.6 + e * 2.4 + Math.sin(t * 4) * 0.3;
      pink.emissiveIntensity = 2 + e * 2;
    },
  };
}

function crystals(a: SceneryArena): Piece {
  const root = new Group();
  const ice = new MeshStandardMaterial({ color: '#a5d8ff', emissive: '#4dabf7', emissiveIntensity: 0.4, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.9 });
  const parts: BufferGeometry[] = [];
  let r = 7;
  const rnd = (): number => (r = (r * 9301 + 49297) % 233280) / 233280;
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    for (let i = 0; i < 5; i++) {
      const h = 0.6 + rnd() * 1.1;
      const g = new ConeGeometry(0.16 + rnd() * 0.1, h, 5);
      g.rotateZ((rnd() - 0.5) * 0.6);
      g.rotateX((rnd() - 0.5) * 0.6);
      g.translate(cx * (a.width / 2 - 1.3) + (rnd() - 0.5) * 0.8, h / 2, cz * (a.depth / 2 - 1.3) + (rnd() - 0.5) * 0.8);
      parts.push(g);
    }
  }
  root.add(new Mesh(merge(parts), ice));
  return {
    root,
    update(t, e) {
      ice.emissiveIntensity = 0.3 + e * 2.2 * (0.6 + 0.4 * Math.sin(t * 5));
    },
  };
}

function floodlights(a: SceneryArena): Piece {
  const root = new Group();
  const steel = new MeshStandardMaterial({ color: '#495057', metalness: 0.8, roughness: 0.4 });
  const lamp = glow('#fff8e1', 4);
  const beam = new MeshBasicMaterial({ color: '#fff3bf', transparent: true, opacity: 0.08, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const beams: Mesh[] = [];
  for (const s of [-1, 1]) {
    const x = s * Math.min(a.width / 2 - 1, 5.8);
    root.add(at(new Mesh(new BoxGeometry(0.16, 6, 0.16), steel), x, 3, -1.4));
    root.add(at(new Mesh(new BoxGeometry(1.4, 0.5, 0.2), lamp), x, 6.1, -1.3));
    const b = at(new Mesh(new ConeGeometry(2.2, 6.2, 16, 1, true), beam), x - s * 1.6, 3.1, -0.6);
    b.rotation.z = -s * 0.45;
    beams.push(b);
    root.add(b);
  }
  return {
    root,
    update(t, e) {
      beam.opacity = 0.05 + e * 0.07;
      lamp.emissiveIntensity = 3 + e * 2 + Math.sin(t * 30) * 0.15 * e;
    },
  };
}

function bunting(a: SceneryArena): Piece {
  const root = new Group();
  const cane = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 });
  const stripe = new MeshStandardMaterial({ color: '#e03131', roughness: 0.35 });
  const flagColors = ['#e03131', '#ffd43b', '#40c057', '#4dabf7', '#f783ac'];
  const span = Math.min(a.width / 2 - 2, 9);
  const poles: BufferGeometry[] = [];
  const stripes: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    // Tall enough to reach below the view as the tower (and the camera) climbs.
    const p = new CylinderGeometry(0.1, 0.1, 14, 10);
    p.translate(s * span, -1, -1.2);
    poles.push(p);
    for (let k = 0; k < 14; k++) {
      const b = new CylinderGeometry(0.105, 0.105, 0.25, 10);
      b.rotateZ(0.35);
      b.translate(s * span, -7.5 + k, -1.2);
      stripes.push(b);
    }
  }
  root.add(new Mesh(merge(poles), cane), new Mesh(merge(stripes), stripe));
  const tri = new BufferGeometry();
  tri.setAttribute('position', new BufferAttribute(new Float32Array([-0.18, 0, 0, 0.18, 0, 0, 0, -0.38, 0]), 3));
  tri.computeVertexNormals();
  const n = Math.round((span * 2) / 0.5);
  // All pennants are one instanced draw, each with its own colour and flutter.
  const flags = new InstancedMesh(tri, new MeshStandardMaterial({ side: DoubleSide, roughness: 0.6 }), n + 1);
  const spots: Vector3[] = [];
  const c = new Color();
  for (let i = 0; i <= n; i++) {
    const x = -span + (i / n) * span * 2;
    spots.push(new Vector3(x, 5.8 - 0.9 * (1 - (x / span) ** 2), -1.2));
    flags.setColorAt(i, c.set(flagColors[i % flagColors.length]!));
  }
  root.add(flags);
  const m4 = new Matrix4();
  const q = new Quaternion();
  const eul = new Euler();
  const one = new Vector3(1, 1, 1);
  return {
    root,
    update(t, e) {
      spots.forEach((p, i) => flags.setMatrixAt(i, m4.compose(p, q.setFromEuler(eul.set(Math.sin(t * (2 + e * 4) + i * 0.7) * (0.15 + e * 0.35), 0, 0)), one)));
      flags.instanceMatrix.needsUpdate = true;
    },
  };
}

function disco(): Piece {
  const root = new Group();
  const mirror = new MeshStandardMaterial({ color: '#dee2e6', metalness: 1, roughness: 0.12, flatShading: true, emissive: '#ffffff', emissiveIntensity: 0.25 });
  const ball = at(new Mesh(new IcosahedronGeometry(0.75, 2), mirror), 0, 6.4, -0.6);
  root.add(at(new Mesh(new CylinderGeometry(0.02, 0.02, 2, 4), new MeshStandardMaterial({ color: '#868e96' })), 0, 7.8, -0.6), ball);
  const colors = ['#f783ac', '#4dabf7', '#ffd43b'];
  const cones: Mesh[] = [];
  const beamMats = colors.map((c) => new MeshBasicMaterial({ color: c, transparent: true, opacity: 0.1, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
  colors.forEach((_, i) => {
    const geo = new ConeGeometry(1.4, 7, 16, 1, true);
    geo.translate(0, -3.5, 0);
    const c = at(new Mesh(geo, beamMats[i]!), (i - 1) * 6, 7.5, -1.2);
    cones.push(c);
    root.add(c);
  });
  return {
    root,
    update(t, e) {
      ball.rotation.y = t * 0.8;
      cones.forEach((c, i) => {
        c.rotation.z = Math.sin(t * (0.9 + e) + i * 2.1) * 0.5;
        (c.material as MeshBasicMaterial).opacity = 0.06 + e * 0.1;
      });
      mirror.emissiveIntensity = 0.25 + e * 0.5 * (0.5 + 0.5 * Math.sin(t * 9));
    },
  };
}

const AURORA_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const AURORA_FRAG = /* glsl */ `
uniform float uTime;
uniform float uEnergy;
varying vec2 vUv;
void main() {
  float wave = sin(vUv.x * 18.0 + uTime * 0.7) * 0.06 + sin(vUv.x * 7.0 - uTime * 0.4) * 0.08;
  float band = smoothstep(0.0, 0.35, vUv.y - wave) * (1.0 - smoothstep(0.35, 1.0, vUv.y - wave));
  float rays = 0.6 + 0.4 * sin(vUv.x * 120.0 + uTime * 2.0 + sin(vUv.x * 9.0) * 4.0);
  vec3 col = mix(vec3(0.15, 1.0, 0.6), vec3(0.6, 0.3, 1.0), smoothstep(0.4, 1.0, vUv.y));
  gl_FragColor = vec4(col * (0.9 + uEnergy), band * rays * (0.35 + uEnergy * 0.3) * smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x)));
}`;

function aurora(a: SceneryArena): Piece {
  const root = new Group();
  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uEnergy: { value: 0 } },
    vertexShader: AURORA_VERT,
    fragmentShader: AURORA_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    fog: false,
  });
  const geo = new PlaneGeometry(a.width + 60, 14, 1, 1);
  root.add(at(new Mesh(geo, mat), a.width / 2 - 20, 16, -50));
  return {
    root,
    update(t, e) {
      mat.uniforms.uTime!.value = t;
      mat.uniforms.uEnergy!.value = e;
    },
  };
}

function marquee(): Piece {
  const root = new Group();
  const frame = new MeshStandardMaterial({ color: '#5f3dc4', roughness: 0.4, metalness: 0.3 });
  const W = 18, H = 7;
  root.add(at(new Mesh(new BoxGeometry(0.4, H, 0.3), frame), -W / 2, H / 2, -1.5), at(new Mesh(new BoxGeometry(0.4, H, 0.3), frame), W / 2, H / 2, -1.5), at(new Mesh(new BoxGeometry(W + 0.4, 0.4, 0.3), frame), 0, H, -1.5));
  const path: [number, number][] = [];
  for (let y = 0.4; y < H; y += 0.5) path.push([-W / 2, y]);
  for (let x = -W / 2; x <= W / 2; x += 0.5) path.push([x, H]);
  for (let y = H; y > 0.3; y -= 0.5) path.push([W / 2, y]);
  // One instanced draw for every bulb; lit ones are brighter than white so they bloom.
  const bulbs = new InstancedMesh(new SphereGeometry(0.09, 8, 6), new MeshBasicMaterial(), path.length);
  const m4 = new Matrix4();
  path.forEach(([x, y], i) => bulbs.setMatrixAt(i, m4.makeTranslation(x, y, -1.32)));
  const on = new Color('#ffe066').multiplyScalar(3);
  const off = new Color('#5c4a1a');
  root.add(bulbs);
  return {
    root,
    update(t, e) {
      const step = Math.floor(t * (6 + e * 14));
      for (let i = 0; i < path.length; i++) bulbs.setColorAt(i, e > 0.9 || (i + step) % 3 === 0 ? on : off);
      bulbs.instanceColor!.needsUpdate = true;
    },
  };
}

function stalactites(): Piece {
  const root = new Group();
  const ice = new MeshStandardMaterial({ color: '#c5f6fa', emissive: '#66d9e8', emissiveIntensity: 0.25, roughness: 0.08, metalness: 0.1 });
  const parts: BufferGeometry[] = [];
  let r = 11;
  const rnd = (): number => (r = (r * 9301 + 49297) % 233280) / 233280;
  for (let x = -16; x <= 16; x += 0.7 + rnd() * 0.6) {
    const h = 0.8 + rnd() * 2.4;
    const g = new ConeGeometry(0.18 + rnd() * 0.22, h, 6);
    g.rotateX(Math.PI);
    g.translate(x, -h / 2, -1.6 - rnd() * 1.2);
    parts.push(g);
  }
  const hang = new Mesh(merge(parts), ice);
  root.add(hang);
  return {
    root,
    update(t, e, m) {
      // Hang from the top of the view.
      hang.position.y = (m.anchorY ?? 12) + 0.5;
      ice.emissiveIntensity = 0.25 + e * 1.4 * (0.7 + 0.3 * Math.sin(t * 8));
    },
  };
}

function garden(a: SceneryArena): Piece {
  const root = new Group();
  const stem = new MeshStandardMaterial({ color: '#2f9e44', roughness: 0.8 });
  const petals = ['#f783ac', '#ffd43b', '#ffffff', '#b197fc'].map((c) => new MeshStandardMaterial({ color: c, roughness: 0.6 }));
  const stems: BufferGeometry[] = [];
  const heads: BufferGeometry[][] = petals.map(() => []);
  let r = 5;
  const rnd = (): number => (r = (r * 9301 + 49297) % 233280) / 233280;
  const hw = a.width / 2 - 1.1, hd = a.depth / 2 - 1.1;
  for (let i = 0; i < 56; i++) {
    // Around the edge of the board, never on it.
    const side = i % 4;
    const u = rnd() * 2 - 1;
    const x = side < 2 ? u * hw : (side === 2 ? -1 : 1) * (hw + rnd() * 0.6);
    const z = side < 2 ? (side === 0 ? -1 : 1) * (hd + rnd() * 0.6) : u * hd;
    const h = 0.25 + rnd() * 0.25;
    const s = new CylinderGeometry(0.02, 0.02, h, 4);
    s.translate(x, h / 2, z);
    stems.push(s);
    const hd2 = new IcosahedronGeometry(0.09 + rnd() * 0.05, 0);
    hd2.translate(x, h, z);
    heads[i % petals.length]!.push(hd2);
  }
  const sway = new Group();
  sway.add(new Mesh(merge(stems), stem));
  heads.forEach((list, i) => sway.add(new Mesh(merge(list), petals[i]!)));
  root.add(sway);
  return {
    root,
    update(t, e) {
      const k = 1 + e * 0.35 * (0.5 + 0.5 * Math.sin(t * 6));
      sway.scale.set(1, k, 1);
    },
  };
}

function lanterns(a: SceneryArena): Piece {
  const root = new Group();
  const paper = glow('#ffb347', 2.2);
  const cord = new MeshBasicMaterial({ color: '#3b2a1a' });
  const span = a.width / 2 - 1.5;
  root.add(at(new Mesh(new BoxGeometry(span * 2, 0.02, 0.02), cord), 0, 5.6, -1.8));
  const geo = new SphereGeometry(0.22, 12, 8);
  geo.scale(1, 1.3, 1);
  const ls: Mesh[] = [];
  for (let x = -span + 0.8; x <= span - 0.8; x += 1.6) {
    const l = at(new Mesh(geo, paper), x, 5.25, -1.8);
    ls.push(l);
    root.add(l);
  }
  return {
    root,
    update(t, e) {
      ls.forEach((l, i) => (l.rotation.z = Math.sin(t * 1.3 + i) * 0.08));
      paper.emissiveIntensity = 1.8 + e * 2 + Math.sin(t * 3.1) * 0.15;
    },
  };
}

const BUILD: Record<SceneryKind, (a: SceneryArena) => Piece> = {
  braziers,
  snowfort: snowFort,
  neon,
  crystals,
  floodlights,
  bunting,
  disco,
  aurora,
  marquee,
  stalactites,
  garden,
  lanterns,
};

/** Builds, updates and frees the current game's set piece. */
export class Scenery {
  private piece: Piece | null = null;
  private key = '';
  private time = 0;

  constructor(private readonly parent: Object3D) {}

  sync(model: SceneryModel | undefined, arena: SceneryArena, dt: number): void {
    const key = model ? `${model.kind}:${arena.width}x${arena.depth}` : '';
    if (key !== this.key) {
      this.clear();
      this.key = key;
      if (model) {
        this.piece = BUILD[model.kind](arena);
        this.piece.root.traverse((o) => ((o as Mesh).castShadow = false));
        this.parent.add(this.piece.root);
      }
    }
    if (!this.piece || !model) return;
    this.time += dt;
    const e = Math.max(0, Math.min(1, model.energy ?? 0));
    this.piece.update(this.time, e, model);
    if (model.anchorY !== undefined && model.kind === 'bunting') this.piece.root.position.y = Math.max(0, model.anchorY - 3.5);
  }

  clear(): void {
    if (!this.piece) return;
    const mats = new Set<Material>();
    this.piece.root.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      if ((m as InstancedMesh).isInstancedMesh) (m as InstancedMesh).dispose();
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    });
    this.piece.extra?.forEach((m) => mats.add(m));
    mats.forEach((m) => m.dispose());
    this.piece.root.removeFromParent();
    this.piece = null;
    this.key = '';
  }
}

export const sceneryKinds = Object.keys(BUILD) as SceneryKind[];
