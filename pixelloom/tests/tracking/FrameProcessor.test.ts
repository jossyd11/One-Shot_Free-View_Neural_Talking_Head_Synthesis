import { describe, expect, it } from 'vitest';
import { Euler, Matrix4 } from 'three';
import { FrameProcessor, SWAP_LR, type ProcessorOptions } from '../../src/tracking/FrameProcessor';
import { ZERO_VISEMES } from '../../src/tracking/types';

const opts = (o: Partial<ProcessorOptions> = {}): ProcessorOptions => ({
  smoothing: 0.5,
  expressionGain: 1,
  headGain: 1,
  mirror: false,
  ...o,
});

const poseMatrix = (pitch: number, yaw: number, roll: number): number[] =>
  new Matrix4().makeRotationFromEuler(new Euler(pitch, yaw, roll, 'YXZ')).setPosition(0, 0, -40).toArray();

describe('SWAP_LR', () => {
  it('swaps Left/Right suffixes and leaves others alone', () => {
    expect(SWAP_LR('eyeBlinkLeft')).toBe('eyeBlinkRight');
    expect(SWAP_LR('mouthSmileRight')).toBe('mouthSmileLeft');
    expect(SWAP_LR('jawOpen')).toBe('jawOpen');
  });
});

describe('FrameProcessor', () => {
  it('returns an empty frame when no face is detected', () => {
    const p = new FrameProcessor();
    const f = p.process(null, opts(), 0);
    expect(f.hasFace).toBe(false);
    expect(f.blendshapes).toEqual({});
    expect(f.head).toEqual({ pitch: 0, yaw: 0, roll: 0 });
    expect(p.last).toBe(f);
  });

  it('passes blendshapes through on the first frame with lip-sync fields initialised', () => {
    const f = new FrameProcessor().process({ blendshapes: { jawOpen: 0.4 }, matrix: null }, opts(), 0);
    expect(f.hasFace).toBe(true);
    expect(f.blendshapes.jawOpen).toBeCloseTo(0.4);
    expect(f.visemes).toEqual(ZERO_VISEMES);
    expect(f.emotion).toBeNull();
  });

  it('applies expression gain and clamps to [0, 1]', () => {
    const f = new FrameProcessor().process(
      { blendshapes: { jawOpen: 0.4, mouthSmileLeft: 0.8 }, matrix: null },
      opts({ expressionGain: 1.5 }),
      0,
    );
    expect(f.blendshapes.jawOpen).toBeCloseTo(0.6);
    expect(f.blendshapes.mouthSmileLeft).toBe(1);
  });

  it('swaps left/right shapes in mirror view so the avatar mirrors the user', () => {
    const raw = { blendshapes: { eyeBlinkLeft: 1, eyeBlinkRight: 0 }, matrix: null };
    const mirrored = new FrameProcessor().process(raw, opts({ mirror: true }), 0);
    expect(mirrored.blendshapes.eyeBlinkRight).toBe(1);
    expect(mirrored.blendshapes.eyeBlinkLeft).toBe(0);
    const direct = new FrameProcessor().process(raw, opts({ mirror: false }), 0);
    expect(direct.blendshapes.eyeBlinkLeft).toBe(1);
  });

  it('decodes head pose from the facial transformation matrix', () => {
    const f = new FrameProcessor().process({ blendshapes: {}, matrix: poseMatrix(0.2, -0.3, 0.1) }, opts(), 0);
    expect(f.head.pitch).toBeCloseTo(0.2, 5);
    expect(f.head.yaw).toBeCloseTo(-0.3, 5);
    expect(f.head.roll).toBeCloseTo(0.1, 5);
  });

  it('mirrors yaw and roll (not pitch) in mirror view', () => {
    const f = new FrameProcessor().process({ blendshapes: {}, matrix: poseMatrix(0.2, -0.3, 0.1) }, opts({ mirror: true }), 0);
    expect(f.head.pitch).toBeCloseTo(0.2, 5);
    expect(f.head.yaw).toBeCloseTo(0.3, 5);
    expect(f.head.roll).toBeCloseTo(-0.1, 5);
  });

  it('scales head rotation by headGain', () => {
    const f = new FrameProcessor().process({ blendshapes: {}, matrix: poseMatrix(0.1, 0.2, 0) }, opts({ headGain: 2 }), 0);
    expect(f.head.pitch).toBeCloseTo(0.2, 5);
    expect(f.head.yaw).toBeCloseTo(0.4, 5);
  });

  it('ignores malformed matrices', () => {
    const f = new FrameProcessor().process({ blendshapes: {}, matrix: [1, 2, 3] }, opts(), 0);
    expect(f.head).toEqual({ pitch: 0, yaw: 0, roll: 0 });
  });

  it('more smoothing means a slower response to a step', () => {
    const step = (smoothing: number): number => {
      const p = new FrameProcessor();
      p.process({ blendshapes: { jawOpen: 0 }, matrix: null }, opts({ smoothing }), 0);
      return p.process({ blendshapes: { jawOpen: 1 }, matrix: null }, opts({ smoothing }), 1 / 30).blendshapes.jawOpen!;
    };
    expect(step(0.9)).toBeLessThan(step(0.1));
  });

  it('derives gaze direction from eye blendshapes, flipped in mirror view', () => {
    // User looks towards their own left: left eye looks out, right eye looks in.
    const raw = { blendshapes: { eyeLookOutLeft: 0.8, eyeLookInRight: 0.8, eyeLookUpLeft: 0.4, eyeLookUpRight: 0.4 }, matrix: null };
    const direct = new FrameProcessor().process(raw, opts({ mirror: false }), 0);
    const mirrored = new FrameProcessor().process(raw, opts({ mirror: true }), 0);
    expect(direct.gaze.x).toBeCloseTo(0.8);
    expect(mirrored.gaze.x).toBeCloseTo(-0.8);
    expect(direct.gaze.y).toBeCloseTo(0.4);
    expect(mirrored.gaze.y).toBeCloseTo(0.4);
  });

  it('reset clears filter state', () => {
    const p = new FrameProcessor();
    p.process({ blendshapes: { jawOpen: 0 }, matrix: null }, opts({ smoothing: 1 }), 0);
    p.reset();
    expect(p.last.hasFace).toBe(false);
    const f = p.process({ blendshapes: { jawOpen: 1 }, matrix: null }, opts({ smoothing: 1 }), 0.01);
    expect(f.blendshapes.jawOpen).toBe(1); // first sample after reset passes straight through
  });
});
