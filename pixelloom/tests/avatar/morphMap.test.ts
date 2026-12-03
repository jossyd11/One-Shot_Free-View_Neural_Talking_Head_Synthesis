import { describe, expect, it } from 'vitest';
import { computeWeights, detectMorphs, drivenNames, lipSyncKind } from '../../src/avatar/morphMap';
import { ZERO_VISEMES } from '../../src/tracking/types';

/** Exact morph target names from the Pizzarophuges GLBs on IPFS. */
const PIZZAROPHUGES = [
  'jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthSmileLeft', 'mouthStretchLeft', 'mouthFrownLeft',
  'mouthUpperUpLeft', 'mouthLowerDownLeft', 'mouthPressLeft', 'mouthSmileRight', 'mouthStretchRight',
  'mouthFrownRight', 'mouthUpperUpRight', 'mouthLowerDownRight', 'mouthPressRight',
];

const input = (o: Partial<Parameters<typeof computeWeights>[1]> = {}) => ({
  blendshapes: {}, visemes: { ...ZERO_VISEMES }, emotion: null, ...o,
});

describe('detectMorphs', () => {
  it('maps every Pizzarophuges mouth shape as ARKit', () => {
    const plan = detectMorphs(PIZZAROPHUGES);
    expect(Object.keys(plan.arkit).sort()).toEqual([...PIZZAROPHUGES].sort());
    expect(plan.visemeScheme).toBeNull();
    expect(lipSyncKind(plan, false)).toBe('arkit');
    expect(drivenNames(plan)).toHaveLength(16);
  });

  it('handles prefixed and _L/_R names', () => {
    const plan = detectMorphs(['blendShape1.jawOpen', 'Face_mouthSmile_L', 'mouthSmile_R', 'eyeBlink.L']);
    expect(plan.arkit.jawOpen).toBe('blendShape1.jawOpen');
    expect(plan.arkit.mouthSmileLeft).toBe('Face_mouthSmile_L');
    expect(plan.arkit.mouthSmileRight).toBe('mouthSmile_R');
    expect(plan.arkit.eyeBlinkLeft).toBe('eyeBlink.L');
  });

  it('does not confuse similar names (mouthLeft vs mouthSmileLeft)', () => {
    const plan = detectMorphs(['mouthSmileLeft']);
    expect(plan.arkit.mouthLeft).toBeUndefined();
  });

  it('detects Ready Player Me / Oculus visemes', () => {
    const plan = detectMorphs(['viseme_sil', 'viseme_aa', 'viseme_E', 'viseme_I', 'viseme_O', 'viseme_U', 'jawOpen']);
    expect(plan.visemeScheme).toBe('oculus');
    expect(plan.visemes).toEqual({ aa: 'viseme_aa', ih: 'viseme_E', ee: 'viseme_I', oh: 'viseme_O', ou: 'viseme_U' });
    expect(lipSyncKind(plan, false)).toBe('visemes');
  });

  it('detects VRoid / MMD vowels and plain blink shapes', () => {
    const plan = detectMorphs(['A', 'I', 'U', 'E', 'O', 'Blink', 'Blink_L', 'Blink_R']);
    expect(plan.visemeScheme).toBe('vowels');
    expect(plan.visemes.aa).toBe('A');
    expect(plan.blink).toEqual({ both: 'Blink', left: 'Blink_L', right: 'Blink_R' });
    expect(detectMorphs(['あ', 'い', 'う']).visemeScheme).toBe('vowels');
  });

  it('falls back to jaw bone or none', () => {
    const plan = detectMorphs(['Smile', 'Angry']);
    expect(lipSyncKind(plan, true)).toBe('jaw');
    expect(lipSyncKind(plan, false)).toBe('none');
  });
});

describe('computeWeights (ARKit model)', () => {
  const plan = detectMorphs(PIZZAROPHUGES);

  it('is all zero at rest', () => {
    expect(computeWeights(plan, input())).toEqual({});
  });

  it('AI speech opens the jaw and shapes vowels', () => {
    const aa = computeWeights(plan, input({ visemes: { ...ZERO_VISEMES, aa: 1 } }));
    const ou = computeWeights(plan, input({ visemes: { ...ZERO_VISEMES, ou: 1 } }));
    const ee = computeWeights(plan, input({ visemes: { ...ZERO_VISEMES, ee: 1 } }));
    expect(aa.jawOpen).toBeGreaterThan(0.7);
    expect(ou.mouthPucker).toBeGreaterThan(0.8);
    expect(ou.jawOpen ?? 0).toBeLessThan(aa.jawOpen!);
    expect(ee.mouthStretchLeft).toBeGreaterThan(0.5);
    expect(ee.mouthStretchRight).toBe(ee.mouthStretchLeft);
  });

  it('camera face tracking passes through and the stronger source wins', () => {
    const w = computeWeights(plan, input({ blendshapes: { jawOpen: 0.9, mouthSmileLeft: 0.4 }, visemes: { ...ZERO_VISEMES, aa: 0.5 } }));
    expect(w.jawOpen).toBe(0.9);
    expect(w.mouthSmileLeft).toBe(0.4);
  });

  it('AI emotions drive the mouth; shapes the model lacks are skipped', () => {
    const happy = computeWeights(plan, input({ emotion: { name: 'happy', weight: 1 } }));
    expect(happy.mouthSmileLeft).toBeCloseTo(0.8);
    expect(happy.cheekSquintLeft).toBeUndefined();
    const sad = computeWeights(plan, input({ emotion: { name: 'sad', weight: 0.5 } }));
    expect(sad.mouthFrownRight).toBeCloseTo(0.35);
  });

  it('clamps everything to 0..1', () => {
    const w = computeWeights(plan, input({ blendshapes: { jawOpen: 4 }, visemes: { aa: 2, ih: 2, ou: 2, ee: 2, oh: 2 } }));
    for (const v of Object.values(w)) expect(v).toBeLessThanOrEqual(1);
  });
});

describe('computeWeights (viseme / vowel models)', () => {
  it('drives viseme shapes directly and lets the camera drive them when there is no ARKit mouth', () => {
    const plan = detectMorphs(['A', 'I', 'U', 'E', 'O']);
    expect(computeWeights(plan, input({ visemes: { ...ZERO_VISEMES, oh: 0.6 } })).O).toBeCloseTo(0.6);
    expect(computeWeights(plan, input({ blendshapes: { jawOpen: 0.8 } })).A).toBeCloseTo(0.8);
  });
});
