import type { Emotion, EmotionName } from '../tracking/types';

/**
 * Short-lived expression pulses (e.g. from "[happy]" in an AI reply):
 * ramp in, hold, then fade out. Time is injected (seconds) for determinism.
 */
export class EmotionTimeline {
  private name: EmotionName | null = null;
  private start = 0;

  constructor(
    private readonly attack = 0.25,
    private readonly hold = 2.8,
    private readonly release = 0.9,
    private readonly peak = 0.85,
  ) {}

  trigger(name: EmotionName, now: number): void {
    this.name = name;
    this.start = now;
  }

  clear(): void {
    this.name = null;
  }

  sample(now: number): Emotion | null {
    if (!this.name) return null;
    const t = now - this.start;
    let w: number;
    if (t < 0) w = 0;
    else if (t < this.attack) w = t / this.attack;
    else if (t < this.attack + this.hold) w = 1;
    else if (t < this.attack + this.hold + this.release) w = 1 - (t - this.attack - this.hold) / this.release;
    else {
      this.name = null;
      return null;
    }
    return { name: this.name, weight: w * this.peak };
  }
}
