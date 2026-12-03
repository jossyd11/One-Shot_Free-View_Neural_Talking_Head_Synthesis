import type { Blendshapes, Emotion, Visemes } from '../tracking/types';
import type { LipSyncKind } from './Avatar';

/** The 52 ARKit blendshape names (also used by MediaPipe, Ready Player Me, Character Creator…). */
export const ARKIT_SHAPES = [
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
  'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
  'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight',
  'eyeWideLeft', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel',
  'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker',
  'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft',
  'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
  'noseSneerLeft', 'noseSneerRight', 'tongueOut',
] as const;
export type ArkitShape = (typeof ARKIT_SHAPES)[number];

type VisemeKey = keyof Visemes;

export interface MorphPlan {
  /** ARKit shape -> the model's own morph target name. */
  arkit: Partial<Record<ArkitShape, string>>;
  /** Dedicated speech shapes (Oculus/Ready Player Me visemes or VRoid-style vowels). */
  visemes: Partial<Record<VisemeKey, string>>;
  visemeScheme: 'oculus' | 'vowels' | null;
  /** Blink shapes for models without ARKit eyes. */
  blink: { both?: string; left?: string; right?: string };
}

const norm = (name: string): string => {
  let n = name.toLowerCase().replace(/[^a-z0-9\u3040-\u30ff]/g, '');
  // "mouthSmile_L" / "Blink.R" style suffixes
  if (/[_.\s-]l$/i.test(name)) n = n.replace(/l$/, 'left');
  else if (/[_.\s-]r$/i.test(name)) n = n.replace(/r$/, 'right');
  return n;
};

const OCULUS: Record<VisemeKey, string> = { aa: 'aa', ih: 'e', ee: 'i', oh: 'o', ou: 'u' };
const VOWELS: Record<VisemeKey, string[]> = {
  aa: ['aa', 'a', 'あ'],
  ih: ['ih', 'e', 'え'],
  ou: ['ou', 'u', 'う'],
  ee: ['ee', 'i', 'い'],
  oh: ['oh', 'o', 'お'],
};

/** Works out which of a model's morph targets PIXELLOOM can drive, from their names alone. */
export function detectMorphs(names: readonly string[]): MorphPlan {
  const plan: MorphPlan = { arkit: {}, visemes: {}, visemeScheme: null, blink: {} };
  const entries = [...new Set(names)].map((n) => ({ name: n, n: norm(n) }));

  // ARKit: exact normalised match first, then suffix match (e.g. "blendShape1.jawOpen").
  for (const shape of ARKIT_SHAPES) {
    const c = shape.toLowerCase();
    const exact = entries.find((e) => e.n === c);
    const suffix = exact ? undefined : entries.filter((e) => e.n.endsWith(c)).sort((a, b) => a.n.length - b.n.length)[0];
    const hit = exact ?? suffix;
    if (hit) plan.arkit[shape] = hit.name;
  }

  // Oculus / Ready Player Me ("viseme_aa") and VRChat ("vrc.v_aa") visemes.
  for (const key of Object.keys(OCULUS) as VisemeKey[]) {
    const s = OCULUS[key];
    const hit = entries.find((e) => e.n.endsWith(`viseme${s}`) || e.n === `vrcv${s}`);
    if (hit) plan.visemes[key] = hit.name;
  }
  if (Object.keys(plan.visemes).length >= 3) plan.visemeScheme = 'oculus';
  else {
    plan.visemes = {};
    for (const key of Object.keys(VOWELS) as VisemeKey[]) {
      const hit = entries.find((e) => VOWELS[key].includes(e.n));
      if (hit) plan.visemes[key] = hit.name;
    }
    if (Object.keys(plan.visemes).length >= 3) plan.visemeScheme = 'vowels';
    else plan.visemes = {};
  }

  if (!plan.arkit.eyeBlinkLeft && !plan.arkit.eyeBlinkRight) {
    const find = (cands: string[]) => entries.find((e) => cands.includes(e.n))?.name;
    plan.blink = {
      both: find(['blink', 'eyeblink', 'eyesclosed', 'まばたき']),
      left: find(['blinkleft', 'eyeclosedleft']),
      right: find(['blinkright', 'eyeclosedright']),
    };
  }
  return plan;
}

/** Every morph name the plan may write to (so unused ones are reset to 0 each frame). */
export function drivenNames(plan: MorphPlan): string[] {
  return [
    ...new Set([
      ...Object.values(plan.arkit),
      ...Object.values(plan.visemes),
      ...Object.values(plan.blink).filter((x): x is string => !!x),
    ]),
  ];
}

export function lipSyncKind(plan: MorphPlan, hasJawBone: boolean): LipSyncKind {
  if (plan.visemeScheme === 'oculus') return 'visemes';
  if (plan.arkit.jawOpen) return 'arkit';
  if (plan.visemeScheme === 'vowels') return 'vowels';
  return hasJawBone ? 'jaw' : 'none';
}

export interface WeightInput {
  blendshapes: Blendshapes;
  visemes: Readonly<Visemes>;
  emotion: Emotion | null;
}

const c01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Per-frame morph weights keyed by the model's own target names. Every source (camera face,
 * speech visemes, AI emotion) is combined with max(), so whichever is stronger wins.
 */
export function computeWeights(plan: MorphPlan, input: WeightInput): Record<string, number> {
  const out: Record<string, number> = {};
  const put = (name: string | undefined, v: number): void => {
    if (name && v > 0) out[name] = Math.max(out[name] ?? 0, c01(v));
  };
  const a = (shape: ArkitShape, v: number): void => put(plan.arkit[shape], v);
  const face = (k: string): number => c01(input.blendshapes[k] ?? 0);
  const vis = input.visemes;
  const emo = input.emotion;
  const e = (name: string): number => (emo && emo.name === name ? emo.weight : 0);

  // 1. Camera face tracking passes straight through.
  for (const shape of Object.keys(plan.arkit) as ArkitShape[]) a(shape, face(shape));

  // 2. Speech.
  if (plan.visemeScheme) {
    for (const k of Object.keys(plan.visemes) as VisemeKey[]) put(plan.visemes[k], vis[k]);
    if (!plan.arkit.jawOpen) {
      // No ARKit mouth: let the camera drive the speech shapes too.
      const jaw = face('jawOpen');
      put(plan.visemes.aa, jaw * (1 - face('mouthPucker') * 0.6));
      put(plan.visemes.ou, face('mouthPucker') * 0.9);
      put(plan.visemes.oh, face('mouthFunnel') * 0.9);
    }
  } else {
    // Build mouth shapes for each vowel out of ARKit primitives.
    a('jawOpen', vis.aa * 0.8 + vis.oh * 0.55 + vis.ou * 0.3 + vis.ih * 0.4 + vis.ee * 0.3);
    a('mouthFunnel', vis.oh * 0.7 + vis.ou * 0.35);
    a('mouthPucker', vis.ou * 0.9 + vis.oh * 0.2);
    for (const s of ['Left', 'Right'] as const) {
      a(`mouthStretch${s}`, vis.ee * 0.55 + vis.ih * 0.35);
      a(`mouthUpperUp${s}`, vis.ih * 0.25 + vis.aa * 0.15);
      a(`mouthLowerDown${s}`, vis.aa * 0.35 + vis.ih * 0.2);
    }
  }

  // 3. Emotions from the AI co-host.
  for (const s of ['Left', 'Right'] as const) {
    a(`mouthSmile${s}`, e('happy') * 0.8 + e('relaxed') * 0.3);
    a(`cheekSquint${s}`, e('happy') * 0.4);
    a(`eyeSquint${s}`, e('happy') * 0.3 + e('relaxed') * 0.2);
    a(`mouthFrown${s}`, e('sad') * 0.7 + e('angry') * 0.3);
    a(`browDown${s}`, e('angry') * 0.7);
    a(`mouthPress${s}`, e('angry') * 0.4);
    a(`noseSneer${s}`, e('angry') * 0.4);
    a(`browOuterUp${s}`, e('surprised') * 0.7);
    a(`eyeWide${s}`, e('surprised') * 0.6);
  }
  a('browInnerUp', e('sad') * 0.6 + e('surprised') * 0.7);
  a('jawOpen', e('surprised') * 0.2);

  // 4. Blink for non-ARKit eyes.
  put(plan.blink.both, Math.max(face('eyeBlinkLeft'), face('eyeBlinkRight')));
  put(plan.blink.left, face('eyeBlinkLeft'));
  put(plan.blink.right, face('eyeBlinkRight'));
  return out;
}
