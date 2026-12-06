import type { GiftResult } from '../../../gifts/GiftEngine';
import { BaseGame, cleanName, command, Cooldowns, Scores } from '../base';
import type { ArcadeInput, BallModel, BoxModel, HudModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

const HALF_W = 8;
const TOP = 12;
const PADDLE_Y = 1.6;
const COLS = 10;
const BRICK_W = (HALF_W * 2) / COLS;
const BRICK_H = 0.5;
const COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#4dabf7', '#9775fa'];
const BALL_SPEED = 9;
const MAX_BALLS = 8;

export interface Brick {
  id: number;
  col: number;
  row: number;
  hp: number;
  color: string;
  owner: string | null;
}

interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  stuck: boolean;
}

/**
 * Ice Breaker: a brick-breaker where PIXPAKO's umbrella is the paddle (great for leaning on
 * camera). Consecutive bricks without touching the umbrella build a combo. Chat adds extra balls
 * (!ball) or a named armoured brick (!brick); gifts bring multi-ball, a giant umbrella, a fireball
 * and a laser that clears rows.
 */
export class BreakerGame extends BaseGame {
  readonly info = {
    id: 'breaker',
    title: tr('Ice Breaker'),
    genre: tr('Arcade brick-breaker'),
    icon: '🧊',
    art: 'linear-gradient(135deg,#1098ad,#99e9f2 55%,#ffffff)',
    pitch: tr('Smash the ice wall. PIXPAKO’s umbrella is the paddle.'),
    chat: tr('!ball adds a ball, !brick adds your armoured brick'),
    gifts: tr('Multi-ball, giant umbrella, fireball, laser'),
    controls: tr('Move (or lean on camera) to bounce the snowball · kick launches it'),
    weapons: false,
  };

  paddleX = 0;
  paddleW = 2.6;
  bricks: Brick[] = [];
  balls: Ball[] = [];
  lives = 3;
  level = 1;
  score = 0;
  chain = 0;
  big = 0;
  fire = 0;
  readonly breakers = new Scores();
  private readonly ballCd = new Cooldowns(20);
  private readonly brickCd = new Cooldowns(15);
  private nextId = 0;
  private laser = 0;

  constructor(seed?: number) {
    super(seed);
    this.restart();
  }

  restart(): void {
    this.lives = 3;
    this.level = 1;
    this.score = this.chain = 0;
    this.big = this.fire = this.laser = 0;
    this.breakers.clear();
    this.time = 0;
    this.running = true;
    this.buildLevel();
    this.emit({ type: 'banner', title: tr('Ice Breaker'), sub: tr('Chat: !ball or !brick'), tone: 'info' });
  }

  private buildLevel(): void {
    this.bricks = [];
    const rows = Math.min(8, 3 + this.level);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < COLS; c++) {
        // Level patterns: full, checker, pyramid gaps.
        if (this.level % 3 === 2 && (r + c) % 2 === 1) continue;
        if (this.level % 3 === 0 && Math.abs(c - 4.5) > rows - r + 1) continue;
        this.bricks.push({ id: this.nextId++, col: c, row: r, hp: r < 1 && this.level > 2 ? 2 : 1, color: COLORS[r % COLORS.length]!, owner: null });
      }
    this.balls = [];
    this.newBall(true);
  }

  private newBall(stuck: boolean, x = this.paddleX, y = PADDLE_Y + 0.4): void {
    if (this.balls.length >= MAX_BALLS) return;
    const a = (this.rand() - 0.5) * 1.2;
    this.balls.push({ id: this.nextId++, x, y, vx: Math.sin(a) * BALL_SPEED, vy: Math.cos(a) * BALL_SPEED, stuck });
  }

  brickBox(b: Brick): { x: number; y: number } {
    return { x: -HALF_W + BRICK_W * (b.col + 0.5), y: TOP - 0.6 - b.row * (BRICK_H + 0.12) };
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    const c = input.controls;
    const w = this.big > 0 ? this.paddleW * 1.8 : this.paddleW;
    this.paddleX = Math.max(-HALF_W + w / 2, Math.min(HALF_W - w / 2, this.paddleX + c.move * (c.run ? 15 : 10.5) * dt));
    if (this.big > 0) this.big -= dt;
    if (this.fire > 0) this.fire -= dt;
    if (this.laser > 0) this.laser -= dt;
    if ((c.kick || c.jump) && this.balls.some((b) => b.stuck)) {
      for (const b of this.balls) b.stuck = false;
      this.sfx('whoosh');
    }

    // Sub-steps keep the fast ball from tunnelling through bricks.
    const steps = 4;
    const h = dt / steps;
    for (let s = 0; s < steps; s++) for (const b of this.balls) this.stepBall(b, h, w);
    const lost = this.balls.filter((b) => b.y < -0.5);
    if (lost.length) {
      this.balls = this.balls.filter((b) => b.y >= -0.5);
      if (!this.balls.length) {
        this.lives--;
        this.chain = 0;
        this.shake(0.3);
        this.sfx('miss');
        this.emit({ type: 'rumble', strength: 0.5, ms: 200 });
        if (this.lives <= 0) {
          const top = this.breakers.top(3);
          this.finish(tr("Level {level} reached", { level: this.level }), [tr("Score {v}", { v: this.score.toLocaleString('en-US') }), ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value} bricks`)], this.level >= 3);
          return;
        }
        this.newBall(true);
      }
    }
    if (!this.bricks.length) {
      this.level++;
      this.emit({ type: 'banner', title: tr("Level {level}!", { level: this.level }), sub: tr('The wall is back, thicker'), tone: 'gold' });
      this.emit({ type: 'burst', x: 0, y: 8, kind: 'fireworks', size: 5 });
      this.sfx('win');
      this.buildLevel();
    }
  }

  private stepBall(b: Ball, dt: number, w: number): void {
    if (b.stuck) {
      b.x = this.paddleX;
      b.y = PADDLE_Y + 0.4;
      return;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < -HALF_W + 0.2 || b.x > HALF_W - 0.2) {
      b.vx = -b.vx;
      b.x = Math.max(-HALF_W + 0.2, Math.min(HALF_W - 0.2, b.x));
    }
    if (b.y > TOP) {
      b.vy = -Math.abs(b.vy);
      b.y = TOP;
    }
    // Umbrella: the bounce angle depends on where it hits (classic control).
    if (b.vy < 0 && b.y < PADDLE_Y + 0.3 && b.y > PADDLE_Y - 0.3 && Math.abs(b.x - this.paddleX) < w / 2 + 0.2) {
      const off = (b.x - this.paddleX) / (w / 2);
      const ang = Math.max(-1.1, Math.min(1.1, off * 1.1));
      const speed = Math.min(BALL_SPEED * 1.6, Math.hypot(b.vx, b.vy) * 1.01);
      b.vx = Math.sin(ang) * speed;
      b.vy = Math.cos(ang) * speed;
      b.y = PADDLE_Y + 0.3;
      if (this.chain >= 5) this.popup(this.paddleX, PADDLE_Y + 1.2, tr("{chain} chain!", { chain: this.chain }), 'gold');
      this.chain = 0;
      this.sfx('block');
      return;
    }
    for (const br of this.bricks) {
      const p = this.brickBox(br);
      if (Math.abs(b.x - p.x) < BRICK_W / 2 + 0.2 && Math.abs(b.y - p.y) < BRICK_H / 2 + 0.2) {
        if (this.fire <= 0) {
          // Bounce off the side that was hit.
          const dx = (b.x - p.x) / (BRICK_W / 2);
          const dy = (b.y - p.y) / (BRICK_H / 2);
          if (Math.abs(dx) > Math.abs(dy)) b.vx = Math.sign(dx) * Math.abs(b.vx);
          else b.vy = Math.sign(dy) * Math.abs(b.vy);
        }
        this.hitBrick(br, 'PIXPAKO');
        if (this.fire <= 0) break;
      }
    }
  }

  private hitBrick(br: Brick, who: string): void {
    br.hp--;
    const p = this.brickBox(br);
    if (br.hp > 0) {
      this.sfx('hit');
      return;
    }
    this.bricks = this.bricks.filter((x) => x !== br);
    this.chain++;
    const pts = 10 * Math.min(10, this.chain);
    this.score += pts;
    this.breakers.add(who, 1);
    if (br.owner) this.popup(p.x, p.y, tr("{owner}'s brick!", { owner: br.owner }), 'gold');
    else if (this.chain % 5 === 0) this.popup(p.x, p.y, `+${pts}`, 'crit');
    this.emit({ type: 'burst', x: p.x, y: p.y, kind: 'sparkle', color: br.color, size: 1 });
    this.sfx('pop');
  }

  chat(user: string, text: string): boolean {
    const { cmd } = command(text);
    const name = cleanName(user);
    if (cmd === 'ball') {
      if (this.running && this.ballCd.take(name, this.time)) {
        this.newBall(false, this.paddleX, PADDLE_Y + 2);
        this.popup(this.paddleX, PADDLE_Y + 2.5, tr("{name}'s ball", { name }), 'info');
        this.breakers.add(name, 0);
      }
      return true;
    }
    if (cmd === 'brick') {
      if (this.running && this.brickCd.take(name, this.time) && this.bricks.length < 90) {
        const free: { col: number; row: number }[] = [];
        for (let r = 0; r < 9; r++) for (let c = 0; c < COLS; c++) if (!this.bricks.some((b) => b.col === c && b.row === r)) free.push({ col: c, row: r });
        const spot = free[Math.floor(this.rand() * free.length)];
        if (spot) this.bricks.push({ id: this.nextId++, ...spot, hp: 3, color: '#ced4da', owner: name });
      }
      return true;
    }
    return false;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const t = r.tierIndex;
    const n = [1, 2, 3, 4, 6][Math.min(4, t)]!;
    for (let i = 0; i < n; i++) this.newBall(false, this.paddleX + (i - n / 2) * 0.4, PADDLE_Y + 1);
    if (t >= 2) this.big = 15;
    if (t >= 3) this.fire = 10;
    if (t >= 4) {
      // Laser: clear the two lowest rows.
      const rows = [...new Set(this.bricks.map((b) => b.row))].sort((a, b) => b - a).slice(0, 2);
      for (const br of this.bricks.filter((b) => rows.includes(b.row))) {
        br.hp = 1;
        this.hitBrick(br, name);
      }
      this.laser = 0.5;
      this.shake(0.5);
    }
    this.emit({ type: 'banner', title: `${name}: ${['Bonus ball', 'Multi-ball', 'Giant umbrella', 'Fireball', 'LASER'][Math.min(4, t)]}!`, tone: 'gold' });
    this.sfx('coin');
  }

  render(): RenderModel {
    const boxes: BoxModel[] = this.bricks.map((b) => {
      const p = this.brickBox(b);
      return { id: `b${b.id}`, x: p.x, y: p.y, w: BRICK_W - 0.1, h: BRICK_H, d: 0.8, color: b.hp > 1 && !b.owner ? '#e9ecef' : b.color, glow: b.owner ? 0.2 : 0.35, label: b.owner ?? undefined, labelClass: 'is-racer' };
    });
    const w = this.big > 0 ? this.paddleW * 1.8 : this.paddleW;
    boxes.push({ id: 'umbrella', x: this.paddleX, y: PADDLE_Y, w, h: 0.18, d: 1, color: this.big > 0 ? '#fab005' : '#f03e3e', glow: 0.4 });
    if (this.laser > 0) boxes.push({ id: 'laser', x: 0, y: TOP / 2, w: HALF_W * 2, h: 0.2, d: 0.2, color: '#ff6b6b', glow: 1 });
    boxes.push({ id: 'wall-l', x: -HALF_W - 0.3, y: TOP / 2, w: 0.4, h: TOP, d: 1, color: '#adb5bd' });
    boxes.push({ id: 'wall-r', x: HALF_W + 0.3, y: TOP / 2, w: 0.4, h: TOP, d: 1, color: '#adb5bd' });
    const balls: BallModel[] = this.balls.map((b) => ({ id: `ball${b.id}`, x: b.x, y: b.y, r: 0.22, color: this.fire > 0 ? '#ff922b' : '#ffffff', trail: true }));
    return {
      camera: { x: 0, y: TOP / 2 + 1.4, dist: 26 },
      arena: { width: HALF_W * 2 + 6 },
      actors: [{ id: 'hero', x: this.paddleX, y: 0, anim: 'walk', animSpeed: 0, facing: 1, weapon: 'umbrella', label: 'PIXPAKO', labelClass: 'is-hero', scale: 0.85 }],
      boxes,
      balls,
      // Icicles hang from the top of the view and glint while the fire ball is lit.
      scenery: { kind: 'stalactites', energy: this.fire > 0 ? 1 : Math.min(1, this.chain / 8), anchorY: TOP / 2 + 1.4 + 8.4 },
    };
  }

  hud(): HudModel {
    return {
      stats: [
        { label: tr('Level'), value: String(this.level) },
        { label: tr('Score'), value: this.score.toLocaleString('en-US') },
        { label: tr('Lives'), value: '♥'.repeat(Math.max(0, this.lives)) || '-' },
        { label: tr('Chain'), value: String(this.chain) },
      ],
      bars: [
        { label: tr('Wall'), value: this.bricks.length ? 1 - this.bricks.length / 80 : 1, color: 'linear-gradient(90deg,#99e9f2,#ffffff)', right: `${this.bricks.length} bricks` },
        ...(this.fire > 0 ? [{ label: tr('FIREBALL'), value: this.fire / 10, color: 'linear-gradient(90deg,#ff922b,#ff6b6b)' }] : []),
      ],
      board: { title: tr('Brick breakers'), rows: this.breakers.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      center: this.balls.some((b) => b.stuck) ? { title: tr('Kick to launch') } : null,
      chatHint: tr('Chat: !ball for an extra ball · !brick for your armoured brick'),
    };
  }
}
