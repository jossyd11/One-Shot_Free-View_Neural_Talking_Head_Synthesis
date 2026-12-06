import {
  AnimationAction,
  AnimationClip,
  AnimationMixer,
  LoopPingPong,
  Box3,
  Color,
  Group,
  LoopOnce,
  LoopRepeat,
  Mesh,
  MeshStandardMaterial,
  SkinnedMesh,
  Object3D,
  Vector3,
  VectorKeyframeTrack,
  type Material,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { WeaponName } from '../arcade/types';
import type { HeroAnim } from '../core/hero';
import { makeProp } from './props';
import { curl, reach } from './grip';

/**
 * The PIXPAKO character (from the project's Google Drive, 38 MB), bundled with meshopt-compressed
 * geometry and animation and WebP textures: 2048 px for computers (2.2 MB), 1024 px for phones
 * (1.3 MB, about a quarter of the GPU memory).
 */
export const PAKO_URLS = { full: '/avatars/pixpako-v2.glb', lite: '/avatars/pixpako-lite-v2.glb' } as const;

/** Colours for chat racers, picked with "join 0" … "join 8" (0 keeps the original look). */
export const SKIN_TINTS: readonly string[] = ['#ffffff', '#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];

/**
 * Which clip plays for each state. Names are matched exactly first, then by pattern, so a
 * re-exported character with similar Mixamo clip names still works.
 */
const CLIP_RULES: Record<HeroAnim, { names: string[]; pattern: RegExp }> = {
  idle: { names: ['Idle', 'Superlove_Pop_Dance'], pattern: /idle|breath/i },
  walk: { names: ['Walking'], pattern: /^walk(ing)?$/i },
  run: { names: ['Running'], pattern: /run/i },
  jump: { names: ['Back_Jump_inplace'], pattern: /jump/i },
  flip: { names: ['Backflip_Sweep_Kick_inplace'], pattern: /flip/i },
  fall: { names: ['Back_Jump_inplace'], pattern: /jump|fall/i },
  kick: { names: ['Step_in_High_Kick', 'Backflip_Sweep_Kick_inplace'], pattern: /kick/i },
  block: { names: ['Block5'], pattern: /block/i },
  crouch: { names: ['Block5'], pattern: /crouch|block/i },
  dance: { names: ['ymca_dance', 'Superlove_Pop_Dance'], pattern: /dance/i },
  hurt: { names: ['Stumble_Walk_inplace'], pattern: /stumble|hit|hurt/i },
  win: { names: ['Superlove_Pop_Dance', 'ymca_dance'], pattern: /dance|cheer|victory/i },
  // Pulling up onto a ledge: the knees-up gather at the start of the jump clip.
  climb: { names: ['Back_Jump_inplace'], pattern: /climb|jump/i },
  // Placeholder poses until real climbing and hanging clips are retargeted onto the rig: the held
  // "arms forward" frames of Block5. Clips named *climb* / *hang* in a re-exported GLB win.
  climbwall: { names: ['Climbing', 'Climbing_Up_Wall'], pattern: /climb(ing)?_?(up|wall)?$|ladder/i },
  hang: { names: ['Hanging_Idle', 'Hanging'], pattern: /hang/i },
};

/**
 * Per-state playback: which part of the clip to use (seconds), speed, and looping. Chosen by
 * rendering PIXPAKO's clips frame by frame: the file has no idle clip, the backflip lives inside
 * "Backflip_Sweep_Kick", the clean high kick is "Step_in_High_Kick", and "Block5" curls up (used
 * for crouching).
 */
interface ClipCut {
  from?: number;
  to?: number;
  speed?: number;
  loop?: boolean;
  /** Hold the last frame instead of looping (one-shot poses such as the jump). */
  hold?: boolean;
  /** Loop back and forth (turns a short neutral stretch into a breathing idle). */
  pingPong?: boolean;
  /** Use only the first clip listed for the state (cuts are timed for it). */
  first?: boolean;
}
const CUTS: Partial<Record<HeroAnim, ClipCut>> = {
  idle: { from: 0, to: 0.25, speed: 0.12, pingPong: true, first: true },
  jump: { from: 0.18, to: 0.45, speed: 0.9, hold: true },
  fall: { from: 0.45, to: 0.7, speed: 0.6, hold: true },
  flip: { from: 1.95, to: 3.3, speed: 1.5, hold: true },
  // The high kick: chamber, full extension (0.49-0.65 s), recoil. 0.47 s at this speed, matching
  // the kick's hit window (HERO.kickFrom..kickTo lands on the extension).
  kick: { from: 0.25, to: 1.0, speed: 1.6, first: true },
  climb: { from: 0.04, to: 0.2, speed: 1.3, hold: true },
  block: { from: 0.3, to: 0.7, speed: 0.8, hold: true },
  crouch: { from: 0.3, to: 0.7, speed: 0.8, hold: true },
  hurt: { from: 0, to: 0.8, speed: 1.4, hold: true },
};

export interface PakoAsset {
  gltf: GLTF;
  /** Prepared clips per state (cut, in place). */
  clips: Map<HeroAnim, AnimationClip[]>;
  height: number;
}

let assetPromise: Promise<PakoAsset> | null = null;

export function loadPako(lite: boolean, onProgress?: (f: number) => void): Promise<PakoAsset> {
  assetPromise ??= (async () => {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(lite ? PAKO_URLS.lite : PAKO_URLS.full, (e) => e.total && onProgress?.(e.loaded / e.total));
    tuneMaterials(gltf.scene);
    const height = new Box3().setFromObject(gltf.scene).getSize(new Vector3()).y;
    return { gltf, clips: prepareClips(gltf.animations), height: height || 1.7 };
  })();
  assetPromise.catch(() => (assetPromise = null));
  return assetPromise;
}

/**
 * PIXPAKO's material is one baked scan texture set. Its metalness map reads as dark chrome once
 * the sky environment is on, and its baked shading goes muddy in shadow. So: metalness scaled
 * to 35%, reflections at 75%, and a faint self-light from the colour map (8%) so the face and
 * suit keep their colours in shade. Every actor's clone inherits this.
 */
export function tuneMaterials(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const std = mat as MeshStandardMaterial;
      if (!std.isMeshStandardMaterial) continue;
      std.metalness = Math.min(std.metalness, 0.35);
      std.envMapIntensity = 0.75;
      if (std.map && !std.emissiveMap) {
        std.emissiveMap = std.map;
        std.emissive.set('#ffffff');
        std.emissiveIntensity = 0.08;
      }
      std.needsUpdate = true;
    }
  });
}

/** Keeps every clip in place: hip x/z translation (root motion) is pinned to its first value. */
function inPlace(clip: AnimationClip): AnimationClip {
  const c = clip.clone();
  for (const t of c.tracks) {
    if (!(t instanceof VectorKeyframeTrack) || !/hips\.position$/i.test(t.name)) continue;
    const v = t.values;
    const x0 = v[0]!;
    const z0 = v[2]!;
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0;
      v[i + 2] = z0;
    }
  }
  return c;
}

/**
 * A time range of a clip, re-sampled at 30 fps. Sampling (rather than picking existing keys)
 * keeps exact poses at the cut points even when the file's keyframes were thinned out.
 */
export function cut(clip: AnimationClip, from = 0, to = clip.duration): AnimationClip {
  const end = Math.min(to, clip.duration);
  if ((from <= 0 && end >= clip.duration) || end - from < 0.05) return clip;
  const fps = 30;
  const n = Math.max(2, Math.round((end - from) * fps) + 1);
  const times = new Float32Array(n);
  for (let i = 0; i < n; i++) times[i] = (i * (end - from)) / (n - 1);
  const tracks = clip.tracks.map((track) => {
    const size = track.getValueSize();
    const interp = track.createInterpolant();
    const values = new Float32Array(n * size);
    for (let i = 0; i < n; i++) values.set(interp.evaluate(from + times[i]!), i * size);
    const Track = track.constructor as new (name: string, times: Float32Array, values: Float32Array) => typeof track;
    return new Track(track.name, times, values);
  });
  return new AnimationClip(`${clip.name}@${from}`, end - from, tracks);
}

/**
 * Stand-in poses for states the file has no clip for (instead of walking in mid-air): the clip and
 * the held part of it. Replaced automatically once a GLB brings real climb / hang clips.
 */
const PLACEHOLDER: Partial<Record<HeroAnim, { clip: string; cut: ClipCut }>> = {
  climbwall: { clip: 'Block5', cut: { from: 0.3, to: 0.7, speed: 0.8, hold: true } },
  hang: { clip: 'Block5', cut: { from: 0.55, to: 0.7, speed: 0.6, hold: true } },
};

/** Playback settings for a prepared clip (`state:ClipName`), placeholders included. */
function cutOf(state: HeroAnim, preparedName: string): ClipCut | undefined {
  const stand = PLACEHOLDER[state];
  if (stand && preparedName === `${state}:${stand.clip}`) return stand.cut;
  return CUTS[state];
}

export function prepareClips(all: readonly AnimationClip[]): Map<HeroAnim, AnimationClip[]> {
  const out = new Map<HeroAnim, AnimationClip[]>();
  const byName = new Map(all.map((c) => [c.name, c]));
  const walk = all.find((c) => CLIP_RULES.walk.pattern.test(c.name)) ?? all[0];
  for (const [state, rule] of Object.entries(CLIP_RULES) as [HeroAnim, (typeof CLIP_RULES)[HeroAnim]][]) {
    let found = rule.names.map((n) => byName.get(n)).filter((c): c is AnimationClip => !!c);
    if (!found.length) found = all.filter((c) => rule.pattern.test(c.name)).slice(0, 2);
    let c = CUTS[state];
    const stand = PLACEHOLDER[state];
    if (!found.length && stand && byName.get(stand.clip)) {
      found = [byName.get(stand.clip)!];
      c = stand.cut;
    }
    if (!found.length && walk) found = [walk];
    if (c?.first) found = found.slice(0, 1);
    out.set(
      state,
      found.map((clip) => {
        const prepared = cut(inPlace(clip), c?.from, c?.to);
        prepared.name = `${state}:${clip.name}`;
        return prepared;
      }),
    );
  }
  return out;
}

/** Grip per prop: rotation (x, y, z) in the hand bone's space and an offset along the fingers (m). */
const PROP_GRIP: Record<WeaponName, [number, number, number, number]> = {
  sword: [Math.PI / 2, 0, 0, 0.08],
  blaster: [Math.PI / 2, 0, 0, 0.08],
  // Raised, ready to strike.
  hammer: [0, 0, -Math.PI / 2, 0.08],
  // Canopy up over the head.
  umbrella: [0, 0, -Math.PI * 0.75, 0.08],
};

/** One PIXPAKO in the scene (the hero or a chat racer). */
export class PakoActor {
  readonly root = new Group();
  private readonly model: Object3D;
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<string, AnimationAction>();
  private current: AnimationAction | null = null;
  private state: HeroAnim | null = null;
  private variant = 0;
  private yaw = Math.PI / 2;
  private readonly materials: MeshStandardMaterial[] = [];
  private hand: Object3D | null = null;
  /** Between root and model: squash / stretch and lean (feet stay planted at the origin). */
  private readonly tilt = new Group();
  private readonly lastPos = new Vector3(Number.NaN, 0, 0);
  private prevVy = 0;
  private squash = 0;
  private squashV = 0;
  private lean = 0;
  private topDown = false;
  private prop: Object3D | null = null;
  private propName: WeaponName | null = null;
  /** Holds the current pose (PAKOENGINE's "Still Reaching" freeze): animation and body feel stop. */
  frozen = false;
  /** Arm chains for gripping: [upper arm, forearm], the hand, and its finger bones (per side). */
  private readonly arms: { joints: Object3D[]; hand: Object3D; fingers: Object3D[] }[] = [];
  /** World points the hands hold on to (climbing), or null for the animation's own arms. */
  private grips: [Vector3, Vector3] | null = null;

  constructor(
    private readonly asset: PakoAsset,
    height = 1.6,
    tint?: string,
  ) {
    this.model = cloneSkinned(asset.gltf.scene);
    const s = height / asset.height;
    this.model.scale.setScalar(s);
    this.model.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false;
      if (tint && tint !== '#ffffff') {
        const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((mat: Material) => {
          const c = mat.clone() as MeshStandardMaterial;
          c.color = new Color(tint).lerp(new Color('#ffffff'), 0.35);
          this.materials.push(c);
          return c;
        });
        m.material = Array.isArray(m.material) ? mats : mats[0]!;
      }
    });
    this.tilt.add(this.model);
    this.root.add(this.tilt);
    this.mixer = new AnimationMixer(this.model);
    this.model.traverse((o) => {
      if (!this.hand && /RightHand$/i.test(o.name)) this.hand = o;
    });
    for (const side of ['Left', 'Right']) {
      const find = (re: RegExp): Object3D | undefined => {
        let hit: Object3D | undefined;
        this.model.traverse((o) => {
          if (!hit && re.test(o.name)) hit = o;
        });
        return hit;
      };
      const upper = find(new RegExp(`${side}Arm$`, 'i'));
      const fore = find(new RegExp(`${side}ForeArm$`, 'i'));
      const hand = find(new RegExp(`${side}Hand$`, 'i'));
      if (!upper || !fore || !hand) continue;
      const fingers: Object3D[] = [];
      hand.traverse((o) => {
        if (o !== hand && new RegExp(`${side}Hand(Thumb|Index|Middle|Ring|Pinky)[1-3]$`, 'i').test(o.name)) fingers.push(o);
      });
      this.arms.push({ joints: [upper, fore], hand, fingers });
    }
  }

  /** Puts a prop (candy-cane sword, blaster, hammer, umbrella) in PIXPAKO's right hand. */
  setWeapon(name: WeaponName | null): void {
    if (name === this.propName) return;
    this.propName = name;
    if (this.prop) {
      (this.prop.userData.dispose as (() => void) | undefined)?.();
      this.prop.removeFromParent();
      this.prop = null;
    }
    if (!name || !this.hand) return;
    const prop = makeProp(name);
    // Props are built in metres; undo the bone chain's scale so they stay life size.
    this.model.updateMatrixWorld(true);
    const ws = new Vector3();
    this.hand.getWorldScale(ws);
    const rs = new Vector3();
    this.root.getWorldScale(rs);
    prop.scale.setScalar((rs.x || 1) / (ws.x || 1));
    // Mixamo hand bones point their Y axis along the fingers; grip the prop across the palm.
    const grip = PROP_GRIP[name];
    prop.rotation.set(grip[0], grip[1], grip[2]);
    prop.position.set(0, grip[3] / (ws.x || 1) * (rs.x || 1), 0);
    this.hand.add(prop);
    this.prop = prop;
  }

  /** Faces any direction (top-down games): radians, 0 = towards the camera. */
  faceAngle(angle: number, dt: number): void {
    this.topDown = true;
    let d = angle - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * 12);
    this.model.rotation.y = this.yaw;
  }

  private action(state: HeroAnim): AnimationAction | null {
    const list = this.asset.clips.get(state);
    if (!list?.length) return null;
    const clip = list[this.variant % list.length]!;
    const c = cutOf(state, clip.name);
    let a = this.actions.get(clip.name);
    if (!a) {
      a = this.mixer.clipAction(clip);
      const once = c?.hold || (c && c.loop === false) || state === 'kick';
      a.setLoop(once ? LoopOnce : c?.pingPong ? LoopPingPong : LoopRepeat, once ? 1 : Infinity);
      a.clampWhenFinished = !!c?.hold;
      this.actions.set(clip.name, a);
    }
    a.timeScale = c?.speed ?? 1;
    return a;
  }

  /** Switches animation state with a short cross-fade. `speed` scales walk/run to the movement. */
  play(state: HeroAnim, speed = 1): void {
    if (state !== this.state) {
      if (state === 'dance' || state === 'win') this.variant++;
      const next = this.action(state);
      if (next && next !== this.current) {
        next.reset().setEffectiveWeight(1).play();
        const fade = state === 'kick' || state === 'jump' || state === 'flip' || state === 'climb' ? 0.07 : state === 'fall' ? 0.12 : 0.18;
        if (this.current) next.crossFadeFrom(this.current, fade, false);
        this.current = next;
      } else if (next) next.reset().play();
      this.state = state;
    }
    if (this.current && (state === 'walk' || state === 'run')) this.current.timeScale = speed;
  }

  /** Faces left or right, turned a little towards the camera so the face stays visible. */
  face(dir: number, dt: number): void {
    // Back to side-view behaviour (body lean) after a faceAngle() turn, e.g. climbing.
    this.topDown = false;
    const target = dir >= 0 ? Math.PI / 2 - 0.4 : -(Math.PI / 2 - 0.4);
    this.yaw += (target - this.yaw) * Math.min(1, dt * 12);
    this.model.rotation.y = this.yaw;
  }

  update(dt: number): void {
    if (this.frozen) return;
    this.feel(dt);
    this.mixer.update(dt);
    if (this.grips) this.applyGrips();
  }

  /**
   * Hands on the grip points (left, right) in world space, e.g. ladder rungs; null releases them
   * to the animation. Applied after each animation update.
   */
  setGrips(grips: [Vector3, Vector3] | null): void {
    this.grips = grips;
  }

  private applyGrips(): void {
    const [l, r] = this.grips!;
    this.root.updateMatrixWorld(true);
    // arms[0] is the rig's left side: with PIXPAKO facing the surface that is screen left.
    this.arms.forEach((arm, i) => {
      reach(arm.joints, arm.hand, i === 0 ? l : r);
      curl(arm.fingers, 0.9);
    });
  }

  /** Kick of squash (negative) or stretch (positive), e.g. from a game event. */
  impulse(amount: number): void {
    this.squashV += amount;
  }

  /**
   * Body language read from how the root moves (so every game gets it for free): a squash on
   * landing, a stretch on take-off, and a lean into fast runs. Springs keep it smooth.
   */
  private feel(dt: number): void {
    const p = this.root.position;
    if (dt > 0 && Number.isFinite(this.lastPos.x)) {
      const dx = p.x - this.lastPos.x;
      const dy = p.y - this.lastPos.y;
      if (Math.abs(dx) < 1.5 && Math.abs(dy) < 1.5) {
        const vx = dx / dt;
        const vy = dy / dt;
        if (this.prevVy < -5 && vy > -0.5) this.squashV -= Math.min(5, 1.2 - this.prevVy * 0.22);
        else if (this.prevVy < 2 && vy > 7) this.squashV += 3.2;
        const want = this.topDown || this.state === 'kick' || this.state === 'climb' ? 0 : Math.max(-0.15, Math.min(0.15, -vx * 0.022));
        this.lean += (want - this.lean) * Math.min(1, dt * 8);
        this.prevVy = vy;
      } else this.prevVy = 0; // teleported (respawn, new round)
    }
    this.lastPos.copy(p);
    // Damped spring back to neutral (~0.25 s).
    this.squashV += (-this.squash * 220 - this.squashV * 16) * dt;
    this.squash = Math.max(-0.22, Math.min(0.18, this.squash + this.squashV * dt));
    const side = 1 - this.squash * 0.55;
    this.tilt.scale.set(side, 1 + this.squash, side);
    this.tilt.rotation.z = this.lean;
  }

  setShadow(cast: boolean): void {
    this.model.traverse((o) => {
      if ((o as Mesh).isMesh) o.castShadow = cast;
    });
  }

  dispose(): void {
    this.setWeapon(null);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.materials.forEach((m) => m.dispose());
    // Each clone has its own skeleton, and the renderer gives every skeleton a bone texture.
    this.model.traverse((o) => {
      const sk = o as SkinnedMesh;
      if (sk.isSkinnedMesh) sk.skeleton.dispose();
    });
    this.root.removeFromParent();
  }
}
