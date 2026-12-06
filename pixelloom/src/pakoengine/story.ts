import type { SeriesId } from './bible';

/**
 * The story layer above the episodes: what the whole series is about, the rules its world obeys,
 * how each character changes, and the threads (setups and payoffs) that tie 61 episodes together.
 *
 * Everything here is PROPOSED material written by PAKOENGINE (origin 'engine'). It never contradicts
 * CANON and never answers the open mysteries; it gives every episode something to plant or pay.
 */

export const SPINE = {
  premise:
    'A retired mercenary who takes things and calls it "holding them" froze himself on Christmas Eve, reaching for a machine he stole. Thawed, billed and drafted into a squad, he spends ten seasons giving back everything he ever held, and learning which things you keep by letting go.',
  question: 'Can a man who holds on to everything learn to let people stand beside him?',
  theme: 'What we owe the people who waited for us.',
  lie: 'If I hold it, it can\'t leave me.',
  truth: 'You keep people by letting them stand next to you, not behind you.',
  shape: [
    'Seasons 1–3 · Frozen: avoidance, the freeze, the bill.',
    'Seasons 4–6 · Returning: giving things back, sharing the front, caring for something that could hurt him.',
    'Seasons 7–9 · Reckoning: the cost of the glory days, the Knot, the anniversary.',
    'Season 10 · Kept: Christmas finished, the invoice kept on purpose, a new tarp.',
  ],
} as const;

/** How the world works. Writers (and the planner) never break these. */
export const WORLD_RULES: readonly { id: string; rule: string; shownIn: string }[] = [
  { id: 'stasis', rule: 'Stasis holds the body, not the mind. Frozen, PAKO still thinks, counts and bills.', shownIn: '2.1' },
  { id: 'half', rule: 'The machine runs half a second out of step: echoed footsteps, a warning in his own voice. Nobody knows which way the half-second runs.', shownIn: '1.2' },
  { id: 'knot', rule: 'The Knot ties time around the frozen blast. One thread loosens every December, and that is the hum.', shownIn: '8.6' },
  { id: 'invoice', rule: 'Nothing written on the invoice is ever collected. Owing something is how PAKO keeps it safe.', shownIn: '6.6' },
  { id: 'up', rule: 'Near PAKO, countdowns can be turned around. Whatever counts up can\'t reach zero.', shownIn: '6.5' },
  { id: 'shield', rule: 'The Stasis Shield stops what touches its edge. It protects; it never attacks.', shownIn: '3.4' },
];

/** The rules for writing PAKO so it reads like a story, not filler. Shown in the Bible tab. */
export const WRITING_RULES: readonly string[] = [
  'Open on an image or a line, never a title card. The first two seconds make a promise.',
  'One concrete object per scene: a mug, a mitten, a ledger. Objects carry the feeling.',
  'PAKO undersells. He never explains a joke and never names an emotion; we see it in what he does.',
  'No narrator and no moral. Episodes end on an image or a line, never a lesson.',
  'Every episode plants or pays a thread. Callbacks reward people who watched before.',
  'Every episode asks one question and answers it, except the open mysteries, which only get deeper.',
  'Captions add, never summarise. Post copy is one line from the episode and one honest ask.',
];

export interface Arc {
  who: string;
  start: string;
  end: string;
  stages: readonly { seasons: string; beat: string }[];
}

export const ARCS: readonly Arc[] = [
  {
    who: 'PAKO',
    start: 'Holds everything, trusts nobody beside him.',
    end: 'Keeps the bill on purpose and steps in front of what comes next, with friends beside him.',
    stages: [
      { seasons: '1–3', beat: 'Avoids the tarp, ignores a warning, freezes reaching, wakes up and bills the world.' },
      { seasons: '4–6', beat: 'Returns what he held, shares the front, looks after the last second instead of holding it.' },
      { seasons: '7–9', beat: 'Owns what glory cost, refuses to collapse the Knot, and on the anniversary does not reach.' },
      { seasons: '10', beat: 'Lets the people who waited sit at his table, and keeps the invoice as a list of who he owes.' },
    ],
  },
  {
    who: 'CHAGY',
    start: 'The inventor whose machine he stole; a debtor on his invoice.',
    end: 'The friend at front-right.',
    stages: [
      { seasons: '3', beat: 'Thaws him and finds out the debt runs both ways.' },
      { seasons: '5', beat: 'Draws a small CHAGY beside his name, then leads the squad out of danger.' },
      { seasons: '8', beat: 'Freezes mid-reach in the Knot, is saved, and admits why the machine exists: to give people half a second more to catch what they drop.' },
      { seasons: '10', beat: 'Tries to pay the invoice and is refused; pays one line anyway.' },
    ],
  },
  {
    who: 'Pip',
    start: 'The neighbour\'s child who asks if he is a superhero.',
    end: 'The one who noticed he was gone, and takes his hand when he lowers it.',
    stages: [
      { seasons: '1', beat: 'Gets a pinky promise for Christmas Eve.' },
      { seasons: '3', beat: 'Hands him a crayon receipt: ONE PROMISE. OWED.' },
      { seasons: '5–6', beat: 'Stands in front of him with cardboard; teaches ONE to count up.' },
      { seasons: '9', beat: 'Takes his hand at 11:59 PM.' },
    ],
  },
  {
    who: 'ONE',
    start: 'The last second of a countdown, stuck at 1.',
    end: 'A counter of days everyone has been okay.',
    stages: [
      { seasons: '6', beat: 'Follows him home, slips toward zero, is hidden on the invoice.' },
      { seasons: '9–10', beat: 'Flickers to 0.5 at the switch, then ticks up for the first time and keeps going.' },
    ],
  },
  {
    who: 'MARU',
    start: 'A patient voice that wants the Knot collapsed.',
    end: 'A radio in a chair at Mama Crust\'s table.',
    stages: [
      { seasons: '4–6', beat: 'Asks for the machine, then for the last second. Hears no.' },
      { seasons: '8', beat: 'Waits beside him in the snow; agrees to one thread a year.' },
      { seasons: '10', beat: 'Asks, quietly, if there is room.' },
    ],
  },
  {
    who: 'Old Brass',
    start: 'The man PAKO left waiting in the rain.',
    end: 'The first person to eat on PAKO\'s paid-forward tab.',
    stages: [{ seasons: '7', beat: 'Hands him a boot instead of a bill, then the torn contract.' }],
  },
];

export type ThreadRole = 'plant' | 'echo' | 'payoff';

export interface Thread {
  id: string;
  name: string;
  /** payoff threads close; mystery threads only ever deepen. */
  kind: 'payoff' | 'mystery';
  beats: readonly { ep: string; role: ThreadRole; note: string }[];
}

export const THREADS: readonly Thread[] = [
  {
    id: 'tarp', name: 'The tarp moves', kind: 'payoff',
    beats: [
      { ep: '1.1', role: 'plant', note: 'The tarp moves behind him.' },
      { ep: '1.2', role: 'echo', note: 'A second tarp. It hums through both.' },
      { ep: '1.6', role: 'echo', note: 'He pulls both tarps off.' },
      { ep: '9.3', role: 'echo', note: 'It moves again. A third tarp; he sits beside it.' },
      { ep: '10.6', role: 'payoff', note: 'A new tarp moves, and this time he steps toward it.' },
    ],
  },
  {
    id: 'reach', name: 'Still reaching', kind: 'payoff',
    beats: [
      { ep: '1.6', role: 'plant', note: 'He reaches for the switch anyway.' },
      { ep: '1.7', role: 'echo', note: 'Frozen, still reaching.' },
      { ep: '3.1', role: 'echo', note: 'Thawed, still reaching for a switch that isn\'t there.' },
      { ep: '9.5', role: 'echo', note: 'His hand rises again at 11:58 PM.' },
      { ep: '9.6', role: 'payoff', note: 'He lowers his hand.' },
    ],
  },
  {
    id: 'garage_line', name: '"I only wanted to see what was in the garage"', kind: 'payoff',
    beats: [
      { ep: '1.7', role: 'plant', note: 'The canon line, frozen.' },
      { ep: '9.6', role: 'payoff', note: 'He says it again, looks at everyone, and adds: "Now I know."' },
    ],
  },
  {
    id: 'item_one', name: 'Item one: One Christmas', kind: 'payoff',
    beats: [
      { ep: '2.1', role: 'plant', note: 'Written in frost inside the bubble.' },
      { ep: '3.2', role: 'echo', note: 'The first line of the real invoice.' },
      { ep: '4.6', role: 'echo', note: 'An invoice to himself: everything I held.' },
      { ep: '10.5', role: 'payoff', note: 'CHAGY tries to pay it. "It already happened. It was good."' },
    ],
  },
  {
    id: 'promise', name: 'Pip\'s pinky promise', kind: 'payoff',
    beats: [
      { ep: '1.5', role: 'plant', note: '"Christmas Eve. I\'ll be there."' },
      { ep: '1.6', role: 'echo', note: 'Pip\'s lights are about to go on as he reaches.' },
      { ep: '3.5', role: 'echo', note: '"You missed it." ONE PROMISE. OWED.' },
      { ep: '9.6', role: 'payoff', note: 'Christmas Eve, and he is there. Pip takes his hand.' },
    ],
  },
  {
    id: 'crate', name: 'The HOLDING crate', kind: 'payoff',
    beats: [
      { ep: '4.1', role: 'plant', note: 'Compass, rocket, doorbell, mitten. RETURN BY CHRISTMAS.' },
      { ep: '4.2', role: 'echo', note: 'The doorbell goes home.' },
      { ep: '4.6', role: 'echo', note: 'The rocket goes home.' },
      { ep: '7.3', role: 'echo', note: 'The torn contract goes in, on purpose.' },
      { ep: '10.1', role: 'payoff', note: 'He takes a note out of the crate and pins it to the wall: "Not holding. Keeping."' },
    ],
  },
  {
    id: 'beside', name: 'Beside him', kind: 'payoff',
    beats: [
      { ep: '5.1', role: 'plant', note: 'A tiny CHAGY drawn beside his name.' },
      { ep: '5.4', role: 'echo', note: 'Two shields, side by side.' },
      { ep: '5.6', role: 'payoff', note: 'Two at the front.' },
    ],
  },
  {
    id: 'one', name: 'The last second', kind: 'payoff',
    beats: [
      { ep: '1.7', role: 'plant', note: 'BIGBANG counts: three, two, one.' },
      { ep: '6.1', role: 'echo', note: 'The 1 follows him home.' },
      { ep: '6.5', role: 'echo', note: 'For one moment it shows a 2.' },
      { ep: '6.6', role: 'echo', note: 'Hidden on the invoice.' },
      { ep: '9.5', role: 'echo', note: 'It slips to 0.5 at the switch.' },
      { ep: '9.6', role: 'echo', note: 'It ticks up.' },
      { ep: '10.3', role: 'payoff', note: 'It counts the days everyone has been okay.' },
    ],
  },
  {
    id: 'hum', name: 'The December hum', kind: 'payoff',
    beats: [
      { ep: '1.2', role: 'plant', note: 'Louder every December.' },
      { ep: '4.5', role: 'echo', note: 'It hums while switched off.' },
      { ep: '8.1', role: 'echo', note: 'A loose thread over the frozen blast.' },
      { ep: '8.6', role: 'payoff', note: 'One thread a year. That is what the hum is.' },
    ],
  },
  {
    id: 'why', name: 'Why the machine exists', kind: 'payoff',
    beats: [
      { ep: '1.3', role: 'plant', note: 'The lab door says CHAGY. Early lab.' },
      { ep: '3.1', role: 'echo', note: '"The thing in my garage is yours."' },
      { ep: '6.3', role: 'echo', note: 'CHAGY knows exactly what ONE is.' },
      { ep: '8.5', role: 'payoff', note: '"I built it to give people half a second more. To catch what they drop."' },
    ],
  },
  {
    id: 'doorbell', name: 'The doorbell', kind: 'payoff',
    beats: [
      { ep: '4.1', role: 'plant', note: 'A doorbell with no door, in the crate.' },
      { ep: '4.2', role: 'payoff', note: 'Hung on the bare door. It rings by itself.' },
    ],
  },
  {
    id: 'half', name: 'Half a second late', kind: 'mystery',
    beats: [
      { ep: '1.2', role: 'plant', note: 'The hum stamps back, half a second late.' },
      { ep: '1.3', role: 'echo', note: 'The device repeats his footsteps.' },
      { ep: '2.2', role: 'echo', note: 'His younger self runs half a second ahead.' },
      { ep: '4.2', role: 'echo', note: 'Footsteps behind him on the Row.' },
      { ep: '5.5', role: 'echo', note: 'The footsteps catch up and walk beside him.' },
      { ep: '7.3', role: 'echo', note: 'Faded ink on the contract: half a second late.' },
      { ep: '8.4', role: 'echo', note: 'One of his voices stays, half a second late.' },
    ],
  },
  {
    id: 'voice', name: 'The voice that said "don\'t"', kind: 'mystery',
    beats: [
      { ep: '1.6', role: 'plant', note: 'His own voice: "Don\'t."' },
      { ep: '4.5', role: 'echo', note: 'Again, from the crate.' },
      { ep: '8.4', role: 'echo', note: 'Every voice in the Knot is his.' },
      { ep: '9.5', role: 'echo', note: 'Once more at 11:58 PM.' },
    ],
  },
  {
    id: 'plate', name: 'The plate by the window', kind: 'mystery',
    beats: [
      { ep: '2.4', role: 'plant', note: 'A child\'s plate by a dark window.' },
      { ep: '9.3', role: 'echo', note: 'A small voice in the hum: "Is he coming?"' },
      { ep: '10.4', role: 'echo', note: 'The window is lit. One bite out of the cookie.' },
    ],
  },
  {
    id: 'client', name: 'The client', kind: 'mystery',
    beats: [
      { ep: '1.3', role: 'plant', note: 'Retrieve one generator. No questions.' },
      { ep: '2.5', role: 'echo', note: '"The client still wants the generator."' },
      { ep: '7.3', role: 'echo', note: 'The client line, torn off.' },
      { ep: '7.5', role: 'echo', note: 'STOP ASKING.' },
    ],
  },
  {
    id: 'tab', name: 'Whoever paid the tab', kind: 'mystery',
    beats: [
      { ep: '1.4', role: 'plant', note: 'The tab is full.' },
      { ep: '4.3', role: 'echo', note: 'Paid every week he was gone. No name.' },
      { ep: '7.6', role: 'echo', note: 'Next week is already paid, in someone else\'s handwriting.' },
      { ep: '9.2', role: 'echo', note: 'TO: WHOEVER PAID MY TAB. The envelope is gone.' },
      { ep: '10.1', role: 'echo', note: 'SAVED YOU A SEAT. Same handwriting.' },
    ],
  },
];

/** Threads an episode touches, with the role it plays in each. */
export function threadsOf(epId: string): { thread: Thread; role: ThreadRole; note: string }[] {
  const out: { thread: Thread; role: ThreadRole; note: string }[] = [];
  for (const t of THREADS) for (const b of t.beats) if (b.ep === epId) out.push({ thread: t, role: b.role, note: b.note });
  return out;
}

/** Where a post sits on the path from stranger to fan, and what it is for. */
export type Funnel = 'discover' | 'invest' | 'believe' | 'belong';

export const FUNNEL: Readonly<Record<Funnel, { name: string; goal: string; measure: string }>> = {
  discover: { name: 'Discover', goal: 'Stop the scroll and show who PAKO is in one beat.', measure: '3-second hold, shares' },
  invest: { name: 'Invest', goal: 'Make them need the next part: a question, a cliffhanger, a part number.', measure: 'Completion, follows per 1,000 views' },
  believe: { name: 'Believe', goal: 'Reward attention: clues, callbacks, rules of the world that hold up.', measure: 'Rewatches, saves, comment length' },
  belong: { name: 'Belong', goal: 'Give fans something to do together: a ritual, a theory, a vote.', measure: 'Comments, returning viewers' },
};

export const FUNNEL_OF: Readonly<Record<SeriesId, Funnel>> = {
  story: 'invest',
  trailer: 'invest',
  invoice: 'discover',
  rates_it: 'discover',
  frozen_frame: 'discover',
  shield_moments: 'discover',
  garage_files: 'believe',
  ask_merc: 'believe',
  quiz: 'belong',
  countdown: 'belong',
};
