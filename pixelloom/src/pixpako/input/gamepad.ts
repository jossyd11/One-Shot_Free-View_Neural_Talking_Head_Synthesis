import type { Controls } from '../core/controls';

/** The parts of the Gamepad API we read (so the mapping can be tested without a browser). */
export interface PadLike {
  id: string;
  index: number;
  connected: boolean;
  mapping: string;
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
  vibrationActuator?: { playEffect?(type: string, params: Record<string, number>): Promise<unknown> } | null;
}

/**
 * W3C "standard" mapping indices (Xbox / PlayStation / Switch Pro controllers in every modern
 * browser). Names are Xbox; PlayStation equivalents in brackets.
 */
export const BTN = Object.freeze({
  A: 0, // [Cross]   jump
  B: 1, // [Circle]  kick
  X: 2, // [Square]  run (hold)
  Y: 3, // [Triangle] dance
  LB: 4,
  RB: 5, // block
  LT: 6,
  RT: 7, // run
  BACK: 8, // [Share/Create] back to checkpoint
  START: 9, // [Options] pause
  L3: 10,
  R3: 11,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
});

/** Menu actions, as rising edges. */
export type PadAction = 'confirm' | 'back' | 'pause' | 'checkpoint' | 'left' | 'right';

export const DEADZONE = 0.25;
/** Stick pushed this far counts as running. */
export const RUN_TILT = 0.88;
/** Analog walking: the slowest step (fraction of walking speed) and where full walking speed starts. */
export const MIN_WALK = 0.45;
export const FULL_WALK = 0.7;
/** Stick pushed down this far crouches (charges a power jump). */
export const CROUCH_TILT = 0.6;

const pressed = (p: PadLike, i: number): boolean => {
  const b = p.buttons[i];
  return !!b && (b.pressed || b.value > 0.5);
};

/** Radial dead zone, rescaled so movement starts smoothly at the edge of the zone. */
export function stick(x: number, y: number, dead = DEADZONE): { x: number; y: number } {
  const m = Math.hypot(x, y);
  if (m < dead) return { x: 0, y: 0 };
  const k = Math.min(1, (m - dead) / (1 - dead)) / m;
  return { x: x * k, y: y * k };
}

/** Maps one controller to game controls (OR-ed into `out`). */
export function padToControls(p: PadLike, out: Controls): void {
  const s = stick(p.axes[0] ?? 0, p.axes[1] ?? 0);
  const dpad = (pressed(p, BTN.RIGHT) ? 1 : 0) - (pressed(p, BTN.LEFT) ? 1 : 0);
  const tiltRun = Math.abs(p.axes[0] ?? 0) >= RUN_TILT;
  // Analog walking: a gentle push creeps (from 45% speed), most of the way is a full walk, full
  // tilt runs. The D-pad is digital like the keyboard.
  const ax = Math.abs(s.x);
  const analog = ax > 0.05 ? Math.sign(s.x) * (tiltRun ? 1 : MIN_WALK + (1 - MIN_WALK) * Math.min(1, ax / FULL_WALK)) : 0;
  const move = dpad !== 0 ? dpad : analog;
  if (move !== 0 && Math.abs(move) >= Math.abs(out.move)) out.move = move;
  out.run ||= tiltRun || pressed(p, BTN.X) || pressed(p, BTN.RT) || pressed(p, BTN.LT);
  out.jump ||= pressed(p, BTN.A);
  // A is a real jump button (it leaps off a ladder); up climbs. Up never jumped on a pad.
  out.jumpKey ||= pressed(p, BTN.A);
  out.up ||= pressed(p, BTN.UP) || (s.y < -CROUCH_TILT && Math.abs(s.x) < 0.5);
  out.crouch ||= pressed(p, BTN.DOWN) || (s.y > CROUCH_TILT && Math.abs(s.x) < 0.5);
  out.kick ||= pressed(p, BTN.B);
  out.block ||= pressed(p, BTN.RB) || pressed(p, BTN.LB);
  out.dance ||= pressed(p, BTN.Y);
}

const ACTION_BUTTONS: [PadAction, number][] = [
  ['confirm', BTN.A],
  ['back', BTN.B],
  ['pause', BTN.START],
  ['checkpoint', BTN.BACK],
  ['left', BTN.LEFT],
  ['right', BTN.RIGHT],
];

/**
 * Polls the Gamepad API each frame (it has no input events). Several controllers can be
 * connected; all of them steer PIXPAKO.
 */
export class GamepadInput {
  private prev = new Map<number, Set<PadAction>>();
  private stickPrev = new Map<number, number>();
  /** Names of connected controllers. */
  connected: string[] = [];

  constructor(private readonly getPads: () => readonly (PadLike | null)[] = () => (navigator.getGamepads?.() ?? []) as readonly (PadLike | null)[]) {}

  private pads(): PadLike[] {
    try {
      return this.getPads().filter((p): p is PadLike => !!p && p.connected);
    } catch {
      return [];
    }
  }

  /** Reads controls and returns menu actions that started this frame. */
  sample(out: Controls): PadAction[] {
    const actions: PadAction[] = [];
    const pads = this.pads();
    this.connected = pads.map((p) => p.id);
    for (const p of pads) {
      padToControls(p, out);
      const held = new Set<PadAction>();
      for (const [a, i] of ACTION_BUTTONS) if (pressed(p, i)) held.add(a);
      const before = this.prev.get(p.index) ?? new Set();
      for (const a of held) if (!before.has(a)) actions.push(a);
      this.prev.set(p.index, held);
      // The stick also steps through menus, once per push.
      const sx = p.axes[0] ?? 0;
      const dir = sx > 0.5 ? 1 : sx < -0.5 ? -1 : 0;
      if (dir !== 0 && this.stickPrev.get(p.index) !== dir) actions.push(dir > 0 ? 'right' : 'left');
      this.stickPrev.set(p.index, dir);
    }
    return actions;
  }

  /** A short rumble on every controller that supports it (Chrome, Edge; Safari ignores it). */
  rumble(strength: number, ms: number): void {
    for (const p of this.pads()) {
      void p.vibrationActuator
        ?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: Math.min(1, strength * 1.5) })
        ?.catch(() => {});
    }
  }
}
