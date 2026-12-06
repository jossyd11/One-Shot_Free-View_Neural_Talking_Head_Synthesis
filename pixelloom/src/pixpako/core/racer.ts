import { CLIMB, hangHeight, pullOverSpot, touchingClimbable } from './climb';
import type { JumpCommand } from './commands';
import { makeBody, type Body } from './physics';
import type { Box } from './types';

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
  /** Holding a climbable: which one, and metres still to climb (+ up, - down). No gravity meanwhile. */
  climb: { box: Box; left: number } | null = null;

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
  control(dt: number, slotTicked: number, climbables: readonly Box[] = [], ledges: readonly Box[] = []): JumpCommand | null {
    const b = this.body;
    let fired: JumpCommand | null = null;
    if (this.climb) return this.stepClimb(dt, ledges, slotTicked);
    if (b.grounded) {
      const next = this.queue[0];
      if (next?.climb) {
        // A climb only works at a ladder; anywhere else it is skipped, so the queue never stalls.
        this.queue.shift();
        const box = touchingClimbable(b, climbables);
        if (box) {
          this.climb = { box, left: next.climb * CLIMB.step };
          b.vx = b.vy = 0;
          return this.stepClimb(dt, ledges, slotTicked);
        }
        b.vx = 0;
      } else if (next && (next.time < 0 || next.time === slotTicked)) {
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

  /** Hand over hand: climbs the queued steps, pulls over at the top, waits holding on for more. */
  private stepClimb(dt: number, ledges: readonly Box[], slotTicked: number): JumpCommand | null {
    const b = this.body;
    const cl = this.climb!;
    const box = cl.box;
    b.vx = 0;
    b.x += (box.x + box.w / 2 - b.x) * Math.min(1, dt * 14);
    const hangY = hangHeight(box, RACER.h);
    if (cl.left > 0) {
      const room = hangY - b.y;
      if (room <= 1e-3) {
        // At the top: pull over onto the ledge (or keep hanging on a free-standing pole).
        const x = pullOverSpot(box, ledges, RACER.w, b.x);
        cl.left = 0;
        if (x !== null) {
          b.x = x;
          b.y = box.y + box.h;
          b.vy = -0.5;
          this.climb = null;
          return null;
        }
        b.vy = 0;
      } else {
        const dy = Math.min(cl.left, CLIMB.speed * dt, room);
        b.vy = dy / dt;
        cl.left -= dy;
      }
    } else if (cl.left < 0) {
      b.vy = -CLIMB.speed;
      cl.left = Math.min(0, cl.left + CLIMB.speed * dt);
      if (b.grounded) {
        this.climb = null;
        b.vy = 0;
        return null;
      }
    } else b.vy = 0;
    // Off the bottom of a climbable that ends in the air: let go.
    if (b.y + RACER.h < box.y + 0.2) {
      this.climb = null;
      return null;
    }
    // Holding on with nothing left to climb: the next command runs from the ladder.
    if (cl.left === 0) {
      const next = this.queue[0];
      if (next?.climb) {
        this.queue.shift();
        cl.left += next.climb * CLIMB.step;
      } else if (next && (next.time < 0 || next.time === slotTicked)) {
        // Leap off the ladder, like a jump from the ground.
        this.queue.shift();
        this.climb = null;
        const speed = RACER.jumpPerPower * next.power;
        b.vx = next.dir * speed * Math.SQRT1_2;
        b.vy = speed * Math.SQRT1_2;
        this.facing = next.dir;
        this.jumps++;
        return next;
      }
    }
    return null;
  }

  reset(x: number, y: number, now: number): void {
    this.climb = null;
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
