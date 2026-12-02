import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { RawTracking } from './types';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** Wraps MediaPipe FaceLandmarker and the webcam stream. */
export class FaceTracker {
  readonly video: HTMLVideoElement;
  private landmarker: FaceLandmarker | null = null;
  private stream: MediaStream | null = null;
  private lastVideoTime = -1;
  private loading: Promise<void> | null = null;

  constructor(video: HTMLVideoElement) {
    this.video = video;
    this.video.playsInline = true;
    this.video.muted = true;
  }

  get running(): boolean {
    return this.stream !== null;
  }

  async listCameras(): Promise<MediaDeviceInfo[]> {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  }

  private async loadModel(): Promise<void> {
    if (this.landmarker) return;
    this.loading ??= (async () => {
      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      const make = (delegate: 'GPU' | 'CPU') =>
        FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
        });
      try {
        this.landmarker = await make('GPU');
      } catch {
        this.landmarker = await make('CPU');
      }
    })().finally(() => {
      this.loading = null;
    });
    await this.loading;
  }

  async start(deviceId?: string): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera API unavailable. Use HTTPS or localhost in a modern browser.');
    }
    this.stopStream();
    const [stream] = await Promise.all([
      navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      }),
      this.loadModel(),
    ]);
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
    this.lastVideoTime = -1;
  }

  stop(): void {
    this.stopStream();
  }

  private stopStream(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  /** Returns null when no new video frame is available. `faceFound` false when no face. */
  detect(nowMs: number): { raw: RawTracking | null } | null {
    if (!this.landmarker || !this.stream || this.video.readyState < 2) return null;
    if (this.video.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = this.video.currentTime;

    const result = this.landmarker.detectForVideo(this.video, nowMs);
    const cats = result.faceBlendshapes?.[0]?.categories;
    if (!cats) return { raw: null };

    const blendshapes: Record<string, number> = {};
    for (const c of cats) blendshapes[c.categoryName] = c.score;
    const matrix = result.facialTransformationMatrixes?.[0]?.data ?? null;
    return { raw: { blendshapes, matrix } };
  }
}
