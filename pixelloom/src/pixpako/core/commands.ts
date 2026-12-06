import { CYCLE } from './clock';
import { tr } from '../../i18n';

/** One queued chat jump: direction, power 1-10, and an optional clock slot 0-5 to wait for. */
export interface JumpCommand {
  dir: -1 | 1;
  power: number;
  /** Clock slot to jump on, or -1 to jump as soon as the racer is standing. */
  time: number;
  /** A climb instead of a jump: steps up (+) or down (-) a climbable. dir and power are unused. */
  climb?: number;
}

/** Most climb steps one command can ask for. */
export const MAX_CLIMB = 10;

export type ChatCommand =
  | { type: 'join'; skin: number }
  | { type: 'exit' }
  | { type: 'reset' }
  | { type: 'jumps'; jumps: JumpCommand[] };

export const MAX_POWER = 10;
/** Longest chain accepted from one message, so one viewer can't queue a whole level. */
export const MAX_CHAIN = 8;
export const SKIN_COUNT = 9;

const INT = /^-?\d{1,3}$/;

/**
 * Parses a chat message using the rules of Twitch Chat Platformer:
 *  - `join` or `join 3` (skin 0-8; random if omitted), `exit`, `reset`
 *  - `r 5` / `l 3`: jump right/left with power 1-10
 *  - `r 5 2`: the same, but wait until the clock shows 2
 *  - `c 3`: climb 3 steps up a ladder (`c -2` climbs down), when standing at or holding one
 *  - chains: `r 5 l 3 r 2 4`, `c 3 r 4`
 * A leading `!` is accepted on every command (`!join`, `!r 5`). Anything else returns null,
 * so normal chat never moves anyone.
 */
export function parseCommand(text: string): ChatCommand | null {
  const tokens = text.trim().toLowerCase().replace(/^!/, '').split(/\s+/).filter(Boolean);
  const head = tokens[0];
  if (!head) return null;
  if (head === 'join') {
    const n = tokens[1] && INT.test(tokens[1]) ? Number(tokens[1]) : -1;
    return { type: 'join', skin: n < 0 ? -1 : n % SKIN_COUNT };
  }
  if (head === 'exit' || head === 'leave') return tokens.length === 1 ? { type: 'exit' } : null;
  if (head === 'reset') return tokens.length === 1 ? { type: 'reset' } : null;

  const jumps: JumpCommand[] = [];
  let i = 0;
  while (i < tokens.length && jumps.length < MAX_CHAIN) {
    const d = tokens[i];
    const p = tokens[i + 1];
    if (d === 'c' && p && INT.test(p) && Number(p) !== 0) {
      const n = Math.max(-MAX_CLIMB, Math.min(MAX_CLIMB, Number(p)));
      jumps.push({ dir: 1, power: 0, time: -1, climb: n });
      i += 2;
      continue;
    }
    if ((d !== 'r' && d !== 'l') || !p || !INT.test(p)) break;
    const power = Math.min(MAX_POWER, Math.max(1, Number(p)));
    let time = -1;
    const t = tokens[i + 2];
    if (t && INT.test(t)) {
      time = ((Number(t) % CYCLE) + CYCLE) % CYCLE;
      i += 3;
    } else i += 2;
    jumps.push({ dir: d === 'r' ? 1 : -1, power, time });
  }
  // The whole message must be commands (stops "r 2 d 2 is cool" from moving anyone).
  if (!jumps.length || (i < tokens.length && jumps.length < MAX_CHAIN)) return null;
  return { type: 'jumps', jumps };
}

/** The in-game help line, shown on the board like the original's Controls sign. */
export const COMMAND_HELP = [
  tr("join  or  join 0-8 (pick a colour)"),
  tr('r 5  /  l 3   jump right / left, power 1-10'),
  tr('r 5 2   jump when the clock shows 2'),
  tr('r 5 l 3   chain jumps'),
  tr('c 3   climb 3 steps up a ladder'),
  tr('reset  back to the start  ·  exit  leave'),
] as const;
