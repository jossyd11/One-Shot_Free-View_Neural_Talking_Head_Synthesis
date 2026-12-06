import type { GiftResult } from '../../gifts/GiftEngine';
import type { Controls } from '../core/controls';
import type { HeroAnim } from '../core/hero';
import type { MonsterKind } from '../core/types';
import type { MotionReading } from '../input/motion';

/**
 * The PIXPAKO Arcade: every mini-game is a pure simulation (no DOM, no three.js) that describes
 * what to draw (RenderModel), what to show (HudModel) and what to celebrate (ArcadeEvent). One
 * shared renderer and HUD turn that into the 3D scene, so games stay small and testable.
 */

export type WeaponName = 'sword' | 'blaster' | 'hammer' | 'umbrella';

/** A PIXPAKO character (the hero or a clone) in the scene. */
export interface ActorModel {
  id: string;
  x: number;
  y: number;
  z?: number;
  anim: HeroAnim;
  /** Speed multiplier for walk / run animations. */
  animSpeed?: number;
  /** -1 / 1 (side view) or an angle in radians (top-down games), see `angle`. */
  facing: number;
  /** Face any direction (top-down): radians, 0 = towards the camera. */
  angle?: number;
  weapon?: WeaponName | null;
  shield?: boolean;
  tint?: string;
  scale?: number;
  label?: string;
  labelClass?: string;
}

/** A CC0 monster sprite. */
export interface SpriteModel {
  id: string;
  kind: MonsterKind;
  x: number;
  y: number;
  z?: number;
  dir: number;
  alive: boolean;
  /** Seconds since defeated (drives the death animation). */
  downFor: number;
  scale?: number;
  label?: string;
  /** Tint flash when hit (0..1). */
  flash?: number;
}

/** Boxes cover presents, bricks, tiles, platforms, machines, towers and sleds. */
export interface BoxModel {
  id: string;
  /** Centre position. */
  x: number;
  y: number;
  z?: number;
  w: number;
  h: number;
  d?: number;
  color: string;
  /** Present ribbon in this colour. */
  ribbon?: string;
  /** Glow (0..1). */
  glow?: number;
  /** Rotation around the vertical axis. */
  ry?: number;
  /** Rotation around the depth axis (tilt). */
  rz?: number;
  label?: string;
  labelClass?: string;
  /** Flat ground tile (no shadow). */
  flat?: boolean;
  opacity?: number;
}

export interface BallModel {
  id: string;
  x: number;
  y: number;
  z?: number;
  r: number;
  color?: string;
  /** Leaves a short sparkle trail. */
  trail?: boolean;
}

export interface BossModel {
  x: number;
  y: number;
  /** 0..1 */
  hp: number;
  state: 'idle' | 'windup' | 'slam' | 'frozen' | 'hurt' | 'dead' | 'roar';
  /** Seconds in the current state. */
  t: number;
  facing: number;
  scale?: number;
}

/** A warning marker on the ground (where an attack will land). */
export interface MarkerModel {
  id: string;
  x: number;
  y: number;
  z?: number;
  r: number;
  color: string;
  /** 0..1 fill (how close it is to landing). */
  fill: number;
}

/** A rope / beam drawn between two points. */
export interface LineModel {
  id: string;
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  width: number;
}

export type CameraStyle = 'side' | 'top';

/** Each game's signature set piece (render/scenery.ts). Purely visual, outside the play area. */
export type SceneryKind = 'braziers' | 'snowfort' | 'neon' | 'crystals' | 'floodlights' | 'bunting' | 'disco' | 'aurora' | 'marquee' | 'stalactites' | 'garden' | 'lanterns';

export interface SceneryModel {
  kind: SceneryKind;
  /** 0..1: how hard it glows or moves (rage, streak, fever, tension...). */
  energy?: number;
  /** World height the piece hangs from or follows (the view's top or centre). */
  anchorY?: number;
}

export interface RenderModel {
  camera: {
    x: number;
    y: number;
    z?: number;
    dist?: number;
    style?: CameraStyle;
    fov?: number;
    /** Side view: world-x range that must stay on screen (the view pans, then zooms out, to fit it). */
    keep?: [number, number];
  };
  /** Arena floor width (side view) or width x depth (top view). */
  arena: { width: number; depth?: number; floorY?: number };
  actors: ActorModel[];
  sprites?: SpriteModel[];
  boxes?: BoxModel[];
  balls?: BallModel[];
  boss?: BossModel | null;
  markers?: MarkerModel[];
  lines?: LineModel[];
  scenery?: SceneryModel;
}

export interface HudStat {
  label: string;
  value: string;
}

export interface HudBar {
  label: string;
  /** 0..1 */
  value: number;
  /** CSS colour or gradient. */
  color: string;
  right?: string;
  /** Two-sided bar (tug of war): value 0..1 is the left team's share. */
  versus?: { left: string; right: string; leftColor: string; rightColor: string };
}

export interface HudBoard {
  title: string;
  rows: { name: string; value: string; highlight?: boolean }[];
}

export interface HudModel {
  stats: HudStat[];
  bars?: HudBar[];
  board?: HudBoard;
  /** Big centre text (countdowns, questions...). */
  center?: { title: string; sub?: string; options?: { key: string; text: string; state?: 'right' | 'wrong' | 'picked' | '' }[] } | null;
  /** One line telling chat how to play. */
  chatHint: string;
}

/** Game-feel events, handled by the shared renderer and page. */
export type ArcadeEvent =
  | { type: 'shake'; power: number }
  | { type: 'hitstop'; ms: number }
  | { type: 'popup'; x: number; y: number; z?: number; text: string; tone?: 'hit' | 'crit' | 'good' | 'bad' | 'gold' | 'info' }
  | { type: 'burst'; x: number; y: number; z?: number; kind: 'puff' | 'sparkle' | 'fireworks'; color?: string; size?: number; atCamera?: boolean }
  | { type: 'sfx'; name: ArcadeSfx }
  | { type: 'flash'; color: string; ms: number }
  | { type: 'banner'; title: string; sub?: string; tone?: 'win' | 'lose' | 'info' | 'gold' }
  | { type: 'rumble'; strength: number; ms: number }
  | { type: 'feed'; text: string; gift?: boolean }
  | { type: 'over'; title: string; lines: string[]; win: boolean };

export type ArcadeSfx =
  | 'jump'
  | 'power'
  | 'kick'
  | 'stomp'
  | 'block'
  | 'die'
  | 'checkpoint'
  | 'win'
  | 'join'
  | 'tick'
  | 'shoot'
  | 'hit'
  | 'crit'
  | 'boss'
  | 'combo'
  | 'miss'
  | 'perfect'
  | 'pop'
  | 'build'
  | 'coin'
  | 'whoosh';

export interface ArcadeInput {
  controls: Readonly<Controls>;
  /** Latest camera reading (aiming games use the arm direction), if the camera is on. */
  motion: MotionReading | null;
}

export interface ArcadeGameInfo {
  id: string;
  title: string;
  genre: string;
  /** Emoji used on the game card. */
  icon: string;
  /** CSS gradient for the card. */
  art: string;
  pitch: string;
  /** How viewers play for free. */
  chat: string;
  /** What gifts do. */
  gifts: string;
  /** How the streamer plays. */
  controls: string;
  weapons: boolean;
}

export interface ArcadeGame {
  readonly info: ArcadeGameInfo;
  /** Fixed-step update (seconds). */
  update(dt: number, input: ArcadeInput): void;
  /** Chat message; return true if it was a game command. */
  chat(user: string, text: string, isHost: boolean): boolean;
  /** A viewer gift (tierIndex 0 = smallest). */
  gift(r: GiftResult): void;
  render(): RenderModel;
  hud(): HudModel;
  /** Game-feel events since the last call. */
  drain(): ArcadeEvent[];
  /** Start over (new round). */
  restart(): void;
  /** True while a round is running (false on the results card). */
  readonly running: boolean;
}
