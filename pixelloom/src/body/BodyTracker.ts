import { FilesetResolver, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { HandInput } from './solver';
import type { Landmark } from './types';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm';
const POSE_URL = {
  fast: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  accurate: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
} as const;
const HAND_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export type PoseQuality = keyof typeof POSE_URL;

export interface BodyDetection {
  world: Landmark[];
  image: Landmark[];
  hands: HandInput[];
}

/**
 * MediaPipe Pose (33 landmarks with world coordinates in metres) and optional Hand Landmarker
 * (21 per hand) on the same webcam video the face tracker uses. Models load lazily the first
 * time body tracking is switched on (5.8-9.4 MB pose + 7.8 MB hands, cached by the browser).
 */
export class BodyTracker {
  private pose: PoseLandmarker | null = null;
  private poseQuality: PoseQuality | null = null;
  private hands: HandLandmarker | null = null;
  private loading: Promise<void> | null = null;
  private lastTime = -1;
  private frame = 0;

  constructor(private readonly video: HTMLVideoElement) {}

  get ready(): boolean {
    return this.pose !== null;
  }

  async load(quality: PoseQuality, withHands: boolean): Promise<void> {
    if (this.loading) await this.loading;
    if (this.pose && this.poseQuality === quality && (!withHands || this.hands)) return;
    this.loading = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      const make = async <T>(fn: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T> => {
        try {
          return await fn('GPU');
        } catch {
          return fn('CPU');
        }
      };
      if (!this.pose || this.poseQuality !== quality) {
        this.pose?.close();
        this.pose = await make((delegate) =>
          PoseLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: POSE_URL[quality], delegate },
            runningMode: 'VIDEO',
            numPoses: 1,
            minPoseDetectionConfidence: 0.5,
            minPosePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          }),
        );
        this.poseQuality = quality;
      }
      if (withHands && !this.hands) {
        this.hands = await make((delegate) =>
          HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: HAND_URL, delegate },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          }),
        );
      }
    })().finally(() => (this.loading = null));
    await this.loading;
  }

  close(): void {
    this.pose?.close();
    this.hands?.close();
    this.pose = null;
    this.hands = null;
    this.poseQuality = null;
  }

  /**
   * Runs on a new video frame only. Hands run on every other frame (they're the most expensive
   * part and fingers move less than arms); the last hand result is reused in between.
   */
  private lastHands: HandInput[] = [];

  detect(nowMs: number, withHands: boolean): BodyDetection | null | undefined {
    if (!this.pose || this.video.readyState < 2) return undefined;
    if (this.video.currentTime === this.lastTime) return undefined;
    this.lastTime = this.video.currentTime;
    this.frame++;
    const r = this.pose.detectForVideo(this.video, nowMs);
    const world = r.worldLandmarks[0];
    const image = r.landmarks[0];
    if (withHands && this.hands && this.frame % 2 === 0) {
      const h = this.hands.detectForVideo(this.video, nowMs);
      this.lastHands = h.worldLandmarks.map((w, i) => ({ world: w, image: h.landmarks[i] ?? [] }));
    } else if (!withHands) this.lastHands = [];
    if (!world || !image) return null;
    return { world, image, hands: this.lastHands };
  }
}
