import { HalfFloatType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Tier } from './quality';

/**
 * Bloom only on what is well past white in linear light: lit lanterns, fireworks and overlapping
 * additive particles. Measured in the scene target: the day sky is ~0.8 luminance and sunlit snow
 * caps ~1.2, so the threshold sits above both and they don't glow.
 */
export const BLOOM = Object.freeze({ threshold: 1.6, strength: 0.4, radius: 0.3 });
/** How much the corners darken (0: none). Light, just enough to frame the action. */
export const VIGNETTE = 0.22;

const VignetteShader = {
  uniforms: { tDiffuse: { value: null }, amount: { value: VIGNETTE } },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform float amount;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float d = distance(vUv, vec2(0.5));
  // Opaque out: the bloom's blur targets carry alpha 1, and its additive blend would otherwise
  // push the frame's alpha past 1 and change how the canvas composites.
  gl_FragColor = vec4(c.rgb * (1.0 - amount * smoothstep(0.42, 0.85, d)), 1.0);
}`,
};

/** MSAA samples for the HDR scene target, per tier (Low skips the composer entirely). */
const SAMPLES: Record<Tier, number> = { 0: 0, 1: 2, 2: 4 };

/**
 * Post-processing for a renderer: the scene into a multisampled half-float target, a restrained
 * bloom, a light vignette, then tone mapping and sRGB in the output pass. High runs bloom at
 * full resolution, Medium at half, Low renders straight to the screen as before.
 *
 * One per renderer (the platformer and the arcade share a canvas): use postFor(renderer).
 */
export class PostFX {
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private tier: Tier = 2;
  private readonly size = new Vector2();
  private readonly built = new Vector2();
  private builtTier: Tier | -1 = -1;

  constructor(private readonly renderer: WebGLRenderer) {}

  setTier(tier: Tier): void {
    this.tier = tier;
  }

  /** The bloom pass while the chain is built (for tuning). */
  get bloomPass(): UnrealBloomPass | null {
    return this.bloom;
  }

  get active(): boolean {
    return this.tier > 0;
  }

  render(scene: Scene, camera: Camera): void {
    const info = this.renderer.info;
    if (this.tier === 0) {
      info.autoReset = true;
      this.renderer.render(scene, camera);
      return;
    }
    // Several renders per frame: count them together, so renderer.info reports the whole frame.
    info.autoReset = false;
    info.reset();
    this.renderer.getDrawingBufferSize(this.size);
    if (!this.composer || this.builtTier !== this.tier) this.build();
    if (!this.size.equals(this.built)) this.resize();
    this.renderPass!.scene = scene;
    this.renderPass!.camera = camera;
    this.composer!.render();
  }

  private build(): void {
    this.disposeComposer();
    const { x, y } = this.size;
    const target = new WebGLRenderTarget(Math.max(1, x), Math.max(1, y), { type: HalfFloatType, samples: SAMPLES[this.tier] });
    const composer = new EffectComposer(this.renderer, target);
    // Sizes below are in drawing-buffer pixels already.
    composer.setPixelRatio(1);
    this.renderPass = new RenderPass(null as unknown as Scene, null as unknown as Camera);
    this.bloom = new UnrealBloomPass(new Vector2(x, y), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    composer.addPass(this.renderPass);
    composer.addPass(this.bloom);
    composer.addPass(new ShaderPass(VignetteShader));
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.builtTier = this.tier;
    this.built.set(-1, -1);
  }

  private resize(): void {
    const { x, y } = this.size;
    this.composer!.setSize(Math.max(1, x), Math.max(1, y));
    // Medium: the bloom chain at half resolution (it is blurred anyway).
    if (this.tier === 1) this.bloom!.setSize(Math.max(1, x >> 1), Math.max(1, y >> 1));
    this.built.copy(this.size);
  }

  private disposeComposer(): void {
    if (!this.composer) return;
    for (const p of this.composer.passes) (p as { dispose?: () => void }).dispose?.();
    this.composer.dispose();
    this.composer = null;
    this.renderPass = null;
    this.bloom = null;
  }

  dispose(): void {
    this.disposeComposer();
    this.builtTier = -1;
  }
}

const shared = new WeakMap<WebGLRenderer, PostFX>();

/** The post-processing chain for this renderer (created on first use). */
export function postFor(renderer: WebGLRenderer): PostFX {
  let p = shared.get(renderer);
  if (!p) shared.set(renderer, (p = new PostFX(renderer)));
  return p;
}

/** Draws through the renderer's post chain in a browser, or directly when headless. */
export function present(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
  if (typeof document === 'undefined') renderer.render(scene, camera);
  else postFor(renderer).render(scene, camera);
}
