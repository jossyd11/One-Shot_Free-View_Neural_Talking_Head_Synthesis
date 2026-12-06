import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  Box3,
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  Scene as ThreeScene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';
import { wrapText } from '../output/text';
import { loadPako, PakoActor } from '../pixpako/render/PakoModel';
import type { GameTheme } from '../pixpako/render/gameThemes';
import { World } from '../pixpako/render/World';
import type { HeroAnim } from '../pixpako/core/hero';
import type { PropId, SetId } from './bible';
import type { Aspect, Scene, Script, Shot } from './planner';

/**
 * PAKOENGINE's film set: the PIXPAKO world and the approved PAKO model, dressed per Story Bible
 * place, filmed with simple camera moves, and composed into a vertical or horizontal frame with
 * word-by-word captions. The page around it stays black and white; the sets are colourful.
 */

/** A world look per set (same shape as the arcade game themes). */
export const SET_THEMES: Readonly<Record<SetId, GameTheme>> = {
  garage: { sky: ['#140d08', '#3b2412', '#a8642a'], far: '#4a2e17', near: '#2b1a0d', floor: '#3a3632', cap: '#57524b', sun: '#ffc27a', hemiSky: '#ffb36b', hemiGround: '#2a1a10', particles: ['#ffd9a0', '#c8a27a'], fall: 0.06, size: 0.035, accent: '#ffb347' },
  yawa: { sky: ['#04202e', '#0d6c8c', '#bff3ff'], far: '#2b8fb0', near: '#14607c', floor: '#cfefff', cap: '#ffffff', sun: '#e6fbff', hemiSky: '#b8f0ff', hemiGround: '#1e4f66', particles: ['#ffffff', '#bdf3ff'], fall: 0.3, size: 0.08, accent: '#5ce1ff' },
  slice: { sky: ['#2a0606', '#8c1c13', '#ff9e5e'], far: '#6e1a12', near: '#3d0e0a', floor: '#5a2a1c', cap: '#f2c48d', sun: '#ffd0a0', hemiSky: '#ff8f6b', hemiGround: '#3b120c', particles: ['#ffd166', '#ff9e5e'], fall: -0.2, size: 0.045, accent: '#ff5a3c' },
  lab: { sky: ['#021414', '#0b4f4a', '#5ee0c8'], far: '#0f3d3a', near: '#0a2a28', floor: '#1d2b2b', cap: '#6af0d6', sun: '#c9fff4', hemiSky: '#7dffe4', hemiGround: '#082220', particles: ['#6af0d6', '#ffffff'], fall: -0.1, size: 0.03, accent: '#2ee6c3' },
  row: { sky: ['#120a26', '#5a2a6e', '#ff9a5a'], far: '#3b2050', near: '#22122f', floor: '#2c2430', cap: '#8a7a90', sun: '#ffb38a', hemiSky: '#c78bff', hemiGround: '#1a1022', particles: ['#ffcf8a'], fall: 0.05, size: 0.03, accent: '#ff8a5c' },
  christmas: { sky: ['#050b24', '#16306b', '#6f8fd6'], far: '#1f3770', near: '#132551', floor: '#e8f0ff', cap: '#ffffff', sun: '#ffe6b0', hemiSky: '#9fb8ff', hemiGround: '#1c2a55', particles: ['#ffffff'], fall: 0.9, size: 0.09, accent: '#ff4d4d' },
  bubble: { sky: ['#03040a', '#0f1a3a', '#3a6a9a'], far: '#0e1a33', near: '#0a1226', floor: '#1a2a44', cap: '#9fd8ff', sun: '#a8e6ff', hemiSky: '#6fb8ff', hemiGround: '#050a18', particles: ['#9fd8ff', '#ffffff', '#ffe08a'], fall: -0.15, size: 0.05, accent: '#7fd4ff' },
  knot: { sky: ['#07021a', '#3b1a7a', '#ffb3e6'], far: '#2a1460', near: '#170a3a', floor: '#2b2350', cap: '#c7b8ff', sun: '#ffe2f5', hemiSky: '#c9a8ff', hemiGround: '#140a30', particles: ['#ffffff', '#ffd6f5', '#a8e6ff'], fall: -0.35, size: 0.06, accent: '#c77dff' },
  sky: { sky: ['#0a0010', '#4a0d4f', '#ff5a3c'], far: '#2a0830', near: '#160418', floor: '#2a2030', cap: '#4a3048', sun: '#ffb0a0', hemiSky: '#ff7ab0', hemiGround: '#1a0618', particles: ['#ffffff', '#ffd166', '#ff7ab0'], fall: 0.6, size: 0.06, accent: '#ff3c6e' },
};

export const SET_LABEL: Record<SetId, string> = {
  garage: 'Garage',
  yawa: 'Yawa Zone',
  slice: 'Slice shop',
  lab: "CHAGY's lab",
  row: 'Mercenary Row',
  christmas: 'Christmas street',
  bubble: 'Inside the bubble',
  sky: 'The sky cracked',
  knot: 'Inside the Knot',
};

export const OUTPUT_SIZE = (aspect: Aspect, hd: boolean): { w: number; h: number } => {
  const long = hd ? 1920 : 1280;
  const short = hd ? 1080 : 720;
  return aspect === '9:16' ? { w: short, h: long } : { w: long, h: short };
};

/** Frees the GPU memory of everything under a group: geometries, materials and their textures. */
function disposeTree(root: Object3D): void {
  const seen = new Set<object>();
  root.traverse((o) => {
    const m = o as Mesh;
    m.geometry?.dispose();
    const mats = (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as (Material & { map?: { dispose(): void } | null })[];
    for (const mat of mats) {
      if (seen.has(mat)) continue;
      seen.add(mat);
      if (mat.map && !seen.has(mat.map)) {
        seen.add(mat.map);
        mat.map.dispose();
      }
      mat.dispose();
    }
  });
}

const ease = (x: number): number => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

/** A canvas texture with text, for signs, labels and the receipt. */
function textTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const std = (color: string, extra: Partial<{ roughness: number; metalness: number; emissive: string; emissiveIntensity: number; transparent: boolean; opacity: number }> = {}): MeshStandardMaterial =>
  new MeshStandardMaterial({ color, roughness: extra.roughness ?? 0.7, metalness: extra.metalness ?? 0, emissive: extra.emissive ?? '#000000', emissiveIntensity: extra.emissiveIntensity ?? 1, transparent: extra.transparent ?? false, opacity: extra.opacity ?? 1 });

function box(w: number, h: number, d: number, mat: Material, x: number, y: number, z: number): Mesh {
  const m = new Mesh(new BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Live state the renderer needs besides the script. */
export interface FrameInfo {
  /** Seconds into the script. */
  t: number;
  /** Actual voice-over timing per scene index (from the rendered audio), if any. */
  voice?: ReadonlyMap<number, { start: number; dur: number }>;
  /** Shown only while the post still needs approval. */
  draft: boolean;
  /** Short call to action for the final seconds. */
  cta: string;
  /** Captions on or off. */
  captions: boolean;
}

export class Director {
  readonly renderer: WebGLRenderer;
  private readonly three = new ThreeScene();
  private readonly camera = new PerspectiveCamera(45, 9 / 16, 0.1, 300);
  private readonly world: World;
  private actor: PakoActor | null = null;
  private readonly dressing = new Group();
  private readonly propGroup = new Group();
  private readonly props = new Map<PropId, Object3D>();
  private currentSet: SetId | null = null;
  private sceneIndex = -1;
  private sceneTime = 0;
  private lastT = 0;
  private aspect: Aspect = '9:16';
  private w = 720;
  private h = 1280;
  private clip: HTMLVideoElement | null = null;
  /** The clip has shown a frame, so brief buffering (e.g. when it loops) keeps the last frame instead of the 3D set. */
  private clipSeen = false;
  /** Whether the last frame came from real gameplay footage (drives the GAMEPLAY tag). */
  private drewClip = false;
  private receiptTex: CanvasTexture | null = null;
  private receiptText = '';
  private countdownTex: CanvasTexture | null = null;
  private countdownN = -1;
  private crateTex: CanvasTexture | null = null;
  private crateLabel = '';
  private oneTex: CanvasTexture | null = null;
  private oneText = '';
  private readonly lights: Mesh[] = [];
  private readonly bulb = new PointLight('#ffcf8a', 0, 12, 1.6);

  constructor(private readonly out: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.world = new World(this.three);
    this.three.add(this.dressing, this.propGroup, this.bulb);
    this.buildProps();
    this.setFormat('9:16', false);
  }

  async load(lite: boolean, onProgress?: (f: number) => void): Promise<void> {
    const asset = await loadPako(lite, onProgress);
    this.actor = new PakoActor(asset, 1.7);
    this.three.add(this.actor.root);
    this.actor.play('idle');
  }

  get loaded(): boolean {
    return !!this.actor;
  }

  setFormat(aspect: Aspect, hd: boolean): void {
    this.aspect = aspect;
    const { w, h } = OUTPUT_SIZE(aspect, hd);
    this.w = w;
    this.h = h;
    this.out.width = w;
    this.out.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = aspect === '9:16' ? 52 : 34;
    this.camera.updateProjectionMatrix();
  }

  /** Real gameplay footage (Shield Moments) in place of the 3D set; null returns to the set. */
  setClip(video: HTMLVideoElement | null): void {
    if (video !== this.clip) this.clipSeen = false;
    this.clip = video;
  }

  /** Restart from the first scene (preview or export). */
  reset(): void {
    this.sceneIndex = -1;
    this.lastT = 0;
  }

  // ---- Sets -------------------------------------------------------------------------------------

  private setSet(set: SetId): void {
    if (set === this.currentSet) return;
    this.currentSet = set;
    this.world.buildArena(40, 16);
    this.world.setBoardVisible(false);
    this.world.setGameTheme(SET_THEMES[set]);
    disposeTree(this.dressing);
    this.dressing.clear();
    this.lights.length = 0;
    this.bulb.intensity = 0;
    const g = this.dressing;
    const wall = (color: string, tex?: CanvasTexture): Mesh => {
      const m = new Mesh(new PlaneGeometry(30, 12), new MeshStandardMaterial({ color, roughness: 0.95, map: tex ?? null }));
      m.position.set(0, 6, -5);
      m.receiveShadow = true;
      return m;
    };
    if (set === 'garage') {
      g.add(wall('#5b4636'));
      // Roller door outline, shelves, a workbench and a hanging bulb.
      const trim = std('#2a2019');
      for (let i = 0; i < 8; i++) g.add(box(5.4, 0.06, 0.05, trim, -3.2, 0.5 + i * 0.45, -4.95));
      g.add(box(0.15, 3.8, 0.1, trim, -6, 1.9, -4.9), box(0.15, 3.8, 0.1, trim, -0.4, 1.9, -4.9));
      const wood = std('#7a5634');
      for (let i = 0; i < 3; i++) g.add(box(2.6, 0.08, 0.6, wood, 3.4, 0.8 + i * 0.8, -4.6));
      for (let i = 0; i < 6; i++) g.add(box(0.3, 0.3, 0.3, std(['#c0392b', '#d4a017', '#2e8b57'][i % 3]!), 2.5 + (i % 3) * 0.8, 1.05 + Math.floor(i / 3) * 0.8, -4.55));
      g.add(box(2.4, 0.9, 1, wood, -3.4, 0.45, -3.6));
      const bulb = new Mesh(new SphereGeometry(0.09, 12, 8), new MeshBasicMaterial({ color: '#ffe2a8' }));
      bulb.position.set(0.4, 3.5, -0.5);
      g.add(bulb);
      this.bulb.position.set(0.4, 3.4, -0.5);
      this.bulb.color.set('#ffcf8a');
      this.bulb.intensity = 14;
    } else if (set === 'slice') {
      const tiles = textTexture(256, 256, (c) => {
        c.fillStyle = '#f1e3cf';
        c.fillRect(0, 0, 256, 256);
        c.fillStyle = '#b0302a';
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) c.fillRect(x * 32, y * 32, 32, 32);
      });
      tiles.repeat.set(8, 3);
      tiles.wrapS = tiles.wrapT = RepeatWrapping;
      g.add(wall('#ffffff', tiles));
      g.add(box(6, 1.05, 1.1, std('#6b2a1a'), 0, 0.52, -2.2), box(6.2, 0.08, 1.2, std('#e9d8c0'), 0, 1.08, -2.2));
      const sign = new Mesh(
        new PlaneGeometry(2.3, 0.65),
        new MeshBasicMaterial({
          map: textTexture(512, 144, (c) => {
            c.fillStyle = '#1a0503';
            c.fillRect(0, 0, 512, 144);
            c.font = '700 76px "Space Grotesk", Inter, sans-serif';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.shadowColor = '#ff5a3c';
            c.shadowBlur = 24;
            c.fillStyle = '#ffb199';
            c.fillText("MAMA CRUST'S", 256, 76);
          }),
        }),
      );
      sign.position.set(0, 2.9, -4.9);
      g.add(sign);
      this.bulb.position.set(0, 3, -1);
      this.bulb.color.set('#ff9a6b');
      this.bulb.intensity = 10;
    } else if (set === 'lab') {
      g.add(wall('#123432'));
      const glow = new MeshBasicMaterial({ color: '#4ff5d2' });
      for (let i = 0; i < 6; i++) {
        g.add(box(1.6, 2.4, 0.5, std('#1f3d3b', { metalness: 0.5, roughness: 0.4 }), -5 + i * 2, 1.2, -4.4));
        const strip = new Mesh(new PlaneGeometry(1.2, 0.06), glow);
        strip.position.set(-5 + i * 2, 1.6 + (i % 3) * 0.3, -4.14);
        g.add(strip);
      }
      this.bulb.position.set(0, 3, 0);
      this.bulb.color.set('#7dffe4');
      this.bulb.intensity = 8;
    } else if (set === 'row') {
      const shutter = textTexture(128, 256, (c) => {
        c.fillStyle = '#4a4050';
        c.fillRect(0, 0, 128, 256);
        c.fillStyle = '#2e2733';
        for (let y = 0; y < 256; y += 16) c.fillRect(0, y, 128, 5);
      });
      for (let i = -3; i <= 3; i++) {
        const door = new Mesh(new PlaneGeometry(1.6, 2.6), new MeshStandardMaterial({ map: shutter, roughness: 0.8 }));
        door.position.set(i * 2.6, 1.3, -4.2);
        g.add(door, box(2.2, 3.6, 0.3, std('#2a1f33'), i * 2.6, 1.8, -4.45));
      }
      for (const x of [-4, 4]) {
        g.add(box(0.1, 3.4, 0.1, std('#1a1420'), x, 1.7, -2.5));
        const lamp = new Mesh(new SphereGeometry(0.14, 10, 8), new MeshBasicMaterial({ color: '#ffcf8a' }));
        lamp.position.set(x, 3.45, -2.5);
        g.add(lamp);
      }
      this.bulb.position.set(-4, 3.3, -2.3);
      this.bulb.color.set('#ffb070');
      this.bulb.intensity = 10;
    } else if (set === 'christmas') {
      // A house front with a lit window and a string of lights along the roof line.
      g.add(box(8, 4, 0.5, std('#3b2a3a'), -1.5, 2, -5));
      const win = new Mesh(new PlaneGeometry(1.4, 1.1), new MeshBasicMaterial({ color: '#ffd98a' }));
      win.position.set(1, 2, -4.74);
      g.add(win);
      const cols = ['#ff4d4d', '#ffd43b', '#69db7c', '#4dabf7'];
      for (let i = 0; i < 22; i++) {
        const b = new Mesh(new SphereGeometry(0.06, 8, 6), new MeshBasicMaterial({ color: cols[i % 4] }));
        b.position.set(-5.4 + i * 0.37, 4 - Math.sin((i / 21) * Math.PI) * 0.25, -4.7);
        b.userData.base = new Color(cols[i % 4]);
        g.add(b);
        this.lights.push(b);
      }
    } else if (set === 'yawa') {
      const ice = std('#bff3ff', { roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85 });
      for (let i = 0; i < 14; i++) {
        const c = new Mesh(new ConeGeometry(0.25 + (i % 3) * 0.15, 1.2 + (i % 4) * 0.7, 6), ice);
        c.position.set(-7 + i * 1.1, 0.6, -3 - (i % 3) * 1.2);
        c.rotation.z = ((i % 5) - 2) * 0.12;
        g.add(c);
      }
    } else if (set === 'bubble') {
      const shard = std('#9fd8ff', { emissive: '#3a7ab8', emissiveIntensity: 0.6, transparent: true, opacity: 0.7 });
      for (let i = 0; i < 18; i++) {
        const s = new Mesh(new IcosahedronGeometry(0.12 + (i % 4) * 0.06, 0), shard);
        s.position.set(Math.sin(i * 2.4) * (2 + (i % 3)), 0.6 + (i % 5) * 0.6, Math.cos(i * 2.4) * 2 - 1.5);
        s.userData.spin = 0.3 + (i % 5) * 0.2;
        g.add(s);
      }
    } else if (set === 'knot') {
      // Time tied in a knot: slow interlocking rings of light, and snow falling up (theme particles).
      const cols = ['#c77dff', '#ffb3e6', '#a8e6ff', '#ffe08a'];
      for (let i = 0; i < 9; i++) {
        const ring = new Mesh(
          new TorusGeometry(2.2 + (i % 3) * 1.4, 0.035 + (i % 2) * 0.02, 8, 96),
          new MeshBasicMaterial({ color: cols[i % cols.length], transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false }),
        );
        ring.position.set(Math.sin(i * 1.3) * 1.2, 2.2 + (i % 4) * 0.5, -3.5 - (i % 3) * 1.5);
        ring.rotation.set(i * 0.7, i * 0.4, 0);
        ring.userData.spin = 0.06 + (i % 4) * 0.04;
        g.add(ring);
      }
      // Frozen calendar pages: every December at once.
      const page = textTexture(128, 160, (c) => {
        c.fillStyle = '#f5f0ff';
        c.fillRect(0, 0, 128, 160);
        c.fillStyle = '#c0392b';
        c.fillRect(0, 0, 128, 34);
        c.fillStyle = '#ffffff';
        c.font = '700 20px "Space Grotesk", sans-serif';
        c.textAlign = 'center';
        c.fillText('DEC', 64, 25);
        c.fillStyle = '#1a1033';
        c.font = '700 76px "Space Grotesk", sans-serif';
        c.fillText('24', 64, 118);
      });
      const pageMat = new MeshBasicMaterial({ map: page, transparent: true, opacity: 0.85, side: DoubleSide });
      for (let i = 0; i < 12; i++) {
        const p = new Mesh(new PlaneGeometry(0.4, 0.5), pageMat);
        p.position.set(Math.sin(i * 2.1) * (2.4 + (i % 3)), 0.8 + (i % 5) * 0.55, Math.cos(i * 2.1) * 1.6 - 2);
        p.userData.spin = 0.2 + (i % 3) * 0.15;
        g.add(p);
      }
    } else if (set === 'sky') {
      const crack = new Mesh(
        new PlaneGeometry(26, 14),
        new MeshBasicMaterial({
          transparent: true,
          blending: AdditiveBlending,
          depthWrite: false,
          map: textTexture(512, 256, (c) => {
            c.strokeStyle = '#fff2c2';
            c.lineWidth = 5;
            c.shadowColor = '#ff7ab0';
            c.shadowBlur = 18;
            c.beginPath();
            let x = 40;
            let y = 60;
            c.moveTo(x, y);
            for (let i = 0; i < 12; i++) {
              x += 36;
              y += (i % 2 ? -1 : 1) * (18 + (i % 3) * 14);
              c.lineTo(x, y);
            }
            c.stroke();
          }),
        }),
      );
      crack.position.set(0, 7, -12);
      g.add(crack);
    }
  }

  // ---- Props ------------------------------------------------------------------------------------

  private buildProps(): void {
    // The machine under a tarp (with a small red light that blinks with the hum).
    const tarp = new Group();
    const cloth = std('#5d6b4a', { roughness: 0.95 });
    tarp.add(box(1.3, 1, 1, cloth, 0, 0.5, 0));
    const drape = new Mesh(new CylinderGeometry(0.5, 0.9, 0.5, 5), cloth);
    drape.position.y = 1.2;
    drape.castShadow = true;
    tarp.add(drape);
    const led = new Mesh(new SphereGeometry(0.04, 8, 6), new MeshBasicMaterial({ color: '#ff3030' }));
    led.position.set(0.5, 0.25, 0.52);
    led.name = 'led';
    tarp.add(led);
    tarp.position.set(1.8, 0, -0.9);
    this.addProp('tarp', tarp);

    // The stasis bubble.
    const bubble = new Group();
    const shell = new Mesh(
      new SphereGeometry(1.25, 40, 24),
      new MeshStandardMaterial({ color: '#9ff0ff', emissive: '#2bb6e0', emissiveIntensity: 0.35, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, side: DoubleSide, depthWrite: false }),
    );
    const lattice = new Mesh(new IcosahedronGeometry(1.27, 2), new MeshBasicMaterial({ color: '#c9fbff', wireframe: true, transparent: true, opacity: 0.18, blending: AdditiveBlending, depthWrite: false }));
    bubble.add(shell, lattice);
    bubble.position.y = 0.95;
    bubble.scale.set(1, 1.15, 1);
    this.addProp('bubble', bubble);

    // The receipt: a paper strip that unrolls, with the invoice line printed on it.
    this.receiptTex = textTexture(256, 1024, () => undefined);
    const receipt = new Mesh(new PlaneGeometry(0.42, 1.7), new MeshStandardMaterial({ map: this.receiptTex, roughness: 0.9, side: DoubleSide }));
    receipt.position.set(0.42, 1.1, 0.5);
    receipt.rotation.y = -0.35;
    this.addProp('receipt', receipt);

    // A pizza box on a small table.
    const pizza = new Group();
    pizza.add(box(0.9, 0.06, 0.9, std('#6b4a30'), 0, 0.82, 0), box(0.08, 0.8, 0.08, std('#3b2a1c'), 0, 0.4, 0));
    const lid = new Mesh(
      new BoxGeometry(0.5, 0.08, 0.5),
      [std('#e8d7b8'), std('#e8d7b8'), new MeshStandardMaterial({ map: textTexture(128, 128, (c) => {
        c.fillStyle = '#f5ead6';
        c.fillRect(0, 0, 128, 128);
        c.fillStyle = '#c0392b';
        c.font = '700 30px "Space Grotesk", sans-serif';
        c.textAlign = 'center';
        c.fillText('SLICE', 64, 74);
      }) }), std('#e8d7b8'), std('#e8d7b8'), std('#e8d7b8')],
    );
    lid.position.y = 0.89;
    lid.castShadow = true;
    pizza.add(lid);
    pizza.position.set(-1.1, 0, 0.2);
    this.addProp('pizza', pizza);

    // A window with a child's plate on the sill.
    const win = new Group();
    const frame = std('#e9e4da');
    win.add(box(1.3, 0.08, 0.12, frame, 0, 1.9, 0), box(1.3, 0.08, 0.12, frame, 0, 0.9, 0), box(0.08, 1.08, 0.12, frame, -0.62, 1.4, 0), box(0.08, 1.08, 0.12, frame, 0.62, 1.4, 0));
    const glass = new Mesh(new PlaneGeometry(1.16, 0.94), new MeshBasicMaterial({ color: '#0d1426' }));
    glass.position.set(0, 1.4, -0.02);
    glass.name = 'glass';
    win.add(glass, box(1.5, 0.06, 0.4, frame, 0, 0.86, 0.15));
    const plate = new Mesh(new CylinderGeometry(0.17, 0.14, 0.03, 24), std('#ffffff', { roughness: 0.3 }));
    plate.position.set(0.1, 0.905, 0.2);
    const cookie = new Mesh(new CylinderGeometry(0.06, 0.06, 0.02, 16), std('#b07a3c'));
    cookie.position.set(0.06, 0.93, 0.2);
    const carrot = new Mesh(new ConeGeometry(0.025, 0.16, 8), std('#ff8a1f'));
    carrot.rotation.z = Math.PI / 2;
    carrot.position.set(0.16, 0.93, 0.22);
    win.add(plate, cookie, carrot);
    win.position.set(-1.7, 0, -1.4);
    this.addProp('window', win);

    // BIGBANG's countdown in the sky.
    this.countdownTex = textTexture(256, 256, () => undefined);
    const cd = new Mesh(new PlaneGeometry(3, 3), new MeshBasicMaterial({ map: this.countdownTex, transparent: true, blending: AdditiveBlending, depthWrite: false }));
    cd.position.set(0, 4.6, -6);
    const ring = new Mesh(new TorusGeometry(1.8, 0.05, 8, 64), new MeshBasicMaterial({ color: '#ffd166', blending: AdditiveBlending, transparent: true }));
    ring.position.copy(cd.position);
    const cdg = new Group();
    cdg.add(cd, ring);
    this.addProp('countdown', cdg);

    // A Christmas tree.
    const tree = new Group();
    const green = std('#1f7a4a', { roughness: 0.8 });
    for (let i = 0; i < 3; i++) {
      const c = new Mesh(new ConeGeometry(0.9 - i * 0.22, 1, 10), green);
      c.position.y = 0.8 + i * 0.55;
      c.castShadow = true;
      tree.add(c);
    }
    tree.add(box(0.18, 0.4, 0.18, std('#5a3a20'), 0, 0.2, 0));
    const star = new Mesh(new IcosahedronGeometry(0.13, 0), new MeshBasicMaterial({ color: '#ffd43b' }));
    star.position.y = 2.35;
    tree.add(star);
    tree.position.set(-2.3, 0, -1.6);
    this.addProp('tree', tree);

    // A wooden crate with a stencilled label.
    this.crateTex = textTexture(256, 128, () => undefined);
    const crate = new Mesh(new BoxGeometry(1, 0.7, 0.7), [std('#8a6238'), std('#8a6238'), std('#9a7244'), std('#8a6238'), new MeshStandardMaterial({ map: this.crateTex, roughness: 0.9 }), std('#8a6238')]);
    crate.position.set(1.5, 0.35, -0.2);
    crate.rotation.y = -0.3;
    crate.castShadow = true;
    this.addProp('crate', crate);

    // A radio with a glowing dial.
    const radio = new Group();
    radio.add(box(0.5, 0.3, 0.2, std('#3a3a3a'), 0, 0.15, 0), box(0.02, 0.5, 0.02, std('#999999'), 0.18, 0.55, 0));
    const dial = new Mesh(new PlaneGeometry(0.2, 0.08), new MeshBasicMaterial({ color: '#ffb347' }));
    dial.position.set(-0.08, 0.18, 0.105);
    radio.add(dial);
    radio.position.set(-1, 0.9, -0.4);
    radio.add(box(0.6, 0.9, 0.5, std('#2b2b2b'), 0, -0.45, 0));
    this.addProp('radio', radio);

    // The Stasis Shield: a hexagonal stasis field with a gold rim, held in front of PAKO.
    const shield = new Group();
    const field = new Mesh(new CylinderGeometry(0.62, 0.62, 0.03, 6), new MeshStandardMaterial({ color: '#7ff7ff', emissive: '#2ee6ff', emissiveIntensity: 0.8, transparent: true, opacity: 0.45, depthWrite: false }));
    field.rotation.x = Math.PI / 2;
    const rim = new Mesh(new TorusGeometry(0.62, 0.04, 6, 6), std('#d4a017', { metalness: 0.8, roughness: 0.3, emissive: '#5a3a00', emissiveIntensity: 0.4 }));
    shield.add(field, rim);
    // Held front-left, so the face stays visible.
    shield.position.set(-0.45, 1.0, 0.5);
    shield.rotation.y = 0.45;
    this.addProp('shield', shield);

    // ONE: the last second of BIGBANG's countdown, a small glowing number by PAKO's shoulder.
    this.oneTex = textTexture(128, 128, () => undefined);
    const one = new Group();
    const face = new Mesh(new PlaneGeometry(0.42, 0.42), new MeshBasicMaterial({ map: this.oneTex, transparent: true, blending: AdditiveBlending, depthWrite: false }));
    const halo = new Mesh(new SphereGeometry(0.16, 16, 12), new MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.25, blending: AdditiveBlending, depthWrite: false }));
    face.name = 'face';
    one.add(halo, face);
    one.position.set(0.62, 1.78, 0.25);
    this.addProp('one', one);
    this.drawOne('1');
  }

  private drawOne(text: string): void {
    if (!this.oneTex || text === this.oneText) return;
    this.oneText = text;
    const c = this.oneTex.image as HTMLCanvasElement;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 128, 128);
    g.font = `700 ${text.length > 2 ? 54 : 96}px "Space Grotesk", Inter, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#ffb703';
    g.shadowBlur = 22;
    g.fillStyle = '#fff6d6';
    g.fillText(text, 64, 70);
    this.oneTex.needsUpdate = true;
  }

  private addProp(id: PropId, o: Object3D): void {
    o.visible = false;
    this.props.set(id, o);
    this.propGroup.add(o);
  }

  private printReceipt(text: string): void {
    if (!this.receiptTex || text === this.receiptText) return;
    this.receiptText = text;
    const c = this.receiptTex.image as HTMLCanvasElement;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fbfaf5';
    g.fillRect(0, 0, 256, 1024);
    g.fillStyle = '#111111';
    g.font = '700 28px ui-monospace, Menlo, monospace';
    g.textAlign = 'center';
    g.fillText('INVOICE', 128, 60);
    g.font = '18px ui-monospace, Menlo, monospace';
    g.fillText('TO: CHAGY', 128, 96);
    g.fillRect(20, 112, 216, 2);
    g.textAlign = 'left';
    let y = 150;
    const lines = [...(/^one christmas/i.test(text) ? [] : ['ONE CHRISTMAS']), ...wrapText(text.toUpperCase(), 210, (s) => g.measureText(s).width, 8), '...'];
    for (const l of lines) {
      g.fillText(l, 22, y);
      y += 30;
    }
    for (let i = 0; i < 14; i++) {
      g.fillRect(22, y + i * 30, 120 + ((i * 37) % 80), 3);
      g.fillText('$$$', 196, y + i * 30 + 4);
    }
    this.receiptTex.needsUpdate = true;
  }

  private drawCountdown(n: number): void {
    if (!this.countdownTex || n === this.countdownN) return;
    this.countdownN = n;
    const c = this.countdownTex.image as HTMLCanvasElement;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 256, 256);
    g.font = '700 190px "Space Grotesk", Inter, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#ffd166';
    g.shadowBlur = 30;
    g.fillStyle = '#fff6d6';
    g.fillText(String(n), 128, 140);
    this.countdownTex.needsUpdate = true;
  }

  private labelCrate(text: string): void {
    if (!this.crateTex || text === this.crateLabel) return;
    this.crateLabel = text;
    const c = this.crateTex.image as HTMLCanvasElement;
    const g = c.getContext('2d')!;
    g.fillStyle = '#9a7244';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#6b4a2a';
    g.lineWidth = 6;
    g.strokeRect(6, 6, 244, 116);
    g.fillStyle = '#1b120a';
    g.font = `700 ${text.length > 10 ? 26 : 40}px "Space Grotesk", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 128, 66);
    this.crateTex.needsUpdate = true;
  }

  // ---- Per frame ----------------------------------------------------------------------------------

  private enterScene(s: Scene, script: Script): void {
    this.setSet(s.set);
    for (const [id, o] of this.props) o.visible = s.props.includes(id);
    const line = s.line?.text ?? s.onScreen ?? '';
    if (s.props.includes('receipt')) this.printReceipt(script.series === 'invoice' || /item|invoice/i.test(s.visual + line) ? line : s.onScreen ?? line);
    if (s.props.includes('crate')) this.labelCrate(/RETURN TO SENDER/.test(s.visual + (s.onScreen ?? '')) ? 'RETURN TO SENDER' : 'HOLDING');
    // ONE shows the number it is on in this scene (0.9 when it slips, 2 when it counts up...).
    if (s.props.includes('one')) {
      const n = (s.onScreen ?? '').match(/^(\d+(?:\.\d)?)$/)?.[1] ?? (s.onScreen ?? '').match(/okay: (\d+)/)?.[1];
      this.drawOne(n ?? '1');
    }
    const win = this.props.get('window');
    const glass = win?.getObjectByName('glass') as Mesh | undefined;
    // The window stays dark inside the bubble (the plate mystery); elsewhere it can glow.
    if (glass) (glass.material as MeshBasicMaterial).color.set(s.set === 'bubble' ? '#0d1426' : '#ffd98a');
    const a = this.actor;
    if (!a) return;
    a.frozen = false;
    const anim: Record<Scene['pose'], HeroAnim> = { idle: 'idle', reach: 'block', shield: 'block', walk: 'walk', win: 'win', dance: 'dance', hurt: 'hurt', turn: 'idle' };
    a.play(anim[s.pose]);
    a.root.position.set(s.pose === 'walk' ? -0.8 : 0, 0.02, 0);
  }

  /** The camera set-up at time t: the scene's own shot, or the latest cut inside it. */
  private shotAt(s: Scene, t: number): { shot: Shot; p: number; focus?: PropId } {
    let shot = s.shot;
    let from = s.start;
    let to = s.end;
    let focus: PropId | undefined;
    for (const c of s.cuts ?? []) {
      if (c.at > t) {
        to = c.at;
        break;
      }
      shot = c.shot;
      focus = c.focus;
      from = c.at;
    }
    return { shot, p: clamp01((t - from) / Math.max(0.01, to - from)), focus };
  }

  private shoot(shot: Shot, p: number, t: number, focus?: PropId): void {
    const cam = this.camera;
    const tall = this.aspect === '9:16';
    const k = tall ? 1 : 0.82;
    const look = new Vector3(0, 1.05, 0);
    cam.up.set(0, 1, 0);
    switch (shot) {
      case 'wide':
        cam.position.set(0, 1.9, (tall ? 6.6 : 8) - p * 0.4);
        look.y = 1.2;
        break;
      case 'close':
        cam.position.set(0.25, 1.5, (tall ? 2.5 : 2.8) - p * 0.15);
        look.y = 1.35;
        break;
      case 'push':
        cam.position.set(0, 1.45, (tall ? 5.2 : 6) - ease(p) * (tall ? 2.4 : 2.8));
        look.y = 1.3;
        break;
      case 'low':
        cam.position.set(0.7, 0.35, 3.4 * k + 0.6);
        look.y = 1.3;
        break;
      case 'orbit': {
        const ang = -0.55 + ease(p) * 1.1;
        const r = tall ? 4.4 : 5.2;
        cam.position.set(Math.sin(ang) * r, 1.55, Math.cos(ang) * r);
        look.y = 1.15;
        break;
      }
      case 'dutch':
        cam.position.set(1.3, 1.7, tall ? 4 : 4.6);
        look.y = 1.2;
        break;
      case 'insert': {
        // B-roll: a slow push on the prop that carries the scene (a receipt, a mitten crate, a window).
        const o = focus ? this.props.get(focus) : undefined;
        if (o?.visible) {
          o.updateMatrixWorld(true);
          const box = new Box3().setFromObject(o);
          const at = box.getCenter(new Vector3());
          const size = box.getSize(new Vector3());
          // Back off far enough to frame the whole prop (it should read in under a second).
          // Fit both the height (vertical field of view) and the width (narrow in 9:16).
          const vHalf = Math.tan((cam.fov * Math.PI) / 360);
          const hHalf = vHalf * cam.aspect;
          const byHeight = Math.max(size.y, 0.3) / (2 * vHalf);
          const byWidth = Math.max(size.x, size.z * 0.7, 0.3) / (2 * hHalf);
          const dist = Math.max(byHeight, byWidth) * 1.25 + 0.3;
          look.copy(at);
          cam.position.set(at.x + dist * 0.28 - p * 0.08, at.y + dist * 0.22, at.z + dist - p * dist * 0.12);
        } else {
          cam.position.set(-0.3, 1.45, (tall ? 2.2 : 2.5) - p * 0.15);
          look.y = 1.4;
        }
        break;
      }
    }
    // A touch of handheld drift so nothing feels static.
    cam.position.x += Math.sin(t * 0.7) * 0.03;
    cam.position.y += Math.sin(t * 1.1) * 0.02;
    cam.lookAt(look);
    if (shot === 'dutch') cam.rotateZ(0.16);
  }

  private sceneAt(script: Script, t: number): number {
    const i = script.scenes.findIndex((s) => t >= s.start && t < s.end);
    return i < 0 ? script.scenes.length - 1 : i;
  }

  /** Draws one frame of the script at time info.t into the output canvas. */
  frame(script: Script, info: FrameInfo): void {
    const t = Math.max(0, Math.min(script.duration_sec - 0.001, info.t));
    const dt = Math.max(0, Math.min(0.1, t - this.lastT));
    this.lastT = t;
    const i = this.sceneAt(script, t);
    const s = script.scenes[i]!;
    if (i !== this.sceneIndex) {
      this.sceneIndex = i;
      this.enterScene(s, script);
    }
    const p = clamp01((t - s.start) / Math.max(0.01, s.end - s.start));
    this.sceneTime = t - s.start;
    const ctx = this.out.getContext('2d')!;

    if (this.clip && this.clip.readyState >= 2) this.clipSeen = true;
    this.drewClip = !!this.clip && this.clipSeen;
    if (this.drewClip) {
      this.drawClip(ctx);
    } else {
      this.animate(s, p, t, dt, info);
      const shot = this.shotAt(s, t);
      this.shoot(shot.shot, shot.p, t, shot.focus);
      this.renderer.render(this.three, this.camera);
      // A recap looks like memory: faded and cold.
      if (s.transition === 'previously') ctx.filter = 'grayscale(0.85) contrast(1.05) brightness(0.92)';
      ctx.drawImage(this.renderer.domElement, 0, 0, this.w, this.h);
      ctx.filter = 'none';
    }
    this.overlay(ctx, script, s, i, t, info);
  }

  private animate(s: Scene, p: number, t: number, dt: number, info: FrameInfo): void {
    const a = this.actor;
    if (a) {
      if (s.pose === 'walk') a.root.position.x = -0.8 + p * 1.6;
      a.faceAngle(s.pose === 'turn' ? 0.9 * Math.min(1, this.sceneTime * 2) : s.pose === 'walk' ? Math.PI / 2 - 0.5 : 0, dt);
      // Still Reaching: hold the pose once the arm is out.
      if (s.pose === 'reach' && this.sceneTime > 0.45) a.frozen = true;
      // A little life while PAKO talks.
      const v = info.voice?.get(this.sceneIndex);
      const talking = s.line?.who === 'PAKO' && v && t >= v.start && t <= v.start + v.dur;
      if (talking && !a.frozen && Math.floor(t * 4) !== Math.floor((t - dt) * 4)) a.impulse(0.25);
      a.update(dt);
    }
    // Props come alive.
    const tarp = this.props.get('tarp');
    if (tarp?.visible) {
      const hum = 1 + Math.max(0, Math.sin(t * 5)) * 0.015;
      tarp.scale.set(hum, 1 + (hum - 1) * 2, hum);
      const led = tarp.getObjectByName('led');
      if (led) led.visible = Math.sin(t * 6) > 0;
    }
    const bubble = this.props.get('bubble');
    if (bubble?.visible) bubble.children[1]!.rotation.y = t * 0.05;
    const receipt = this.props.get('receipt');
    if (receipt?.visible) receipt.scale.y = 0.15 + ease(Math.min(1, this.sceneTime / 1.2)) * 0.85;
    const cd = this.props.get('countdown');
    if (cd?.visible) {
      this.drawCountdown(Math.max(0, 3 - Math.floor(this.sceneTime)));
      cd.children[1]!.scale.setScalar(1 + (this.sceneTime % 1) * 0.3);
    }
    const one = this.props.get('one');
    if (one?.visible) {
      one.position.y = 1.78 + Math.sin(t * 2.2) * 0.06;
      one.getObjectByName('face')!.lookAt(this.camera.position);
      // A tick: a quick pulse once a second.
      one.children[0]!.scale.setScalar(1 + Math.max(0, 1 - (t % 1) * 6) * 0.5);
    }
    const shield = this.props.get('shield');
    if (shield?.visible) shield.children[0]!.scale.setScalar(1 + Math.sin(t * 9) * 0.03);
    for (const [k, l] of this.lights.entries()) {
      const on = Math.sin(t * 3 + k * 1.7) > -0.3;
      (l.material as MeshBasicMaterial).color.copy(l.userData.base as Color).multiplyScalar(on ? 1 : 0.25);
    }
    this.dressing.children.forEach((o) => {
      if (o.userData.spin) {
        o.rotation.x += dt * (o.userData.spin as number);
        o.rotation.y += dt * (o.userData.spin as number) * 0.7;
      }
    });
    this.world.update(dt, [], 0, 0, 1.5);
  }

  private drawClip(ctx: CanvasRenderingContext2D): void {
    const v = this.clip!;
    const vw = v.videoWidth || 16;
    const vh = v.videoHeight || 9;
    const scale = Math.max(this.w / vw, this.h / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.drawImage(v, (this.w - dw) / 2, (this.h - dh) / 2, dw, dh);
  }

  // ---- 2D overlay ---------------------------------------------------------------------------------

  private overlay(ctx: CanvasRenderingContext2D, script: Script, s: Scene, i: number, t: number, info: FrameInfo): void {
    const W = this.w;
    const H = this.h;
    const u = Math.min(W, H) / 720; // layout unit
    const tall = this.aspect === '9:16';
    const font = (px: number, weight = 700): string => `${weight} ${Math.round(px * u)}px "Space Grotesk", Inter, system-ui, sans-serif`;

    // Soft vignettes keep white text readable on bright sets.
    const top = ctx.createLinearGradient(0, 0, 0, H * 0.25);
    top.addColorStop(0, 'rgba(0,0,0,0.45)');
    top.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, W, H * 0.25);
    const bot = ctx.createLinearGradient(0, H * 0.62, 0, H);
    bot.addColorStop(0, 'rgba(0,0,0,0)');
    bot.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = bot;
    ctx.fillRect(0, H * 0.62, W, H * 0.38);

    // Corner tags: what kind of post this is (skits are always clearly marked).
    const pad = 28 * u;
    // GAMEPLAY only when the frame really is gameplay footage; a Shield Moment without its clip is a preview.
    const kind = this.drewClip ? 'GAMEPLAY' : script.series === 'shield_moments' ? 'PREVIEW · NOT GAMEPLAY' : script.canon === 'SKIT' ? 'SKIT · NOT CANON' : 'STORY';
    this.pill(ctx, kind, pad, pad + (tall ? 40 * u : 0), font(17), 'light');
    if (s.tag) this.pill(ctx, s.tag.toUpperCase(), pad, pad + (tall ? 40 * u : 0) + 44 * u, font(16, 600), 'dark');
    else if (script.part) this.pill(ctx, `PART ${script.part}`, pad, pad + (tall ? 40 * u : 0) + 44 * u, font(16, 600), 'dark');

    // Transitions: memory for a recap, a rewind out of a cold open.
    const local = t - s.start;
    if (s.transition === 'previously') {
      this.pill(ctx, 'PREVIOUSLY', W / 2 - 70 * u, H * (tall ? 0.32 : 0.3), font(16, 700), 'dark');
    } else if (s.transition === 'rewind' && local < 0.6) {
      const a = 1 - local / 0.6;
      ctx.fillStyle = `rgba(255,255,255,${0.55 * a})`;
      ctx.fillRect(0, 0, W, H);
      // Tape-rewind streaks.
      ctx.fillStyle = `rgba(255,255,255,${0.35 * a})`;
      for (let k = 0; k < 6; k++) ctx.fillRect(0, ((k * 0.17 + local * 3) % 1) * H, W, 3 * u);
      this.pill(ctx, '◀◀ EARLIER', W / 2 - 78 * u, H * 0.46, font(18, 700), 'light');
    }
    ctx.font = font(15, 600);
    const brand = 'PAKO';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(brand, W - pad, pad + (tall ? 46 * u : 6 * u));

    // On-screen text: big, centred in the upper third, popping in.
    if (s.onScreen) {
      const local = t - s.start;
      const pop = ease(clamp01(local / 0.25));
      const size = (s.onScreen.length > 40 ? 40 : s.onScreen.length > 22 ? 52 : 66) * (0.85 + pop * 0.15);
      ctx.font = font(size);
      const lines = wrapText(s.onScreen, W * 0.84, (x) => ctx.measureText(x).width, 4);
      const lh = size * u * 1.12;
      const y0 = (tall ? H * 0.2 : H * 0.16) - (lines.length * lh) / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = pop;
      lines.forEach((l, k) => {
        const y = y0 + k * lh + lh / 2;
        const w = ctx.measureText(l).width + 34 * u;
        ctx.fillStyle = '#ffffff';
        this.round(ctx, W / 2 - w / 2, y - lh / 2, w, lh, 10 * u);
        ctx.fill();
        ctx.fillStyle = '#0a0a0a';
        ctx.fillText(l, W / 2, y + 2 * u);
      });
      ctx.globalAlpha = 1;
    }

    // Captions: the spoken line, a few words at a time, the current word highlighted.
    if (s.line && info.captions) {
      const v = info.voice?.get(i);
      const start = v?.start ?? s.start + 0.15;
      const dur = v?.dur ?? Math.min(s.end - start - 0.1, s.line.text.split(/\s+/).length / 2.4 + 0.2);
      if (t >= start - 0.05) {
        const words = s.line.text.split(/\s+/).filter(Boolean);
        const k = Math.min(words.length - 1, Math.floor(((t - start) / Math.max(0.2, dur)) * words.length));
        const chunk = tall ? 4 : 7;
        const from = Math.floor(Math.max(0, k) / chunk) * chunk;
        const shown = words.slice(from, from + chunk);
        const size = tall ? 54 : 44;
        ctx.font = font(size);
        const y = tall ? H * 0.74 : H * 0.83;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const space = ctx.measureText(' ').width;
        const widths = shown.map((w) => ctx.measureText(w).width);
        // Two rows when the chunk is wider than the frame.
        const rows: number[][] = [[]];
        let rowW = 0;
        widths.forEach((w, n) => {
          if (rowW + w > W * 0.86 && rows[rows.length - 1]!.length) {
            rows.push([]);
            rowW = 0;
          }
          rows[rows.length - 1]!.push(n);
          rowW += w + space;
        });
        const lh = size * u * 1.2;
        rows.forEach((row, r) => {
          const total = row.reduce((acc, n) => acc + widths[n]! + space, -space);
          let x = W / 2 - total / 2;
          const yy = y + (r - (rows.length - 1) / 2) * lh;
          for (const n of row) {
            const word = shown[n]!;
            const current = from + n === k;
            if (current) {
              ctx.fillStyle = '#ffffff';
              this.round(ctx, x - 8 * u, yy - lh / 2 + 4 * u, widths[n]! + 16 * u, lh - 8 * u, 8 * u);
              ctx.fill();
              ctx.fillStyle = '#0a0a0a';
            } else {
              ctx.lineWidth = 7 * u;
              ctx.strokeStyle = 'rgba(0,0,0,0.85)';
              ctx.lineJoin = 'round';
              ctx.strokeText(word, x, yy);
              ctx.fillStyle = from + n < k ? '#ffffff' : 'rgba(255,255,255,0.78)';
            }
            ctx.fillText(word, x, yy);
            x += widths[n]! + space;
          }
        });
        // Who is speaking (other cast are off-screen voices).
        ctx.font = font(18, 700);
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillText(s.line.who === 'PAKO' || (s.line.who === 'ONE' && s.props.includes('one')) ? s.line.who : `${s.line.who} (off-screen)`, W / 2, y - (rows.length / 2) * lh - 22 * u);
      }
    }

    // Call to action in the final seconds.
    if (t > script.duration_sec - 2.5 && info.cta) {
      ctx.font = font(22, 700);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(info.cta).width + 40 * u;
      const y = tall ? H * 0.86 : H * 0.93;
      ctx.fillStyle = '#0a0a0a';
      this.round(ctx, W / 2 - w / 2, y - 24 * u, w, 48 * u, 24 * u);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * u;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(info.cta, W / 2, y + 1 * u);
    }

    // Disclosure: always visible.
    ctx.font = font(14, 600);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('AI-assisted video', pad, H - pad - (tall ? 60 * u : 0));

    if (info.draft) {
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.rotate(-0.35);
      ctx.font = font(48);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillText('DRAFT · NEEDS APPROVAL', 0, 0);
      ctx.restore();
    }
  }

  private pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, tone: 'light' | 'dark'): void {
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const u = Math.min(this.w, this.h) / 720;
    const w = ctx.measureText(text).width + 26 * u;
    const h = 34 * u;
    ctx.fillStyle = tone === 'light' ? '#ffffff' : 'rgba(10,10,10,0.75)';
    this.round(ctx, x, y, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = tone === 'light' ? '#0a0a0a' : '#ffffff';
    ctx.fillText(text, x + 13 * u, y + h / 2 + 1 * u);
  }

  private round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    // roundRect is missing in older Safari / Firefox; draw the corners by hand there.
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    const k = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.moveTo(x + k, y);
    ctx.arcTo(x + w, y, x + w, y + h, k);
    ctx.arcTo(x + w, y + h, x, y + h, k);
    ctx.arcTo(x, y + h, x, y, k);
    ctx.arcTo(x, y, x + w, y, k);
    ctx.closePath();
  }

  /** A thumbnail: a frame from the turn of the script with the thumbnail text, as PNG. */
  async thumbnail(script: Script, text: string, draft: boolean): Promise<Blob | null> {
    const i = Math.max(0, script.scenes.findIndex((s) => s.kind === 'turn' || s.kind === 'choice'));
    const s = script.scenes[i]!;
    this.reset();
    // Run the scene for a moment so the pose settles.
    for (let k = 0; k <= 12; k++) this.frame(script, { t: s.start + (k / 12) * Math.min(1.2, s.end - s.start - 0.05), draft: false, cta: '', captions: false });
    const ctx = this.out.getContext('2d')!;
    const W = this.w;
    const H = this.h;
    const u = Math.min(W, H) / 720;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, 0, W, H);
    ctx.font = `700 ${Math.round(84 * u)}px "Space Grotesk", Inter, sans-serif`;
    const lines = wrapText(text, W * 0.86, (x) => ctx.measureText(x).width, 3);
    const lh = 92 * u;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((l, k) => {
      const y = H * (this.aspect === '9:16' ? 0.72 : 0.7) + (k - (lines.length - 1) / 2) * lh;
      const w = ctx.measureText(l).width + 40 * u;
      ctx.fillStyle = '#ffffff';
      this.round(ctx, W / 2 - w / 2, y - lh / 2 + 4 * u, w, lh - 8 * u, 12 * u);
      ctx.fill();
      ctx.fillStyle = '#0a0a0a';
      ctx.fillText(l, W / 2, y + 3 * u);
    });
    if (draft) {
      ctx.save();
      ctx.translate(W / 2, H * 0.4);
      ctx.rotate(-0.35);
      ctx.font = `700 ${Math.round(56 * u)}px "Space Grotesk", Inter, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillText('DRAFT · NEEDS APPROVAL', 0, 0);
      ctx.restore();
    }
    return new Promise((res) => this.out.toBlob(res, 'image/png'));
  }

  dispose(): void {
    this.actor?.dispose();
    this.renderer.dispose();
  }
}
