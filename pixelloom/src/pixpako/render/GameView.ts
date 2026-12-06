import {
  AdditiveBlending,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Game, GameEvent } from '../core/Game';
import { HERO_ID } from '../core/Game';
import { HERO } from '../core/hero';
import { RACER } from '../core/racer';
import { hangHeight } from '../core/climb';
import { gripPoints } from './grip';
import type { LevelDef } from '../core/types';
import { ContactShadows, groundBelow } from './contact';
import { Effects } from './Effects';
import { MonsterSprites } from './MonsterSprites';
import { loadPako, PakoActor, SKIN_TINTS, type PakoAsset } from './PakoModel';
import { postFor, present } from './post';
import { TIERS, type Tier } from './quality';
import { PALETTES, World } from './World';

interface RacerView {
  actor: PakoActor;
  label: HTMLElement;
  /** Animation time not yet applied (racers off screen or beyond the full-rate budget update less often). */
  pending: number;
}

const tmp = new Vector3();

/** Renders a Game with three.js: level, PIXPAKO actors, monsters, effects and name tags. */
export class GameView {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(36, 16 / 9, 0.1, 400);
  readonly world: World;
  readonly effects: Effects;
  private readonly monsters: MonsterSprites;
  private readonly contacts: ContactShadows;
  private asset: PakoAsset | null = null;
  private hero: PakoActor | null = null;
  private heroLabel: HTMLElement | null = null;
  private readonly racers = new Map<string, RacerView>();
  private level: LevelDef | null = null;
  private camX = 0;
  private camY = 2;
  private shake = 0;
  private deathSpin = 0;
  private theme: 'light' | 'dark' = 'light';
  private tier: Tier = 2;
  private bounds = { minX: 0, maxX: 0 };
  private frameNo = 0;
  /** The support shield bubble around PIXPAKO (from viewer gifts). */
  private readonly shieldMesh = new Mesh(
    new SphereGeometry(1.15, 32, 20),
    new MeshBasicMaterial({ color: '#7fd4ff', transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false }),
  );

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly labels: HTMLElement,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = SRGBColorSpace;
    // Khronos PBR Neutral (picked over ACES and AgX from side-by-side shots of every theme):
    // close to identity below ~0.76, so each theme's designed sky, fog and mountain colours come
    // through the post chain as drawn, and PIXPAKO's reds stay red. ACES lifted and shifted the
    // skies once they went through the output pass; AgX greyed everything.
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.world = new World(this.scene);
    this.world.setRenderer(this.renderer);
    this.effects = new Effects(this.scene);
    this.monsters = new MonsterSprites(this.scene);
    this.contacts = new ContactShadows(this.scene);
  }

  /** Loads the PIXPAKO character (the lighter file on phones) and the monster sprites. */
  async load(lite: boolean, onProgress?: (f: number) => void): Promise<void> {
    const [asset] = await Promise.all([loadPako(lite, onProgress), this.monsters.load()]);
    this.asset = asset;
    this.hero = new PakoActor(asset, HERO.h + 0.1);
    this.scene.add(this.hero.root);
    this.shieldMesh.position.y = 0.85;
    this.shieldMesh.scale.set(0.85, 1.05, 0.85);
    this.shieldMesh.visible = false;
    this.shieldMesh.renderOrder = 4;
    this.hero.root.add(this.shieldMesh);
    this.heroLabel = this.makeLabel('PIXPAKO', 'is-hero');
  }

  get loaded(): boolean {
    return this.asset !== null;
  }

  /** Applies a quality tier (pixel ratio, shadows, snow, racer detail). Safe to call any time. */
  setQuality(tier: Tier): void {
    this.tier = tier;
    const q = TIERS[tier];
    this.renderer.setPixelRatio(Math.min(q.pixelRatio, window.devicePixelRatio || 1));
    this.resize();
    const hadShadows = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.enabled = q.shadows;
    this.world.setQuality(q);
    // Without a shadow map the blobs are the only grounding, so they are darker.
    this.contacts.strength = q.shadows ? 0.32 : 0.55;
    if (typeof document !== 'undefined') postFor(this.renderer).setTier(tier);
    for (const v of this.racers.values()) v.actor.setShadow(q.racerShadows);
    // Shader programs depend on whether shadows are on.
    if (hadShadows !== q.shadows) this.scene.traverse((o) => {
      const m = (o as { material?: { needsUpdate: boolean } | { needsUpdate: boolean }[] }).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.needsUpdate = true;
    });
  }

  get quality(): Tier {
    return this.tier;
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.theme = theme;
    this.world.setTheme(theme);
    this.effects.setTheme(theme === 'dark', PALETTES[theme].sky);
    this.monsters.factory.setTheme(theme === 'dark');
  }

  /** Builds the scene for a level (call after creating a new Game for it). */
  setGame(game: Game): void {
    this.level = game.level;
    this.world.build(game.level);
    this.world.setTheme(this.theme);
    this.monsters.setMonsters(game.monsters);
    for (const name of [...this.racers.keys()]) this.removeRacer(name);
    const xs = game.level.solids.map((s) => s.x + s.w / 2);
    this.bounds = { minX: Math.min(...xs) + 4, maxX: Math.max(...xs) - 4 };
    this.world.setQuality(TIERS[this.tier]);
    const f = game.focus();
    this.camX = f.x;
    this.camY = f.y + 2;
  }

  setHeroName(name: string): void {
    if (this.heroLabel) this.heroLabel.textContent = name;
  }

  resize(): void {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Narrow views (phones upright): a wider angle from closer keeps PIXPAKO big enough while
    // still showing ~4.5 m either side.
    this.camera.fov = w / h < 1 ? 44 : 36;
    this.camera.updateProjectionMatrix();
  }

  private makeLabel(text: string, cls: string): HTMLElement {
    const el = document.createElement('div');
    el.className = `pp-tag pf ${cls}`;
    el.textContent = text;
    this.labels.append(el);
    return el;
  }

  private removeRacer(name: string): void {
    const v = this.racers.get(name);
    if (!v) return;
    v.actor.dispose();
    v.label.remove();
    this.racers.delete(name);
  }

  /** Turns game events into effects. */
  private react(events: readonly GameEvent[], game: Game): void {
    const pal = PALETTES[this.theme];
    for (const e of events) {
      switch (e.type) {
        case 'land':
          if (e.who === HERO_ID && e.hard) this.effects.puff(e.x, e.y + 0.05, 14, pal.puff, 2.5);
          break;
        case 'jump':
          if (e.who === HERO_ID && e.power > 0) this.effects.puff(e.x, e.y + 0.05, 10 + e.power * 2, pal.puff, 2 + e.power * 0.3);
          break;
        case 'monster-down':
          this.effects.puff(e.x, e.y, 26, pal.puff, 4);
          if (e.by === HERO_ID) this.shake = 0.18;
          break;
        case 'blocked':
          this.effects.sparkle(e.x, e.y, '#ffffff');
          this.shake = 0.1;
          break;
        case 'die':
          this.effects.puff(e.x, e.y + 0.8, 40, e.who === HERO_ID ? '#ff6b6b' : pal.puff, 5);
          if (e.who === HERO_ID) {
            this.shake = 0.35;
            this.deathSpin = 0;
          }
          break;
        case 'checkpoint':
          this.effects.sparkle(e.x, e.y + 1.7, pal.lantern);
          break;
        case 'win':
          if (e.first) this.effects.fireworks(game.level.goal.x + game.level.goal.w / 2, game.level.goal.y, e.who === HERO_ID ? 6 : 3);
          break;
        case 'leave':
          this.removeRacer(e.who);
          break;
        case 'support':
          // Bigger gifts, bigger show: sparkle, snow burst, storm, fireworks.
          this.effects.sparkle(e.x, e.y + 1.6, e.tier >= 1 ? '#7fd4ff' : '#ffe066');
          if (e.tier >= 1) this.effects.puff(e.x, e.y + 0.8, 20 + e.tier * 15, pal.puff, 3 + e.tier);
          if (e.tier >= 2) this.shake = 0.25;
          if (e.tier >= 3) this.effects.fireworks(e.x, e.y, 3 + e.tier);
          break;
        default:
          break;
      }
    }
  }

  /** Syncs the scene to the game state and draws a frame. */
  frame(game: Game, events: readonly GameEvent[], dt: number, chatBoard: boolean): void {
    if (!this.level || !this.asset) {
      present(this.renderer, this.scene, this.camera);
      return;
    }
    this.react(events, game);

    // Hero.
    const hero = this.hero!;
    const h = game.hero;
    hero.root.visible = game.heroActive;
    if (game.heroActive) {
      const b = h.body;
      // Climbing: a step closer to the ladder, so the short arms reach the rungs.
      hero.root.position.set(b.x, b.y, h.climb ? -0.05 : 0);
      const anim = h.anim();
      const speed = Math.abs(b.vx);
      hero.play(anim, anim === 'run' ? speed / 5.2 : anim === 'walk' ? speed / 1.9 : 1);
      // Climbing or hanging: turned towards the surface (back to the camera), hands on the rungs.
      if (h.climb) {
        hero.faceAngle(Math.PI, dt);
        const g = gripPoints(h.climb.box, b.y, HERO.h, h.climb.hang);
        hero.setGrips([g.left, g.right]);
      } else {
        hero.face(h.facing, dt);
        hero.setGrips(null);
      }
      // Losing a life: spin and shrink into the snow puff, then pop back at the checkpoint.
      if (!h.alive) {
        this.deathSpin = Math.min(1, this.deathSpin + dt * 3);
        hero.root.scale.setScalar(Math.max(0.001, 1 - this.deathSpin));
        hero.root.rotation.y += dt * 14;
      } else {
        const blink = h.invulnerable > 0 && Math.floor(h.invulnerable * 12) % 2 === 0;
        hero.root.visible = !blink;
        hero.root.rotation.y = 0;
        const s = hero.root.scale.x;
        hero.root.scale.setScalar(s < 1 ? Math.min(1, s + dt * 5) : 1);
      }
      hero.update(dt);
      // Support shield: pulses, and flickers in its last second so the player knows it's ending.
      const sh = h.shield;
      this.shieldMesh.visible = sh > 0 && h.alive && (sh > 1 || Math.floor(sh * 10) % 2 === 0);
      if (this.shieldMesh.visible) (this.shieldMesh.material as MeshBasicMaterial).opacity = 0.16 + Math.sin(this.frameNo * 0.2) * 0.06;
    }

    // Chat racers.
    this.frameNo++;
    let animated = 0;
    const dist = this.camDistance();
    const viewHalf = Math.tan((this.camera.fov * Math.PI) / 360) * dist * Math.max(1, this.camera.aspect);
    for (const [name, r] of game.racers) {
      let v = this.racers.get(name);
      if (!v) {
        const actor = new PakoActor(this.asset, RACER.h + 0.08, SKIN_TINTS[r.skin % SKIN_TINTS.length]);
        actor.setShadow(TIERS[this.tier].racerShadows);
        this.scene.add(actor.root);
        v = { actor, label: this.makeLabel(name, 'is-racer'), pending: 0 };
        this.racers.set(name, v);
      }
      const b = r.body;
      v.actor.root.position.set(b.x, b.y, -0.55);
      // Off screen: skip skinning work entirely. Beyond the per-tier budget: animate at half rate.
      const onScreen = Math.abs(b.x - this.camX) < viewHalf + 2 && Math.abs(b.y - this.camY) < viewHalf;
      v.actor.root.visible = onScreen;
      v.label.classList.toggle('won', r.won);
      v.label.classList.toggle('supporter', r.supporter);
      v.pending += dt;
      if (!onScreen) continue;
      if (r.climb) {
        // Holding a ladder: the climbing pose, turned towards it (or hanging when at the top).
        const atTop = b.y >= hangHeight(r.climb.box, RACER.h) - 0.01;
        v.actor.play(atTop ? 'hang' : 'climbwall');
        v.actor.faceAngle(Math.PI, dt);
        const g = gripPoints(r.climb.box, b.y, RACER.h, atTop);
        v.actor.setGrips([g.left, g.right]);
      } else {
        v.actor.play(b.grounded ? 'idle' : b.vy > 0 ? 'jump' : 'fall');
        v.actor.face(r.facing, dt);
        v.actor.setGrips(null);
      }
      const fullRate = animated++ < TIERS[this.tier].fullRateRacers;
      if (fullRate || this.frameNo % 2 === 0) {
        v.actor.update(Math.min(v.pending, 0.25));
        v.pending = 0;
      }
    }
    for (const name of [...this.racers.keys()]) if (!game.racers.has(name)) this.removeRacer(name);

    this.monsters.update(game.monsters, dt);
    this.world.setBoardVisible(chatBoard);

    // Camera: follow with a little look-ahead, clamped to the level.
    const f = game.focus();
    const ahead = game.heroActive ? h.facing * 1.6 + h.body.vx * 0.25 : 2;
    const tx = Math.min(this.bounds.maxX, Math.max(this.bounds.minX, f.x + ahead));
    const ty = f.y + 2;
    const k = 1 - Math.exp(-dt * 4);
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * (1 - Math.exp(-dt * 3));
    this.shake = Math.max(0, this.shake - dt);
    const sx = (Math.random() - 0.5) * this.shake * 0.8;
    const sy = (Math.random() - 0.5) * this.shake * 0.8;
    this.camera.position.set(this.camX + sx, this.camY + 1.6 + sy, this.camDistance());
    this.camera.lookAt(this.camX, this.camY - 0.2, 0);

    // The shadow map covers what is on screen (and a little more).
    const halfH = Math.tan((this.camera.fov * Math.PI) / 360) * this.camDistance();
    this.world.setShadowView({ halfW: halfH * this.camera.aspect + 1, yMin: this.camY - halfH - 1.5, yMax: this.camY + halfH + 1, zMin: -1.6, zMax: 1.6 });
    this.world.update(dt, game.moverBoxes, game.checkpoint, this.camX, this.camY);
    this.groundContacts(game);
    this.effects.update(dt);
    present(this.renderer, this.scene, this.camera);
    this.placeLabels(game);
  }

  /** Soft blobs under PIXPAKO, the racers and the monsters, on whatever surface is below each. */
  private groundContacts(game: Game): void {
    const c = this.contacts;
    c.begin();
    const ground = [...game.level.solids, ...game.moverBoxes];
    const h = game.hero;
    if (game.heroActive && h.alive && this.hero?.root.visible) {
      const b = h.body;
      c.add(b.x, groundBelow(ground, b.x, b.y), 0, b.y, 0.42);
    }
    for (const r of game.racers.values()) {
      const b = r.body;
      c.add(b.x, groundBelow(ground, b.x, b.y), -0.55, b.y, 0.3);
    }
    for (const m of game.monsters) {
      if (!m.alive) continue;
      c.add(m.x, groundBelow(ground, m.x, m.y), 0.3, m.y, 0.45);
    }
    c.end();
  }

  private camDistance(): number {
    return this.camera.aspect < 1 ? 15 : 16;
  }

  /** Name tags above heads, projected to screen space (crisp HTML text). */
  private placeLabels(game: Game): void {
    const w = this.canvas.clientWidth;
    const hgt = this.canvas.clientHeight;
    const place = (el: HTMLElement, x: number, y: number, z: number, show: boolean): void => {
      tmp.set(x, y, z).project(this.camera);
      const visible = show && tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
      el.style.display = visible ? '' : 'none';
      if (visible) el.style.transform = `translate(${((tmp.x + 1) / 2) * w}px, ${((1 - tmp.y) / 2) * hgt}px) translate(-50%, -100%)`;
    };
    const b = game.hero.body;
    if (this.heroLabel) place(this.heroLabel, b.x, b.y + HERO.h + 0.45, 0, game.heroActive && game.hero.alive);
    for (const [name, v] of this.racers) {
      const r = game.racers.get(name);
      if (r) place(v.label, r.body.x, r.body.y + RACER.h + 0.35, -0.55, true);
    }
  }

  dispose(): void {
    for (const name of [...this.racers.keys()]) this.removeRacer(name);
    this.hero?.dispose();
    this.heroLabel?.remove();
    this.world.dispose();
    this.monsters.clear();
    this.contacts.dispose();
    if (typeof document !== 'undefined') postFor(this.renderer).dispose();
    this.renderer.dispose();
  }
}
