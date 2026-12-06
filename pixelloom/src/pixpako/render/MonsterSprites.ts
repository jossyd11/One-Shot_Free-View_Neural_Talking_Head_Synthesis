import {
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type Scene,
} from 'three';
import type { Monster } from '../core/monsters';
import type { MonsterKind } from '../core/types';

/** CC0 pixel art (LuizMelo, "Monsters Creatures Fantasy"), 150x150 px frames in horizontal strips. */
const SHEETS: Record<MonsterKind, { move: string; moveFrames: number; death: string }> = {
  goblin: { move: 'goblin-run.png', moveFrames: 8, death: 'goblin-death.png' },
  mushroom: { move: 'mushroom-run.png', moveFrames: 8, death: 'mushroom-death.png' },
  skeleton: { move: 'skeleton-walk.png', moveFrames: 4, death: 'skeleton-death.png' },
  eye: { move: 'eye-flight.png', moveFrames: 8, death: 'eye-death.png' },
};
const BASE = '/pixpako/monsters/';
const FRAME_PX = 150;
/** World size of one sprite pixel: makes a goblin ~1 m tall, matching its hit box. */
const PX = 1 / 36;
/** Pixel row of the feet (from the top of a frame); the eye's hit box bottom is its lowest pixel. */
const FEET_PX: Record<MonsterKind, number> = { goblin: 100, mushroom: 100, skeleton: 100, eye: 92 };
const DEATH_FRAMES = 4;
/**
 * A one-pixel outline round every sprite, in the theme's rim colour (above white at night, so
 * the bloom makes it glow). Shared by all sprites; see SpriteFactory.setTheme.
 */
const RIM = { value: new Color('#fff4d6') };

/**
 * Pixel outline and hit flash in the sprite shader: transparent pixels next to an opaque one take
 * the rim colour; opaque pixels go towards white by the flash amount. Pixel style is kept: no
 * blur, nearest sampling, one sprite pixel wide.
 */
function outline(mat: MeshBasicMaterial): void {
  const flash = { value: 0 };
  const texel = { value: [1 / (FRAME_PX * 8), 1 / FRAME_PX] };
  mat.userData.flash = flash;
  mat.userData.texel = texel;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = RIM;
    shader.uniforms.uFlash = flash;
    shader.uniforms.uTexel = texel;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;\nuniform float uFlash;\nuniform vec2 uTexel;')
      .replace(
        '#include <alphatest_fragment>',
        `#ifdef USE_MAP
  if (texture2D(map, vMapUv).a < 0.5) {
    float n = max(max(texture2D(map, vMapUv + vec2(uTexel.x, 0.0)).a, texture2D(map, vMapUv - vec2(uTexel.x, 0.0)).a),
                  max(texture2D(map, vMapUv + vec2(0.0, uTexel.y)).a, texture2D(map, vMapUv - vec2(0.0, uTexel.y)).a));
    if (n < 0.5) discard;
    diffuseColor = vec4(uRim, 1.0);
  } else {
    diffuseColor = vec4(mix(diffuseColor.rgb, vec3(1.0), uFlash), 1.0);
  }
#else
  #include <alphatest_fragment>
#endif`,
      );
  };
}

export interface Sprite {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  move: Texture;
  death: Texture;
  kind: MonsterKind;
  t: number;
}

export interface SpriteState {
  x: number;
  y: number;
  z?: number;
  dir: number;
  alive: boolean;
  downFor: number;
  scale?: number;
  flash?: number;
}

/** Loads the sprite sheets once and makes animated sprite planes (shared by the platformer and the arcade). */
export class SpriteFactory {
  private readonly sheets = new Map<string, Texture>();
  private readonly geo = new PlaneGeometry(FRAME_PX * PX, FRAME_PX * PX);
  private loading: Promise<void> | null = null;

  get ready(): boolean {
    return this.sheets.size > 0;
  }

  load(): Promise<void> {
    this.loading ??= (async () => {
      const loader = new TextureLoader();
      const files = new Set(Object.values(SHEETS).flatMap((s) => [s.move, s.death]));
      await Promise.all(
        [...files].map(async (f) => {
          const tex = await loader.loadAsync(BASE + f);
          tex.magFilter = NearestFilter;
          tex.minFilter = NearestFilter;
          tex.generateMipmaps = false;
          tex.colorSpace = SRGBColorSpace;
          this.sheets.set(f, tex);
        }),
      );
    })();
    return this.loading;
  }

  private strip(file: string, frames: number): Texture {
    const t = this.sheets.get(file)!.clone();
    t.repeat.set(1 / frames, 1);
    return t;
  }

  create(kind: MonsterKind, scene: Scene): Sprite {
    const sheet = SHEETS[kind];
    const move = this.strip(sheet.move, sheet.moveFrames);
    const death = this.strip(sheet.death, DEATH_FRAMES);
    const mat = new MeshBasicMaterial({ map: move, alphaTest: 0.5, side: DoubleSide });
    outline(mat);
    const mesh = new Mesh(this.geo, mat);
    mesh.renderOrder = 1;
    scene.add(mesh);
    return { mesh, mat, move, death, kind, t: Math.random() };
  }

  update(s: Sprite, m: SpriteState, dt: number): void {
    s.t += dt;
    const sheet = SHEETS[s.kind];
    if (m.alive) {
      s.mat.map = s.move;
      s.move.offset.x = (Math.floor(s.t * (s.kind === 'skeleton' ? 6 : 11)) % sheet.moveFrames) / sheet.moveFrames;
      s.mesh.visible = true;
    } else {
      s.mat.map = s.death;
      s.death.offset.x = Math.min(DEATH_FRAMES - 1, Math.floor(m.downFor * 8)) / DEATH_FRAMES;
      s.mesh.visible = m.downFor < 1.2;
    }
    // One sprite pixel in the current strip's UVs (the move and death strips differ in length).
    const frames = m.alive ? sheet.moveFrames : DEATH_FRAMES;
    const texel = s.mat.userData.texel as { value: number[] };
    texel.value[0] = 1 / (FRAME_PX * frames);
    (s.mat.userData.flash as { value: number }).value = Math.min(1, Number(m.flash ?? 0)) * 0.85;
    const k = m.scale ?? 1;
    // The plane's centre is pixel row 75; the feet are FEET_PX rows from the top.
    s.mesh.position.set(m.x, m.y + (FEET_PX[s.kind] - FRAME_PX / 2) * PX * k, m.z ?? 0.3);
    s.mesh.scale.set((m.dir < 0 ? -1 : 1) * k, k, k);
  }

  /** Day: a warm pale outline. Night: an ice-blue one bright enough to glow. */
  setTheme(dark: boolean): void {
    if (dark) RIM.value.set('#9fe3ff').multiplyScalar(1.8);
    else RIM.value.set('#fff4d6');
  }

  dispose(s: Sprite): void {
    s.mesh.removeFromParent();
    s.mat.dispose();
    s.move.dispose();
    s.death.dispose();
  }
}

/** The platformer's monsters: one sprite per monster in the level. */
export class MonsterSprites {
  readonly factory = new SpriteFactory();
  private sprites: Sprite[] = [];

  constructor(private readonly scene: Scene) {}

  load(): Promise<void> {
    return this.factory.load();
  }

  setMonsters(monsters: readonly Monster[]): void {
    this.clear();
    if (!this.factory.ready) return;
    this.sprites = monsters.map((m) => this.factory.create(m.def.kind, this.scene));
  }

  update(monsters: readonly Monster[], dt: number): void {
    monsters.forEach((m, i) => {
      const s = this.sprites[i];
      if (s) this.factory.update(s, m, dt);
    });
  }

  clear(): void {
    for (const s of this.sprites) this.factory.dispose(s);
    this.sprites = [];
  }
}
