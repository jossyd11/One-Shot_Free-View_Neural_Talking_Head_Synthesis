import type { GiftResult } from '../../../gifts/GiftEngine';
import { ArenaHero } from '../arenaHero';
import { BaseGame, cleanName, clock, command, Cooldowns, Scores, TINTS } from '../base';
import type { ArcadeInput, BallModel, BoxModel, HudModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

const HALF = 11;
const ROUND = 75;
const MAX_SNOWMEN = 5;

type Throw = 'high' | 'low' | 'lob' | 'giant';

interface Snowman {
  id: number;
  name: string;
  x: number;
  hp: number;
  /** Seconds until this snowman throws. */
  next: number;
  queue: Throw[];
  pop: number;
}

interface Ball {
  id: number;
  kind: Throw | 'shot';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  owner: string;
  /** Counted as a dodge already. */
  passed?: boolean;
}

/**
 * Snowball Showdown: chat throws, PIXPAKO dodges for real (duck under high balls, jump low ones,
 * move away from lobs) and fires back with the snowball blaster to pop the throwers' snowmen.
 * Streamer score vs chat score; gifts send volleys, a giant snowball, or a blizzard.
 */
export class ShowdownGame extends BaseGame {
  readonly info = {
    id: 'showdown',
    title: tr('Snowball Showdown'),
    genre: tr('Body-reflex duel'),
    icon: '☃️',
    art: 'linear-gradient(135deg,#0b3d91,#4dabf7 60%,#e7f5ff)',
    pitch: tr('Chat throws. You dodge for real, then fire back.'),
    chat: tr('!throw, !throw high, !throw low, !throw lob'),
    gifts: tr('Volleys, a giant snowball, a blizzard'),
    controls: tr('Duck (crouch) under high balls · Jump low ones · Kick fires back'),
    weapons: true,
  };

  hero = new ArenaHero(HALF);
  snowmen: Snowman[] = [];
  balls: Ball[] = [];
  streamer = 0;
  chatScore = 0;
  readonly throwers = new Scores();
  private readonly cd = new Cooldowns(4);
  private waiting: { name: string; kind: Throw }[] = [];
  private nextId = 0;
  private fireCd = 0;
  private whiteout = 0;
  private dodges = 0;

  constructor(seed?: number) {
    super(seed);
    this.hero.weapon = 'blaster';
    this.restart();
  }

  restart(): void {
    this.hero.reset(-6);
    this.snowmen = [];
    this.balls = [];
    this.waiting = [];
    this.streamer = this.chatScore = this.dodges = 0;
    this.throwers.clear();
    this.time = 0;
    this.running = true;
    this.emit({ type: 'banner', title: tr('Snowball Showdown!'), sub: tr('Chat: type !throw'), tone: 'info' });
  }

  get left(): number {
    return Math.max(0, ROUND - this.time);
  }

  private addThrow(name: string, kind: Throw): void {
    const sm = this.snowmen.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (sm) {
      if (sm.queue.length < 6) sm.queue.push(kind);
      return;
    }
    if (this.snowmen.length >= MAX_SNOWMEN) {
      if (this.waiting.length < 40) this.waiting.push({ name, kind });
      return;
    }
    const slot = this.snowmen.length;
    this.snowmen.push({ id: this.nextId++, name, x: 4.5 + slot * 1.5, hp: 2, next: 0.8 + this.rand() * 0.6, queue: [kind], pop: 0 });
  }

  private launch(s: Snowman, kind: Throw): void {
    const h = this.hero;
    const speed = 9 + this.rand() * 3 + Math.min(4, this.time / 30);
    let ball: Ball;
    if (kind === 'high') ball = { id: this.nextId++, kind, x: s.x - 0.5, y: 1.35, vx: -speed, vy: 0, r: 0.22, owner: s.name };
    else if (kind === 'low') ball = { id: this.nextId++, kind, x: s.x - 0.5, y: 0.25, vx: -speed * 0.9, vy: 0, r: 0.25, owner: s.name };
    else if (kind === 'giant') ball = { id: this.nextId++, kind, x: s.x - 0.8, y: 0.75, vx: -7, vy: 0, r: 0.75, owner: s.name };
    else {
      // Lob: a high arc landing where PIXPAKO stands now.
      const t = 1.1;
      ball = { id: this.nextId++, kind, x: s.x - 0.5, y: 1.6, vx: (h.x - s.x) / t, vy: 0.5 * 18 * t + (0 - 1.6) / t, r: 0.26, owner: s.name };
    }
    this.balls.push(ball);
    this.sfx('whoosh');
  }

  update(dt: number, input: ArcadeInput): void {
    const h = this.hero;
    if (!this.running) {
      h.update({ ...input.controls, move: 0, kick: false, jump: false }, dt);
      return;
    }
    this.time += dt;
    if (this.whiteout > 0) this.whiteout -= dt;
    const ev = h.update(input.controls, dt);
    this.fireCd -= dt;
    // Keep PIXPAKO on his side of the field.
    if (h.hero.body.x > 3) h.hero.body.x = 3;

    if (ev.some((e) => e.type === 'kick') && this.fireCd <= 0) {
      this.fireCd = 0.28;
      this.balls.push({ id: this.nextId++, kind: 'shot', x: h.x + 0.6, y: h.y + (h.hero.crouching ? 0.6 : 1.1), vx: 18, vy: 0, r: 0.2, owner: 'PIXPAKO' });
      this.sfx('shoot');
    }

    for (const s of this.snowmen) {
      if (s.pop > 0) continue;
      s.next -= dt;
      if (s.next <= 0 && s.queue.length) {
        this.launch(s, s.queue.shift()!);
        s.next = 0.9 + this.rand() * 0.7;
      }
    }

    for (const b of this.balls) {
      if (b.kind === 'lob') b.vy -= 18 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    const keep: Ball[] = [];
    for (const b of this.balls) {
      if (b.kind === 'shot') {
        const hit = this.snowmen.find((s) => s.pop <= 0 && Math.abs(s.x - b.x) < 0.6 && b.y < 1.9);
        if (hit) {
          hit.hp--;
          this.emit({ type: 'burst', x: b.x, y: b.y, kind: 'puff', size: 10 });
          this.sfx('hit');
          if (hit.hp <= 0) {
            hit.pop = 0.01;
            this.streamer += 10;
            this.popup(hit.x, 2.4, tr("+10 popped {name}", { name: hit.name }), 'good');
            this.sfx('pop');
            this.shake(0.15);
          }
          continue;
        }
        if (b.x < HALF + 2) keep.push(b);
        continue;
      }
      // Incoming snowball vs PIXPAKO's hit box (smaller when crouching).
      const hx = h.x;
      const top = h.y + h.height;
      const touching = Math.abs(b.x - hx) < 0.35 + b.r && b.y - b.r < top && b.y + b.r > h.y;
      if (touching && h.alive) {
        const pts = b.kind === 'giant' ? 20 : 5;
        if (h.shield <= 0 && h.grace <= 0) {
          this.chatScore += pts;
          this.throwers.add(b.owner, pts);
          this.popup(hx, top + 0.4, tr("SPLAT! +{pts} {owner}", { pts, owner: b.owner }), 'bad');
          this.emit({ type: 'burst', x: hx, y: b.y, kind: 'puff', size: 24, color: '#ffffff' });
          this.emit({ type: 'rumble', strength: 0.5, ms: 160 });
          this.shake(0.25);
          this.sfx('stomp');
          // A stagger, not a knock-back: PIXPAKO stays where the player put him.
          h.grace = 0.6;
        }
        continue;
      }
      if (b.x < hx - 0.8 && b.vx < 0 && !b.passed) {
        b.passed = true;
        this.dodges++;
        this.streamer += 2;
        if (this.dodges % 5 === 0) this.popup(hx, 2.6, tr("{dodges} dodges!", { dodges: this.dodges }), 'gold');
      }
      if (b.x > -HALF - 2 && b.y > -1) keep.push(b);
      else if (b.kind === 'lob') this.emit({ type: 'burst', x: b.x, y: 0.1, kind: 'puff', size: 10 });
    }
    this.balls = keep;

    // Popped snowmen leave; waiting throwers take their place.
    for (const s of this.snowmen) if (s.pop > 0) s.pop += dt;
    this.snowmen = this.snowmen.filter((s) => s.pop < 0.6 && (s.queue.length > 0 || s.next > -4 || s.pop > 0));
    while (this.snowmen.length < MAX_SNOWMEN && this.waiting.length) {
      const w = this.waiting.shift()!;
      this.addThrow(w.name, w.kind);
    }
    this.snowmen.forEach((s, i) => (s.x += (4.5 + i * 1.5 - s.x) * Math.min(1, dt * 3)));

    if (this.time >= ROUND) {
      const win = this.streamer >= this.chatScore;
      const top = this.throwers.top(3);
      this.finish(win ? tr('PIXPAKO wins the showdown!') : tr('Chat wins the showdown!'), [
        tr("PIXPAKO {streamer} · Chat {chatScore}", { streamer: this.streamer, chatScore: this.chatScore }),
        `${this.dodges} dodges`,
        ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value} points`),
      ], win);
    }
  }

  chat(user: string, text: string): boolean {
    const { cmd, args } = command(text);
    if (cmd !== 'throw' && cmd !== 'snowball') return false;
    const name = cleanName(user);
    if (!this.running || !this.cd.take(name, this.time)) return true;
    const kind: Throw = args[0] === 'high' ? 'high' : args[0] === 'low' ? 'low' : args[0] === 'lob' ? 'lob' : (['high', 'low', 'lob'] as const)[Math.floor(this.rand() * 3)]!;
    this.addThrow(name, kind);
    return true;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const t = r.tierIndex;
    const volley: Throw[] = t >= 4 ? Array(10).fill('low').map((_, i) => (['high', 'low', 'lob'] as const)[i % 3]!) : t >= 3 ? ['high', 'low', 'lob', 'high', 'low', 'lob'] : t >= 2 ? ['giant'] : t >= 1 ? ['high', 'low', 'lob'] : ['lob'];
    for (const k of volley) this.addThrow(name, k);
    if (t >= 3) {
      this.whiteout = 3;
      this.emit({ type: 'flash', color: 'rgba(255,255,255,0.55)', ms: 600 });
      this.emit({ type: 'banner', title: tr("{name}'s blizzard!", { name }), sub: tr("{n} snowballs incoming", { n: volley.length }), tone: 'gold' });
    } else if (t === 2) this.emit({ type: 'banner', title: tr("{name}: GIANT SNOWBALL", { name }), sub: tr('Jump!'), tone: 'gold' });
    this.sfx('whoosh');
  }

  render(): RenderModel {
    const balls: BallModel[] = this.balls.map((b) => ({ id: `b${b.id}`, x: b.x, y: b.y, r: b.r, color: b.kind === 'shot' ? '#bfe9ff' : '#ffffff', trail: true }));
    // Snowmen: three snowballs, coal eyes, a carrot nose and a scarf in a viewer colour.
    const boxes: BoxModel[] = [];
    for (const s of this.snowmen) {
      const k = s.pop > 0 ? Math.max(0.01, 1 - s.pop * 2) : 1;
      balls.push(
        { id: `sm${s.id}a`, x: s.x, y: 0.42 * k, r: 0.45 * k, color: '#ffffff' },
        { id: `sm${s.id}b`, x: s.x, y: 1.05 * k, r: 0.33 * k, color: '#f8f9fa' },
        { id: `sm${s.id}c`, x: s.x, y: 1.55 * k, r: 0.24 * k, color: s.hp < 2 ? '#ffe3e3' : '#ffffff' },
        { id: `sm${s.id}e1`, x: s.x - 0.17 * k, y: 1.62 * k, z: 0.12 * k, r: 0.035 * k, color: '#212529' },
        { id: `sm${s.id}e2`, x: s.x - 0.17 * k, y: 1.62 * k, z: -0.1 * k, r: 0.035 * k, color: '#212529' },
      );
      boxes.push(
        { id: `sm${s.id}n`, x: s.x - 0.3 * k, y: 1.53 * k, w: 0.2 * k, h: 0.07 * k, d: 0.07 * k, color: '#ff922b' },
        { id: `sm${s.id}s`, x: s.x, y: 1.32 * k, w: 0.5 * k, h: 0.1 * k, d: 0.5 * k, color: TINTS[s.id % TINTS.length]!, label: s.name, labelClass: 'is-racer' },
      );
    }
    return {
      camera: { x: (this.hero.x + 6) / 2, y: 2.2, dist: 17, keep: [this.hero.x - 1.6, 4.5 + (MAX_SNOWMEN - 1) * 1.5 + 0.8] },
      arena: { width: HALF * 2 + 4 },
      actors: [this.hero.actor()],
      boxes,
      balls,
      scenery: { kind: 'snowfort' },
    };
  }

  hud(): HudModel {
    const total = this.streamer + this.chatScore || 1;
    return {
      stats: [
        { label: tr('Time'), value: clock(this.left) },
        { label: tr('Dodges'), value: String(this.dodges) },
        { label: tr('Snowmen'), value: String(this.snowmen.filter((s) => s.pop <= 0).length) },
      ],
      bars: [
        {
          label: tr('Score'),
          value: this.streamer / total,
          color: '',
          versus: { left: `PIXPAKO ${this.streamer}`, right: tr("Chat {chatScore}", { chatScore: this.chatScore }), leftColor: '#4dabf7', rightColor: '#ff6b6b' },
        },
      ],
      board: { title: tr('Best throwers'), rows: this.throwers.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      center: this.whiteout > 0 ? { title: tr('BLIZZARD'), sub: tr('Keep dodging!') } : null,
      chatHint: tr('Chat: !throw · !throw high (duck) · !throw low (jump) · !throw lob'),
    };
  }
}
