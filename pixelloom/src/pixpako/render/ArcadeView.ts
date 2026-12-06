import {
  AdditiveBlending,
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  RingGeometry,
  Scene,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
} from 'three';
import type { ActorModel, ArcadeEvent, ArcadeGame, BoxModel, RenderModel } from '../arcade/types';
import { ContactShadows } from './contact';
import { RoundedBoxCache } from './rounded';
import { Scenery } from './scenery';
import { Effects } from './Effects';
import { KrampusMesh } from './Krampus';
import { SpriteFactory, type Sprite } from './MonsterSprites';
import { loadPako, PakoActor, type PakoAsset } from './PakoModel';
import { present } from './post';
import type { TierSettings } from './quality';
import { GAME_THEMES } from './gameThemes';
import { PALETTES, World } from './World';

// Shared unit geometries: every instance scales them, so nothing per object needs freeing.
const BOX = new BoxGeometry(1, 1, 1);
const BALL = new SphereGeometry(1, 16, 12);
const ROD = new CylinderGeometry(1, 1, 1, 8);
const SHIELD = new SphereGeometry(1.15, 28, 18);
const RING = new RingGeometry(0.92, 1, 48);
const DISC = new RingGeometry(0, 1, 48);
const tmp = new Vector3();
// Scratch vectors for syncLines (no allocations per line per frame).
const LA = new Vector3();
const LB = new Vector3();
const LDIR = new Vector3();
const UP = new Vector3(0, 1, 0);

interface BoxView {
  mesh: Mesh;
  mat: MeshStandardMaterial;
  ribbon: Mesh[];
  ribbonMat: MeshStandardMaterial | null;
}

interface Tag {
  el: HTMLElement;
  seen: boolean;
}

/**
 * Renders any arcade game from its RenderModel (see arcade/types.ts). Objects are keyed by id
 * and reconciled every frame: new ids are created, missing ones removed, the rest updated.
 */
export class ArcadeView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(36, 16 / 9, 0.1, 400);
  readonly world: World;
  readonly effects: Effects;
  private readonly sprites = new SpriteFactory();
  private asset: PakoAsset | null = null;
  private readonly actors = new Map<string, { actor: PakoActor; shield: Mesh; tint: string }>();
  private readonly boxes = new Map<string, BoxView>();
  private readonly balls = new Map<string, Mesh>();
  private readonly spriteMap = new Map<string, Sprite>();
  private readonly markers = new Map<string, { ring: Mesh; fill: Mesh }>();
  private readonly lines = new Map<string, Mesh>();
  private readonly tags = new Map<string, Tag>();
  private boss: KrampusMesh | null = null;
  private readonly contacts: ContactShadows;
  /** Box geometry at each box's real size, shared between boxes of the same size. */
  private readonly rounded = new RoundedBoxCache();
  private readonly scenery = new Scenery(this.scene);
  private cam = { x: 0, y: 2, z: 0, dist: Number.NaN };
  private shake = 0;
  private theme: 'light' | 'dark' = 'light';
  private arenaKey = '';
  private time = 0;
  private trailT = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly labels: HTMLElement,
    private readonly popLayer: HTMLElement,
  ) {
    this.world = new World(this.scene);
    this.world.setRenderer(renderer);
    this.effects = new Effects(this.scene);
    this.contacts = new ContactShadows(this.scene);
  }

  async load(lite: boolean): Promise<void> {
    const [asset] = await Promise.all([loadPako(lite), this.sprites.load()]);
    this.asset = asset;
  }

  get loaded(): boolean {
    return !!this.asset;
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.theme = theme;
    this.world.setTheme(theme);
    this.effects.setTheme(theme === 'dark', this.world.horizon);
    this.sprites.setTheme(theme === 'dark');
  }

  setQuality(q: TierSettings): void {
    this.world.setQuality(q);
    this.contacts.strength = q.shadows ? 0.32 : 0.55;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Clears everything (call when switching games). */
  reset(): void {
    for (const k of [...this.actors.keys()]) this.dropActor(k);
    for (const k of [...this.boxes.keys()]) this.dropBox(k);
    for (const k of [...this.balls.keys()]) this.dropBall(k);
    for (const s of this.spriteMap.values()) this.sprites.dispose(s);
    this.spriteMap.clear();
    for (const k of [...this.markers.keys()]) this.dropMarker(k);
    for (const k of [...this.lines.keys()]) this.dropLine(k);
    for (const t of this.tags.values()) t.el.remove();
    this.tags.clear();
    this.boss?.dispose();
    this.boss = null;
    this.rounded.dispose();
    this.scenery.clear();
    this.arenaKey = '';
    this.popLayer.replaceChildren();
  }

  // ---- Reconcilers ---------------------------------------------------------------------------

  private dropActor(id: string): void {
    const a = this.actors.get(id);
    if (!a) return;
    a.actor.dispose();
    // The shield geometry is shared; its material is per actor (its opacity pulses).
    (a.shield.material as MeshBasicMaterial).dispose();
    this.actors.delete(id);
  }

  private syncActors(list: readonly ActorModel[], dt: number): void {
    if (!this.asset) return;
    const seen = new Set<string>();
    for (const m of list) {
      seen.add(m.id);
      let a = this.actors.get(m.id);
      const tint = m.tint ?? '';
      if (a && a.tint !== tint) {
        this.dropActor(m.id);
        a = undefined;
      }
      if (!a) {
        const actor = new PakoActor(this.asset, 1.7, m.tint);
        const shield = new Mesh(
          SHIELD,
          new MeshBasicMaterial({ color: '#7fd4ff', transparent: true, opacity: 0.2, blending: AdditiveBlending, depthWrite: false }),
        );
        shield.position.y = 0.85;
        shield.scale.set(0.85, 1.05, 0.85);
        shield.visible = false;
        actor.root.add(shield);
        this.scene.add(actor.root);
        a = { actor, shield, tint };
        this.actors.set(m.id, a);
      }
      const { actor, shield } = a;
      actor.root.position.set(m.x, m.y, m.z ?? 0);
      actor.root.scale.setScalar(m.scale ?? 1);
      actor.play(m.anim, m.animSpeed ?? 1);
      if (m.angle !== undefined) actor.faceAngle(m.angle, dt);
      else actor.face(m.facing, dt);
      actor.setWeapon(m.weapon ?? null);
      shield.visible = !!m.shield;
      if (shield.visible) (shield.material as MeshBasicMaterial).opacity = 0.16 + Math.sin(this.time * 12) * 0.06;
      actor.update(dt);
      if (m.label) this.tag(`a:${m.id}`, m.label, m.labelClass ?? '', m.x, m.y + 1.95 * (m.scale ?? 1), m.z ?? 0);
    }
    for (const id of [...this.actors.keys()]) if (!seen.has(id)) this.dropActor(id);
  }

  private dropBox(id: string): void {
    const b = this.boxes.get(id);
    if (!b) return;
    b.mesh.removeFromParent();
    b.mat.dispose();
    b.ribbonMat?.dispose();
    this.boxes.delete(id);
  }

  private syncBoxes(list: readonly BoxModel[]): void {
    const seen = new Set<string>();
    for (const m of list) {
      seen.add(m.id);
      let v = this.boxes.get(m.id);
      if (!v) {
        const mat = new MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
        const mesh = new Mesh(this.rounded.get(m.w, m.h, m.d ?? 1), mat);
        mesh.castShadow = !m.flat;
        mesh.receiveShadow = true;
        let ribbonMat: MeshStandardMaterial | null = null;
        const ribbon: Mesh[] = [];
        if (m.ribbon) {
          ribbonMat = new MeshStandardMaterial({ color: m.ribbon, roughness: 0.3, metalness: 0.3 });
          // Two bands around the present (sized with it each frame).
          const a = new Mesh(BOX, ribbonMat);
          const b = new Mesh(BOX, ribbonMat);
          ribbon.push(a, b);
          mesh.add(a, b);
        }
        this.scene.add(mesh);
        v = { mesh, mat, ribbon, ribbonMat };
        this.boxes.set(m.id, v);
      }
      v.mesh.position.set(m.x, m.y, m.z ?? 0);
      const d = m.d ?? 1;
      const geo = this.rounded.get(m.w, m.h, d);
      if (v.mesh.geometry !== geo) v.mesh.geometry = geo;
      const [ra, rb] = v.ribbon;
      if (ra && rb) {
        ra.scale.set(m.w * 1.02, m.h * 1.02, d * 0.16);
        rb.scale.set(m.w * 0.16, m.h * 1.02, d * 1.02);
      }
      v.mesh.rotation.set(0, m.ry ?? 0, m.rz ?? 0);
      v.mat.color.set(m.color);
      v.mat.emissive.set(m.glow ? m.color : '#000000');
      v.mat.emissiveIntensity = (m.glow ?? 0) * 0.9;
      const op = m.opacity ?? 1;
      if (v.mat.transparent !== op < 1) {
        v.mat.transparent = op < 1;
        v.mat.needsUpdate = true;
      }
      v.mat.opacity = op;
      v.mat.depthWrite = op >= 1;
      if (m.label) this.tag(`b:${m.id}`, m.label, m.labelClass ?? '', m.x, m.y + m.h / 2 + 0.35, m.z ?? 0);
    }
    for (const id of [...this.boxes.keys()]) if (!seen.has(id)) this.dropBox(id);
    // Sizes that animate leave unused entries behind: drop them once there are many.
    if (this.rounded.size > 256) this.rounded.sweep(new Set([...this.boxes.values()].map((b) => b.mesh.geometry)));
  }

  private syncBalls(model: RenderModel, dt: number): void {
    const seen = new Set<string>();
    this.trailT += dt;
    const trail = this.trailT > 0.03;
    if (trail) this.trailT = 0;
    for (const b of model.balls ?? []) {
      seen.add(b.id);
      let m = this.balls.get(b.id);
      if (!m) {
        m = new Mesh(BALL, new MeshStandardMaterial({ roughness: 0.4 }));
        m.castShadow = true;
        this.scene.add(m);
        this.balls.set(b.id, m);
      }
      m.position.set(b.x, b.y, b.z ?? 0);
      m.scale.setScalar(b.r);
      const mat = m.material as MeshStandardMaterial;
      mat.color.set(b.color ?? '#ffffff');
      mat.emissive.set(b.color ?? '#ffffff');
      mat.emissiveIntensity = 0.25;
      if (b.trail && trail) this.effects.dot(b.x, b.y, b.z ?? 0, b.color ?? '#ffffff');
    }
    for (const id of [...this.balls.keys()]) if (!seen.has(id)) this.dropBall(id);
  }

  private dropBall(id: string): void {
    const m = this.balls.get(id);
    if (!m) return;
    m.removeFromParent();
    (m.material as MeshStandardMaterial).dispose();
    this.balls.delete(id);
  }

  private syncSprites(model: RenderModel, dt: number): void {
    if (!this.sprites.ready) return;
    const seen = new Set<string>();
    for (const s of model.sprites ?? []) {
      seen.add(s.id);
      let v = this.spriteMap.get(s.id);
      if (!v) {
        v = this.sprites.create(s.kind, this.scene);
        this.spriteMap.set(s.id, v);
      }
      this.sprites.update(v, s, dt);
      if (s.label && s.alive) this.tag(`s:${s.id}`, s.label, 'is-racer', s.x, s.y + 1.5 * (s.scale ?? 1), s.z ?? 0.3);
    }
    for (const [id, v] of this.spriteMap) if (!seen.has(id)) {
      this.sprites.dispose(v);
      this.spriteMap.delete(id);
    }
  }

  private syncMarkers(model: RenderModel): void {
    const seen = new Set<string>();
    for (const m of model.markers ?? []) {
      seen.add(m.id);
      let v = this.markers.get(m.id);
      if (!v) {
        const ringMat = new MeshBasicMaterial({ color: m.color, transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false });
        const ring = new Mesh(RING, ringMat);
        const fill = new Mesh(DISC, new MeshBasicMaterial({ color: m.color, transparent: true, opacity: 0.3, side: DoubleSide, depthWrite: false }));
        ring.rotation.x = fill.rotation.x = -Math.PI / 2;
        this.scene.add(ring, fill);
        v = { ring, fill };
        this.markers.set(m.id, v);
      }
      v.ring.position.set(m.x, m.y + 0.02, m.z ?? 0);
      v.fill.position.set(m.x, m.y + 0.03, m.z ?? 0);
      v.ring.scale.setScalar(m.r);
      v.fill.scale.setScalar(Math.max(0.01, m.r * Math.min(1, m.fill)));
      (v.ring.material as MeshBasicMaterial).color.set(m.color);
      (v.fill.material as MeshBasicMaterial).color.set(m.color);
    }
    for (const id of [...this.markers.keys()]) if (!seen.has(id)) this.dropMarker(id);
  }

  private dropMarker(id: string): void {
    const v = this.markers.get(id);
    if (!v) return;
    v.ring.removeFromParent();
    v.fill.removeFromParent();
    (v.ring.material as MeshBasicMaterial).dispose();
    (v.fill.material as MeshBasicMaterial).dispose();
    this.markers.delete(id);
  }

  private syncLines(model: RenderModel): void {
    const seen = new Set<string>();
    for (const l of model.lines ?? []) {
      seen.add(l.id);
      let m = this.lines.get(l.id);
      if (!m) {
        m = new Mesh(ROD, new MeshStandardMaterial({ roughness: 0.8 }));
        m.castShadow = true;
        this.scene.add(m);
        this.lines.set(l.id, m);
      }
      LA.set(l.from[0], l.from[1], l.from[2]);
      LB.set(l.to[0], l.to[1], l.to[2]);
      m.position.copy(LA).add(LB).multiplyScalar(0.5);
      m.scale.set(l.width, LA.distanceTo(LB), l.width);
      LDIR.copy(LB).sub(LA).normalize();
      m.quaternion.setFromUnitVectors(UP, LDIR);
      (m.material as MeshStandardMaterial).color.set(l.color);
    }
    for (const id of [...this.lines.keys()]) if (!seen.has(id)) this.dropLine(id);
  }

  private dropLine(id: string): void {
    const m = this.lines.get(id);
    if (!m) return;
    m.removeFromParent();
    (m.material as MeshStandardMaterial).dispose();
    this.lines.delete(id);
  }

  // ---- Labels and pop-ups ----------------------------------------------------------------------

  private tag(id: string, text: string, cls: string, x: number, y: number, z: number): void {
    let t = this.tags.get(id);
    if (!t) {
      const el = document.createElement('div');
      el.className = `pp-tag ${cls}`;
      this.labels.append(el);
      t = { el, seen: true };
      this.tags.set(id, t);
    }
    if (t.el.textContent !== text) t.el.textContent = text;
    const want = `pp-tag ${cls}`;
    if (t.el.className !== want) t.el.className = want;
    t.seen = true;
    this.place(t.el, x, y, z, '-50%, -100%');
  }

  private place(el: HTMLElement, x: number, y: number, z: number, anchor: string): boolean {
    const w = this.renderer.domElement.clientWidth;
    const h = this.renderer.domElement.clientHeight;
    tmp.set(x, y, z).project(this.camera);
    const ok = tmp.z < 1 && Math.abs(tmp.x) < 1.15 && Math.abs(tmp.y) < 1.15;
    el.style.display = ok ? '' : 'none';
    if (ok) el.style.transform = `translate(${((tmp.x + 1) / 2) * w}px, ${((1 - tmp.y) / 2) * h}px) translate(${anchor})`;
    return ok;
  }

  /** A floating number / word that rises and fades. */
  popup(x: number, y: number, z: number, text: string, tone: string): void {
    const el = document.createElement('div');
    el.className = `pp-pop ${tone}`;
    el.textContent = text;
    if (!this.place(el, x, y, z, '-50%, -50%')) return;
    this.popLayer.append(el);
    while (this.popLayer.childElementCount > 40) this.popLayer.firstElementChild?.remove();
    setTimeout(() => el.remove(), 1100);
  }

  // ---- Frame ---------------------------------------------------------------------------------

  /** Applies render-side events (pop-ups, bursts, shake). Others are handled by the page. */
  react(events: readonly ArcadeEvent[]): void {
    const pal = PALETTES[this.theme];
    for (const e of events) {
      if (e.type === 'popup') this.popup(e.x, e.y, e.z ?? 0, e.text, e.tone ?? 'hit');
      else if (e.type === 'shake') this.shake = Math.max(this.shake, e.power);
      else if (e.type === 'burst') {
        const z = e.z ?? 0;
        if (e.kind === 'fireworks') this.effects.fireworks(e.atCamera ? this.cam.x : e.x, e.atCamera ? this.cam.y : e.y, e.size ?? 4);
        else if (e.kind === 'sparkle') this.effects.sparkle(e.x, e.y, e.color ?? '#ffe066', z);
        else this.effects.puff(e.x, e.y, e.size ?? 16, e.color ?? pal.puff, 3, z);
      }
    }
  }

  frame(game: ArcadeGame, dt: number): void {
    this.time += dt;
    const model = game.render();
    const arenaKey = `${game.info.id}:${model.arena.width}x${model.arena.depth ?? 3}`;
    if (arenaKey !== this.arenaKey) {
      this.arenaKey = arenaKey;
      this.world.buildArena(model.arena.width, model.arena.depth ?? 3);
      // Each game has its own world (sky, mountains, light, particles).
      this.world.setGameTheme(GAME_THEMES[game.info.id] ?? null);
      this.setTheme(this.theme);
    }
    for (const t of this.tags.values()) t.seen = false;

    this.syncActors(model.actors, dt);
    this.syncBoxes(model.boxes ?? []);
    this.syncBalls(model, dt);
    this.syncSprites(model, dt);
    this.syncMarkers(model);
    this.syncLines(model);
    this.scenery.sync(model.scenery, { width: model.arena.width, depth: model.arena.depth ?? 3, top: model.camera.style === 'top' }, dt);
    if (model.boss) {
      if (!this.boss) {
        this.boss = new KrampusMesh();
        this.scene.add(this.boss.root);
      }
      this.boss.update(model.boss, this.time);
    } else if (this.boss) {
      this.boss.dispose();
      this.boss = null;
    }
    for (const [id, t] of this.tags) if (!t.seen) {
      t.el.remove();
      this.tags.delete(id);
    }

    // Camera.
    const c = model.camera;
    const portrait = this.camera.aspect < 1;
    const fov = c.fov ?? (portrait ? 46 : 36);
    let dist = (c.dist ?? 16) * (portrait ? 1.35 : 1);
    let targetX = c.x;
    if (c.keep && c.style !== 'top') {
      // Half the visible width at the action plane (z = 0), for this screen's shape.
      const perUnit = Math.tan(((fov / 2) * Math.PI) / 180) * this.camera.aspect;
      const [lo, hi] = c.keep[0] <= c.keep[1] ? c.keep : [c.keep[1], c.keep[0]];
      const needHalf = (hi - lo) / 2;
      if (needHalf > dist * perUnit) {
        dist = Math.min(dist * 2.2, needHalf / perUnit);
        targetX = (lo + hi) / 2;
      } else {
        const half = dist * perUnit;
        targetX = Math.min(Math.max(targetX, hi - half), lo + half);
      }
    }
    const k = 1 - Math.exp(-dt * 4);
    this.cam.x += (targetX - this.cam.x) * k;
    this.cam.dist = Number.isFinite(this.cam.dist) ? this.cam.dist + (dist - this.cam.dist) * k : dist;
    dist = this.cam.dist;
    this.cam.y += (c.y - this.cam.y) * k;
    this.cam.z += ((c.z ?? 0) - this.cam.z) * k;
    this.shake = Math.max(0, this.shake - dt * 1.5);
    const sx = (Math.random() - 0.5) * this.shake;
    const sy = (Math.random() - 0.5) * this.shake;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    if (c.style === 'top') {
      this.camera.position.set(this.cam.x + sx, dist * 0.95 + sy, this.cam.z + dist * 0.55);
      this.camera.lookAt(this.cam.x, 0, this.cam.z);
    } else {
      this.camera.position.set(this.cam.x + sx, this.cam.y + 1.6 + sy, dist);
      this.camera.lookAt(this.cam.x, this.cam.y - 0.2, 0);
    }
    const depth = model.arena.depth ?? 3;
    if (c.style === 'top') {
      this.world.setShadowView({ halfW: model.arena.width / 2 + 1, yMin: -0.5, yMax: 4, zMin: -depth / 2 - 1, zMax: depth / 2 + 1 });
    } else {
      const halfH = Math.tan((fov * Math.PI) / 360) * dist;
      this.world.setShadowView({ halfW: halfH * this.camera.aspect + 1, yMin: this.cam.y - halfH - 1.5, yMax: this.cam.y + halfH + 1, zMin: -depth / 2 - 0.5, zMax: depth / 2 + 0.5 });
    }
    this.world.update(dt, [], -1, this.cam.x, this.cam.y);
    this.groundContacts(model);
    this.effects.update(dt);
    present(this.renderer, this.scene, this.camera);
  }

  /** Soft blobs under actors, monsters and Krampus, on the floor or the box below each. */
  private groundContacts(model: RenderModel): void {
    const c = this.contacts;
    const boxes = model.boxes ?? [];
    const floor = model.arena.floorY ?? 0;
    const below = (x: number, y: number, z: number): number => {
      let best = floor;
      for (const b of boxes) {
        if (b.flat || (b.opacity ?? 1) < 0.5) continue;
        const top = b.y + b.h / 2;
        const d = b.d ?? 1;
        if (top <= y + 0.05 && top > best && Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - (b.z ?? 0)) <= d / 2) best = top;
      }
      return best;
    };
    c.begin();
    for (const a of model.actors) {
      const z = a.z ?? 0;
      c.add(a.x, below(a.x, a.y, z), z, a.y, 0.42 * (a.scale ?? 1));
    }
    for (const sp of model.sprites ?? []) {
      if (!sp.alive) continue;
      const z = sp.z ?? 0.3;
      c.add(sp.x, below(sp.x, sp.y, z), z, sp.y, 0.45 * (sp.scale ?? 1));
    }
    const boss = model.boss;
    if (boss && boss.state !== 'dead') c.add(boss.x, below(boss.x, boss.y, 0), 0, boss.y, 1.1 * (boss.scale ?? 1));
    c.end();
  }

  dispose(): void {
    this.contacts.dispose();
    this.reset();
    this.world.dispose();
  }
}

