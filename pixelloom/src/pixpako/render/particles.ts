import { AdditiveBlending, Color, NormalBlending, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, type Points, type WebGLRenderer } from 'three';

/** Particle shapes, drawn in the fragment shader (no textures). */
export const SHAPES = { dot: 0, flake: 1, spark: 2, ember: 3, confetti: 4 } as const;
export type ParticleShape = keyof typeof SHAPES;

const VERT = /* glsl */ `
attribute float aSize;
attribute float aRot;
attribute float aShape;
uniform float uHalfH;
uniform float uSize;
varying vec3 vColor;
varying float vRot;
varying float vShape;
#include <fog_pars_vertex>
void main() {
  vColor = color;
  vRot = aRot;
  vShape = aShape;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  // World-size points: metres to pixels through the projection, like a sprite of that size.
  gl_PointSize = max(1.0, aSize * uSize * projectionMatrix[1][1] * uHalfH / max(0.1, -mvPosition.z));
  #include <fog_vertex>
}`;

// Each shape is a soft mask over the point, rotated by its own angle. Sparks and embers have a
// hot core above white, which the bloom picks up at night.
const FRAG = /* glsl */ `
uniform vec3 tint;
uniform float alpha;
varying vec3 vColor;
varying float vRot;
varying float vShape;
#include <fog_pars_fragment>
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float c = cos(vRot), s = sin(vRot);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  float r = length(p);
  float a = 0.0;
  float hot = 1.0;
  if (vShape < 0.5) {
    a = 1.0 - smoothstep(0.35, 1.0, r);
  } else if (vShape < 1.5) {
    float th = atan(p.y, p.x);
    float arms = pow(abs(cos(3.0 * th)), 6.0);
    a = (1.0 - smoothstep(0.15 + 0.75 * arms, 0.25 + 0.75 * arms, r)) * (1.0 - smoothstep(0.85, 1.0, r));
    a = max(a, 1.0 - smoothstep(0.18, 0.3, r));
  } else if (vShape < 2.5) {
    float cross = max(1.0 - smoothstep(0.0, 0.12, abs(p.x)) , 1.0 - smoothstep(0.0, 0.12, abs(p.y)));
    a = max(cross * (1.0 - smoothstep(0.2, 1.0, r)), 1.0 - smoothstep(0.0, 0.35, r));
    hot = 1.0 + 1.4 * (1.0 - smoothstep(0.0, 0.25, r));
  } else if (vShape < 3.5) {
    a = 1.0 - smoothstep(0.1, 1.0, r);
    a *= a;
    hot = 1.0 + 1.2 * (1.0 - smoothstep(0.0, 0.4, r));
  } else {
    // A paper rectangle tumbling: its width follows the turn.
    float w = 0.25 + 0.75 * abs(cos(vRot * 1.7));
    a = (1.0 - smoothstep(w * 0.8, w * 0.8 + 0.08, abs(p.x))) * (1.0 - smoothstep(0.38, 0.46, abs(p.y)));
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * tint * hot, a * alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const size = new Vector2();

/**
 * Points with a size, rotation and shape per particle (flakes, sparks, embers, confetti, dots).
 * Pool-friendly: everything per particle lives in buffer attributes the owner updates in place.
 */
export class ParticleMaterial extends ShaderMaterial {
  constructor(opts: { fog?: boolean; additive?: boolean } = {}) {
    super({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uHalfH: { value: 360 }, uSize: { value: 1 }, tint: { value: new Color('#ffffff') }, alpha: { value: 1 } }]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      fog: opts.fog ?? false,
      blending: opts.additive ? AdditiveBlending : NormalBlending,
    });
  }

  /** Multiplies every particle's colour (the theme tint). */
  get tint(): Color {
    return this.uniforms.tint!.value as Color;
  }

  set alpha(v: number) {
    this.uniforms.alpha!.value = v;
  }

  /** Multiplies every particle's size. */
  set sizeScale(v: number) {
    this.uniforms.uSize!.value = v;
  }

  /** Keeps point sizes in metres whatever the canvas height (call from onBeforeRender). */
  track(points: Points): void {
    points.onBeforeRender = (renderer: WebGLRenderer) => {
      renderer.getDrawingBufferSize(size);
      this.uniforms.uHalfH!.value = size.y / 2;
    };
  }
}
