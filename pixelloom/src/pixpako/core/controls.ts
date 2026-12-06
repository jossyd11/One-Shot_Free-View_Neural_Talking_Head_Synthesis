/**
 * What every input method (keyboard, touch gestures, camera body movement) boils down to.
 * Inputs are merged each frame, so a player can mix them (walk with the keyboard, jump for real).
 */
export interface Controls {
  /** -1 (left) .. 1 (right). */
  move: number;
  run: boolean;
  /** Held: a press starts a jump, letting go early makes it shorter. Keyboard ↑ / W set it too. */
  jump: boolean;
  /**
   * Held: the up direction (keyboard ↑ / W). On a climbable it climbs instead of jumping; anywhere
   * else ↑ / W still jump, because they also set `jump`.
   */
  up: boolean;
  /**
   * Held: a jump that is not just "up" (Space, or any input that jumps without an up direction).
   * On a climbable only this jumps off. Filled in by mergeControls for inputs that don't set it.
   */
  jumpKey: boolean;
  /** Pulse: discrete climb steps this frame (camera hand raises). 0 most frames. */
  climbSteps: number;
  /** Held while standing: charges a power jump (released by jumping). */
  crouch: boolean;
  /** Pulse: one kick per rising edge. */
  kick: boolean;
  /** Held: guard against monsters (knocks them back instead of losing a life). */
  block: boolean;
  /** Pulse: start / stop dancing. */
  dance: boolean;
}

export const noControls = (): Controls => ({
  move: 0,
  run: false,
  jump: false,
  up: false,
  jumpKey: false,
  climbSteps: 0,
  crouch: false,
  kick: false,
  block: false,
  dance: false,
});

/** Combines several inputs: the strongest move wins, buttons are OR-ed. */
export function mergeControls(into: Controls, from: Readonly<Controls>): Controls {
  if (Math.abs(from.move) > Math.abs(into.move)) into.move = from.move;
  into.run ||= from.run;
  into.jump ||= from.jump;
  into.up ||= from.up;
  // A jump from an input with no up direction (touch, camera, gamepad A) is a real jump press.
  into.jumpKey ||= from.jumpKey || (from.jump && !from.up);
  into.climbSteps += from.climbSteps;
  into.crouch ||= from.crouch;
  into.kick ||= from.kick;
  into.block ||= from.block;
  into.dance ||= from.dance;
  return into;
}
