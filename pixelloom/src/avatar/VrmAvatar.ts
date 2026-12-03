import { Group, Euler, Quaternion, Vector3, type Object3D } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMUtils, type VRM } from '@pixiv/three-vrm';
import { clamp01, damp, type Avatar, type AvatarCapabilities } from './Avatar';
import type { Framing } from './framing';
import { DanceRig, type ArmChain } from './DanceRig';
import { BodyRig, type FingerChains, type LegChain } from './BodyRig';
import { EMPTY_BODY } from '../body/types';
import { IDLE_POSE } from '../dance/choreographer';
import type { TrackingFrame } from '../tracking/types';

export class VrmAvatar implements Avatar {
  readonly root = new Group();
  readonly framing: Framing;
  readonly capabilities: AvatarCapabilities;
  private pitch = 0;
  private yaw = 0;
  private roll = 0;
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly dance: DanceRig | null;
  private readonly body: BodyRig | null;
  private readonly fresh = new Set<Object3D>();
  private readonly danceBones = new Set<Object3D>();

  private constructor(private readonly vrm: VRM) {
    this.root.add(vrm.scene);
    vrm.scene.updateMatrixWorld(true);
    // Frame head to mid-thigh around the head bone (VRMs are ~1.6 m tall, feet at the origin).
    const head = vrm.humanoid.getRawBoneNode('head')?.getWorldPosition(new Vector3()) ?? new Vector3(0, 1.45, 0);
    this.framing = { cx: head.x, cy: head.y - 0.42, cz: head.z, width: 1.0, height: 1.5 };
    // VRM normalised bones are a T-pose with identity rotations: lower the arms to a relaxed stance.
    const arm = (name: 'leftUpperArm' | 'rightUpperArm', z: number): void => {
      const bone = vrm.humanoid.getNormalizedBoneNode(name);
      if (bone) bone.rotation.z = z;
    };
    arm('leftUpperArm', -1.2);
    arm('rightUpperArm', 1.2);
    // Dance rig on the normalised humanoid (rest = the relaxed pose set above).
    const h = vrm.humanoid;
    vrm.scene.updateMatrixWorld(true);
    const chain = (side: 'left' | 'right'): ArmChain | null => {
      const upper = h.getNormalizedBoneNode(`${side}UpperArm`);
      const fore = h.getNormalizedBoneNode(`${side}LowerArm`);
      const hand = h.getNormalizedBoneNode(`${side}Hand`);
      return upper && fore && hand ? { upper, fore, hand } : null;
    };
    const l = chain('left');
    const r = chain('right');
    const sideX = (c: ArmChain | null): number => (c ? c.upper.getWorldPosition(new Vector3()).x : 0);
    const [pos, neg] = sideX(l) >= sideX(r) ? [l, r] : [r, l];
    const spine = h.getNormalizedBoneNode('spine');
    const chest = h.getNormalizedBoneNode('chest') ?? h.getNormalizedBoneNode('upperChest');
    // Head tracking writes spine/chest every frame, so the dance blends on top of that.
    const animated = new Set([spine, chest].filter((o): o is Object3D => !!o));
    this.dance = pos || neg ? new DanceRig({ root: this.root, pos, neg, spine, chest, animated }) : null;
    for (const o of animated) this.fresh.add(o);
    for (const o of [pos?.upper, pos?.fore, neg?.upper, neg?.fore]) if (o) this.danceBones.add(o);
    const B = (n: string): Object3D | null => h.getNormalizedBoneNode(n as Parameters<typeof h.getNormalizedBoneNode>[0]);
    const fingers = (s: 'left' | 'right'): FingerChains | null => {
      const segs = (names: string[]): Object3D[] | null => {
        const list = names.map((n) => B(`${s}${n}`)).filter((o): o is Object3D => !!o);
        return list.length ? list : null;
      };
      const out: FingerChains = [
        segs(['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal']),
        segs(['IndexProximal', 'IndexIntermediate', 'IndexDistal']),
        segs(['MiddleProximal', 'MiddleIntermediate', 'MiddleDistal']),
        segs(['RingProximal', 'RingIntermediate', 'RingDistal']),
        segs(['LittleProximal', 'LittleIntermediate', 'LittleDistal']),
      ];
      return out.filter(Boolean).length >= 3 ? out : null;
    };
    const leg = (s: 'left' | 'right'): LegChain | null => {
      const upper = B(`${s}UpperLeg`);
      const lower = B(`${s}LowerLeg`);
      const foot = B(`${s}Foot`);
      return upper && lower && foot ? { upper, lower, foot, toe: B(`${s}Toes`) } : null;
    };
    const posSide = pos === l ? 'left' : 'right';
    const negSide = posSide === 'left' ? 'right' : 'left';
    this.body = new BodyRig({
      root: this.root,
      pos,
      neg,
      fingersPos: fingers(posSide),
      fingersNeg: fingers(negSide),
      legPos: leg(posSide),
      legNeg: leg(negSide),
      spine,
      chest,
    });
    this.capabilities = {
      kind: 'vrm',
      lipSync: 'vowels',
      faceShapes: Object.keys(vrm.expressionManager?.expressionMap ?? {}).length,
      blink: !!vrm.expressionManager?.getExpression('blink'),
      head: !!vrm.humanoid.getNormalizedBoneNode('head'),
      talkClips: 0,
      gestures: [],
      dance: !!this.dance,
      body: this.body?.capabilities,
    };
  }

  /** Builds from a glTF parsed with VRMLoaderPlugin registered. */
  static fromGltf(gltf: GLTF): VrmAvatar {
    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) throw new Error('This file is not a valid VRM model.');
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(vrm); // VRM 0.x faces -Z; normalise to +Z
    vrm.scene.traverse((o: Object3D) => (o.frustumCulled = false));
    return new VrmAvatar(vrm);
  }

  apply(frame: TrackingFrame, dt: number, _t: number): void {
    const b = frame.blendshapes;
    const v = (k: string) => clamp01(b[k] ?? 0);
    const em = this.vrm.expressionManager;

    if (em) {
      const vis = frame.visemes;
      const emo = frame.emotion;
      const e = (name: string) => (emo && emo.name === name ? emo.weight : 0);
      const smile = (v('mouthSmileLeft') + v('mouthSmileRight')) / 2;
      const jaw = v('jawOpen');
      const pucker = v('mouthPucker');
      const funnel = v('mouthFunnel');
      const set = (name: string, val: number) => em.setValue(name, clamp01(val));
      // Face-derived visemes, then lip-sync visemes take over whenever they're stronger.
      set('aa', Math.max(jaw * (1 - pucker * 0.6), vis.aa));
      set('ou', Math.max(pucker * 0.9, vis.ou));
      set('oh', Math.max(funnel * 0.9, vis.oh));
      set('ee', Math.max(smile * 0.7 - jaw * 0.3, vis.ee));
      set('ih', Math.max(v('mouthStretchLeft') * 0.4, vis.ih));
      set('blinkLeft', v('eyeBlinkLeft'));
      set('blinkRight', v('eyeBlinkRight'));
      set('happy', Math.max(Math.max(0, smile - jaw * 0.5) * 0.8, e('happy')));
      set('sad', Math.max(((v('mouthFrownLeft') + v('mouthFrownRight')) / 2) * 0.8, e('sad')));
      set('angry', Math.max(((v('browDownLeft') + v('browDownRight')) / 2) * 0.7, e('angry')));
      set('surprised', Math.max(v('browInnerUp') * 0.6 + ((v('eyeWideLeft') + v('eyeWideRight')) / 2) * 0.4, e('surprised')));
      set('relaxed', e('relaxed'));
    }

    // Gaze
    const la = this.vrm.lookAt;
    if (la) {
      la.yaw = frame.gaze.x * 25;
      la.pitch = frame.gaze.y * 20;
    }

    // Head: split rotation across spine/neck/head for natural motion
    const d = frame.dance;
    this.pitch = damp(this.pitch, frame.head.pitch + (d ? d.pose.nod * d.weight : 0), 30, dt);
    this.yaw = damp(this.yaw, frame.head.yaw, 30, dt);
    this.roll = damp(this.roll, frame.head.roll, 30, dt);
    const h = this.vrm.humanoid;
    const rot = (name: 'head' | 'neck' | 'spine' | 'chest', f: number) => {
      const node = h.getNormalizedBoneNode(name);
      if (!node) return;
      this.e.set(this.pitch * f, this.yaw * f, this.roll * f, 'YXZ');
      node.quaternion.copy(this.q.setFromEuler(this.e));
    };
    rot('head', 0.55);
    rot('neck', 0.35);
    rot('chest', 0.07);
    rot('spine', 0.03);
    this.dance?.apply(d?.pose ?? IDLE_POSE, d?.weight ?? 0);
    this.root.position.y = d ? d.pose.bounce * d.weight * 0.018 : 0;
    const body = frame.body;
    const dw = d?.weight ?? 0;
    this.body?.apply(body?.pose ?? EMPTY_BODY, {
      weight: body?.weight ?? 0,
      armWeight: body?.armWeight ?? 1,
      fresh: (o) => this.fresh.has(o) || (dw > 1e-3 && this.danceBones.has(o)),
    });
    const root = body?.pose.root;
    const rw = root ? (body?.weight ?? 0) * root.confidence : 0;
    this.root.rotation.y = root ? root.value.yaw * rw : 0;
    this.root.position.x = root ? root.value.x * rw * 2.2 : 0;
    if (root) this.root.position.y += root.value.y * rw * 1.6;

    this.vrm.update(dt);
  }

  dispose(): void {
    VRMUtils.deepDispose(this.vrm.scene);
  }
}

