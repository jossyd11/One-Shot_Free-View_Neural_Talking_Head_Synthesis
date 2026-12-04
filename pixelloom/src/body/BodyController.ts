import type { Emitter, StudioEvents } from '../app/events';
import type { SettingsStore } from '../app/settings';
import { BodyFilter } from './BodyFilter';
import { BodyTracker } from './BodyTracker';
import { solveBody } from './solver';
import type { BodyPose, BodyState, Landmark } from './types';
import { tr } from '../i18n';

export type BodyStatus = 'off' | 'waiting' | 'loading' | 'tracking' | 'lost' | 'error';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Body tracking lifecycle: loads the pose/hand models when body tracking is on and the camera is
 * running, solves + smooths every new video frame, calibrates the standing position (full body),
 * and fades the avatar in/out when you enter or leave the frame.
 */
export class BodyController {
  private readonly tracker: BodyTracker;
  private readonly filter = new BodyFilter();
  private pose: BodyPose | null = null;
  private weight = 0;
  private seen = 0; // seconds since the last good detection
  private status: BodyStatus = 'off';
  private baseline: { x: number; y: number } | null = null;
  private calibrateAt = 0;
  private lastStatusAt = 0;
  private loadToken = 0;

  constructor(
    video: HTMLVideoElement,
    private readonly settings: SettingsStore,
    private readonly events: Emitter<StudioEvents>,
    private readonly cameraRunning: () => boolean,
  ) {
    this.tracker = new BodyTracker(video);
    settings.subscribe((s, key) => {
      if (key === 'bodySmoothing') this.filter.smoothing = s.bodySmoothing;
      if (key === 'bodyTracking' || key === 'bodyQuality' || key === 'bodyHands' || key === 'bodyMode') {
        this.filter.reset();
        this.baseline = null;
        void this.sync();
      }
    });
    this.filter.smoothing = settings.value.bodySmoothing;
  }

  /** Call when the camera starts/stops. */
  async sync(): Promise<void> {
    const s = this.settings.value;
    if (!s.bodyTracking) return this.setStatus('off');
    if (!this.cameraRunning()) return this.setStatus('waiting');
    const token = ++this.loadToken;
    this.setStatus('loading');
    try {
      await this.tracker.load(s.bodyQuality, s.bodyHands);
      if (token === this.loadToken) this.setStatus('lost');
    } catch (err) {
      if (token !== this.loadToken) return;
      this.setStatus('error');
      this.events.emit('musicError', { message: tr("Body tracking couldn't load: {v}", { v: err instanceof Error ? err.message : String(err) }) });
    }
  }

  /** Re-centre full-body root motion on where you're standing now. */
  calibrate(): void {
    this.baseline = null;
    this.calibrateAt = performance.now();
  }

  private setStatus(s: BodyStatus): void {
    if (s === this.status) return;
    this.status = s;
    this.events.emit('bodyStatus', { status: s, parts: this.parts() });
  }

  private parts(): { arms: number; hands: number; legs: number; torso: boolean } {
    const p = this.pose;
    const n = (...xs: unknown[]): number => xs.filter(Boolean).length;
    return { arms: n(p?.pos, p?.neg), hands: n(p?.handPos, p?.handNeg), legs: n(p?.legPos, p?.legNeg), torso: !!p?.torso };
  }

  /** Per frame. Returns the body state for the avatar, or null when off / faded out. */
  frame(nowMs: number, dt: number): BodyState | null {
    const s = this.settings.value;
    const on = s.bodyTracking && this.cameraRunning() && this.tracker.ready;
    if (on) {
      const det = this.tracker.detect(nowMs, s.bodyHands);
      if (det !== undefined) {
        if (det) {
          const raw = solveBody(det.world, det.image, det.hands, { mirror: s.mirror, fullBody: s.bodyMode === 'full' });
          this.pose = this.filter.filter(this.calibrated(raw, nowMs), nowMs / 1000, dt);
          this.seen = 0;
          this.events.emit('bodyFrame', { image: det.image, hands: det.hands.map((h) => h.image), mirror: s.mirror });
        } else {
          this.seen += dt;
          if (this.pose) this.pose = this.filter.filter({ ...EMPTY }, nowMs / 1000, dt);
          this.events.emit('bodyFrame', { image: [], hands: [], mirror: s.mirror });
        }
      } else this.seen += dt * 0.25; // no new video frame yet
    } else if (this.status === 'tracking' || this.status === 'lost') {
      if (!s.bodyTracking) this.setStatus('off');
      else if (!this.cameraRunning()) this.setStatus('waiting');
    }

    // Fade in quickly when you're in frame, out over ~0.5 s once you're gone.
    const present = on && this.seen < 0.4 && !!(this.pose?.torso || this.pose?.pos || this.pose?.neg);
    const target = present ? 1 : 0;
    this.weight += (target - this.weight) * (1 - Math.exp(-(present ? 6 : 3) * dt));
    if (Math.abs(target - this.weight) < 1e-3) this.weight = target;
    if (on) this.setStatus(present ? 'tracking' : 'lost');
    if (nowMs - this.lastStatusAt > 500 && on) {
      this.lastStatusAt = nowMs;
      this.events.emit('bodyStatus', { status: this.status, parts: this.parts() });
    }
    if (this.weight <= 0 || !this.pose) {
      if (this.weight <= 0) this.pose = null;
      return this.weight > 0 && this.pose ? { pose: this.pose, weight: this.weight } : null;
    }
    return { pose: this.pose, weight: this.weight };
  }

  /** Full body: root offset relative to where you stood when tracking started (or Calibrate). */
  private calibrated(p: BodyPose, nowMs: number): BodyPose {
    if (!p.root) return p;
    const v = p.root.value;
    if (!this.baseline && nowMs - this.calibrateAt > 300) this.baseline = { x: v.x, y: v.y };
    const b = this.baseline ?? { x: v.x, y: v.y };
    return { ...p, root: { ...p.root, value: { yaw: v.yaw, x: clamp(v.x - b.x, -0.5, 0.5), y: clamp(v.y - b.y, -0.4, 0.2) } } };
  }

  close(): void {
    this.tracker.close();
  }
}

const EMPTY: BodyPose = { pos: null, neg: null, torso: null, handPos: null, handNeg: null, legPos: null, legNeg: null, root: null };

export type { Landmark };
