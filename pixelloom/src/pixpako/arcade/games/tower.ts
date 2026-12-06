import type { GiftResult } from '../../../gifts/GiftEngine';
import { BaseGame, cleanName, command, Cooldowns, Scores } from '../base';
import type { ArcadeInput, BoxModel, HudModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

const LAYER_H = 0.7;
const START_W = 4;
const PERFECT = 0.12;
const MILESTONES = [10, 25, 50, 75, 100, 150, 200];
const COLORS = ['#e03131', '#2f9e44', '#1971c2', '#f08c00', '#9c36b5', '#0c8599'];
const RIBBONS = ['#ffd43b', '#ffffff', '#ffd43b', '#ffffff', '#ffd43b', '#ffffff'];

export interface Layer {
  x: number;
  w: number;
  color: string;
  ribbon: string;
  owner: string | null;
  gold: boolean;
}

interface Queued {
  owner: string;
  bonus: number;
  gold: boolean;
}

/**
 * Present Tower: presents swing over the tower and the streamer drops them; any overhang is
 * sliced off, perfect drops keep the full width and build a streak. Chat queues presents with
 * their names on them; gifts add wider golden presents, super glue (auto-perfect), extra lives and
 * instant golden floors. Height milestones are celebrated (good stream goals).
 */
export class TowerGame extends BaseGame {
  readonly info = {
    id: 'tower',
    title: tr('Present Tower'),
    genre: tr('Stacking'),
    icon: '🎁',
    art: 'linear-gradient(135deg,#c92a2a,#f59f00 55%,#ffe066)',
    pitch: tr('Stack presents to the sky. Chat’s names go into the tower.'),
    chat: tr('!present puts your named present in the queue'),
    gifts: tr('Wide golden presents, super glue, extra lives, instant floors'),
    controls: tr('Kick or jump to drop the swinging present'),
    weapons: false,
  };

  layers: Layer[] = [];
  /** The swinging present. */
  cur: Layer & { dir: number; dropping: boolean; y: number; vy: number } = { x: 0, w: START_W, color: COLORS[0]!, ribbon: RIBBONS[0]!, owner: null, gold: false, dir: 1, dropping: false, y: 0, vy: 0 };
  lives = 3;
  streak = 0;
  bestStreak = 0;
  glue = 0;
  queue: Queued[] = [];
  falling: { id: number; x: number; y: number; w: number; vy: number; vr: number; r: number; color: string }[] = [];
  readonly builders = new Scores();
  private readonly cd = new Cooldowns(15);
  private fallId = 0;
  private prevDrop = false;
  private milestone = 0;

  constructor(seed?: number) {
    super(seed);
    this.restart();
  }

  restart(): void {
    this.layers = [{ x: 0, w: START_W, color: '#495057', ribbon: '#adb5bd', owner: null, gold: false }];
    this.lives = 3;
    this.streak = this.bestStreak = this.glue = this.milestone = 0;
    this.queue = [];
    this.falling = [];
    this.builders.clear();
    this.time = 0;
    this.running = true;
    this.spawn();
    this.emit({ type: 'banner', title: tr('Present Tower'), sub: tr('Chat: !present to add yours'), tone: 'info' });
  }

  get height(): number {
    return this.layers.length - 1;
  }

  private get topY(): number {
    return this.layers.length * LAYER_H;
  }

  private spawn(): void {
    const top = this.layers.at(-1)!;
    const q = this.queue.shift();
    const i = this.layers.length % COLORS.length;
    const w = Math.min(START_W * 1.3, top.w + (q?.bonus ?? 0));
    this.cur = {
      x: -6,
      w,
      color: q?.gold ? '#fab005' : COLORS[i]!,
      ribbon: q?.gold ? '#ffffff' : RIBBONS[i]!,
      owner: q?.owner ?? null,
      gold: !!q?.gold,
      dir: 1,
      dropping: false,
      y: this.topY + 2.2,
      vy: 0,
    };
  }

  /** Swing speed grows with height. */
  get speed(): number {
    return Math.min(11, 3.2 + this.height * 0.14);
  }

  drop(): void {
    if (!this.running || this.cur.dropping) return;
    this.cur.dropping = true;
    this.sfx('whoosh');
  }

  private land(): void {
    const top = this.layers.at(-1)!;
    const c = this.cur;
    // Super glue snaps the present perfectly onto the tower.
    if (this.glue > 0) {
      this.glue--;
      c.x = top.x;
    }
    const off = c.x - top.x;
    const overlap = Math.min(c.x + c.w / 2, top.x + top.w / 2) - Math.max(c.x - c.w / 2, top.x - top.w / 2);
    if (overlap <= 0.05) {
      // Missed the tower entirely.
      this.falling.push({ id: this.fallId++, x: c.x, y: c.y, w: c.w, vy: 0, vr: (Math.sign(off) || 1) * 2, r: 0, color: c.color });
      this.lives--;
      this.streak = 0;
      this.popup(c.x, this.topY + 1, tr('Missed!'), 'bad');
      this.sfx('miss');
      this.shake(0.3);
      this.emit({ type: 'rumble', strength: 0.6, ms: 200 });
      if (this.lives <= 0) {
        const top3 = this.builders.top(3);
        this.finish(tr("Tower of {height}", { height: this.height }), [tr("Best perfect streak {bestStreak}", { bestStreak: this.bestStreak }), ...top3.map((t, i) => `${i + 1}. ${t.name}: ${t.value} presents`)], this.height >= 10);
        return;
      }
      this.spawn();
      return;
    }
    let layer: Layer;
    if (Math.abs(off) <= PERFECT) {
      layer = { x: top.x, w: c.w, color: c.color, ribbon: c.ribbon, owner: c.owner, gold: c.gold };
      this.streak++;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      this.popup(top.x, this.topY + 0.9, this.streak > 1 ? tr("PERFECT x{streak}", { streak: this.streak }) : tr('PERFECT'), 'gold');
      this.sfx('perfect');
      this.emit({ type: 'burst', x: top.x, y: this.topY, kind: 'sparkle', color: '#ffd43b' });
      // Long streaks grow the present back a little (the classic reward).
      if (this.streak >= 3) layer.w = Math.min(START_W * 1.3, layer.w + 0.25);
    } else {
      const w = Math.min(c.w, overlap);
      const cx = off > 0 ? top.x + top.w / 2 - w / 2 : top.x - top.w / 2 + w / 2;
      layer = { x: cx, w, color: c.color, ribbon: c.ribbon, owner: c.owner, gold: c.gold };
      const cutW = c.w - w;
      const cutX = off > 0 ? cx + w / 2 + cutW / 2 : cx - w / 2 - cutW / 2;
      if (cutW > 0.02) this.falling.push({ id: this.fallId++, x: cutX, y: this.topY + LAYER_H / 2, w: cutW, vy: 0, vr: Math.sign(off) * 3, r: 0, color: c.color });
      this.streak = 0;
      this.sfx('build');
    }
    this.layers.push(layer);
    if (c.owner) {
      this.builders.add(c.owner, 1);
      this.feed(tr("{owner}'s present is on floor {height}", { owner: c.owner, height: this.height }));
    }
    const next = MILESTONES[this.milestone];
    if (next !== undefined && this.height >= next) {
      this.milestone++;
      this.emit({ type: 'banner', title: tr("{next} floors!", { next }), sub: tr('The tower keeps growing'), tone: 'gold' });
      this.emit({ type: 'burst', x: 0, y: this.topY, kind: 'fireworks', size: 5 });
      this.sfx('win');
    }
    this.spawn();
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    const c = input.controls;
    const want = c.kick || c.jump;
    if (want && !this.prevDrop) this.drop();
    this.prevDrop = want;

    const cur = this.cur;
    if (!cur.dropping) {
      cur.x += cur.dir * this.speed * dt;
      if (cur.x > 6) {
        cur.x = 6;
        cur.dir = -1;
      } else if (cur.x < -6) {
        cur.x = -6;
        cur.dir = 1;
      }
    } else {
      cur.vy -= 40 * dt;
      cur.y += cur.vy * dt;
      if (cur.y <= this.topY + LAYER_H / 2) {
        cur.y = this.topY + LAYER_H / 2;
        this.land();
      }
    }
    for (const f of this.falling) {
      f.vy -= 25 * dt;
      f.y += f.vy * dt;
      f.r += f.vr * dt;
    }
    this.falling = this.falling.filter((f) => f.y > this.topY - 30);
  }

  chat(user: string, text: string): boolean {
    const { cmd } = command(text);
    if (cmd !== 'present' && cmd !== 'drop') return false;
    const name = cleanName(user);
    if (this.running && this.cd.take(name, this.time) && this.queue.length < 30) {
      this.queue.push({ owner: name, bonus: 0, gold: false });
      this.popup(-6, this.topY + 3, tr("{name}'s present queued", { name }), 'info');
    }
    return true;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const t = r.tierIndex;
    if (t >= 4) {
      // Instant golden floors.
      for (let i = 0; i < 5; i++) {
        const top = this.layers.at(-1)!;
        this.layers.push({ x: top.x, w: top.w, color: '#fab005', ribbon: '#ffffff', owner: name, gold: true });
      }
      this.builders.add(name, 5);
      this.cur.y = this.topY + 2.2;
      this.emit({ type: 'banner', title: tr("{name}: +5 golden floors!", { name }), tone: 'gold' });
    } else {
      this.queue.unshift({ owner: name, bonus: [0.2, 0.6, 1, 1.4][t] ?? 0.2, gold: t >= 1 });
      if (t >= 2) this.glue += 3;
      if (t >= 3) this.lives++;
      this.emit({ type: 'banner', title: tr("{name}'s golden present", { name }), sub: t >= 3 ? tr('Super glue + extra life') : t >= 2 ? tr('Super glue: 3 perfect drops') : tr('Wider present next'), tone: 'gold' });
    }
    this.emit({ type: 'burst', x: 0, y: this.topY + 1, kind: t >= 2 ? 'fireworks' : 'sparkle', color: '#ffd43b', size: 3 + t });
    this.sfx('coin');
  }

  render(): RenderModel {
    const boxes: BoxModel[] = [];
    const from = Math.max(0, this.layers.length - 40);
    for (let i = from; i < this.layers.length; i++) {
      const l = this.layers[i]!;
      boxes.push({ id: `l${i}`, x: l.x, y: i * LAYER_H + LAYER_H / 2, w: l.w, h: LAYER_H * 0.96, d: 2.4, color: l.color, ribbon: i > 0 ? l.ribbon : undefined, glow: l.gold ? 0.35 : 0, label: l.owner && i >= this.layers.length - 6 ? l.owner : undefined, labelClass: 'is-racer' });
    }
    const c = this.cur;
    if (this.running)
      boxes.push({ id: `cur${this.layers.length}`, x: c.x, y: c.y, w: c.w, h: LAYER_H * 0.96, d: 2.4, color: c.color, ribbon: c.ribbon, glow: c.gold ? 0.5 : 0.15, label: c.owner ?? undefined, labelClass: 'is-racer' });
    for (const f of this.falling) boxes.push({ id: `f${f.id}`, x: f.x, y: f.y, w: f.w, h: LAYER_H * 0.96, d: 2.4, color: f.color, rz: f.r });
    const top = this.layers.at(-1)!;
    return {
      camera: { x: 0, y: this.topY + 1.5, dist: 15 },
      arena: { width: 30 },
      actors: [{ id: 'hero', x: top.x, y: this.topY, anim: this.lives > 0 ? 'idle' : 'hurt', facing: 1, weapon: 'umbrella', label: 'PIXPAKO', labelClass: 'is-hero', scale: 0.8 }],
      boxes,
      // Bunting follows the view up the tower and flutters harder on a perfect streak.
      scenery: { kind: 'bunting', energy: Math.min(1, this.streak / 5), anchorY: this.topY + 1.5 },
    };
  }

  hud(): HudModel {
    const next = MILESTONES[this.milestone];
    return {
      stats: [
        { label: tr('Floors'), value: String(this.height) },
        { label: tr('Lives'), value: '♥'.repeat(Math.max(0, this.lives)) || '-' },
        { label: tr('Streak'), value: String(this.streak) },
        { label: tr('Queue'), value: String(this.queue.length) },
      ],
      bars: next !== undefined ? [{ label: tr("Next milestone: {next} floors", { next }), value: this.height / next, color: 'linear-gradient(90deg,#f59f00,#ffe066)', right: `${this.height}/${next}` }] : [],
      board: { title: tr('Builders'), rows: this.builders.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      center: this.glue > 0 ? { title: tr("Super glue x{glue}", { glue: this.glue }) } : null,
      chatHint: tr('Chat: !present to put your named present in the queue'),
    };
  }
}
