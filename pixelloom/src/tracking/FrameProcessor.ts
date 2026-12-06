import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { OneEuroFilter } from './OneEuroFilter';
import { EMPTY_FRAME, ZERO_VISEMES, type RawTracking, type TrackingFrame } from './types';

/** The subset of studio settings the processor needs (kept narrow for testability). */
export interface ProcessorOptions {
  /** 0 = most responsive, 1 = smoothest. */
  smoothing: number;
  expressionGain: number;
  headGain: number;
  mirror: boolean;
}

export const SWAP_LR = (name: string): string =>
  name.endsWith('Left') ? name.slice(0, -4) + 'Right' : name.endsWith('Right') ? name.slice(0, -5) + 'Left' : name;

/**
 * Converts raw MediaPipe output into a smoothed, mirrored, gain-adjusted frame.
 * Keeping this separate from the tracker makes it avatar-agnostic and testable.
 */
export class FrameProcessor {
  private shapeFilters = new Map<string, OneEuroFilter>();
  private angleFilters = [new OneEuroFilter(), new OneEuroFilter(), new OneEuroFilter()];
  private gazeFilters = [new OneEuroFilter(), new OneEuroFilter()];
  private lastFrame: TrackingFrame = EMPTY_FRAME;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly e = new Euler();

  get last(): TrackingFrame {
    return this.lastFrame;
  }

  reset(): void {
    this.shapeFilters.clear();
    this.angleFilters.forEach((f) => f.reset());
    this.gazeFilters.forEach((f) => f.reset());
    this.lastFrame = EMPTY_FRAME;
  }

  process(raw: RawTracking | null, settings: Readonly<ProcessorOptions>, tSeconds: number): TrackingFrame {
    if (!raw) {
      this.lastFrame = { ...EMPTY_FRAME };
      return this.lastFrame;
    }

    // Smoothing slider (0..1) -> One Euro min cutoff in Hz (high = responsive, low = smooth).
    const minCutoff = 12 - settings.smoothing * 11;
    const gain = settings.expressionGain;
    const blendshapes: Record<string, number> = {};

    for (const [name, value] of Object.entries(raw.blendshapes)) {
      // "Left"/"Right" always mean the avatar's own side. In mirror (selfie) view the user's
      // left eye appears on screen-left, which is the avatar's right eye, so swap when mirrored.
      const key = settings.mirror ? SWAP_LR(name) : name;
      let f = this.shapeFilters.get(key);
      if (!f) {
        f = new OneEuroFilter(minCutoff, 2);
        this.shapeFilters.set(key, f);
      }
      f.minCutoff = minCutoff;
      blendshapes[key] = Math.min(1, Math.max(0, f.filter(value, tSeconds) * gain));
    }

    const head = { pitch: 0, yaw: 0, roll: 0 };
    if (raw.matrix && raw.matrix.length >= 16) {
      this.m.fromArray(raw.matrix as number[]);
      this.m.decompose(this.p, this.q, this.s);
      this.e.setFromQuaternion(this.q, 'YXZ');
      const sign = settings.mirror ? -1 : 1;
      const angles = [this.e.x, this.e.y * sign, this.e.z * sign];
      const [pitch, yaw, roll] = angles.map((a, i) => {
        const f = this.angleFilters[i]!;
        f.minCutoff = Math.max(0.4, minCutoff * 0.6);
        f.beta = 0.6;
        return f.filter(a, tSeconds) * settings.headGain;
      }) as [number, number, number];
      head.pitch = pitch;
      head.yaw = yaw;
      head.roll = roll;
    }

    const b = raw.blendshapes; // unswapped: gaze needs the user's own eyes
    // gx > 0 means the user looks to their own left (screen-left in mirror view).
    const side = settings.mirror ? -1 : 1;
    const gx = ((b.eyeLookOutLeft ?? 0) + (b.eyeLookInRight ?? 0) - (b.eyeLookInLeft ?? 0) - (b.eyeLookOutRight ?? 0)) / 2;
    const gy = ((b.eyeLookUpLeft ?? 0) + (b.eyeLookUpRight ?? 0) - (b.eyeLookDownLeft ?? 0) - (b.eyeLookDownRight ?? 0)) / 2;
    const gaze = {
      x: this.gazeFilters[0]!.filter(gx * side, tSeconds),
      y: this.gazeFilters[1]!.filter(gy, tSeconds),
    };

    this.lastFrame = { hasFace: true, blendshapes, head, gaze, visemes: ZERO_VISEMES, emotion: null, dance: null, body: null };
    return this.lastFrame;
  }
}
