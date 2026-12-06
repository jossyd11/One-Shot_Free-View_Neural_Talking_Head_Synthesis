import type { GiftResult } from '../../../gifts/GiftEngine';
import { ArenaHero } from '../arenaHero';
import { BaseGame, cleanName, clock, command, Cooldowns, Scores } from '../base';
import type { ArcadeInput, BallModel, BossModel, HudModel, MarkerModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

const HALF = 12;
const BOSS_X = 7;
const BOSS_HALF_W = 1.6;
const SLAM_R = 2.4;
const BASE_HP = 800;
const HP_PER_RAIDER = 40;
const MAX_HP = 4000;
/** Damage per gift tier. */
const GIFT_DAMAGE = [6, 30, 90, 260, 700];

type Phase = 'idle' | 'windup' | 'slam' | 'roar' | 'wave' | 'frozen' | 'dead';

interface Shot {
  id: number;
  x: number;
  y: number;
  vx: number;
}

/**
 * Krampus Raid: a co-op boss fight. PIXPAKO slashes with a candy-cane sword up close and fires
 * snowballs from range; chat chips in with !hit and keeps PIXPAKO alive with !heal; gifts land big
 * strikes, freeze Krampus or trigger PIXPAKO's finisher. Boss health grows with the raid size.
 */
export class RaidGame extends BaseGame {
  readonly info = {
    id: 'raid',
    title: tr('Krampus Raid'),
    genre: tr('Co-op boss fight'),
    icon: '👹',
    art: 'linear-gradient(135deg,#3b0d0d,#a61e4d 60%,#ff922b)',
    pitch: tr('Krampus stole the presents. Everyone fights him together.'),
    chat: tr('!hit to attack, !heal to help PIXPAKO'),
    gifts: tr('Big strikes, freeze Krampus, finishing move'),
    controls: tr('Kick: sword up close, snowball from range · Jump over ice waves · Block halves damage'),
    weapons: true,
  };

  hero = new ArenaHero(HALF);
  bossHp = BASE_HP;
  bossMax = BASE_HP;
  phase: Phase = 'idle';
  phaseT = 0;
  slamX = 0;
  waveX = 0;
  frozen = 0;
  hurt = 0;
  readonly damage = new Scores();
  readonly raiders = new Set<string>();
  private readonly hitCd = new Cooldowns(3);
  private readonly healCd = new Cooldowns(10);
  private shots: Shot[] = [];
  private shotId = 0;
  private fireCd = 0;
  private cycle = 0;
  private combo = 0;
  private comboT = 0;

  constructor(seed?: number) {
    super(seed);
    this.hero.weapon = 'sword';
    this.restart();
  }

  restart(): void {
    this.hero.reset(-6);
    this.bossMax = this.bossHp = Math.min(MAX_HP, BASE_HP + HP_PER_RAIDER * this.raiders.size);
    this.phase = 'idle';
    this.phaseT = 0;
    this.frozen = this.hurt = 0;
    this.shots = [];
    this.cycle = 0;
    this.time = 0;
    this.damage.clear();
    this.running = true;
    this.emit({ type: 'banner', title: tr('Krampus appears!'), sub: tr('Chat: type !hit to attack'), tone: 'info' });
    this.sfx('boss');
  }

  private hitBoss(amount: number, who: string, x: number, y: number, crit = false): void {
    if (this.phase === 'dead' || !this.running) return;
    const dmg = Math.round(amount * (this.frozen > 0 ? 1.5 : 1));
    this.bossHp = Math.max(0, this.bossHp - dmg);
    this.damage.add(who, dmg);
    this.hurt = 0.15;
    this.popup(x, y, crit ? `${dmg}!` : String(dmg), crit ? 'crit' : 'hit');
    if (this.bossHp <= 0) {
      this.phase = 'dead';
      this.phaseT = 0;
      this.emit({ type: 'hitstop', ms: 220 });
      this.shake(0.6);
      this.emit({ type: 'burst', x: BOSS_X, y: 2.5, kind: 'fireworks', size: 8 });
      const top = this.damage.top(3);
      this.finish(tr('Krampus defeated!'), [tr("Time {v}", { v: clock(this.time) }), ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value} damage`)], true);
    }
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) {
      this.hero.update({ ...input.controls, move: 0, jump: false, kick: false }, dt);
      return;
    }
    this.time += dt;
    const h = this.hero;
    const ev = h.update(input.controls, dt);
    if (this.hurt > 0) this.hurt -= dt;
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo = 0;
    this.fireCd -= dt;

    // Attack: sword combo in reach, snowball blaster from range.
    if (ev.some((e) => e.type === 'kick') && h.alive) {
      const dist = Math.abs(BOSS_X - h.x);
      if (dist < BOSS_HALF_W + 1.7) {
        this.combo++;
        this.comboT = 1.2;
        const crit = this.rand() < 0.15 || this.combo % 5 === 0;
        this.hitBoss((14 + Math.min(this.combo, 10) * 1.5) * (crit ? 2 : 1), 'PIXPAKO', BOSS_X - BOSS_HALF_W, 2.4 + this.rand(), crit);
        this.sfx(crit ? 'crit' : 'hit');
        this.shake(crit ? 0.25 : 0.1);
        if (crit) this.emit({ type: 'hitstop', ms: 70 });
        if (this.combo > 2) this.popup(h.x, 2.6, `${this.combo} combo`, 'gold');
      } else if (this.fireCd <= 0) {
        this.fireCd = 0.22;
        h.weaponFlash = { name: 'blaster', t: 0.35 };
        this.shots.push({ id: this.shotId++, x: h.x + h.hero.facing * 0.6, y: h.y + 1.1, vx: h.hero.facing * 17 });
        this.sfx('shoot');
      }
    }
    for (const s of this.shots) s.x += s.vx * dt;
    this.shots = this.shots.filter((s) => {
      if (Math.abs(s.x - BOSS_X) < BOSS_HALF_W && s.y < 4.5 && this.phase !== 'dead') {
        this.hitBoss(7, 'PIXPAKO', s.x, s.y);
        this.emit({ type: 'burst', x: s.x, y: s.y, kind: 'puff', size: 8 });
        return false;
      }
      return Math.abs(s.x) < HALF + 2;
    });

    this.bossAi(dt);
    // Touching Krampus hurts.
    if (Math.abs(h.x - BOSS_X) < BOSS_HALF_W && h.y < 3 && this.phase !== 'dead' && this.frozen <= 0) this.hurtHero(10);

    if (!h.alive && this.running) {
      const top = this.damage.top(3);
      this.finish(tr('Krampus wins this time'), [tr("Krampus had {bossHp} HP left", { bossHp: this.bossHp }), ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value} damage`)], false);
    }
  }

  private hurtHero(amount: number): void {
    const taken = this.hero.damage(amount, BOSS_X);
    if (!taken) return;
    this.popup(this.hero.x, 2.2, `-${taken}`, 'bad');
    this.shake(0.3);
    this.sfx('die');
    this.emit({ type: 'rumble', strength: 0.7, ms: 220 });
    this.emit({ type: 'flash', color: 'rgba(255,60,60,0.25)', ms: 160 });
  }

  private bossAi(dt: number): void {
    this.phaseT += dt;
    if (this.frozen > 0) {
      this.frozen -= dt;
      if (this.frozen <= 0) this.go('idle');
      return;
    }
    const h = this.hero;
    switch (this.phase) {
      case 'idle':
        if (this.phaseT > Math.max(0.9, 1.8 - this.time / 120)) {
          this.cycle++;
          if (this.cycle % 3 === 0) {
            this.go('roar');
            this.sfx('boss');
          } else {
            this.slamX = Math.max(-HALF + 1, Math.min(BOSS_X - 2, h.x));
            this.go('windup');
          }
        }
        break;
      case 'windup':
        if (this.phaseT > 0.9) {
          this.go('slam');
          this.shake(0.45);
          this.sfx('stomp');
          this.emit({ type: 'burst', x: this.slamX, y: 0.3, kind: 'puff', size: 30 });
          if (Math.abs(h.x - this.slamX) < SLAM_R && h.y < 0.8) this.hurtHero(24);
        }
        break;
      case 'slam':
        if (this.phaseT > 0.5) this.go('idle');
        break;
      case 'roar':
        if (this.phaseT > 0.8) {
          this.waveX = BOSS_X - 1;
          this.go('wave');
          this.sfx('whoosh');
        }
        break;
      case 'wave':
        this.waveX -= 10 * dt;
        if (Math.abs(this.waveX - h.x) < 0.6 && h.y < 1.1) this.hurtHero(18);
        if (this.waveX < -HALF - 1) this.go('idle');
        break;
      default:
        break;
    }
  }

  private go(p: Phase): void {
    this.phase = p;
    this.phaseT = 0;
  }

  chat(user: string, text: string): boolean {
    const { cmd } = command(text);
    const name = cleanName(user);
    if (cmd === 'hit' || cmd === 'attack' || cmd === 'join') {
      if (!this.raiders.has(name.toLowerCase())) {
        this.raiders.add(name.toLowerCase());
        // A bigger raid makes a tougher Krampus (scaled while the fight is young).
        if (this.time < 30 && this.bossMax < MAX_HP) {
          this.bossMax += HP_PER_RAIDER;
          this.bossHp += HP_PER_RAIDER;
        }
        this.feed(tr("{name} joined the raid", { name }));
      }
      if (cmd !== 'join' && this.running && this.hitCd.take(name, this.time)) {
        this.hitBoss(3 + Math.floor(this.rand() * 4), name, BOSS_X - 1 + this.rand() * 2, 3 + this.rand() * 1.5);
        this.sfx('pop');
      }
      return true;
    }
    if (cmd === 'heal') {
      if (this.running && this.healCd.take(name, this.time)) {
        this.hero.heal(3);
        this.popup(this.hero.x, 2.4, `+3 ${name}`, 'good');
      }
      return true;
    }
    return false;
  }

  gift(r: GiftResult): void {
    const tier = r.tierIndex;
    const name = cleanName(r.gift.user);
    this.raiders.add(name.toLowerCase());
    this.hitBoss(GIFT_DAMAGE[Math.min(tier, 4)]!, name, BOSS_X, 3.5, tier >= 2);
    this.emit({ type: 'burst', x: BOSS_X, y: 3, kind: tier >= 3 ? 'fireworks' : 'sparkle', color: '#ffd43b', size: 4 + tier });
    if (tier >= 1) this.hero.shield = Math.max(this.hero.shield, 3 + tier * 2);
    if (tier >= 3 && this.phase !== 'dead') {
      this.frozen = 5;
      this.phase = 'frozen';
      this.feed(tr("{name} froze Krampus solid!", { name }), true);
      this.emit({ type: 'flash', color: 'rgba(120,200,255,0.35)', ms: 300 });
    }
    if (tier >= 4) {
      this.emit({ type: 'hitstop', ms: 300 });
      this.emit({ type: 'banner', title: tr("{name}'s Avalanche!", { name }), sub: tr('PIXPAKO finisher'), tone: 'gold' });
      this.shake(0.8);
    }
    this.sfx(tier >= 2 ? 'crit' : 'hit');
  }

  render(): RenderModel {
    const balls: BallModel[] = this.shots.map((s) => ({ id: `s${s.id}`, x: s.x, y: s.y, r: 0.2, color: '#ffffff', trail: true }));
    const markers: MarkerModel[] = [];
    if (this.phase === 'windup') markers.push({ id: 'slam', x: this.slamX, y: 0.02, r: SLAM_R, color: '#ff4d4f', fill: this.phaseT / 0.9 });
    if (this.phase === 'wave') balls.push({ id: 'wave', x: this.waveX, y: 0.5, r: 0.55, color: '#9ad6f5', trail: true });
    if (this.phase === 'roar') markers.push({ id: 'roar', x: 0, y: 0.02, r: 0.6, color: '#9ad6f5', fill: this.phaseT / 0.8 });
    const boss: BossModel = {
      x: BOSS_X,
      y: 0,
      hp: this.bossHp / this.bossMax,
      state: this.phase === 'dead' ? 'dead' : this.frozen > 0 ? 'frozen' : this.hurt > 0 ? 'hurt' : this.phase === 'windup' ? 'windup' : this.phase === 'slam' ? 'slam' : this.phase === 'roar' || this.phase === 'wave' ? 'roar' : 'idle',
      t: this.phaseT,
      facing: -1,
    };
    return {
      // Keep PIXPAKO and Krampus on screen: on narrow screens the view pans and zooms out.
      camera: { x: 1.5, y: 2.8, dist: 20, keep: [Math.min(this.hero.x, BOSS_X - 2) - 1.6, Math.max(this.hero.x, BOSS_X) + 2.6] },
      arena: { width: HALF * 2 + 4 },
      actors: [this.hero.actor()],
      boss,
      balls,
      markers,
      // The braziers flare as Krampus winds up and as his health falls.
      scenery: { kind: 'braziers', energy: this.phase === 'windup' || this.phase === 'roar' ? 1 : 1 - this.bossHp / this.bossMax },
    };
  }

  hud(): HudModel {
    return {
      stats: [
        { label: tr('Time'), value: clock(this.time) },
        { label: tr('Raiders'), value: String(this.raiders.size) },
        { label: tr('Combo'), value: String(this.combo) },
      ],
      bars: [
        { label: tr('Krampus'), value: this.bossHp / this.bossMax, color: 'linear-gradient(90deg,#ff4d4f,#ff922b)', right: `${this.bossHp} / ${this.bossMax}` },
        { label: 'PIXPAKO', value: this.hero.hp / this.hero.maxHp, color: 'linear-gradient(90deg,#69db7c,#38d9a9)', right: this.hero.shield > 0 ? tr('Shield') : `${this.hero.hp}` },
      ],
      board: { title: tr('Damage'), rows: this.damage.top(5).map((t) => ({ name: t.name, value: String(t.value), highlight: t.name === 'PIXPAKO' })) },
      chatHint: tr('Chat: !hit to attack Krampus · !heal to help PIXPAKO'),
    };
  }
}
