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

export interface MotionReading {
  controls: Controls;
  status: MotionStatus;
  /** Human-readable labels of the moves seen this frame (for the on-screen feedback). */
  moves: string[];
  /** Body offset from the calibrated centre, in torso lengths (+ = player's right). */
  offset: number;
  /** Body height change from calibration, in torso lengths (+ = up). */
  lift: number;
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
  lAnkle: 27,
  rAnkle: 28,
} as const;

/** Thresholds in units of the body's own size, so distance to the camera doesn't matter. */
export const MOTION = Object.freeze({
  minVisibility: 0.5,
  smoothing: 0.5,
  calibrateSeconds: 0.8,
  /** Max wobble (body units) while calibrating. */
  stillness: 0.06,
  stand: { walk: 0.35, run: 0.9, jumpOn: 0.16, jumpOff: 0.07, crouchOn: 0.2, crouchOff: 0.1, kneeUp: 0.4, punch: 0.95 },
  seat: { walk: 0.22, run: 0.55, crouchOn: 0.22, crouchOff: 0.12, punch: 1.1, handUp: 0.35 },
  danceHold: 0.4,
  kickCooldown: 0.35,
  /** How fast the standing height follows slow drift (per second). */
  drift: 0.25,
});

interface Frame {
  cx: number;
  cy: number;
  unit: number;
}

/**
 * Turns body landmarks into game controls. Distances are measured in torso lengths (standing) or
 * shoulder widths (seated) so the same moves work near or far from the camera.
 *
 * Standing: step or lean left/right to walk (further = run), jump for real to jump, squat to
 * charge a power jump, raise a knee or punch sideways to kick, hands up in front of your face to
 * block, both hands above your head to dance.
 * Seated: lean to walk, raise one hand to jump, duck to charge, punch sideways to kick,
 * hands in front of your face to block, both hands up to dance.
 */
export class MotionClassifier {
  profile: MotionProfile;
  /** true when the camera image is shown mirrored (selfie view), the default. */
  mirror = true;

  private smooth: ImagePoint[] = [];
  private base: Frame | null = null;
  private calib: Frame[] = [];
  private calibStart = 0;
  private jumping = false;
  private crouching = false;
  private bothUpSince = -1;
  private danced = false;
  private lastKick = -Infinity;
  private lastT = 0;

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
  }

  setProfile(p: MotionProfile): void {
    if (p === this.profile) return;
    this.profile = p;
    this.recalibrate();
  }

  update(points: readonly ImagePoint[] | null, t: number): MotionReading {
    const dt = Math.min(0.2, Math.max(0, t - this.lastT));
    this.lastT = t;
    const out: MotionReading = { controls: noControls(), status: 'no-person', moves: [], offset: 0, lift: 0 };
    if (!points || points.length < 29) {
      this.smooth = [];
      return out;
    }
    this.filter(points);
    const p = this.smooth;
    const seen = (i: number): boolean => (p[i]!.visibility ?? 1) >= MOTION.minVisibility;

    const needed = this.profile === 'stand' ? [L.lShoulder, L.rShoulder, L.lHip, L.rHip] : [L.lShoulder, L.rShoulder];
    if (!needed.every(seen)) {
      out.status = seen(L.lShoulder) && seen(L.rShoulder) ? 'step-back' : 'no-person';
      return out;
    }
    const frame = this.frameOf(p);
    if (frame.unit < 0.02) return out;

    if (!this.base) {
      out.status = 'calibrating';
      this.calibrate(frame, t);
      return out;
    }
    const base = this.base;
    const sign = this.mirror ? -1 : 1;
    out.offset = (sign * (frame.cx - base.cx)) / base.unit;
    out.lift = (base.cy - frame.cy) / base.unit;
    out.status = 'ready';

    if (this.profile === 'stand') this.stand(p, out, seen, t);
    else this.seat(p, frame, out, seen, t);

    // Follow slow height drift while standing normally (camera tilt, leaning back in a chair).
    if (!this.jumping && !this.crouching && Math.abs(out.lift) < 0.08) {
      const k = Math.min(1, MOTION.drift * dt);
      base.cy += (frame.cy - base.cy) * k;
      base.unit += (frame.unit - base.unit) * k;
    }
    return out;
  }

  private filter(points: readonly ImagePoint[]): void {
    const a = MOTION.smoothing;
    if (this.smooth.length !== points.length) {
      this.smooth = points.map((q) => ({ x: q.x, y: q.y, visibility: q.visibility ?? 1 }));
      return;
    }
    for (let i = 0; i < points.length; i++) {
      const s = this.smooth[i]!;
      const q = points[i]!;
      s.x += (q.x - s.x) * a;
      s.y += (q.y - s.y) * a;
      s.visibility = q.visibility ?? 1;
    }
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
  }

  private walk(out: MotionReading, walk: number, run: number): void {
    const o = out.offset;
    if (Math.abs(o) < walk) return;
    out.controls.move = Math.sign(o);
    out.moves.push(o > 0 ? 'Right' : 'Left');
    if (Math.abs(o) >= run) {
      out.controls.run = true;
      out.moves.push('Run');
    }
  }

  private kick(out: MotionReading, t: number, label: string): void {
    if (t - this.lastKick < MOTION.kickCooldown) return;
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

  private stand(p: ImagePoint[], out: MotionReading, seen: (i: number) => boolean, t: number): void {
    const cfg = MOTION.stand;
    const u = this.base!.unit;
    this.walk(out, cfg.walk, cfg.run);

    this.jumping = this.jumping ? out.lift > cfg.jumpOff : out.lift > cfg.jumpOn;
    this.crouching = !this.jumping && (this.crouching ? out.lift < -cfg.crouchOff : out.lift < -cfg.crouchOn);
    if (this.jumping) {
      out.controls.jump = true;
      out.moves.push('Jump');
    }
    if (this.crouching) {
      out.controls.crouch = true;
      out.moves.push('Squat');
    }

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

    // Squatting brings hips and knees together, so kicks only count when not squatting.
    if (!this.jumping && !this.crouching && !guard) {
      const kneeUp = ([[L.lKnee, L.lHip], [L.rKnee, L.rHip]] as const).some(
        ([k, h]) => seen(k) && (p[k]!.y - p[h]!.y) / u < cfg.kneeUp,
      );
      const punch = this.punch(p, seen, cfg.punch * u, 0.45 * u);
      if (kneeUp) this.kick(out, t, 'Kick');
      else if (punch) this.kick(out, t, 'Punch');
    }
  }

  private seat(p: ImagePoint[], f: Frame, out: MotionReading, seen: (i: number) => boolean, t: number): void {
    const cfg = MOTION.seat;
    const u = this.base!.unit;
    this.walk(out, cfg.walk, cfg.run);

    this.crouching = this.crouching ? out.lift < -cfg.crouchOff : out.lift < -cfg.crouchOn;
    if (this.crouching) {
      out.controls.crouch = true;
      out.moves.push('Duck');
    }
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
    } else if (!this.jumping && this.punch(p, seen, cfg.punch * u, 0.5 * u)) this.kick(out, t, 'Punch');
  }

  /** A wrist straight out to the side at shoulder height. */
  private punch(p: ImagePoint[], seen: (i: number) => boolean, reach: number, band: number): boolean {
    return ([[L.lWrist, L.lShoulder], [L.rWrist, L.rShoulder]] as const).some(
      ([w, s]) => seen(w) && Math.abs(p[w]!.x - p[s]!.x) > reach && Math.abs(p[w]!.y - p[s]!.y) < band,
    );
  }
}
