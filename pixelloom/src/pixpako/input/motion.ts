import { OneEuroFilter } from '../../tracking/OneEuroFilter';
import { noControls, type Controls } from '../core/controls';

/** A MediaPipe image landmark: x, y in 0..1 of the frame (y down), visibility 0..1. */
export interface ImagePoint {
  x: number;
  y: number;
  visibility?: number;
}

/** 'stand' = full body in view (step, jump, squat, kick). 'seat' = desk play with the upper body. */
export type MotionProfile = 'stand' | 'seat';

export type MotionStatus = 'no-person' | 'step-back' | 'calibrating' | 'ready';

/** Moves the classifier reports (also the vocabulary of setup checks and recorded fixtures). */
export type MoveName = 'Left' | 'Right' | 'Run' | 'Jump' | 'Squat' | 'Duck' | 'Kick' | 'Punch' | 'Block' | 'Dance' | 'Climb';

export interface MotionReading {
  controls: Controls;
  status: MotionStatus;
  /** The moves seen this frame (for on-screen feedback). */
  moves: MoveName[];
  /** Body offset from the calibrated centre, in body units (+ = player's right). */
  offset: number;
  /** Body height change from calibration, in body units (+ = up). */
  lift: number;
  /** Upward speed of the body in body units per second. */
  rise: number;
  /** Advice when tracking quality is poor. */
  hint: 'low-light' | null;
}

const L = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lWrist: 15,
  rWrist: 16,
  lHip: 23,
  rHip: 24,
  lKnee: 25,
  rKnee: 26,
} as const;

/** Points the classifier uses (only these are filtered). */
const USED = [0, 11, 12, 15, 16, 23, 24, 25, 26] as const;

/**
 * Thresholds in body units (torso length standing, shoulder width seated), so distance to the
 * camera doesn't matter. "Sensitivity" divides the distance thresholds.
 */
export const MOTION = Object.freeze({
  minVisibility: 0.5,
  /** One Euro filter on normalised coordinates: steady when still, little lag when moving fast. */
  filterMinCutoff: 1.4,
  filterBeta: 6,
  calibrateSeconds: 0.8,
  /** Max wobble (body units) while calibrating. */
  stillness: 0.06,
  stand: {
    walk: 0.35,
    run: 0.9,
    /** Jump when the hips are this high, or already rising fast at jumpEarly. */
    jumpOn: 0.16,
    jumpEarly: 0.05,
    /** Upward speed (body units / s) that counts as a take-off. */
    riseOn: 1.3,
    /** A push this fast near standing height is a take-off even before the hips rise (saves a frame). */
    riseFast: 2.5,
    jumpOff: 0.07,
    crouchOn: 0.2,
    crouchOff: 0.1,
    /** A squat must be held this long; the quick dip before a jump is not a squat. */
    crouchHold: 0.22,
    kneeUp: 0.4,
    punch: 0.95,
  },
  seat: { walk: 0.22, run: 0.55, crouchOn: 0.22, crouchOff: 0.12, crouchHold: 0.15, punch: 1.1, handUp: 0.35 },
  danceHold: 0.4,
  /** Climbing: a wrist this far above the nose (body units) is a raised hand; below the shoulders it is down again. */
  climbHandUp: 0.15,
  /** A raise counts as a climb step once it has been the only raised hand this long (s): raising both (dance) never climbs. */
  climbSettle: 0.15,
  kickCooldown: 0.35,
  /** How fast the standing height follows slow drift (per second). */
  drift: 0.25,
  /** Recalibrate after the player was gone this long, or changed size (moved nearer/farther) this much. */
  lostRecalibrate: 2.5,
  sizeChange: 0.35,
  sizeChangeSeconds: 1,
  lowLightVisibility: 0.7,
});

interface Frame {
  cx: number;
  cy: number;
  unit: number;
}

/**
 * Turns body landmarks into game controls.
 *
 * Standing: step or lean left/right to walk (further = run), jump for real to jump, squat to
 * charge a power jump, raise a knee or punch sideways to kick, hands up in front of your face to
 * block, both hands above your head to dance.
 * Seated: lean to walk, raise one hand to jump, duck to charge, punch sideways to kick,
 * hands in front of your face to block, both hands up to dance.
 *
 * Coordinates are converted to square units with the frame's aspect ratio first: MediaPipe
 * normalises x by width and y by height, so a portrait phone camera would otherwise measure
 * sideways moves 1.8x differently from a landscape webcam.
 */
export class MotionClassifier {
  profile: MotionProfile;
  /** true when the camera image is shown mirrored (selfie view), the default. */
  mirror = true;
  /** 0.6 (needs bigger moves) .. 1.6 (reacts to smaller moves). */
  sensitivity = 1;

  private readonly fx = USED.map(() => new OneEuroFilter(MOTION.filterMinCutoff, MOTION.filterBeta));
  private readonly fy = USED.map(() => new OneEuroFilter(MOTION.filterMinCutoff, MOTION.filterBeta));
  private readonly p: ImagePoint[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  private base: Frame | null = null;
  private calib: Frame[] = [];
  private calibStart = 0;
  private jumping = false;
  private crouching = false;
  private crouchSince = -1;
  private bothUpSince = -1;
  private danced = false;
  private lastKick = -Infinity;
  /**
   * Set by the game while PIXPAKO is at or on a climbable. Then raising the left and right hand
   * in turn climbs one step each, and one raised hand is never a (seated) jump.
   */
  climbContext = false;
  /** Which hand is up for climbing (per hand), and which one climbed last (alternation). */
  private climbUp: [boolean, boolean] = [false, false];
  /** When each hand went up (s), and whether that raise has been counted. */
  private climbSince: [number, number] = [-1, -1];
  private climbCounted: [boolean, boolean] = [false, false];
  private lastClimbHand: 0 | 1 | -1 = -1;
  /** A kick fires once per knee raise / punch; it re-arms when the limb comes back. */
  private kickArmed = true;
  private lastT = 0;
  private lastSeen = -Infinity;
  private prevCy: number | null = null;
  private rise = 0;
  private resizedSince = -1;
  private dimSince = -1;

  constructor(profile: MotionProfile = 'stand') {
    this.profile = profile;
  }

  get calibrated(): boolean {
    return this.base !== null;
  }

  /** Forget the centre and standing height (e.g. after moving the camera). */
  recalibrate(): void {
    this.base = null;
    this.calib = [];
    this.jumping = this.crouching = false;
    this.crouchSince = -1;
    this.prevCy = null;
    this.rise = 0;
    this.resizedSince = -1;
  }

  setProfile(p: MotionProfile): void {
    if (p === this.profile) return;
    this.profile = p;
    this.recalibrate();
  }

  /**
   * @param points 33 MediaPipe image landmarks, or null when nobody is in view
   * @param t      capture time in seconds
   * @param aspect frame width / height
   */
  update(points: readonly ImagePoint[] | null, t: number, aspect = 4 / 3): MotionReading {
    const dt = Math.min(0.25, Math.max(1e-3, t - this.lastT));
    this.lastT = t;
    const out: MotionReading = { controls: noControls(), status: 'no-person', moves: [], offset: 0, lift: 0, rise: 0, hint: null };
    if (!points || points.length < 29) return this.lost(out, t);
    const p = this.filter(points, t, aspect);
    const seen = (i: number): boolean => (p[i]!.visibility ?? 1) >= MOTION.minVisibility;

    const needed = this.profile === 'stand' ? [L.lShoulder, L.rShoulder, L.lHip, L.rHip] : [L.lShoulder, L.rShoulder];
    if (!needed.every(seen)) {
      this.lost(out, t);
      out.status = seen(L.lShoulder) && seen(L.rShoulder) ? 'step-back' : 'no-person';
      return out;
    }
    // Back after being away for a while: they may be standing somewhere else now.
    if (t - this.lastSeen > MOTION.lostRecalibrate && this.base) this.recalibrate();
    this.lastSeen = t;

    const frame = this.frameOf(p);
    if (frame.unit < 0.02) return out;
    out.hint = this.lighting(needed.map((i) => p[i]!.visibility ?? 1), t);

    if (!this.base) {
      out.status = 'calibrating';
      this.calibrate(frame, t);
      return out;
    }
    const base = this.base;

    // Moved much nearer or farther from the camera: the old centre and height no longer apply.
    if (Math.abs(frame.unit / base.unit - 1) > MOTION.sizeChange) {
      if (this.resizedSince < 0) this.resizedSince = t;
      else if (t - this.resizedSince > MOTION.sizeChangeSeconds) {
        this.recalibrate();
        out.status = 'calibrating';
        return out;
      }
    } else this.resizedSince = -1;

    const sign = this.mirror ? -1 : 1;
    out.offset = (sign * (frame.cx - base.cx)) / base.unit;
    out.lift = (base.cy - frame.cy) / base.unit;
    if (this.prevCy !== null) {
      const r = (this.prevCy - frame.cy) / base.unit / dt;
      this.rise += (r - this.rise) * Math.min(1, dt * 20);
    }
    this.prevCy = frame.cy;
    out.rise = this.rise;
    out.status = 'ready';

    if (this.profile === 'stand') this.stand(p, out, seen, t);
    else this.seat(p, frame, out, seen, t);
    this.climbHands(p, out, seen, t);

    // Follow slow height drift while standing normally (camera tilt, leaning back in a chair).
    if (!this.jumping && !this.crouching && Math.abs(out.lift) < 0.08 && Math.abs(this.rise) < 0.3) {
      const k = Math.min(1, MOTION.drift * dt);
      base.cy += (frame.cy - base.cy) * k;
      base.unit += (frame.unit - base.unit) * k;
    }
    return out;
  }

  private lost(out: MotionReading, t: number): MotionReading {
    this.jumping = this.crouching = false;
    this.crouchSince = -1;
    this.prevCy = null;
    if (t - this.lastSeen > 0.5) for (const f of [...this.fx, ...this.fy]) f.reset();
    return out;
  }

  /** Copies the used points into square units (x scaled by the aspect ratio) and filters them. */
  private filter(points: readonly ImagePoint[], t: number, aspect: number): ImagePoint[] {
    USED.forEach((idx, k) => {
      const q = points[idx]!;
      const s = this.p[idx]!;
      s.x = this.fx[k]!.filter(q.x * aspect, t);
      s.y = this.fy[k]!.filter(q.y, t);
      s.visibility = q.visibility ?? 1;
    });
    return this.p;
  }

  private lighting(vis: number[], t: number): 'low-light' | null {
    const mean = vis.reduce((a, b) => a + b, 0) / vis.length;
    if (mean >= MOTION.lowLightVisibility) {
      this.dimSince = -1;
      return null;
    }
    if (this.dimSince < 0) this.dimSince = t;
    return t - this.dimSince > 1.5 ? 'low-light' : null;
  }

  private frameOf(p: readonly ImagePoint[]): Frame {
    const sx = (p[L.lShoulder]!.x + p[L.rShoulder]!.x) / 2;
    const sy = (p[L.lShoulder]!.y + p[L.rShoulder]!.y) / 2;
    if (this.profile === 'seat') {
      const w = Math.hypot(p[L.lShoulder]!.x - p[L.rShoulder]!.x, p[L.lShoulder]!.y - p[L.rShoulder]!.y);
      return { cx: sx, cy: sy, unit: w };
    }
    const hx = (p[L.lHip]!.x + p[L.rHip]!.x) / 2;
    const hy = (p[L.lHip]!.y + p[L.rHip]!.y) / 2;
    return { cx: hx, cy: hy, unit: Math.hypot(sx - hx, sy - hy) };
  }

  private calibrate(f: Frame, t: number): void {
    const c = this.calib;
    if (!c.length) this.calibStart = t;
    c.push(f);
    const u = c[0]!.unit;
    const wobble = Math.max(...c.map((g) => Math.max(Math.abs(g.cx - c[0]!.cx), Math.abs(g.cy - c[0]!.cy)))) / u;
    if (wobble > MOTION.stillness) {
      this.calib = [f];
      this.calibStart = t;
      return;
    }
    if (t - this.calibStart < MOTION.calibrateSeconds) return;
    const n = c.length;
    this.base = {
      cx: c.reduce((s, g) => s + g.cx, 0) / n,
      cy: c.reduce((s, g) => s + g.cy, 0) / n,
      unit: c.reduce((s, g) => s + g.unit, 0) / n,
    };
    this.calib = [];
    this.prevCy = null;
    this.rise = 0;
  }

  /** A distance threshold adjusted for sensitivity. */
  private th(v: number): number {
    return v / Math.min(1.6, Math.max(0.6, this.sensitivity));
  }

  private walk(out: MotionReading, walk: number, run: number): void {
    const o = out.offset;
    if (Math.abs(o) < this.th(walk)) return;
    out.controls.move = Math.sign(o);
    out.moves.push(o > 0 ? 'Right' : 'Left');
    if (Math.abs(o) >= this.th(run)) {
      out.controls.run = true;
      out.moves.push('Run');
    }
  }

  private kick(out: MotionReading, t: number, label: 'Kick' | 'Punch'): void {
    if (!this.kickArmed || t - this.lastKick < MOTION.kickCooldown) return;
    this.kickArmed = false;
    this.lastKick = t;
    out.controls.kick = true;
    out.moves.push(label);
  }

  /** Both hands above the head, held briefly, toggles a dance (once per raise). */
  private dance(out: MotionReading, bothUp: boolean, t: number): void {
    if (!bothUp) {
      this.bothUpSince = -1;
      this.danced = false;
      return;
    }
    if (this.bothUpSince < 0) this.bothUpSince = t;
    if (!this.danced && t - this.bothUpSince >= MOTION.danceHold) {
      this.danced = true;
      out.controls.dance = true;
      out.moves.push('Dance');
    }
  }

  /** Squat/duck with hysteresis and a minimum hold. */
  private crouch(out: MotionReading, on: number, off: number, hold: number, t: number, label: 'Squat' | 'Duck'): void {
    const down = this.crouchSince >= 0 ? out.lift < -this.th(off) : out.lift < -this.th(on);
    if (!down) {
      this.crouchSince = -1;
      this.crouching = false;
      return;
    }
    if (this.crouchSince < 0) this.crouchSince = t;
    this.crouching = t - this.crouchSince >= hold;
    if (this.crouching) {
      out.controls.crouch = true;
      out.moves.push(label);
    }
  }

  private stand(p: ImagePoint[], out: MotionReading, seen: (i: number) => boolean, t: number): void {
    const cfg = MOTION.stand;
    const u = this.base!.unit;
    this.walk(out, cfg.walk, cfg.run);

    // Take-off: high enough, or clearly on the way up (cuts ~2 camera frames of delay).
    const takeoff =
      out.lift > this.th(cfg.jumpOn) ||
      (out.lift > this.th(cfg.jumpEarly) && out.rise > cfg.riseOn) ||
      (out.lift > -0.05 && out.rise > cfg.riseFast);
    this.jumping = this.jumping ? out.lift > this.th(cfg.jumpOff) || out.rise > cfg.riseOn : takeoff;
    if (this.jumping) {
      this.crouchSince = -1;
      this.crouching = false;
      out.controls.jump = true;
      out.moves.push('Jump');
    } else this.crouch(out, cfg.crouchOn, cfg.crouchOff, cfg.crouchHold, t, 'Squat');

    const nose = p[L.nose]!;
    const shoulderY = (p[L.lShoulder]!.y + p[L.rShoulder]!.y) / 2;
    const wrists = [L.lWrist, L.rWrist].filter(seen).map((i) => p[i]!);
    const bothUp = wrists.length === 2 && wrists.every((w) => w.y < nose.y - 0.35 * u);
    this.dance(out, bothUp, t);

    const lw = p[L.lWrist]!;
    const rw = p[L.rWrist]!;
    const guard =
      !bothUp &&
      wrists.length === 2 &&
      wrists.every((w) => w.y < shoulderY + 0.05 * u && w.y > nose.y - 0.45 * u) &&
      Math.abs(lw.x - rw.x) < 0.55 * u;
    if (guard) {
      out.controls.block = true;
      out.moves.push('Block');
    }

    // Squatting (or the dip before a jump) brings hips and knees together, so kicks only count
    // when standing tall.
    if (!this.jumping && this.crouchSince < 0 && !guard) {
      const kneeUp = ([[L.lKnee, L.lHip], [L.rKnee, L.rHip]] as const).some(
        ([k, h]) => seen(k) && (p[k]!.y - p[h]!.y) / u < cfg.kneeUp,
      );
      const punch = this.punch(p, seen, this.th(cfg.punch) * u, 0.45 * u);
      if (kneeUp) this.kick(out, t, 'Kick');
      else if (punch) this.kick(out, t, 'Punch');
      else this.kickArmed = true;
    }
  }

  private seat(p: ImagePoint[], f: Frame, out: MotionReading, seen: (i: number) => boolean, t: number): void {
    const cfg = MOTION.seat;
    const u = this.base!.unit;
    this.walk(out, cfg.walk, cfg.run);
    this.crouch(out, cfg.crouchOn, cfg.crouchOff, cfg.crouchHold, t, 'Duck');

    const nose = p[L.nose]!;
    const up = [L.lWrist, L.rWrist].map((i) => seen(i) && p[i]!.y < nose.y - cfg.handUp * u);
    const bothUp = up[0]! && up[1]!;
    this.dance(out, bothUp, t);
    this.jumping = !bothUp && (up[0]! || up[1]!);
    if (this.jumping) {
      out.controls.jump = true;
      out.moves.push('Jump');
    }

    const lw = p[L.lWrist]!;
    const rw = p[L.rWrist]!;
    const guard =
      !this.jumping &&
      !bothUp &&
      seen(L.lWrist) &&
      seen(L.rWrist) &&
      [lw, rw].every((w) => Math.abs(w.x - nose.x) < 0.6 * u && w.y < f.cy && w.y > nose.y - cfg.handUp * u);
    if (guard) {
      out.controls.block = true;
      out.moves.push('Block');
    } else if (!this.jumping && this.punch(p, seen, this.th(cfg.punch) * u, 0.5 * u)) this.kick(out, t, 'Punch');
    else this.kickArmed = true;
  }

  /**
   * Hand-over-hand: each new raise of the other hand is one climb step. The same hand twice in a
   * row does nothing, and both hands up (dance) never climbs. Only counted in climb context.
   */
  private climbHands(p: ImagePoint[], out: MotionReading, seen: (i: number) => boolean, t: number): void {
    if (!this.climbContext) {
      this.climbUp = [false, false];
      this.climbSince = [-1, -1];
      this.climbCounted = [false, false];
      this.lastClimbHand = -1;
      return;
    }
    const u = this.base!.unit;
    const nose = p[L.nose]!;
    const shoulderY = (p[L.lShoulder]!.y + p[L.rShoulder]!.y) / 2;
    const wrists = [L.lWrist, L.rWrist] as const;
    const now = wrists.map((w, i) => {
      if (!seen(w)) return false;
      const y = p[w]!.y;
      // Hysteresis: up above the head, down again only below the shoulders.
      return this.climbUp[i] ? y < shoulderY : y < nose.y - MOTION.climbHandUp * u;
    }) as [boolean, boolean];
    // Strictly above the head (no hysteresis), for "is the other hand also up right now".
    const high = wrists.map((w) => seen(w) && p[w]!.y < nose.y - MOTION.climbHandUp * u);
    for (const i of [0, 1] as const) {
      if (!now[i]) {
        this.climbSince[i] = -1;
        this.climbCounted[i] = false;
        continue;
      }
      if (this.climbSince[i] < 0) this.climbSince[i] = t;
      const other = (1 - i) as 0 | 1;
      // Both up together is a dance, never a step: this raise is spent.
      if (high[other] && this.climbSince[other] >= 0 && Math.abs(this.climbSince[other] - this.climbSince[i]) < MOTION.climbSettle) {
        this.climbCounted[i] = true;
        continue;
      }
      if (!this.climbCounted[i] && t - this.climbSince[i] >= MOTION.climbSettle && !high[other] && this.lastClimbHand !== i) {
        this.climbCounted[i] = true;
        out.controls.climbSteps++;
        this.lastClimbHand = i;
        if (!out.moves.includes('Climb')) out.moves.push('Climb');
      }
    }
    this.climbUp = now;
    // On a ladder a raised hand is a climb, never a jump or a dance.
    if (now[0] || now[1]) {
      if (this.profile === 'seat') {
        out.controls.jump = false;
        out.moves = out.moves.filter((m) => m !== 'Jump');
      }
      out.controls.dance = false;
      out.moves = out.moves.filter((m) => m !== 'Dance');
    }
  }

  /** A wrist straight out to the side at shoulder height. */
  private punch(p: ImagePoint[], seen: (i: number) => boolean, reach: number, band: number): boolean {
    return ([[L.lWrist, L.lShoulder], [L.rWrist, L.rShoulder]] as const).some(
      ([w, s]) => seen(w) && Math.abs(p[w]!.x - p[s]!.x) > reach && Math.abs(p[w]!.y - p[s]!.y) < band,
    );
  }
}
