import {
  CanvasTexture,
  Color,
  DoubleSide,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
  CapsuleGeometry,
  TorusGeometry,
  type Material,
} from 'three';
import type { WeaponName } from '../arcade/types';

/** Red / white candy stripes. */
function stripes(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#e03131';
  for (let i = -64; i < 128; i += 22) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 11, 0);
    g.lineTo(i + 11 - 64, 64);
    g.lineTo(i - 64, 64);
    g.fill();
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(6, 1);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const mat = (color: string, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial =>
  Object.assign(new MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.1 }), extra);

/**
 * Toy-like, festive weapon props for PIXPAKO's hand (built in code, no downloads). Each is about
 * life size in metres and oriented with its grip at the origin and the business end along +Y.
 */
export function makeProp(name: WeaponName): Group {
  const g = new Group();
  g.name = `prop-${name}`;
  const parts: [Mesh, Material][] = [];
  const add = (m: Mesh): Mesh => {
    m.castShadow = true;
    g.add(m);
    parts.push([m, m.material as Material]);
    return m;
  };
  switch (name) {
    case 'sword': {
      // Candy-cane sword: a long striped blade with a hooked tip and a gold guard.
      const curve = new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0, 0.55, 0), new Vector3(0, 0.82, 0), new Vector3(0.06, 0.95, 0), new Vector3(0.17, 0.97, 0), new Vector3(0.22, 0.88, 0)]);
      const tex = stripes();
      add(new Mesh(new TubeGeometry(curve, 48, 0.035, 10), mat('#ffffff', tex ? { map: tex } : {})));
      const guard = add(new Mesh(new TorusGeometry(0.07, 0.018, 8, 20), mat('#fab005', { metalness: 0.7, roughness: 0.25 })));
      guard.rotation.x = Math.PI / 2;
      guard.position.y = 0.04;
      const grip = add(new Mesh(new CylinderGeometry(0.03, 0.03, 0.14, 10), mat('#2f9e44')));
      grip.position.y = -0.06;
      break;
    }
    case 'blaster': {
      // Snowball blaster: chunky blue body, white barrel, a frosty snow tank on top.
      const body = add(new Mesh(new CapsuleGeometry(0.06, 0.16, 6, 12), mat('#1c7ed6')));
      body.position.y = 0.1;
      const barrel = add(new Mesh(new CylinderGeometry(0.035, 0.045, 0.22, 12), mat('#f8f9fa')));
      barrel.position.y = 0.3;
      const muzzle = add(new Mesh(new TorusGeometry(0.045, 0.012, 8, 16), mat('#66d9e8', { emissive: new Color('#66d9e8'), emissiveIntensity: 0.6 })));
      muzzle.rotation.x = Math.PI / 2;
      muzzle.position.y = 0.41;
      const tank = add(new Mesh(new SphereGeometry(0.065, 14, 10), mat('#e7f5ff', { transparent: true, opacity: 0.85, roughness: 0.1 })));
      tank.position.set(0.06, 0.12, 0);
      break;
    }
    case 'hammer': {
      // Toy-maker's mallet: a chunky red head with gold bands, big enough to read on stream.
      const handle = add(new Mesh(new CylinderGeometry(0.032, 0.032, 0.56, 10), mat('#a0522d', { roughness: 0.8 })));
      handle.position.y = 0.2;
      const head = add(new Mesh(new CylinderGeometry(0.1, 0.1, 0.32, 16), mat('#c92a2a')));
      head.rotation.z = Math.PI / 2;
      head.position.y = 0.5;
      for (const x of [-0.13, 0.13]) {
        const band = add(new Mesh(new CylinderGeometry(0.105, 0.105, 0.035, 16), mat('#fab005', { metalness: 0.6, roughness: 0.3 })));
        band.rotation.z = Math.PI / 2;
        band.position.set(x, 0.5, 0);
      }
      break;
    }
    case 'umbrella': {
      const shaft = add(new Mesh(new CylinderGeometry(0.014, 0.014, 1.5, 8), mat('#343a40')));
      shaft.position.y = 0.7;
      const canopy = add(new Mesh(new ConeGeometry(0.55, 0.28, 12, 1, true), mat('#f03e3e', { side: DoubleSide })));
      canopy.position.y = 1.5;
      const tip = add(new Mesh(new SphereGeometry(0.025, 8, 6), mat('#ffd43b')));
      tip.position.y = 1.66;
      break;
    }
  }
  // Free geometries, materials and their textures (the candy-cane stripes are a canvas texture).
  g.userData.dispose = () =>
    parts.forEach(([m, m2]) => {
      m.geometry.dispose();
      (m2 as Material & { map?: { dispose(): void } | null }).map?.dispose();
      m2.dispose();
    });
  return g;
}
