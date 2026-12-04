import type { JumpCommand } from './commands';
import { makeBody, type Body } from './physics';

/** Chat racers use the original game's ballistic jumps: a 45° launch scaled by power 1-10. */
export const RACER = Object.freeze({
  w: 0.55,
  h: 1.25,
  gravity: 30,
  maxFall: 24,
  /** Launch speed per power point (power 10 = 23 m/s, ~4.4 m high). */
  jumpPerPower: 2.3,
  /** Horizontal slow-down while sliding along a wall (m/s²), as in the original. */
  wallSlow: 12,
  /** Queued jumps kept per racer. */
  maxQueue: 16,
});

/** A viewer playing from chat. Racers don't collide with each other or with the hero. */
export class Racer {
  readonly body: Body;
  facing: 1 | -1 = 1;
  queue: JumpCommand[] = [];
  jumps = 0;
  won = false;
  /** Supported the stream this session (shown as a gold star; purely cosmetic). */
  supporter = false;
  lastActive: number;

  constructor(
    readonly name: string,
    readonly skin: number,
    x: number,
    y: number,
    now: number,
  ) {
    this.body = makeBody(x, y, RACER.w, RACER.h);
    this.lastActive = now;
  }

  enqueue(cmds: readonly JumpCommand[], now: number): void {
    this.queue.push(...cmds);
    if (this.queue.length > RACER.maxQueue) this.queue.splice(0, this.queue.length - RACER.maxQueue);
    this.lastActive = now;
  }

  /**
   * Before moveBody(). On the ground the racer stands still until its next command runs:
   * untimed jumps fire at once, timed ones when the clock ticks over to their slot.
   * Returns the jump that fired, if any.
   */
  control(dt: number, slotTicked: number): JumpCommand | null {
    const b = this.body;
    let fired: JumpCommand | null = null;
    if (b.grounded) {
      const next = this.queue[0];
      if (next && (next.time < 0 || next.time === slotTicked)) {
        this.queue.shift();
        const speed = RACER.jumpPerPower * next.power;
        b.vx = next.dir * speed * Math.SQRT1_2;
        b.vy = speed * Math.SQRT1_2;
        this.facing = next.dir;
        this.jumps++;
        fired = next;
      } else b.vx = 0;
    } else if (b.wall !== 0 && Math.sign(b.vx) === b.wall) {
      const slow = RACER.wallSlow * dt;
      b.vx = Math.abs(b.vx) <= slow ? 0 : b.vx - Math.sign(b.vx) * slow;
    }
    b.vy = Math.max(-RACER.maxFall, b.vy - RACER.gravity * dt);
    return fired;
  }

  reset(x: number, y: number, now: number): void {
    const b = this.body;
    b.x = x;
    b.y = y;
    b.vx = b.vy = 0;
    b.grounded = false;
    b.ground = -1;
    this.queue = [];
    this.jumps = 0;
    this.lastActive = now;
  }
}
