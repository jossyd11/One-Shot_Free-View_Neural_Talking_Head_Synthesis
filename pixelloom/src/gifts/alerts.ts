import type { GiftResult } from './GiftEngine';

export interface Alert {
  result: GiftResult;
  /** Total units across merged gifts (5 Roses + 7 Roses = 12). */
  combo: number;
  /** How many gift events were merged into this alert. */
  times: number;
  /** Total cents across the merged gifts. */
  cents: number;
  shownAt: number;
  /** ms on screen. */
  duration: number;
}

/** Gifts below this tier index only go to the feed (no centre banner). */
export const BANNER_TIER = 2;
/** Same supporter, same gift, within this window: merged into one alert. */
export const COMBO_MS = 4000;
const MAX_QUEUE = 30;

/**
 * Paces the big on-screen alerts so a burst of gifts is shown one at a time (bigger gifts stay
 * longer), and merges quick repeats from the same supporter into one combo alert instead of
 * stacking up. Small gifts skip the queue (they show in the feed).
 */
export class AlertQueue {
  current: Alert | null = null;
  private queue: Alert[] = [];

  /** Returns true if the gift gets (or joins) a banner. */
  push(r: GiftResult, now: number): boolean {
    if (r.tierIndex < BANNER_TIER && !r.goalReached) return false;
    const same = (a: Alert | null): boolean =>
      !!a && a.result.gift.user === r.gift.user && a.result.gift.label.replace(/ x\d+$/, '') === r.gift.label.replace(/ x\d+$/, '') && now - a.shownAt < COMBO_MS;
    const target = same(this.current) ? this.current : this.queue.find((a) => same(a)) ?? null;
    if (target) {
      target.combo += r.gift.count;
      target.times++;
      target.cents += r.gift.cents;
      if (r.tierIndex > target.result.tierIndex) target.result = r;
      // A growing combo stays up a little longer.
      target.duration = Math.min(target.duration + 800, 9000);
      return true;
    }
    const alert: Alert = { result: r, combo: r.gift.count, times: 1, cents: r.gift.cents, shownAt: now, duration: 3000 + r.tierIndex * 1200 + (r.goalReached ? 2000 : 0) };
    if (this.queue.length >= MAX_QUEUE) this.queue.shift();
    this.queue.push(alert);
    return true;
  }

  /** Advances the queue; returns the alert to show now (or null). */
  update(now: number): Alert | null {
    if (this.current && now - this.current.shownAt >= this.current.duration) this.current = null;
    if (!this.current && this.queue.length) {
      // Biggest waiting gift first, so a big gift isn't buried behind many small ones.
      this.queue.sort((a, b) => b.result.tierIndex - a.result.tierIndex || a.shownAt - b.shownAt);
      this.current = this.queue.shift()!;
      this.current.shownAt = now;
    }
    return this.current;
  }

  get waiting(): number {
    return this.queue.length;
  }

  clear(): void {
    this.current = null;
    this.queue = [];
  }
}

/**
 * The banner text for an alert: named gifts (TikTok, YouTube Jewels) add up their units
 * ("Rose x12"); everything else says how many times it was sent ("1000 bits ×2").
 */
export function alertLabel(a: Alert): string {
  const g = a.result.gift;
  if ((g.kind === 'coins' || g.kind === 'jewels') && g.giftName) return a.combo > 1 ? `${g.giftName} x${a.combo}` : g.giftName;
  return a.times > 1 ? `${g.label} ×${a.times}` : g.label;
}
