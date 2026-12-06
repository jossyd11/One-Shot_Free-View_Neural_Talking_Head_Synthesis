import type { GiftResult } from '../../../gifts/GiftEngine';
import { BaseGame, cleanName, Scores } from '../base';
import type { ArcadeInput, BoxModel, HudModel, RenderModel } from '../types';
import { QUESTIONS, type Question } from './quizBank';
import { tr } from '../../../i18n';

const ASK = 16;
const REVEAL = 4.5;
export const ROUND_QUESTIONS = 10;
const LETTERS = ['A', 'B', 'C', 'D'] as const;
const PLATFORM_X = [-6, -2, 2, 6];
const COLORS = ['#4dabf7', '#ffd43b', '#69db7c', '#f783ac'];

/**
 * Pako Quiz: PIXPAKO hosts a 10-question round. Chat answers a / b / c / d (first answer counts,
 * faster answers score more); the streamer walks PIXPAKO onto an answer platform. Gifts give a
 * 50/50 for everyone, double points for the gifter, or a golden question (triple for all).
 */
export class QuizGame extends BaseGame {
  readonly info = {
    id: 'quiz',
    title: tr('Pako Quiz'),
    genre: tr('Trivia'),
    icon: '❓',
    art: 'linear-gradient(135deg,#1864ab,#7048e8 55%,#e599f7)',
    pitch: tr('Streamer vs chat trivia. Stand on your answer.'),
    chat: tr('Type a, b, c or d (faster = more points)'),
    gifts: tr('50/50 for everyone, double points, golden question'),
    controls: tr('Walk PIXPAKO onto an answer platform before time runs out'),
    weapons: false,
  };

  phase: 'ask' | 'reveal' = 'ask';
  phaseT = 0;
  index = 0;
  question: Question = QUESTIONS[0]!;
  answers = new Map<string, { pick: number; t: number }>();
  counts = [0, 0, 0, 0];
  removed = new Set<number>();
  double = new Set<string>();
  golden = false;
  streamerScore = 0;
  streamerRight = 0;
  readonly scores = new Scores();
  heroX = 0;
  private order: Question[] = [];

  constructor(seed?: number) {
    super(seed);
    this.restart();
  }

  restart(): void {
    // Shuffle the bank (seeded) and take a round.
    this.order = [...QUESTIONS];
    for (let i = this.order.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [this.order[i], this.order[j]] = [this.order[j]!, this.order[i]!];
    }
    this.index = -1;
    this.scores.clear();
    this.streamerScore = this.streamerRight = 0;
    this.time = 0;
    this.running = true;
    this.next();
    this.emit({ type: 'banner', title: tr('Pako Quiz!'), sub: tr('Chat: type a, b, c or d'), tone: 'info' });
  }

  private next(): void {
    this.index++;
    if (this.index >= ROUND_QUESTIONS) {
      const top = this.scores.top(3);
      const chatBest = top[0]?.value ?? 0;
      const win = this.streamerScore >= chatBest;
      this.finish(win ? tr('PIXPAKO wins the quiz!') : tr("{v} wins the quiz!", { v: top[0]?.name ?? tr('Chat') }), [tr("PIXPAKO: {streamerRight}/{ROUND_QUESTIONS} right, {streamerScore} points", { streamerRight: this.streamerRight, ROUND_QUESTIONS, streamerScore: this.streamerScore }), ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value}`)], win);
      return;
    }
    this.question = this.order[this.index % this.order.length]!;
    this.answers = new Map();
    this.counts = [0, 0, 0, 0];
    this.removed = new Set();
    this.double = new Set();
    this.golden = false;
    this.phase = 'ask';
    this.phaseT = 0;
    this.sfx('tick');
  }

  /** Which platform PIXPAKO stands on (-1 if between). */
  get heroPick(): number {
    return PLATFORM_X.findIndex((x) => Math.abs(this.heroX - x) < 1.2);
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    this.phaseT += dt;
    if (this.phase === 'ask') {
      this.heroX = Math.max(-7.5, Math.min(7.5, this.heroX + input.controls.move * (input.controls.run ? 8 : 5) * dt));
      const left = ASK - this.phaseT;
      if (left < 5 && Math.ceil(left) !== Math.ceil(left + dt)) this.sfx('tick');
      if (this.phaseT >= ASK) this.reveal();
    } else if (this.phaseT >= REVEAL) this.next();
  }

  private reveal(): void {
    this.phase = 'reveal';
    this.phaseT = 0;
    const right = this.question.a;
    const mult = this.golden ? 3 : 1;
    let correct = 0;
    for (const [key, a] of this.answers) {
      if (a.pick !== right) continue;
      correct++;
      const speed = Math.max(0, 1 - a.t / ASK);
      const pts = Math.round((100 + 100 * speed) * mult * (this.double.has(key) ? 2 : 1));
      this.scores.add(this.nameOf.get(key) ?? key, pts);
    }
    const hp = this.heroPick;
    if (hp === right) {
      this.streamerRight++;
      this.streamerScore += 150 * mult;
      this.popup(PLATFORM_X[right]!, 3, tr("PIXPAKO +{v}", { v: 150 * mult }), 'gold');
      this.sfx('perfect');
    } else this.sfx('miss');
    this.emit({ type: 'burst', x: PLATFORM_X[right]!, y: 1, kind: 'sparkle', color: COLORS[right] });
    const total = this.answers.size;
    this.feed(tr("{v}: {v2} · {correct}/{total} chat got it", { v: LETTERS[right], v2: this.question.options[right], correct, total }));
  }

  private readonly nameOf = new Map<string, string>();

  chat(user: string, text: string): boolean {
    const t = text.trim().toLowerCase().replace(/^!/, '');
    const m = /^([abcd])\b/.exec(t);
    if (!m) return false;
    const pick = 'abcd'.indexOf(m[1]!);
    const name = cleanName(user);
    const key = name.toLowerCase();
    if (this.phase !== 'ask' || this.answers.has(key) || this.removed.has(pick)) return true;
    this.answers.set(key, { pick, t: this.phaseT });
    this.nameOf.set(key, name);
    this.counts[pick]!++;
    return true;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const t = r.tierIndex;
    if (this.phase !== 'ask') {
      this.feed(tr("{name}'s gift powers the next question", { name }), true);
    }
    if (t >= 1) this.double.add(name.toLowerCase());
    if (t >= 2 && this.removed.size === 0) {
      // 50/50: remove two wrong answers for everyone.
      const wrong = [0, 1, 2, 3].filter((i) => i !== this.question.a);
      for (let k = 0; k < 2; k++) this.removed.add(wrong.splice(Math.floor(this.rand() * wrong.length), 1)[0]!);
      for (const [key, a] of this.answers) if (this.removed.has(a.pick)) this.answers.delete(key);
      this.emit({ type: 'banner', title: `${name}: 50/50!`, sub: tr('Two wrong answers removed'), tone: 'gold' });
    }
    if (t >= 3) {
      this.golden = true;
      this.emit({ type: 'banner', title: tr("{name}: GOLDEN QUESTION", { name }), sub: tr('Triple points for everyone'), tone: 'gold' });
    }
    if (t === 1) this.popup(0, 4, tr("{name}: double points", { name }), 'gold');
    if (t >= 4 && this.phase === 'ask') this.phaseT = Math.min(this.phaseT, 2);
    this.sfx('coin');
  }

  render(): RenderModel {
    const boxes: BoxModel[] = PLATFORM_X.map((x, i) => {
      const right = this.phase === 'reveal' && i === this.question.a;
      const wrong = (this.phase === 'reveal' && i !== this.question.a) || this.removed.has(i);
      return {
        id: `p${i}`,
        x,
        y: 0.15,
        w: 3,
        h: 0.3,
        d: 2.6,
        color: wrong ? '#495057' : COLORS[i]!,
        glow: right ? 1 : this.heroPick === i ? 0.6 : 0.2,
        label: `${LETTERS[i]} · ${this.counts[i]}`,
        labelClass: 'pp-note',
      };
    });
    if (this.golden) boxes.push({ id: 'gold', x: 0, y: 6, w: 1.2, h: 1.2, d: 1.2, color: '#fab005', glow: 1, ry: this.time });
    const anim = this.phase === 'reveal' ? (this.heroPick === this.question.a ? 'dance' : 'hurt') : Math.abs(this.heroX - PLATFORM_X[Math.max(0, this.heroPick)]!) > 0.2 && this.heroPick < 0 ? 'walk' : 'idle';
    return {
      camera: { x: 0, y: 3.2, dist: 17 },
      arena: { width: 22 },
      actors: [{ id: 'hero', x: this.heroX, y: 0.3, anim, facing: 1, label: 'PIXPAKO', labelClass: 'is-hero' }],
      boxes,
      // The marquee chases while a question runs and lights up fully on the reveal.
      scenery: { kind: 'marquee', energy: this.phase === 'reveal' ? 1 : 0.3 },
    };
  }

  hud(): HudModel {
    const q = this.question;
    return {
      stats: [
        { label: tr('Question'), value: `${Math.min(this.index + 1, ROUND_QUESTIONS)}/${ROUND_QUESTIONS}` },
        { label: tr('Time'), value: this.phase === 'ask' ? `${Math.ceil(ASK - this.phaseT)}s` : '-' },
        { label: 'PIXPAKO', value: String(this.streamerScore) },
        { label: tr('Answers'), value: String(this.answers.size) },
      ],
      bars: [{ label: q.topic, value: this.phase === 'ask' ? 1 - this.phaseT / ASK : 0, color: 'linear-gradient(90deg,#7048e8,#e599f7)' }],
      board: { title: tr('Quiz leaders'), rows: this.scores.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      center: {
        title: q.q,
        sub: this.golden ? tr('Golden question: triple points') : undefined,
        options: q.options.map((text, i) => ({
          key: LETTERS[i]!,
          text,
          state: this.phase === 'reveal' ? (i === q.a ? 'right' : 'wrong') : this.removed.has(i) ? 'wrong' : this.heroPick === i ? 'picked' : '',
        })),
      },
      chatHint: tr('Chat: type a, b, c or d · first answer counts, faster scores more'),
    };
  }
}
