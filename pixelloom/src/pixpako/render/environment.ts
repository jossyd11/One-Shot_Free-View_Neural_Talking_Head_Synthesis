import {
  BackSide,
  Color,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Texture,
  type WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

/** The colours an environment map is made from: the theme's sky, its ground and its key light. */
export interface SkyColours {
  top: string;
  mid: string;
  horizon: string;
  ground: string;
  sun: string;
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Sky above the horizon in three bands, the ground below, and a soft sun glow for highlights.
const FRAG = /* glsl */ `
uniform vec3 top;
uniform vec3 mid;
uniform vec3 horizon;
uniform vec3 ground;
uniform vec3 sun;
uniform vec3 sunDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 sky = mix(horizon, mid, smoothstep(0.0, 0.35, y));
  sky = mix(sky, top, smoothstep(0.35, 0.9, y));
  vec3 col = y >= 0.0 ? sky : mix(horizon, ground, smoothstep(0.0, -0.25, y));
  float s = max(dot(d, sunDir), 0.0);
  col += sun * (pow(s, 48.0) * 3.0 + pow(s, 6.0) * 0.25);
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * An image-based light made from the theme's colours: a gradient sky dome prefiltered with
 * PMREM, so metal, ice and glossy surfaces reflect the sky and the sun instead of black.
 * Rebuilt only when the colours change; the previous map is freed.
 */
export class SkyEnvironment {
  private target: WebGLRenderTarget | null = null;
  private key = '';
  private readonly dome: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly domeScene = new Scene();

  constructor(private readonly renderer: WebGLRenderer) {
    const u = (c: string): { value: Color } => ({ value: new Color(c) });
    this.dome = new Mesh(
      new SphereGeometry(10, 48, 24),
      new ShaderMaterial({
        uniforms: { top: u('#fff'), mid: u('#fff'), horizon: u('#fff'), ground: u('#000'), sun: u('#fff'), sunDir: { value: new Vector3(-0.35, 0.75, 0.55).normalize() } },
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: BackSide,
        depthWrite: false,
      }),
    );
    this.domeScene.add(this.dome);
  }

  /** The prefiltered map for these colours (cached until they change). */
  texture(c: SkyColours): Texture {
    const key = `${c.top}|${c.mid}|${c.horizon}|${c.ground}|${c.sun}`;
    if (this.target && key === this.key) return this.target.texture;
    const u = this.dome.material.uniforms;
    for (const k of ['top', 'mid', 'horizon', 'ground', 'sun'] as const) (u[k]!.value as Color).set(c[k]);
    // A fresh generator each time: maps are rebuilt only on theme changes, and freeing it keeps
    // its blur meshes and shaders out of memory between them.
    const pmrem = new PMREMGenerator(this.renderer);
    const next = pmrem.fromScene(this.domeScene, 0.02);
    pmrem.dispose();
    this.target?.dispose();
    this.target = next;
    this.key = key;
    return next.texture;
  }

  dispose(): void {
    this.target?.dispose();
    this.target = null;
    this.key = '';
    this.dome.geometry.dispose();
    this.dome.material.dispose();
  }
}
