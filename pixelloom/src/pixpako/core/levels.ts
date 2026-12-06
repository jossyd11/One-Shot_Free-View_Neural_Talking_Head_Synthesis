import type { LevelDef } from './types';
import { tr } from '../../i18n';

/*
 * Level design budget (see HERO in hero.ts):
 *   normal jump  ~2.2 m high, ~2.6 m across walking, ~4.6 m running
 *   power jump   up to ~4.8 m high
 *   chat jump    "r 10" reaches ~4.4 m high (45° launch like the original game)
 * Boxes are { x, y, w, h } with (x, y) the bottom-left corner. Ground tops sit at y = 0.
 */
export const LEVELS: readonly LevelDef[] = Object.freeze([
  {
    id: 'first-snow',
    name: tr('First Snow'),
    tagline: tr('Walk, jump, and hop the icicles.'),
    start: { x: 0, y: 0 },
    goal: { x: 66, y: 0, w: 2, h: 3 },
    solids: [
      { x: -6, y: -3, w: 31, h: 3 },
      { x: 10, y: 0, w: 4, h: 1 },
      { x: 16, y: 0, w: 3, h: 2 },
      { x: 28, y: -3, w: 22, h: 3 },
      { x: 53, y: -3, w: 21, h: 3 },
      { x: 73, y: 0, w: 1, h: 8 },
      { x: -7, y: 0, w: 1, h: 8 },
    ],
    spikes: [{ x: 34, y: 0, w: 2, h: 0.5 }],
    movers: [],
    checkpoints: [{ x: 30, y: 0 }],
    monsters: [{ kind: 'goblin', x: 39, y: 0, range: 8 }],
    // Tutorial ladder: an ice ladder up the left face of the 2 m step. Optional (the step can
    // still be jumped), and safe (a fall lands on the floor).
    climbables: [{ x: 15.2, y: 0, w: 0.8, h: 2 }],
    par: 25,
  },
  {
    id: 'icicle-steps',
    name: tr('Icicle Steps'),
    tagline: tr('Climb the stairs. Crouch, then jump, for a power jump.'),
    start: { x: 0, y: 0 },
    goal: { x: 80, y: 0, w: 2, h: 3 },
    solids: [
      { x: -6, y: -3, w: 21, h: 3 },
      { x: 15, y: -6, w: 5, h: 3 },
      { x: 16.8, y: 0.8, w: 1.4, h: 0.5 },
      { x: 20, y: -3, w: 10, h: 3 },
      { x: 30, y: -3, w: 3, h: 4.5 },
      { x: 33, y: -3, w: 3, h: 6 },
      { x: 36, y: -3, w: 9, h: 7.5 },
      { x: 47, y: 5, w: 3, h: 0.6 },
      { x: 52, y: 6.5, w: 3, h: 0.6 },
      // Pit under the high path (a missed jump lands on icicles, not under the wall).
      { x: 45, y: -6, w: 12, h: 3 },
      { x: 57, y: -3, w: 8, h: 13 },
      { x: 65, y: -3, w: 21, h: 3 },
      { x: 85, y: 0, w: 1, h: 8 },
      { x: -7, y: 0, w: 1, h: 8 },
    ],
    spikes: [
      { x: 15, y: -3, w: 5, h: 0.6 },
      { x: 45, y: -3, w: 12, h: 0.6 },
      { x: 70, y: 0, w: 3, h: 0.5 },
    ],
    movers: [],
    checkpoints: [
      { x: 21, y: 0 },
      { x: 42, y: 4.5 },
      { x: 58, y: 10 },
    ],
    monsters: [
      { kind: 'mushroom', x: 24, y: 0, range: 5 },
      { kind: 'skeleton', x: 60, y: 10, range: 4 },
      { kind: 'goblin', x: 74, y: 0, range: 4 },
    ],
    // Risky shortcut: leap from the high platform and grab the ice ladder on the tall wall (skips
    // the power jump). A miss lands on the icicles in the pit.
    climbables: [{ x: 56.2, y: 4, w: 0.8, h: 6 }],
    par: 40,
  },
  {
    id: 'clockwork-lifts',
    name: tr('Clockwork Lifts'),
    tagline: tr('Ride the lifts. They all keep time with the clock.'),
    start: { x: 0, y: 0 },
    goal: { x: 65, y: 0, w: 2, h: 3 },
    solids: [
      { x: -6, y: -3, w: 16, h: 3 },
      { x: 10, y: -8, w: 36, h: 3 },
      { x: 23, y: -6, w: 2, h: 7 },
      { x: 29, y: 4.5, w: 4, h: 0.5 },
      { x: 46, y: -3, w: 24, h: 3 },
      { x: 69, y: 0, w: 1, h: 8 },
      { x: -7, y: 0, w: 1, h: 8 },
    ],
    spikes: [{ x: 10, y: -5, w: 36, h: 0.5 }, { x: 58, y: 0, w: 1.5, h: 0.5 }],
    movers: [
      { box: { x: 11, y: -0.4, w: 3, h: 0.4 }, to: { x: 19, y: -0.4 } },
      { box: { x: 26, y: 1, w: 2.5, h: 0.4 }, to: { x: 26, y: 4.6 } },
      { box: { x: 34, y: 4.6, w: 3, h: 0.4 }, to: { x: 42, y: 1.6 } },
    ],
    checkpoints: [
      { x: 24, y: 1 },
      { x: 48, y: 0 },
    ],
    monsters: [
      { kind: 'eye', x: 29.5, y: 6.4, range: 3 },
      { kind: 'goblin', x: 50, y: 0, range: 7 },
    ],
    par: 40,
  },
  {
    id: 'frost-peak',
    name: tr('Frost Peak'),
    tagline: tr('Everything at once. Kick, stomp, or block your way to the top.'),
    start: { x: 0, y: 0 },
    goal: { x: 78, y: 0, w: 2, h: 3 },
    solids: [
      { x: -6, y: -3, w: 15, h: 3 },
      { x: 9, y: -3, w: 4, h: 4.5 },
      { x: 13, y: -6, w: 3.5, h: 2 },
      { x: 16.5, y: -3, w: 6.5, h: 5 },
      { x: 23, y: -6, w: 24, h: 3 },
      { x: 27.5, y: 6, w: 6, h: 0.6 },
      { x: 47, y: -3, w: 5, h: 11.4 },
      { x: 52, y: -3, w: 30, h: 3 },
      { x: 81, y: 0, w: 1, h: 8 },
      { x: -7, y: 0, w: 1, h: 8 },
    ],
    spikes: [
      { x: 13, y: -4, w: 3.5, h: 0.6 },
      { x: 23, y: -3, w: 24, h: 0.6 },
      { x: 62, y: 0, w: 1.5, h: 0.5 },
      { x: 68, y: 0, w: 1.5, h: 0.5 },
    ],
    movers: [
      { box: { x: 24, y: 2, w: 2.4, h: 0.4 }, to: { x: 24, y: 6.2 } },
      { box: { x: 35, y: 6.2, w: 2.6, h: 0.4 }, to: { x: 43, y: 6.2 } },
    ],
    checkpoints: [
      { x: 17.2, y: 2 },
      { x: 29, y: 6.6 },
      { x: 47.6, y: 8.4 },
      { x: 53.5, y: 0 },
    ],
    monsters: [
      { kind: 'skeleton', x: 19, y: 2, range: 3.5 },
      { kind: 'eye', x: 28, y: 8.9, range: 4.5 },
      { kind: 'mushroom', x: 49, y: 8.4, range: 2.5 },
      { kind: 'goblin', x: 56, y: 0, range: 5 },
      { kind: 'goblin', x: 70, y: 0, range: 6 },
      { kind: 'eye', x: 72, y: 2.2, range: 4 },
    ],
    // From the sliding lift, leap and grab the ladder on the peak wall instead of the 2.2 m jump
    // up to its top. It hangs over the icicle pit: hold on.
    climbables: [{ x: 46.2, y: 2.5, w: 0.8, h: 5.9 }],
    par: 60,
  },
]);

export const levelById = (id: string): LevelDef => LEVELS.find((l) => l.id === id) ?? LEVELS[0]!;
export const levelIndex = (id: string): number => Math.max(0, LEVELS.findIndex((l) => l.id === id));
