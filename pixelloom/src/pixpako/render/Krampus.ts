import {
  CapsuleGeometry,
  Color,
  ConeGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  CylinderGeometry,
  type Material,
} from 'three';
import type { BossModel } from '../arcade/types';
import { surfaceMaps } from './surfaces';

const FUR = '#4a2511';
const ICE = new Color('#a5d8ff');
const HURT = new Color('#ffffff');
const tmp = new Color();

/**
 * Krampus, built in code: a shaggy horned giant with glowing eyes, long arms and a chain. Poses
 * come from the boss state: wind-up raises the arms, the slam squashes down, frozen turns him to ice.
 */
export class KrampusMesh {
  readonly root = new Group();
  private readonly body: Group = new Group();
  private readonly armL = new Group();
  private readonly armR = new Group();
  private readonly head = new Group();
  private readonly furMats: MeshPhysicalMaterial[] = [];
  private readonly eyeMat = new MeshStandardMaterial({ color: '#ffec99', emissive: new Color('#ffd43b'), emissiveIntensity: 2 });
  private readonly all: Material[] = [];

  constructor() {
    // Fur: sheen gives the soft bright edge of hair against the light; a little of the rock
    // detail map breaks up the flat capsules. Horns are polished bone, the chain real metal
    // (it reflects the sky environment from 1.1).
    const furMaps = surfaceMaps('rock');
    const fur = (c = FUR, rough = 0.95): MeshPhysicalMaterial => {
      const m = new MeshPhysicalMaterial({ color: c, roughness: rough, sheen: 0.45, sheenRoughness: 0.35, clearcoat: 0.01, sheenColor: new Color(c).lerp(new Color('#ffcf9e'), 0.35) });
      if (furMaps) {
        m.normalMap = furMaps.normal;
        m.normalScale.set(0.35, 0.35);
      }
      this.furMats.push(m);
      this.all.push(m);
      return m;
    };
    const horn = new MeshPhysicalMaterial({ color: '#f1e3c6', roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 });
    const dark = new MeshStandardMaterial({ color: '#1a0f08', roughness: 0.8 });
    const chain = new MeshStandardMaterial({ color: '#adb5bd', metalness: 1, roughness: 0.28 });
    const tongue = new MeshPhysicalMaterial({ color: '#e03131', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 });
    this.all.push(horn, dark, chain, tongue, this.eyeMat);
    const mesh = (geo: ConstructorParameters<typeof Mesh>[0], m: Material, x = 0, y = 0, z = 0): Mesh => {
      const o = new Mesh(geo, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      return o;
    };

    // Body and legs.
    this.body.add(mesh(new CapsuleGeometry(0.62, 0.9, 8, 16), fur(), 0, 1.75, 0));
    this.body.add(mesh(new SphereGeometry(0.55, 16, 12), fur('#6b3a1f'), 0, 1.45, 0.25));
    for (const s of [-1, 1]) {
      const leg = mesh(new CapsuleGeometry(0.22, 0.55, 6, 10), fur(), s * 0.32, 0.55, 0);
      this.body.add(leg);
      const hoof = mesh(new CylinderGeometry(0.2, 0.24, 0.18, 10), dark, s * 0.32, 0.09, 0.05);
      this.body.add(hoof);
    }
    // Chain belt.
    const belt = mesh(new TorusGeometry(0.66, 0.05, 6, 24), chain, 0, 1.3, 0);
    belt.rotation.x = Math.PI / 2;
    this.body.add(belt);

    // Head with horns, eyes and tongue.
    this.head.position.set(0, 2.75, 0.05);
    this.head.add(mesh(new SphereGeometry(0.42, 18, 14), fur('#3d1f0e')));
    this.head.add(mesh(new SphereGeometry(0.24, 14, 10), dark, 0, -0.12, 0.3));
    for (const s of [-1, 1]) {
      const h = mesh(new ConeGeometry(0.11, 0.75, 10), horn, s * 0.3, 0.42, -0.05);
      h.rotation.z = -s * 0.55;
      h.rotation.x = -0.35;
      this.head.add(h);
      const tip = mesh(new ConeGeometry(0.06, 0.35, 8), horn, s * 0.62, 0.72, -0.22);
      tip.rotation.z = -s * 1.3;
      this.head.add(tip);
      this.head.add(mesh(new SphereGeometry(0.075, 10, 8), this.eyeMat, s * 0.15, 0.06, 0.36));
    }
    const t = mesh(new CapsuleGeometry(0.06, 0.32, 4, 8), tongue, 0, -0.38, 0.4);
    t.rotation.x = 0.5;
    this.head.add(t);
    this.body.add(this.head);

    // Arms with claws (pivot at the shoulder).
    for (const [arm, s] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(s * 0.72, 2.25, 0);
      const a = mesh(new CapsuleGeometry(0.17, 0.9, 6, 10), fur(), 0, -0.6, 0);
      arm.add(a);
      for (let k = -1; k <= 1; k++) {
        const claw = mesh(new ConeGeometry(0.04, 0.22, 6), horn, k * 0.07, -1.25, 0.05);
        claw.rotation.x = Math.PI;
        arm.add(claw);
      }
      this.body.add(arm);
    }
    this.root.add(this.body);
  }

  update(m: BossModel, time: number): void {
    const s = m.scale ?? 1.25;
    this.root.position.set(m.x, m.y, 0.2);
    this.root.rotation.y = m.facing < 0 ? -0.5 : 0.5;
    let armUp = Math.sin(time * 1.6) * 0.12;
    let squash = 1 + Math.sin(time * 2) * 0.02;
    let headTilt = Math.sin(time * 1.1) * 0.08;
    this.eyeMat.emissiveIntensity = 1.6 + Math.sin(time * 6) * 0.4;
    switch (m.state) {
      case 'windup':
        armUp = -2.6 * Math.min(1, m.t / 0.6);
        squash = 1 + 0.06 * Math.min(1, m.t / 0.6);
        break;
      case 'slam':
        armUp = -0.2 + Math.min(1, m.t / 0.15) * 0.9;
        squash = 0.86 + Math.min(1, m.t / 0.5) * 0.14;
        break;
      case 'roar':
        headTilt = -0.45;
        armUp = -1.2;
        this.eyeMat.emissiveIntensity = 4;
        break;
      case 'dead':
        squash = Math.max(0.05, 1 - m.t * 0.8);
        headTilt = 0.6;
        break;
      default:
        break;
    }
    this.armL.rotation.x = armUp;
    this.armR.rotation.x = armUp;
    this.armL.rotation.z = -0.25;
    this.armR.rotation.z = 0.25;
    this.head.rotation.x = headTilt;
    this.body.scale.set(s * (2 - squash) ** 0.5, s * squash, s * (2 - squash) ** 0.5);
    const tint = m.state === 'frozen' ? ICE : m.state === 'hurt' ? HURT : null;
    const frozen = m.state === 'frozen';
    for (const f of this.furMats) {
      if (!f.userData.base) f.userData.base = f.color.clone();
      const base = f.userData.base as Color;
      f.color.copy(tint ? tmp.copy(base).lerp(tint, frozen ? 0.75 : 0.6) : base);
      f.emissive.set(frozen ? '#1c7ed6' : '#000000');
      f.emissiveIntensity = frozen ? 0.35 : 0;
      // Frozen: a glassy ice coat over the fur. Neither value reaches 0, so the shader (which
      // compiles clearcoat and sheen in only when they are above 0) never recompiles mid-fight.
      f.clearcoat = frozen ? 1 : 0.01;
      f.clearcoatRoughness = 0.1;
      f.sheen = frozen ? 0.05 : 0.45;
    }
  }

  dispose(): void {
    this.root.traverse((o) => (o as Mesh).geometry?.dispose());
    this.all.forEach((m) => m.dispose());
    this.root.removeFromParent();
  }
}
