import type { GiftResult } from '../../../gifts/GiftEngine';
import { BaseGame, cleanName, Scores } from '../base';
import type { ArcadeInput, BoxModel, HudModel, RenderModel } from '../types';
import { tr } from '../../../i18n';

/** Levels: # wall, . target, $ present, * present on target, @ PIXPAKO, + PIXPAKO on target. */
export const SOKO_LEVELS: readonly string[][] = [
  ['#######', '#     #', '# @$. #', '#     #', '#######'],
  ['########', '#      #', '# .$@$.#', '#      #', '########'],
  ['  ####', '###  #', '#.$  #', '# #$ #', '#  @.#', '######'],
  ['#######', '#.  . #', '# $$  #', '#  @  #', '#######'],
  ['########', '#  .   #', '# $$ . #', '#  @   #', '#   ## #', '########'],
  ['#######', '#.   .#', '# $ $ #', '#  @  #', '# ### #', '#     #', '#######'],
  ['########', '#.     #', '#.$$ @ #', '#  $   #', '#.     #', '########'],
  ['#########', '#   #   #', '# $ . $ #', '#  #@#  #', '# $ . . #', '#       #', '#########'],
];

export type Dir = 'u' | 'd' | 'l' | 'r';
const D: Record<Dir, [number, number]> = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
const DIRS: Dir[] = ['u', 'd', 'l', 'r'];
const NAMES: Record<Dir, string> = { u: tr('up'), d: tr('down'), l: tr('left'), r: tr('right') };

export interface SokoState {
  w: number;
  h: number;
  walls: Set<number>;
  targets: Set<number>;
  boxes: Set<number>;
  player: number;
}

export function parseLevel(rows: readonly string[]): SokoState {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const s: SokoState = { w, h, walls: new Set(), targets: new Set(), boxes: new Set(), player: 0 };
  rows.forEach((row, y) =>
    [...row.padEnd(w)].forEach((ch, x) => {
      const i = y * w + x;
      if (ch === '#') s.walls.add(i);
      if (ch === '.' || ch === '*' || ch === '+') s.targets.add(i);
      if (ch === '$' || ch === '*') s.boxes.add(i);
      if (ch === '@' || ch === '+') s.player = i;
    }),
  );
  return s;
}

const solvedState = (s: SokoState): boolean => [...s.boxes].every((b) => s.targets.has(b));

/** Tries a move; returns the new state (or null if blocked). Pushes at most one present. */
export function step(s: SokoState, d: Dir): SokoState | null {
  const [dx, dy] = D[d];
  const px = s.player % s.w;
  const py = Math.floor(s.player / s.w);
  const nx = px + dx;
  const ny = py + dy;
  if (nx < 0 || ny < 0 || nx >= s.w || ny >= s.h) return null;
  const n = ny * s.w + nx;
  if (s.walls.has(n)) return null;
  if (s.boxes.has(n)) {
    const bx = nx + dx;
    const by = ny + dy;
    if (bx < 0 || by < 0 || bx >= s.w || by >= s.h) return null;
    const b = by * s.w + bx;
    if (s.walls.has(b) || s.boxes.has(b)) return null;
    const boxes = new Set(s.boxes);
    boxes.delete(n);
    boxes.add(b);
    return { ...s, boxes, player: n };
  }
  return { ...s, player: n };
}

const key = (s: SokoState): string => `${s.player}|${[...s.boxes].sort((a, b) => a - b).join(',')}`;

/** Breadth-first solver (levels are small): the shortest list of moves, or null. */
export function solve(start: SokoState, limit = 200_000): Dir[] | null {
  if (solvedState(start)) return [];
  const seen = new Set([key(start)]);
  let frontier: { s: SokoState; path: Dir[] }[] = [{ s: start, path: [] }];
  while (frontier.length && seen.size < limit) {
    const next: { s: SokoState; path: Dir[] }[] = [];
    for (const { s, path } of frontier) {
      for (const d of DIRS) {
        const n = step(s, d);
        if (!n) continue;
        const k = key(n);
        if (seen.has(k)) continue;
        seen.add(k);
        const p = [...path, d];
        if (solvedState(n)) return p;
        next.push({ s: n, path: p });
      }
    }
    frontier = next;
  }
  return null;
}

const VOTE_EVERY = 2.5;

/**
 * Present Push: push every present onto a target. The streamer moves PIXPAKO (move left / right,
 * jump = up, crouch = down, block = undo); chat plays too by voting moves (u / d / l / r): every
 * few seconds the most-voted move is played if the streamer hasn't moved. Gifts buy hints and
 * auto-moves from the built-in solver, extra undos, or a level skip.
 */
export class SokobanGame extends BaseGame {
  readonly info = {
    id: 'sokoban',
    title: tr('Present Push'),
    genre: tr('Puzzle'),
    icon: '🧩',
    art: 'linear-gradient(135deg,#5c940d,#a9e34b 55%,#fff9db)',
    pitch: tr('Push the presents onto the stars. Chat votes moves too.'),
    chat: tr('Vote moves: u, d, l, r'),
    gifts: tr('Hints, auto-moves, extra undos, skip a level'),
    controls: tr('Left / right, jump = up, crouch = down, block = undo, dance = restart'),
    weapons: false,
  };

  level = 0;
  state: SokoState = parseLevel(SOKO_LEVELS[0]!);
  history: SokoState[] = [];
  moves = 0;
  facing: Dir = 'd';
  votes: Record<Dir, Set<string>> = { u: new Set(), d: new Set(), l: new Set(), r: new Set() };
  hint: Dir[] = [];
  autoMoves = 0;
  readonly solvers = new Scores();
  private voteT = 0;
  private streamerMoved = false;
  private repeatT = 0;
  private lastDir: Dir | null = null;
  private prev = { block: false, dance: false };
  private autoT = 0;
  private solvedT = -1;

  constructor(seed?: number) {
    super(seed);
    this.restart();
  }

  restart(): void {
    this.level = 0;
    this.solvers.clear();
    this.time = 0;
    this.running = true;
    this.loadLevel(0);
    this.emit({ type: 'banner', title: tr('Present Push'), sub: tr('Chat: vote u, d, l or r'), tone: 'info' });
  }

  loadLevel(i: number): void {
    this.level = i;
    this.state = parseLevel(SOKO_LEVELS[i]!);
    this.history = [];
    this.moves = 0;
    this.hint = [];
    this.autoMoves = 0;
    this.solvedT = -1;
    this.clearVotes();
  }

  private clearVotes(): void {
    for (const d of DIRS) this.votes[d].clear();
  }

  move(d: Dir, by: string): boolean {
    const n = step(this.state, d);
    this.facing = d;
    if (!n) {
      this.sfx('block');
      return false;
    }
    const pushed = n.boxes !== this.state.boxes;
    this.history.push(this.state);
    if (this.history.length > 300) this.history.shift();
    this.state = n;
    this.moves++;
    if (this.hint[0] === d) this.hint.shift();
    else this.hint = [];
    this.sfx(pushed ? 'build' : 'tick');
    if (pushed) {
      const onTarget = [...n.boxes].filter((b) => n.targets.has(b)).length;
      const before = [...this.history.at(-1)!.boxes].filter((b) => n.targets.has(b)).length;
      if (onTarget > before) {
        const i = [...n.boxes].find((b) => n.targets.has(b) && !this.history.at(-1)!.boxes.has(b))!;
        this.emit({ type: 'burst', x: this.tx(i), y: 1, z: this.tz(i), kind: 'sparkle', color: '#ffd43b' });
      }
    }
    if (solvedState(n)) {
      this.solvedT = 0;
      this.solvers.add(by, 3);
      this.emit({ type: 'banner', title: tr("Level {v} solved!", { v: this.level + 1 }), sub: `${this.moves} moves`, tone: 'win' });
      this.emit({ type: 'burst', x: 0, y: 2, kind: 'fireworks', size: 5 });
      this.sfx('win');
    }
    return true;
  }

  undo(): void {
    const prev = this.history.pop();
    if (prev) {
      this.state = prev;
      this.moves++;
      this.hint = [];
      this.sfx('whoosh');
    }
  }

  get solved(): boolean {
    return solvedState(this.state);
  }

  update(dt: number, input: ArcadeInput): void {
    if (!this.running) return;
    this.time += dt;
    if (this.solvedT >= 0) {
      this.solvedT += dt;
      if (this.solvedT > 2.5) {
        if (this.level + 1 >= SOKO_LEVELS.length) {
          const top = this.solvers.top(3);
          this.finish(tr('Every present delivered!'), [tr("{n} puzzles solved", { n: SOKO_LEVELS.length }), ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.value} points`)], true);
          return;
        }
        this.loadLevel(this.level + 1);
      }
      return;
    }
    const c = input.controls;
    const dir: Dir | null = c.move < -0.5 ? 'l' : c.move > 0.5 ? 'r' : c.jump ? 'u' : c.crouch ? 'd' : null;
    if (dir) {
      if (dir !== this.lastDir) {
        this.move(dir, 'PIXPAKO');
        this.repeatT = 0.35;
        this.streamerMoved = true;
      } else if ((this.repeatT -= dt) <= 0) {
        this.move(dir, 'PIXPAKO');
        this.repeatT = 0.16;
      }
    }
    this.lastDir = dir;
    if (c.block && !this.prev.block) this.undo();
    if (c.dance && !this.prev.dance) {
      this.loadLevel(this.level);
      this.sfx('whoosh');
    }
    this.prev = { block: c.block, dance: c.dance };

    // Gift auto-moves play from the solver, one step at a time.
    if (this.autoMoves > 0 && (this.autoT -= dt) <= 0) {
      const path = solve(this.state, 60_000);
      if (path?.length) this.move(path[0]!, tr('Gift'));
      this.autoMoves = path?.length ? this.autoMoves - 1 : 0;
      this.autoT = 0.3;
    }

    // Chat votes: the most-voted move plays every few seconds unless the streamer moved.
    this.voteT += dt;
    if (this.voteT >= VOTE_EVERY) {
      this.voteT = 0;
      const best = DIRS.map((d) => [d, this.votes[d].size] as const).sort((a, b) => b[1] - a[1])[0]!;
      if (best[1] > 0 && !this.streamerMoved) {
        const voters = [...this.votes[best[0]]];
        if (this.move(best[0], voters[0] ?? 'chat')) {
          for (const v of voters) this.solvers.add(v, 1);
          this.feed(best[1] === 1 ? tr('Chat moved {dir} (1 vote)', { dir: NAMES[best[0]] }) : tr('Chat moved {dir} ({n} votes)', { dir: NAMES[best[0]], n: best[1] }));
        }
      }
      this.streamerMoved = false;
      this.clearVotes();
    }
  }

  chat(user: string, text: string): boolean {
    const t = text.trim().toLowerCase().replace(/^!/, '');
    const map: Record<string, Dir> = { u: 'u', up: 'u', w: 'u', d: 'd', down: 'd', s: 'd', l: 'l', left: 'l', a: 'l', r: 'r', right: 'r' };
    const d = map[t];
    if (!d) return false;
    const name = cleanName(user).toLowerCase();
    for (const x of DIRS) this.votes[x].delete(name);
    this.votes[d].add(name);
    return true;
  }

  gift(r: GiftResult): void {
    const name = cleanName(r.gift.user);
    const t = r.tierIndex;
    if (t >= 4 && this.solvedT < 0) {
      this.emit({ type: 'banner', title: tr("{name} skipped the level!", { name }), tone: 'gold' });
      this.solvers.add(name, 5);
      this.solvedT = 0;
      return;
    }
    const path = solve(this.state) ?? [];
    if (t >= 3) this.autoMoves = Math.min(path.length, 10);
    else this.hint = path.slice(0, [1, 3, 6][t] ?? 1);
    this.solvers.add(name, 2);
    this.emit({ type: 'banner', title: t >= 3 ? tr("{name}: autopilot x10", { name }) : tr("{name}: hint", { name }), sub: this.hint.length ? this.hint.map((d) => NAMES[d]).join(' → ') : undefined, tone: 'gold' });
    this.sfx('coin');
  }

  // Grid -> world (top-down: x right, z towards the camera).
  private tx(i: number): number {
    return (i % this.state.w) - (this.state.w - 1) / 2;
  }

  private tz(i: number): number {
    return Math.floor(i / this.state.w) - (this.state.h - 1) / 2;
  }

  render(): RenderModel {
    const s = this.state;
    const boxes: BoxModel[] = [];
    for (let i = 0; i < s.w * s.h; i++) {
      const x = this.tx(i);
      const z = this.tz(i);
      if (s.walls.has(i)) boxes.push({ id: `w${i}`, x, y: 0.5, z, w: 1, h: 1, d: 1, color: '#495057' });
      else boxes.push({ id: `f${i}`, x, y: 0.02, z, w: 0.98, h: 0.04, d: 0.98, color: s.targets.has(i) ? '#ffd43b' : '#e9ecef', glow: s.targets.has(i) ? 0.5 : 0, flat: true });
    }
    let n = 0;
    for (const b of s.boxes) {
      const on = s.targets.has(b);
      boxes.push({ id: `box${n++}`, x: this.tx(b), y: 0.4, z: this.tz(b), w: 0.78, h: 0.78, d: 0.78, color: on ? '#2f9e44' : '#e03131', ribbon: '#ffd43b', glow: on ? 0.5 : 0 });
    }
    // Hint arrows.
    let p = s.player;
    this.hint.forEach((d, k) => {
      const [dx, dy] = D[d];
      p += dy * s.w + dx;
      boxes.push({ id: `hint${k}`, x: this.tx(p), y: 0.08, z: this.tz(p), w: 0.4, h: 0.06, d: 0.4, color: '#4dabf7', glow: 1, flat: true });
    });
    const angle = { u: Math.PI, d: 0, l: -Math.PI / 2, r: Math.PI / 2 }[this.facing];
    const span = Math.max(s.w, s.h);
    return {
      camera: { x: 0, y: 0, z: 0, dist: span * 1.25 + 4, style: 'top' },
      arena: { width: s.w + 6, depth: s.h + 6 },
      actors: [{ id: 'hero', x: this.tx(s.player), y: 0, z: this.tz(s.player), anim: this.solvedT >= 0 ? 'dance' : 'idle', facing: 1, angle, scale: 0.55, label: 'PIXPAKO', labelClass: 'is-hero' }],
      boxes,
      // The garden round the board springs up when the puzzle is solved.
      scenery: { kind: 'garden', energy: this.solvedT >= 0 ? 1 : 0 },
    };
  }

  hud(): HudModel {
    const votes = DIRS.map((d) => ({ name: tr("Vote {v}", { v: NAMES[d] }), value: String(this.votes[d].size), highlight: this.votes[d].size > 0 })).filter((v) => v.highlight);
    const done = [...this.state.boxes].filter((b) => this.state.targets.has(b)).length;
    return {
      stats: [
        { label: tr('Puzzle'), value: `${this.level + 1}/${SOKO_LEVELS.length}` },
        { label: tr('Moves'), value: String(this.moves) },
        { label: tr('Presents'), value: `${done}/${this.state.boxes.size}` },
      ],
      bars: [{ label: tr('Next chat move'), value: this.voteT / VOTE_EVERY, color: 'linear-gradient(90deg,#a9e34b,#5c940d)' }],
      board: { title: votes.length ? tr('Votes') : tr('Puzzle solvers'), rows: votes.length ? votes : this.solvers.top(5).map((t) => ({ name: t.name, value: String(t.value) })) },
      chatHint: tr('Chat: vote moves with u, d, l or r'),
    };
  }
}
