import type { MotionProfile, MotionReading, MoveName } from './motion';
import { tr } from '../../i18n';

/** One prompt in the setup check. */
export interface CheckStep {
  id: string;
  prompt: string;
  /** Seconds the player gets for this step. */
  seconds: number;
  /** The move that passes the step (null = hold still: passes if nothing is detected). */
  expect: MoveName | null;
  /** How many separate times the move must start (e.g. 2 jumps). */
  times: number;
  /** Moves that must NOT appear during the step (false triggers). */
  forbid: MoveName[];
}

export const CHECK_STEPS: Readonly<Record<MotionProfile, readonly CheckStep[]>> = Object.freeze({
  stand: [
    { id: 'still', prompt: tr('Stand still'), seconds: 3, expect: null, times: 0, forbid: ['Left', 'Right', 'Jump', 'Squat', 'Kick', 'Punch'] },
    { id: 'right', prompt: tr('Step to your right, then back'), seconds: 4, expect: 'Right', times: 1, forbid: ['Left'] },
    { id: 'left', prompt: tr('Step to your left, then back'), seconds: 4, expect: 'Left', times: 1, forbid: ['Right'] },
    { id: 'jump', prompt: tr('Jump twice'), seconds: 5, expect: 'Jump', times: 2, forbid: ['Squat'] },
    { id: 'squat', prompt: tr('Squat and hold it'), seconds: 4, expect: 'Squat', times: 1, forbid: ['Jump'] },
    { id: 'kick', prompt: tr('Raise a knee (or punch sideways)'), seconds: 4, expect: 'Kick', times: 1, forbid: ['Jump'] },
    { id: 'block', prompt: tr('Hands up in front of your face'), seconds: 3, expect: 'Block', times: 1, forbid: [] },
    { id: 'dance', prompt: tr('Both hands above your head'), seconds: 3, expect: 'Dance', times: 1, forbid: [] },
  ],
  seat: [
    { id: 'still', prompt: tr('Sit still'), seconds: 3, expect: null, times: 0, forbid: ['Left', 'Right', 'Jump', 'Duck', 'Punch'] },
    { id: 'right', prompt: tr('Lean to your right, then back'), seconds: 4, expect: 'Right', times: 1, forbid: ['Left'] },
    { id: 'left', prompt: tr('Lean to your left, then back'), seconds: 4, expect: 'Left', times: 1, forbid: ['Right'] },
    { id: 'jump', prompt: tr('Raise one hand, twice'), seconds: 5, expect: 'Jump', times: 2, forbid: [] },
    { id: 'duck', prompt: tr('Duck down and hold it'), seconds: 4, expect: 'Duck', times: 1, forbid: [] },
    { id: 'kick', prompt: tr('Punch out to the side'), seconds: 4, expect: 'Punch', times: 1, forbid: [] },
    { id: 'block', prompt: tr('Hands up in front of your face'), seconds: 3, expect: 'Block', times: 1, forbid: [] },
    { id: 'dance', prompt: tr('Both hands above your head'), seconds: 3, expect: 'Dance', times: 1, forbid: [] },
  ],
});

/** Kick and punch both trigger a kick, so either passes a "Kick" step. */
const same = (seen: MoveName, want: MoveName): boolean => seen === want || (want === 'Kick' && seen === 'Punch');

export interface StepResult {
  step: CheckStep;
  /** Times the expected move started. */
  count: number;
  /** Forbidden moves that showed up. */
  wrong: MoveName[];
  passed: boolean;
}

export interface CheckState {
  /** Index of the current step, or steps.length when finished. */
  index: number;
  step: CheckStep | null;
  /** Seconds left in the current step. */
  left: number;
  results: StepResult[];
  done: boolean;
}

/** A short warm-up before the first prompt so the player can get into position. */
const LEAD_IN = 2;

/**
 * Guided "check my moves" routine: prompts each move, counts how often it is detected, and flags
 * false triggers. Pure (time is passed in) so it can be tested and used to label recordings.
 */
export class SetupCheck {
  readonly steps: readonly CheckStep[];
  private start = -1;
  private index = 0;
  private stepStart = 0;
  private counts = 0;
  private wrong = new Set<MoveName>();
  private prev = new Set<MoveName>();
  private stillOk = true;
  readonly results: StepResult[] = [];
  /** Absolute time window of every step (for labelling recordings). */
  readonly windows: { id: string; expect: MoveName | null; times: number; forbid: MoveName[]; from: number; to: number }[] = [];

  constructor(profile: MotionProfile) {
    this.steps = CHECK_STEPS[profile];
  }

  /** Feed every reading; returns the state to show. */
  update(r: MotionReading | null, t: number): CheckState {
    if (this.start < 0) {
      this.start = t;
      this.stepStart = t + LEAD_IN;
    }
    if (this.index >= this.steps.length) return this.state(t);
    if (t < this.stepStart) return this.state(t);

    const step = this.steps[this.index]!;
    const moves = new Set(r?.status === 'ready' ? r.moves : []);
    for (const m of moves) {
      if (step.expect && same(m, step.expect) && ![...this.prev].some((p) => same(p, step.expect!))) this.counts++;
      if (step.forbid.includes(m)) this.wrong.add(m);
    }
    if (!step.expect && moves.size) this.stillOk = false;
    this.prev = moves;

    const passedEarly = step.expect !== null && this.counts >= step.times && this.wrong.size === 0;
    if (t - this.stepStart >= step.seconds || passedEarly) this.finishStep(t);
    return this.state(t);
  }

  private finishStep(t: number): void {
    const step = this.steps[this.index]!;
    const passed = step.expect === null ? this.stillOk && this.wrong.size === 0 : this.counts >= step.times && this.wrong.size === 0;
    this.results.push({ step, count: this.counts, wrong: [...this.wrong], passed });
    this.windows.push({ id: step.id, expect: step.expect, times: step.times, forbid: step.forbid, from: this.stepStart, to: t });
    this.index++;
    // A breath between prompts.
    this.stepStart = t + 0.8;
    this.counts = 0;
    this.wrong = new Set();
    this.prev = new Set();
    this.stillOk = true;
  }

  private state(t: number): CheckState {
    const done = this.index >= this.steps.length;
    const step = done ? null : this.steps[this.index]!;
    const left = step ? Math.max(0, step.seconds - Math.max(0, t - this.stepStart)) : 0;
    return { index: this.index, step: t < this.stepStart && step ? { ...step, prompt: tr("Get ready: {prompt}", { prompt: step.prompt }) } : step, left, results: this.results, done };
  }
}

/** Plain-language advice from the results. */
export function adviceFor(results: readonly StepResult[]): string[] {
  const tips: string[] = [];
  const failed = (id: string): StepResult | undefined => results.find((r) => r.step.id === id && !r.passed);
  if (failed('still')) tips.push(tr('Moves were detected while you stood still: try lowering the sensitivity, or improve the lighting.'));
  if (failed('right') || failed('left')) tips.push(tr('Sideways moves were missed: take a bigger step, or raise the sensitivity.'));
  const jump = failed('jump');
  if (jump) {
    tips.push(
      jump.wrong.includes('Squat')
        ? tr('Your jumps were read as squats: jump a little quicker, with a smaller dip before take-off.')
        : tr('Jumps were missed: make sure your hips stay in view when you land, or raise the sensitivity.'),
    );
  }
  if (failed('squat') || failed('duck')) tips.push(tr('Squats were missed: bend a little lower and hold it for half a second.'));
  if (failed('kick')) tips.push(tr('Kicks were missed: lift your knee to hip height, or punch straight out to the side.'));
  if (failed('block')) tips.push(tr('Blocks were missed: keep both hands close together in front of your face.'));
  if (failed('dance')) tips.push(tr('Dances were missed: raise both hands clearly above your head for half a second.'));
  return tips;
}
