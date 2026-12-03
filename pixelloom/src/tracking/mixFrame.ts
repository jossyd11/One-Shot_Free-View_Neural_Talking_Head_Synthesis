import { ZERO_VISEMES, type Emotion, type TrackingFrame, type Visemes } from './types';
import type { DanceState } from '../dance/choreographer';
import type { BodyFrame } from './types';

export type LipSyncMode = 'face' | 'voice' | 'hybrid';

/** Face blendshapes that shape the mouth. Suppressed when another source owns the mouth. */
export const MOUTH_SHAPES = [
  'jawOpen',
  'mouthFunnel',
  'mouthPucker',
  'mouthClose',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight',
] as const;

export interface MixInput {
  face: TrackingFrame;
  /** Visemes from the streamer's microphone. */
  mic: Readonly<Visemes>;
  /** Visemes from AI speech (TTS). */
  speech: Readonly<Visemes>;
  /** True while the AI co-host is talking. */
  aiSpeaking: boolean;
  mode: LipSyncMode;
  emotion: Emotion | null;
  eyeTracking: boolean;
  dance?: DanceState | null;
  body?: BodyFrame | null;
}

/**
 * Single place that decides who controls the avatar's mouth:
 *  - AI speaking   -> TTS visemes own the mouth (the streamer's face still drives head/eyes/brows)
 *  - mode "face"   -> camera blendshapes only
 *  - mode "voice"  -> microphone visemes only (great for low light or no camera)
 *  - mode "hybrid" -> both; avatars take whichever is stronger per shape
 */
export function mixFrame(input: MixInput): TrackingFrame {
  const { face, mode } = input;
  let visemes: Visemes = { ...ZERO_VISEMES };
  let suppressFaceMouth = false;

  if (input.aiSpeaking) {
    visemes = { ...input.speech };
    suppressFaceMouth = true;
  } else if (mode === 'voice') {
    visemes = { ...input.mic };
    suppressFaceMouth = true;
  } else if (mode === 'hybrid') {
    visemes = { ...input.mic };
  }

  let blendshapes = face.blendshapes;
  if (suppressFaceMouth) {
    blendshapes = { ...face.blendshapes };
    for (const k of MOUTH_SHAPES) if (k in blendshapes) blendshapes[k] = 0;
  }

  return {
    hasFace: face.hasFace,
    blendshapes,
    head: face.head,
    gaze: input.eyeTracking ? face.gaze : { x: 0, y: 0 },
    visemes,
    emotion: input.emotion,
    dance: input.dance ?? null,
    body: input.body ?? null,
  };
}
