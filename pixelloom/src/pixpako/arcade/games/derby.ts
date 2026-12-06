import type { GiftResult } from '../../../gifts/GiftEngine';
import { BaseGame, cleanName, command, Cooldowns, Scores, TINTS } from '../base';
import type { ActorModel, ArcadeInput, BoxModel, HudModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

export const TRACK = 140;
const LOBBY = 15;
const MAX_RACERS = 16;
const BASE_SPEED = 7.5;
/** No boost, free or paid, pushes a sled past this. */
export const MAX_SPEED = 11;
const LANES = [-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4];

interface Sled {
  name: string;
  x: number;
  lane: number;
  speed: number;
  boost: number;
  stun: number;
  jumpT: number;
  color: string;
  gold: boolean;
  place: number;
  finishT: number;
  hero: boolean;
}

interface Obstacle {
  id: number;
  x: number;
  lane: number;
  kind: 'log' | 'rock';
}

/**
 * Sled Derby: viewers !join as sleds and race downhill past logs and rocks. Sleds steer
 * themselves; !boost (free) and gifts give a short boost, all capped at MAX_SPEED so money
 * never buys the win (luck and timing matter more). The streamer races PIXPAKO's own sled and
 * jumps obstacles. Wins add up across rounds.
 */
export class DerbyGame extends BaseGame {
  readonly info = {
    id: 'derby',
    title: tr('Sled Derby'),
    genre: tr('Racing'),
    icon: '🛷',
    art: 'linear-gradient(135deg,#0b7285,#3bc9db 55%,#e3fafc)',
    pitch: tr('Viewers race sleds down the mountain against PIXPAKO.'),
    chat: tr('!join to race, !boost for a short boost'),
    gifts: tr('Golden sled + a capped boost (no bought wins)'),
    controls: tr('Hold right to push, jump over logs and rocks'),
    weapons: false,
  };

  phase: 'lobby' | 'countdown' | 'race' | 'done' = 'lobby';
  phaseT = 0;
  sleds: Sled[] = [];
  obstacles: Obstacle[] = [];
  readonly wins = new Scores();
  round = 0;
  private readonly cd = new Cooldowns(7);
  private place = 0;
  private obstacleId = 0;
  private prevJump = false;

  constructor(seed?: number) {
    super(seed);
    this.restart();
  }

  restart(): void {
    this.round++;
    const keep = this.sleds.filter((s) => !s.hero).map((s) => s.name);
    this.sleds = [];
    this.addSled('PIXPAKO', true);
    for (const n of keep) this.addSled(n, false);
    this.obstacles = [];
    for (let x = 18; x < TRACK - 8; x += 7 + this.rand() * 8) {
      this.obstacles.push({ id: this.obstacleId++, x, lane: Math.floor(this.rand() * LANES.length), kind: this.rand() < 0.5 ? 'log' : 'rock' });
    }
    this.phase = 'lobby';
    this.phaseT = 0;
    this.place = 0;
    this.time = 0;
    this.running = true;
    this.emit({ type: 'banner', title: tr("Sled Derby · round {round}", { round: this.round }), sub: tr('Chat: !join to race'), tone: 'info' });
  }

  private addSled(name: string, hero: boolean): Sled | null {
    if (this.sleds.some((s) => s.name.toLowerCase() === name.toLowerCase())) return null;
    if (!hero && this.sleds.length > MAX_RACERS) return null;
    const i = this.sleds.length;
    const s: Sled = {
      name,
      x: 0,
      lane: i % LANES.length,
      speed: 0,
      boost: 0,
      stun: 0,
      jumpT: 0,
      color: hero ? '#ffffff' : TINTS[i % TINTS.length]!,
      gold: false,
      place: 0,
      finishT: 0,
      hero,
    };
    this.sleds.push(s);
    return s;
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    this.phaseT += dt;
    const c = input.controls;
    if (this.phase === 'lobby') {
      if (this.phaseT >= LOBBY) this.go('countdown');
      return;
    }
    if (this.phase === 'countdown') {
      const before = Math.ceil(3 - (this.phaseT - dt));
      const now = Math.ceil(3 - this.phaseT);
      if (now !== before && now > 0) this.sfx('tick');
      if (this.phaseT >= 3) {
        this.go('race');
        this.sfx('whoosh');
      }
      return;
    }
    if (this.phase === 'done') return;

    for (const s of this.sleds) {
      if (s.finishT) continue;
      if (s.stun > 0) s.stun -= dt;
      if (s.boost > 0) s.boost -= dt;
      if (s.jumpT > 0) s.jumpT -= dt;
      let target = BASE_SPEED + Math.sin(this.time * 0.7 + s.lane * 2.1 + s.name.length) * 0.9;
      if (s.hero) {
        if (c.move > 0) target += c.run ? 1.6 : 1.1;
        if (c.jump && !this.prevJump && s.jumpT <= 0) {
          s.jumpT = 0.6;
          this.sfx('jump');
        }
      } else if (s.jumpT <= 0) {
        // AI sleds sometimes spot an obstacle and hop it.
        const ahead = this.obstacles.find((o) => o.lane === s.lane && o.x - s.x > 0 && o.x - s.x < 1.6);
        if (ahead && this.rand() < 0.03) s.jumpT = 0.6;
      }
      if (s.boost > 0) target += 2.4;
      if (s.stun > 0) target = 2;
      s.speed += (Math.min(MAX_SPEED, target) - s.speed) * Math.min(1, dt * 2.5);
      s.x += s.speed * dt;
      // Obstacles: jumping clears them, otherwise a tumble.
      for (const o of this.obstacles) {
        if (o.lane === s.lane && Math.abs(o.x - s.x) < 0.6 && s.jumpT <= 0 && s.stun <= 0) {
          s.stun = 0.9;
          if (s.hero) {
            this.shake(0.25);
            this.emit({ type: 'rumble', strength: 0.5, ms: 180 });
          }
          this.emit({ type: 'burst', x: s.x, y: 0.5, z: LANES[s.lane], kind: 'puff', size: 10 });
        }
      }
      if (s.x >= TRACK) {
        s.finishT = this.phaseT;
        s.place = ++this.place;
        if (s.place === 1) {
          this.wins.add(s.name, 1);
          this.emit({ type: 'banner', title: tr("{name} wins!", { name: s.name }), sub: `${s.finishT.toFixed(2)} s`, tone: 'gold' });
          this.emit({ type: 'burst', x: TRACK, y: 3, kind: 'fireworks', size: 5 });
          this.sfx('win');
        }
      }
    }
    this.prevJump = c.jump;
    if (this.sleds.every((s) => s.finishT) || this.phaseT > 45) {
      this.go('done');
      const podium = [...this.sleds].filter((s) => s.finishT).sort((a, b) => a.place - b.place).slice(0, 3);
      this.finish(tr('Race over'), [...podium.map((s) => `${s.place}. ${s.name} · ${s.finishT.toFixed(2)} s`), tr("Most wins: {v}", { v: this.wins.top(1)[0]?.name ?? '-' })], podium[0]?.hero ?? false);
    }
  }

  private go(p: DerbyGame['phase']): void {
    this.phase = p;
    this.phaseT = 0;
  }

  chat(user: string, text: string): boolean {
    const { cmd } = command(text);
    const name = cleanName(user);
    if (cmd === 'join' || cmd === 'sled' || cmd === 'race') {
      if (this.phase === 'lobby' || this.phase === 'countdown') {
        if (this.addSled(name, false)) this.feed(tr("{name} joined the derby", { name }));
      } else this.popup(0, 4, tr("{name}: next round!", { name }), 'info');
      return true;
    }
    if (cmd === 'boost') {
      const s = this.sleds.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (s && this.phase === 'race' && !s.finishT && this.cd.take(name, this.time)) {
        s.boost = Math.max(s.boost, 1);
        this.popup(s.x, 1.6, tr('boost!'), 'good', LANES[s.lane]);
      }
      return true;
    }
    return false;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    let s = this.sleds.find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? null;
    if (!s && (this.phase === 'lobby' || this.phase === 'countdown')) s = this.addSled(name, false);
    if (s) {
      s.gold = true;
      s.color = '#fab005';
      // Capped: a longer boost, not a faster one.
      if (this.phase === 'race' && !s.finishT) s.boost = Math.max(s.boost, 1 + Math.min(4, r.tierIndex));
      this.popup(s.x, 1.8, tr('GOLDEN SLED'), 'gold', LANES[s.lane]);
    }
    this.emit({ type: 'banner', title: tr("{name}'s golden sled", { name }), sub: this.phase === 'race' ? tr('Boost!') : tr('Ready to race'), tone: 'gold' });
    this.sfx('coin');
  }

  get leader(): Sled | undefined {
    return [...this.sleds].sort((a, b) => b.x - a.x)[0];
  }

  render(): RenderModel {
    const hero = this.sleds.find((s) => s.hero)!;
    const leader = this.leader!;
    const camX = Math.min(TRACK - 4, Math.max(6, (hero.x + leader.x) / 2 + 3));
    const boxes: BoxModel[] = [];
    const actors: ActorModel[] = [];
    for (const s of this.sleds) {
      const z = LANES[s.lane]!;
      const y = s.jumpT > 0 ? Math.sin((1 - s.jumpT / 0.6) * Math.PI) * 1.1 : 0;
      boxes.push({ id: `sled-${s.name}`, x: s.x, y: y + 0.2, z, w: 1.5, h: 0.25, d: 0.6, color: s.color, glow: s.gold || s.boost > 0 ? 0.6 : 0, rz: s.stun > 0 ? Math.sin(s.stun * 20) * 0.4 : 0 });
      if (s.hero) actors.push({ id: 'hero', x: s.x, y: y + 0.3, z, anim: s.stun > 0 ? 'hurt' : 'crouch', facing: 1, scale: 0.8, label: 'PIXPAKO', labelClass: 'is-hero' });
      else boxes.push({ id: `rider-${s.name}`, x: s.x - 0.2, y: y + 0.65, z, w: 0.5, h: 0.6, d: 0.5, color: s.color, label: s.place ? `${s.place}. ${s.name}` : s.name, labelClass: s.gold ? 'is-racer supporter' : 'is-racer' });
    }
    for (const o of this.obstacles) {
      if (Math.abs(o.x - camX) > 30) continue;
      boxes.push(o.kind === 'log' ? { id: `o${o.id}`, x: o.x, y: 0.25, z: LANES[o.lane], w: 0.5, h: 0.5, d: 0.75, color: '#8d6e63' } : { id: `o${o.id}`, x: o.x, y: 0.35, z: LANES[o.lane], w: 0.7, h: 0.7, d: 0.7, color: '#868e96', ry: 0.6 });
    }
    boxes.push({ id: 'finish', x: TRACK, y: 0.04, w: 0.6, h: 0.05, d: 6, color: '#ffd43b', glow: 1, flat: true, label: tr('FINISH') });
    boxes.push({ id: 'start', x: 0, y: 0.04, w: 0.3, h: 0.05, d: 6, color: '#ffffff', glow: 0.5, flat: true });
    return {
      camera: { x: camX, y: 2.6, dist: 15 },
      arena: { width: TRACK + 40, depth: 7 },
      actors,
      boxes,
      // The aurora brightens as the leader nears the finish.
      scenery: { kind: 'aurora', energy: Math.min(1, leader.x / TRACK) },
    };
  }

  hud(): HudModel {
    const order = [...this.sleds].sort((a, b) => (a.place || 99) - (b.place || 99) || b.x - a.x);
    return {
      stats: [
        { label: tr('Round'), value: String(this.round) },
        { label: tr('Racers'), value: String(this.sleds.length) },
        { label: tr('Leader'), value: this.leader?.name ?? '-' },
      ],
      bars: [{ label: 'PIXPAKO', value: Math.min(1, this.sleds.find((s) => s.hero)!.x / TRACK), color: 'linear-gradient(90deg,#3bc9db,#ffffff)', right: `${Math.round(this.sleds.find((s) => s.hero)!.x)} m` }],
      board: { title: this.phase === 'race' ? tr('Positions') : tr('Wins'), rows: (this.phase === 'race' ? order.slice(0, 6).map((s) => ({ name: s.name, value: `${Math.round(s.x)}m`, highlight: s.hero })) : this.wins.top(5).map((t) => ({ name: t.name, value: String(t.value) }))) },
      center:
        this.phase === 'lobby'
          ? { title: tr("Race starts in {v}", { v: Math.ceil(LOBBY - this.phaseT) }), sub: tr('Type !join to race') }
          : this.phase === 'countdown'
            ? { title: String(Math.max(1, Math.ceil(3 - this.phaseT))) }
            : null,
      chatHint: tr('Chat: !join to race · !boost for a short boost'),
    };
  }
}
