import {
  AmbientLight,
  CanvasTexture,
  Color,
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import type { Avatar } from './Avatar';
import { IdleDriver } from './IdleDriver';
import type { Settings } from '../app/settings';
import type { TrackingFrame } from '../tracking/types';

/**
 * Owns the three.js scene, camera, lighting, background and the active avatar.
 * Renders offscreen at the broadcast resolution; the Compositor puts it on screen.
 */
export class AvatarStage {
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(30, 1, 0.1, 50);
  private readonly idle = new IdleDriver();
  private avatar: Avatar | null = null;
  private bgTexture: CanvasTexture | null = null;
  private settings: Readonly<Settings>;

  constructor(settings: Readonly<Settings>, width: number, height: number) {
    this.settings = settings;
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.canvas = this.renderer.domElement;

    const key = new DirectionalLight('#ffffff', 2.2);
    key.position.set(1.5, 2, 3);
    const rim = new DirectionalLight('#9a7bff', 1.2);
    rim.position.set(-2, 1, -2);
    this.scene.add(key, rim, new AmbientLight('#ffffff', 0.9));

    this.setResolution(width, height);
    this.applySettings(settings);
  }

  setAvatar(avatar: Avatar): void {
    if (this.avatar) {
      this.scene.remove(this.avatar.root);
      this.avatar.dispose();
    }
    this.avatar = avatar;
    avatar.setColors?.(this.settings.skinColor, this.settings.hairColor);
    this.scene.add(avatar.root);
  }

  applySettings(settings: Readonly<Settings>): void {
    this.settings = settings;
    this.avatar?.setColors?.(settings.skinColor, settings.hairColor);
    this.updateBackground();
    this.updateCamera();
  }

  private updateBackground(): void {
    const { background, bgColor } = this.settings;
    this.bgTexture?.dispose();
    this.bgTexture = null;
    this.scene.background = null;
    this.renderer.setClearColor(0x000000, 0);
    switch (background) {
      case 'green':
        this.scene.background = new Color('#00b140');
        break;
      case 'blue':
        this.scene.background = new Color('#0047bb');
        break;
      case 'color':
        this.scene.background = new Color(bgColor);
        break;
      case 'gradient': {
        const c = document.createElement('canvas');
        c.width = 4;
        c.height = 256;
        const g = c.getContext('2d')!;
        const grad = g.createLinearGradient(0, 0, 0, 256);
        const base = new Color(bgColor);
        const hsl = { h: 0, s: 0, l: 0 };
        base.getHSL(hsl, SRGBColorSpace); // perceptual (picker) space, not linear
        // Neutral (grey) colours stay neutral; coloured ones get a slight hue shift for depth.
        const neutral = hsl.s < 0.06;
        const top = new Color().setHSL(
          neutral ? hsl.h : (hsl.h + 0.08) % 1,
          neutral ? hsl.s : Math.min(1, hsl.s + 0.1),
          Math.min(0.55, hsl.l + 0.22),
          SRGBColorSpace,
        );
        grad.addColorStop(0, top.getStyle());
        grad.addColorStop(1, base.getStyle());
        g.fillStyle = grad;
        g.fillRect(0, 0, 4, 256);
        this.bgTexture = new CanvasTexture(c);
        this.bgTexture.colorSpace = SRGBColorSpace;
        this.scene.background = this.bgTexture;
        break;
      }
      case 'transparent':
        break;
    }
  }

  private updateCamera(): void {
    const { zoom, height } = this.settings;
    const dist = 8.4 / zoom;
    this.camera.position.set(0, 0.1 + height, dist);
    this.camera.lookAt(0, -0.35 + height, 0);
  }

  setResolution(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Portrait output: widen the vertical FOV so the avatar isn't cropped.
    this.camera.fov = width >= height ? 30 : 48;
    this.camera.updateProjectionMatrix();
  }

  render(frame: TrackingFrame, dt: number, t: number): void {
    // No face: keep the avatar alive with idle motion, but keep lip-sync and emotion.
    const f = frame.hasFace ? frame : { ...this.idle.frame(t), visemes: frame.visemes, emotion: frame.emotion };
    this.avatar?.apply(f, dt, t);
    this.renderer.render(this.scene, this.camera);
  }
}
