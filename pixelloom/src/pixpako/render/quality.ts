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
}

export const TIERS: Readonly<Record<Tier, TierSettings>> = Object.freeze({
  0: { label: tr('Low'), pixelRatio: 1, shadows: false, shadowMapSize: 512, snow: 0.3, racerShadows: false, fullRateRacers: 4 },
  1: { label: tr('Medium'), pixelRatio: 1.5, shadows: true, shadowMapSize: 1024, snow: 0.6, racerShadows: false, fullRateRacers: 8 },
  2: { label: tr('High'), pixelRatio: 2, shadows: true, shadowMapSize: 2048, snow: 1, racerShadows: true, fullRateRacers: 30 },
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

/**
 * Watches frame times and steps the quality tier down when the game can't hold ~48 fps, and back
 * up (never above the device's starting tier) when there's plenty of headroom. Hysteresis and a
 * cooldown stop it from flickering between tiers.
 */
export class AdaptiveQuality {
  tier: Tier;
  private avg = 16.7;
  private slowFor = 0;
  private fastFor = 0;
  private cooldown = 0;

  constructor(
    start: Tier,
    private readonly max: Tier = start,
    readonly opts = { slowMs: 21, fastMs: 12.5, downAfter: 2, upAfter: 10, cooldown: 4 },
  ) {
    this.tier = start;
  }

  /** Feed each frame's duration (ms). Returns the new tier when it changes. */
  sample(frameMs: number): Tier | null {
    // Ignore stalls (tab switches, GC pauses, loading): they say nothing about steady speed.
    if (!(frameMs > 0) || frameMs > 120) return null;
    const dt = frameMs / 1000;
    this.avg += (frameMs - this.avg) * Math.min(1, dt * 3);
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return null;
    }
    const { slowMs, fastMs, downAfter, upAfter } = this.opts;
    this.slowFor = this.avg > slowMs ? this.slowFor + dt : 0;
    this.fastFor = this.avg < fastMs ? this.fastFor + dt : 0;
    if (this.slowFor > downAfter && this.tier > 0) return this.change((this.tier - 1) as Tier);
    if (this.fastFor > upAfter && this.tier < this.max) return this.change((this.tier + 1) as Tier);
    return null;
  }

  private change(t: Tier): Tier {
    this.tier = t;
    this.slowFor = this.fastFor = 0;
    this.cooldown = this.opts.cooldown;
    return t;
  }
}
