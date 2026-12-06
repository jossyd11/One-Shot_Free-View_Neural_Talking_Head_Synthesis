import type { Controls } from '../core/controls';

type Button = 'left' | 'right' | 'run' | 'jump' | 'up' | 'crouch' | 'kick' | 'block' | 'dance';

/** Key bindings by KeyboardEvent.code, so they work on any layout (AZERTY gets the same keys). */
export const KEY_BINDINGS: Readonly<Record<string, Button>> = Object.freeze({
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ShiftLeft: 'run',
  ShiftRight: 'run',
  Space: 'jump',
  // Up climbs on a climbable; everywhere else it jumps (sample() sets both up and jump).
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'crouch',
  KeyS: 'crouch',
  KeyJ: 'kick',
  KeyF: 'kick',
  KeyK: 'block',
  KeyG: 'block',
  KeyE: 'dance',
});

const isTyping = (t: EventTarget | null): boolean =>
  typeof HTMLElement !== 'undefined' && t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * Keyboard input for desktop (Windows, macOS, Linux, ChromeOS). Presses are latched until the
 * next sample, so a tap shorter than one frame still registers.
 */
export class KeyboardInput {
  private readonly held = new Set<Button>();
  private readonly latched = new Set<Button>();
  /** Keys held per button (A and ← both walk left; letting go of one keeps walking). */
  private readonly keys = new Map<Button, Set<string>>();
  /** The direction pressed last wins when left and right are both held (no dead stop). */
  private lastDir: -1 | 1 = 1;
  private readonly onDown = (e: KeyboardEvent): void => {
    const b = KEY_BINDINGS[e.code];
    if (!b || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (!this.keys.has(b)) this.keys.set(b, new Set());
    this.keys.get(b)!.add(e.code);
    if (!e.repeat) {
      if (b === 'left') this.lastDir = -1;
      else if (b === 'right') this.lastDir = 1;
    }
    this.held.add(b);
    this.latched.add(b);
  };
  private readonly onUp = (e: KeyboardEvent): void => {
    const b = KEY_BINDINGS[e.code];
    if (!b) return;
    const set = this.keys.get(b);
    set?.delete(e.code);
    if (!set?.size) this.held.delete(b);
  };
  private readonly onBlur = (): void => {
    this.held.clear();
    this.keys.clear();
  };

  constructor(private readonly target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window) {
    target.addEventListener('keydown', this.onDown);
    target.addEventListener('keyup', this.onUp);
    target.addEventListener('blur', this.onBlur);
    // Switching tabs or apps can swallow key-up events: forget held keys so nothing sticks.
    document.addEventListener('visibilitychange', this.onBlur);
  }

  private on(b: Button): boolean {
    return this.held.has(b) || this.latched.has(b);
  }

  sample(out: Controls): void {
    const l = this.on('left');
    const r = this.on('right');
    const move = l && r ? this.lastDir : r ? 1 : l ? -1 : 0;
    if (move !== 0) out.move = move;
    out.run ||= this.on('run');
    const jumpKey = this.on('jump');
    const up = this.on('up');
    out.jump ||= jumpKey || up;
    out.up ||= up;
    out.jumpKey ||= jumpKey;
    out.crouch ||= this.on('crouch');
    out.kick ||= this.on('kick');
    out.block ||= this.on('block');
    out.dance ||= this.on('dance');
    this.latched.clear();
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onDown);
    this.target.removeEventListener('keyup', this.onUp);
    this.target.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onBlur);
  }
}
