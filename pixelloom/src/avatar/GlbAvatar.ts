import {
  AnimationClip,
  AnimationMixer,
  Box3,
  Euler,
  Group,
  LoopOnce,
  LoopPingPong,
  LoopRepeat,
  Quaternion,
  Vector3,
  type AnimationAction,
  type Material,
  type Mesh,
  type Object3D,
  type Texture,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clamp01, damp, type Avatar, type AvatarCapabilities, type GestureName } from './Avatar';
import { IDLE_POSE as IDLE_DANCE } from '../dance/choreographer';
import { EMPTY_BODY } from '../body/types';
import { framingFromBox, type Framing } from './framing';
import { computeWeights, detectMorphs, drivenNames, lipSyncKind, type MorphPlan } from './morphMap';
import { classifyClips, findBone, type ClipSet } from './rig';
import { visemeOpenness } from '../audio/visemes';
import { DanceRig, findArmChains } from './DanceRig';
import { BodyRig, findFingers, findLegChains } from './BodyRig';
import type { TrackingFrame } from '../tracking/types';

interface MorphSlot {
  influences: number[];
  index: number;
}

const FADE = 0.35;
const TALK_HOLD = 0.7; // seconds of silence before the body stops "talking"

/**
 * Any rigged glTF/GLB character (Mixamo, Blender, Ready Player Me, Meshy, Tripo, Character
 * Creator…). Capabilities are discovered from names at load time:
 *  - morph targets  -> lip-sync, face tracking, AI emotions (see morphMap.ts)
 *  - head/neck bone -> head tracking and idle sway
 *  - jaw bone       -> fallback lip-sync when there are no mouth shapes
 *  - idle/talk/wave/cheer/clap clips -> body language while the AI speaks
 */
export class GlbAvatar implements Avatar {
  readonly root = new Group();
  readonly framing: Framing;
  readonly capabilities: AvatarCapabilities;

  private readonly plan: MorphPlan;
  private readonly slots = new Map<string, MorphSlot[]>();
  private readonly driven: string[];
  private readonly head: Object3D | null;
  private readonly neck: Object3D | null;
  private readonly jaw: Object3D | null;
  private readonly rest = new Map<Object3D, Quaternion>();
  private readonly animated = new Set<string>();

  private readonly dance: DanceRig | null = null;
  private readonly body: BodyRig | null = null;
  private readonly animatedObjs = new Set<Object3D>();
  private readonly danceBones = new Set<Object3D>();
  private readonly height: number;
  private readonly mixer: AnimationMixer | null = null;
  private readonly actions = new Map<string, AnimationAction>();
  private readonly clips: ClipSet;
  private base: AnimationAction | null = null;
  private gesture: AnimationAction | null = null;
  private talking = false;
  private talkHold = 0;

  private pitch = 0;
  private yaw = 0;
  private roll = 0;
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly qRoot = new Quaternion();
  private readonly euler = new Euler();

  constructor(gltf: GLTF) {
    const scene = gltf.scene;
    this.root.add(scene);

    const morphNames: string[] = [];
    const nodeNames: string[] = [];
    const byName = new Map<string, Object3D>();
    scene.traverse((o) => {
      o.frustumCulled = false; // skinned bounds are bind-pose only; animations would clip
      if (o.name) {
        nodeNames.push(o.name);
        if (!byName.has(o.name)) byName.set(o.name, o);
      }
      const mesh = o as Mesh;
      if (mesh.isMesh && mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
          morphNames.push(name);
          const list = this.slots.get(name) ?? [];
          list.push({ influences: mesh.morphTargetInfluences, index });
          this.slots.set(name, list);
        }
      }
    });

    this.plan = detectMorphs(morphNames);
    this.driven = drivenNames(this.plan);
    const bone = (kind: 'head' | 'neck' | 'jaw'): Object3D | null => {
      const n = findBone(nodeNames, kind);
      return n ? byName.get(n) ?? null : null;
    };
    this.head = bone('head');
    this.neck = bone('neck');
    this.jaw = this.plan.arkit.jawOpen || this.plan.visemeScheme ? null : bone('jaw');
    for (const b of [this.head, this.neck, this.jaw]) if (b) this.rest.set(b, b.quaternion.clone());

    // Animations: only the clips we use get actions (locomotion, combat etc. are ignored).
    const clipByName = new Map(gltf.animations.map((c) => [c.name, c] as [string, AnimationClip]));
    this.clips = classifyClips([...clipByName.keys()]);
    const used = [this.clips.idle, ...this.clips.talk, ...Object.values(this.clips.gestures)].filter(
      (n): n is string => !!n,
    );
    // Capture the bind pose, then relax T-pose arms *before* the mixer binds, so the relaxed
    // pose becomes the neutral every animation fades back to.
    const bind = new Map<string, Quaternion>();
    scene.traverse((o) => void (o.name && bind.set(o.name, o.quaternion.clone())));
    scene.updateMatrixWorld(true);
    if (this.neck) relaxArms(this.neck);
    if (used.length) {
      this.mixer = new AnimationMixer(scene);
      for (const name of used) {
        if (name !== this.clips.idle) clipByName.set(name, trimBindPose(clipByName.get(name)!, bind));
      }
      for (const name of used) {
        const clip = clipByName.get(name)!;
        for (const t of clip.tracks) this.animated.add(t.name.split('.')[0]!);
        const action = this.mixer.clipAction(clip);
        this.actions.set(name, action);
      }
      this.mixer.addEventListener('finished', (e) => this.onFinished(e.action as AnimationAction));
      this.mixer.addEventListener('loop', (e) => this.onLoop(e.action as AnimationAction));
      const idle = this.clips.idle ? this.actions.get(this.clips.idle)! : null;
      if (idle) {
        idle.setLoop(LoopRepeat, Infinity).play();
        this.base = idle;
      }
    }

    scene.updateMatrixWorld(true);
    const box = new Box3().setFromObject(scene);
    this.framing = framingFromBox(box.min.toArray(), box.max.toArray());
    this.height = box.max.y - box.min.y;

    // Dance rig: chest = the neck's parent, spine = the chest's parent. Bones that the model's
    // clips animate blend from their animated value; the rest from the relaxed rest pose.
    const chest = this.neck?.parent ?? null;
    if (chest) {
      const spine = chest.parent && chest.parent !== scene ? chest.parent : null;
      const arms = findArmChains(chest, this.neck, this.root);
      const animated = this.animatedObjs;
      scene.traverse((o) => void (this.animated.has(o.name) && animated.add(o)));
      if (arms.pos || arms.neg) this.dance = new DanceRig({ root: this.root, ...arms, spine, chest, animated });
      for (const o of [arms.pos?.upper, arms.pos?.fore, arms.neg?.upper, arms.neg?.fore, spine, chest]) if (o) this.danceBones.add(o);
      // Body tracking rig: same arms/torso, plus hands, fingers (by name) and legs (structural).
      const hips = spine?.parent && spine.parent !== scene ? spine.parent : null;
      const legs = hips ? findLegChains(hips, spine, this.root) : { pos: null, neg: null };
      this.body = new BodyRig({
        root: this.root,
        ...arms,
        fingersPos: arms.pos ? findFingers(arms.pos.hand) : null,
        fingersNeg: arms.neg ? findFingers(arms.neg.hand) : null,
        legPos: legs.pos,
        legNeg: legs.neg,
        spine,
        chest,
      });
    }

    const gestures = Object.keys(this.clips.gestures) as GestureName[];
    this.capabilities = {
      kind: 'glb',
      lipSync: lipSyncKind(this.plan, !!this.jaw),
      faceShapes: this.driven.length,
      blink: !!(this.plan.arkit.eyeBlinkLeft || this.plan.blink.both || this.plan.blink.left),
      head: !!(this.head || this.neck),
      talkClips: this.clips.talk.length,
      gestures,
      dance: !!this.dance,
      body: this.body?.capabilities,
    };
  }

  // ---------------------------------------------------------------- animation state

  private fadeTo(next: AnimationAction | null): void {
    if (next === this.base) return;
    if (next) {
      // Talk clips ping-pong: trimmed clips don't end where they start, and this stays seamless.
      const isTalk = this.clips.talk.includes(next.getClip().name);
      next.reset().setEffectiveWeight(1).setLoop(isTalk ? LoopPingPong : LoopRepeat, Infinity);
      if (!this.gesture) next.fadeIn(FADE).play();
    }
    if (!this.gesture) this.base?.fadeOut(FADE);
    this.base = next;
  }

  private pickTalk(): AnimationAction | null {
    const talk = this.clips.talk.map((n) => this.actions.get(n)!).filter((a) => a !== this.base);
    const pool = talk.length ? talk : this.clips.talk.map((n) => this.actions.get(n)!);
    return pool[Math.floor(Math.random() * pool.length)] ?? null;
  }

  private onLoop(action: AnimationAction): void {
    // Vary talking gestures each loop so long replies don't look canned.
    if (this.talking && action === this.base && this.clips.talk.length > 1) this.fadeTo(this.pickTalk());
  }

  private onFinished(action: AnimationAction): void {
    if (action !== this.gesture) return;
    this.gesture = null;
    action.fadeOut(FADE);
    this.base?.reset().fadeIn(FADE).play();
  }

  playGesture(name: GestureName): boolean {
    const clipName = this.clips.gestures[name];
    const action = clipName ? this.actions.get(clipName) : undefined;
    if (!action || this.gesture) return false;
    action.reset().setLoop(LoopOnce, 1).setEffectiveWeight(1);
    action.clampWhenFinished = true;
    action.fadeIn(0.25).play();
    this.base?.fadeOut(0.25);
    this.gesture = action;
    return true;
  }

  // ---------------------------------------------------------------- per frame

  apply(frame: TrackingFrame, dt: number): void {
    // Body language follows speech (AI voice, captions, or the streamer's mic).
    const speaking = visemeOpenness(frame.visemes) > 0.06 && (frame.dance?.weight ?? 0) < 0.5;
    this.talkHold = speaking ? TALK_HOLD : Math.max(0, this.talkHold - dt);
    const talking = this.talkHold > 0 && this.clips.talk.length > 0;
    if (talking !== this.talking) {
      this.talking = talking;
      const idle = this.clips.idle ? this.actions.get(this.clips.idle)! : null;
      this.fadeTo(talking ? this.pickTalk() : idle);
    }
    this.mixer?.update(dt);
    const dance = frame.dance;
    if (this.dance) this.dance.apply(dance?.pose ?? IDLE_DANCE, dance?.weight ?? 0);
    this.root.position.y = dance ? dance.pose.bounce * dance.weight * this.height * 0.012 : 0;
    const body = frame.body;
    if (this.body) {
      const dw = dance?.weight ?? 0;
      this.body.apply(body?.pose ?? EMPTY_BODY, {
        weight: body?.weight ?? 0,
        armWeight: body?.armWeight ?? 1,
        fresh: (o) => this.animatedObjs.has(o) || (dw > 1e-3 && this.danceBones.has(o)),
      });
    }
    const root = body?.pose.root;
    const rw = root ? (body?.weight ?? 0) * root.confidence : 0;
    this.root.rotation.y = root ? root.value.yaw * rw : 0;
    this.root.position.x = root ? root.value.x * rw * this.height * 1.4 : 0;
    if (root) this.root.position.y += root.value.y * rw * this.height;

    // Face
    const weights = computeWeights(this.plan, frame);
    for (const name of this.driven) {
      const w = weights[name] ?? 0;
      for (const s of this.slots.get(name) ?? []) s.influences[s.index] = w;
    }

    // Head & neck, rotated in avatar space on top of whatever the animation does.
    const nod = dance ? dance.pose.nod * dance.weight : 0;
    this.pitch = damp(this.pitch, frame.head.pitch + nod, 30, dt);
    this.yaw = damp(this.yaw, frame.head.yaw, 30, dt);
    this.roll = damp(this.roll, frame.head.roll, 30, dt);
    if (this.neck || this.head) {
      this.root.updateMatrixWorld(true);
      this.root.getWorldQuaternion(this.qRoot);
      if (this.neck) this.rotateBone(this.neck, this.head ? 0.4 : 1);
      if (this.head) this.rotateBone(this.head, this.neck ? 0.6 : 1);
    }

    // Jaw-bone fallback for models without mouth shapes.
    if (this.jaw) {
      const open = Math.max(clamp01(frame.blendshapes.jawOpen ?? 0), visemeOpenness(frame.visemes));
      this.qa.setFromEuler(this.euler.set(open * 0.35, 0, 0));
      this.jaw.quaternion.copy(this.rest.get(this.jaw)!).multiply(this.qa);
    }
  }

  /** local' = parentWorld⁻¹ · (root · D · root⁻¹) · parentWorld · local */
  private rotateBone(bone: Object3D, share: number): void {
    const local = this.animated.has(bone.name) ? bone.quaternion : this.rest.get(bone)!;
    const d = this.qa.setFromEuler(this.euler.set(this.pitch * share, this.yaw * share, this.roll * share, 'YXZ'));
    d.premultiply(this.qRoot).multiply(this.qb.copy(this.qRoot).invert()); // avatar space -> world
    const parent = bone.parent!.getWorldQuaternion(this.qb);
    const next = parent.clone().invert().multiply(d).multiply(parent).multiply(local);
    bone.quaternion.copy(next);
    bone.updateMatrixWorld(true);
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[];
      for (const m of mats) {
        for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) (v as Texture).dispose();
        m.dispose();
      }
    });
  }
}


/**
 * Lowers T-pose arms to ~15° from the body. Upper arms are found structurally (chest -> collar ->
 * upper arm, where the chest is the neck's parent), so it works with generic names like "bone_7".
 * Arms that already hang down (A-pose, relaxed rigs) are left alone.
 */
export function relaxArms(neck: Object3D, outward = 0.26): Object3D[] {
  const chest = neck.parent;
  if (!chest) return [];
  const changed: Object3D[] = [];
  const a = new Vector3();
  const b = new Vector3();
  for (const collar of chest.children) {
    if (collar === neck) continue;
    const upper = collar.children[0];
    const fore = upper?.children[0];
    if (!upper || !fore) continue;
    upper.getWorldPosition(a);
    fore.getWorldPosition(b);
    const dir = b.sub(a);
    if (dir.lengthSq() < 1e-10) continue;
    dir.normalize();
    if (dir.y < -0.7 || Math.abs(dir.x) < 0.5) continue; // already down, or not an arm
    const target = new Vector3(Math.sign(dir.x) * Math.sin(outward), -Math.cos(outward), 0.06).normalize();
    const delta = new Quaternion().setFromUnitVectors(dir, target);
    const parent = upper.parent!.getWorldQuaternion(new Quaternion());
    upper.quaternion.copy(parent.clone().invert().multiply(delta).multiply(parent).multiply(upper.quaternion));
    upper.updateMatrixWorld(true);
    changed.push(upper);
  }
  return changed;
}

/**
 * Some exporters start and end every clip in the T-pose bind pose. Looping those (or fading into
 * them) flashes a T-pose, so we cut the parts of the clip that sit at the bind pose.
 */
export function trimBindPose(clip: AnimationClip, bind: ReadonlyMap<string, Quaternion>, steps = 60): AnimationClip {
  const tracks = clip.tracks.filter((t) => t.name.endsWith('.quaternion') && bind.has(t.name.split('.')[0]!));
  if (!tracks.length || clip.duration <= 0) return clip;
  const interps = tracks.map((t) => t.createInterpolant());
  const q = new Quaternion();
  const dev: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (clip.duration * i) / steps;
    let m = 0;
    tracks.forEach((tr, k) => {
      const v = interps[k]!.evaluate(t);
      m = Math.max(m, q.set(v[0]!, v[1]!, v[2]!, v[3]!).angleTo(bind.get(tr.name.split('.')[0]!)!));
    });
    dev.push(m);
  }
  const peak = Math.max(...dev);
  if (peak < 0.1) return clip;
  const atBind = (d: number): boolean => d <= peak * 0.15;
  if (!atBind(dev[0]!) && !atBind(dev[steps]!)) return clip;
  const strong = (d: number): boolean => d >= peak * 0.35;
  const first = dev.findIndex(strong);
  const last = dev.length - 1 - [...dev].reverse().findIndex(strong);
  const start = atBind(dev[0]!) ? (first * clip.duration) / steps : 0;
  const end = atBind(dev[steps]!) ? (last * clip.duration) / steps : clip.duration;
  if (end - start < Math.min(0.3, clip.duration * 0.3)) return clip;
  const out = clip.clone();
  for (const tr of out.tracks) tr.trim(start, end).shift(-start);
  out.duration = end - start;
  return out;
}
