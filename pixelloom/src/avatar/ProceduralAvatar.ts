import {
  CapsuleGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  SphereGeometry,
  BoxGeometry,
  type BufferGeometry,
  type Material,
} from 'three';
import { clamp01, damp, type Avatar, type AvatarCapabilities } from './Avatar';
import { LOOMIE_FRAMING } from './framing';
import type { TrackingFrame } from '../tracking/types';

interface Eye {
  group: Group;
  pupil: Mesh;
  brow: Mesh;
}

/** Built-in stylised character so PIXELLOOM works with zero external assets. */
export class ProceduralAvatar implements Avatar {
  readonly root = new Group();
  readonly framing = LOOMIE_FRAMING;
  readonly capabilities: AvatarCapabilities = {
    kind: 'builtin', lipSync: 'visemes', faceShapes: 20, blink: true, head: true, talkClips: 0, gestures: [], dance: false,
  };
  private readonly head = new Group();
  private readonly skinMat = new MeshToonMaterial({ color: '#ffcfa8' });
  private readonly hairMat = new MeshToonMaterial({ color: '#1c1c1f' });
  private readonly shirtMat = new MeshToonMaterial({ color: '#f1f1f3' });
  private readonly cheekMat = new MeshBasicMaterial({ color: '#ff7a9c', transparent: true, opacity: 0 });
  private readonly mouth: Mesh;
  private readonly tongue: Mesh;
  private readonly eyes: { left: Eye; right: Eye };
  private readonly disposables: (BufferGeometry | Material)[] = [];
  private pitch = 0;
  private yaw = 0;
  private roll = 0;

  constructor() {
    const sphere = (r: number) => this.track(new SphereGeometry(r, 48, 32));
    const dark = this.track(new MeshBasicMaterial({ color: '#1a1226' }));
    const white = this.track(new MeshToonMaterial({ color: '#ffffff' }));
    this.disposables.push(this.skinMat, this.hairMat, this.shirtMat, this.cheekMat);

    // Body
    const body = new Mesh(this.track(new CapsuleGeometry(0.55, 0.9, 12, 24)), this.shirtMat);
    body.position.set(0, -1.55, 0);
    body.scale.set(1.25, 1, 0.8);
    this.root.add(body);
    const neck = new Mesh(this.track(new CapsuleGeometry(0.17, 0.3, 6, 12)), this.skinMat);
    neck.position.set(0, -0.78, 0);
    this.root.add(neck);

    // Head
    this.head.position.set(0, 0, 0);
    this.root.add(this.head);
    const skull = new Mesh(sphere(0.82), this.skinMat);
    skull.scale.set(1, 1.05, 0.95);
    this.head.add(skull);

    // Hair cap + fringe + ears
    const hair = new Mesh(
      this.track(new SphereGeometry(0.86, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      this.hairMat,
    );
    hair.scale.set(1, 1.02, 0.98);
    hair.position.set(0, 0.1, -0.06);
    this.head.add(hair);
    const fringe = new Mesh(this.track(new BoxGeometry(1.1, 0.22, 0.3)), this.hairMat);
    fringe.position.set(0, 0.62, 0.62);
    fringe.rotation.x = -0.5;
    this.head.add(fringe);
    for (const s of [-1, 1]) {
      const ear = new Mesh(sphere(0.15), this.skinMat);
      ear.position.set(s * 0.82, -0.02, 0);
      ear.scale.set(0.5, 1, 0.8);
      this.head.add(ear);
    }

    // Eyes
    const makeEye = (side: -1 | 1): Eye => {
      const group = new Group();
      group.position.set(side * 0.32, 0.08, 0.68);
      const ball = new Mesh(sphere(0.17), white);
      ball.scale.set(1, 1.15, 0.6);
      const pupil = new Mesh(sphere(0.09), dark);
      pupil.position.z = 0.07;
      pupil.scale.set(1, 1.1, 0.5);
      const glint = new Mesh(sphere(0.03), white);
      glint.position.set(0.03, 0.04, 0.05);
      pupil.add(glint);
      group.add(ball, pupil);
      this.head.add(group);
      const brow = new Mesh(this.track(new BoxGeometry(0.3, 0.05, 0.05)), this.hairMat);
      brow.position.set(side * 0.32, 0.38, 0.72);
      this.head.add(brow);
      return { group, pupil, brow };
    };
    // The avatar faces +z toward the camera, so its own left side is screen-right (+x).
    this.eyes = { left: makeEye(1), right: makeEye(-1) };

    // Cheeks
    for (const s of [-1, 1]) {
      const cheek = new Mesh(sphere(0.12), this.cheekMat);
      cheek.position.set(s * 0.5, -0.22, 0.64);
      cheek.scale.set(1.2, 0.7, 0.3);
      this.head.add(cheek);
    }

    // Mouth
    this.mouth = new Mesh(sphere(0.14), dark);
    this.mouth.position.set(0, -0.38, 0.74);
    this.head.add(this.mouth);
    this.tongue = new Mesh(sphere(0.07), this.track(new MeshBasicMaterial({ color: '#ff6b8a' })));
    this.tongue.position.set(0, -0.4, 0.76);
    this.head.add(this.tongue);

    // Nose
    const nose = new Mesh(sphere(0.06), this.skinMat);
    nose.position.set(0, -0.12, 0.8);
    nose.scale.set(0.8, 1, 0.8);
    this.head.add(nose);
  }

  private track<T extends BufferGeometry | Material>(o: T): T {
    this.disposables.push(o);
    return o;
  }

  setColors(skin: string, hair: string): void {
    this.skinMat.color = new Color(skin);
    this.hairMat.color = new Color(hair);
  }

  apply(frame: TrackingFrame, dt: number, t: number): void {
    const b = frame.blendshapes;
    const v = (k: string) => clamp01(b[k] ?? 0);

    // Head: damped follow, with a gentle neck/torso counter-sway
    const d = frame.dance;
    const dw = d?.weight ?? 0;
    this.pitch = damp(this.pitch, frame.head.pitch + (d ? d.pose.nod * dw * 1.4 : 0), 30, dt);
    this.yaw = damp(this.yaw, frame.head.yaw, 30, dt);
    this.roll = damp(this.roll, frame.head.roll, 30, dt);
    this.head.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    // No arms: Loomie dances with a bounce, sway and twist.
    this.root.position.y = Math.sin(t * 1.6) * 0.012 + (d ? d.pose.bounce * dw * 0.09 : 0);
    this.root.rotation.y = this.yaw * 0.25 + (d ? d.pose.twist * dw * 0.6 : 0);
    this.root.rotation.z = d ? -d.pose.lean * dw * 1.5 : 0;
    // Body tracking (no arms on Loomie): follow your torso twist and lean.
    const bt = frame.body?.pose.torso;
    if (bt && frame.body) {
      const bw = frame.body.weight * bt.confidence;
      this.root.rotation.y += bt.value.twist * bw * 0.7;
      this.root.rotation.z += bt.value.lean * bw;
    }

    // Emotion overlay (from AI replies) on top of tracked expression
    const emo = frame.emotion;
    const e = (name: string) => (emo && emo.name === name ? emo.weight : 0);

    // Eyes + brows
    const eyeSides: [Eye, string, string, string, string][] = [
      [this.eyes.left, 'eyeBlinkLeft', 'browDownLeft', 'browOuterUpLeft', 'eyeWideLeft'],
      [this.eyes.right, 'eyeBlinkRight', 'browDownRight', 'browOuterUpRight', 'eyeWideRight'],
    ];
    const innerUp = Math.max(v('browInnerUp'), e('sad') * 0.8, e('surprised'));
    const happySquint = e('happy') * 0.35 + e('relaxed') * 0.25;
    for (const [eye, blink, down, outer, wide] of eyeSides) {
      const browDown = Math.max(v(down), e('angry'));
      eye.group.scale.y = Math.max(0.06, 1 - Math.max(v(blink), happySquint) * 0.94 + Math.max(v(wide), e('surprised')) * 0.2);
      eye.brow.position.y = 0.38 + innerUp * 0.1 + v(outer) * 0.08 - browDown * 0.1;
      eye.brow.rotation.z = (eye.group.position.x > 0 ? 1 : -1) * (browDown * 0.4 - innerUp * 0.35);
      eye.pupil.position.x = frame.gaze.x * 0.07;
      eye.pupil.position.y = frame.gaze.y * 0.07;
    }

    // Mouth: tracked face shapes merged with lip-sync visemes (whichever is stronger wins)
    const vis = frame.visemes;
    const jaw = Math.max(v('jawOpen'), clamp01(vis.aa + vis.oh * 0.7 + vis.ou * 0.35 + vis.ih * 0.4 + vis.ee * 0.25));
    const smile = Math.max((v('mouthSmileLeft') + v('mouthSmileRight')) / 2, vis.ee * 0.6, e('happy') * 0.8);
    const pucker = Math.max(v('mouthPucker'), v('mouthFunnel') * 0.8, vis.ou, vis.oh * 0.55);
    const frown = Math.max((v('mouthFrownLeft') + v('mouthFrownRight')) / 2, e('sad') * 0.7);
    const width = 1.1 + smile * 1.1 - pucker * 0.75 - frown * 0.2;
    const height = 0.1 + jaw * 1.5 + pucker * 0.25 - smile * 0.05 + frown * 0.05;
    this.mouth.scale.set(width, Math.max(0.08, height), 0.5);
    this.mouth.position.y = -0.38 - jaw * 0.1 + smile * 0.02 - frown * 0.02;
    this.tongue.visible = jaw > 0.25;
    this.tongue.position.y = this.mouth.position.y - 0.04 - jaw * 0.05;
    this.tongue.scale.set(width * 0.9, Math.min(1, jaw), 0.5);
    this.cheekMat.opacity = clamp01(smile * 0.9 + v('cheekPuff') * 0.3 + e('happy') * 0.3);
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
