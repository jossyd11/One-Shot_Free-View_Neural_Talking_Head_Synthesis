/// <reference lib="webworker" />
/**
 * MediaPipe Pose off the main thread, so pose inference (10-40 ms per frame on phones) never
 * delays the game's rendering. Frames arrive as transferred ImageBitmaps.
 *
 * MediaPipe loads its WASM glue with importScripts(), which module workers don't have. Vite
 * builds this worker as a classic script in production; in dev (module worker) the polyfill
 * below runs the glue with a synchronous fetch instead.
 */
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

const scope = self as unknown as DedicatedWorkerGlobalScope;

try {
  scope.importScripts();
} catch {
  (scope as unknown as { importScripts: (...urls: string[]) => void }).importScripts = (...urls: string[]) => {
    for (const url of urls) {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, false);
      xhr.send();
      if (xhr.status !== 200) throw new Error(`Could not load ${url}`);
      (0, eval)(xhr.responseText);
    }
  };
}

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export type WorkerIn = { type: 'init' } | { type: 'frame'; id: number; bitmap: ImageBitmap; ts: number };
export type WorkerOut =
  | { type: 'ready'; delegate: 'GPU' | 'CPU' }
  | { type: 'error'; message: string }
  | { type: 'result'; id: number; points: { x: number; y: number; visibility: number }[] | null; ms: number };

let pose: PoseLandmarker | null = null;
let lastTs = -1;

async function init(): Promise<void> {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const make = (delegate: 'GPU' | 'CPU'): Promise<PoseLandmarker> =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      // The GPU delegate needs a WebGL2 canvas; in a worker that's an OffscreenCanvas.
      ...(delegate === 'GPU' && typeof OffscreenCanvas !== 'undefined' ? { canvas: new OffscreenCanvas(1, 1) } : {}),
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  try {
    pose = await make('GPU');
    post({ type: 'ready', delegate: 'GPU' });
  } catch {
    pose = await make('CPU');
    post({ type: 'ready', delegate: 'CPU' });
  }
}

const post = (m: WorkerOut): void => scope.postMessage(m);

scope.onmessage = (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  if (msg.type === 'init') {
    init().catch((err: unknown) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
    return;
  }
  const { bitmap, id } = msg;
  if (!pose) {
    bitmap.close();
    return;
  }
  // MediaPipe needs strictly increasing timestamps.
  const ts = Math.max(msg.ts, lastTs + 1);
  lastTs = ts;
  const t0 = performance.now();
  try {
    const r = pose.detectForVideo(bitmap, ts);
    const lm = r.landmarks[0];
    post({
      type: 'result',
      id,
      points: lm ? lm.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility ?? 1 })) : null,
      ms: performance.now() - t0,
    });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  } finally {
    bitmap.close();
  }
};
