import {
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

interface Sprite {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  move: Texture;
  death: Texture;
  t: number;
}

export class MonsterSprites {
  private readonly sheets = new Map<string, Texture>();
  private sprites: Sprite[] = [];
  private readonly geo = new PlaneGeometry(FRAME_PX * PX, FRAME_PX * PX);

  constructor(private readonly scene: Scene) {}

  async load(): Promise<void> {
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
  }

  private strip(file: string, frames: number): Texture {
    const t = this.sheets.get(file)!.clone();
    t.repeat.set(1 / frames, 1);
    return t;
  }

  /** Creates one sprite per monster in the level (call on level change). */
  setMonsters(monsters: readonly Monster[]): void {
    this.clear();
    if (!this.sheets.size) return;
    this.sprites = monsters.map((m) => {
      const sheet = SHEETS[m.def.kind];
      const move = this.strip(sheet.move, sheet.moveFrames);
      const death = this.strip(sheet.death, DEATH_FRAMES);
      const mat = new MeshBasicMaterial({ map: move, alphaTest: 0.5, side: DoubleSide });
      const mesh = new Mesh(this.geo, mat);
      mesh.renderOrder = 1;
      this.scene.add(mesh);
      return { mesh, mat, move, death, t: Math.random() };
    });
  }

  update(monsters: readonly Monster[], dt: number): void {
    monsters.forEach((m, i) => {
      const s = this.sprites[i];
      if (!s) return;
      s.t += dt;
      const kind = m.def.kind;
      const sheet = SHEETS[kind];
      if (m.alive) {
        s.mat.map = s.move;
        s.move.offset.x = (Math.floor(s.t * (kind === 'skeleton' ? 6 : 11)) % sheet.moveFrames) / sheet.moveFrames;
        s.mesh.visible = true;
      } else {
        s.mat.map = s.death;
        s.death.offset.x = Math.min(DEATH_FRAMES - 1, Math.floor(m.downFor * 8)) / DEATH_FRAMES;
        s.mesh.visible = m.downFor < 1.2;
      }
      // The plane's centre is pixel row 75; the feet are FEET_PX rows from the top.
      s.mesh.position.set(m.x, m.y + (FEET_PX[kind] - FRAME_PX / 2) * PX, 0.3);
      s.mesh.scale.x = m.dir;
    });
  }

  clear(): void {
    for (const s of this.sprites) {
      s.mesh.removeFromParent();
      s.mat.dispose();
      s.move.dispose();
      s.death.dispose();
    }
    this.sprites = [];
  }
}
