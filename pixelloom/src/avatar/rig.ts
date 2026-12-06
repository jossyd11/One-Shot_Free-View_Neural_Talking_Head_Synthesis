import type { GestureName } from './Avatar';

export type BoneKind = 'head' | 'neck' | 'jaw';

const EXCLUDE = /(end|top|tip|nub)$|forehead|twist|target|(^|[^a-z])ik([^a-z]|$)/i;

/**
 * Finds a bone by role from node names. Works with Mixamo ("mixamorig:Head", sanitised by three
 * to "mixamorigHead"), VRoid ("J_Bip_C_Head"), Blender rigify ("DEF-head"), Biped ("Bip01 Head")…
 */
export function findBone(names: readonly string[], kind: BoneKind): string | null {
  const cands = names.filter((n) => !EXCLUDE.test(n));
  const byLength = (a: string, b: string): number => a.length - b.length;
  const lower = (n: string): string => n.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (kind === 'head') {
    return cands.filter((n) => lower(n).endsWith('head')).sort(byLength)[0] ?? null;
  }
  if (kind === 'neck') {
    return (
      cands.filter((n) => /neck\d*$/.test(lower(n))).sort(byLength)[0] ??
      cands.filter((n) => lower(n).includes('neck')).sort(byLength)[0] ??
      null
    );
  }
  return cands.filter((n) => lower(n).includes('jaw')).sort(byLength)[0] ?? null;
}

export interface ClipSet {
  idle: string | null;
  talk: string[];
  gestures: Partial<Record<GestureName, string>>;
}

const GESTURE_PATTERNS: Record<GestureName, RegExp> = {
  wave: /wave|hello|greet/i,
  cheer: /cheer|celebrat|victory|hooray/i,
  clap: /applau|clap/i,
};

/** Picks the clips PIXELLOOM uses from a model's animation names; locomotion etc. is ignored. */
export function classifyClips(names: readonly string[]): ClipSet {
  const idle =
    names.find((n) => n.toLowerCase() === 'idle') ?? names.find((n) => /idle/i.test(n) && !/walk|run/i.test(n)) ?? null;
  const talk = names.filter((n) => /^talk|talking|explain|conversation/i.test(n) && !/demo/i.test(n));
  const gestures: ClipSet['gestures'] = {};
  for (const g of Object.keys(GESTURE_PATTERNS) as GestureName[]) {
    const hit = names.find((n) => GESTURE_PATTERNS[g].test(n));
    if (hit) gestures[g] = hit;
  }
  return { idle, talk, gestures };
}

const GREETING = /^\s*(hi|hello|hey|heya|hiya|yo|welcome|good (morning|afternoon|evening))\b/i;

/** True when a spoken line opens with a greeting (triggers a wave). */
export const isGreeting = (text: string): boolean => GREETING.test(text);
