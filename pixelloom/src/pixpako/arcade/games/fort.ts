import type { GiftResult } from '../../../gifts/GiftEngine';
import type { MonsterKind } from '../../core/types';
import { BaseGame, cleanName, command, Cooldowns, Scores } from '../base';
import type { ArcadeInput, BallModel, BoxModel, HudModel, RenderModel, SpriteModel } from '../types';
import { tr } from '../../../i18n';

export const COLS = 12;
export const ROWS = 7;
const LETTERS = 'ABCDEFGHIJKL';
/** The monsters' road, as grid cells (col, row), left to right. */
export const PATH: readonly [number, number][] = [
  [0, 1], [1, 1], [2, 1], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [4, 5], [5, 5], [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [7, 1], [8, 1], [9, 1], [9, 2], [9, 3], [9, 4], [10, 4], [11, 4],
];
const PATH_SET = new Set(PATH.map(([c, r]) => `${c},${r}`));

export type TowerKind = 'snow' | 'ice' | 'cannon';
export const TOWERS: Readonly<Record<TowerKind, { cost: number; range: number; rate: number; dmg: number; color: string; label: string }>> = Object.freeze({
  snow: { cost: 50, range: 2.6, rate: 1.1, dmg: 6, color: '#e7f5ff', label: tr('Snow') },
  ice: { cost: 60, range: 2.2, rate: 0.9, dmg: 2, color: '#74c0fc', label: tr('Ice') },
  cannon: { cost: 90, range: 2.9, rate: 0.45, dmg: 12, color: '#fa5252', label: tr('Cannon') },
});

interface Tower {
  col: number;
  row: number;
  kind: TowerKind;
  level: number;
  cd: number;
  owner: string;
}

interface Enemy {
  id: number;
  kind: MonsterKind;
  /** Distance along the path, in cells. */
  d: number;
  hp: number;
  max: number;
  slow: number;
  frozen: number;
  downFor: number;
  boss: boolean;
}

interface Shot {
  id: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  target: number;
  dmg: number;
  splash: boolean;
  slow: boolean;
  owner: string;
  t: number;
}

/** "c3" -> { col: 2, row: 2 } */
export function parseCell(s: string): { col: number; row: number } | null {
  const m = /^([a-l])([1-7])$/i.exec(s.trim());
  return m ? { col: LETTERS.indexOf(m[1]!.toUpperCase()), row: Number(m[2]) - 1 } : null;
}

const cellName = (col: number, row: number): string => `${LETTERS[col]}${row + 1}`;
const cx = (col: number): number => col - (COLS - 1) / 2;
const cz = (row: number): number => row - (ROWS - 1) / 2;

/** World position after `d` cells along the path. */
function along(d: number): { x: number; z: number } {
  const i = Math.max(0, Math.min(PATH.length - 1, Math.floor(d)));
  const j = Math.min(PATH.length - 1, i + 1);
  const t = Math.max(0, Math.min(1, d - i));
  const [c1, r1] = PATH[i]!;
  const [c2, r2] = PATH[j]!;
  return { x: cx(c1 + (c2 - c1) * t), z: cz(r1 + (r2 - r1) * t) };
}

/**
 * Fort Frost: tower defence. Monsters march along the road to the fort; chat builds and upgrades
 * towers from a shared gold bank (!build c3 snow, !upgrade c3), PIXPAKO patrols with his blaster.
 * Gifts add gold, call in snow airstrikes, freeze every monster or trigger an avalanche.
 */
export class FortGame extends BaseGame {
  readonly info = {
    id: 'fort',
    title: tr('Fort Frost'),
    genre: tr('Tower defence'),
    icon: '🏰',
    art: 'linear-gradient(135deg,#343a40,#74c0fc 55%,#e7f5ff)',
    pitch: tr('Chat builds the towers. PIXPAKO holds the line.'),
    chat: tr('!build c3 snow / ice / cannon, !upgrade c3'),
    gifts: tr('Gold, snow airstrikes, freeze, avalanche'),
    controls: tr('Move (left / right, jump = up, crouch = down) · kick fires the blaster'),
    weapons: true,
  };

  gold = 150;
  fortHp = 20;
  wave = 0;
  towers: Tower[] = [];
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  hero = { x: cx(1), z: cz(3), angle: 0, fire: 0 };
  readonly builders = new Scores();
  private readonly cd = new Cooldowns(6);
  private nextId = 0;
  private waveT = 6;
  private toSpawn: { kind: MonsterKind; boss: boolean }[] = [];
  private spawnT = 0;
  private prevKick = false;
  private kills = 0;

  constructor(seed?: number) {
    super(seed);
    this.restart();
  }

  restart(): void {
    this.gold = 150;
    this.fortHp = 20;
    this.wave = this.kills = 0;
    this.towers = [];
    this.enemies = [];
    this.shots = [];
    this.toSpawn = [];
    this.waveT = 8;
    this.builders.clear();
    this.time = 0;
    this.running = true;
    this.emit({ type: 'banner', title: tr('Fort Frost'), sub: tr('Chat: !build c3 snow'), tone: 'info' });
  }

  canBuild(col: number, row: number): boolean {
    return col >= 0 && col < COLS && row >= 0 && row < ROWS && !PATH_SET.has(`${col},${row}`) && !this.towers.some((t) => t.col === col && t.row === row);
  }

  build(col: number, row: number, kind: TowerKind, owner: string): 'ok' | 'blocked' | 'gold' {
    if (!this.canBuild(col, row)) return 'blocked';
    const cost = TOWERS[kind].cost;
    if (this.gold < cost) return 'gold';
    this.gold -= cost;
    this.towers.push({ col, row, kind, level: 1, cd: 0, owner });
    this.builders.add(owner, 1);
    this.popup(cx(col), 1.5, `${TOWERS[kind].label} by ${owner}`, 'good', cz(row));
    this.emit({ type: 'burst', x: cx(col), y: 0.8, z: cz(row), kind: 'sparkle', color: TOWERS[kind].color });
    this.sfx('build');
    return 'ok';
  }

  upgrade(col: number, row: number, owner: string): boolean {
    const t = this.towers.find((x) => x.col === col && x.row === row);
    if (!t || t.level >= 3) return false;
    const cost = Math.round(TOWERS[t.kind].cost * 0.7 * t.level);
    if (this.gold < cost) return false;
    this.gold -= cost;
    t.level++;
    this.builders.add(owner, 1);
    this.popup(cx(col), 1.8, tr("Level {level}!", { level: t.level }), 'gold', cz(row));
    this.sfx('build');
    return true;
  }

  private startWave(): void {
    this.wave++;
    const n = 6 + this.wave * 2;
    const kinds: MonsterKind[] = this.wave < 3 ? ['goblin', 'mushroom'] : ['goblin', 'mushroom', 'skeleton', 'eye'];
    for (let i = 0; i < n; i++) this.toSpawn.push({ kind: kinds[Math.floor(this.rand() * kinds.length)]!, boss: false });
    if (this.wave % 5 === 0) this.toSpawn.push({ kind: 'skeleton', boss: true });
    this.emit({ type: 'banner', title: tr("Wave {wave}", { wave: this.wave }), sub: this.wave % 5 === 0 ? tr('A boss is coming!') : `${n} monsters`, tone: 'info' });
    this.sfx('boss');
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    const c = input.controls;
    // PIXPAKO patrols the field (top-down).
    const mx = c.move;
    const mz = c.crouch ? 1 : c.jump ? -1 : 0;
    const sp = c.run ? 6 : 4;
    if (mx || mz) {
      this.hero.x = Math.max(cx(0), Math.min(cx(COLS - 1), this.hero.x + mx * sp * dt));
      this.hero.z = Math.max(cz(0), Math.min(cz(ROWS - 1), this.hero.z + mz * sp * dt));
      this.hero.angle = Math.atan2(mx, mz);
    }
    this.hero.fire -= dt;
    if (c.kick && !this.prevKick && this.hero.fire <= 0) {
      // The blaster auto-aims at the nearest monster in front.
      const target = this.nearest(this.hero.x, this.hero.z, 5);
      if (target) {
        const p = along(target.d);
        this.shots.push({ id: this.nextId++, x: this.hero.x, z: this.hero.z, tx: p.x, tz: p.z, target: target.id, dmg: 5, splash: false, slow: false, owner: 'PIXPAKO', t: 0 });
        this.hero.angle = Math.atan2(p.x - this.hero.x, p.z - this.hero.z);
        this.hero.fire = 0.25;
        this.sfx('shoot');
      }
    }
    this.prevKick = c.kick;

    // Waves.
    if (!this.enemies.some((e) => e.hp > 0) && !this.toSpawn.length) {
      this.waveT -= dt;
      if (this.waveT <= 0) {
        this.startWave();
        this.waveT = 6;
      }
    }
    this.spawnT -= dt;
    if (this.toSpawn.length && this.spawnT <= 0) {
      const s = this.toSpawn.shift()!;
      const hp = Math.round((s.kind === 'skeleton' ? 30 : s.kind === 'mushroom' ? 22 : 16) * 1.15 ** this.wave * (s.boss ? 8 : 1));
      this.enemies.push({ id: this.nextId++, kind: s.kind, d: 0, hp, max: hp, slow: 0, frozen: 0, downFor: 0, boss: s.boss });
      this.spawnT = 0.8;
    }

    for (const e of this.enemies) {
      if (e.hp <= 0) {
        e.downFor += dt;
        continue;
      }
      if (e.frozen > 0) {
        e.frozen -= dt;
        continue;
      }
      if (e.slow > 0) e.slow -= dt;
      const speed = (e.kind === 'goblin' ? 1.6 : e.kind === 'eye' ? 1.4 : 1) * (e.slow > 0 ? 0.5 : 1) * (e.boss ? 0.6 : 1);
      e.d += speed * dt;
      if (e.d >= PATH.length - 1) {
        e.hp = 0;
        e.downFor = 9;
        this.fortHp -= e.boss ? 5 : 1;
        this.shake(0.3);
        this.sfx('die');
        this.emit({ type: 'flash', color: 'rgba(255,60,60,0.2)', ms: 150 });
      }
    }

    for (const t of this.towers) {
      t.cd -= dt;
      if (t.cd > 0) continue;
      const def = TOWERS[t.kind];
      const target = this.nearest(cx(t.col), cz(t.row), def.range + t.level * 0.2);
      if (!target) continue;
      t.cd = 1 / (def.rate * (1 + (t.level - 1) * 0.3));
      const p = along(target.d);
      this.shots.push({ id: this.nextId++, x: cx(t.col), z: cz(t.row), tx: p.x, tz: p.z, target: target.id, dmg: def.dmg * t.level, splash: t.kind === 'cannon', slow: t.kind === 'ice', owner: t.owner, t: 0 });
    }

    for (const s of this.shots) {
      const tgt = this.enemies.find((e) => e.id === s.target && e.hp > 0);
      if (tgt) {
        const p = along(tgt.d);
        s.tx = p.x;
        s.tz = p.z;
      }
      s.t += dt * 4;
      if (s.t >= 1) this.impact(s);
    }
    this.shots = this.shots.filter((s) => s.t < 1);
    this.enemies = this.enemies.filter((e) => e.hp > 0 || e.downFor < 1.2);

    if (this.fortHp <= 0) {
      this.fortHp = 0;
      const top = this.builders.top(3);
      this.finish(tr("The fort fell on wave {wave}", { wave: this.wave }), [tr("{kills} monsters stopped", { kills: this.kills }), ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value} builds`)], this.wave >= 6);
    }
  }

  private nearest(x: number, z: number, range: number): Enemy | null {
    // The monster furthest along the road (closest to the fort) within range.
    let best: Enemy | null = null;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const p = along(e.d);
      if (Math.hypot(p.x - x, p.z - z) <= range && (!best || e.d > best.d)) best = e;
    }
    return best;
  }

  private impact(s: Shot): void {
    const hit = (e: Enemy, dmg: number): void => {
      e.hp -= dmg;
      if (s.slow) e.slow = 1.5;
      if (e.hp <= 0) {
        this.kills++;
        const g = e.boss ? 60 : 6;
        this.gold += g;
        this.popup(along(e.d).x, 1.2, `+${g}g`, 'gold', along(e.d).z);
        this.sfx('coin');
      }
    };
    if (s.splash) {
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        const p = along(e.d);
        if (Math.hypot(p.x - s.tx, p.z - s.tz) < 1.1) hit(e, s.dmg);
      }
      this.emit({ type: 'burst', x: s.tx, y: 0.4, z: s.tz, kind: 'puff', size: 10 });
    } else {
      const e = this.enemies.find((x) => x.id === s.target && x.hp > 0);
      if (e) hit(e, s.dmg);
    }
  }

  chat(user: string, text: string): boolean {
    const { cmd, args } = command(text);
    const name = cleanName(user);
    if (cmd === 'build' || cmd === 'tower') {
      // Accept "!build c3 snow" and "!build snow c3".
      const cell = parseCell(args[0] ?? '') ?? parseCell(args[1] ?? '');
      const kind = (['snow', 'ice', 'cannon'] as TowerKind[]).find((k) => args.includes(k)) ?? 'snow';
      if (!cell) return true;
      if (!this.running || !this.cd.take(name, this.time)) return true;
      const r = this.build(cell.col, cell.row, kind, name);
      if (r === 'gold') this.popup(cx(cell.col), 1.5, tr("Need {v}g", { v: TOWERS[kind].cost }), 'bad', cz(cell.row));
      else if (r === 'blocked') this.popup(cx(cell.col), 1.5, tr("{v} is taken", { v: cellName(cell.col, cell.row) }), 'bad', cz(cell.row));
      return true;
    }
    if (cmd === 'upgrade') {
      const cell = parseCell(args[0] ?? '');
      if (cell && this.running && this.cd.take(name, this.time)) this.upgrade(cell.col, cell.row, name);
      return true;
    }
    return false;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const t = r.tierIndex;
    const gold = [20, 80, 150, 250, 500][Math.min(4, t)]!;
    this.gold += gold;
    this.builders.add(name, 2);
    if (t >= 2) {
      for (const e of this.enemies) if (e.hp > 0) {
        e.hp -= t >= 4 ? e.hp : 40;
        if (e.hp <= 0) this.kills++;
        const p = along(e.d);
        this.emit({ type: 'burst', x: p.x, y: 0.5, z: p.z, kind: 'puff', size: 12 });
      }
      this.shake(0.4);
    }
    if (t >= 3) for (const e of this.enemies) e.frozen = 6;
    this.emit({ type: 'banner', title: t >= 4 ? tr("{name}: AVALANCHE!", { name }) : t >= 2 ? tr("{name}: snow airstrike!", { name }) : tr("{name} sent gold", { name }), sub: tr("+{gold} gold", { gold }), tone: 'gold' });
    this.sfx('coin');
  }

  render(): RenderModel {
    const boxes: BoxModel[] = [];
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const path = PATH_SET.has(`${c},${r}`);
        boxes.push({ id: `g${c},${r}`, x: cx(c), y: 0.02, z: cz(r), w: 0.96, h: 0.04, d: 0.96, color: path ? '#a5d8ff' : (c + r) % 2 ? '#f1f3f5' : '#e9ecef', glow: path ? 0.15 : 0, flat: true });
      }
    for (let c = 0; c < COLS; c++) boxes.push({ id: `col${c}`, x: cx(c), y: 0.05, z: cz(-1) + 0.3, w: 0.5, h: 0.05, d: 0.5, color: '#adb5bd', opacity: 0, flat: true, label: LETTERS[c], labelClass: 'pp-coord' });
    for (let r = 0; r < ROWS; r++) boxes.push({ id: `row${r}`, x: cx(-1) + 0.3, y: 0.05, z: cz(r), w: 0.5, h: 0.05, d: 0.5, color: '#adb5bd', opacity: 0, flat: true, label: String(r + 1), labelClass: 'pp-coord' });
    for (const t of this.towers) {
      const def = TOWERS[t.kind];
      boxes.push({ id: `t${t.col},${t.row}`, x: cx(t.col), y: 0.35 + t.level * 0.15, z: cz(t.row), w: 0.7, h: 0.7 + t.level * 0.3, d: 0.7, color: def.color, glow: t.cd > 0.6 / def.rate ? 0.6 : 0.15, label: t.level > 1 ? `${def.label} ${t.level}` : undefined, labelClass: 'pp-coord' });
    }
    const end = PATH.at(-1)!;
    boxes.push({ id: 'fort', x: cx(end[0]) + 0.9, y: 0.9, z: cz(end[1]), w: 1, h: 1.8, d: 1.6, color: '#868e96', glow: this.fortHp < 6 ? 0.6 : 0.1, label: tr("Fort {fortHp}♥", { fortHp: this.fortHp }) });
    const sprites: SpriteModel[] = this.enemies.map((e) => {
      const p = along(e.d);
      return { id: `e${e.id}`, kind: e.kind, x: p.x, y: e.kind === 'eye' ? 0.5 : 0, z: p.z, dir: 1, alive: e.hp > 0, downFor: e.downFor, scale: e.boss ? 0.8 : 0.45, flash: e.frozen > 0 ? 1 : 0, label: e.boss ? tr("BOSS {v}%", { v: Math.max(0, Math.round((e.hp / e.max) * 100)) }) : undefined };
    });
    const balls: BallModel[] = this.shots.map((s) => ({ id: `s${s.id}`, x: s.x + (s.tx - s.x) * s.t, y: 0.6 + Math.sin(s.t * Math.PI) * (s.splash ? 1.2 : 0.3), z: s.z + (s.tz - s.z) * s.t, r: s.splash ? 0.16 : 0.1, color: s.slow ? '#74c0fc' : s.splash ? '#343a40' : '#ffffff' }));
    return {
      camera: { x: 0, y: 0, z: 0.2, dist: 16.5, style: 'top' },
      arena: { width: COLS + 6, depth: ROWS + 6 },
      actors: [{ id: 'hero', x: this.hero.x, y: 0, z: this.hero.z, anim: this.hero.fire > 0 ? 'kick' : 'idle', facing: 1, angle: this.hero.angle, weapon: 'blaster', scale: 0.55, label: 'PIXPAKO', labelClass: 'is-hero' }],
      boxes,
      sprites,
      balls,
      // Frost crystals at the corners glow brighter as the fort weakens.
      scenery: { kind: 'crystals', energy: 1 - this.fortHp / 20 },
    };
  }

  hud(): HudModel {
    return {
      stats: [
        { label: tr('Wave'), value: String(this.wave) },
        { label: tr('Gold'), value: `${this.gold}g` },
        { label: tr('Fort'), value: `${this.fortHp}♥` },
        { label: tr('Towers'), value: String(this.towers.length) },
      ],
      bars: [{ label: tr('Fort'), value: this.fortHp / 20, color: 'linear-gradient(90deg,#fa5252,#74c0fc)', right: `${this.fortHp}/20` }],
      board: { title: tr('Builders'), rows: this.builders.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      center: this.wave === 0 ? { title: tr('Build towers before the first wave!'), sub: tr('snow 50g · ice 60g (slows) · cannon 90g (splash)') } : null,
      chatHint: tr('Chat: !build c3 snow / ice / cannon · !upgrade c3'),
    };
  }
}
