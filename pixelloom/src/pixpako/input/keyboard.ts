import type { Controls } from '../core/controls';

type Button = 'left' | 'right' | 'run' | 'jump' | 'crouch' | 'kick' | 'block' | 'dance';

/** Key bindings by KeyboardEvent.code, so they work on any layout (AZERTY gets the same keys). */
export const KEY_BINDINGS: Readonly<Record<string, Button>> = Object.freeze({
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ShiftLeft: 'run',
  ShiftRight: 'run',
  Space: 'jump',
  ArrowUp: 'jump',
  KeyW: 'jump',
  ArrowDown: 'crouch',
  KeyS: 'crouch',
  KeyJ: 'kick',
  KeyF: 'kick',
  KeyK: 'block',
  KeyG: 'block',
  KeyE: 'dance',
});

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * Keyboard input for desktop (Windows, macOS, Linux, ChromeOS). Presses are latched until the
 * next sample, so a tap shorter than one frame still registers.
 */
export class KeyboardInput {
  private readonly held = new Set<Button>();
  private readonly latched = new Set<Button>();
  private readonly onDown = (e: KeyboardEvent): void => {
    const b = KEY_BINDINGS[e.code];
    if (!b || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    this.held.add(b);
    this.latched.add(b);
  };
  private readonly onUp = (e: KeyboardEvent): void => {
    const b = KEY_BINDINGS[e.code];
    if (b) this.held.delete(b);
  };
  private readonly onBlur = (): void => this.held.clear();

  constructor(private readonly target: Window = window) {
    target.addEventListener('keydown', this.onDown);
    target.addEventListener('keyup', this.onUp);
    target.addEventListener('blur', this.onBlur);
  }

  private on(b: Button): boolean {
    return this.held.has(b) || this.latched.has(b);
  }

  sample(out: Controls): void {
    const move = (this.on('right') ? 1 : 0) - (this.on('left') ? 1 : 0);
    if (move !== 0) out.move = move;
    out.run ||= this.on('run');
    out.jump ||= this.on('jump');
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
  }
}
