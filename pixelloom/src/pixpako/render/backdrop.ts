import {
  BufferAttribute,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ShaderMaterial,
  SphereGeometry,
  UniformsLib,
  UniformsUtils,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Mountain silhouettes: pointed peaks, needle spires, round hills or flat-topped mesas. */
export type Ridge = 'peaks' | 'spires' | 'hills' | 'mesas';

const VERT = /* glsl */ `
attribute float aT;
varying float vT;
#include <fog_pars_vertex>
void main() {
  vT = aT;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// Height haze: the foot of each mountain melts into the horizon colour; snow on the tips.
const FRAG = /* glsl */ `
uniform vec3 color;
uniform vec3 haze;
uniform vec3 snow;
uniform float snowLine;
uniform float hazeAmount;
varying float vT;
#include <fog_pars_fragment>
void main() {
  vec3 c = mix(haze, color, mix(1.0 - hazeAmount, 1.0, smoothstep(0.0, 0.75, vT)));
  float s = smoothstep(snowLine, snowLine + 0.03, vT);
  gl_FragColor = vec4(mix(c, snow, s * 0.9), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** An unlit mountain layer: base colour, haze towards the horizon, snow above `snowLine`. */
export class RidgeMaterial extends ShaderMaterial {
  constructor(snowLine: number, hazeAmount: number) {
    super({
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        { color: { value: new Color() }, haze: { value: new Color() }, snow: { value: new Color() }, snowLine: { value: snowLine }, hazeAmount: { value: hazeAmount } },
      ]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: true,
    });
  }

  get color(): Color {
    return this.uniforms.color!.value as Color;
  }

  get haze(): Color {
    return this.uniforms.haze!.value as Color;
  }

  get snow(): Color {
    return this.uniforms.snow!.value as Color;
  }

  set snowLine(v: number) {
    this.uniforms.snowLine!.value = v;
  }
}

/** One mountain of height h at the origin's foot, with aT = 0 at the foot and 1 at the top. */
function mountain(ridge: Ridge, h: number, sides: number, spin: number): BufferGeometry {
  let g: BufferGeometry;
  if (ridge === 'spires') g = new ConeGeometry(h * 0.42, h, Math.max(4, sides));
  else if (ridge === 'hills') {
    g = new SphereGeometry(h * 0.75, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1, 0.6, 0.7);
  } else if (ridge === 'mesas') g = new CylinderGeometry(h * 0.45, h * 0.75, h * 0.55, Math.max(5, sides));
  else g = new ConeGeometry(h * 0.9, h, sides);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  g.translate(0, -bb.min.y, 0);
  const pos = g.attributes.position!;
  const span = Math.max(1e-3, bb.max.y - bb.min.y);
  const t = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) t[i] = pos.getY(i) / span;
  g.setAttribute('aT', new BufferAttribute(t, 1));
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g.rotateY(spin);
  return g.index ? g.toNonIndexed() : g;
}

/**
 * A whole layer of mountains from minX to maxX merged into one geometry (one draw call),
 * placed at depth z with the feet at baseY. Seeded, so the same level always gets the same range.
 */
export function ridgeLayer(ridge: Ridge, minX: number, maxX: number, z: number, baseY: number, heightMin: number, heightMax: number, step: number, seed: number): BufferGeometry {
  let r = seed;
  const rnd = (): number => (r = (r * 9301 + 49297) % 233280) / 233280;
  const parts: BufferGeometry[] = [];
  for (let x = minX; x < maxX; x += step * (0.6 + rnd() * 0.8)) {
    const h = heightMin + rnd() * (heightMax - heightMin);
    const g = mountain(ridge, h, 4 + ((rnd() * 3) | 0), rnd() * Math.PI);
    g.translate(x, baseY, z);
    parts.push(g);
  }
  const merged = mergeGeometries(parts) ?? parts[0]!;
  for (const p of parts) if (p !== merged) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** Where snow starts on each silhouette (above 1: none; mesas get a thin dusting on top). */
export const SNOW_LINE: Record<Ridge, number> = { peaks: 0.72, spires: 0.66, hills: 2, mesas: 0.94 };
