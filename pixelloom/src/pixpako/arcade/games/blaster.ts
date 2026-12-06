import type { GiftResult } from '../../../gifts/GiftEngine';
import { MONSTER_STATS } from '../../core/monsters';
import type { MonsterKind } from '../../core/types';
import { ArenaHero } from '../arenaHero';
import { BaseGame, cleanName, command, Cooldowns, Scores } from '../base';
import type { ArcadeInput, BallModel, HudModel, RenderModel, SpriteModel } from '../types';
import { tr } from '../../../i18n';

const HALF = 13;
export type Power = 'spread' | 'rapid' | 'laser';
const KINDS: MonsterKind[] = ['goblin', 'mushroom', 'skeleton', 'eye'];
const HP: Record<MonsterKind, number> = { goblin: 2, mushroom: 3, skeleton: 5, eye: 2 };
const SPEED: Record<MonsterKind, number> = { goblin: 2.6, mushroom: 1.6, skeleton: 1.2, eye: 2.2 };

interface Enemy {
  id: number;
  kind: MonsterKind;
  x: number;
  y: number;
  dir: number;
  hp: number;
  owner: string | null;
  downFor: number;
  flash: number;
}

interface Shot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pierce: boolean;
}

/**
 * Pako Blaster: an arena shooter. Monster waves come from both sides; PIXPAKO fires his
 * snowball blaster (kick, hold for auto-fire; shots go up at an angle while jumping). Chat spawns
 * named monsters (!spawn goblin): if theirs lands a hit, they score. Gifts drop power-ups for
 * PIXPAKO (spread, rapid, laser, shield) or nuke the screen.
 */
export class BlasterGame extends BaseGame {
  readonly info = {
    id: 'blaster',
    title: tr('Pako Blaster'),
    genre: tr('Arcade shooter'),
    icon: '🔫',
    art: 'linear-gradient(135deg,#212529,#5c7cfa 55%,#66d9e8)',
    pitch: tr('Waves of monsters. One blaster. Chat sends the monsters.'),
    chat: tr('!spawn goblin / mushroom / skeleton / eye'),
    gifts: tr('Power-ups: spread, rapid, laser, shield, nuke'),
    controls: tr('Kick to fire (hold for auto) · jump to shoot upward · block halves damage'),
    weapons: true,
  };

  hero = new ArenaHero(HALF);
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  wave = 0;
  kills = 0;
  score = 0;
  combo = 0;
  power: { kind: Power; t: number } | null = null;
  readonly spawners = new Scores();
  private readonly cd = new Cooldowns(5);
  private nextId = 0;
  private fireCd = 0;
  private waveT = 0;
  private toSpawn: { kind: MonsterKind; owner: string | null }[] = [];
  private spawnT = 0;
  private comboT = 0;

  constructor(seed?: number) {
    super(seed);
    this.hero.weapon = 'blaster';
    this.restart();
  }

  restart(): void {
    this.hero.reset(0);
    this.enemies = [];
    this.shots = [];
    this.wave = this.kills = this.score = this.combo = 0;
    this.power = null;
    this.toSpawn = [];
    this.spawners.clear();
    this.waveT = 2;
    this.time = 0;
    this.running = true;
    this.emit({ type: 'banner', title: tr('Pako Blaster'), sub: tr('Chat: !spawn goblin'), tone: 'info' });
  }

  private startWave(): void {
    this.wave++;
    const n = 4 + this.wave * 2;
    for (let i = 0; i < n; i++) {
      const pool = this.wave < 2 ? KINDS.slice(0, 2) : this.wave < 4 ? KINDS.slice(0, 3) : KINDS;
      this.toSpawn.push({ kind: pool[Math.floor(this.rand() * pool.length)]!, owner: null });
    }
    this.emit({ type: 'banner', title: tr("Wave {wave}", { wave: this.wave }), sub: `${n} monsters`, tone: 'info' });
    this.sfx('boss');
  }

  spawn(kind: MonsterKind, owner: string | null): void {
    const side = this.rand() < 0.5 ? -1 : 1;
    const y = kind === 'eye' ? 1.6 + this.rand() * 1.6 : 0;
    this.enemies.push({ id: this.nextId++, kind, x: side * (HALF + 0.5), y, dir: -side, hp: HP[kind] + Math.floor(this.wave / 3), owner, downFor: 0, flash: 0 });
  }

  private fire(): void {
    const h = this.hero;
    const f = h.hero.facing;
    const up = !h.hero.body.grounded;
    const base = { x: h.x + f * 0.6, y: h.y + 1.05, pierce: this.power?.kind === 'laser' };
    const angles = this.power?.kind === 'spread' ? [-0.18, 0, 0.18] : [0];
    for (const a of angles) {
      const ang = (up ? 0.45 : 0) + a;
      this.shots.push({ id: this.nextId++, ...base, vx: Math.cos(ang) * 20 * f, vy: Math.sin(ang) * 20 });
    }
    h.weaponFlash = null;
    this.sfx('shoot');
  }

  update(dt: number, input: ArcadeInput): void {
    const h = this.hero;
    if (!this.running) {
      h.update({ ...input.controls, move: 0, jump: false, kick: false }, dt);
      return;
    }
    this.time += dt;
    // Hold to auto-fire: the kick button is treated as a trigger.
    const c = { ...input.controls };
    const trigger = c.kick;
    c.kick = false;
    h.update(c, dt);
    this.fireCd -= dt;
    if (trigger && this.fireCd <= 0 && h.alive) {
      this.fire();
      this.fireCd = this.power?.kind === 'rapid' ? 0.09 : 0.2;
    }
    if (this.power && (this.power.t -= dt) <= 0) this.power = null;
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo = 0;

    // Waves come on their own schedule; chat-sent monsters don't hold them up.
    if (!this.enemies.some((e) => e.hp > 0 && !e.owner) && !this.toSpawn.some((s) => !s.owner)) {
      this.waveT -= dt;
      if (this.waveT <= 0) {
        this.startWave();
        this.waveT = 3;
      }
    }
    this.spawnT -= dt;
    if (this.toSpawn.length && this.spawnT <= 0) {
      const s = this.toSpawn.shift()!;
      this.spawn(s.kind, s.owner);
      this.spawnT = Math.max(0.25, 0.9 - this.wave * 0.05);
    }

    for (const s of this.shots) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    for (const e of this.enemies) {
      if (e.flash > 0) e.flash -= dt;
      if (e.hp <= 0) {
        e.downFor += dt;
        continue;
      }
      e.dir = h.x < e.x ? -1 : 1;
      e.x += e.dir * SPEED[e.kind] * (1 + this.wave * 0.04) * dt;
      if (e.kind === 'eye') e.y = Math.max(0.6, e.y + Math.sin(this.time * 2 + e.id) * dt + (h.y + 1 - e.y) * 0.3 * dt);
      const st = MONSTER_STATS[e.kind];
      // Shots.
      for (const s of this.shots) {
        if (s.x === Infinity) continue;
        if (Math.abs(s.x - e.x) < st.w / 2 + 0.15 && s.y > e.y && s.y < e.y + st.h + 0.15) {
          e.hp--;
          e.flash = 0.12;
          if (!s.pierce) s.x = Infinity;
          if (e.hp <= 0) this.kill(e);
          else this.sfx('hit');
          if (e.hp <= 0) break;
        }
      }
      // Contact.
      if (e.hp > 0 && Math.abs(e.x - h.x) < st.w / 2 + 0.3 && e.y < h.y + h.height && e.y + st.h > h.y) {
        const taken = h.damage(e.kind === 'skeleton' ? 18 : 12, e.x);
        if (taken) {
          this.popup(h.x, 2.3, `-${taken}`, 'bad');
          this.shake(0.3);
          this.emit({ type: 'rumble', strength: 0.6, ms: 180 });
          this.sfx('die');
          if (e.owner) {
            this.spawners.add(e.owner, 10);
            this.popup(e.x, e.y + st.h + 0.4, `+10 ${e.owner}`, 'info');
          }
          e.x -= e.dir * 1.5;
        }
      }
    }
    this.shots = this.shots.filter((s) => Number.isFinite(s.x) && Math.abs(s.x) < HALF + 2 && s.y < 12);
    this.enemies = this.enemies.filter((e) => e.hp > 0 || e.downFor < 1.2);

    if (!h.alive) {
      const top = this.spawners.top(3);
      this.finish(tr("Survived {wave} waves", { wave: this.wave }), [tr("Score {v} · {kills} kills", { v: this.score.toLocaleString('en-US'), kills: this.kills }), ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value} hits on PIXPAKO`)], this.wave >= 5);
    }
  }

  private kill(e: Enemy): void {
    this.kills++;
    this.combo++;
    this.comboT = 2;
    const pts = 100 * Math.min(8, 1 + Math.floor(this.combo / 5));
    this.score += pts;
    this.popup(e.x, e.y + 1.4, this.combo >= 5 ? `+${pts} x${Math.min(8, 1 + Math.floor(this.combo / 5))}` : `+${pts}`, this.combo >= 10 ? 'crit' : 'hit');
    this.emit({ type: 'burst', x: e.x, y: e.y + 0.5, kind: 'puff', size: 14 });
    this.sfx('pop');
    if (this.combo > 0 && this.combo % 10 === 0) {
      this.emit({ type: 'banner', title: tr("{combo} kill streak!", { combo: this.combo }), tone: 'gold' });
      this.sfx('combo');
      this.emit({ type: 'hitstop', ms: 80 });
    }
  }

  chat(user: string, text: string): boolean {
    const { cmd, args } = command(text);
    if (cmd !== 'spawn' && cmd !== 'send') return false;
    const name = cleanName(user);
    const kind = KINDS.find((k) => k === args[0] || (args[0] === 'flyingeye' && k === 'eye')) ?? KINDS[Math.floor(this.rand() * 3)]!;
    if (this.running && this.cd.take(name, this.time) && this.enemies.length + this.toSpawn.length < 40) {
      this.toSpawn.push({ kind, owner: name });
      this.spawners.add(name, 1);
    }
    return true;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const t = r.tierIndex;
    const powers: Power[] = ['rapid', 'spread', 'laser'];
    if (t >= 4) {
      for (const e of this.enemies) if (e.hp > 0) {
        e.hp = 0;
        this.kill(e);
      }
      this.toSpawn = this.toSpawn.filter((s) => s.owner);
      this.emit({ type: 'flash', color: 'rgba(255,255,255,0.7)', ms: 400 });
      this.emit({ type: 'banner', title: tr("{name}: NUKE!", { name }), sub: tr('Screen cleared'), tone: 'gold' });
      this.shake(0.8);
    } else {
      const kind = powers[Math.min(2, t)]!;
      this.power = { kind, t: 8 + t * 4 };
      this.emit({ type: 'banner', title: `${name}: ${kind.toUpperCase()}!`, sub: tr("{v}s power-up", { v: 8 + t * 4 }), tone: 'gold' });
    }
    if (t >= 1) this.hero.shield = Math.max(this.hero.shield, 3 + t * 2);
    if (t >= 2) this.hero.heal(20);
    this.emit({ type: 'burst', x: this.hero.x, y: 2, kind: 'sparkle', color: '#66d9e8', size: 3 + t });
    this.sfx('coin');
  }

  render(): RenderModel {
    const sprites: SpriteModel[] = this.enemies.map((e) => ({ id: `e${e.id}`, kind: e.kind, x: e.x, y: e.y, dir: e.dir, alive: e.hp > 0, downFor: e.downFor, label: e.owner ?? undefined, flash: e.flash > 0 ? 1 : 0 }));
    const color = this.power?.kind === 'laser' ? '#ff6b6b' : this.power?.kind === 'spread' ? '#ffd43b' : '#e7f5ff';
    const balls: BallModel[] = this.shots.map((s) => ({ id: `s${s.id}`, x: s.x, y: s.y, r: this.power?.kind === 'laser' ? 0.14 : 0.18, color, trail: true }));
    return { camera: { x: 0, y: 2.6, dist: 19, keep: [this.hero.x - 3.5, this.hero.x + 3.5] }, arena: { width: HALF * 2 + 4 }, actors: [this.hero.actor()], sprites, balls, scenery: { kind: 'neon', energy: Math.min(1, this.combo / 10) } };
  }

  hud(): HudModel {
    return {
      stats: [
        { label: tr('Wave'), value: String(this.wave) },
        { label: tr('Score'), value: this.score.toLocaleString('en-US') },
        { label: tr('Kills'), value: String(this.kills) },
        { label: tr('Streak'), value: String(this.combo) },
      ],
      bars: [
        { label: 'PIXPAKO', value: this.hero.hp / this.hero.maxHp, color: 'linear-gradient(90deg,#69db7c,#38d9a9)', right: this.hero.shield > 0 ? tr('Shield') : String(this.hero.hp) },
        ...(this.power ? [{ label: this.power.kind.toUpperCase(), value: Math.min(1, this.power.t / 24), color: 'linear-gradient(90deg,#5c7cfa,#66d9e8)', right: `${Math.ceil(this.power.t)}s` }] : []),
      ],
      board: { title: tr('Monster senders'), rows: this.spawners.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      chatHint: tr('Chat: !spawn goblin · mushroom · skeleton · eye'),
    };
  }
}
