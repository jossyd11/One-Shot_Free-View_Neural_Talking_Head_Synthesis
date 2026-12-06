import type { Controls } from '../core/controls';
import { MotionClassifier, type ImagePoint, type MotionProfile, type MotionReading } from './motion';
import type { WorkerIn, WorkerOut } from './pose.worker';
import { PoseRecorder, type PoseRecording } from './recording';
import { SetupCheck, type CheckState } from './setupCheck';
import { tr } from '../../i18n';

const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];

export type CameraState = 'off' | 'starting' | 'loading' | 'on' | 'error';

/** Live performance numbers, shown in the camera preview. */
export interface PoseStats {
  /** Where inference runs. */
  backend: 'GPU worker' | 'CPU worker' | 'main thread' | '';
  /** Frames analysed per second. */
  fps: number;
  /** Camera frame to classified move, in ms (median of recent frames). */
  latency: number;
}

/** Longest edge sent to the model: it works at 256 px, so smaller frames are cheaper to send. */
const SEND_EDGE = 384;
const WORKER_TIMEOUT_MS = 25_000;

interface Engine {
  /** Analyse one frame; resolves with landmarks (or null when nobody is in view). */
  detect(video: HTMLVideoElement, ts: number): Promise<ImagePoint[] | null>;
  close(): void;
}

/** MediaPipe in a Web Worker (preferred: the game never waits for the model). */
async function workerEngine(onBackend: (b: PoseStats['backend']) => void): Promise<Engine> {
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') throw new Error('no worker support');
  // Vite needs literal options: classic worker in builds (importScripts works), module in dev.
  const worker = import.meta.env.DEV
    ? new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' })
    : new Worker(new URL('./pose.worker.ts', import.meta.url));
  const pending = new Map<number, { resolve: (p: ImagePoint[] | null) => void; reject: (e: Error) => void }>();
  let seq = 0;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('pose worker timed out')), WORKER_TIMEOUT_MS);
    worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'ready') {
        clearTimeout(timer);
        onBackend(m.delegate === 'GPU' ? 'GPU worker' : 'CPU worker');
        resolve();
      } else if (m.type === 'error') {
        clearTimeout(timer);
        reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      clearTimeout(timer);
      reject(new Error(e.message || 'pose worker failed'));
    };
    worker.postMessage({ type: 'init' } satisfies WorkerIn);
  }).catch((err) => {
    worker.terminate();
    throw err;
  });
  worker.onmessage = (e: MessageEvent<WorkerOut>) => {
    const m = e.data;
    if (m.type === 'result') {
      pending.get(m.id)?.resolve(m.points);
      pending.delete(m.id);
    } else if (m.type === 'error') {
      for (const p of pending.values()) p.reject(new Error(m.message));
      pending.clear();
    }
  };
  return {
    async detect(video, ts) {
      const w = video.videoWidth;
      const h = video.videoHeight;
      const s = Math.min(1, SEND_EDGE / Math.max(w, h));
      const bitmap = await createImageBitmap(video, { resizeWidth: Math.round(w * s), resizeHeight: Math.round(h * s), resizeQuality: 'low' });
      const id = ++seq;
      return new Promise<ImagePoint[] | null>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({ type: 'frame', id, bitmap, ts } satisfies WorkerIn, [bitmap]);
      });
    },
    close: () => worker.terminate(),
  };
}

/** Fallback: the studio's BodyTracker on the main thread (older browsers without OffscreenCanvas). */
async function mainEngine(video: HTMLVideoElement): Promise<Engine> {
  const { BodyTracker } = await import('../../body/BodyTracker');
  const tracker = new BodyTracker(video);
  await tracker.load('fast', false);
  return {
    async detect(_v, ts) {
      const d = tracker.detect(ts, false);
      return d ? (d.image as ImagePoint[]) : null;
    },
    close: () => tracker.close(),
  };
}

/**
 * Real-time body control from the webcam. Pose inference runs in a worker (falling back to the
 * main thread), on new camera frames only, with one frame in flight so it never queues up and
 * adds lag. The video never leaves the browser.
 */
export class MotionControl {
  readonly classifier = new MotionClassifier('stand');
  reading: MotionReading | null = null;
  state: CameraState = 'off';
  readonly stats: PoseStats = { backend: '', fps: 0, latency: 0 };
  /** The running "check my moves" routine, if any. */
  check: SetupCheck | null = null;
  checkState: CheckState | null = null;
  private recorder: PoseRecorder | null = null;
  lastRecording: PoseRecording | null = null;

  private stream: MediaStream | null = null;
  private engine: Engine | null = null;
  private busy = false;
  private lastVideoTime = -1;
  private lastPoints: ImagePoint[] | null = null;
  private latencies: number[] = [];
  private frameTimes: number[] = [];
  private paused = false;
  private wakeLock: { release(): Promise<void> } | null = null;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly canvas: HTMLCanvasElement | null,
    private readonly onState: (s: CameraState, detail?: string) => void,
  ) {}

  get running(): boolean {
    return this.state === 'on';
  }

  setProfile(p: MotionProfile): void {
    this.classifier.setProfile(p);
  }

  async start(): Promise<void> {
    if (this.state === 'on' || this.state === 'starting' || this.state === 'loading') return;
    this.set('starting');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access (it needs HTTPS).');
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 60 } },
        audio: false,
      });
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
      this.set('loading');
      try {
        this.engine = await workerEngine((b) => (this.stats.backend = b));
      } catch {
        this.engine = await mainEngine(this.video);
        this.stats.backend = 'main thread';
      }
      this.classifier.recalibrate();
      this.set('on');
      void this.keepAwake();
    } catch (err) {
      this.stop();
      const e = err as Error & { name?: string };
      const msg =
        e.name === 'NotAllowedError'
          ? tr('Camera permission was blocked. Allow it in the address bar and try again.')
          : e.name === 'NotFoundError' || e.name === 'OverconstrainedError'
            ? tr('No camera was found.')
            : e.name === 'NotReadableError'
              ? tr('The camera is busy in another app. Close it and try again.')
              : e.message || tr('The camera could not start.');
      this.set('error', msg);
    }
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.engine?.close();
    this.engine = null;
    this.reading = null;
    this.lastPoints = null;
    this.busy = false;
    this.stats.backend = '';
    this.cancelCheck();
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    this.canvas?.getContext('2d')?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.state !== 'error') this.set('off');
  }

  dispose(): void {
    this.stop();
  }

  /** Stops analysing (e.g. while the tab is hidden) without closing the camera. */
  setPaused(p: boolean): void {
    this.paused = p;
    if (!p && this.running) void this.keepAwake();
  }

  /** Camera play has no touches or keys, so keep the phone's screen from going to sleep. */
  private async keepAwake(): Promise<void> {
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
    if (!nav.wakeLock || this.wakeLock || document.visibilityState !== 'visible') return;
    try {
      const lock = await nav.wakeLock.request('screen');
      this.wakeLock = lock;
      (lock as unknown as EventTarget).addEventListener?.('release', () => (this.wakeLock = null));
    } catch {
      /* not allowed (battery saver): the game still works */
    }
  }

  private set(s: CameraState, detail?: string): void {
    this.state = s;
    this.onState(s, detail);
  }

  /** Starts the guided "check my moves" routine (also records the session for tuning). */
  startCheck(): void {
    this.check = new SetupCheck(this.classifier.profile);
    this.checkState = null;
    this.recorder = new PoseRecorder();
    this.lastRecording = null;
  }

  cancelCheck(): void {
    this.check = null;
    this.checkState = null;
    this.recorder = null;
  }

  /** Call once per animation frame. Sends a new camera frame to the model when it's free. */
  frame(nowMs: number): void {
    if (this.state !== 'on' || this.paused || this.busy || !this.engine) return;
    const v = this.video;
    if (v.readyState < 2 || v.currentTime === this.lastVideoTime || !v.videoWidth) return;
    this.lastVideoTime = v.currentTime;
    this.busy = true;
    const captured = performance.now();
    const aspect = v.videoWidth / v.videoHeight;
    const engine = this.engine;
    engine
      .detect(v, nowMs)
      .then((points) => {
        if (this.engine !== engine) return;
        const done = performance.now();
        this.track(done - captured, done);
        this.lastPoints = points;
        const t = captured / 1000;
        this.reading = this.classifier.update(points, t, aspect);
        this.pendingSteps += this.reading.controls.climbSteps;
        this.recorder?.add(points, t);
        if (this.check) {
          this.checkState = this.check.update(this.reading, t);
          if (this.checkState.done) this.finishCheck(aspect);
        }
        this.draw();
      })
      .catch(() => {
        /* a dropped frame; the next one will try again */
      })
      .finally(() => {
        this.busy = false;
      });
  }

  private finishCheck(aspect: number): void {
    const { check, recorder } = this;
    if (check && recorder) {
      this.lastRecording = recorder.finish({ profile: this.classifier.profile, mirror: this.classifier.mirror, aspect }, check.windows);
    }
    this.check = null;
    this.recorder = null;
  }

  private track(latency: number, now: number): void {
    this.latencies.push(latency);
    if (this.latencies.length > 30) this.latencies.shift();
    this.frameTimes.push(now);
    while (this.frameTimes.length && now - this.frameTimes[0]! > 1000) this.frameTimes.shift();
    const sorted = [...this.latencies].sort((a, b) => a - b);
    this.stats.latency = sorted[Math.floor(sorted.length / 2)] ?? 0;
    this.stats.fps = this.frameTimes.length;
  }

  /** Camera climb steps counted since the last sample() (readings arrive at the camera's rate). */
  private pendingSteps = 0;

  /** Tell the classifier whether PIXPAKO is at a climbable (hand raises climb instead of jumping). */
  set climbContext(on: boolean) {
    this.classifier.climbContext = on;
  }

  sample(out: Controls): void {
    const c = this.reading?.controls;
    if (!c || this.check) return; // no game input while checking moves
    out.climbSteps += this.pendingSteps;
    this.pendingSteps = 0;
    if (c.move !== 0 && Math.abs(c.move) >= Math.abs(out.move)) out.move = c.move;
    out.run ||= c.run;
    out.jump ||= c.jump;
    out.crouch ||= c.crouch;
    out.kick ||= c.kick;
    out.block ||= c.block;
    out.dance ||= c.dance;
  }

  private draw(): void {
    const cv = this.canvas;
    const g = cv?.getContext('2d');
    if (!cv || !g) return;
    // Match the camera's aspect (portrait on phones) so the skeleton lines up with the video.
    const vw = this.video.videoWidth || 4;
    const vh = this.video.videoHeight || 3;
    const w = vw >= vh ? 320 : Math.round((320 * vw) / vh);
    const h = vw >= vh ? Math.round((320 * vh) / vw) : 320;
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    g.clearRect(0, 0, cv.width, cv.height);
    const p = this.lastPoints;
    if (!p) return;
    const ok = this.reading?.status === 'ready';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.strokeStyle = ok ? 'rgba(105,219,124,0.95)' : 'rgba(255,212,59,0.95)';
    for (const [a, b] of BONES) {
      const pa = p[a];
      const pb = p[b];
      if (!pa || !pb || (pa.visibility ?? 1) < 0.5 || (pb.visibility ?? 1) < 0.5) continue;
      g.beginPath();
      g.moveTo(pa.x * cv.width, pa.y * cv.height);
      g.lineTo(pb.x * cv.width, pb.y * cv.height);
      g.stroke();
    }
  }
}
