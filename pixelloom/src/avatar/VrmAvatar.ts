import { Group, Euler, Quaternion, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { clamp01, damp, type Avatar } from './Avatar';
import type { TrackingFrame } from '../tracking/types';


export class VrmAvatar implements Avatar {
  readonly root = new Group();
  private pitch = 0;
  private yaw = 0;
  private roll = 0;
  private readonly q = new Quaternion();
  private readonly e = new Euler();

  private constructor(private readonly vrm: VRM) {
    this.root.add(vrm.scene);
  }

  static async load(source: string | File): Promise<VrmAvatar> {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    try {
      const gltf = await loader.loadAsync(url);
      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) throw new Error('This file is not a valid VRM model.');
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.combineSkeletons(gltf.scene);
      VRMUtils.rotateVRM0(vrm); // VRM 0.x faces -Z; normalise to +Z
      vrm.scene.traverse((o: Object3D) => (o.frustumCulled = false));
      return new VrmAvatar(vrm);
    } finally {
      if (typeof source !== 'string') URL.revokeObjectURL(url);
    }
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
    this.pitch = damp(this.pitch, frame.head.pitch, 30, dt);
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

    this.vrm.update(dt);
  }

  dispose(): void {
    VRMUtils.deepDispose(this.vrm.scene);
  }
}

