import type { Controls } from '../core/controls';

export interface GestureConfig {
  /** Max duration and travel of a tap. */
  tapMs: number;
  tapPx: number;
  /** Min travel and max duration of a swipe. */
  swipePx: number;
  swipeMs: number;
  /** A still finger becomes a hold after this long. */
  holdMs: number;
  /** Left / right screen fraction where a hold walks that way (the middle charges a power jump). */
  sideZone: number;
  /** Max gap between the two fingers of a two-finger tap. */
  pairMs: number;
}

export const GESTURES: Readonly<GestureConfig> = Object.freeze({
  tapMs: 230,
  tapPx: 14,
  swipePx: 42,
  swipeMs: 380,
  holdMs: 170,
  sideZone: 0.36,
  pairMs: 260,
});

/** What the latest gesture was, for on-screen feedback. */
export type GestureName =
  | 'tap-kick'
  | 'two-finger-dance'
  | 'swipe-jump'
  | 'swipe-jump-left'
  | 'swipe-jump-right'
  | 'swipe-run-left'
  | 'swipe-run-right'
  | 'swipe-block'
  | 'hold-walk-left'
  | 'hold-walk-right'
  | 'hold-charge'
  | 'release-power-jump';

type Phase = 'pending' | 'pair' | 'walk' | 'run' | 'charge' | 'block' | 'up' | 'done';

interface Finger {
  x0: number;
  y0: number;
  t0: number;
  /** Anchor for swipes made after a hold (walk + swipe up = running jump). */
  ax: number;
  ay: number;
  at: number;
  phase: Phase;
  dir: -1 | 0 | 1;
}

/** How long a swipe-up keeps "jump" held, i.e. a full-height jump. */
const JUMP_HOLD_MS = 280;
/** A diagonal swipe-up also steers the jump this long (like chat's "r 5" / "l 5"). */
const STEER_MS = 450;
const PULSE_MS = 90;

/**
 * Touch gestures for phones and tablets (iOS, iPadOS, Android), as a pure state machine fed with
 * pointer events. Each finger is tracked separately, so one thumb can hold "walk" while the
 * other swipes up to jump.
 *
 *  - hold left / right side        walk that way (drag further that way to run)
 *  - swipe left / right            run that way while the finger stays down
 *  - swipe up                      jump (diagonal = jump that way); at a ladder, swipe up and
 *                                  keep the finger down to climb, swipe diagonally to leap off
 *  - swipe down and hold           block; on a ladder, climbs down
 *  - hold the middle, then release power jump (longer hold = higher, like chat power 1-10)
 *  - swipe down and hold           block
 *  - tap                           kick
 *  - two-finger tap                dance
 */
export class GestureRecognizer {
  private readonly fingers = new Map<number, Finger>();
  private jumpUntil = 0;
  /** A straight swipe up is also "up" (it climbs at a ladder); a diagonal one is a real jump. */
  private straightJump = false;
  private steerUntil = 0;
  private steerDir = 0;
  private kickUntil = 0;
  private danceUntil = 0;
  last: { name: GestureName; t: number } | null = null;

  constructor(
    private readonly width: () => number,
    private readonly cfg: GestureConfig = GESTURES,
  ) {}

  get active(): boolean {
    return this.fingers.size > 0;
  }

  down(id: number, x: number, y: number, t: number): void {
    const f: Finger = { x0: x, y0: y, t0: t, ax: x, ay: y, at: t, phase: 'pending', dir: 0 };
    // A second finger landing right after the first: a two-finger tap in the making.
    for (const other of this.fingers.values()) {
      if (other.phase === 'pending' && t - other.t0 <= this.cfg.pairMs) {
        other.phase = 'pair';
        f.phase = 'pair';
      }
    }
    this.fingers.set(id, f);
  }

  move(id: number, x: number, y: number, t: number): void {
    const f = this.fingers.get(id);
    if (!f || f.phase === 'done' || f.phase === 'pair') return;
    const dx = x - f.ax;
    const dy = y - f.ay;
    const dist = Math.hypot(dx, dy);
    const { swipePx, swipeMs, tapPx } = this.cfg;

    if (f.phase === 'pending' || f.phase === 'charge') {
      if (dist >= swipePx && t - f.at <= swipeMs) this.swipe(f, dx, dy, t);
      else if (dist > tapPx && t - f.at > swipeMs) f.phase = 'done'; // slow drag: ignore
      return;
    }
    if (f.phase === 'walk' || f.phase === 'run') {
      // Swipe up from a hold: jump without letting go of the walk.
      if (-dy >= swipePx && -dy > Math.abs(dx) && t - f.at <= swipeMs) {
        this.jump(t, 0, 'swipe-jump');
        f.ax = x;
        f.ay = y;
        f.at = t;
        return;
      }
      if (f.phase === 'walk' && f.dir * (x - f.x0) > swipePx * 1.4) f.phase = 'run';
      if (t - f.at > swipeMs) {
        f.ax = x;
        f.ay = y;
        f.at = t;
      }
    }
  }

  up(id: number, x: number, y: number, t: number): void {
    const f = this.fingers.get(id);
    if (!f) return;
    this.fingers.delete(id);
    const moved = Math.hypot(x - f.x0, y - f.y0);
    if (f.phase === 'pair') {
      // Dance once the last finger of the pair lifts (if it was still a tap).
      const quick = t - f.t0 <= this.cfg.tapMs * 2 && moved <= this.cfg.tapPx * 2;
      const othersLeft = [...this.fingers.values()].some((o) => o.phase === 'pair');
      if (quick && !othersLeft) {
        this.danceUntil = t + PULSE_MS;
        this.last = { name: 'two-finger-dance', t };
      }
    } else if (f.phase === 'pending' && t - f.t0 <= this.cfg.tapMs && moved <= this.cfg.tapPx) {
      this.kickUntil = t + PULSE_MS;
      this.last = { name: 'tap-kick', t };
    } else if (f.phase === 'charge') {
      this.jump(t, 0, 'release-power-jump');
    }
  }

  cancel(id: number): void {
    this.fingers.delete(id);
  }

  /** Promotes still fingers to holds; call every frame before sample(). */
  update(t: number): void {
    for (const f of this.fingers.values()) {
      if (f.phase !== 'pending' || t - f.t0 < this.cfg.holdMs) continue;
      const w = this.width();
      const side = f.x0 < w * this.cfg.sideZone ? -1 : f.x0 > w * (1 - this.cfg.sideZone) ? 1 : 0;
      f.dir = side;
      f.phase = side === 0 ? 'charge' : 'walk';
      f.ax = f.x0;
      f.ay = f.y0;
      f.at = t;
      this.last = { name: side === 0 ? 'hold-charge' : side < 0 ? 'hold-walk-left' : 'hold-walk-right', t };
    }
  }

  sample(out: Controls, t: number): void {
    let move = 0;
    for (const f of this.fingers.values()) {
      if (f.phase === 'walk' || f.phase === 'run') {
        move = f.dir;
        out.run ||= f.phase === 'run';
      } else if (f.phase === 'charge') out.crouch = true;
      else if (f.phase === 'block') {
        out.block = true;
        // Down on a ladder (blocking wins on the ground, so this changes nothing there).
        out.crouch = true;
      } else if (f.phase === 'up') out.up = true;
    }
    if (t < this.steerUntil) move = this.steerDir;
    if (move !== 0 && Math.abs(move) >= Math.abs(out.move)) out.move = move;
    const jumping = t < this.jumpUntil;
    out.jump ||= jumping;
    if (jumping && this.straightJump) out.up = true;
    out.kick ||= t < this.kickUntil;
    out.dance ||= t < this.danceUntil;
  }

  private swipe(f: Finger, dx: number, dy: number, t: number): void {
    const wasCharging = f.phase === 'charge';
    if (-dy > Math.abs(dx) * 0.6) {
      // Up (or diagonally up): jump, steering for diagonal swipes.
      const steer = Math.abs(dx) > -dy * 0.45 ? (Math.sign(dx) as -1 | 1) : 0;
      const name: GestureName = wasCharging ? 'release-power-jump' : steer < 0 ? 'swipe-jump-left' : steer > 0 ? 'swipe-jump-right' : 'swipe-jump';
      this.jump(t, steer, name);
      // A straight swipe that stays down keeps pressing up (climbing a ladder).
      f.phase = steer === 0 && !wasCharging ? 'up' : 'done';
      this.straightJump = steer === 0 && !wasCharging;
    } else if (dy > Math.abs(dx)) {
      f.phase = 'block';
      this.last = { name: 'swipe-block', t };
    } else {
      f.phase = 'run';
      f.dir = dx < 0 ? -1 : 1;
      this.last = { name: f.dir < 0 ? 'swipe-run-left' : 'swipe-run-right', t };
    }
  }

  private jump(t: number, steer: number, name: GestureName): void {
    this.jumpUntil = t + JUMP_HOLD_MS;
    this.straightJump = false;
    if (steer !== 0) {
      this.steerDir = steer;
      this.steerUntil = t + STEER_MS;
    }
    this.last = { name, t };
  }
}

/** Binds a GestureRecognizer to pointer events on an element (touch and pen only). */
export function bindTouch(el: HTMLElement, rec: GestureRecognizer): () => void {
  const isTouch = (e: PointerEvent): boolean => e.pointerType === 'touch' || e.pointerType === 'pen';
  // Buttons and other controls on top of the game (pause, HUD) are taps on them, not kicks.
  const onControl = (e: PointerEvent): boolean => e.target instanceof Element && !!e.target.closest('button, a, input, select, textarea, label, [data-no-gesture]');
  const down = (e: PointerEvent): void => {
    if (!isTouch(e) || onControl(e)) return;
    e.preventDefault();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* capture is a nicety (keeps tracking off-element); gestures work without it */
    }
    rec.down(e.pointerId, e.clientX, e.clientY, e.timeStamp || performance.now());
  };
  const move = (e: PointerEvent): void => {
    if (isTouch(e)) rec.move(e.pointerId, e.clientX, e.clientY, e.timeStamp || performance.now());
  };
  const up = (e: PointerEvent): void => {
    if (isTouch(e)) rec.up(e.pointerId, e.clientX, e.clientY, e.timeStamp || performance.now());
  };
  const cancel = (e: PointerEvent): void => rec.cancel(e.pointerId);
  const noMenu = (e: Event): void => e.preventDefault();
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('contextmenu', noMenu);
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', cancel);
    el.removeEventListener('contextmenu', noMenu);
  };
}
