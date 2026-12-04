import type { ImagePoint, MotionProfile, MoveName } from './motion';
import { MotionClassifier, type MotionReading } from './motion';

/**
 * A recorded camera session: landmarks only (no video), with labelled windows saying which move
 * the player was asked to do. Recordings from real players are replayed as regression tests
 * (tests/pixpako/fixtures/*.json), so threshold changes are checked against real bodies.
 */
export interface PoseRecording {
  version: 1;
  profile: MotionProfile;
  mirror: boolean;
  /** Camera frame width / height. */
  aspect: number;
  createdAt: string;
  /** Where the recording came from (optional note). */
  source?: string;
  /** p = 33 x [x, y, visibility] flattened (4 decimals), or null when nobody was detected. */
  frames: { t: number; p: number[] | null }[];
  /**
   * What the player was asked to do and when. `times` = how often the move should start,
   * `forbid` = moves that must not appear in the window (false triggers).
   */
  labels: { id: string; expect: MoveName | null; times?: number; forbid?: MoveName[]; from: number; to: number }[];
}

const MAX_FRAMES = 60 * 60; // a minute at 60 fps

export class PoseRecorder {
  private frames: PoseRecording['frames'] = [];
  private t0 = -1;

  add(points: readonly ImagePoint[] | null, t: number): void {
    if (this.frames.length >= MAX_FRAMES) return;
    if (this.t0 < 0) this.t0 = t;
    const p = points
      ? points.slice(0, 33).flatMap((q) => [round(q.x), round(q.y), round(q.visibility ?? 1)])
      : null;
    this.frames.push({ t: round(t - this.t0), p });
  }

  /** Builds the recording; label times are given in the same clock as add() and re-based. */
  finish(meta: Pick<PoseRecording, 'profile' | 'mirror' | 'aspect'>, labels: PoseRecording['labels']): PoseRecording {
    const t0 = Math.max(0, this.t0);
    return {
      version: 1,
      ...meta,
      createdAt: new Date().toISOString(),
      frames: this.frames,
      labels: labels.map((l) => ({ ...l, from: round(l.from - t0), to: round(l.to - t0) })),
    };
  }
}

const round = (v: number): number => Math.round(v * 1e4) / 1e4;

export function decodeFrame(p: readonly number[]): ImagePoint[] {
  const out: ImagePoint[] = [];
  for (let i = 0; i + 2 < p.length; i += 3) out.push({ x: p[i]!, y: p[i + 1]!, visibility: p[i + 2]! });
  return out;
}

/** Runs a recording through a classifier and returns every reading with its time. */
export function replay(rec: PoseRecording, sensitivity = 1): { t: number; r: MotionReading }[] {
  const c = new MotionClassifier(rec.profile);
  c.mirror = rec.mirror;
  c.sensitivity = sensitivity;
  return rec.frames.map((f) => ({ t: f.t, r: c.update(f.p ? decodeFrame(f.p) : null, f.t, rec.aspect) }));
}

/** Counts how many times a move starts (rising edges) between two times. */
export function countStarts(readings: { t: number; r: MotionReading }[], move: MoveName, from: number, to: number): number {
  let n = 0;
  let prev = false;
  for (const { t, r } of readings) {
    const on = r.moves.includes(move) || (move === 'Kick' && r.moves.includes('Punch'));
    if (t >= from && t <= to && on && !prev) n++;
    prev = on;
  }
  return n;
}
