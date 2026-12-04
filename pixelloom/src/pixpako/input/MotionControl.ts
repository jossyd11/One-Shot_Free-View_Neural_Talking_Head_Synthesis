import { BodyTracker } from '../../body/BodyTracker';
import type { Controls } from '../core/controls';
import { MotionClassifier, type ImagePoint, type MotionProfile, type MotionReading } from './motion';

const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];

export type CameraState = 'off' | 'starting' | 'loading' | 'on' | 'error';

/**
 * Real-time body control from the webcam: MediaPipe Pose (the same tracker PIXELLOOM's studio
 * uses for body tracking) feeds the MotionClassifier. Runs only while switched on; the video
 * never leaves the browser.
 */
export class MotionControl {
  readonly classifier = new MotionClassifier('stand');
  reading: MotionReading | null = null;
  state: CameraState = 'off';
  private stream: MediaStream | null = null;
  private readonly tracker: BodyTracker;
  private lastPoints: ImagePoint[] | null = null;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly canvas: HTMLCanvasElement | null,
    private readonly onState: (s: CameraState, detail?: string) => void,
  ) {
    this.tracker = new BodyTracker(video);
  }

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
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
      this.set('loading');
      await this.tracker.load('fast', false);
      this.classifier.recalibrate();
      this.set('on');
    } catch (err) {
      this.stop();
      const e = err as Error & { name?: string };
      const msg =
        e.name === 'NotAllowedError'
          ? 'Camera permission was blocked. Allow it in the address bar and try again.'
          : e.name === 'NotFoundError'
            ? 'No camera was found.'
            : e.message || 'The camera could not start.';
      this.set('error', msg);
    }
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.reading = null;
    this.lastPoints = null;
    this.canvas?.getContext('2d')?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.state !== 'error') this.set('off');
  }

  dispose(): void {
    this.stop();
    this.tracker.close();
  }

  private set(s: CameraState, detail?: string): void {
    this.state = s;
    this.onState(s, detail);
  }

  /** Call once per animation frame. Runs the pose model on new video frames only. */
  frame(nowMs: number): void {
    if (this.state !== 'on') return;
    let det;
    try {
      det = this.tracker.detect(nowMs, false);
    } catch {
      return;
    }
    if (det === undefined) return;
    this.lastPoints = det ? (det.image as ImagePoint[]) : null;
    this.reading = this.classifier.update(this.lastPoints, nowMs / 1000);
    this.draw();
  }

  sample(out: Controls): void {
    const c = this.reading?.controls;
    if (!c) return;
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
