import { describe, expect, it } from 'vitest';
import { mixFrame, MOUTH_SHAPES, type MixInput } from '../../src/tracking/mixFrame';
import { EMPTY_FRAME, ZERO_VISEMES, type TrackingFrame } from '../../src/tracking/types';

const face: TrackingFrame = {
  ...EMPTY_FRAME,
  hasFace: true,
  blendshapes: { jawOpen: 0.7, mouthPucker: 0.3, eyeBlinkLeft: 0.9, browInnerUp: 0.5 },
  head: { pitch: 0.1, yaw: 0.2, roll: 0.3 },
  gaze: { x: 0.5, y: -0.2 },
};
const mic = { ...ZERO_VISEMES, aa: 0.6 };
const speech = { ...ZERO_VISEMES, oh: 0.8 };

const input = (o: Partial<MixInput> = {}): MixInput => ({
  face, mic, speech, aiSpeaking: false, mode: 'hybrid', emotion: null, eyeTracking: true, ...o,
});

describe('mixFrame', () => {
  it('face mode: camera only, no visemes', () => {
    const f = mixFrame(input({ mode: 'face' }));
    expect(f.visemes).toEqual(ZERO_VISEMES);
    expect(f.blendshapes.jawOpen).toBe(0.7);
  });

  it('hybrid mode: keeps face mouth and adds mic visemes', () => {
    const f = mixFrame(input({ mode: 'hybrid' }));
    expect(f.visemes.aa).toBe(0.6);
    expect(f.blendshapes.jawOpen).toBe(0.7);
  });

  it('voice mode: mic owns the mouth, face still drives eyes/brows/head', () => {
    const f = mixFrame(input({ mode: 'voice' }));
    expect(f.visemes.aa).toBe(0.6);
    for (const k of MOUTH_SHAPES) if (k in f.blendshapes) expect(f.blendshapes[k]).toBe(0);
    expect(f.blendshapes.eyeBlinkLeft).toBe(0.9);
    expect(f.blendshapes.browInnerUp).toBe(0.5);
    expect(f.head).toEqual(face.head);
  });

  it('AI speech overrides every mode and suppresses the face mouth', () => {
    for (const mode of ['face', 'voice', 'hybrid'] as const) {
      const f = mixFrame(input({ mode, aiSpeaking: true }));
      expect(f.visemes).toEqual(speech);
      expect(f.blendshapes.jawOpen).toBe(0);
    }
  });

  it('does not mutate the input face frame', () => {
    mixFrame(input({ mode: 'voice' }));
    expect(face.blendshapes.jawOpen).toBe(0.7);
  });

  it('zeroes gaze when eye tracking is off', () => {
    expect(mixFrame(input({ eyeTracking: false })).gaze).toEqual({ x: 0, y: 0 });
    expect(mixFrame(input()).gaze).toEqual(face.gaze);
  });

  it('forwards emotion and the hasFace flag', () => {
    const f = mixFrame(input({ face: EMPTY_FRAME, emotion: { name: 'happy', weight: 0.5 } }));
    expect(f.hasFace).toBe(false);
    expect(f.emotion).toEqual({ name: 'happy', weight: 0.5 });
  });
});
