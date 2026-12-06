import type { GiftResult } from '../../../gifts/GiftEngine';
import type { HeroAnim } from '../../core/hero';
import { BaseGame, cleanName, clock, command, Cooldowns, Scores } from '../base';
import type { ArcadeInput, BoxModel, HudModel, MarkerModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

export type Move = 'left' | 'right' | 'jump' | 'crouch' | 'kick';

export const MOVE_STYLE: Record<Move, { color: string; label: string; y: number }> = {
  left: { color: '#4dabf7', label: '←', y: 3.2 },
  right: { color: '#f783ac', label: '→', y: 3.2 },
  jump: { color: '#69db7c', label: '↑', y: 4.4 },
  crouch: { color: '#ffd43b', label: '↓', y: 2.0 },
  kick: { color: '#ff922b', label: 'K', y: 3.2 },
};

export const BPM = 116;
const BEAT = 60 / BPM;
const SONG_BEATS = 160;
const LEAD = 4 * BEAT;
const SPEED = 4.2; // metres per beat on screen
const HIT_X = -4;
export const PERFECT = 0.09;
export const GOOD = 0.19;

interface Note {
  id: number;
  move: Move;
  /** Beat time in seconds. */
  t: number;
  hit: 'perfect' | 'good' | 'miss' | null;
}

/**
 * Dance-Off: moves arrive on the beat and the streamer performs them (step left/right, jump,
 * squat, kick: with the body on camera, or keys / pad / touch). Timing is judged perfect / good /
 * miss with combo multipliers; chat builds hype for a x2; gifts start Fever (x2 more and lights).
 */
export class DanceOffGame extends BaseGame {
  readonly info = {
    id: 'danceoff',
    title: tr('Dance-Off'),
    genre: tr('Rhythm'),
    icon: '🕺',
    art: 'linear-gradient(135deg,#5f3dc4,#f06595 55%,#ffd43b)',
    pitch: tr('Hit the moves on the beat. Best on camera with your whole body.'),
    chat: tr('!hype fills the hype meter (x2 when full)'),
    gifts: tr('Fever: double points and disco lights'),
    controls: tr('Left / right, jump, crouch, kick on the beat'),
    weapons: false,
  };

  notes: Note[] = [];
  score = 0;
  combo = 0;
  best = 0;
  perfects = 0;
  goods = 0;
  misses = 0;
  hype = 0;
  hypeOn = 0;
  fever = 0;
  readonly hypers = new Scores();
  private readonly cd = new Cooldowns(4);
  private nextId = 0;
  private prev = { move: 0, jump: false, crouch: false, kick: false };
  private anim: HeroAnim = 'idle';
  private animT = 0;
  private lastBeat = -1;
  private x = HIT_X;

  constructor(seed?: number) {
    super(seed);
    this.restart();
  }

  restart(): void {
    this.notes = [];
    this.score = this.combo = this.best = this.perfects = this.goods = this.misses = 0;
    this.hype = this.hypeOn = this.fever = 0;
    this.hypers.clear();
    this.time = -2 * BEAT * 2; // a short count-in
    this.lastBeat = -1;
    this.running = true;
    this.chart();
    this.emit({ type: 'banner', title: tr('Dance-Off!'), sub: tr('Hit the moves when they reach PIXPAKO'), tone: 'info' });
  }

  /** The chart: moves on beats, getting denser as the song goes on (seeded, so it's learnable). */
  private chart(): void {
    const moves: Move[] = ['left', 'right', 'jump', 'crouch', 'kick'];
    for (let b = 4; b < SONG_BEATS; b++) {
      const section = Math.floor(b / 32);
      const density = [0.35, 0.5, 0.65, 0.8, 0.9][Math.min(4, section)]!;
      if (b % 4 === 0 || this.rand() < density) {
        // Avoid back-to-back jumps (you have to land first).
        let move = moves[Math.floor(this.rand() * moves.length)]!;
        const last = this.notes.at(-1);
        if (last && last.move === 'jump' && move === 'jump' && b * BEAT - last.t < BEAT * 1.5) move = 'kick';
        this.notes.push({ id: this.nextId++, move, t: b * BEAT, hit: null });
      }
      // Half-beat flourishes in the late sections.
      if (section >= 3 && this.rand() < 0.25) this.notes.push({ id: this.nextId++, move: this.rand() < 0.5 ? 'left' : 'right', t: (b + 0.5) * BEAT, hit: null });
    }
    this.notes.sort((a, b) => a.t - b.t);
  }

  get multiplier(): number {
    const base = this.combo >= 50 ? 4 : this.combo >= 25 ? 3 : this.combo >= 10 ? 2 : 1;
    return base * (this.fever > 0 ? 2 : 1) * (this.hypeOn > 0 ? 2 : 1);
  }

  /** Judges a performed move against the closest unhit note of that move. */
  judge(move: Move, at = this.time): 'perfect' | 'good' | null {
    let best: Note | null = null;
    for (const n of this.notes) {
      if (n.hit || n.move !== move) continue;
      if (Math.abs(n.t - at) <= GOOD && (!best || Math.abs(n.t - at) < Math.abs(best.t - at))) best = n;
    }
    if (!best) return null;
    const off = Math.abs(best.t - at);
    best.hit = off <= PERFECT ? 'perfect' : 'good';
    this.combo++;
    this.best = Math.max(this.best, this.combo);
    const pts = (best.hit === 'perfect' ? 300 : 100) * this.multiplier;
    this.score += pts;
    if (best.hit === 'perfect') this.perfects++;
    else this.goods++;
    const y = MOVE_STYLE[move].y;
    this.popup(HIT_X, y + 0.8, best.hit === 'perfect' ? tr("PERFECT +{pts}", { pts }) : tr("GOOD +{pts}", { pts }), best.hit === 'perfect' ? 'gold' : 'good');
    this.emit({ type: 'burst', x: HIT_X, y, kind: 'sparkle', color: MOVE_STYLE[move].color });
    this.sfx(best.hit === 'perfect' ? 'perfect' : 'pop');
    if (this.combo > 0 && this.combo % 25 === 0) {
      this.emit({ type: 'banner', title: tr("{combo} combo!", { combo: this.combo }), sub: `x${this.multiplier}`, tone: 'gold' });
      this.sfx('combo');
    }
    this.anim = move === 'jump' ? 'jump' : move === 'crouch' ? 'crouch' : move === 'kick' ? 'kick' : this.combo >= 8 ? 'dance' : 'walk';
    this.animT = 0.35;
    return best.hit;
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    if (this.fever > 0) this.fever -= dt;
    if (this.hypeOn > 0) this.hypeOn -= dt;
    if (this.animT > 0) this.animT -= dt;
    else this.anim = this.combo >= 8 ? 'dance' : 'idle';

    // The beat: a click every beat, accented on the bar (the game's own groove).
    const beat = Math.floor(this.time / BEAT);
    if (beat !== this.lastBeat && this.time >= 0) {
      this.lastBeat = beat;
      this.sfx(beat % 4 === 0 ? 'kick' : 'tick');
    }

    // Input edges.
    const c = input.controls;
    const moveNow = c.move > 0.5 ? 1 : c.move < -0.5 ? -1 : 0;
    if (moveNow !== 0 && moveNow !== this.prev.move) this.judge(moveNow > 0 ? 'right' : 'left');
    if (c.jump && !this.prev.jump) this.judge('jump');
    if (c.crouch && !this.prev.crouch) this.judge('crouch');
    if (c.kick && !this.prev.kick) this.judge('kick');
    this.prev = { move: moveNow, jump: c.jump, crouch: c.crouch, kick: c.kick };
    this.x += ((moveNow * 0.8 + HIT_X) - this.x) * Math.min(1, dt * 10);

    // Misses.
    for (const n of this.notes) {
      if (!n.hit && this.time - n.t > GOOD) {
        n.hit = 'miss';
        this.misses++;
        if (this.combo >= 10) this.popup(HIT_X, 5.2, tr('Combo lost'), 'bad');
        this.combo = 0;
        this.anim = 'hurt';
        this.animT = 0.3;
        this.sfx('miss');
      }
    }

    if (this.time > SONG_BEATS * BEAT + 1) {
      const total = this.perfects + this.goods + this.misses || 1;
      const acc = Math.round(((this.perfects + this.goods * 0.5) / total) * 100);
      const grade = acc >= 95 ? 'S' : acc >= 85 ? 'A' : acc >= 70 ? 'B' : acc >= 50 ? 'C' : 'D';
      this.finish(tr("Grade {grade}", { grade }), [tr("Score {v}", { v: this.score.toLocaleString('en-US') }), tr("Accuracy {acc}% · best combo {best}", { acc, best: this.best }), tr("{perfects} perfect · {goods} good · {misses} miss", { perfects: this.perfects, goods: this.goods, misses: this.misses })], acc >= 70);
    }
  }

  chat(user: string, text: string): boolean {
    const { cmd } = command(text);
    if (cmd !== 'hype') return false;
    const name = cleanName(user);
    if (this.running && this.cd.take(name, this.time)) {
      this.hypers.add(name, 1);
      if (this.hypeOn <= 0) {
        this.hype = Math.min(1, this.hype + 0.08);
        if (this.hype >= 1) {
          this.hype = 0;
          this.hypeOn = 10;
          this.emit({ type: 'banner', title: tr('HYPE x2!'), sub: tr('Chat filled the meter'), tone: 'gold' });
          this.sfx('combo');
        }
      }
    }
    return true;
  }

  gift(r: GiftResult): void {
    const secs = [4, 8, 12, 18, 25][Math.min(4, r.tierIndex)]!;
    this.fever = Math.max(this.fever, 0) + secs;
    this.emit({ type: 'banner', title: tr('FEVER!'), sub: tr("{v} · x2 for {secs}s", { v: cleanName(r.gift.user), secs }), tone: 'gold' });
    this.emit({ type: 'burst', x: 0, y: 4, kind: r.tierIndex >= 2 ? 'fireworks' : 'sparkle', color: '#f783ac', size: 3 + r.tierIndex });
    this.sfx('combo');
  }

  render(): RenderModel {
    const boxes: BoxModel[] = [];
    const markers: MarkerModel[] = [];
    for (const n of this.notes) {
      const dtBeat = (n.t - this.time) / BEAT;
      if (dtBeat > LEAD / BEAT + 0.5 || (n.hit && n.hit !== 'miss' && dtBeat < -0.1) || dtBeat < -1.5) continue;
      const st = MOVE_STYLE[n.move];
      const x = HIT_X + dtBeat * SPEED;
      boxes.push({ id: `n${n.id}`, x, y: st.y, w: 0.9, h: 0.9, d: 0.3, color: n.hit === 'miss' ? '#495057' : st.color, glow: n.hit === 'miss' ? 0 : 0.8, label: st.label, labelClass: 'pp-note' });
    }
    // Hit frame: where moves must be hit.
    for (const m of ['jump', 'left', 'crouch'] as const) {
      const st = MOVE_STYLE[m];
      boxes.push({ id: `frame${m}`, x: HIT_X, y: st.y, w: 1.15, h: 1.15, d: 0.1, color: '#ffffff', opacity: 0.18 });
    }
    const beatPhase = this.time >= 0 ? (this.time % BEAT) / BEAT : 0;
    markers.push({ id: 'pulse', x: HIT_X, y: 0.02, r: 1.6 + (1 - beatPhase) * 0.5, color: this.fever > 0 ? '#f783ac' : '#4dabf7', fill: 1 - beatPhase });
    // Disco floor during fever.
    if (this.fever > 0 || this.hypeOn > 0) {
      for (let i = -5; i <= 5; i++) {
        const on = (i + Math.floor(this.time / BEAT)) % 2 === 0;
        boxes.push({ id: `tile${i}`, x: i * 2, y: 0.02, z: 0.6, w: 1.9, h: 0.04, d: 1.9, color: on ? '#f783ac' : '#5f3dc4', glow: 0.6, flat: true });
      }
    }
    return {
      camera: { x: 0, y: 3, dist: 16 },
      arena: { width: 26 },
      actors: [{ id: 'hero', x: this.x, y: this.anim === 'jump' ? 0.5 : 0, anim: this.anim, facing: 1, label: 'PIXPAKO', labelClass: 'is-hero' }],
      boxes,
      markers,
      scenery: { kind: 'disco', energy: this.fever > 0 ? 1 : Math.min(0.7, this.combo / 20) },
    };
  }

  hud(): HudModel {
    return {
      stats: [
        { label: tr('Score'), value: this.score.toLocaleString('en-US') },
        { label: tr('Combo'), value: String(this.combo) },
        { label: tr('Multiplier'), value: `x${this.multiplier}` },
        { label: tr('Song'), value: clock(Math.max(0, SONG_BEATS * BEAT - this.time)) },
      ],
      bars: [
        this.hypeOn > 0
          ? { label: tr('HYPE x2'), value: this.hypeOn / 10, color: 'linear-gradient(90deg,#ffd43b,#ff922b)' }
          : { label: tr('Hype'), value: this.hype, color: 'linear-gradient(90deg,#4dabf7,#f783ac)', right: tr('chat: !hype') },
        ...(this.fever > 0 ? [{ label: tr('FEVER'), value: Math.min(1, this.fever / 25), color: 'linear-gradient(90deg,#f783ac,#ffd43b)', right: `${Math.ceil(this.fever)}s` }] : []),
      ],
      board: { title: tr('Hype crew'), rows: this.hypers.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      center: this.time < 0 ? { title: String(Math.ceil(-this.time / BEAT / 2)), sub: tr('Get ready') } : null,
      chatHint: tr('Chat: !hype to fill the meter (x2 points when full)'),
    };
  }
}
