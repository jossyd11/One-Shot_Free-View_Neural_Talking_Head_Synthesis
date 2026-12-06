import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  SphereGeometry,
  SRGBColorSpace,
  type Material,
  type Scene,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { COMMAND_HELP } from '../core/commands';
import type { TierSettings } from './quality';
import type { Box, LevelDef } from '../core/types';
import { tr } from '../../i18n';
import type { GameTheme } from './gameThemes';
import { RUNG } from './grip';
import { RoundedBoxCache } from './rounded';
import { applySurface } from './surfaces';
import { ParticleMaterial, SHAPES, type ParticleShape } from './particles';
import { RidgeMaterial, ridgeLayer, SNOW_LINE, type Ridge } from './backdrop';
import { SkyEnvironment, type SkyColours } from './environment';

export interface Palette {
  sky: string;
  fog: string;
  far: string;
  near: string;
  rock: string;
  snow: string;
  ice: string;
  icicle: string;
  gift: string;
  ribbon: string;
  lantern: string;
  puff: string;
  label: string;
}

/** Day for the light theme, night for the dark theme. Mostly greys with ice blue, like the studio. */
export const PALETTES: Readonly<Record<'light' | 'dark', Palette>> = Object.freeze({
  light: {
    sky: '#e9eef3',
    fog: '#e9eef3',
    far: '#cfd8e2',
    near: '#b5c2cf',
    rock: '#3d4651',
    snow: '#ffffff',
    ice: '#9ad6f5',
    icicle: '#cdeefe',
    gift: '#e03131',
    ribbon: '#ffd43b',
    lantern: '#ffb703',
    puff: '#8da2b8',
    label: '#0a0a0a',
  },
  dark: {
    sky: '#0b0f1a',
    fog: '#0b0f1a',
    far: '#1a2233',
    near: '#243049',
    rock: '#1f2530',
    snow: '#e6eefc',
    ice: '#4fb3e8',
    icicle: '#a7dcff',
    gift: '#ff4d4f',
    ribbon: '#ffd43b',
    lantern: '#ffd166',
    puff: '#e8f1ff',
    label: '#fafafa',
  },
});

const DEPTH = 3;

/** The part of the world the camera sees, which the sun's shadow map has to cover. */
export interface ShadowView {
  /** Half the visible width around the focus x. */
  halfW: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
}

const corner = new Vector3();
/** Theme particle sizes were tuned for PointsMaterial's units; shaped particles are in metres. */
const PARTICLE_SCALE = 0.8;

/** Level geometry, backdrop, lights and snowfall. Rebuilt on level change, recoloured on theme change. */
export class World {
  readonly group = new Group();
  readonly sun = new DirectionalLight('#ffffff', 2.2);
  private readonly hemi = new HemisphereLight('#ffffff', '#55606e', 1.1);
  /** A cool light from behind the action that picks out silhouettes against the backdrop. */
  readonly rim = new DirectionalLight('#cfe3ff', 1);
  private shadowView: ShadowView | null = null;
  private readonly shadowKey = { l: 0, r: 0, t: 0, b: 0, n: 0, f: 0 };
  private readonly mats = {
    rock: new MeshStandardMaterial({ roughness: 0.9 }),
    snow: new MeshStandardMaterial({ roughness: 0.6 }),
    ice: new MeshStandardMaterial({ roughness: 0.15, metalness: 0.1 }),
    icicle: new MeshStandardMaterial({ roughness: 0.1, metalness: 0.05, transparent: true, opacity: 0.92 }),
    gift: new MeshStandardMaterial({ roughness: 0.5 }),
    flag: new MeshStandardMaterial({ roughness: 0.7, side: DoubleSide }),
    ribbon: new MeshStandardMaterial({ roughness: 0.35, metalness: 0.3 }),
    pole: new MeshStandardMaterial({ roughness: 0.6 }),
    lanternOff: new MeshStandardMaterial({ roughness: 0.4 }),
    lanternOn: new MeshStandardMaterial({ roughness: 0.4 }),
    /** Mountain layers, farthest first (see backdrop.ts). */
    farthest: new RidgeMaterial(SNOW_LINE.peaks, 0.75),
    far: new RidgeMaterial(SNOW_LINE.peaks, 0.6),
    near: new RidgeMaterial(SNOW_LINE.peaks, 0.45),
  };
  private readonly movers: Group[] = [];
  /** The silhouette the backdrop was built with, and for which level (rebuilt when a theme changes it). */
  private builtRidge: Ridge = 'peaks';
  private backdropLevel: LevelDef | null = null;
  private lanterns: Mesh[] = [];
  private snow: Points | null = null;
  private snowVel: Float32Array | null = null;
  private snowSpin: Float32Array | null = null;
  /** An arcade game's own look (null: the platformer's winter palette). */
  private game: GameTheme | null = null;
  private skyTexture: CanvasTexture | null = null;
  private fall = 1;
  private board: Mesh | null = null;
  private boardTexture: CanvasTexture | null = null;
  palette: Palette = PALETTES.light;
  /** Image-based light from the sky colours (only with a renderer; headless tests skip it). */
  private env: SkyEnvironment | null = null;
  /** Rock, ice, snow caps and presents: bevelled boxes at their real size. */
  private readonly rounded = new RoundedBoxCache();
  /** The quality tier allows the environment map (off on Low, where it costs too much). */
  private envOn = true;
  /** The quality tier allows generated surface detail maps (off on Low). */
  private surfacesOn = true;

  constructor(private readonly scene: Scene) {
    scene.add(this.group, this.hemi, this.sun, this.sun.target, this.rim);
    this.rim.target = this.sun.target;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = -22;
    cam.right = 22;
    cam.top = 16;
    cam.bottom = -12;
    cam.near = 1;
    cam.far = 80;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
  }

  /** Turns on image-based lighting (the environment map needs a renderer to prefilter it). */
  setRenderer(renderer: WebGLRenderer): void {
    // Headless (tests, workers): no GL context to prefilter with.
    if (typeof document === 'undefined') return;
    this.env?.dispose();
    this.env = new SkyEnvironment(renderer);
    this.applyPalette();
  }

  /**
   * The sky as the scene's environment: glossy and metal surfaces reflect it and everything gets
   * a little sky fill. The hemisphere light drops by about as much, so overall brightness holds.
   */
  private applyEnvironment(c: SkyColours, dark: boolean): void {
    if (!this.env || !this.envOn) {
      this.scene.environment = null;
      return;
    }
    this.scene.environment = this.env.texture(c);
    this.scene.environmentIntensity = dark ? 0.45 : 0.6;
    this.hemi.intensity *= 0.55;
  }

  build(level: LevelDef): void {
    this.clear();
    const g = this.group;
    const { mats } = this;
    for (const s of level.solids) g.add(...this.block(s, mats.rock));
    for (const m of level.movers) {
      const [body, cap] = this.block(m.box, mats.ice);
      const holder = new Group();
      holder.add(body!, cap!);
      // Children are positioned relative to the box's start corner; the holder moves.
      body!.position.x -= m.box.x;
      body!.position.y -= m.box.y;
      cap!.position.x -= m.box.x;
      cap!.position.y -= m.box.y;
      holder.position.set(m.box.x, m.box.y, 0);
      this.movers.push(holder);
      g.add(holder);
    }
    for (const s of level.spikes) g.add(this.icicles(s));
    for (const c of level.climbables ?? []) g.add(this.ladder(c));
    g.add(this.goal(level.goal));
    this.lanterns = level.checkpoints.map((p) => {
      const post = new Group();
      const pole = new Mesh(new CylinderGeometry(0.05, 0.06, 1.6, 8), mats.pole);
      pole.position.y = 0.8;
      const lamp = new Mesh(new SphereGeometry(0.22, 16, 12), mats.lanternOff);
      lamp.position.y = 1.7;
      post.add(pole, lamp);
      post.position.set(p.x - 0.75, p.y, -1.1);
      g.add(post);
      return lamp;
    });
    this.backdrop(level);
    this.snowfall();
    this.commandBoard(level);
    this.applyPalette();
  }

  /**
   * An arcade arena: the same sky, mountains, snow and lights, with one flat floor of the given
   * size (side-view games use the default depth; top-down games pass a deep floor).
   */
  buildArena(width: number, depth = DEPTH): void {
    this.clear();
    const floor: Box = { x: -width / 2, y: -3, w: width, h: 3 };
    this.group.add(...this.block(floor, this.mats.rock, depth));
    this.backdrop({ solids: [floor] } as LevelDef);
    this.snowfall();
    this.applyPalette();
  }

  /** An ice ladder over a climbable box: two rails and a rung every 35 cm, just behind PIXPAKO. */
  private ladder(c: Box): Group {
    const grp = new Group();
    const z = RUNG.z;
    for (const x of [c.x + 0.06, c.x + c.w - 0.06]) {
      const rail = new Mesh(new BoxGeometry(0.08, c.h, 0.08), this.mats.ice);
      rail.position.set(x, c.y + c.h / 2, z);
      rail.castShadow = true;
      grp.add(rail);
    }
    const rung = new BoxGeometry(c.w - 0.12, 0.06, 0.06);
    for (let y = c.y + RUNG.first; y < c.y + c.h - 0.05; y += RUNG.spacing) {
      const r = new Mesh(rung, this.mats.ice);
      r.position.set(c.x + c.w / 2, y, z);
      r.castShadow = true;
      grp.add(r);
    }
    return grp;
  }

  /** A rock (or ice) block with a snow cap, as [body, cap]. */
  private block(b: Box, mat: Material, depth = DEPTH): Mesh[] {
    const body = new Mesh(this.rounded.get(b.w, b.h, depth), mat);
    body.position.set(b.x + b.w / 2, b.y + b.h / 2, 0);
    body.receiveShadow = true;
    body.castShadow = true;
    const cap = new Mesh(this.rounded.get(b.w + 0.12, 0.16, depth + 0.12), this.mats.snow);
    cap.position.set(b.x + b.w / 2, b.y + b.h - 0.06, 0);
    cap.receiveShadow = true;
    return [body, cap];
  }

  private icicles(s: Box): Group {
    const grp = new Group();
    const n = Math.max(2, Math.round(s.w / 0.32));
    const geo = new ConeGeometry(0.13, 1, 7);
    for (let i = 0; i < n; i++) {
      for (const z of [-0.8, 0, 0.8]) {
        const c = new Mesh(geo, this.mats.icicle);
        const h = s.h * (1 + ((i * 7 + z * 3) % 3) * 0.25);
        c.scale.set(1, h, 1);
        c.position.set(s.x + ((i + 0.5) * s.w) / n, s.y + h / 2, z);
        c.castShadow = true;
        grp.add(c);
      }
    }
    return grp;
  }

  private goal(b: Box): Group {
    const grp = new Group();
    const { mats } = this;
    const gift = new Mesh(this.rounded.get(1.3, 1.1, 1.3), mats.gift);
    gift.position.set(b.x + b.w / 2, b.y + 0.55, 0);
    gift.castShadow = true;
    const r1 = new Mesh(new BoxGeometry(1.34, 1.14, 0.22), mats.ribbon);
    r1.position.copy(gift.position);
    const r2 = new Mesh(new BoxGeometry(0.22, 1.14, 1.34), mats.ribbon);
    r2.position.copy(gift.position);
    const bow = new Mesh(new SphereGeometry(0.22, 12, 10), mats.ribbon);
    bow.position.set(gift.position.x, b.y + 1.22, 0);
    const pole = new Mesh(new CylinderGeometry(0.06, 0.06, 4.2, 8), mats.pole);
    pole.position.set(b.x + b.w, b.y + 2.1, -0.6);
    const flagGeo = new BufferGeometry();
    flagGeo.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1.2, -0.35, 0, 0, -0.7, 0]), 3));
    flagGeo.computeVertexNormals();
    const flag = new Mesh(flagGeo, mats.flag);
    flag.position.set(b.x + b.w + 0.05, b.y + 4.1, -0.6);
    grp.add(gift, r1, r2, bow, pole, flag);
    return grp;
  }

  /**
   * Three layers of mountains far behind (free parallax with the perspective camera), each one
   * merged into a single mesh: hazy at the foot, snow on the tips, in the theme's silhouette.
   */
  private backdrop(level: LevelDef): void {
    const xs = level.solids.flatMap((s) => [s.x, s.x + s.w]);
    const min = Math.min(...xs) - 50;
    const max = Math.max(...xs) + 50;
    const ridge: Ridge = this.game?.ridge ?? 'peaks';
    this.builtRidge = ridge;
    const layer = (z: number, mat: RidgeMaterial, hMin: number, hMax: number, step: number, seed: number, shape = ridge): void => {
      // Feet well below the arena, so no sky shows between narrow silhouettes.
      const m = new Mesh(ridgeLayer(shape, min, max, z, -10, hMin + 4, hMax + 4, step, seed), mat);
      m.frustumCulled = false;
      this.group.add(m);
    };
    this.mats.far.snowLine = this.mats.near.snowLine = SNOW_LINE[ridge];
    this.mats.farthest.snowLine = SNOW_LINE.peaks;
    // The farthest range is always broad peaks: a continuous backstop behind any silhouette.
    layer(-88, this.mats.farthest, 26, 44, 22, 3, 'peaks');
    layer(-60, this.mats.far, 18, 34, 16, 7);
    layer(-34, this.mats.near, 9, 18, 9, 13);
    this.backdropLevel = level;
  }

  /** Swaps the mountain meshes for another silhouette (the rest of the level stays). */
  private rebuildBackdrop(): void {
    const ridgeMats = new Set<Material>([this.mats.farthest, this.mats.far, this.mats.near]);
    for (const o of [...this.group.children]) {
      const m = o as Mesh;
      if (m.isMesh && ridgeMats.has(m.material as Material)) {
        m.geometry.dispose();
        m.removeFromParent();
      }
    }
    this.backdrop(this.backdropLevel!);
  }

  /** Haze, snow and the farthest layer's colour follow the near layers and the horizon. */
  private tintBackdrop(snow: string): void {
    const m = this.mats;
    const fog = (this.scene.fog as Fog | null)?.color ?? new Color(this.palette.fog);
    for (const r of [m.farthest, m.far, m.near]) {
      r.haze.copy(fog);
      r.snow.set(snow);
    }
    m.farthest.color.copy(m.far.color).lerp(fog, 0.35);
  }

  private snowfall(): void {
    const n = 700;
    const pos = new Float32Array(n * 3);
    this.snowVel = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 60;
      pos[i * 3 + 1] = Math.random() * 30 - 8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 30 - 4;
      this.snowVel[i] = 0.6 + Math.random() * 0.9;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    // Per flake: a size (0.6 to 1.4 of the theme's), a turn and a spin, and the theme's shape.
    const size = new Float32Array(n);
    const rot = new Float32Array(n);
    this.snowSpin = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      size[i] = 0.6 + Math.random() * 0.8;
      rot[i] = Math.random() * Math.PI * 2;
      this.snowSpin[i] = (Math.random() - 0.5) * 2;
    }
    geo.setAttribute('aSize', new BufferAttribute(size, 1));
    geo.setAttribute('aRot', new BufferAttribute(rot, 1));
    geo.setAttribute('aShape', new BufferAttribute(new Float32Array(n).fill(SHAPES.flake), 1));
    const mat = new ParticleMaterial({ fog: true });
    this.snow = new Points(geo, mat);
    mat.track(this.snow);
    this.snow.frustumCulled = false;
    this.group.add(this.snow);
  }

  /** The original game's controls sign, as a board at the start (shown when chat play is on). */
  private commandBoard(level: LevelDef): void {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    this.boardTexture = new CanvasTexture(c);
    this.boardTexture.colorSpace = SRGBColorSpace;
    this.board = new Mesh(new PlaneGeometry(5.2, 2.6), new MeshBasicMaterial({ map: this.boardTexture, transparent: true, toneMapped: false }));
    this.board.position.set(level.start.x - 3.2, level.start.y + 3.4, -1.4);
    this.board.visible = false;
    this.group.add(this.board);
  }

  private drawBoard(): void {
    const tex = this.boardTexture;
    if (!tex) return;
    const c = tex.image as HTMLCanvasElement;
    const g = c.getContext('2d');
    if (!g) return;
    const p = this.palette;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = p === PALETTES.dark ? 'rgba(10,10,10,0.82)' : 'rgba(255,255,255,0.9)';
    g.strokeStyle = p.label;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(8, 8, c.width - 16, c.height - 16, 36);
    g.fill();
    g.stroke();
    g.fillStyle = p.label;
    g.font = '700 54px "Space Grotesk", Inter, sans-serif';
    g.fillText(tr('PLAY FROM CHAT'), 48, 96);
    g.font = '500 36px Inter, sans-serif';
    COMMAND_HELP.forEach((line, i) => g.fillText(line, 48, 170 + i * 66));
    tex.needsUpdate = true;
  }

  /** Shadow resolution and snow density for the current quality tier. */
  setQuality(q: TierSettings): void {
    const shadow = this.sun.shadow;
    if (shadow.mapSize.x !== q.shadowMapSize) {
      shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      shadow.map?.dispose();
      shadow.map = null as never;
    }
    this.sun.castShadow = q.shadows;
    if (this.envOn !== q.environment || this.surfacesOn !== q.surfaceMaps) {
      this.envOn = q.environment;
      this.surfacesOn = q.surfaceMaps;
      this.applyPalette();
    }
    if (this.snow && this.snowVel) this.snow.geometry.setDrawRange(0, Math.round(this.snowVel.length * q.snow));
  }

  setBoardVisible(on: boolean): void {
    if (this.board) this.board.visible = on;
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.palette = PALETTES[theme];
    this.applyPalette();
  }

  /** Switches to an arcade game's look, or back to the winter palette with null. */
  setGameTheme(theme: GameTheme | null): void {
    this.game = theme;
    if ((theme?.ridge ?? 'peaks') !== this.builtRidge && this.backdropLevel) this.rebuildBackdrop();
    this.applyPalette();
  }

  /** The colour at the horizon (fog), for effects that fade into the sky. */
  get horizon(): string {
    const fog = this.scene.fog as Fog | null;
    return fog ? `#${fog.color.getHexString()}` : this.palette.fog;
  }

  /** A vertical sky gradient as the scene background. */
  private paintSky(stops: readonly string[]): void {
    if (typeof document === 'undefined') {
      this.scene.background = new Color(stops[stops.length - 1]);
      return;
    }
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    const g = c.getContext('2d');
    if (!g) return;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    stops.forEach((col, i) => grad.addColorStop(i / (stops.length - 1), col));
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
    this.skyTexture?.dispose();
    this.skyTexture = new CanvasTexture(c);
    this.skyTexture.colorSpace = SRGBColorSpace;
    this.scene.background = this.skyTexture;
  }

  private applyGameTheme(t: GameTheme, dark: boolean): void {
    const m = this.mats;
    // Night: the same palette, deeper. Day: as designed.
    const night = (hex: string, k: number): string => (dark ? `#${new Color(hex).lerp(new Color('#05040c'), k).getHexString()}` : hex);
    const horizon = night(t.sky[2], 0.35);
    this.paintSky([night(t.sky[0], 0.6), night(t.sky[1], 0.45), horizon]);
    this.scene.fog = new Fog(horizon, 28, 90);
    m.far.color.set(night(t.far, 0.35));
    m.near.color.set(night(t.near, 0.4));
    this.tintBackdrop(night(t.cap, 0.3));
    m.rock.color.set(night(t.floor, 0.25));
    m.snow.color.set(night(t.cap, 0.15));
    m.pole.color.set(night(t.floor, 0.25));
    this.hemi.color.set(t.hemiSky);
    this.hemi.groundColor.set(t.hemiGround);
    this.hemi.intensity = dark ? 0.75 : 1.2;
    this.sun.color.set(t.sun);
    this.sun.intensity = dark ? 1.5 : 2.4;
    this.applySurfaces(t.surface ?? null);
    this.rim.color.set(t.hemiSky);
    this.rim.intensity = dark ? 0.9 : 1;
    const dim = (hex: string, k: number): string => `#${new Color(hex).multiplyScalar(k).getHexString()}`;
    this.applyEnvironment(
      { top: night(t.sky[0], 0.6), mid: night(t.sky[1], 0.45), horizon, ground: night(t.hemiGround, 0.3), sun: dim(t.sun, dark ? 0.35 : 0.8) },
      dark,
    );
    this.fall = t.fall;
    if (this.snow) {
      const mat = this.snow.material as ParticleMaterial;
      mat.tint.set('#ffffff');
      mat.sizeScale = t.size * PARTICLE_SCALE;
      mat.alpha = 0.9;
      this.setParticleShape(t.shape ?? 'flake');
      const col = this.snow.geometry.attributes.color as BufferAttribute;
      const c = new Color();
      for (let i = 0; i < col.count; i++) {
        c.set(t.particles[(i * 7 + (i >> 3)) % t.particles.length]!);
        col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    }
  }

  private setParticleShape(shape: ParticleShape): void {
    const a = this.snow?.geometry.attributes.aShape as BufferAttribute | undefined;
    if (!a || a.getX(0) === SHAPES[shape]) return;
    (a.array as Float32Array).fill(SHAPES[shape]);
    a.needsUpdate = true;
  }

  /** Bumps and roughness detail: the floor's kind on the rock material, snow caps, ice. */
  private applySurfaces(floor: 'rock' | 'snow' | 'ice' | 'wood' | null): void {
    const on = this.surfacesOn;
    applySurface(this.mats.rock, on ? floor : null, 0.9);
    // Themes without a floor kind (PAKOENGINE sets) keep plain materials throughout.
    applySurface(this.mats.snow, on && floor ? 'snow' : null, 0.6);
    applySurface(this.mats.ice, on && floor ? 'ice' : null, 0.15);
  }

  private applyPalette(): void {
    const p = this.palette;
    const m = this.mats;
    if (this.game) {
      this.applyGameTheme(this.game, p === PALETTES.dark);
      this.drawBoard();
      return;
    }
    this.fall = 1;
    if (this.snow) {
      const col = this.snow.geometry.attributes.color as BufferAttribute;
      (col.array as Float32Array).fill(1);
      col.needsUpdate = true;
      (this.snow.material as ParticleMaterial).sizeScale = 0.09 * PARTICLE_SCALE;
      (this.snow.material as ParticleMaterial).alpha = 0.85;
      this.setParticleShape('flake');
    }
    this.hemi.color.set('#ffffff');
    this.scene.background = new Color(p.sky);
    this.scene.fog = new Fog(p.fog, 30, 95);
    m.rock.color.set(p.rock);
    m.snow.color.set(p.snow);
    m.ice.color.set(p.ice);
    m.icicle.color.set(p.icicle);
    m.gift.color.set(p.gift);
    m.flag.color.set(p.gift);
    m.ribbon.color.set(p.ribbon);
    m.pole.color.set(p.rock);
    m.lanternOff.color.set(p.near);
    m.lanternOn.color.set(p.lantern);
    m.lanternOn.emissive.set(p.lantern);
    m.lanternOn.emissiveIntensity = 4;
    m.far.color.set(p.far);
    m.near.color.set(p.near);
    this.tintBackdrop(p === PALETTES.dark ? '#9aa6c2' : '#ffffff');
    const dark = p === PALETTES.dark;
    this.hemi.intensity = dark ? 0.7 : 1.15;
    this.hemi.groundColor.set(dark ? '#141a26' : '#6b7684');
    this.sun.intensity = dark ? 1.3 : 2.3;
    this.sun.color.set(dark ? '#c4ceef' : '#ffffff');
    this.applySurfaces('rock');
    this.rim.color.set(dark ? '#a9bfff' : '#cfe3ff');
    this.rim.intensity = dark ? 0.9 : 1;
    this.applyEnvironment(
      dark
        ? { top: '#05070d', mid: p.sky, horizon: p.far, ground: '#141a26', sun: '#3a4052' }
        : { top: '#b9c9da', mid: p.sky, horizon: p.fog, ground: '#6b7684', sun: '#cccccc' },
      dark,
    );
    // White flakes read on the night sky; on the pale day sky they need a touch of blue-grey.
    if (this.snow) (this.snow.material as ParticleMaterial).tint.set(dark ? '#ffffff' : '#a9b8c8');
    this.drawBoard();
  }

  /** Per frame: moving platforms, lit lanterns, snow and the shadow camera following the action. */
  update(dt: number, moverBoxes: readonly Box[], checkpoint: number, focusX: number, focusY: number): void {
    moverBoxes.forEach((b, i) => this.movers[i]?.position.set(b.x, b.y, 0));
    this.lanterns.forEach((l, i) => (l.material = i <= checkpoint ? this.mats.lanternOn : this.mats.lanternOff));
    if (this.snow && this.snowVel) {
      const pos = this.snow.geometry.attributes.position!.array as Float32Array;
      for (let i = 0; i < this.snowVel.length; i++) {
        const j = i * 3;
        pos[j + 1]! -= this.snowVel[i]! * dt * this.fall;
        pos[j]! += Math.sin(pos[j + 1]! * 0.7 + i) * dt * 0.3;
        if (pos[j + 1]! < focusY - 10) pos[j + 1] = focusY + 18;
        else if (pos[j + 1]! > focusY + 18) pos[j + 1] = focusY - 10;
        if (pos[j]! < focusX - 30) pos[j]! += 60;
        else if (pos[j]! > focusX + 30) pos[j]! -= 60;
      }
      this.snow.geometry.attributes.position!.needsUpdate = true;
      const rot = this.snow.geometry.attributes.aRot as BufferAttribute;
      const r = rot.array as Float32Array;
      const spin = this.snowSpin!;
      for (let i = 0; i < r.length; i++) r[i]! += spin[i]! * dt;
      rot.needsUpdate = true;
    }
    this.sun.position.set(focusX - 8, focusY + 18, 14);
    this.sun.target.position.set(focusX, focusY, 0);
    this.rim.position.set(focusX + 6, focusY + 7, -14);
    if (this.shadowView && this.sun.castShadow) this.fitShadow(focusX, this.shadowView);
  }

  /** What the camera sees (the views call this each frame); null keeps the fixed default box. */
  setShadowView(v: ShadowView | null): void {
    this.shadowView = v;
  }

  /**
   * Fits the sun's orthographic shadow camera around what is on screen: the visible box's eight
   * corners in light space, plus a metre of margin, snapped to half metres so the map doesn't
   * shimmer as the size changes. Tighter than the old fixed 44 x 28 m box, so sharper shadows.
   */
  private fitShadow(focusX: number, v: ShadowView): void {
    const cam = this.sun.shadow.camera;
    cam.position.copy(this.sun.position);
    cam.lookAt(this.sun.target.position);
    cam.updateMatrixWorld(true);
    const inv = cam.matrixWorldInverse;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? focusX + v.halfW : focusX - v.halfW, i & 2 ? v.yMax : v.yMin, i & 4 ? v.zMax : v.zMin).applyMatrix4(inv);
      minX = Math.min(minX, corner.x);
      maxX = Math.max(maxX, corner.x);
      minY = Math.min(minY, corner.y);
      maxY = Math.max(maxY, corner.y);
      minZ = Math.min(minZ, corner.z);
      maxZ = Math.max(maxZ, corner.z);
    }
    const snap = (x: number, up: boolean): number => (up ? Math.ceil(x * 2) : Math.floor(x * 2)) / 2;
    const k = this.shadowKey;
    const l = snap(minX - 1, false), r = snap(maxX + 1, true), b = snap(minY - 1, false), t = snap(maxY + 1, true);
    // Camera space looks down -z: near is the closest corner, with room for casters above.
    const n = Math.max(0.5, snap(-maxZ - 6, false)), f = snap(-minZ + 2, true);
    if (k.l === l && k.r === r && k.t === t && k.b === b && k.n === n && k.f === f) return;
    Object.assign(k, { l, r, t, b, n, f });
    cam.left = l;
    cam.right = r;
    cam.top = t;
    cam.bottom = b;
    cam.near = n;
    cam.far = f;
    cam.updateProjectionMatrix();
  }

  /** Frees everything, including the environment map. */
  dispose(): void {
    this.clear();
    this.env?.dispose();
    this.env = null;
    this.scene.environment = null;
  }

  clear(): void {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.rounded.dispose();
    this.boardTexture?.dispose();
    (this.board?.material as Material | undefined)?.dispose();
    // Snow gets a fresh material per build (its colours and size follow the theme).
    (this.snow?.material as Material | undefined)?.dispose();
    this.group.clear();
    this.movers.length = 0;
    this.lanterns = [];
    this.snow = null;
    this.board = null;
    this.boardTexture = null;
  }
}
