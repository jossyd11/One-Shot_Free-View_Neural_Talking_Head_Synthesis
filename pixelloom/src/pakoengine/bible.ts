/**
 * The PAKOENGINE Story Bible as data: canon core, PAKO, voice, rules, acts, mysteries, places, cast,
 * running gags, seasons, endless series, growth plan and guardrails.
 *
 * Every item carries a canon level and an origin:
 *  - CANON may be stated as fact. PROPOSED may be used only once the owner approves it, and is never
 *    presented as gameplay. SKIT is comedy that must not change CANON or PROPOSED events.
 *  - origin 'owner' comes from the owner's Story Bible; 'engine' is new material written by
 *    PAKOENGINE to extend the storyline. Engine material is always PROPOSED or SKIT. Engine
 *    PROPOSED material (episodes, seasons, new cast) needs the owner's approval before it is used.
 *    Engine SKITs are usable by default, because a skit can't change events; the owner can reject
 *    any of them (see approvalOf in planner.ts).
 */

export type Canon = 'CANON' | 'PROPOSED' | 'SKIT';
export type Origin = 'owner' | 'engine';
export type Tone = 'dry_comedy' | 'mystery' | 'action' | 'heartfelt';
export type SeriesId =
  | 'story'
  | 'trailer'
  | 'invoice'
  | 'rates_it'
  | 'garage_files'
  | 'frozen_frame'
  | 'ask_merc'
  | 'shield_moments'
  | 'countdown'
  | 'quiz';
export type SetId = 'garage' | 'yawa' | 'slice' | 'lab' | 'row' | 'christmas' | 'bubble' | 'sky' | 'knot';
export type Pose = 'idle' | 'reach' | 'shield' | 'walk' | 'win' | 'dance' | 'hurt' | 'turn';
export type PropId = 'tarp' | 'bubble' | 'receipt' | 'pizza' | 'window' | 'countdown' | 'tree' | 'crate' | 'radio' | 'shield' | 'one';
export type Speaker = 'PAKO' | 'CHAGY' | 'MAMA CRUST' | 'DISPATCHER' | 'PIP' | 'SQUIRREL' | 'MARU' | 'BIGBANG' | 'THE HUM' | 'ONE' | 'OLD BRASS';

export const TONES: readonly Tone[] = ['dry_comedy', 'mystery', 'action', 'heartfelt'];
export const TONE_LABEL: Record<Tone, string> = {
  dry_comedy: 'Dry comedy',
  mystery: 'Mystery',
  action: 'Action',
  heartfelt: 'Heartfelt',
};

/** One moment of a script: what we see, what is said, and what is written on screen. */
export interface Beat {
  visual: string;
  line?: { who: Speaker; text: string };
  onScreen?: string;
  set?: SetId;
  pose?: Pose;
  props?: readonly PropId[];
}

export interface Episode {
  id: string;
  season: number;
  title: string;
  canon: Canon;
  origin: Origin;
  /** True when the beats were drafted by PAKOENGINE around the owner's title (needs approval too). */
  draftedBeats: boolean;
  tone: Tone;
  set: SetId;
  hook: Beat;
  setup: Beat;
  complication: Beat;
  turn: Beat;
  choice: Beat;
  ending: Beat;
  /** The episode's one absurd invoice line (running gag), if it has one. */
  invoice?: string;
  /** Lore facts the episode shows. */
  facts: readonly string[];
  /** The open mystery it touches (and never resolves). */
  mystery?: string;
}

export interface Season {
  n: number;
  title: string;
  logline: string;
  origin: Origin;
  /** One line for key art, trailers and the season card. */
  tagline: string;
  /** What the season is really about. */
  theme: string;
  /** Where PAKO starts and where he ends up. */
  arc: string;
  /** The question the season makes the audience ask (answered by the finale, unless it is an open mystery). */
  question: string;
  /** The season's home set and its main vibe. */
  set: SetId;
  tone: Tone;
}

export interface Fact {
  id: string;
  text: string;
  canon: Canon;
  origin: Origin;
  /** A quiz question about the fact (PAKO Quiz series). */
  quiz?: { q: string; a: string; wrong: readonly [string, string] };
}

export interface Mystery {
  id: string;
  question: string;
  origin: Origin;
}

/** A row of a Bible section (traits, places, cast, rules...). */
export interface Entry {
  id: string;
  name: string;
  text: string;
  canon: Canon;
  origin: Origin;
}

const beat = (visual: string, who?: Speaker, text?: string, extra: Partial<Beat> = {}): Beat =>
  who && text ? { visual, line: { who, text }, ...extra } : { visual, ...extra };

// ---- Canon core ------------------------------------------------------------------------------

export const CANON_CORE: readonly string[] = [
  'PAKO is an ex-mercenary from the Pizzarophuges universe.',
  "On Christmas Eve he checked his garage and switched on a machine stolen from CHAGY's early lab.",
  'BIGBANG came to delete the anomaly. A failsafe froze the blast with PAKO inside, still reaching for the switch.',
  'CHAGY thaws him. PAKO joins the squad with a Stasis Shield.',
];

export const PLAYABLE_TODAY: readonly string[] = ['The thaw', 'Joining the squad', 'The Stasis Shield'];
export const STORY_ONLY: readonly string[] = ['The BIGBANG fight'];

export const TRAITS: readonly Entry[] = [
  { id: 'trait.past', name: 'Past', text: 'Ex-mercenary with "glory days".', canon: 'CANON', origin: 'owner' },
  { id: 'trait.role', name: 'Role', text: 'Tank: front-left, shields the squad, fights at range.', canon: 'CANON', origin: 'owner' },
  { id: 'trait.colours', name: 'Colours', text: 'Emerald-gold with red accents.', canon: 'CANON', origin: 'owner' },
  { id: 'trait.want', name: 'Want', text: 'Get home and finish Christmas.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'trait.need', name: 'Need', text: 'Own what his glory days cost.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'trait.flaw', name: 'Flaw', text: 'Takes things and calls it "holding them".', canon: 'PROPOSED', origin: 'owner' },
  { id: 'trait.virtue', name: 'Virtue', text: 'Steps in front of anyone smaller than the blast.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'trait.fear', name: 'Fear', text: 'Nobody noticed he was gone.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'trait.habit', name: 'Habit', text: 'A running invoice of what CHAGY owes him.', canon: 'PROPOSED', origin: 'owner' },
];

export const VOICE_LINES: readonly Entry[] = [
  { id: 'voice.garage', name: 'Canon line', text: '...I only wanted to see what was in the garage.', canon: 'CANON', origin: 'owner' },
  { id: 'voice.long', name: 'Canon line', text: 'Long enough to find out the thing in my garage is yours.', canon: 'CANON', origin: 'owner' },
  { id: 'voice.owe', name: 'Canon line', text: 'You owe me a very expensive Christmas.', canon: 'CANON', origin: 'owner' },
  { id: 'voice.retired', name: 'Proposed line', text: 'I retired. The universe did not read the memo.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'voice.behind', name: 'Proposed line', text: "Get behind me. That part's free.", canon: 'PROPOSED', origin: 'owner' },
  { id: 'voice.bill', name: 'Proposed line', text: 'Adding it to the bill.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'voice.looking', name: 'New line', text: "This one I'm not holding. I'm looking after it.", canon: 'PROPOSED', origin: 'engine' },
  { id: 'voice.up', name: 'New line', text: 'We count up in this house.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'voice.notyou', name: 'New line', text: 'Not you. I know what this is like. Not you.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'voice.keep', name: 'New line', text: 'Some bills you keep.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'voice.owe', name: 'New line', text: 'So I remember who I owe.', canon: 'PROPOSED', origin: 'engine' },
];

export const VOICE_NOTES: readonly string[] = [
  'Dry, short sentences. He undersells everything, especially danger.',
  'Jokes land on PAKO, the situation or the bill. Never on someone smaller.',
  'When he is sincere he drops the joke and says one plain sentence.',
];

export const RULES: readonly string[] = [
  'Use the approved PAKO model. Never redesign him.',
  'Never cruel, no punching down.',
  'No graphic violence and no glorified mercenary work.',
  'PROPOSED material is never presented as gameplay.',
  'Open mysteries stay open.',
];

export const ACTS: readonly Entry[] = [
  { id: 'act.1', name: '1 · Glory Days', text: 'His last contract: a lab retrieval of a "generator". The device repeated his footstep half a second later. He kept it.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'act.2', name: '2 · Quiet Years', text: 'The garage, the slice shop, and a hum that gets louder every December.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'act.3', name: '3 · Sky Cracked', text: 'He switches the machine on and the blast freezes (CANON). The hum played his own voice saying "don\'t" (PROPOSED).', canon: 'CANON', origin: 'owner' },
  { id: 'act.4', name: '4 · Inside the Bubble', text: "Fragments: a mad scientist, a laughing squirrel, a child's plate by an unlit window.", canon: 'PROPOSED', origin: 'owner' },
  { id: 'act.5', name: '5 · Expensive Christmas', text: 'The thaw (CANON). The invoice reads "One Christmas", and he realises he owes CHAGY too (PROPOSED).', canon: 'CANON', origin: 'owner' },
  { id: 'act.6', name: '6 · Return to Sender', text: 'He stays. The invoice stays unpaid.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'act.7', name: '7 · Lost & Found', text: 'He starts returning what he "held", one object at a time, and finds out someone kept his life paid while he was frozen.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'act.8', name: '8 · Front-Left', text: 'Squad life. The tank who fills every slot learns to let someone stand beside him, starting with a child holding cardboard.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'act.9', name: '9 · The Last Second', text: "BIGBANG's final second, frozen at 1, follows him home. If it ever reaches zero, the blast finishes. He hides it where nothing is ever collected: on the invoice.", canon: 'PROPOSED', origin: 'engine' },
  { id: 'act.10', name: '10 · Old Debts', text: 'Back on Mercenary Row he faces the people his glory days cost, itemises it, and starts paying it forward instead of back.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'act.11', name: '11 · The Knot', text: 'Time tied itself around the frozen blast. Inside, every December at once, and every one of his voices. He and MARU agree: one thread a year, and nobody gets frozen.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'act.12', name: '12 · Christmas Eve, Again', text: 'The anniversary. Everyone he ever owed is in the garage. The switch waits. This time he does not reach.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'act.13', name: '13 · Keep the Change', text: 'Christmas finally finished. A full table, a second that counts up, a lit window, and an invoice he refuses to let anyone pay. Then a new tarp moves.', canon: 'PROPOSED', origin: 'engine' },
];

export const MYSTERIES: readonly Mystery[] = [
  { id: 'hired', question: 'Who hired him?', origin: 'owner' },
  { id: 'plate', question: 'Whose plate is by the window?', origin: 'owner' },
  { id: 'voice', question: 'Was the warning voice from his past or his future?', origin: 'owner' },
  { id: 'tab', question: 'Who paid his tab while he was frozen?', origin: 'engine' },
  { id: 'maru', question: 'What is MARU waiting for?', origin: 'engine' },
  { id: 'beside', question: 'Who walks beside him, half a second late?', origin: 'engine' },
];

export const PLACES: readonly Entry[] = [
  { id: 'place.garage', name: 'The garage', text: 'Where the machine sat under a tarp, humming.', canon: 'CANON', origin: 'owner' },
  { id: 'place.yawa', name: 'Yawa Zone', text: 'The frozen zone around the failsafe blast.', canon: 'CANON', origin: 'owner' },
  { id: 'place.row', name: 'Mercenary Row', text: 'Canon name. No scene in the owner bible.', canon: 'CANON', origin: 'owner' },
  { id: 'place.slice', name: 'The slice shop', text: "Mama Crust's. Where his tab lives.", canon: 'PROPOSED', origin: 'owner' },
  { id: 'place.knot', name: 'The Knot', text: 'Where time tied itself around the frozen blast. Inside: every December at once, snow falling up, every one of his voices.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'place.bench', name: "Old Brass's bench", text: 'A cobbler\'s bench on Mercenary Row. Old soldiers bring their boots; the conversation is the real repair.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'place.row.scene', name: 'Mercenary Row (scene)', text: 'A dusk street of shuttered doors where nobody admits to knowing anyone. The Dispatcher\'s window is always freshly painted shut.', canon: 'PROPOSED', origin: 'engine' },
];

export const CAST: readonly Entry[] = [
  { id: 'cast.chagy', name: 'CHAGY', text: 'Debtor, then friend. The machine came from their early lab.', canon: 'CANON', origin: 'owner' },
  { id: 'cast.squirrel', name: 'Hedonistic Squirrel', text: 'Steals snacks.', canon: 'CANON', origin: 'owner' },
  { id: 'cast.bigbang', name: 'BIGBANG', text: 'The countdown.', canon: 'CANON', origin: 'owner' },
  { id: 'cast.maru', name: 'MARU', text: 'Wants the Knot collapsed.', canon: 'CANON', origin: 'owner' },
  { id: 'cast.mama', name: 'Mama Crust', text: 'Holds his tab.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'cast.dispatcher', name: 'Dispatcher', text: 'Knows the client.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'cast.pip', name: 'Pip', text: "The neighbour's child.", canon: 'PROPOSED', origin: 'owner' },
  { id: 'cast.one', name: 'ONE', text: "The last second of BIGBANG's countdown, frozen at 1. A small glowing number that ticks, follows PAKO home, and learns to count up. Speaks only in ticks.", canon: 'PROPOSED', origin: 'engine' },
  { id: 'cast.brass', name: 'Old Brass', text: 'A retired mercenary who fixes boots on Mercenary Row. Waited all night outside the lab on the last contract. Gruff, fair, keeps everything.', canon: 'PROPOSED', origin: 'engine' },
];

export const GAGS: readonly Entry[] = [
  { id: 'gag.invoice', name: 'The Invoice', text: 'One absurd line per episode.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'gag.reaching', name: 'Still Reaching', text: 'He freezes mid-reach.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'gag.retired', name: 'Retired', text: 'He keeps insisting he is retired.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'gag.christmas', name: "It's Still Christmas", text: 'For PAKO it is still Christmas Eve, whatever the calendar says.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'gag.behind', name: 'Behind Me', text: 'He shields anything, including a pizza box.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'gag.up', name: 'Counting Up', text: 'Anything that counts down near PAKO gets turned around. "We count up in this house."', canon: 'PROPOSED', origin: 'engine' },
  { id: 'gag.tick', name: 'Tick.', text: 'ONE answers everything with a single tick.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'gag.holding', name: 'Holding It', text: 'Everything he takes is "being held". He labels it.', canon: 'PROPOSED', origin: 'engine' },
];

// ---- Lore facts (what a fan can know) --------------------------------------------------------

export const FACTS: readonly Fact[] = [
  { id: 'merc', text: 'PAKO is an ex-mercenary from the Pizzarophuges universe.', canon: 'CANON', origin: 'owner', quiz: { q: 'Which universe is PAKO from?', a: 'Pizzarophuges', wrong: ['Yawa Zone', 'Mercenary Row'] } },
  { id: 'glory', text: 'He talks about his "glory days".', canon: 'CANON', origin: 'owner' },
  { id: 'garage', text: 'On Christmas Eve he checked his garage.', canon: 'CANON', origin: 'owner', quiz: { q: 'Where was PAKO on Christmas Eve?', a: 'His garage', wrong: ['The slice shop', "CHAGY's lab"] } },
  { id: 'machine', text: "The machine in his garage was stolen from CHAGY's early lab.", canon: 'CANON', origin: 'owner', quiz: { q: 'Whose lab did the machine come from?', a: "CHAGY's", wrong: ["MARU's", "BIGBANG's"] } },
  { id: 'switch', text: 'He switched the machine on.', canon: 'CANON', origin: 'owner' },
  { id: 'bigbang', text: 'BIGBANG came to delete the anomaly.', canon: 'CANON', origin: 'owner', quiz: { q: 'Who came to delete the anomaly?', a: 'BIGBANG', wrong: ['MARU', 'The Dispatcher'] } },
  { id: 'freeze', text: 'A failsafe froze the blast with PAKO inside, still reaching for the switch.', canon: 'CANON', origin: 'owner', quiz: { q: 'What was PAKO doing when he froze?', a: 'Reaching for the switch', wrong: ['Eating a slice', 'Running away'] } },
  { id: 'thaw', text: 'CHAGY thawed him.', canon: 'CANON', origin: 'owner', quiz: { q: 'Who thawed PAKO?', a: 'CHAGY', wrong: ['Pip', 'Mama Crust'] } },
  { id: 'squad', text: 'PAKO joined the squad.', canon: 'CANON', origin: 'owner' },
  { id: 'shield', text: 'PAKO fights with a Stasis Shield.', canon: 'CANON', origin: 'owner', quiz: { q: "What is PAKO's gear called?", a: 'The Stasis Shield', wrong: ['The Pizza Cutter', 'The Invoice Blade'] } },
  { id: 'tank', text: 'PAKO is the tank: front-left, shields the squad, fights at range.', canon: 'CANON', origin: 'owner', quiz: { q: "Where does PAKO stand in the squad?", a: 'Front-left', wrong: ['At the back', 'Wherever the snacks are'] } },
  { id: 'colours', text: 'His colours are emerald-gold with red accents.', canon: 'CANON', origin: 'owner', quiz: { q: "What are PAKO's colours?", a: 'Emerald-gold with red', wrong: ['Blue and silver', 'Black and white'] } },
  { id: 'yawa', text: 'The frozen blast sits in the Yawa Zone.', canon: 'CANON', origin: 'owner' },
  { id: 'squirrel', text: 'The Hedonistic Squirrel steals snacks.', canon: 'CANON', origin: 'owner', quiz: { q: 'What does the Hedonistic Squirrel steal?', a: 'Snacks', wrong: ['Shields', 'Invoices'] } },
  { id: 'chagy', text: 'CHAGY went from debtor to friend.', canon: 'CANON', origin: 'owner' },
  { id: 'maru', text: 'MARU wants the Knot collapsed.', canon: 'CANON', origin: 'owner' },
  { id: 'row', text: 'Mercenary Row is a real place in his world.', canon: 'CANON', origin: 'owner' },
  { id: 'want', text: 'He wants to get home and finish Christmas.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'need', text: 'He needs to own what his glory days cost.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'flaw', text: 'He takes things and calls it "holding them".', canon: 'PROPOSED', origin: 'owner', quiz: { q: 'What does PAKO call taking things?', a: 'Holding them', wrong: ['Borrowing', 'Saving them'] } },
  { id: 'virtue', text: 'He steps in front of anyone smaller than the blast.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'fear', text: 'He is afraid nobody noticed he was gone.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'habit', text: 'He keeps a running invoice of what CHAGY owes him.', canon: 'PROPOSED', origin: 'owner', quiz: { q: 'What does PAKO keep for CHAGY?', a: 'A running invoice', wrong: ['A diary', 'A spare key'] } },
  { id: 'generator', text: 'His last contract was a lab retrieval of a "generator".', canon: 'PROPOSED', origin: 'owner' },
  { id: 'echo', text: 'The device repeated his footsteps half a second later.', canon: 'PROPOSED', origin: 'owner', quiz: { q: 'How late did the device echo his footsteps?', a: 'Half a second', wrong: ['One hour', 'A whole year'] } },
  { id: 'kept', text: 'He kept the device instead of handing it over.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'hum', text: 'The machine hums a little louder every December.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'slice', text: "He has a tab at Mama Crust's slice shop.", canon: 'PROPOSED', origin: 'owner', quiz: { q: "Who holds PAKO's tab?", a: 'Mama Crust', wrong: ['CHAGY', 'The Dispatcher'] } },
  { id: 'dont', text: 'Before the switch, the hum played his own voice saying "don\'t".', canon: 'PROPOSED', origin: 'owner', quiz: { q: 'What did the hum say in his voice?', a: '"Don\'t."', wrong: ['"Run."', '"Merry Christmas."'] } },
  { id: 'fragments', text: "Inside the bubble he saw fragments: a mad scientist, a laughing squirrel, a child's plate.", canon: 'PROPOSED', origin: 'owner' },
  { id: 'invoice1', text: 'Invoice No. 1 starts with "One Christmas".', canon: 'PROPOSED', origin: 'owner', quiz: { q: 'What is item one on the invoice?', a: 'One Christmas', wrong: ['One garage', 'One snack'] } },
  { id: 'owes', text: 'He realised he owes CHAGY too.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'stays', text: 'He stays with the squad. The invoice stays unpaid.', canon: 'PROPOSED', origin: 'owner' },
  { id: 'pip', text: 'Pip, the neighbour\'s child, made him promise to be there on Christmas Eve.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'holding', text: 'He keeps a crate labelled HOLDING, every item tagged RETURN BY CHRISTMAS.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'tab', text: 'Someone paid his tab every week he was frozen.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'treaty', text: 'He signed a snack treaty with the Hedonistic Squirrel.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'unsigned', text: 'He wrote himself an invoice and left it unsigned.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'pip_shield', text: 'Pip made a cardboard shield and stood in front of PAKO.', canon: 'PROPOSED', origin: 'engine', quiz: { q: 'What is Pip\'s shield made of?', a: 'Cardboard', wrong: ['Ice', 'Pizza boxes'] } },
  { id: 'beside', text: 'PAKO learned to let someone stand beside him at the front.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'one', text: "ONE is the last second of BIGBANG's countdown, frozen at 1.", canon: 'PROPOSED', origin: 'engine', quiz: { q: 'What number is ONE stuck on?', a: '1', wrong: ['0', '24'] } },
  { id: 'one_up', text: 'Pip taught ONE to count up instead of down.', canon: 'PROPOSED', origin: 'engine', quiz: { q: 'Who taught ONE to count up?', a: 'Pip', wrong: ['CHAGY', 'MARU'] } },
  { id: 'one_owed', text: 'PAKO hid ONE on the invoice: "1 second, owed". Nothing on the bill is ever collected.', canon: 'PROPOSED', origin: 'engine', quiz: { q: 'Where did PAKO hide the last second?', a: 'On the invoice', wrong: ['In the fridge', 'Under the tarp'] } },
  { id: 'brass', text: 'Old Brass waited all night outside the lab on the last contract.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'torn', text: 'The client line on the last contract was torn off.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'glory_bill', text: 'PAKO wrote an invoice of what his glory days cost other people.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'dispatcher_note', text: 'The Dispatcher passed him a note: STOP ASKING. He wrote back: NO.', canon: 'PROPOSED', origin: 'engine', quiz: { q: 'What did the Dispatcher\'s note say?', a: 'STOP ASKING', wrong: ['COME BACK', 'PAID'] } },
  { id: 'paid_forward', text: 'Anyone from Mercenary Row can eat on PAKO\'s tab.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'knot', text: 'The Knot is where time tied itself around the frozen blast.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'maru_waits', text: 'MARU is waiting for something stuck inside the Knot.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'knot_thread', text: 'PAKO and MARU agreed: one thread of the Knot loosens every December. That is the hum.', canon: 'PROPOSED', origin: 'engine', quiz: { q: 'What makes the hum every December?', a: 'A thread of the Knot loosening', wrong: ['The fridge', 'The squirrel'] } },
  { id: 'chagy_why', text: 'CHAGY built the machine to give people half a second more to catch what they drop.', canon: 'PROPOSED', origin: 'engine', quiz: { q: 'Why did CHAGY build the machine?', a: 'To give people half a second more', wrong: ['To stop Christmas', 'To trap BIGBANG'] } },
  { id: 'invitations', text: 'He invited everyone he ever owed to his garage for Christmas Eve.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'no_reach', text: 'On the anniversary, he did not reach for the switch.', canon: 'PROPOSED', origin: 'engine', quiz: { q: 'What did PAKO do at 11:58 PM on the anniversary?', a: 'He lowered his hand', wrong: ['He flipped the switch', 'He left town'] } },
  { id: 'seat_note', text: 'His tab-payer left a note: SAVED YOU A SEAT.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'full_table', text: "Mama Crust's table was full for the first time, MARU's radio included.", canon: 'PROPOSED', origin: 'engine' },
  { id: 'okay_count', text: "ONE now counts the days everyone has been okay.", canon: 'PROPOSED', origin: 'engine', quiz: { q: 'What does ONE count now?', a: "Days everyone's been okay", wrong: ['Days to Christmas', 'Snacks stolen'] } },
  { id: 'lit_window', text: 'The window from the bubble was finally lit, and the cookie on the sill had one bite out of it.', canon: 'PROPOSED', origin: 'engine' },
  { id: 'kept_bill', text: 'He refuses to let anyone pay item one. The invoice is how he remembers who he owes.', canon: 'PROPOSED', origin: 'engine' },
];

// ---- Seasons and episodes ---------------------------------------------------------------------

export const SEASONS: readonly Season[] = [
  { n: 1, title: "What's in the Garage", logline: 'A retired mercenary ignores the humming thing under his tarp, until Christmas Eve.', origin: 'owner', tagline: 'Some things you should leave under the tarp.', theme: 'Avoidance', arc: 'From "not my problem" to reaching for the switch.', question: 'What is under the tarp?', set: 'garage', tone: 'mystery' },
  { n: 2, title: 'Still Reaching', logline: 'Frozen mid-reach, PAKO can only think, and the bubble keeps showing him things.', origin: 'owner', tagline: 'He can\'t move. He can still remember.', theme: 'Memory', arc: 'From counting days to asking for help.', question: 'Will anyone come for him?', set: 'bubble', tone: 'mystery' },
  { n: 3, title: 'Expensive Christmas', logline: 'Thawed, billed and drafted: PAKO joins the squad and finds out who owes whom.', origin: 'owner', tagline: 'Thawed. Billed. Drafted.', theme: 'Debt', arc: 'From sending the bill to staying.', question: 'Who owes whom?', set: 'yawa', tone: 'dry_comedy' },
  { n: 4, title: 'Lost & Found', logline: 'PAKO starts returning everything he ever "held", and finds someone kept his life paid while he was gone.', origin: 'engine', tagline: 'Everything he held is going home.', theme: 'Letting go', arc: 'From "I\'m holding them" to returning the last thing in the crate.', question: 'Who paid his tab while he was frozen?', set: 'garage', tone: 'dry_comedy' },
  { n: 5, title: 'Front-Left', logline: 'The tank who fills every slot on the chart learns, one drill at a time, to let somebody stand beside him.', origin: 'engine', tagline: 'Nobody stands beside the tank. Until someone does.', theme: 'Trust', arc: 'From "PAKO ×6" on the chart to two at the front.', question: 'Will he ever let anyone stand beside him?', set: 'yawa', tone: 'action' },
  { n: 6, title: 'The Last Second', logline: "The final second of BIGBANG's countdown, stuck at 1, follows PAKO home. If it ever reaches zero, the blast finishes.", origin: 'engine', tagline: "Something never reached zero.", theme: 'Care', arc: 'From "don\'t follow me" to hiding ONE where nothing is ever collected.', question: 'What happens if ONE reaches zero?', set: 'garage', tone: 'mystery' },
  { n: 7, title: 'Old Debts', logline: 'Back on Mercenary Row, PAKO meets the people his glory days cost, and learns you cannot pay the past back, only forward.', origin: 'engine', tagline: 'Glory sends invoices too.', theme: 'Accountability', arc: 'From "put it on my tab" to paying everyone else\'s.', question: 'Can he pay back what glory took?', set: 'row', tone: 'heartfelt' },
  { n: 8, title: 'The Knot', logline: 'Time tied itself around the frozen blast. PAKO walks inside, hears every one of his voices, and makes a deal with MARU.', origin: 'engine', tagline: 'Time tied itself around him.', theme: 'Patience', arc: 'From "I\'ve pulled enough switches" to one thread a year.', question: 'What is inside the Knot?', set: 'knot', tone: 'mystery' },
  { n: 9, title: 'Christmas Eve, Again', logline: 'The anniversary. Everyone he ever owed is in the garage, the machine is awake, and the switch is waiting.', origin: 'engine', tagline: 'Same garage. Same switch. Different PAKO.', theme: 'Choice', arc: 'From twelve days of "no switches" to the hand that does not reach.', question: 'Will he reach for the switch again?', set: 'garage', tone: 'heartfelt' },
  { n: 10, title: 'Keep the Change', logline: 'Christmas, finally finished. A full table, a second that counts up, a lit window, and an invoice he will not let anyone pay.', origin: 'engine', tagline: 'Some bills you keep.', theme: 'Belonging', arc: 'From a seat saved for him to stepping in front of whatever comes next.', question: 'What is under the new tarp?', set: 'christmas', tone: 'heartfelt' },
];

type EpisodeInput = Omit<Episode, 'season' | 'origin' | 'draftedBeats'> & { origin?: Origin; draftedBeats?: boolean };

const ep = (e: EpisodeInput): Episode => ({
  ...e,
  season: Number(e.id.split('.')[0]),
  origin: e.origin ?? 'owner',
  draftedBeats: e.draftedBeats ?? true,
});

export const EPISODES: readonly Episode[] = [
  // ---- Season 1: What's in the Garage --------------------------------------------------------
  ep({
    id: '1.1', title: 'Retired', canon: 'PROPOSED', tone: 'dry_comedy', set: 'garage', facts: ['merc', 'garage', 'hum'],
    hook: beat('PAKO in the garage doorway, mug in hand, not looking at the tarp.', 'PAKO', "I don't do jobs anymore.", { pose: 'idle', props: ['tarp'] }),
    setup: beat('Morning routine: sweep, coffee, ignore the tarp in the corner.', 'PAKO', 'I retired. The universe did not read the memo.', { onScreen: 'The garage. December.', props: ['tarp'] }),
    complication: beat('Under the tarp, something hums. Once.', 'PAKO', "...That's the fridge.", { props: ['tarp'], pose: 'turn' }),
    turn: beat('He turns slowly. The hum answers, louder.', undefined, undefined, { onScreen: "It's not the fridge.", props: ['tarp'], pose: 'turn' }),
    choice: beat('He reaches for the tarp, stops, and walks away.', 'PAKO', 'Not my problem. Not anymore.', { pose: 'walk', props: ['tarp'] }),
    ending: beat('Behind him, the tarp moves.', undefined, undefined, { onScreen: 'The tarp moves.', props: ['tarp'] }),
    invoice: 'Coffee, gone cold, due to suspicious humming.',
    draftedBeats: true,
  }),
  ep({
    id: '1.2', title: 'The Hum', canon: 'PROPOSED', tone: 'mystery', set: 'garage', facts: ['hum', 'echo'], mystery: 'voice',
    hook: beat('Close on the tarp, breathing with the hum.', 'PAKO', 'Every December. A little louder.', { props: ['tarp'] }),
    setup: beat('A calendar on the wall: one red mark every December, year after year.', 'PAKO', "I counted. I wish I hadn't.", { onScreen: 'Year 7', props: ['tarp'] }),
    complication: beat('He stamps his foot. Half a second later, the hum stamps back.', 'PAKO', '...Funny.', { pose: 'turn', props: ['tarp'] }),
    turn: beat('He stamps twice. Two stamps come back, half a second late.', undefined, undefined, { onScreen: 'Half a second late.', props: ['tarp'] }),
    choice: beat('He throws a second tarp over the first.', 'PAKO', 'Two tarps. Problem solved.', { props: ['tarp'] }),
    ending: beat('The hum comes through both tarps, louder.', undefined, undefined, { onScreen: 'It hums louder.', props: ['tarp'] }),
    invoice: 'One extra tarp. Industrial.',
  }),
  ep({
    id: '1.3', title: 'Last Contract', canon: 'PROPOSED', tone: 'mystery', set: 'lab', facts: ['glory', 'generator', 'echo', 'kept', 'machine'], mystery: 'hired',
    hook: beat('Flashback. A dark lab, years ago. A younger PAKO in the doorway.', 'PAKO', "Glory days. Somebody else's idea of glory.", { onScreen: 'Years ago' }),
    setup: beat('A note from the Dispatcher: retrieve one "generator". No questions.', undefined, undefined, { onScreen: 'Last contract.', props: ['radio'] }),
    complication: beat('He steps closer. The device repeats his footstep, half a second later.', 'PAKO', "That's not an echo.", { pose: 'turn' }),
    turn: beat('The device hums at him like it knows his name.', undefined, undefined, { onScreen: 'It knows him.', props: ['crate'] }),
    choice: beat('He was supposed to hand it over. He keeps it.', 'PAKO', "I'm not stealing it. I'm holding it.", { pose: 'walk', props: ['crate'] }),
    ending: beat("On the lab door, a name plate: CHAGY. Early lab. Nobody ever said who hired him.", undefined, undefined, { onScreen: 'Who hired him?' }),
    invoice: 'Night shift. Uncredited.',
  }),
  ep({
    id: '1.4', title: 'Unpaid Tab', canon: 'PROPOSED', tone: 'dry_comedy', set: 'slice', facts: ['slice', 'habit'],
    hook: beat('The slice shop at closing time. One customer left.', 'MAMA CRUST', 'Your tab is longer than my menu.', { props: ['pizza'] }),
    setup: beat('PAKO at the counter, sliding a coin that is not enough.', 'PAKO', 'Put it on the tab.', { props: ['pizza'] }),
    complication: beat('Mama Crust taps a ledger the size of a door.', 'MAMA CRUST', 'The tab is full, PAKO.', { props: ['pizza', 'receipt'] }),
    turn: beat('He pulls out his own notebook: the invoice.', 'PAKO', "Then we'll trade invoices.", { props: ['receipt'] }),
    choice: beat("He pays the only way he can: he fixes her flickering sign.", 'PAKO', 'Consider it paid. Partly.', { props: ['pizza'] }),
    ending: beat('The sign flickers back on, and hums in time with his garage.', undefined, undefined, { onScreen: 'The hum followed him.' }),
    invoice: 'Ladder rental. Self-supplied.',
  }),
  ep({
    id: '1.5', title: "Pip's Promise", canon: 'PROPOSED', tone: 'heartfelt', set: 'christmas', facts: ['pip', 'want'],
    hook: beat("The neighbour's child, Pip, stares up at him over the fence.", 'PIP', 'Are you a superhero?', { props: ['tree'] }),
    setup: beat('PAKO keeps shovelling snow.', 'PAKO', 'Retired.', { props: ['tree'] }),
    complication: beat('Pip wants him at the Christmas Eve lights. He does not do promises.', 'PAKO', "Promises are contracts, but sadder.", { props: ['tree'] }),
    turn: beat('Pip holds out a pinky and waits.', undefined, undefined, { onScreen: 'Pinky promise.', props: ['tree'] }),
    choice: beat('He takes it.', 'PAKO', "...Christmas Eve. I'll be there.", { props: ['tree'] }),
    ending: beat("Back home, the garage hums the tune of Pip's carol.", undefined, undefined, { onScreen: 'Christmas Eve.', set: 'garage', props: ['tarp'] }),
    invoice: 'One pinky. Non-transferable.',
  }),
  ep({
    id: '1.6', title: "Don't", canon: 'PROPOSED', tone: 'mystery', set: 'garage', facts: ['dont', 'want'], mystery: 'voice',
    hook: beat('Christmas Eve, two minutes to midnight. PAKO pulls off both tarps.', 'PAKO', 'Just a quick look.', { onScreen: '11:58 PM', props: ['tarp'] }),
    setup: beat('The machine glows. One switch.', undefined, undefined, { onScreen: 'One switch.', props: ['tarp'] }),
    complication: beat('The hum speaks, in his own voice.', 'THE HUM', "Don't.", { props: ['tarp'] }),
    turn: beat('He freezes. That was him. That was his voice.', undefined, undefined, { onScreen: 'His own voice.', pose: 'turn', props: ['tarp'] }),
    choice: beat("Through the window, Pip's lights are about to go on. He reaches anyway.", 'PAKO', "I'll be quick.", { pose: 'reach', props: ['tarp', 'window'] }),
    ending: beat('Click.', undefined, undefined, { onScreen: 'Click.', pose: 'reach', props: ['tarp'] }),
    invoice: 'One warning. Ignored. Mine.',
  }),
  ep({
    id: '1.7', title: 'Zero', canon: 'CANON', tone: 'action', set: 'sky', facts: ['switch', 'bigbang', 'freeze', 'yawa'],
    hook: beat('The machine wakes. The sky over the garage cracks open.', undefined, undefined, { onScreen: 'The sky cracked.', props: ['countdown'] }),
    setup: beat('BIGBANG arrives to delete the anomaly. A countdown fills the sky.', 'BIGBANG', 'Three. Two.', { props: ['countdown'] }),
    complication: beat('The countdown reaches zero. The blast begins.', 'BIGBANG', 'One.', { props: ['countdown'], pose: 'hurt' }),
    turn: beat('A failsafe fires. Everything stops: the blast, the snow, the light.', undefined, undefined, { onScreen: 'Failsafe.', props: ['bubble'], pose: 'reach' }),
    choice: beat('Inside the frozen blast, PAKO, still reaching for the switch.', 'PAKO', '...I only wanted to see what was in the garage.', { pose: 'reach', props: ['bubble'] }),
    ending: beat('Snow keeps falling outside the bubble. Inside, nothing moves.', undefined, undefined, { onScreen: 'Still reaching.', set: 'yawa', pose: 'reach', props: ['bubble'] }),
    draftedBeats: true,
  }),

  // ---- Season 2: Still Reaching --------------------------------------------------------------
  ep({
    id: '2.1', title: 'Day One of No Days', canon: 'PROPOSED', tone: 'dry_comedy', set: 'bubble', facts: ['freeze', 'habit'],
    hook: beat('Inside the bubble. PAKO, mid-reach, eyes the only thing he can move.', 'PAKO', 'Day one. Or day nothing. Hard to tell in here.', { pose: 'reach', props: ['bubble'] }),
    setup: beat('Frost on everything. His thoughts are the only thing still running.', 'PAKO', "Arm's asleep. Whole body's asleep. Brain's on overtime.", { pose: 'reach', props: ['bubble'] }),
    complication: beat('A clock beyond the frost, stopped at midnight.', undefined, undefined, { onScreen: '12:00', pose: 'reach', props: ['bubble'] }),
    turn: beat('He starts a list in his head.', 'PAKO', 'Adding it to the bill.', { pose: 'reach', props: ['bubble', 'receipt'] }),
    choice: beat('Item one, written in frost: ONE CHRISTMAS.', undefined, undefined, { onScreen: 'Item 1: One Christmas', pose: 'reach', props: ['bubble', 'receipt'] }),
    ending: beat('Something knocks on the bubble. Nothing answers.', undefined, undefined, { onScreen: 'Knock.', pose: 'reach', props: ['bubble'] }),
    invoice: 'Standing still. Professionally. Hourly rate.',
  }),
  ep({
    id: '2.2', title: 'The Running Man', canon: 'PROPOSED', tone: 'mystery', set: 'bubble', facts: ['glory', 'echo', 'fragments'],
    hook: beat('In the frost, a figure runs. Always half a second ahead.', undefined, undefined, { onScreen: 'Half a second ahead.', pose: 'reach', props: ['bubble'] }),
    setup: beat("It's him. Younger. Running from a lab with something in his arms.", 'PAKO', "I remember this. I don't remember it ending.", { pose: 'reach', props: ['bubble'] }),
    complication: beat("A mad scientist's shadow fills the lab doorway behind the runner.", undefined, undefined, { onScreen: 'Somebody saw.', pose: 'reach', props: ['bubble'] }),
    turn: beat('The younger PAKO stops, turns, and almost speaks.', undefined, undefined, { pose: 'reach', props: ['bubble'] }),
    choice: beat('Frozen PAKO looks away first.', 'PAKO', "Keep running. You're good at it.", { pose: 'reach', props: ['bubble'] }),
    ending: beat('The footsteps go on, half a second late.', undefined, undefined, { onScreen: '...step. ...step.', pose: 'reach', props: ['bubble'] }),
    invoice: 'Cardio. Not mine. Billed anyway.',
  }),
  ep({
    id: '2.3', title: 'Laughing Cage', canon: 'PROPOSED', tone: 'dry_comedy', set: 'bubble', facts: ['fragments', 'squirrel'],
    hook: beat('Laughter. Small, smug laughter, from inside the frost.', 'SQUIRREL', 'Heh heh heh.', { pose: 'reach', props: ['bubble'] }),
    setup: beat('A squirrel silhouette in the ice, holding a snack, laughing.', 'PAKO', 'You. You took my snacks in another life.', { pose: 'reach', props: ['bubble'] }),
    complication: beat('The laugh gets louder. It is laughing at the reach.', undefined, undefined, { onScreen: 'Still laughing.', pose: 'reach', props: ['bubble'] }),
    turn: beat('PAKO tries to frown. His face is frozen too.', 'PAKO', "I'm frowning. You can't tell, but I am.", { pose: 'reach', props: ['bubble'] }),
    choice: beat('He lets it laugh.', 'PAKO', 'Fine. Laugh. Somebody should.', { pose: 'reach', props: ['bubble'] }),
    ending: beat('The laughter fades. One crumb hangs frozen in the air.', undefined, undefined, { onScreen: 'One crumb.', pose: 'reach', props: ['bubble'] }),
    invoice: 'Emotional damage, squirrel-related.',
  }),
  ep({
    id: '2.4', title: 'The Plate', canon: 'PROPOSED', tone: 'heartfelt', set: 'bubble', facts: ['fragments', 'fear'], mystery: 'plate',
    hook: beat('A plate by a window. The window is dark.', undefined, undefined, { onScreen: 'A plate by the window.', pose: 'reach', props: ['bubble', 'window'] }),
    setup: beat("A child's plate: one cookie, one carrot, left out for someone.", 'PAKO', "Whose is that? ...I should know whose that is.", { pose: 'reach', props: ['bubble', 'window'] }),
    complication: beat('The window should light up. It stays dark.', undefined, undefined, { pose: 'reach', props: ['bubble', 'window'] }),
    turn: beat('He tries to move one finger. Nothing.', 'PAKO', "I'm late. I'm very late.", { pose: 'reach', props: ['bubble', 'window'] }),
    choice: beat('He makes himself look at it anyway. Every day. Or every no-day.', 'PAKO', "I'm not looking away from this one.", { pose: 'reach', props: ['bubble', 'window'] }),
    ending: beat('The plate stays. The window stays dark.', undefined, undefined, { onScreen: 'Whose plate is it?', pose: 'reach', props: ['bubble', 'window'] }),
  }),
  ep({
    id: '2.5', title: 'Dispatcher', canon: 'PROPOSED', tone: 'mystery', set: 'bubble', facts: ['generator', 'kept'], mystery: 'hired',
    hook: beat('A radio crackles somewhere in the frost.', 'DISPATCHER', "Job's done when I say it's done.", { pose: 'reach', props: ['bubble', 'radio'] }),
    setup: beat('The Dispatcher from the glory days. Voice only, never a face.', 'DISPATCHER', 'The client still wants the generator.', { pose: 'reach', props: ['bubble', 'radio'] }),
    complication: beat('PAKO asks the one question he never asked.', 'PAKO', "Who's the client?", { pose: 'reach', props: ['bubble', 'radio'] }),
    turn: beat('Static. Then nothing.', undefined, undefined, { onScreen: '...', pose: 'reach', props: ['bubble', 'radio'] }),
    choice: beat('PAKO answers the silence.', 'PAKO', "Tell them it's being held.", { pose: 'reach', props: ['bubble', 'radio'] }),
    ending: beat('The radio clicks off.', undefined, undefined, { onScreen: 'Who hired him?', pose: 'reach', props: ['bubble'] }),
    invoice: 'One phone call I did not want.',
  }),
  ep({
    id: '2.6', title: 'Crack', canon: 'PROPOSED', tone: 'action', set: 'yawa', facts: ['yawa', 'thaw'],
    hook: beat('A sound like ice on a lake.', undefined, undefined, { onScreen: 'crk.', pose: 'reach', props: ['bubble'] }),
    setup: beat('A hairline crack runs across the bubble.', undefined, undefined, { pose: 'reach', props: ['bubble'] }),
    complication: beat('Warm light behind the crack. A shape with tools.', 'PAKO', "Whoever you are, you're going to send me a bill.", { pose: 'reach', props: ['bubble'] }),
    turn: beat('The crack spreads like a map.', undefined, undefined, { onScreen: 'Hold still.', pose: 'reach', props: ['bubble'] }),
    choice: beat('For once, he says it plainly.', 'PAKO', 'Get me out. Please.', { pose: 'reach', props: ['bubble'] }),
    ending: beat('The bubble lets go of one finger.', undefined, undefined, { onScreen: 'Next: Thaw', pose: 'reach', props: ['bubble'] }),
    invoice: 'Window repair. Bubble-sized.',
  }),

  // ---- Season 3: Expensive Christmas ---------------------------------------------------------
  ep({
    id: '3.1', title: 'Thaw', canon: 'CANON', tone: 'heartfelt', set: 'yawa', facts: ['thaw', 'machine', 'chagy'],
    hook: beat('Steam. Drips. A frozen arm starts to lower.', undefined, undefined, { onScreen: 'Thaw.', pose: 'reach', props: ['bubble'] }),
    setup: beat('CHAGY works at the frozen blast with tools.', 'CHAGY', "Easy. Don't try to move yet.", { pose: 'reach', props: ['bubble'] }),
    complication: beat('PAKO stumbles out, still reaching for a switch that is not there.', undefined, undefined, { pose: 'hurt' }),
    turn: beat('CHAGY steadies him.', 'CHAGY', 'How long were you in there?', { pose: 'idle' }),
    choice: beat('PAKO looks at CHAGY, then at the machine.', 'PAKO', 'Long enough to find out the thing in my garage is yours.', { pose: 'turn' }),
    ending: beat('He straightens up.', 'PAKO', 'You owe me a very expensive Christmas.', { pose: 'idle' }),
    draftedBeats: true,
  }),
  ep({
    id: '3.2', title: 'Invoice No. 1', canon: 'PROPOSED', tone: 'dry_comedy', set: 'lab', facts: ['invoice1', 'owes', 'habit'],
    hook: beat('PAKO unrolls a receipt. It keeps unrolling.', 'PAKO', 'CHAGY. We need to talk.', { props: ['receipt'] }),
    setup: beat('Item one, in capital letters.', 'PAKO', 'Item one: One Christmas.', { props: ['receipt'], onScreen: 'ONE CHRISTMAS' }),
    complication: beat('CHAGY reads further down.', 'CHAGY', '"Item forty: emotional damage, garage-related"?', { props: ['receipt'] }),
    turn: beat('PAKO nods slowly.', 'PAKO', 'Adding it to the bill.', { props: ['receipt'] }),
    choice: beat('CHAGY pulls out a list of their own.', 'CHAGY', 'Item one: one machine. Taken from my lab.', { props: ['receipt'] }),
    ending: beat('PAKO realises he owes CHAGY too. Two invoices. Nobody pays.', undefined, undefined, { onScreen: 'Two invoices.', props: ['receipt'] }),
    invoice: 'One Christmas. Itemised. Non-refundable.',
  }),
  ep({
    id: '3.3', title: 'Snack War', canon: 'PROPOSED', tone: 'dry_comedy', set: 'lab', facts: ['squirrel', 'virtue'],
    hook: beat('The thaw snacks are gone. All of them.', 'PAKO', 'Those were thaw snacks. Medically required.', { props: ['pizza'] }),
    setup: beat('The Hedonistic Squirrel, cheeks full, on top of the fridge.', 'SQUIRREL', 'Heh heh heh.', { props: ['pizza'] }),
    complication: beat('That laugh. The same laugh from inside the bubble.', undefined, undefined, { onScreen: 'That laugh.', pose: 'turn', props: ['pizza'] }),
    turn: beat('One pizza box left on the table.', undefined, undefined, { onScreen: 'Last box.', props: ['pizza'] }),
    choice: beat('PAKO raises the Stasis Shield in front of the box.', 'PAKO', "Get behind me. That part's free.", { pose: 'shield', props: ['pizza', 'shield'] }),
    ending: beat('The squirrel takes a slice from behind the shield anyway.', undefined, undefined, { onScreen: 'Snacks: 0. Squirrel: 1.', pose: 'shield', props: ['pizza', 'shield'] }),
    invoice: 'Snacks, confiscated by squirrel: all of them.',
  }),
  ep({
    id: '3.4', title: 'Behind Me', canon: 'CANON', tone: 'action', set: 'yawa', facts: ['squad', 'shield', 'tank'],
    hook: beat('The squad needs a front line.', undefined, undefined, { onScreen: 'Joining the squad.' }),
    setup: beat('CHAGY points to the front-left position.', 'CHAGY', "Front-left. You're the tank.", { pose: 'idle' }),
    complication: beat('Incoming.', undefined, undefined, { onScreen: 'Incoming.', pose: 'turn' }),
    turn: beat('The Stasis Shield goes up. Everything stops at the shield.', undefined, undefined, { pose: 'shield', props: ['shield'] }),
    choice: beat('PAKO holds the front and fights at range while the squad moves behind him.', undefined, undefined, { pose: 'shield', props: ['shield'] }),
    ending: beat('The squad is safe.', undefined, undefined, { onScreen: 'PAKO joins the squad.', pose: 'win' }),
  }),
  ep({
    id: '3.5', title: 'The Receipt', canon: 'PROPOSED', tone: 'heartfelt', set: 'christmas', facts: ['pip', 'fear'],
    hook: beat("Pip's door. Pip opens it before he knocks.", 'PIP', 'You missed it.', { props: ['tree'] }),
    setup: beat('PAKO looks for a joke and does not find one.', 'PAKO', 'I was held up.', { props: ['tree'] }),
    complication: beat('Pip noticed. Pip noticed the whole time.', undefined, undefined, { onScreen: 'Somebody noticed.', props: ['tree'] }),
    turn: beat('Pip hands him a crayon receipt: ONE PROMISE. OWED.', undefined, undefined, { onScreen: 'ONE PROMISE. OWED.', props: ['receipt', 'tree'] }),
    choice: beat('He pins it to the top of his invoice.', 'PAKO', 'This one I pay first.', { props: ['receipt'] }),
    ending: beat("Pip's lights switch on again, just for him.", undefined, undefined, { onScreen: 'Paid. This one.', pose: 'idle', props: ['tree'] }),
  }),
  ep({
    id: '3.6', title: 'Return to Sender', canon: 'PROPOSED', tone: 'heartfelt', set: 'garage', facts: ['stays', 'want'],
    hook: beat('The machine sits in a crate stamped RETURN TO SENDER.', undefined, undefined, { onScreen: 'RETURN TO SENDER', props: ['crate'] }),
    setup: beat('Home is one road away. Christmas is that way.', 'PAKO', 'I could leave. Christmas is that way.', { pose: 'walk', props: ['crate'] }),
    complication: beat('CHAGY in the doorway.', 'CHAGY', "Squad's short a tank.", { props: ['crate'] }),
    turn: beat('The Stasis Shield hums on his arm. Not a warning this time.', undefined, undefined, { pose: 'turn', props: ['crate', 'shield'] }),
    choice: beat('He peels the label off the crate.', 'PAKO', "Fine. I'll stay. Adding it to the bill.", { props: ['crate'] }),
    ending: beat('The invoice stays pinned to the wall. Unpaid.', undefined, undefined, { onScreen: 'Unpaid.', props: ['receipt'] }),
    invoice: 'Staying. Indefinitely. Itemised later.',
  }),

  // ---- Season 4: Lost & Found (PAKOENGINE expansion) -----------------------------------------
  ep({
    id: '4.1', title: 'Holding Pattern', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'garage', facts: ['holding', 'flaw'],
    hook: beat('CHAGY drags a crate out from under the workbench.', 'CHAGY', 'Why is there a box labelled HOLDING?', { props: ['crate'] }),
    setup: beat('Inside: a compass, a toy rocket, a doorbell, one small mitten.', undefined, undefined, { onScreen: 'HOLDING', props: ['crate'] }),
    complication: beat('PAKO, very calm.', 'PAKO', "I'm not stealing them. I'm holding them.", { props: ['crate'] }),
    turn: beat('CHAGY waits.', 'CHAGY', 'For who?', { props: ['crate'] }),
    choice: beat('He has no answer. He picks up the doorbell.', 'PAKO', 'This one goes home first.', { pose: 'turn', props: ['crate'] }),
    ending: beat('Every object has a tag in his handwriting: RETURN BY CHRISTMAS.', undefined, undefined, { onScreen: 'Return by Christmas.', props: ['crate'] }),
    invoice: 'Storage. Long-term. Emotional.',
  }),
  ep({
    id: '4.2', title: 'Mercenary Row', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'row', facts: ['row', 'echo'], mystery: 'hired',
    hook: beat('Dusk on Mercenary Row. Shutters down on every door.', 'PAKO', 'Nobody here remembers me. Good.', { onScreen: 'Mercenary Row', pose: 'walk' }),
    setup: beat('He walks the Row with the doorbell, looking for the one door without a bell.', undefined, undefined, { pose: 'walk' }),
    complication: beat("The Dispatcher's window: shuttered, and freshly painted.", undefined, undefined, { onScreen: 'Fresh paint.', pose: 'turn' }),
    turn: beat('Behind him, footsteps. Half a second late.', undefined, undefined, { onScreen: '...step.', pose: 'idle' }),
    choice: beat("He doesn't turn around. He hangs the doorbell on the bare door.", 'PAKO', 'Returned. No questions.', { pose: 'idle' }),
    ending: beat('The doorbell rings by itself. Nobody is there.', undefined, undefined, { onScreen: 'Ding.', pose: 'turn' }),
    invoice: 'One walk down memory lane. Uphill.',
  }),
  ep({
    id: '4.3', title: "Mama Crust's Ledger", canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'slice', facts: ['slice', 'tab'], mystery: 'tab',
    hook: beat('PAKO slides a coin across the counter. Mama Crust slides it back.', 'MAMA CRUST', 'Your tab? Paid.', { props: ['pizza'] }),
    setup: beat("He hasn't paid anything in years.", 'PAKO', "I've been frozen. Who paid it?", { props: ['pizza'] }),
    complication: beat('The ledger: every week he was gone, paid in cash. No name.', undefined, undefined, { onScreen: 'Every week. No name.', props: ['receipt'] }),
    turn: beat('Mama Crust closes the ledger.', 'MAMA CRUST', 'They said you would ask. They said not to tell.', { props: ['receipt'] }),
    choice: beat('PAKO opens his invoice and, for the first time, writes under "I OWE".', undefined, undefined, { onScreen: 'I OWE: ?', props: ['receipt'] }),
    ending: beat('A slice, on the house, already boxed.', undefined, undefined, { onScreen: 'Who paid the tab?', props: ['pizza'] }),
  }),
  ep({
    id: '4.4', title: 'Snack Treaty', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'garage', facts: ['treaty', 'squirrel'],
    hook: beat('The HOLDING crate is one mitten short.', undefined, undefined, { onScreen: '-1 mitten', props: ['crate'] }),
    setup: beat('The Hedonistic Squirrel, wearing the mitten as a hat.', 'PAKO', "That's being held. By me. Professionally.", { props: ['crate'] }),
    complication: beat('The squirrel holds out a paw: one snack a day, forever.', 'SQUIRREL', 'Heh.', { props: ['crate'] }),
    turn: beat('PAKO considers the paw for a long time.', undefined, undefined, { onScreen: 'Negotiations.', pose: 'turn' }),
    choice: beat('He shakes it with one finger.', 'PAKO', 'Treaty. Adding you to the bill.', { props: ['crate'] }),
    ending: beat('The mitten comes back, with a crumb inside.', undefined, undefined, { onScreen: 'Treaty signed.', props: ['crate'] }),
    invoice: 'One snack. Daily. Forever. Plus interest.',
  }),
  ep({
    id: '4.5', title: 'The Second Hum', canon: 'PROPOSED', origin: 'engine', tone: 'action', set: 'lab', facts: ['hum', 'dont', 'virtue', 'maru'], mystery: 'voice',
    hook: beat('December again. The crate in the lab is humming.', undefined, undefined, { onScreen: 'December.', props: ['crate'] }),
    setup: beat('CHAGY checks every cable twice.', 'CHAGY', "It's switched off. It can't hum.", { props: ['crate'] }),
    complication: beat("A voice on the radio: MARU, asking for the machine.", 'MARU', 'Hand it over and nobody waits another year.', { props: ['crate', 'radio'] }),
    turn: beat('The hum answers in PAKO\'s own voice.', 'THE HUM', "Don't.", { onScreen: 'Again.', props: ['crate'] }),
    choice: beat('PAKO steps between the crate and the door, shield up.', 'PAKO', "Get behind me. That part's free.", { pose: 'shield', props: ['crate', 'shield'] }),
    ending: beat('The hum stops. The radio goes quiet.', undefined, undefined, { onScreen: 'Past or future?', pose: 'shield', props: ['crate', 'shield'] }),
    invoice: 'Saying no to MARU. Premium service.',
  }),
  ep({
    id: '4.6', title: 'Paid in Full?', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'christmas', facts: ['unsigned', 'need', 'stays'],
    hook: beat('Christmas Eve. Again. He is nowhere near the garage.', 'PAKO', "It's still Christmas. It's been Christmas for a while.", { props: ['tree'] }),
    setup: beat('He writes an invoice addressed to himself.', undefined, undefined, { onScreen: 'TO: PAKO', props: ['receipt'] }),
    complication: beat('Item one: everything I held.', 'PAKO', 'Item one. Everything I held.', { props: ['receipt'] }),
    turn: beat('He leaves the toy rocket on a doorstep, the last thing in the crate.', undefined, undefined, { onScreen: 'Returned.', pose: 'walk', props: ['tree'] }),
    choice: beat('Pen over the signature line. He waits.', undefined, undefined, { props: ['receipt'] }),
    ending: beat('He does not sign it.', 'PAKO', 'Some bills you keep.', { onScreen: 'Still unpaid.', props: ['receipt', 'tree'] }),
  }),

  // ---- Season 5: Front-Left (PAKOENGINE expansion) -------------------------------------------
  ep({
    id: '5.1', title: 'Seating Chart', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'lab', facts: ['tank', 'virtue'],
    hook: beat('CHAGY pins up a squad formation chart. Every single slot says PAKO.', 'CHAGY', 'Why is your name in every slot?', { onScreen: 'PAKO ×6' }),
    setup: beat('PAKO, arms folded, admiring his work.', 'PAKO', 'Efficiency.', { pose: 'idle' }),
    complication: beat('CHAGY rubs out one square and writes CHAGY. PAKO quietly writes PAKO back over it.', undefined, undefined, { onScreen: 'PAKO ×6. Again.', pose: 'turn' }),
    turn: beat('CHAGY waits for the real answer.', 'PAKO', "If I'm in every slot, nobody else is in the blast.", { pose: 'idle' }),
    choice: beat('CHAGY leaves the chart alone. Then draws a tiny CHAGY in the margin, beside him.', undefined, undefined, { onScreen: 'Beside?' }),
    ending: beat('PAKO looks at the tiny drawing for a long time. He does not rub it out.', undefined, undefined, { onScreen: 'He left it there.', pose: 'turn' }),
    invoice: 'Whiteboard markers. Six. All used on my own name.',
  }),
  ep({
    id: '5.2', title: 'The Practice Dummy', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'yawa', facts: ['virtue', 'shield'],
    hook: beat('Squad training. A straw dummy stands in the snow. Snowballs incoming.', undefined, undefined, { onScreen: 'Target practice.' }),
    setup: beat('PAKO steps in front of the dummy, shield up.', 'PAKO', "Get behind me. That part's free.", { pose: 'shield', props: ['shield'] }),
    complication: beat('CHAGY lowers a snowball.', 'CHAGY', "It's a dummy. It's supposed to get hit.", { pose: 'shield', props: ['shield'] }),
    turn: beat('PAKO does not move an inch.', 'PAKO', 'Nobody is supposed to get hit.', { pose: 'shield', props: ['shield'] }),
    choice: beat('He takes every snowball the squad throws. All of them.', undefined, undefined, { onScreen: 'All of them.', pose: 'shield', props: ['shield'] }),
    ending: beat('The dummy is spotless. PAKO is completely white.', undefined, undefined, { onScreen: 'Dummy: 0 hits. PAKO: all of them.', pose: 'win' }),
    invoice: 'Snow, absorbed on behalf of straw.',
  }),
  ep({
    id: '5.3', title: 'Snowfall Drill', canon: 'PROPOSED', origin: 'engine', tone: 'action', set: 'yawa', facts: ['tank', 'chagy'],
    hook: beat('A siren over the Yawa Zone. A drill: the slope above is about to let go.', undefined, undefined, { onScreen: 'DRILL: AVALANCHE' }),
    setup: beat('PAKO plants his shield front-left. Everyone behind him.', 'CHAGY', 'Not this time. Follow me.', { pose: 'shield', props: ['shield'] }),
    complication: beat('CHAGY leads the squad sideways, out of the snow\'s path instead of through it.', undefined, undefined, { pose: 'shield', props: ['shield'] }),
    turn: beat('PAKO alone, shield up, facing a white wall of drill snow.', undefined, undefined, { onScreen: 'Nobody behind him.', pose: 'shield', props: ['shield'] }),
    choice: beat('He lowers the shield and runs after them.', 'PAKO', '...Wait for me.', { pose: 'walk' }),
    ending: beat('The snow lands exactly where he stood.', 'CHAGY', 'Sometimes front-left is to the left.', { onScreen: 'Front-left. To the left.' }),
    invoice: 'Emotional whiplash. Drill-induced.',
  }),
  ep({
    id: '5.4', title: "Pip's Shield", canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'christmas', facts: ['pip', 'pip_shield'],
    hook: beat('Pip proudly holds up a cardboard shield with a hexagon drawn on it in crayon.', 'PIP', 'I made one too.', { props: ['tree'] }),
    setup: beat('PAKO looks at it, very seriously.', 'PAKO', 'Shields are heavy.', { props: ['tree'] }),
    complication: beat('A gust of snow. Pip steps in front of PAKO, cardboard held high.', 'PIP', "Mine's light. Get behind me.", { props: ['tree'] }),
    turn: beat('PAKO goes completely still.', undefined, undefined, { onScreen: 'Someone stood in front of him.', pose: 'turn', props: ['tree'] }),
    choice: beat('He kneels and holds his shield edge to edge with Pip\'s.', 'PAKO', "Together. That's the rule now.", { pose: 'shield', props: ['shield', 'tree'] }),
    ending: beat('Two shields in the snow, one big, one small, side by side.', undefined, undefined, { onScreen: 'Side by side.', pose: 'shield', props: ['shield', 'tree'] }),
  }),
  ep({
    id: '5.5', title: 'Beside Me', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'yawa', facts: ['echo', 'beside'], mystery: 'beside',
    hook: beat('Night patrol. Footsteps behind him, half a second late.', undefined, undefined, { onScreen: '...step.', pose: 'walk' }),
    setup: beat('PAKO does not turn around.', 'PAKO', 'You again.', { pose: 'walk' }),
    complication: beat('The footsteps speed up, until they are beside him. In step.', undefined, undefined, { onScreen: 'In step.', pose: 'walk' }),
    turn: beat('He stops. The footsteps stop.', 'PAKO', "Fine. Walk with me. Don't talk.", { pose: 'idle' }),
    choice: beat('He walks on. The steps stay beside him the whole way home.', undefined, undefined, { pose: 'walk' }),
    ending: beat('Two sets of prints in the snow. Only one PAKO.', undefined, undefined, { onScreen: 'Who walks beside him?' }),
    invoice: 'Company. Uninvited. Strangely nice.',
  }),
  ep({
    id: '5.6', title: 'Two at the Front', canon: 'PROPOSED', origin: 'engine', tone: 'action', set: 'yawa', facts: ['beside', 'tank', 'slice'],
    hook: beat("A whiteout over the Yawa Zone road. Mama Crust's Christmas delivery sled is stuck.", undefined, undefined, { onScreen: 'The big storm.', props: ['pizza'] }),
    setup: beat('PAKO takes front-left. CHAGY steps up front-right.', 'CHAGY', "Don't argue.", { pose: 'shield', props: ['shield'] }),
    complication: beat('The wind doubles. One shield is not wide enough to cover the sled.', undefined, undefined, { onScreen: 'Not wide enough.', pose: 'shield', props: ['shield'] }),
    turn: beat('PAKO moves half a step over, making room.', 'PAKO', '...Closer.', { pose: 'shield', props: ['shield'] }),
    choice: beat('Two at the front. The sled gets through.', undefined, undefined, { onScreen: 'Two at the front.', pose: 'shield', props: ['shield', 'pizza'] }),
    ending: beat('Mama Crust counts them in.', 'MAMA CRUST', 'Two of you now. Two tabs.', { onScreen: 'Front-left. And front-right.', set: 'slice', props: ['pizza'] }),
    invoice: 'Sharing the front. Half price.',
  }),

  // ---- Season 6: The Last Second (PAKOENGINE expansion) --------------------------------------
  ep({
    id: '6.1', title: 'Stray', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'yawa', facts: ['one', 'bigbang'],
    hook: beat('Above the frozen blast, a tiny glowing number 1 hovers in the snow.', undefined, undefined, { onScreen: '1', props: ['one', 'bubble'] }),
    setup: beat('PAKO recognises it instantly.', 'PAKO', "That's BIGBANG's. That's the last second.", { pose: 'turn', props: ['one'] }),
    complication: beat('It ticks once, and drifts after him.', 'ONE', 'Tick.', { props: ['one'] }),
    turn: beat('He walks faster. It keeps up, half a second late.', 'PAKO', "Don't follow me. I hold things. It never ends well.", { pose: 'walk', props: ['one'] }),
    choice: beat('He shuts the garage door firmly behind him.', undefined, undefined, { onScreen: 'Door shut.', set: 'garage', props: ['tarp'] }),
    ending: beat('ONE is already inside, glowing softly by the tarp.', undefined, undefined, { onScreen: 'It followed him home.', set: 'garage', props: ['one', 'tarp'] }),
  }),
  ep({
    id: '6.2', title: 'Tick', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'garage', facts: ['one'],
    hook: beat('3 AM. A small glow at the foot of the cot.', 'ONE', 'Tick.', { onScreen: '3:00 AM', props: ['one'] }),
    setup: beat('PAKO, eyes still shut.', 'PAKO', 'We talked about this.', { props: ['one'] }),
    complication: beat('He hides every clock in the garage under a tarp. ONE finds the microwave clock and glows brighter.', undefined, undefined, { onScreen: 'Do not let it near a countdown.', props: ['one', 'tarp'] }),
    turn: beat('PAKO unplugs the microwave.', 'PAKO', 'No more countdowns. House rule.', { pose: 'turn', props: ['one'] }),
    choice: beat('ONE drifts down and settles on his shoulder, dim and calm.', undefined, undefined, { props: ['one'] }),
    ending: beat('PAKO lies back down.', 'PAKO', "...Fine. Shoulder's free.", { onScreen: 'House rule.', props: ['one'] }),
    invoice: 'Every clock I own. Confiscated by me.',
  }),
  ep({
    id: '6.3', title: "Don't Count", canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'lab', facts: ['one', 'bigbang'],
    hook: beat('CHAGY scans ONE. The readout makes CHAGY sit down.', 'CHAGY', "It's not a leftover. It's the last second.", { props: ['one'] }),
    setup: beat('CHAGY taps the screen.', 'CHAGY', 'If it ever reaches zero, the blast finishes.', { props: ['one', 'countdown'] }),
    complication: beat('As if it heard, ONE flickers toward zero. Just a little.', undefined, undefined, { onScreen: '0.9', props: ['one'] }),
    turn: beat('PAKO cups it in both hands.', 'PAKO', 'Hey. Hey. Not today.', { pose: 'reach', props: ['one'] }),
    choice: beat('He decides. Not to hold it. To look after it.', 'PAKO', "This one I'm not holding. I'm looking after it.", { props: ['one'] }),
    ending: beat('ONE glows back to a steady 1.', undefined, undefined, { onScreen: 'Not holding. Looking after.', props: ['one'] }),
  }),
  ep({
    id: '6.4', title: "MARU's Offer", canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'row', facts: ['maru', 'one'], mystery: 'maru',
    hook: beat('A radio crackles on a Mercenary Row windowsill.', 'MARU', 'You have something that belongs to the countdown.', { props: ['radio', 'one'] }),
    setup: beat('MARU\'s voice, patient and cold.', 'MARU', 'Let the last second reach zero. Let the Knot come undone.', { props: ['radio', 'one'] }),
    complication: beat('PAKO leans toward the radio.', 'PAKO', "What's the Knot?", { props: ['radio', 'one'] }),
    turn: beat('ONE slips behind PAKO\'s back and dims.', undefined, undefined, { onScreen: "It's scared.", pose: 'turn', props: ['radio', 'one'] }),
    choice: beat('PAKO steps fully in front of it.', 'PAKO', "Get behind me. That part's free.", { pose: 'shield', props: ['shield', 'one'] }),
    ending: beat('The radio, before it goes quiet.', 'MARU', 'I can wait. I have been waiting longer than you.', { onScreen: 'What is MARU waiting for?', props: ['radio'] }),
    invoice: 'Saying no to MARU. Second time. Loyalty discount.',
  }),
  ep({
    id: '6.5', title: 'Counting Party', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'christmas', facts: ['one', 'one_up', 'pip'],
    hook: beat('Pip meets ONE for the first time, nose to number.', 'PIP', 'Why does it only say one?', { props: ['one', 'tree'] }),
    setup: beat('PAKO crouches beside them.', 'PAKO', "It's a countdown. It wants to go down.", { props: ['one', 'tree'] }),
    complication: beat('Pip counts on mittened fingers.', 'PIP', 'Then count up. One, two, three!', { props: ['one', 'tree'] }),
    turn: beat('ONE flickers... and for one moment shows a 2.', undefined, undefined, { onScreen: '2', props: ['one', 'tree'] }),
    choice: beat('Pip cheers. PAKO says it quietly, to himself.', 'PAKO', 'Up. Huh. Never tried up.', { pose: 'win', props: ['one', 'tree'] }),
    ending: beat('ONE settles back to 1, but brighter than before.', 'PIP', "We'll practise.", { onScreen: 'Counting up.', props: ['one', 'tree'] }),
  }),
  ep({
    id: '6.6', title: 'Item: One Second', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'lab', facts: ['one_owed', 'habit'],
    hook: beat('The radio again.', 'MARU', 'December is coming. Seconds get restless in December.', { props: ['radio', 'one'] }),
    setup: beat('ONE flickers. 0.8.', undefined, undefined, { onScreen: '0.8', props: ['one'] }),
    complication: beat('CHAGY runs out of ideas.', 'CHAGY', "We can't stop it counting.", { props: ['one'] }),
    turn: beat('PAKO unrolls the invoice.', 'PAKO', 'We can stop it being collected.', { props: ['receipt', 'one'] }),
    choice: beat('He writes the newest line. ONE settles into the paper as a glowing 1.', 'PAKO', 'On the bill. Nobody pays the bill. Nobody gets the second.', { onScreen: 'ITEM: 1 SECOND. OWED.', props: ['receipt', 'one'] }),
    ending: beat('The invoice glows on the wall. Unpaid, on purpose.', undefined, undefined, { onScreen: 'Unpaid. On purpose.', props: ['receipt'] }),
    invoice: 'One second. Owed. Forever. On purpose.',
  }),

  // ---- Season 7: Old Debts (PAKOENGINE expansion) --------------------------------------------
  ep({
    id: '7.1', title: 'Old Brass', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'row', facts: ['brass', 'glory'],
    hook: beat('A cobbler\'s bench on Mercenary Row. An old merc looks up from a boot.', 'OLD BRASS', 'Thought you froze.', { onScreen: 'Mercenary Row' }),
    setup: beat('PAKO, hands in pockets.', 'PAKO', 'I did. I got better.', { pose: 'idle' }),
    complication: beat('Old Brass sets the boot down.', 'OLD BRASS', 'You left me waiting outside that lab. In the rain. All night.', { pose: 'turn' }),
    turn: beat('PAKO remembers. He had forgotten on purpose.', undefined, undefined, { onScreen: 'He left someone behind.', pose: 'turn' }),
    choice: beat('PAKO reaches for his invoice book.', 'PAKO', 'Put it on my tab.', { props: ['receipt'] }),
    ending: beat('Old Brass hands him a boot instead.', 'OLD BRASS', 'No. Sit. Hold this.', { onScreen: 'Old debts.' }),
  }),
  ep({
    id: '7.2', title: 'The Apology Tour', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'row', facts: ['need', 'squirrel'],
    hook: beat('PAKO at a shuttered door with a plate of cookies.', 'PAKO', "I'm here to apologise. Generally.", { props: ['pizza'] }),
    setup: beat('Door after door closes, one by one.', undefined, undefined, { onScreen: 'Door 1. Door 2. Door 3.', pose: 'walk' }),
    complication: beat('The Hedonistic Squirrel follows him, eating the apology cookies.', 'SQUIRREL', 'Heh.', { pose: 'walk' }),
    turn: beat('The tally so far.', undefined, undefined, { onScreen: 'Apologies accepted: 0. Cookies eaten: 12.' }),
    choice: beat('Old Brass, from his bench.', 'OLD BRASS', "Don't say sorry. Say what you took.", { pose: 'turn' }),
    ending: beat('PAKO knocks once more, and says it plainly. One door stays open.', 'PAKO', 'I took the good years.', { onScreen: 'One door open.' }),
    invoice: 'Cookies. Apology-grade. Eaten by a third party.',
  }),
  ep({
    id: '7.3', title: 'Torn Contract', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'row', facts: ['torn', 'generator'], mystery: 'hired',
    hook: beat('Old Brass slides a faded envelope across the bench.', 'OLD BRASS', "Kept this. Thought you'd want it.", { props: ['crate'] }),
    setup: beat('Inside: the last contract. RETRIEVE: ONE GENERATOR.', undefined, undefined, { onScreen: 'RETRIEVE: ONE GENERATOR' }),
    complication: beat('The client line has been torn off. Clean. Deliberate.', undefined, undefined, { onScreen: 'CLIENT: ______' }),
    turn: beat('PAKO almost tears the rest of it.', 'PAKO', 'Some things I hold. This one, on purpose.', { pose: 'turn' }),
    choice: beat('He folds it carefully into the HOLDING crate.', undefined, undefined, { props: ['crate'] }),
    ending: beat('On the back, in faded ink: half a second late.', undefined, undefined, { onScreen: 'Who hired him?', props: ['crate'] }),
  }),
  ep({
    id: '7.4', title: 'Glory, Itemised', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'garage', facts: ['need', 'glory_bill'],
    hook: beat('PAKO at the workbench with a fresh sheet of paper.', 'PAKO', 'New invoice. Different direction.', { props: ['receipt'] }),
    setup: beat('TO: everyone. FROM: PAKO.', undefined, undefined, { onScreen: 'FROM: PAKO', props: ['receipt'] }),
    complication: beat("Item: Brass's rainy night. Item: Mama Crust's patience. Item: CHAGY's lab.", undefined, undefined, { onScreen: 'WHAT GLORY COST', props: ['receipt'] }),
    turn: beat('The list keeps going. He does not stop writing.', 'PAKO', "I said I'd own it. So I'm owning it.", { props: ['receipt'] }),
    choice: beat('CHAGY reads over his shoulder, and quietly adds nothing.', undefined, undefined, { props: ['receipt'] }),
    ending: beat('He pins it next to the other invoice. Two bills, facing each other.', undefined, undefined, { onScreen: 'Itemised.', props: ['receipt'] }),
  }),
  ep({
    id: '7.5', title: 'The Window Opens', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'row', facts: ['dispatcher_note'], mystery: 'hired',
    hook: beat("Mercenary Row at midnight. The Dispatcher's shutters creak.", undefined, undefined, { onScreen: '12:00 AM' }),
    setup: beat('PAKO knocks on the shutter.', 'PAKO', "I have a question you won't answer.", { pose: 'idle' }),
    complication: beat('The window opens two fingers wide. A gloved hand passes out a note.', undefined, undefined, { pose: 'turn' }),
    turn: beat('The note.', undefined, undefined, { onScreen: 'STOP ASKING.' }),
    choice: beat('PAKO writes one word on the back and slides it in.', 'PAKO', 'No.', { onScreen: 'NO.' }),
    ending: beat('The shutters close. Half a second later, a knock from the inside.', undefined, undefined, { onScreen: 'Knock.' }),
    invoice: 'Stationery. One note. Returned with edits.',
  }),
  ep({
    id: '7.6', title: 'Paid Forward', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'slice', facts: ['paid_forward', 'tab'], mystery: 'tab',
    hook: beat('Mama Crust stares at him across the counter.', 'MAMA CRUST', 'You want to do what to my ledger?', { props: ['pizza', 'receipt'] }),
    setup: beat('PAKO slides the exact-change jar across.', 'PAKO', 'Anyone from the Row. Put it on my tab.', { props: ['pizza'] }),
    complication: beat('Mama Crust does not take the jar yet.', 'MAMA CRUST', 'Your tab never gets paid.', { props: ['pizza'] }),
    turn: beat('PAKO pushes it closer.', 'PAKO', 'This one I pay. Every week.', { props: ['pizza'] }),
    choice: beat('Old Brass walks in and orders a slice.', undefined, undefined, { onScreen: "ON PAKO'S TAB", props: ['pizza'] }),
    ending: beat("Mama Crust writes a new page: PAID FORWARD. Underneath, in someone else's handwriting, next week is already paid.", undefined, undefined, { onScreen: 'Who paid the tab?', props: ['receipt'] }),
  }),

  // ---- Season 8: The Knot (PAKOENGINE expansion) ---------------------------------------------
  ep({
    id: '8.1', title: 'Loose Thread', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'yawa', facts: ['knot', 'hum'],
    hook: beat('The frozen blast site. A single glowing thread floats loose in the air.', undefined, undefined, { onScreen: 'December.', props: ['bubble'] }),
    setup: beat('CHAGY squints at it.', 'CHAGY', "That's new.", { props: ['bubble'] }),
    complication: beat('PAKO touches it. Every clock in the Yawa Zone ticks once.', 'ONE', 'Tick.', { pose: 'reach', props: ['bubble', 'one'] }),
    turn: beat('He pulls his hand back.', 'PAKO', "I've pulled enough switches.", { pose: 'turn', props: ['bubble', 'one'] }),
    choice: beat('He leaves the thread exactly where it is.', undefined, undefined, { onScreen: 'The hum has a thread.', props: ['bubble'] }),
    ending: beat('Deep inside the ice, something pulls tighter.', undefined, undefined, { onScreen: 'The Knot.', set: 'knot' }),
    invoice: 'Not touching things. Professional restraint.',
  }),
  ep({
    id: '8.2', title: 'MARU Waits', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'yawa', facts: ['maru', 'maru_waits'], mystery: 'maru',
    hook: beat('A silhouette at the edge of the frozen zone, facing the ice.', 'MARU', 'You came.', { onScreen: 'MARU' }),
    setup: beat('PAKO stops a few steps away.', 'PAKO', 'You keep asking. I keep saying no. Thought I would say it in person.', { pose: 'idle' }),
    complication: beat('MARU does not turn around.', 'MARU', 'Everything stuck in there stays stuck. Including what I am waiting for.', { props: ['bubble'] }),
    turn: beat('PAKO asks. MARU says nothing at all.', 'PAKO', 'What are you waiting for?', { onScreen: '...' }),
    choice: beat('PAKO sits down in the snow, a little distance away.', 'PAKO', "Then we'll wait together. For a bit.", { pose: 'idle' }),
    ending: beat('Two figures in the snow, not talking, as the light goes.', undefined, undefined, { onScreen: 'What is MARU waiting for?' }),
  }),
  ep({
    id: '8.3', title: 'Inside the Knot', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'knot', facts: ['knot', 'freeze', 'echo'], mystery: 'beside',
    hook: beat('The ice opens like a door. PAKO steps through.', undefined, undefined, { onScreen: 'Inside the Knot.', pose: 'walk' }),
    setup: beat('Every December at once: snow falling up, lights blinking backwards.', 'PAKO', 'Every Christmas I missed. All at once.', { pose: 'turn' }),
    complication: beat('He sees the garage on a loop. The tarp. The switch. The click.', undefined, undefined, { onScreen: 'Click. Click. Click.', props: ['tarp'] }),
    turn: beat('He watches it once more, then looks away.', 'PAKO', "I'm not doing that again.", { pose: 'turn' }),
    choice: beat('He turns his back on the loop and keeps walking.', undefined, undefined, { pose: 'walk' }),
    ending: beat('Ahead of him: another PAKO, frozen in the first moment, still reaching. Beside it, a second set of footprints that end nowhere.', undefined, undefined, { onScreen: 'Who walks beside him?', pose: 'reach', props: ['bubble'] }),
  }),
  ep({
    id: '8.4', title: 'All My Voices', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'knot', facts: ['dont', 'knot'], mystery: 'voice',
    hook: beat('Whispers in his own voice, from every direction at once.', 'THE HUM', "Don't.", { onScreen: "Don't." }),
    setup: beat('Another voice. Also his.', 'THE HUM', 'Do.', { onScreen: 'Do.', pose: 'turn' }),
    complication: beat('PAKO turns in a slow circle.', 'PAKO', 'Which one of you is the real one?', { pose: 'turn' }),
    turn: beat('Silence. Then every voice at once.', 'THE HUM', 'Get behind me.', { onScreen: 'GET BEHIND ME.' }),
    choice: beat('PAKO almost laughs.', 'PAKO', '...At least we agree on something.', { pose: 'idle' }),
    ending: beat('The voices fade. One stays, half a second late.', undefined, undefined, { onScreen: 'Past or future?' }),
    invoice: 'Arguing with myself. Several of me. Group rate.',
  }),
  ep({
    id: '8.5', title: 'Not You', canon: 'PROPOSED', origin: 'engine', tone: 'action', set: 'knot', facts: ['shield', 'virtue', 'chagy_why'],
    hook: beat('The Knot shudders. Snowflakes stop in mid-air.', undefined, undefined, { onScreen: 'Time is slowing.' }),
    setup: beat('CHAGY followed him in.', 'CHAGY', 'We need to leave. Now.', { pose: 'turn' }),
    complication: beat("The slowing reaches CHAGY's hand. It starts to freeze, mid-reach.", undefined, undefined, { onScreen: 'Still reaching. Again.' }),
    turn: beat('PAKO steps in front of CHAGY, shield up. Stasis against stasis.', undefined, undefined, { pose: 'shield', props: ['shield'] }),
    choice: beat('He holds the line with everything he has.', 'PAKO', 'Not you. I know what this is like. Not you.', { pose: 'shield', props: ['shield'] }),
    ending: beat("The freeze stops at the shield's edge. CHAGY's fingers move again, and CHAGY finally says why the machine exists.", 'CHAGY', 'I built it to give people half a second more. To catch what they drop.', { onScreen: 'Half a second more.', pose: 'shield', props: ['shield'] }),
    invoice: 'Holding back time. Briefly. Overtime applies.',
  }),
  ep({
    id: '8.6', title: 'One Thread a Year', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'yawa', facts: ['knot_thread', 'hum', 'maru'], mystery: 'maru',
    hook: beat('Back at the edge of the ice. MARU, still facing it.', 'MARU', 'Collapse it. All at once.', { props: ['bubble'] }),
    setup: beat('PAKO shakes his head.', 'PAKO', 'All at once is how I got here.', { pose: 'idle' }),
    complication: beat('He holds up the loose thread.', 'PAKO', 'One thread. Every December. Slowly. Nobody gets frozen.', { pose: 'reach', props: ['bubble'] }),
    turn: beat('A very long silence.', undefined, undefined, { onScreen: 'Deal?' }),
    choice: beat('MARU finally answers.', 'MARU', 'One thread a year.', { pose: 'idle' }),
    ending: beat('Far off, the garage hums. Gently, this time.', 'PAKO', 'Adding you to the bill.', { onScreen: "That's what the hum is.", set: 'garage', props: ['tarp'] }),
  }),

  // ---- Season 9: Christmas Eve, Again (PAKOENGINE expansion) ---------------------------------
  ep({
    id: '9.1', title: 'Twelve Days', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'garage', facts: ['one_up', 'want'],
    hook: beat('A wall calendar: twelve days to Christmas Eve. ONE glows hungrily at it.', undefined, undefined, { onScreen: '12 DAYS', props: ['one'] }),
    setup: beat('PAKO turns the calendar to face the wall.', 'PAKO', 'We count up in this house.', { props: ['one'] }),
    complication: beat('CHAGY leans in the doorway.', 'CHAGY', "The machine's been humming since breakfast.", { props: ['tarp'] }),
    turn: beat('PAKO looks at the tarp. Then at his friends.', undefined, undefined, { onScreen: '12 days.', pose: 'turn', props: ['tarp'] }),
    choice: beat('He makes a decision out loud.', 'PAKO', 'Then we have twelve days to do Christmas properly. For once.', { pose: 'idle' }),
    ending: beat('He writes a list on the garage door: ONE CHRISTMAS. NO SWITCHES.', undefined, undefined, { onScreen: 'No switches.' }),
    invoice: 'Calendar, turned around. Labour charge.',
  }),
  ep({
    id: '9.2', title: 'Invitations', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'garage', facts: ['invitations', 'tab'], mystery: 'tab',
    hook: beat('A stack of envelopes on the workbench.', 'PAKO', 'Invitations. Christmas Eve. My garage.', { props: ['crate'] }),
    setup: beat('Addressed to Old Brass, Mama Crust, Pip, CHAGY. And one to TO: SQUIRREL, WHEREVER.', undefined, undefined, { onScreen: 'TO: SQUIRREL, WHEREVER' }),
    complication: beat('One envelope is still blank. He thinks, then writes.', undefined, undefined, { onScreen: 'TO: WHOEVER PAID MY TAB' }),
    turn: beat('He leaves it on the slice shop counter.', 'PAKO', 'If you come, you come.', { set: 'slice', props: ['pizza'] }),
    choice: beat('Mama Crust pretends not to watch the envelope all day.', undefined, undefined, { set: 'slice', props: ['pizza'] }),
    ending: beat('Next morning, the envelope is gone.', undefined, undefined, { onScreen: 'Gone.', set: 'slice', props: ['pizza'] }),
  }),
  ep({
    id: '9.3', title: 'The Tarp Again', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'garage', facts: ['hum'], mystery: 'plate',
    hook: beat('The tarp moves.', undefined, undefined, { onScreen: 'The tarp moves.', props: ['tarp'] }),
    setup: beat('PAKO, from across the garage.', 'PAKO', 'Not this year.', { props: ['tarp'] }),
    complication: beat('The hum plays a voice he does not know. Small. A child.', 'THE HUM', 'Is he coming?', { props: ['tarp'] }),
    turn: beat('PAKO stops. Not frozen. Just stopped.', undefined, undefined, { onScreen: 'Is he coming?', pose: 'turn', props: ['tarp'] }),
    choice: beat('He throws a third tarp over it. Then sits down beside it.', 'PAKO', "I'm coming. Just not like that.", { props: ['tarp'] }),
    ending: beat('The hum softens until it is almost a lullaby.', undefined, undefined, { onScreen: 'Not like that.', props: ['tarp'] }),
  }),
  ep({
    id: '9.4', title: 'Guest List', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'garage', facts: ['treaty', 'squirrel'],
    hook: beat('The Christmas Eve snack table. Half of it is missing.', undefined, undefined, { onScreen: '-50% snacks', props: ['pizza'] }),
    setup: beat('The Hedonistic Squirrel on the rafters, surrounded by snacks.', 'PAKO', 'We have a treaty.', { pose: 'turn', props: ['pizza'] }),
    complication: beat('The squirrel considers this.', 'SQUIRREL', 'Heh.', { props: ['pizza'] }),
    turn: beat('It drops everything back onto the table. Plus one acorn, gift-wrapped.', undefined, undefined, { onScreen: 'A gift.', props: ['pizza'] }),
    choice: beat('PAKO accepts the acorn with both hands.', 'PAKO', '...Adding you to the guest list.', { pose: 'idle' }),
    ending: beat('The acorn sits on the shelf, next to the mitten.', undefined, undefined, { onScreen: 'Guest list: +1.', props: ['crate'] }),
    invoice: 'One acorn. Received. Priceless. Still billing.',
  }),
  ep({
    id: '9.5', title: '11:58 PM', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'garage', facts: ['dont', 'one'], mystery: 'voice',
    hook: beat('Christmas Eve, 11:58 PM. The garage is full of friends.', undefined, undefined, { onScreen: '11:58 PM', props: ['tree'] }),
    setup: beat('All three tarps slide off by themselves. The machine glows.', undefined, undefined, { props: ['tarp'] }),
    complication: beat('The switch sits there. Waiting. ONE flickers toward zero.', undefined, undefined, { onScreen: '0.5', props: ['tarp', 'one'] }),
    turn: beat('Everyone looks at PAKO. The hum speaks, in his voice.', 'THE HUM', "Don't.", { props: ['tarp', 'one'] }),
    choice: beat('PAKO\'s hand begins to rise.', undefined, undefined, { pose: 'reach', props: ['tarp', 'one'] }),
    ending: beat('His hand, halfway to the switch.', undefined, undefined, { onScreen: 'Will he reach?', pose: 'reach', props: ['tarp', 'one'] }),
  }),
  ep({
    id: '9.6', title: "He Doesn't Reach", canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'garage', facts: ['no_reach', 'one_up'],
    hook: beat('His hand, halfway to the switch.', 'PAKO', '...I only wanted to see what was in the garage.', { pose: 'reach', props: ['tarp', 'one'] }),
    setup: beat('He looks around the garage. Every face he ever owed something to.', 'PAKO', 'Now I know.', { pose: 'turn', props: ['tree'] }),
    complication: beat('He lowers his hand. Pip takes it.', undefined, undefined, { onScreen: 'He lowers his hand.', pose: 'idle', props: ['tree'] }),
    turn: beat('The machine hums once, and goes quiet.', undefined, undefined, { props: ['tarp'] }),
    choice: beat('ONE ticks. Up.', 'ONE', 'Tick.', { onScreen: '2', props: ['one'] }),
    ending: beat('Midnight. Nothing happens. Everyone breathes out.', 'PAKO', "Merry Christmas. That part's free.", { onScreen: 'Midnight. Nothing happened.', pose: 'win', props: ['tree'] }),
  }),

  // ---- Season 10: Keep the Change (PAKOENGINE expansion) -------------------------------------
  ep({
    id: '10.1', title: 'Saved You a Seat', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'garage', facts: ['seat_note', 'tab'], mystery: 'tab',
    hook: beat('Christmas morning. A pizza box on the garage step. No name.', undefined, undefined, { onScreen: 'Christmas morning.', props: ['pizza'] }),
    setup: beat('Inside: one slice, and a note.', undefined, undefined, { onScreen: 'SAVED YOU A SEAT.', props: ['pizza'] }),
    complication: beat("PAKO holds the note next to the tab ledger's mystery page. The handwriting matches.", undefined, undefined, { onScreen: 'Same handwriting.', props: ['receipt'] }),
    turn: beat('He reads it again.', 'PAKO', "Whoever you are, you're on the guest list. Permanently.", { pose: 'turn' }),
    choice: beat('He puts the note in the HOLDING crate. Then takes it back out.', undefined, undefined, { props: ['crate'] }),
    ending: beat('He pins it to the wall instead.', 'PAKO', 'Not holding. Keeping.', { onScreen: 'Not holding. Keeping.' }),
  }),
  ep({
    id: '10.2', title: "Mama Crust's Table", canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'slice', facts: ['full_table', 'paid_forward'],
    hook: beat('The slice shop, packed. Every seat taken.', 'MAMA CRUST', 'First time this table has ever been full.', { props: ['pizza'] }),
    setup: beat('Old Brass slices the pizza. The squirrel has its own tiny chair.', undefined, undefined, { onScreen: 'Christmas dinner.', props: ['pizza'] }),
    complication: beat('The radio on the counter crackles.', 'MARU', '...Is there room?', { props: ['radio', 'pizza'] }),
    turn: beat('Everyone looks at PAKO.', undefined, undefined, { onScreen: 'Is there room?', pose: 'turn', props: ['radio'] }),
    choice: beat('He pulls out a chair and sets the radio on it.', 'PAKO', "There's always room. I'm paying.", { props: ['radio', 'pizza'] }),
    ending: beat("MARU's radio hums along to the carol.", undefined, undefined, { onScreen: 'Full table.', props: ['radio', 'pizza'] }),
  }),
  ep({
    id: '10.3', title: 'ONE Counts Up', canon: 'PROPOSED', origin: 'engine', tone: 'heartfelt', set: 'lab', facts: ['one_up', 'okay_count'],
    hook: beat('ONE glows: 3. Then 4.', undefined, undefined, { onScreen: '4', props: ['one'] }),
    setup: beat('CHAGY runs the scan twice.', 'CHAGY', "It's not a countdown anymore.", { props: ['one'] }),
    complication: beat('PAKO frowns at it.', 'PAKO', 'Then what is it?', { pose: 'turn', props: ['one'] }),
    turn: beat('Pip knows straight away.', 'PIP', "It's counting how long everyone's been okay.", { onScreen: "Days everyone's been okay: 4", props: ['one'] }),
    choice: beat('PAKO sets ONE on the high shelf, where it can see the whole garage.', 'PAKO', 'Good job. Keep counting.', { set: 'garage', props: ['one', 'tarp'] }),
    ending: beat('ONE ticks. Up.', 'ONE', 'Tick.', { onScreen: 'Counting up.', set: 'garage', props: ['one'] }),
  }),
  ep({
    id: '10.4', title: 'Lit Window', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'christmas', facts: ['lit_window'], mystery: 'plate',
    hook: beat("A window on his own street that he has walked past a thousand times. Tonight, it's lit.", undefined, undefined, { onScreen: 'Tonight, it\'s lit.', props: ['window'] }),
    setup: beat("On the sill: a child's plate. One cookie. One carrot.", undefined, undefined, { props: ['window'] }),
    complication: beat('PAKO stops dead.', 'PAKO', 'I saw this. In the bubble. Every day I was frozen.', { pose: 'turn', props: ['window'] }),
    turn: beat('The cookie has one bite out of it.', undefined, undefined, { onScreen: 'One bite.', props: ['window'] }),
    choice: beat('He does not knock. He leaves a pizza crust beside the cookie.', 'PAKO', "For whoever's waiting. Same as me.", { props: ['window'] }),
    ending: beat('The light in the window stays on all night.', undefined, undefined, { onScreen: 'Whose plate is it?', props: ['window'] }),
  }),
  ep({
    id: '10.5', title: 'Itemised Christmas', canon: 'PROPOSED', origin: 'engine', tone: 'dry_comedy', set: 'lab', facts: ['invoice1', 'kept_bill'],
    hook: beat('CHAGY slaps a bag of coins on the bench.', 'CHAGY', 'Item one. One Christmas. Paid.', { props: ['receipt'] }),
    setup: beat('PAKO looks at the coins. Then at the room full of friends behind CHAGY.', undefined, undefined, { pose: 'turn', props: ['receipt'] }),
    complication: beat('He pushes the coins back.', 'PAKO', "You can't pay item one. It already happened. It was good.", { props: ['receipt'] }),
    turn: beat('CHAGY throws up both hands.', 'CHAGY', "Then what's the invoice for?", { onScreen: "What's it for?", props: ['receipt'] }),
    choice: beat('PAKO tells the truth.', 'PAKO', 'So I remember who I owe.', { props: ['receipt'] }),
    ending: beat('CHAGY pays one line anyway, the very last one: AND THIS MEETING.', 'PAKO', '...Fine. That one.', { onScreen: 'Paid: 1 line.', props: ['receipt'] }),
    invoice: 'And this meeting. PAID.',
  }),
  ep({
    id: '10.6', title: 'The Tarp Moves', canon: 'PROPOSED', origin: 'engine', tone: 'mystery', set: 'garage', facts: ['kept_bill', 'okay_count'],
    hook: beat('The garage, quiet. Everyone has gone home. ONE glows on the high shelf.', undefined, undefined, { onScreen: "Days everyone's been okay: 7", props: ['one'] }),
    setup: beat('The invoice on the wall, unpaid. Beside it, the note: SAVED YOU A SEAT.', undefined, undefined, { props: ['receipt'] }),
    complication: beat('PAKO settles into his chair with a mug.', 'PAKO', 'I retired. The universe read the memo. Finally.', { pose: 'idle' }),
    turn: beat('In the corner, a brand-new tarp moves.', undefined, undefined, { onScreen: 'The tarp moves.', props: ['tarp'] }),
    choice: beat('He looks at it for a long time. Then stands, and steps in front of ONE.', 'PAKO', "Get behind me. That part's free.", { pose: 'shield', props: ['tarp', 'one'] }),
    ending: beat('He lifts the corner. Light spills out across his face. Cut to black.', undefined, undefined, { onScreen: 'Not the end.', pose: 'reach', props: ['tarp'] }),
  }),
];

// ---- Endless series ---------------------------------------------------------------------------

export interface SeriesInfo {
  id: SeriesId;
  name: string;
  canon: Canon;
  origin: Origin;
  pitch: string;
  tone: Tone;
  set: SetId;
}

export const SERIES: readonly SeriesInfo[] = [
  { id: 'story', name: 'Story episodes', canon: 'PROPOSED', origin: 'owner', pitch: 'The seasons, in order.', tone: 'mystery', set: 'garage' },
  { id: 'trailer', name: 'Season trailers', canon: 'PROPOSED', origin: 'engine', pitch: 'One trailer per season: title, tagline, three moments, the season question.', tone: 'action', set: 'sky' },
  { id: 'invoice', name: 'The Invoice', canon: 'SKIT', origin: 'owner', pitch: 'One absurd line on the bill CHAGY will never pay.', tone: 'dry_comedy', set: 'lab' },
  { id: 'rates_it', name: 'PAKO Rates It', canon: 'SKIT', origin: 'owner', pitch: 'PAKO gives everyday things a score out of ten.', tone: 'dry_comedy', set: 'garage' },
  { id: 'garage_files', name: 'Garage Files', canon: 'PROPOSED', origin: 'owner', pitch: 'One object from the garage shelf. One question nobody answers.', tone: 'mystery', set: 'garage' },
  { id: 'frozen_frame', name: 'Frozen Frame', canon: 'SKIT', origin: 'owner', pitch: 'PAKO frozen mid-reach while a trend happens around him.', tone: 'dry_comedy', set: 'yawa' },
  { id: 'ask_merc', name: 'Ask the Merc', canon: 'SKIT', origin: 'owner', pitch: 'Fans ask. PAKO answers, sort of.', tone: 'dry_comedy', set: 'slice' },
  { id: 'shield_moments', name: 'Shield Moments', canon: 'CANON', origin: 'owner', pitch: 'Real PIXPAKO gameplay saves. Upload your own recording.', tone: 'action', set: 'yawa' },
  { id: 'countdown', name: 'Christmas Countdown', canon: 'PROPOSED', origin: 'owner', pitch: 'A post every day to 24 December.', tone: 'heartfelt', set: 'christmas' },
  { id: 'quiz', name: 'PAKO Quiz', canon: 'SKIT', origin: 'engine', pitch: 'One question about PAKO, three answers. Fans answer in the comments.', tone: 'mystery', set: 'garage' },
];

export const seriesInfo = (id: SeriesId): SeriesInfo => SERIES.find((s) => s.id === id) ?? SERIES[0]!;

/** A skit or series item: the material the planner turns into a timed script. */
export interface SeriesItem {
  id: string;
  series: SeriesId;
  canon: Canon;
  origin: Origin;
  tone: Tone;
  set: SetId;
  title: string;
  hook: Beat;
  setup?: Beat;
  turn: Beat;
  button: Beat;
  /** The joke or line this item spends (the ledger never repeats it). */
  joke: string;
  facts: readonly string[];
}

const skit = (x: Omit<SeriesItem, 'facts' | 'origin'> & { facts?: readonly string[]; origin?: Origin }): SeriesItem => ({
  ...x,
  facts: x.facts ?? [],
  origin: x.origin ?? 'engine',
});

// The Invoice: [line, button]. The first is the owner's own example; the rest are PAKOENGINE's.
const INVOICE_HOOKS = ['CHAGY. We need to talk.', 'New item on the bill.', 'Invoice update.', "Don't walk away, CHAGY.", 'Quick one, CHAGY.', 'I found your pen. I used it.'];
const INVOICE_BUTTONS = ['And this meeting.', 'Plus tax.', 'Adding it to the bill.', 'Payable by Christmas.', 'Non-refundable.', 'Itemised.', 'Compound interest.'];
const INVOICE_LINES: readonly string[] = [
  'One Christmas. One garage. Emotional damage.',
  'Thawing fee. Charged per degree.',
  'Frost in places I did not know I had.',
  'Half a second of footsteps I did not make.',
  'Snacks confiscated by squirrel: nine.',
  'Doorstop duty for one entire BIGBANG.',
  'Overtime for reaching.',
  'Shield rental, pizza box edition.',
  'Christmas lights I never got to untangle.',
  'One slice, extra cheese, gone cold. Twice.',
  'Being a statue. Unpaid internship.',
  'Snow inside my ears. Both ears.',
  'One tarp, emotionally compromised.',
  'Waiting room fees. The waiting room was me.',
  'A hum I can now hear in my sleep.',
  'Lost: one perfectly good December.',
  'Learning the word "anomaly". About myself.',
  'Being stared at by a laughing squirrel. Per hour.',
  'Missed carols. Estimated: all of them.',
  'Reaching for a switch. Indefinitely.',
  'Pockets full of frost. Handling charge.',
  'One countdown I did not ask for.',
  'Dry-cleaning, cosmic.',
  'The word "oops". Said by you. Billed by me.',
  'Re-learning how elbows work.',
  'One awkward thaw hug. Non-consensual. Appreciated.',
  'A New Year I watched through ice.',
  'Gift wrap I bought in advance. Expired.',
  'Your lab coffee. I tried it. Damages.',
  'Talking to myself. Billable, because I am a professional.',
  'Garage door repairs. Blast-related.',
  'My good mug. Frozen to my hand.',
  'One "don\'t" I should have listened to.',
  'Stasis shield polishing. Daily.',
  'Being front-left. Every single time.',
  'Snowballs absorbed on behalf of the squad.',
  'Christmas music, the long version.',
  'A beard of icicles. Removal fee.',
  'Watching you fix it. Supervisory fee.',
  'This invoice. The paper alone.',
  'Hearing "five more minutes". Six times.',
  'Remembering where I parked. Three years later.',
];
export const INVOICE_ITEMS: readonly SeriesItem[] = INVOICE_LINES.map((line, i) =>
  skit({
    id: `invoice.${i + 1}`,
    series: 'invoice',
    canon: 'SKIT',
    origin: i === 0 ? 'owner' : 'engine',
    tone: 'dry_comedy',
    set: i % 3 === 0 ? 'lab' : i % 3 === 1 ? 'garage' : 'yawa',
    title: `The Invoice #${i + 1}`,
    hook: beat('PAKO walks up to CHAGY holding a very long receipt.', 'PAKO', i === 0 ? 'CHAGY. We need to talk.' : INVOICE_HOOKS[i % INVOICE_HOOKS.length]!, { props: ['receipt'] }),
    setup: beat('CHAGY sighs and holds out a hand.', 'CHAGY', 'What now?', { props: ['receipt'] }),
    turn: beat('He reads the newest line, very seriously.', 'PAKO', line, { props: ['receipt'], onScreen: line.toUpperCase() }),
    button: beat('He adds one more line.', 'PAKO', i === 0 ? 'And this meeting.' : INVOICE_BUTTONS[i % INVOICE_BUTTONS.length]!, { props: ['receipt'] }),
    joke: line,
    facts: ['habit'],
  }),
);

// PAKO Rates It: [subject, score, verdict].
const RATES: readonly [string, number, string][] = [
  ['Snowballs', 3, 'Cold, fast and rude. I respect it.'],
  ["CHAGY's lab coffee", 2, 'Tastes like a warning label.'],
  ['Garage doors', 6, 'Good at keeping things in. Too good.'],
  ['Being frozen', 1, 'Zero legroom. Great view of one spot.'],
  ['Christmas sweaters', 9, 'Armour with reindeer on it.'],
  ['Squirrels', 4, 'Small. Organised. Laughing.'],
  ['Countdowns', 0, 'Nothing good has ever reached zero.'],
  ['Pizza crusts', 10, 'The handle of the slice. Respect the handle.'],
  ['Tarps', 5, 'Hides everything. Solves nothing.'],
  ['Shields', 10, 'The best way to say "after you".'],
  ['Doorbells', 7, 'Polite. Unless it rings by itself.'],
  ['Wrapping paper', 6, 'Holding things, but festive.'],
  ['Receipts', 10, 'Proof. Beautiful, long proof.'],
  ['Retirement', 8, 'Highly recommend. Still waiting to try it.'],
  ['Fireworks', 3, 'A countdown with extra steps.'],
  ['Snowmen', 7, 'Stands still for months. I relate.'],
  ['Alarm clocks', 2, 'A countdown that thinks it is helping.'],
  ['Hot cocoa', 9, 'Thaws you from the inside. No invoice.'],
  ['Group photos', 5, 'Fine if I am front-left.'],
  ['Mittens', 8, 'Small hands deserve warm hands.'],
  ['Santa hats', 6, 'Good hat. Bad at shielding.'],
  ['Buttons labelled "DO NOT"', 1, 'I have done my research.'],
  ['Leftovers', 9, 'Food that waited for you. Loyal.'],
  ['Sleds', 7, 'Downhill only. Like my December.'],
  ['Mondays', 6, 'At least they move.'],
];
export const RATES_ITEMS: readonly SeriesItem[] = RATES.map(([subject, score, verdict], i) =>
  skit({
    id: `rates.${i + 1}`,
    series: 'rates_it',
    canon: 'SKIT',
    tone: 'dry_comedy',
    set: i % 2 ? 'garage' : 'christmas',
    title: `PAKO Rates It: ${subject}`,
    hook: beat('PAKO faces the camera, unimpressed.', 'PAKO', `PAKO rates it. ${subject}.`, { onScreen: subject.toUpperCase() }),
    setup: beat('He considers it from every angle.', undefined, undefined, { pose: 'turn', onScreen: 'Thinking...' }),
    turn: beat('His verdict.', 'PAKO', verdict),
    button: beat('The score.', 'PAKO', `${score} out of 10.`, { onScreen: `${score}/10` }),
    joke: `rates:${subject}`,
  }),
);

// Garage Files: [object, what PAKO says, the question for the comments].
const FILES: readonly [string, string, string][] = [
  ['A single small mitten', 'Not mine. Not giving it away either.', 'Whose mitten is it?'],
  ['A compass that points at the garage', 'It worked fine until I brought it home.', 'What is it pointing at?'],
  ['A toy rocket with no paint', 'Holding it. For someone. Later.', 'Who is the rocket for?'],
  ['A calendar with every December circled', 'I like Decembers. I do not trust them.', 'What happens every December?'],
  ['A doorbell with no door', 'It rings sometimes. I do not answer.', 'Who rings it?'],
  ['A slice-shop napkin with a phone number', 'Not my handwriting. Not my number.', 'Whose number is it?'],
  ['A cracked mug, still a little frozen', 'It thawed slower than me.', 'How long was it frozen?'],
  ['A radio that only gets static', 'Some nights the static says my name.', 'Who is on the other end?'],
  ['A tarp folded very, very small', 'The first tarp. Retired, like me.', 'What was under it?'],
  ['An unopened Christmas card', 'I am not ready.', 'Should he open it?'],
  ['A lab badge with the photo scratched off', 'I did not scratch it. I do not think.', 'Whose badge was it?'],
  ['Footprints painted on the floor', 'So I know which ones are mine.', 'Whose are the other ones?'],
  ['A string of Christmas lights, untested', 'If they work, it is Christmas. If they do not, it is still Christmas.', 'Should he plug them in?'],
  ['A key with a tag that says "NOT YET"', 'It opens something. Not yet.', 'What does it open?'],
  ['A jar of exact change', 'For the tab. It is never enough.', 'How long is the tab?'],
  ['A photo of the squad, PAKO front-left', 'First photo I did not take for a job.', 'Where was it taken?'],
  ['An empty frame', 'Holding the spot.', 'What goes in the frame?'],
  ['A snow globe of the garage', 'Somebody made this before it happened.', 'Who made the snow globe?'],
  ['A child\'s drawing of a shield', 'Signed with a pinky print.', 'Who drew it?'],
  ['A second invoice, blank', 'For the things I owe. I am working up to it.', 'What would you put on it?'],
];
export const FILE_ITEMS: readonly SeriesItem[] = FILES.map(([object, said, question], i) =>
  skit({
    id: `files.${i + 1}`,
    series: 'garage_files',
    canon: 'PROPOSED',
    tone: i % 4 === 3 ? 'heartfelt' : 'mystery',
    set: 'garage',
    title: `Garage File #${String(i + 1).padStart(3, '0')}: ${object}`,
    hook: beat('A shelf in the garage. Close on one object.', 'PAKO', `Garage file ${i + 1}. ${object}.`, { onScreen: `FILE #${String(i + 1).padStart(3, '0')}`, props: ['tarp'] }),
    setup: beat('PAKO picks it up, turns it over, puts it back exactly where it was.', undefined, undefined, { pose: 'turn', props: ['tarp'] }),
    turn: beat('What PAKO will say about it.', 'PAKO', said, { props: ['tarp'] }),
    button: beat('The question stays on screen.', undefined, undefined, { onScreen: question, props: ['tarp'] }),
    joke: `file:${object}`,
    facts: ['garage'],
  }),
);

// Frozen Frame: [trend, what happens around frozen PAKO, PAKO's inner thought].
const FROZEN: readonly [string, string, string][] = [
  ['The mannequin challenge', 'Everyone freezes for the challenge. PAKO wins by default.', 'Undefeated. Unwillingly.'],
  ['Statue mime contest', 'A street mime gives up and tips PAKO instead.', 'Tips accepted. Adding it to my side of the bill.'],
  ['Coat-hook life hack', 'The squirrel hangs a tiny scarf on his outstretched arm.', 'I am a coat rack now. Career change.'],
  ['Ice-bucket challenge', 'Somebody pours a bucket of ice water on him. Nothing changes.', 'Amateurs.'],
  ['Hide and seek', 'Pip uses him as base.', 'Base is safe. I can confirm.'],
  ['Selfie spot', 'Tourists queue for photos next to the frozen merc.', 'Front-left in every photo. Good.'],
  ['Snowman building', 'Someone builds a snowman reaching the same way.', 'Finally, a colleague.'],
  ['Unboxing video', 'Someone unboxes a gift right in front of him.', 'Do not. Tell me. What it is.'],
  ['Dance trend', 'A dance crew performs a routine around him.', 'I am doing this dance. Internally.'],
  ['Countdown to New Year', 'Fireworks count down. He hates every number.', 'Not again. Not a countdown.'],
  ['Slow-motion replay', 'The squad replays his freeze in slow motion. It looks the same.', 'Thrilling content.'],
  ['Pet-the-statue luck', 'Visitors touch his boot for luck.', 'Luck fee, collected later.'],
  ['Hold-this challenge', 'Someone balances a pizza box on his reaching hand.', 'Holding it. Naturally.'],
  ['Silent disco', 'Headphones on everyone. One pair hangs on his ear.', 'It is a carol. It is always a carol.'],
  ['Tiny hat trend', 'The squirrel crowns him with a bottle-cap hat.', 'Dignity: holding.'],
];
export const FROZEN_ITEMS: readonly SeriesItem[] = FROZEN.map(([trend, visual, thought], i) =>
  skit({
    id: `frozen.${i + 1}`,
    series: 'frozen_frame',
    canon: 'SKIT',
    tone: 'dry_comedy',
    set: i % 2 ? 'yawa' : 'christmas',
    title: `Frozen Frame: ${trend}`,
    hook: beat('PAKO, frozen mid-reach, in public.', undefined, undefined, { onScreen: trend.toUpperCase(), pose: 'reach', props: ['bubble'] }),
    setup: beat(visual, undefined, undefined, { pose: 'reach', props: ['bubble'] }),
    turn: beat('Inside, PAKO has thoughts.', 'PAKO', thought, { pose: 'reach', props: ['bubble'] }),
    button: beat('He stays exactly like that.', undefined, undefined, { onScreen: 'Still reaching.', pose: 'reach', props: ['bubble'] }),
    joke: `frozen:${trend}`,
    facts: ['freeze'],
  }),
);

// Ask the Merc: [question, answer, tone]. Answers never resolve the open mysteries.
const ASKS: readonly [string, string, Tone][] = [
  ['Who hired you?', 'Next question.', 'mystery'],
  ['Do you miss the glory days?', 'I miss the days. The glory sent invoices.', 'heartfelt'],
  ['What was in the garage?', "Ask CHAGY. It's theirs.", 'dry_comedy'],
  ['Why the front-left?', 'Somebody has to stand there. It might as well be the one with the shield.', 'heartfelt'],
  ['Is the invoice real?', 'Every line. Notarised by me.', 'dry_comedy'],
  ['Will CHAGY ever pay?', 'No. That is not the point of an invoice.', 'dry_comedy'],
  ['What did the hum sound like?', 'Like me. On a bad day.', 'mystery'],
  ['Favourite slice?', "Whatever Mama Crust says I'm having.", 'dry_comedy'],
  ['Whose plate is by the window?', "I'll tell you when I know.", 'mystery'],
  ['Are you really retired?', 'Officially. Spiritually. Not physically.', 'dry_comedy'],
  ['Best thing about being thawed?', 'Elbows.', 'dry_comedy'],
  ['Are you scared of BIGBANG?', 'I respect anything that can count to zero that fast.', 'action'],
  ['Would you do it again?', 'Open the garage? ...Ask me next December.', 'mystery'],
  ['What do you hold onto?', 'Too much. Working on it.', 'heartfelt'],
  ['Any advice?', 'If your own voice says "don\'t", listen to it.', 'heartfelt'],
];
export const ASK_ITEMS: readonly SeriesItem[] = ASKS.map(([q, a, tone], i) =>
  skit({
    id: `ask.${i + 1}`,
    series: 'ask_merc',
    canon: 'SKIT',
    tone,
    set: 'slice',
    title: `Ask the Merc: ${q}`,
    hook: beat('A fan question on screen. PAKO reads it.', undefined, undefined, { onScreen: `ASK THE MERC: ${q}`, props: ['pizza'] }),
    setup: beat('He takes a slow bite of a slice.', undefined, undefined, { pose: 'turn', props: ['pizza'] }),
    turn: beat('His answer.', 'PAKO', a, { props: ['pizza'] }),
    button: beat('He slides the next question back across the table.', undefined, undefined, { onScreen: 'Ask yours in the comments.', props: ['pizza'] }),
    joke: `ask:${q}`,
  }),
);

// Shield Moments: CANON only. Uses the owner's real PIXPAKO gameplay recording; text only, no PROPOSED lines.
const SHIELD_TEXT: readonly [string, string][] = [
  ['Front-left.', 'Nothing gets past.'],
  ['Shield up.', 'Squad behind.'],
  ['Tank on duty.', 'Hold the line.'],
  ['Stasis Shield.', 'Everything stops here.'],
  ['Incoming.', 'Not today.'],
  ['One save.', 'Zero drama.'],
  ['Ranged and ready.', 'Front of the squad.'],
  ['Shield moment.', 'Play it yourself.'],
];
export const SHIELD_ITEMS: readonly SeriesItem[] = SHIELD_TEXT.map(([a, b], i) =>
  skit({
    id: `shield.${i + 1}`,
    series: 'shield_moments',
    canon: 'CANON',
    origin: 'owner',
    tone: 'action',
    set: 'yawa',
    title: `Shield Moments #${i + 1}`,
    hook: beat('Real PIXPAKO gameplay: the incoming hit.', undefined, undefined, { onScreen: a.toUpperCase(), pose: 'shield', props: ['shield'] }),
    turn: beat('The block.', undefined, undefined, { onScreen: b, pose: 'shield', props: ['shield'] }),
    button: beat('Replay of the save.', undefined, undefined, { onScreen: 'Shield Moments', pose: 'win' }),
    joke: `shield:${a}`,
    facts: ['shield', 'tank'],
  }),
);

// Christmas Countdown: one post per day, 1–24 December. [line, onScreen, set, tone].
const COUNTDOWN: readonly [string, SetId, Tone][] = [
  ["Twenty-three days to Christmas Eve. I'm not counting. I'm counting.", 'christmas', 'dry_comedy'],
  ['The garage door is closed. It stays closed.', 'garage', 'mystery'],
  ["Mama Crust put up her lights. They hum. Everything hums.", 'slice', 'dry_comedy'],
  ['Shopping list: lights, tape, one present for someone who noticed.', 'christmas', 'heartfelt'],
  ["Today's invoice: early decorations. Not mine. Billed anyway.", 'lab', 'dry_comedy'],
  ['Snow on the Yawa Zone. Some of it is still from that night.', 'yawa', 'mystery'],
  ['Pip wrote me a list. Item one: be there.', 'christmas', 'heartfelt'],
  ['Squirrel stole the advent chocolate. All of it. Including tomorrow.', 'garage', 'dry_comedy'],
  ['Sixteen days. The hum is quiet this year. Too quiet.', 'garage', 'mystery'],
  ['Shield drills with the squad. Front-left, as always.', 'yawa', 'action'],
  ['I wrapped a present. Then I put it in the HOLDING crate. Old habits.', 'garage', 'dry_comedy'],
  ['Halfway. I can still feel my elbows. Good sign.', 'christmas', 'dry_comedy'],
  ['Mercenary Row has one Christmas light. Nobody admits to putting it up.', 'row', 'mystery'],
  ['Ten days. CHAGY says the machine is off. I believe CHAGY. Mostly.', 'lab', 'mystery'],
  ['Hot cocoa: nine out of ten. The tenth point is for not being frozen.', 'slice', 'dry_comedy'],
  ['I practised saying "Merry Christmas" without adding it to the bill.', 'christmas', 'heartfelt'],
  ['A week to go. I bought tarps. Just in case.', 'garage', 'dry_comedy'],
  ['Snowball fight. I let them win. They did not need my help.', 'yawa', 'action'],
  ["Five days. Pip's plate is already by the window. Their plate, I mean.", 'christmas', 'heartfelt'],
  ['Four days. The doorbell rang. Nobody there. Again.', 'row', 'mystery'],
  ['Three days. I do not like countdowns. This one I like.', 'sky', 'heartfelt'],
  ['Two days. Shield polished. Sweater on. Garage locked.', 'garage', 'action'],
  ['One day. Last year I was reaching for a switch. This year, for a present.', 'christmas', 'heartfelt'],
  ["It's Christmas Eve. I'm staying away from the garage.", 'christmas', 'heartfelt'],
];
export const COUNTDOWN_ITEMS: readonly SeriesItem[] = COUNTDOWN.map(([line, set, tone], i) =>
  skit({
    id: `countdown.${i + 1}`,
    series: 'countdown',
    canon: 'PROPOSED',
    tone,
    set,
    title: `Christmas Countdown · December ${i + 1}`,
    hook: beat('A December day, wherever PAKO happens to be.', undefined, undefined, { onScreen: i === 23 ? 'CHRISTMAS EVE' : `${24 - i - 1} DAYS TO CHRISTMAS EVE`, props: i % 2 ? ['tree'] : [] }),
    turn: beat('PAKO says the line of the day.', 'PAKO', line, { props: i % 2 ? ['tree'] : [] }),
    button: beat('The calendar flips.', undefined, undefined, { onScreen: `DEC ${i + 1}`, props: ['countdown'] }),
    joke: `countdown:${i + 1}`,
    facts: ['want'],
  }),
);

/** All series items by series (story episodes are separate). */
export const SERIES_ITEMS: Readonly<Record<Exclude<SeriesId, 'story' | 'quiz' | 'trailer'>, readonly SeriesItem[]>> = {
  invoice: INVOICE_ITEMS,
  rates_it: RATES_ITEMS,
  garage_files: FILE_ITEMS,
  frozen_frame: FROZEN_ITEMS,
  ask_merc: ASK_ITEMS,
  shield_moments: SHIELD_ITEMS,
  countdown: COUNTDOWN_ITEMS,
};

/** PAKO Quiz items are built from facts with a quiz question; a fact's canon level carries over. */
export const QUIZ_ITEMS: readonly SeriesItem[] = FACTS.filter((f) => f.quiz).map((f, i) => {
  const quiz = f.quiz!;
  // Put the right answer in a different slot each time.
  const options = [quiz.wrong[0], quiz.wrong[1]];
  options.splice(i % 3, 0, quiz.a);
  const letters = ['A', 'B', 'C'];
  const right = letters[options.indexOf(quiz.a)]!;
  return skit({
    id: `quiz.${f.id}`,
    series: 'quiz',
    canon: f.canon === 'CANON' ? 'SKIT' : 'PROPOSED',
    tone: 'mystery',
    set: 'garage',
    title: `PAKO Quiz: ${quiz.q}`,
    hook: beat('The question, big on screen.', undefined, undefined, { onScreen: quiz.q, props: ['tarp'] }),
    setup: beat('Three answers.', undefined, undefined, { onScreen: options.map((o, k) => `${letters[k]}: ${o}`).join('   ') }),
    turn: beat('PAKO leans in.', 'PAKO', "Real fans know. Comment your letter.", { pose: 'turn' }),
    button: beat('The answer, for those who stay to the end.', undefined, undefined, { onScreen: `Answer: ${right}` }),
    joke: `quiz:${f.id}`,
    facts: [f.id],
  });
});

// ---- Duration structures, growth plan, guardrails ---------------------------------------------

export const DURATIONS: readonly { sec: number; label: string; structure: string }[] = [
  { sec: 8, label: '8 s', structure: 'One image, one line.' },
  { sec: 15, label: '15 s', structure: 'Hook 2 · turn 9 · button 4.' },
  { sec: 30, label: '30 s', structure: 'Hook 3 · setup 7 · turn 15 · cliffhanger 5.' },
  { sec: 60, label: '60 s', structure: 'Hook, setup, complication, choice, cliffhanger.' },
  { sec: 180, label: '3 min', structure: 'Compilation: recap, then 3 linked episodes.' },
  { sec: 300, label: '5 min', structure: 'Compilation: recap, then 4–5 linked episodes.' },
  { sec: 480, label: '8 min', structure: 'Compilation: recap, then 6 linked episodes.' },
];

export const GROWTH_STAGES: readonly { name: string; weeks: string; goal: string; moves: readonly string[] }[] = [
  {
    name: 'Stage 1 · Find the voice',
    weeks: 'Weeks 1–4',
    goal: 'Learn which PAKO lands: dry, sincere, or mysterious.',
    moves: ['Post daily: Christmas Countdown plus one skit.', 'Test 8 s and 15 s cuts of the same idea.', 'Keep the hook in the first 2 seconds.'],
  },
  {
    name: 'Stage 2 · Build the habit',
    weeks: 'Weeks 5–12',
    goal: 'Give fans a schedule they can predict.',
    moves: ['Story episodes on fixed days; skits fill the gaps.', 'End story posts on a mystery question.', 'Pin a "start here" compilation.'],
  },
  {
    name: 'Stage 3 · Invite others in',
    weeks: 'Months 4–6',
    goal: 'Turn viewers into contributors.',
    moves: ['Ask the Merc from real fan comments.', 'Shield Moments from players\' own saves (with permission).', 'PAKO Quiz with fan leaderboards.'],
  },
  {
    name: 'Stage 4 · Expand',
    weeks: 'Month 7+',
    goal: 'New formats and places once the voice is proven.',
    moves: ['Long compilations in 16:9.', 'New seasons, approved by the owner.', 'Translations once captions perform.'],
  },
];

export const METRICS: readonly { id: string; name: string; hint: string }[] = [
  { id: 'hold3', name: '3-second hold', hint: '% still watching at 3 s' },
  { id: 'completion', name: 'Completion', hint: '% who watched to the end' },
  { id: 'shares', name: 'Shares', hint: 'count' },
  { id: 'follows', name: 'Follows', hint: 'count' },
  { id: 'views', name: 'Views', hint: 'count' },
  { id: 'returning', name: 'Returning viewers', hint: '%' },
];

export const GUARDRAILS: readonly { id: string; text: string }[] = [
  { id: 'approve', text: 'A person approves every post before it goes out.' },
  { id: 'rights', text: 'Rights to the PAKO model are confirmed for this use.' },
  { id: 'trademark', text: 'Trademarks for PAKO and Pizzarophuges have been checked.' },
  { id: 'fake', text: 'No fake followers, fake views or fake reviews.' },
  { id: 'disclose', text: 'AI-generated video and voice are disclosed on every post.' },
  { id: 'family', text: 'Every post is family-safe.' },
  { id: 'music', text: 'Only owned or licensed music.' },
];

export const HASHTAGS = ['#PAKO', '#Pizzarophuges', '#PIXPAKO'];
