import {
  EPISODES,
  FACTS,
  HASHTAGS,
  MYSTERIES,
  QUIZ_ITEMS,
  SEASONS,
  SERIES_ITEMS,
  seriesInfo,
  type Beat,
  type Canon,
  type Episode,
  type Origin,
  type Pose,
  type Season,
  type PropId,
  type SeriesId,
  type SeriesItem,
  type SetId,
  type Speaker,
  type Tone,
} from './bible';

/**
 * Turns Story Bible material into timed scripts and posting batches. Pure functions: no DOM, no
 * storage; main.ts keeps the ledger and approvals in localStorage.
 */

export type Aspect = '9:16' | '16:9';
export type Cta = 'follow' | 'comment' | 'play';
export type Shot = 'wide' | 'close' | 'push' | 'low' | 'orbit' | 'dutch';
export type Sting = 'whoosh' | 'hit' | 'tick' | 'freeze' | 'bell' | 'hum' | 'button' | 'none';
export type BeatKind = 'title' | 'hook' | 'setup' | 'complication' | 'turn' | 'choice' | 'ending' | 'button' | 'recap' | 'outro';
export type Approval = 'approved' | 'needs_approval' | 'rejected';

/** The bible's config JSON (field names as in the bible). */
export interface Brief {
  engine: 'PAKOENGINE';
  season: number | null;
  episode_id: string | null;
  series: SeriesId;
  duration_sec: number;
  aspect: Aspect;
  language: string;
  tone: Tone | 'auto';
  allow_proposed: boolean;
  batch_size: number;
  cta: Cta;
  /** A specific series item (skits); empty picks the next unused one. */
  item_id?: string | null;
}

export const DEFAULT_BRIEF: Brief = {
  engine: 'PAKOENGINE',
  season: 1,
  episode_id: null,
  series: 'story',
  duration_sec: 15,
  aspect: '9:16',
  language: 'en',
  tone: 'auto',
  allow_proposed: false,
  batch_size: 14,
  cta: 'follow',
  item_id: null,
};

export interface Scene {
  start: number;
  end: number;
  kind: BeatKind;
  visual: string;
  set: SetId;
  pose: Pose;
  props: readonly PropId[];
  shot: Shot;
  line?: { who: Speaker; text: string };
  onScreen?: string;
  sting: Sting;
  /** Human-readable sound note for the JSON output. */
  sound: string;
  /** Episode tag shown in a corner during compilations. */
  tag?: string;
}

export interface Script {
  /** Material ids this post spends (episodes are "ep.1.1", series items keep their id). */
  items: string[];
  series: SeriesId;
  title: string;
  canon: Canon;
  origin: Origin;
  approval: Approval;
  tone: Tone;
  duration_sec: number;
  aspect: Aspect;
  cta: Cta;
  scenes: Scene[];
  caption: string;
  hashtags: string[];
  thumbnail: string;
  facts: string[];
  jokes: string[];
}

/** What has been posted. Keeps batches from repeating episodes, jokes or invoice lines. */
export interface Ledger {
  used: Record<string, string>;
  jokes: string[];
  tones: Tone[];
  facts: string[];
}

export const emptyLedger = (): Ledger => ({ used: {}, jokes: [], tones: [], facts: [] });

export type Approvals = Record<string, 'approved' | 'rejected'>;

// ---- Material ---------------------------------------------------------------------------------

/** Anything the planner can turn into a post: a story episode or a series item. */
export interface Material {
  id: string;
  series: SeriesId;
  canon: Canon;
  origin: Origin;
  tone: Tone;
  set: SetId;
  title: string;
  joke: string;
  facts: readonly string[];
  episode?: Episode;
  item?: SeriesItem;
  /** Other material this one quotes (a trailer quotes its season's episodes); approval covers them too. */
  sources?: readonly string[];
}

export const episodeMaterial = (e: Episode): Material => ({
  id: `ep.${e.id}`,
  series: 'story',
  canon: e.canon,
  origin: e.origin,
  tone: e.tone,
  set: e.set,
  title: `S${e.season} E${e.id.split('.')[1]} · ${e.title}`,
  joke: e.invoice ? `invoice:${e.invoice}` : `ep:${e.id}`,
  facts: e.facts,
  episode: e,
});

export const itemMaterial = (x: SeriesItem): Material => ({
  id: x.id,
  series: x.series,
  canon: x.canon,
  origin: x.origin,
  tone: x.tone,
  set: x.set,
  title: x.title,
  // Invoice lines share the ledger with the episodes' invoice lines.
  joke: x.series === 'invoice' ? `invoice:${x.joke}` : x.joke,
  facts: x.facts,
  item: x,
});

/** Story-shaped series: one episode (or trailer) per post, six beats. */
export const isEpisodic = (series: SeriesId): boolean => series === 'story' || series === 'trailer';

const lineBeat = (e: Episode): Beat => {
  const b = [e.hook, e.complication, e.turn, e.setup, e.choice].find((x) => x.line) ?? e.hook;
  return { ...b, set: b.set ?? e.set };
};

/**
 * A season trailer as a six-beat episode: title card, tagline, three moments from the season (never
 * the finale's ending), and the season question.
 */
/** The three episodes a season trailer quotes: the first, the middle and the one before the finale. */
function trailerPicks(season: Season): [Episode, Episode, Episode] {
  const eps = EPISODES.filter((e) => e.season === season.n);
  const first = eps[0]!;
  return [first, eps[Math.floor(eps.length / 2)] ?? first, eps[Math.max(0, eps.length - 2)] ?? first];
}

export function trailerEpisode(season: Season): Episode {
  const eps = EPISODES.filter((e) => e.season === season.n);
  const [first, mid, late] = trailerPicks(season);
  const allCanon = eps.every((e) => e.canon === 'CANON');
  return {
    id: `${season.n}.0`,
    season: season.n,
    title: `Season ${season.n} trailer`,
    canon: allCanon ? 'CANON' : 'PROPOSED',
    origin: season.origin,
    draftedBeats: true,
    tone: season.tone,
    set: season.set,
    hook: { visual: `Title card over the ${season.set} set.`, onScreen: `SEASON ${season.n} · ${season.title.toUpperCase()}`, set: season.set, pose: 'idle' },
    setup: { visual: season.logline, onScreen: season.tagline, set: season.set, pose: 'turn' },
    complication: lineBeat(first),
    turn: lineBeat(mid),
    choice: lineBeat(late),
    ending: { visual: 'The season question, held on screen.', onScreen: season.question, set: season.set, pose: 'idle' },
    facts: [],
  };
}

export const trailerMaterial = (season: Season): Material => {
  const e = trailerEpisode(season);
  return {
    id: `trailer.${season.n}`,
    series: 'trailer',
    canon: e.canon,
    origin: e.origin,
    tone: e.tone,
    set: e.set,
    title: `Season ${season.n} trailer · ${season.title}`,
    joke: `trailer:${season.n}`,
    facts: [],
    episode: e,
    sources: [...new Set(trailerPicks(season).map((x) => `ep.${x.id}`))],
  };
};

export function materialFor(series: SeriesId): Material[] {
  if (series === 'story') return EPISODES.map(episodeMaterial);
  if (series === 'trailer') return SEASONS.map(trailerMaterial);
  if (series === 'quiz') return QUIZ_ITEMS.map(itemMaterial);
  return SERIES_ITEMS[series].map(itemMaterial);
}

export function findMaterial(id: string): Material | undefined {
  if (id.startsWith('trailer.')) {
    const season = SEASONS.find((x) => `trailer.${x.n}` === id);
    return season && trailerMaterial(season);
  }
  if (id.startsWith('ep.')) {
    const e = EPISODES.find((x) => `ep.${x.id}` === id);
    return e && episodeMaterial(e);
  }
  const all = [...Object.values(SERIES_ITEMS).flat(), ...QUIZ_ITEMS];
  const x = all.find((i) => i.id === id);
  return x && itemMaterial(x);
}

/**
 * Whether material may go out:
 *  - CANON always; SKIT unless the owner rejected it.
 *  - PROPOSED only with allow_proposed on and the owner's approval.
 */
export function approvalOf(m: Pick<Material, 'id' | 'canon'> & { sources?: readonly string[] }, approvals: Approvals, allowProposed: boolean): Approval {
  const a = approvals[m.id];
  if (a === 'rejected') return 'rejected';
  const own: Approval = m.canon === 'CANON' || m.canon === 'SKIT' ? 'approved' : allowProposed && a === 'approved' ? 'approved' : 'needs_approval';
  if (own !== 'approved' || !m.sources?.length) return own;
  // Quoting material counts as using it: a trailer is only as approved as the episodes it shows.
  const inner = m.sources.map((id) => findMaterial(id)).filter((x): x is Material => !!x).map((x) => approvalOf(x, approvals, allowProposed));
  return inner.includes('rejected') ? 'rejected' : inner.includes('needs_approval') ? 'needs_approval' : 'approved';
}

export const usable = (m: Material, approvals: Approvals, allowProposed: boolean): boolean =>
  approvalOf(m, approvals, allowProposed) === 'approved';

/** One click: approve every PROPOSED item written by the owner (engine drafts stay pending). */
export function approveOwnerBible(approvals: Approvals): Approvals {
  const next = { ...approvals };
  for (const s of ['story', 'trailer', 'garage_files', 'countdown', 'quiz', 'invoice', 'rates_it', 'frozen_frame', 'ask_merc', 'shield_moments'] as SeriesId[]) {
    for (const m of materialFor(s)) if (m.canon === 'PROPOSED' && m.origin === 'owner' && next[m.id] !== 'rejected') next[m.id] = 'approved';
  }
  return next;
}

// ---- Timing -----------------------------------------------------------------------------------

/** PAKO speaks slowly and dry: about 2.4 words a second, plus a short breath. */
export const speakSeconds = (text: string): number => text.split(/\s+/).filter(Boolean).length / 2.4 + 0.35;

/** On-screen text needs reading time too (about 4 words a second, at least a second). */
const readSeconds = (text: string): number => Math.max(1, text.split(/\s+/).filter(Boolean).length / 4);

interface Slot {
  kind: BeatKind;
  beat: Beat;
  dur: number;
  tag?: string;
}

const need = (s: Slot): number => Math.max(s.beat.line ? speakSeconds(s.beat.line.text) : 0, s.beat.onScreen ? readSeconds(s.beat.onScreen) : 0, 0.8);

/**
 * Keeps the bible's structure but lets a scene borrow time from scenes with slack, so a line is
 * never cut off. The total length never changes.
 */
export function fitSlots(slots: Slot[]): Slot[] {
  const out = slots.map((s) => ({ ...s }));
  for (let i = 0; i < out.length; i++) {
    let short = need(out[i]!) - out[i]!.dur;
    if (short <= 0) continue;
    for (let pass = 0; pass < 2 && short > 0.01; pass++) {
      for (let j = 0; j < out.length && short > 0.01; j++) {
        if (j === i) continue;
        // Prefer the neighbours first.
        if (pass === 0 && Math.abs(j - i) > 1) continue;
        const slack = out[j]!.dur - need(out[j]!);
        if (slack <= 0.05) continue;
        const take = Math.min(slack, short);
        out[j]!.dur -= take;
        out[i]!.dur += take;
        short -= take;
      }
    }
  }
  return out;
}

const SHOTS: Record<BeatKind, Shot> = {
  title: 'wide',
  recap: 'wide',
  hook: 'push',
  setup: 'wide',
  complication: 'dutch',
  turn: 'close',
  choice: 'orbit',
  ending: 'wide',
  button: 'close',
  outro: 'low',
};

function shotFor(kind: BeatKind, tone: Tone, beat: Beat, i: number): Shot {
  if (beat.pose === 'reach' && (kind === 'hook' || kind === 'ending')) return 'orbit';
  if (beat.pose === 'shield') return 'low';
  if (tone === 'action' && kind === 'complication') return 'low';
  if (tone === 'heartfelt' && kind === 'complication') return 'close';
  if (tone === 'dry_comedy' && kind === 'button') return i % 2 ? 'close' : 'push';
  return SHOTS[kind];
}

function stingFor(kind: BeatKind, tone: Tone, beat: Beat): Sting {
  if (beat.props?.includes('countdown')) return 'tick';
  if (beat.pose === 'reach' && (kind === 'turn' || kind === 'choice' || kind === 'ending' || kind === 'hook')) return 'freeze';
  if (kind === 'hook' || kind === 'title' || kind === 'recap') return 'whoosh';
  if (kind === 'turn') return tone === 'mystery' ? 'hum' : 'hit';
  if (kind === 'button' || kind === 'ending') return tone === 'dry_comedy' ? 'button' : tone === 'heartfelt' ? 'bell' : 'hit';
  if (beat.props?.includes('tree')) return 'bell';
  return 'none';
}

const STING_NOTE: Record<Sting, string> = {
  whoosh: 'whoosh in',
  hit: 'low hit',
  tick: 'countdown tick',
  freeze: 'ice freeze',
  bell: 'soft bell',
  hum: 'the hum',
  button: 'comedy button',
  none: '',
};

function toScenes(slots: Slot[], tone: Tone, fallbackSet: SetId, offset = 0): Scene[] {
  let t = offset;
  return fitSlots(slots).map((s, i) => {
    const start = t;
    t += s.dur;
    const sting = stingFor(s.kind, tone, s.beat);
    const scene: Scene = {
      start: round(start),
      end: round(t),
      kind: s.kind,
      visual: s.beat.visual,
      set: s.beat.set ?? fallbackSet,
      pose: s.beat.pose ?? 'idle',
      props: s.beat.props ?? [],
      shot: shotFor(s.kind, tone, s.beat, i),
      sting,
      sound: [`${tone.replace('_', ' ')} bed`, STING_NOTE[sting]].filter(Boolean).join(' + '),
    };
    if (s.beat.line) scene.line = s.beat.line;
    if (s.beat.onScreen) scene.onScreen = s.beat.onScreen;
    if (s.tag) scene.tag = s.tag;
    return scene;
  });
}

const round = (n: number): number => Math.round(n * 100) / 100;

// ---- Structures -------------------------------------------------------------------------------

/** The strongest single line of an episode for the 7–10 s format. */
function bestLine(e: Episode): Beat {
  const withLine = [e.hook, e.choice, e.ending, e.complication, e.setup, e.turn].find((b) => b.line);
  return { ...e.hook, line: withLine?.line, onScreen: e.title.toUpperCase() };
}

function episodeSlots(e: Episode, dur: number): Slot[] {
  if (dur <= 10) return [{ kind: 'hook', beat: bestLine(e), dur }];
  if (dur <= 20) {
    // Hook 2 / turn 9 / button 4, scaled to the chosen length.
    const k = dur / 15;
    return [
      { kind: 'hook', beat: e.hook, dur: 2 * k },
      { kind: 'complication', beat: e.complication, dur: 4.5 * k },
      { kind: 'turn', beat: e.choice.line ? e.choice : e.turn, dur: 4.5 * k },
      { kind: 'ending', beat: e.ending, dur: 4 * k },
    ];
  }
  if (dur <= 40) {
    const k = dur / 30;
    return [
      { kind: 'hook', beat: e.hook, dur: 3 * k },
      { kind: 'setup', beat: e.setup, dur: 7 * k },
      { kind: 'complication', beat: e.complication, dur: 5 * k },
      { kind: 'turn', beat: e.turn, dur: 5 * k },
      { kind: 'choice', beat: e.choice, dur: 5 * k },
      { kind: 'ending', beat: e.ending, dur: 5 * k },
    ];
  }
  const k = dur / 60;
  return [
    { kind: 'hook', beat: e.hook, dur: 5 * k },
    { kind: 'setup', beat: e.setup, dur: 12 * k },
    { kind: 'complication', beat: e.complication, dur: 15 * k },
    { kind: 'turn', beat: e.turn, dur: 8 * k },
    { kind: 'choice', beat: e.choice, dur: 10 * k },
    { kind: 'ending', beat: e.ending, dur: 10 * k },
  ];
}

function itemSlots(x: SeriesItem, dur: number): Slot[] {
  if (dur <= 10) {
    const b = x.turn.line ? x.turn : x.hook;
    return [{ kind: 'hook', beat: { ...b, onScreen: b.onScreen ?? x.hook.onScreen }, dur }];
  }
  if (dur <= 20) {
    const k = dur / 15;
    return [
      { kind: 'hook', beat: x.hook, dur: 2 * k },
      { kind: 'turn', beat: x.turn, dur: 9 * k },
      { kind: 'button', beat: x.button, dur: 4 * k },
    ];
  }
  const k = dur / 30;
  const setup: Beat = x.setup ?? { visual: seriesInfo(x.series).pitch, onScreen: x.title, set: x.set };
  return [
    { kind: 'hook', beat: x.hook, dur: 3 * k },
    { kind: 'setup', beat: setup, dur: 7 * k },
    { kind: 'turn', beat: x.turn, dur: 15 * k },
    { kind: 'button', beat: x.button, dur: 5 * k },
  ];
}

/** 60 s skits: one hook, three items, one button (the bible's hook/setup/complication/choice/cliffhanger). */
function tripleSlots(items: SeriesItem[], dur: number): Slot[] {
  const k = dur / 60;
  const [a, b, c] = items as [SeriesItem, SeriesItem, SeriesItem];
  return [
    { kind: 'hook', beat: a.hook, dur: 5 * k },
    { kind: 'setup', beat: a.turn, dur: 14 * k },
    { kind: 'complication', beat: b.turn, dur: 14 * k },
    { kind: 'choice', beat: c.turn, dur: 17 * k },
    { kind: 'button', beat: c.button, dur: 10 * k },
  ];
}

export const isCompilation = (dur: number): boolean => dur >= 120;

/** How many linked pieces a compilation holds (3–6). */
export const compilationCount = (dur: number): number => Math.max(3, Math.min(6, Math.round((dur - 20) / 60)));

// ---- Scripts ----------------------------------------------------------------------------------

const SERIES_TAG: Record<SeriesId, string> = {
  story: '#PAKOStory',
  trailer: '#PAKOTrailer',
  invoice: '#TheInvoice',
  rates_it: '#PAKORatesIt',
  garage_files: '#GarageFiles',
  frozen_frame: '#FrozenFrame',
  ask_merc: '#AskTheMerc',
  shield_moments: '#ShieldMoments',
  countdown: '#ChristmasCountdown',
  quiz: '#PAKOQuiz',
};

const TONE_TAG: Record<Tone, string> = { dry_comedy: '#comedy', mystery: '#mystery', action: '#action', heartfelt: '#christmas' };

function ctaText(cta: Cta, m: Material, ok: (x: Material) => boolean = () => true): string {
  if (m.series === 'trailer') {
    const season = SEASONS.find((x) => x.n === m.episode!.season)!;
    if (cta === 'play') return 'Play PAKO free in PIXPAKO.';
    if (cta === 'comment') return `${season.question} Tell us in the comments.`;
    return `Season ${season.n} starts now. Follow for Episode 1.`;
  }
  if (cta === 'play') return 'Play PAKO free in PIXPAKO.';
  if (cta === 'comment') {
    const mystery = m.episode?.mystery && MYSTERIES.find((x) => x.id === m.episode!.mystery)?.question;
    if (mystery) return `${mystery} Tell us in the comments.`;
    if (m.series === 'invoice') return 'What should go on the invoice next? Comment below.';
    if (m.series === 'rates_it') return 'What should PAKO rate next?';
    if (m.series === 'quiz') return 'Comment your letter.';
    return 'Tell us in the comments.';
  }
  if (m.episode) {
    // Only name the next episode if it may go out; never tease an unapproved draft.
    const next = EPISODES[EPISODES.indexOf(m.episode) + 1];
    return next && ok(episodeMaterial(next)) ? `Follow for S${next.season} E${next.id.split('.')[1]}: ${next.title}.` : 'Follow for the next episode.';
  }
  return 'Follow for tomorrow’s.';
}

function captionFor(m: Material, cta: Cta, ok: (x: Material) => boolean): string {
  if (m.series === 'trailer') {
    const season = SEASONS.find((x) => x.n === m.episode!.season)!;
    return `${m.title}. ${season.tagline} ${ctaText(cta, m, ok)}`;
  }
  const label = m.canon === 'SKIT' ? ' (skit, not canon)' : '';
  if (m.episode) {
    const s = SEASONS.find((x) => x.n === m.episode!.season);
    return `${m.title}${s ? ` · ${s.title}` : ''}. ${m.episode.hook.line?.text ?? m.episode.hook.onScreen ?? m.episode.hook.visual} ${ctaText(cta, m, ok)}`;
  }
  const line = m.item?.turn.line?.text ?? m.item?.turn.onScreen ?? '';
  return `${m.title}${label}. ${line} ${ctaText(cta, m, ok)}`.replace(/\s+/g, ' ').trim();
}

function thumbnailFor(m: Material): string {
  if (m.series === 'trailer') return `SEASON ${m.episode!.season}: ${(SEASONS.find((x) => x.n === m.episode!.season)?.title ?? '').toUpperCase()}`;
  if (m.episode) return `${m.episode.title.toUpperCase()} · EP ${m.episode.id}`;
  if (m.series === 'invoice') return `THE INVOICE ${m.title.split('#')[1] ? `#${m.title.split('#')[1]}` : ''}`.trim();
  if (m.series === 'quiz') return m.item?.hook.onScreen ?? m.title;
  if (m.series === 'countdown') return m.item?.hook.onScreen ?? m.title;
  return m.title.replace(/^[^:]+:\s*/, '').toUpperCase();
}

/** The strictest canon level of a set of materials (CANON < SKIT < PROPOSED for safety). */
function strictest(ms: Material[]): Canon {
  if (ms.some((m) => m.canon === 'PROPOSED')) return 'PROPOSED';
  if (ms.some((m) => m.canon === 'SKIT')) return 'SKIT';
  return 'CANON';
}

function worstApproval(ms: Material[], approvals: Approvals, allowProposed: boolean): Approval {
  const all = ms.map((m) => approvalOf(m, approvals, allowProposed));
  return all.includes('rejected') ? 'rejected' : all.includes('needs_approval') ? 'needs_approval' : 'approved';
}

/** Builds a timed script for one or more materials of the same series. */
export function buildScript(ms: Material[], brief: Brief, approvals: Approvals = {}): Script {
  if (!ms.length) throw new Error('Nothing to build: no material selected.');
  const first = ms[0]!;
  const dur = Math.max(6, Math.min(600, brief.duration_sec));
  const tone = brief.tone === 'auto' ? first.tone : brief.tone;
  const ok = (x: Material): boolean => usable(x, approvals, brief.allow_proposed);
  let scenes: Scene[];

  if (ms.length > 1 && isCompilation(dur)) {
    // Recap card, then each piece with its own structure, then an outro with the CTA.
    const intro = 8;
    const outro = 6;
    const per = (dur - intro - outro) / ms.length;
    const recap: Beat = {
      visual: 'Title card over the first set.',
      onScreen: first.episode ? `Previously, on PAKO: ${first.episode.hook.visual}` : seriesInfo(first.series).name,
      set: first.set,
    };
    scenes = toScenes([{ kind: 'recap', beat: recap, dur: intro }], tone, first.set);
    let t = intro;
    for (const m of ms) {
      const slots = m.episode ? episodeSlots(m.episode, per) : itemSlots(m.item!, per);
      const tag = m.series === 'trailer' ? m.title : m.episode ? `EP ${m.episode.id} · ${m.episode.title}` : m.title;
      slots[0] = { ...slots[0]!, tag };
      scenes.push(...toScenes(slots.map((s) => ({ ...s, tag })), m.tone, m.set, t));
      t += per;
    }
    scenes.push(...toScenes([{ kind: 'outro', beat: { visual: 'PAKO, front and centre.', onScreen: ctaText(brief.cta, ms[ms.length - 1]!, ok), pose: 'win', set: first.set }, dur: outro }], tone, first.set, t));
  } else if (ms.length >= 3 && !first.episode && dur > 40) {
    scenes = toScenes(tripleSlots(ms.slice(0, 3).map((m) => m.item!), dur), tone, first.set);
  } else {
    const slots = first.episode ? episodeSlots(first.episode, dur) : itemSlots(first.item!, dur);
    scenes = toScenes(slots, tone, first.set);
  }
  // The last scene ends exactly on the duration.
  const last = scenes[scenes.length - 1]!;
  last.end = dur;

  const facts = [...new Set(ms.flatMap((m) => m.facts))];
  const title = ms.length > 1 ? (first.episode ? `PAKO · ${first.title} to ${ms[ms.length - 1]!.title.split(' · ')[1] ?? ''}` : `${seriesInfo(first.series).name} · ${ms.length} in one`) : first.title;
  const canon = strictest(ms);
  return {
    items: ms.map((m) => m.id),
    series: first.series,
    title,
    canon,
    origin: ms.some((m) => m.origin === 'engine') ? 'engine' : 'owner',
    approval: worstApproval(ms, approvals, brief.allow_proposed),
    tone,
    duration_sec: dur,
    aspect: brief.aspect,
    cta: brief.cta,
    scenes,
    caption: `${captionFor(first, brief.cta, ok)}${ms.length > 1 ? ` (${ms.length} parts)` : ''}`,
    hashtags: [...HASHTAGS, SERIES_TAG[first.series], TONE_TAG[tone], ...(canon === 'SKIT' ? ['#skit'] : [])],
    thumbnail: ms.length > 1 && first.episode ? `PAKO: ${seriesTitle(first.episode.season).toUpperCase()}` : thumbnailFor(first),
    facts,
    jokes: ms.map((m) => m.joke),
  };
}

const seriesTitle = (season: number): string => SEASONS.find((s) => s.n === season)?.title ?? `Season ${season}`;

// ---- Picking material -------------------------------------------------------------------------

/** Not posted yet. Skits must also not repeat a spent joke; episodes are tracked by id. */
const fresh = (m: Material, ledger: Ledger): boolean => !ledger.used[m.id] && (isEpisodic(m.series) || !ledger.jokes.includes(m.joke));

/**
 * Story episodes go out strictly in order. Episodes the current settings exclude on purpose
 * (PROPOSED with allow_proposed off, or rejected) are skipped; an episode that is merely waiting
 * for approval holds the line, so later episodes never jump ahead of it.
 */
function nextStory(ledger: Ledger, approvals: Approvals, allowProposed: boolean, season?: number | null): Material | undefined {
  for (const m of materialFor('story')) {
    if (season && m.episode!.season < season) continue;
    if (!fresh(m, ledger)) continue;
    const a = approvalOf(m, approvals, allowProposed);
    if (a === 'rejected' || (m.canon === 'PROPOSED' && !allowProposed)) continue;
    return a === 'approved' ? m : undefined;
  }
  return undefined;
}

/** Up to `count` story episodes in order, each the next one after the last (same rules as nextStory). */
function storyRun(ledger: Ledger, approvals: Approvals, allowProposed: boolean, season: number | null | undefined, count: number): Material[] {
  const work: Ledger = { ...ledger, used: { ...ledger.used } };
  const out: Material[] = [];
  while (out.length < count) {
    const m = nextStory(work, approvals, allowProposed, season);
    if (!m) break;
    out.push(m);
    work.used[m.id] = 'planned';
  }
  return out;
}

/** The next unposted, usable material of a series (story: the next episode in order). */
export function nextMaterial(series: SeriesId, ledger: Ledger, approvals: Approvals, allowProposed: boolean, season?: number | null): Material | undefined {
  if (series === 'story') return nextStory(ledger, approvals, allowProposed, season);
  return materialFor(series).find((m) => usable(m, approvals, allowProposed) && fresh(m, ledger));
}

/** Picks the material for a brief: the chosen episode or item, else the next fresh ones. */
export function pickForBrief(brief: Brief, ledger: Ledger, approvals: Approvals): Material[] {
  const allow = brief.allow_proposed;
  if (brief.series === 'story' && brief.episode_id) {
    const m = findMaterial(`ep.${brief.episode_id}`);
    if (!m) return [];
    if (!isCompilation(brief.duration_sec)) return [m];
    // A compilation starting at the chosen episode: the next linked episodes in order.
    const list = materialFor('story');
    const from = list.findIndex((x) => x.id === m.id);
    return list.slice(from).filter((x) => x.id === m.id || usable(x, approvals, allow)).slice(0, compilationCount(brief.duration_sec));
  }
  if (brief.item_id) {
    const m = findMaterial(brief.item_id);
    if (!m) return [];
    if (isEpisodic(m.series) && !isCompilation(brief.duration_sec)) return [m];
    const more = brief.duration_sec > 40 ? Math.max(isCompilation(brief.duration_sec) ? compilationCount(brief.duration_sec) : 3, 1) : 1;
    if (more === 1) return [m];
    const rest = materialFor(m.series).filter((x) => x.id !== m.id && usable(x, approvals, allow) && fresh(x, ledger));
    return [m, ...rest].slice(0, more);
  }
  const count = isCompilation(brief.duration_sec) ? compilationCount(brief.duration_sec) : brief.duration_sec > 40 && !isEpisodic(brief.series) ? 3 : 1;
  if (brief.series === 'story') return storyRun(ledger, approvals, allow, brief.season, count);
  return materialFor(brief.series).filter((m) => usable(m, approvals, allow) && fresh(m, ledger)).slice(0, count);
}

// ---- Batches ----------------------------------------------------------------------------------

export interface BatchPost {
  date: string;
  slot: number;
  script: Script;
}

export interface BatchOptions {
  series: SeriesId[];
  startDate: Date;
  postsPerDay: 1 | 2;
}

const iso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Christmas Countdown day for a date: 1–24 in December, else null. */
export const countdownDay = (d: Date): number | null => (d.getMonth() === 11 && d.getDate() <= 24 ? d.getDate() : null);

/** True when adding `tone` at the end of `history` would make three of the same tone in a row. */
export const breaksToneRule = (history: readonly Tone[], tone: Tone): boolean =>
  history.length >= 2 && history[history.length - 1] === tone && history[history.length - 2] === tone;

/**
 * Plans a posting batch:
 *  - story episodes in order, skits fill the gaps (pattern: story, skit, skit);
 *  - a Christmas Countdown post every day from 1 to 24 December (when the series is on);
 *  - never repeats an episode, joke or invoice line (the ledger plus this batch);
 *  - no tone more than twice in a row;
 *  - with allow_proposed off, only CANON and SKIT material.
 * Each post uses its material's own tone, so the tone rule can hold.
 */
export function planBatch(brief: Brief, ledger: Ledger, approvals: Approvals, opts: BatchOptions): BatchPost[] {
  const work: Ledger = { used: { ...ledger.used }, jokes: [...ledger.jokes], tones: [...ledger.tones], facts: [...ledger.facts] };
  const skitSeries = opts.series.filter((s) => s !== 'story' && s !== 'countdown' && s !== 'trailer');
  const wantTrailer = opts.series.includes('trailer');
  const wantStory = opts.series.includes('story');
  const wantCountdown = opts.series.includes('countdown');
  const posts: BatchPost[] = [];
  const day = new Date(opts.startDate.getFullYear(), opts.startDate.getMonth(), opts.startDate.getDate());
  let rotation = 0;
  let pattern = 0;
  const brief1 = { ...brief, tone: 'auto' as const };

  const spend = (m: Material): void => {
    work.used[m.id] = 'planned';
    work.jokes.push(m.joke);
    work.tones.push(m.tone);
  };

  const pickSkit = (avoid: (t: Tone) => boolean): Material | undefined => {
    for (let k = 0; k < skitSeries.length; k++) {
      const s = skitSeries[(rotation + k) % skitSeries.length]!;
      const options = materialFor(s).filter((m) => usable(m, approvals, brief.allow_proposed) && fresh(m, work));
      const m = options.find((x) => !avoid(x.tone));
      if (m) {
        rotation = (rotation + k + 1) % Math.max(1, skitSeries.length);
        return m;
      }
    }
    return undefined;
  };

  let guard = 0;
  while (posts.length < brief.batch_size && guard++ < brief.batch_size * 4 + 10) {
    const date = iso(day);
    const cd = countdownDay(day);
    let slot = 0;
    // The countdown post leads its day.
    let countdown: Material | undefined;
    if (wantCountdown && cd) {
      const m = findMaterial(`countdown.${cd}`);
      if (m && usable(m, approvals, brief.allow_proposed) && fresh(m, work)) countdown = m;
    }
    if (countdown) {
      // Respect the tone rule: if the countdown would be third in a row, it still goes out (it is
      // tied to the date), and the post before it was already chosen to avoid this where possible.
      posts.push({ date, slot: slot++, script: buildScript([countdown], brief1, approvals) });
      spend(countdown);
      countdown = undefined;
    }
    while (slot < opts.postsPerDay && posts.length < brief.batch_size) {
      // Look ahead to tomorrow's countdown so this post does not set up three in a row.
      const tomorrow = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
      const nextCd = wantCountdown && slot === opts.postsPerDay - 1 ? countdownDay(tomorrow) : null;
      const nextTone = nextCd ? findMaterial(`countdown.${nextCd}`)?.tone : undefined;
      const avoid = (t: Tone): boolean =>
        breaksToneRule(work.tones, t) || (nextTone !== undefined && work.tones[work.tones.length - 1] === t && nextTone === t);
      let m: Material | undefined;
      if (wantStory && pattern % 3 === 0) {
        const story = nextMaterial('story', work, approvals, brief.allow_proposed, brief.season);
        // A new season opens with its trailer.
        const trailer = story && wantTrailer && story.episode!.id.endsWith('.1') ? findMaterial(`trailer.${story.episode!.season}`) : undefined;
        if (trailer && usable(trailer, approvals, brief.allow_proposed) && fresh(trailer, work) && !avoid(trailer.tone)) {
          m = trailer;
          pattern--; // the episode itself still gets this story slot next time
        } else if (story && !avoid(story.tone)) m = story;
      }
      m ??= pickSkit(avoid);
      // Out of fresh skits with a safe tone: fall back to the next story episode if safe.
      if (!m && wantStory) {
        const story = nextMaterial('story', work, approvals, brief.allow_proposed, brief.season);
        if (story && !avoid(story.tone)) m = story;
      }
      if (!m) break;
      pattern++;
      posts.push({ date, slot: slot++, script: buildScript(pickWith(m, brief1, work, approvals), brief1, approvals) });
      for (const id of posts[posts.length - 1]!.script.items) {
        const used = findMaterial(id);
        if (used && !work.used[id]) {
          work.used[id] = 'planned';
          work.jokes.push(used.joke);
        }
      }
      work.tones.push(m.tone);
      work.used[m.id] = 'planned';
      if (!work.jokes.includes(m.joke)) work.jokes.push(m.joke);
    }
    day.setDate(day.getDate() + 1);
    if (!skitSeries.length && !wantStory && !wantCountdown) break;
  }
  return posts;
}

/** For 60 s skits and compilations: the material plus the next fresh ones of its series. */
function pickWith(m: Material, brief: Brief, ledger: Ledger, approvals: Approvals): Material[] {
  if (isEpisodic(m.series)) {
    if (!isCompilation(brief.duration_sec)) return [m];
    if (m.series === 'story') {
      const rest = storyRun({ ...ledger, used: { ...ledger.used, [m.id]: 'planned' } }, approvals, brief.allow_proposed, brief.season, compilationCount(brief.duration_sec) - 1);
      return [m, ...rest];
    }
    const list = materialFor(m.series).filter((x) => x.id === m.id || (usable(x, approvals, brief.allow_proposed) && fresh(x, ledger)));
    const from = list.findIndex((x) => x.id === m.id);
    return list.slice(from, from + compilationCount(brief.duration_sec));
  }
  const count = isCompilation(brief.duration_sec) ? compilationCount(brief.duration_sec) : brief.duration_sec > 40 ? 3 : 1;
  if (count === 1) return [m];
  const rest = materialFor(m.series).filter((x) => x.id !== m.id && usable(x, approvals, brief.allow_proposed) && fresh(x, ledger));
  return rest.length >= count - 1 ? [m, ...rest.slice(0, count - 1)] : [m];
}

/** Records a posted script in the ledger (episodes, jokes, tone, facts). */
export function recordPost(ledger: Ledger, script: Script, date = new Date()): Ledger {
  const used = { ...ledger.used };
  for (const id of script.items) used[id] = iso(date);
  return {
    used,
    jokes: [...new Set([...ledger.jokes, ...script.jokes])],
    tones: [...ledger.tones, script.tone].slice(-20),
    facts: [...new Set([...ledger.facts, ...script.facts])],
  };
}

/** How much of PAKO the audience has seen: facts posted out of all facts usable now. */
export function loreCoverage(ledger: Ledger, allowProposed: boolean): { known: number; total: number; next: string[] } {
  const usableFacts = FACTS.filter((f) => f.canon === 'CANON' || allowProposed);
  const known = usableFacts.filter((f) => ledger.facts.includes(f.id)).length;
  return { known, total: usableFacts.length, next: usableFacts.filter((f) => !ledger.facts.includes(f.id)).slice(0, 3).map((f) => f.text) };
}

/** The output record for one post, in the bible's format. */
export function outputJson(script: Script, brief: Brief, extra: { voice: string; music: string; aiDisclosure: string }): Record<string, unknown> {
  return {
    config: { ...brief, item_id: undefined, series: script.series, duration_sec: script.duration_sec, tone: script.tone },
    title: script.title,
    canon_level: script.canon,
    origin: script.origin === 'engine' ? 'PAKOENGINE draft' : 'Story Bible',
    approval_status: script.approval,
    scenes: script.scenes.map((s) => ({
      start: s.start,
      end: s.end,
      beat: s.kind,
      visual: s.visual,
      set: s.set,
      shot: s.shot,
      dialogue: s.line ? `${s.line.who}: ${s.line.text}` : null,
      on_screen_text: s.onScreen ?? null,
      sound: s.sound,
    })),
    caption: `${script.caption} ${extra.aiDisclosure}`.trim(),
    hashtags: script.hashtags,
    thumbnail_text: script.thumbnail,
    voice: extra.voice,
    music: extra.music,
    facts_shown: script.facts,
  };
}
