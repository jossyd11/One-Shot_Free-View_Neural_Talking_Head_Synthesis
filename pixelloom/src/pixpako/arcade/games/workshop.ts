import type { GiftResult } from '../../../gifts/GiftEngine';
import { BaseGame, cleanName, command, Cooldowns, Scores } from '../base';
import type { ActorModel, ArcadeInput, BoxModel, HudModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

export type MachineId = 'elves' | 'belt' | 'press' | 'sleigh';

export const MACHINES: Readonly<Record<MachineId, { name: string; base: number; growth: number; x: number; color: string; desc: string }>> = Object.freeze({
  elves: { name: tr('Elves'), base: 15, growth: 1.15, x: -6, color: '#2f9e44', desc: tr('+0.5 toys/s each') },
  belt: { name: tr('Conveyor'), base: 100, growth: 1.6, x: -2, color: '#1971c2', desc: tr('x1.25 production per level') },
  press: { name: tr('Toy press'), base: 400, growth: 1.8, x: 2, color: '#e8590c', desc: tr('+3 toys per hammer hit per level') },
  sleigh: { name: tr('Sleigh'), base: 2500, growth: 2.2, x: 6, color: '#c92a2a', desc: tr('x2 everything per level') },
});
const ORDER: MachineId[] = ['elves', 'belt', 'press', 'sleigh'];
const SEASON_GOAL = 25_000;
const MILESTONES = [100, 1_000, 5_000, 10_000, 25_000, 100_000, 1_000_000];
const SAVE_KEY = 'pixpako.workshop.v1';

export interface WorkshopSave {
  toys: number;
  season: number;
  seasonToys: number;
  levels: Record<MachineId, number>;
  workers: { name: string; value: number }[];
}

const fresh = (): WorkshopSave => ({ toys: 0, season: 1, seasonToys: 0, levels: { elves: 0, belt: 0, press: 0, sleigh: 0 }, workers: [] });

/** Reads a save, keeping only sane values. */
export function parseWorkshop(raw: unknown): WorkshopSave {
  const s = fresh();
  const r = raw as Partial<WorkshopSave> | null;
  if (!r || typeof r !== 'object') return s;
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (ok(r.toys)) s.toys = Math.min(1e12, r.toys);
  if (ok(r.season)) s.season = Math.max(1, Math.floor(r.season));
  if (ok(r.seasonToys)) s.seasonToys = Math.min(1e12, r.seasonToys);
  for (const m of ORDER) {
    const v = r.levels?.[m];
    if (ok(v)) s.levels[m] = Math.min(500, Math.floor(v));
  }
  if (Array.isArray(r.workers)) s.workers = r.workers.filter((w) => w && typeof w.name === 'string' && ok(w.value)).slice(0, 500).map((w) => ({ name: w.name.slice(0, 20), value: w.value }));
  return s;
}

/**
 * Pako's Workshop: a toy factory that keeps going between streams (saved in this browser).
 * Chat works (!work) and votes on what to buy (!vote elves / belt / press / sleigh); the streamer
 * hammers (kick) and buys upgrades by walking to a machine and jumping. Gifts start rushes and hire
 * elves for everyone. Each season has a toy goal; top workers earn titles.
 */
export class WorkshopGame extends BaseGame {
  readonly info = {
    id: 'workshop',
    title: tr("Pako's Workshop"),
    genre: tr('Idle builder (saved)'),
    icon: '🏭',
    art: 'linear-gradient(135deg,#2b8a3e,#69db7c 50%,#fff3bf)',
    pitch: tr('Build the toy factory together. Progress carries over between streams.'),
    chat: tr('!work to build toys, !vote elves / belt / press / sleigh'),
    gifts: tr('Rushes (x2 to x5) and elves for everyone'),
    controls: tr('Kick to hammer · walk to a machine and jump to buy it'),
    weapons: false,
  };

  save: WorkshopSave;
  rush = 0;
  rushMult = 1;
  votes: Record<MachineId, number> = { elves: 0, belt: 0, press: 0, sleigh: 0 };
  heroX = 0;
  readonly workers = new Scores();
  private readonly cd = new Cooldowns(2);
  private readonly voted = new Set<string>();
  private saveT = 0;
  private hammerT = 0;
  private milestone = 0;
  private prev = { kick: false, jump: false };
  private toyBoxes: { id: number; x: number }[] = [];
  private boxId = 0;
  private spawnAcc = 0;

  constructor(
    private readonly storage: Storage | null = safeStorage(),
    seed?: number,
  ) {
    super(seed);
    let raw: unknown = null;
    try {
      raw = JSON.parse(storage?.getItem(SAVE_KEY) ?? 'null');
    } catch {
      /* corrupt: fresh */
    }
    this.save = parseWorkshop(raw);
    for (const w of this.save.workers) this.workers.add(w.name, w.value);
    this.milestone = MILESTONES.findIndex((m) => this.save.toys < m);
    if (this.milestone < 0) this.milestone = MILESTONES.length;
    this.restart();
  }

  restart(): void {
    this.time = 0;
    this.running = true;
    this.emit({ type: 'banner', title: tr("Pako's Workshop · season {season}", { season: this.save.season }), sub: tr('Chat: !work to make toys'), tone: 'info' });
  }

  cost(m: MachineId): number {
    const d = MACHINES[m];
    return Math.round(d.base * d.growth ** this.save.levels[m]);
  }

  /** Toys per second from machines (before rushes). */
  get rate(): number {
    const L = this.save.levels;
    return L.elves * 0.5 * 1.25 ** L.belt * 2 ** L.sleigh;
  }

  get hitValue(): number {
    return (1 + this.save.levels.press * 3) * 2 ** this.save.levels.sleigh;
  }

  private addToys(n: number): void {
    const v = n * (this.rush > 0 ? this.rushMult : 1);
    this.save.toys += v;
    this.save.seasonToys += v;
    const next = MILESTONES[this.milestone];
    if (next !== undefined && this.save.toys >= next) {
      this.milestone++;
      this.emit({ type: 'banner', title: tr("{v} toys!", { v: next.toLocaleString('en-US') }), sub: tr('The workshop is booming'), tone: 'gold' });
      this.emit({ type: 'burst', x: 0, y: 4, kind: 'fireworks', size: 5 });
      this.sfx('win');
    }
    if (this.save.seasonToys >= SEASON_GOAL) {
      this.save.seasonToys = 0;
      this.save.season++;
      const top = this.workers.top(3);
      this.emit({ type: 'banner', title: tr("Season {v} complete!", { v: this.save.season - 1 }), sub: top[0] ? tr("Head Elf: {v}", { v: top[0].name }) : tr('Every toy delivered'), tone: 'gold' });
      this.emit({ type: 'burst', x: 0, y: 4, kind: 'fireworks', size: 8 });
    }
  }

  buy(m: MachineId, by = 'PIXPAKO'): boolean {
    const c = this.cost(m);
    if (this.save.toys < c) return false;
    this.save.toys -= c;
    this.save.levels[m]++;
    this.votes[m] = 0;
    this.voted.clear();
    this.popup(MACHINES[m].x, 3.2, `${MACHINES[m].name} ${this.save.levels[m]}`, 'gold');
    this.emit({ type: 'burst', x: MACHINES[m].x, y: 1.5, kind: 'sparkle', color: MACHINES[m].color });
    this.sfx('build');
    this.feed(tr("{by} bought {v} (level {v2})", { by, v: MACHINES[m].name, v2: this.save.levels[m] }));
    this.persist();
    return true;
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    const c = input.controls;
    this.heroX = Math.max(-7.5, Math.min(7.5, this.heroX + c.move * (c.run ? 7 : 4.5) * dt));
    if (this.hammerT > 0) this.hammerT -= dt;
    if (c.kick && !this.prev.kick) {
      this.addToys(this.hitValue);
      this.workers.add('PIXPAKO', this.hitValue);
      this.hammerT = 0.3;
      this.popup(this.heroX, 2.4, `+${fmt(this.hitValue)}`, 'good');
      this.sfx('pop');
    }
    if (c.jump && !this.prev.jump) {
      const near = ORDER.find((m) => Math.abs(MACHINES[m].x - this.heroX) < 1.4);
      if (near && !this.buy(near)) this.popup(MACHINES[near].x, 3, tr("Needs {v} toys", { v: fmt(this.cost(near)) }), 'bad');
    }
    this.prev = { kick: c.kick, jump: c.jump };
    if (this.rush > 0) this.rush -= dt;
    this.addToys(this.rate * dt);
    // Toy boxes riding the conveyor (more production, more boxes).
    this.spawnAcc += dt * Math.min(4, 0.4 + this.rate / 5);
    while (this.spawnAcc >= 1) {
      this.spawnAcc--;
      this.toyBoxes.push({ id: this.boxId++, x: -9 });
    }
    for (const b of this.toyBoxes) b.x += dt * (2 + this.save.levels.belt * 0.3);
    this.toyBoxes = this.toyBoxes.filter((b) => b.x < 9);
    this.saveT += dt;
    if (this.saveT > 5) this.persist();
  }

  persist(): void {
    this.saveT = 0;
    this.save.workers = this.workers.top(200).filter((w) => w.name !== 'PIXPAKO');
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.save));
    } catch {
      /* quota */
    }
  }

  chat(user: string, text: string): boolean {
    const { cmd, args } = command(text);
    const name = cleanName(user);
    if (cmd === 'work' || cmd === 'build' || cmd === 'hammer') {
      if (this.running && this.cd.take(name, this.time)) {
        const v = Math.max(1, Math.round(this.hitValue / 2));
        this.addToys(v);
        this.workers.add(name, v);
      }
      return true;
    }
    if (cmd === 'vote') {
      const m = ORDER.find((x) => x === args[0] || MACHINES[x].name.toLowerCase().startsWith(args[0] ?? '-'));
      if (m && !this.voted.has(name.toLowerCase())) {
        this.voted.add(name.toLowerCase());
        this.votes[m]++;
      }
      return true;
    }
    return false;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const t = r.tierIndex;
    const mult = [1, 2, 2, 3, 5][Math.min(4, t)]!;
    const secs = [0, 60, 90, 120, 180][Math.min(4, t)]!;
    const elves = [0, 0, 1, 1, 3][Math.min(4, t)]!;
    this.addToys(10 * (t + 1) * this.hitValue);
    if (secs) {
      this.rushMult = Math.max(this.rush > 0 ? this.rushMult : 1, mult);
      this.rush = Math.max(this.rush, secs);
    }
    if (elves) this.save.levels.elves += elves;
    this.workers.add(name, 50 * (t + 1));
    this.emit({ type: 'banner', title: t >= 4 ? tr("Santa's visit from {name}!", { name }) : tr("{name} sent a rush!", { name }), sub: [secs ? tr("x{mult} for {secs}s", { mult, secs }) : tr('Bonus toys'), elves ? tr("+{elves} elf", { elves }) : ''].filter(Boolean).join(' · '), tone: 'gold' });
    this.emit({ type: 'burst', x: 0, y: 3, kind: t >= 2 ? 'fireworks' : 'sparkle', color: '#69db7c', size: 3 + t });
    this.sfx('coin');
    this.persist();
  }

  render(): RenderModel {
    const boxes: BoxModel[] = ORDER.map((m) => {
      const d = MACHINES[m];
      const lvl = this.save.levels[m];
      const afford = this.save.toys >= this.cost(m);
      return {
        id: m,
        x: d.x,
        y: 0.9 + Math.min(lvl, 10) * 0.05,
        w: 2.2,
        h: 1.8 + Math.min(lvl, 10) * 0.1,
        d: 2,
        color: d.color,
        glow: afford ? 0.6 + Math.sin(this.time * 4) * 0.2 : 0.1,
        label: `${d.name} ${lvl} · ${fmt(this.cost(m))}`,
        labelClass: 'pp-note',
      };
    });
    for (const b of this.toyBoxes) boxes.push({ id: `toy${b.id}`, x: b.x, y: 2.3, z: -1.4, w: 0.45, h: 0.45, d: 0.45, color: ['#e03131', '#1971c2', '#f08c00', '#9c36b5'][b.id % 4]!, ribbon: '#ffd43b' });
    boxes.push({ id: 'belt-strip', x: 0, y: 1.95, z: -1.4, w: 18, h: 0.2, d: 0.9, color: '#343a40' });
    const actors: ActorModel[] = [
      { id: 'hero', x: this.heroX, y: 0, anim: this.hammerT > 0 ? 'kick' : this.rush > 0 ? 'dance' : 'idle', facing: 1, weapon: 'hammer', label: 'PIXPAKO', labelClass: 'is-hero' },
    ];
    const shown = Math.min(6, this.save.levels.elves);
    for (let i = 0; i < shown; i++) actors.push({ id: `elf${i}`, x: -6.2 + i * 0.7, y: 0, z: 1.9, anim: this.rush > 0 ? 'dance' : 'idle', facing: 1, tint: '#69db7c', scale: 0.55 });
    return { camera: { x: 0, y: 2.6, dist: 17 }, arena: { width: 24 }, actors, boxes, scenery: { kind: 'lanterns', energy: this.rush > 0 ? 1 : 0 } };
  }

  hud(): HudModel {
    const voteRows = ORDER.filter((m) => this.votes[m] > 0)
      .sort((a, b) => this.votes[b] - this.votes[a])
      .map((m) => ({ name: tr("Vote: {v}", { v: MACHINES[m].name }), value: String(this.votes[m]), highlight: true }));
    return {
      stats: [
        { label: tr('Toys'), value: fmt(this.save.toys) },
        { label: tr('Per second'), value: fmt(this.rate * (this.rush > 0 ? this.rushMult : 1)) },
        { label: tr('Hammer'), value: `+${fmt(this.hitValue)}` },
        { label: tr('Season'), value: String(this.save.season) },
      ],
      bars: [
        { label: tr("Season {season} goal", { season: this.save.season }), value: this.save.seasonToys / SEASON_GOAL, color: 'linear-gradient(90deg,#2b8a3e,#ffe066)', right: `${fmt(this.save.seasonToys)} / ${fmt(SEASON_GOAL)}` },
        ...(this.rush > 0 ? [{ label: tr("RUSH x{rushMult}", { rushMult: this.rushMult }), value: Math.min(1, this.rush / 180), color: 'linear-gradient(90deg,#ffd43b,#ff922b)', right: `${Math.ceil(this.rush)}s` }] : []),
      ],
      board: { title: tr('Head elves (all time)'), rows: [...voteRows.slice(0, 2), ...this.workers.top(5 - Math.min(2, voteRows.length)).map((t) => ({ name: t.name, value: fmt(t.value) }))] },
      chatHint: tr('Chat: !work to make toys · !vote elves / belt / press / sleigh'),
    };
  }
}

/** 12,345 -> "12.3k" */
export function fmt(n: number): string {
  if (n < 1000) return n < 10 && n % 1 ? n.toFixed(1) : String(Math.floor(n));
  const units = ['k', 'M', 'B', 'T'];
  let u = -1;
  let v = n;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  return `${v >= 100 ? Math.floor(v) : v.toFixed(1)}${units[u]}`;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
