import { tr } from '../../i18n';
/** 0 = low (old/budget phones), 1 = medium (most phones and tablets), 2 = high (computers). */
export type Tier = 0 | 1 | 2;

export interface TierSettings {
  label: string;
  /** Cap on devicePixelRatio for the canvas. */
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Fraction of snowflakes drawn. */
  snow: number;
  /** Chat racers cast shadows. */
  racerShadows: boolean;
  /** Racers whose animation updates every frame; the rest update at half rate. */
  fullRateRacers: number;
  /** Image-based light from the sky (an extra cube-map lookup per pixel on every lit surface). */
  environment: boolean;
  /** Generated normal and roughness maps on rock, snow, ice and wood. */
  surfaceMaps: boolean;
}

export const TIERS: Readonly<Record<Tier, TierSettings>> = Object.freeze({
  0: { label: tr('Low'), pixelRatio: 1, shadows: false, shadowMapSize: 512, snow: 0.3, racerShadows: false, fullRateRacers: 4, environment: false, surfaceMaps: false },
  1: { label: tr('Medium'), pixelRatio: 1.5, shadows: true, shadowMapSize: 1024, snow: 0.6, racerShadows: false, fullRateRacers: 8, environment: true, surfaceMaps: true },
  2: { label: tr('High'), pixelRatio: 2, shadows: true, shadowMapSize: 2048, snow: 1, racerShadows: true, fullRateRacers: 30, environment: true, surfaceMaps: true },
});

export interface DeviceHints {
  /** Touch-first device (phones, tablets). */
  coarse: boolean;
  /** navigator.deviceMemory in GB (Chrome / Edge / Android only). */
  memoryGb?: number;
  /** navigator.hardwareConcurrency. */
  cores?: number;
}

/** A starting tier from what the browser tells us; the AdaptiveQuality controller adjusts from there. */
export function initialTier(h: DeviceHints): Tier {
  const mem = h.memoryGb;
  const cores = h.cores ?? 4;
  if ((mem !== undefined && mem <= 2) || cores <= 2) return 0;
  if (h.coarse) return mem !== undefined && mem <= 3 ? 0 : 1;
  if (mem !== undefined && mem <= 4) return 1;
  return 2;
}

/** Phones and low tiers load the 1024 px character (~17 MB of GPU textures instead of ~67 MB). */
export const useLiteCharacter = (h: DeviceHints, tier: Tier): boolean => h.coarse || tier === 0;

export function readDeviceHints(): DeviceHints {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    coarse: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
    memoryGb: nav.deviceMemory,
    cores: nav.hardwareConcurrency,
  };
}

/** Common display refresh intervals (ms): 144, 120, 90, 75 and 60 Hz. */
const REFRESH_MS = [1000 / 144, 1000 / 120, 1000 / 90, 1000 / 75, 1000 / 60] as const;
/** Recent samples used to read the current fastest steady frame (about 2 s at 60 Hz). */
const REFRESH_WINDOW = 120;

/**
 * Watches frame times and steps the quality tier down when the game can't hold ~48 fps, and back
 * up (never above the device's starting tier) when it runs at the display's full refresh rate.
 * Hysteresis and a cooldown stop it from flickering between tiers; if it has to step down again
 * soon after stepping up, the next attempt waits twice as long.
 *
 * Feed it the real interval between animation frames, uncapped: stalls over 120 ms are ignored.
 */
export class AdaptiveQuality {
  tier: Tier;
  private avg = 16.7;
  private slowFor = 0;
  private fastFor = 0;
  private cooldown = 0;
  /** Recent frame intervals, for the refresh estimate. */
  private readonly recent: number[] = [];
  /**
   * Fastest steady frame interval seen: drops at once to a faster reading, drifts back up only
   * slowly (minutes), so a 120 Hz screen running at 60 fps is still known to be a 120 Hz screen.
   */
  private fastest = 1000 / 60;
  private since = 0;
  /** Seconds of steady play so far (stalls excluded). */
  private clock = 0;
  /** When the last step up happened (clock seconds), and how long the next step up must wait. */
  private lastUpAt = Number.NEGATIVE_INFINITY;
  private upWait: number;

  constructor(
    start: Tier,
    private readonly max: Tier = start,
    readonly opts = { slowMs: 21, downAfter: 2, upAfter: 10, cooldown: 4, backoffWindow: 20, maxUpWait: 160, refreshSlack: 1.15 },
  ) {
    this.tier = start;
    this.upWait = opts.upAfter;
  }

  /**
   * The display's refresh interval: frames can't arrive faster than vsync, so the fastest recent
   * frames give it away. Snapped to a standard rate and never slower than 60 Hz, so a device stuck
   * at 30 fps isn't mistaken for a 30 Hz screen running at full speed.
   */
  get refreshMs(): number {
    return REFRESH_MS.find((r) => this.fastest <= r * 1.08) ?? REFRESH_MS[REFRESH_MS.length - 1];
  }

  /** Updates the fastest-frame estimate from the recent window's 10th percentile (ignores one-off jitter). */
  private trackRefresh(): void {
    if (this.recent.length < 30) return;
    const sorted = [...this.recent].sort((a, b) => a - b);
    const p10 = sorted[Math.floor(sorted.length * 0.1)]!;
    this.fastest = p10 < this.fastest ? p10 : this.fastest + (p10 - this.fastest) * 0.0045; // run every 15 frames
  }

  /** Feed each frame's real duration (ms). Returns the new tier when it changes. */
  sample(frameMs: number): Tier | null {
    // Ignore stalls (tab switches, GC pauses, loading): they say nothing about steady speed.
    if (!(frameMs > 0) || frameMs > 120) return null;
    const dt = frameMs / 1000;
    this.clock += dt;
    this.recent.push(frameMs);
    if (this.recent.length > REFRESH_WINDOW) this.recent.shift();
    if (++this.since >= 15) {
      this.since = 0;
      this.trackRefresh();
    }
    this.avg += (frameMs - this.avg) * Math.min(1, dt * 3);
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return null;
    }
    const { slowMs, downAfter, maxUpWait, refreshSlack, backoffWindow, upAfter } = this.opts;
    // Staying up for a good while after a step up resets the back-off.
    if (this.upWait > upAfter && this.clock - this.lastUpAt > backoffWindow * 3) this.upWait = upAfter;
    this.slowFor = this.avg > slowMs ? this.slowFor + dt : 0;
    this.fastFor = this.avg <= this.refreshMs * refreshSlack ? this.fastFor + dt : 0;
    if (this.slowFor > downAfter && this.tier > 0) {
      // Dropping again soon after a step up: wait longer before the next try.
      if (this.clock - this.lastUpAt < backoffWindow) this.upWait = Math.min(maxUpWait, this.upWait * 2);
      return this.change((this.tier - 1) as Tier);
    }
    if (this.fastFor > this.upWait && this.tier < this.max) {
      this.lastUpAt = this.clock;
      return this.change((this.tier + 1) as Tier);
    }
    return null;
  }

  private change(t: Tier): Tier {
    this.tier = t;
    this.slowFor = this.fastFor = 0;
    this.cooldown = this.opts.cooldown;
    return t;
  }
}
