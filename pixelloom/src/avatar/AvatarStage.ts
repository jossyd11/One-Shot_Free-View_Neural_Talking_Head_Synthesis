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
import type { Avatar, GestureName } from './Avatar';
import { fitCamera, LOOMIE_FRAMING } from './framing';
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
  private punch = 1;
  private danceW = 0;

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
    this.updateCamera();
  }

  get current(): Avatar | null {
    return this.avatar;
  }

  gesture(name: GestureName): boolean {
    return this.avatar?.playGesture?.(name) ?? false;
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
    const w = this.danceW;
    const pose = fitCamera(this.avatar?.framing ?? LOOMIE_FRAMING, this.camera.aspect, this.camera.fov, zoom * this.punch * (1 - 0.16 * w), height + 0.35 * w);
    this.camera.position.set(...pose.position);
    this.camera.lookAt(...pose.target);
    // Keep near/far sensible for both 1 m and 4 m tall models.
    const dist = this.camera.position.distanceTo(this.camera.position.clone().set(...pose.target));
    this.camera.near = Math.max(0.01, dist / 100);
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
  }

  setResolution(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.updateCamera(); // fitCamera fits width too, so portrait output needs no special FOV
  }

  render(frame: TrackingFrame, dt: number, t: number): void {
    // No face: keep the avatar alive with idle motion, but keep lip-sync and emotion.
    const f = frame.hasFace
      ? frame
      : { ...this.idle.frame(t), visemes: frame.visemes, emotion: frame.emotion, dance: frame.dance, body: frame.body };
    // While dancing, ease the camera out and up so raised arms stay in frame, plus an optional
    // small punch-in on accents (beat zoom).
    const d = frame.dance;
    const w = d?.weight ?? 0;
    const punch = this.settings.beatZoom && d ? 1 + 0.035 * d.pose.accent * w : 1;
    if (Math.abs(punch - this.punch) > 1e-4 || Math.abs(w - this.danceW) > 1e-3) {
      this.punch = punch;
      this.danceW = w;
      this.updateCamera();
    }
    this.avatar?.apply(f, dt, t);
    this.renderer.render(this.scene, this.camera);
  }
}
