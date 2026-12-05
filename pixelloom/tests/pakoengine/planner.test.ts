import { describe, expect, it } from 'vitest';
import { CAST, EPISODES, FACTS, INVOICE_ITEMS, MYSTERIES, SEASONS, SERIES_ITEMS, VOICE_LINES } from '../../src/pakoengine/bible';
import {
  DEFAULT_BRIEF,
  approvalOf,
  approveOwnerBible,
  breaksToneRule,
  buildScript,
  compilationCount,
  countdownDay,
  emptyLedger,
  episodeMaterial,
  findMaterial,
  fitSlots,
  loreCoverage,
  materialFor,
  outputJson,
  pickForBrief,
  planBatch,
  recordPost,
  speakSeconds,
  trailerEpisode,
  type Brief,
} from '../../src/pakoengine/planner';

const brief = (b: Partial<Brief> = {}): Brief => ({ ...DEFAULT_BRIEF, ...b });
const ep = (id: string) => episodeMaterial(EPISODES.find((e) => e.id === id)!);

describe('Story Bible data', () => {
  it('has the owner seasons in order plus the engine expansion', () => {
    const ids = EPISODES.map((e) => e.id);
    expect(ids.slice(0, 7)).toEqual(['1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7']);
    expect(ids.filter((i) => i.startsWith('2.'))).toHaveLength(6);
    expect(ids.filter((i) => i.startsWith('3.'))).toHaveLength(6);
    expect(EPISODES.filter((e) => e.season >= 4).every((e) => e.origin === 'engine' && e.canon === 'PROPOSED')).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps the owner hook and ending for 1.1', () => {
    const e = EPISODES[0]!;
    expect(e.hook.line?.text).toBe("I don't do jobs anymore.");
    expect(e.ending.onScreen).toBe('The tarp moves.');
  });

  it('only references facts that exist', () => {
    const ids = new Set(FACTS.map((f) => f.id));
    for (const e of EPISODES) for (const f of e.facts) expect(ids.has(f), `${e.id}: ${f}`).toBe(true);
    for (const list of Object.values(SERIES_ITEMS)) for (const x of list) for (const f of x.facts) expect(ids.has(f), `${x.id}: ${f}`).toBe(true);
  });

  it('CANON episodes show only CANON facts and no PROPOSED voice lines', () => {
    const canonFacts = new Set(FACTS.filter((f) => f.canon === 'CANON').map((f) => f.id));
    const proposedLines = VOICE_LINES.filter((v) => v.canon === 'PROPOSED').map((v) => v.text);
    for (const e of EPISODES.filter((x) => x.canon === 'CANON')) {
      for (const f of e.facts) expect(canonFacts.has(f), `${e.id}: ${f}`).toBe(true);
      const lines = [e.hook, e.setup, e.complication, e.turn, e.choice, e.ending].map((b) => b.line?.text ?? '');
      for (const l of proposedLines) expect(lines).not.toContain(l);
      expect(e.invoice).toBeUndefined();
    }
  });

  it('uses the three CANON lines in the CANON episodes', () => {
    const all = EPISODES.filter((e) => e.canon === 'CANON').flatMap((e) => [e.hook, e.setup, e.complication, e.turn, e.choice, e.ending].map((b) => b.line?.text));
    for (const v of VOICE_LINES.filter((x) => x.canon === 'CANON')) expect(all).toContain(v.text);
  });

  it('never resolves an open mystery: no answer to "who hired him" anywhere', () => {
    expect(MYSTERIES.map((m) => m.id)).toEqual(expect.arrayContaining(['hired', 'plate', 'voice']));
    const text = JSON.stringify([EPISODES, FACTS]).toLowerCase();
    expect(text).not.toMatch(/hired by|the client (is|was)|the plate (is|was|belongs)|plate belongs|maru (is|was) waiting for (a|an|the|her|his|its) |paid (it|the tab|his tab) was|tab was paid by/);
    // Every open mystery keeps coming back, so the audience keeps asking.
    for (const m of MYSTERIES) expect(EPISODES.filter((e) => e.mystery === m.id).length, m.id).toBeGreaterThanOrEqual(2);
  });

  it('has unique invoice lines, and the owner example first', () => {
    const lines = INVOICE_ITEMS.map((i) => i.joke);
    expect(new Set(lines).size).toBe(lines.length);
    expect(INVOICE_ITEMS[0]!.origin).toBe('owner');
    expect(INVOICE_ITEMS.length).toBeGreaterThanOrEqual(40);
    expect(SERIES_ITEMS.countdown).toHaveLength(24);
  });

  it('Shield Moments are CANON and say no PROPOSED lines', () => {
    for (const x of SERIES_ITEMS.shield_moments) {
      expect(x.canon).toBe('CANON');
      expect([x.hook, x.turn, x.button].some((b) => b.line)).toBe(false);
    }
  });
});

describe('Seasons 1–10', () => {
  it('has ten seasons with a full spine', () => {
    expect(SEASONS.map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const x of SEASONS) for (const k of ['title', 'logline', 'tagline', 'theme', 'arc', 'question'] as const) expect(x[k].length, `S${x.n} ${k}`).toBeGreaterThan(3);
    expect(SEASONS.filter((x) => x.origin === 'engine').map((x) => x.n)).toEqual([4, 5, 6, 7, 8, 9, 10]);
  });

  it('gives Seasons 4–10 six episodes each, numbered in order', () => {
    for (let n = 4; n <= 10; n++) expect(EPISODES.filter((e) => e.season === n).map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6].map((k) => `${n}.${k}`));
  });

  it('mixes vibes within every season', () => {
    for (const x of SEASONS) expect(new Set(EPISODES.filter((e) => e.season === x.n).map((e) => e.tone)).size, `S${x.n}`).toBeGreaterThanOrEqual(2);
  });

  it('introduces its new cast as PAKOENGINE drafts', () => {
    for (const name of ['ONE', 'Old Brass']) expect(CAST.find((c) => c.name === name)).toMatchObject({ canon: 'PROPOSED', origin: 'engine' });
  });

  it('builds a trailer per season that never shows the finale ending', () => {
    for (const x of SEASONS) {
      const t = trailerEpisode(x);
      const finale = EPISODES.filter((e) => e.season === x.n).at(-1)!;
      expect(t.hook.onScreen).toContain(`SEASON ${x.n}`);
      expect(t.ending.onScreen).toBe(x.question);
      expect(JSON.stringify([t.complication, t.turn, t.choice])).not.toContain(JSON.stringify(finale.ending.line ?? finale.ending.onScreen ?? '¤'));
    }
    const s = buildScript([findMaterial('trailer.6')!], brief({ duration_sec: 30, cta: 'follow' }));
    expect(s.series).toBe('trailer');
    expect(s.approval).toBe('needs_approval');
    expect(s.scenes[s.scenes.length - 1]!.end).toBe(30);
    expect(s.thumbnail).toBe('SEASON 6: THE LAST SECOND');
    expect(s.caption).toContain('Season 6 starts now');
  });
});

describe('regressions', () => {
  const allApproved = (): Record<string, 'approved'> => {
    const a: Record<string, 'approved'> = {};
    for (const m of [...materialFor('story'), ...materialFor('trailer')]) a[m.id] = 'approved';
    return a;
  };

  it('a season filter never falls back to earlier seasons', () => {
    // Allow PROPOSED off: Season 5 has no CANON episodes, so there is nothing to make.
    expect(pickForBrief(brief({ season: 5 }), emptyLedger(), {})).toEqual([]);
    expect(pickForBrief(brief({ season: 5, allow_proposed: true }), emptyLedger(), allApproved()).map((m) => m.id)).toEqual(['ep.5.1']);
  });

  it('an episode waiting for approval holds the episodes after it', () => {
    const a = allApproved();
    delete a['ep.4.2'];
    const ledger = { ...emptyLedger(), used: { 'ep.4.1': '2027-01-01' } };
    expect(pickForBrief(brief({ season: 4, allow_proposed: true }), ledger, a)).toEqual([]);
    // Rejected episodes are skipped on purpose.
    expect(pickForBrief(brief({ season: 4, allow_proposed: true }), ledger, { ...a, 'ep.4.2': 'rejected' } as never).map((m) => m.id)).toEqual(['ep.4.3']);
  });

  it('a trailer is only as approved as the episodes it quotes', () => {
    const a = allApproved();
    expect(approvalOf(findMaterial('trailer.6')!, a, true)).toBe('approved');
    delete a['ep.6.4'];
    expect(approvalOf(findMaterial('trailer.6')!, a, true)).toBe('needs_approval');
    expect(approvalOf(findMaterial('trailer.6')!, { ...a, 'ep.6.1': 'rejected' } as never, true)).toBe('rejected');
  });

  it('never teases an unapproved next episode in the caption', () => {
    const a: Record<string, 'approved'> = { 'ep.3.6': 'approved' };
    const s = buildScript([findMaterial('ep.3.6')!], brief({ allow_proposed: true }), a);
    expect(s.caption).not.toContain('Holding Pattern');
    expect(s.caption).toContain('Follow for the next episode.');
    const s2 = buildScript([findMaterial('ep.3.6')!], brief({ allow_proposed: true }), { ...a, 'ep.4.1': 'approved' });
    expect(s2.caption).toContain('S4 E1: Holding Pattern');
  });

  it('episode invoice lines never repeat an Invoice skit line', () => {
    const skits = new Set(INVOICE_ITEMS.map((i) => i.joke));
    for (const e of EPISODES) if (e.invoice) expect(skits.has(e.invoice), e.id).toBe(false);
    const lines = EPISODES.flatMap((e) => (e.invoice ? [e.invoice] : []));
    expect(new Set(lines).size).toBe(lines.length);
  });

  it('posting an Invoice skit does not block a story episode', () => {
    const ledger = recordPost(emptyLedger(), buildScript([findMaterial('invoice.1')!], brief()));
    const posts = planBatch(brief({ batch_size: 12, allow_proposed: true }), ledger, allApproved(), { series: ['story', 'ask_merc', 'quiz'], startDate: new Date(2027, 0, 5), postsPerDay: 2 });
    const story = posts.filter((p) => p.script.series === 'story').map((p) => p.script.items[0]);
    expect(story.slice(0, 2)).toEqual(['ep.1.1', 'ep.1.2']);
  });
});

describe('approvals', () => {
  it('CANON and SKIT are usable, PROPOSED needs allow_proposed and approval', () => {
    expect(approvalOf(ep('1.7'), {}, false)).toBe('approved');
    expect(approvalOf(findMaterial('invoice.2')!, {}, false)).toBe('approved');
    expect(approvalOf(ep('1.1'), {}, true)).toBe('needs_approval');
    expect(approvalOf(ep('1.1'), { 'ep.1.1': 'approved' }, false)).toBe('needs_approval');
    expect(approvalOf(ep('1.1'), { 'ep.1.1': 'approved' }, true)).toBe('approved');
    expect(approvalOf(findMaterial('invoice.2')!, { 'invoice.2': 'rejected' }, true)).toBe('rejected');
  });

  it('approving the owner bible leaves engine drafts pending', () => {
    const a = approveOwnerBible({});
    expect(a['ep.1.1']).toBe('approved');
    expect(a['ep.4.1']).toBeUndefined();
    expect(a['countdown.1']).toBeUndefined(); // countdown lines are PAKOENGINE's
  });
});

describe('scripts', () => {
  it.each([8, 15, 30, 60])('a %i s story script fills the duration exactly', (d) => {
    const s = buildScript([ep('1.1')], brief({ duration_sec: d }));
    expect(s.scenes[0]!.start).toBe(0);
    expect(s.scenes[s.scenes.length - 1]!.end).toBe(d);
    for (let i = 1; i < s.scenes.length; i++) expect(s.scenes[i]!.start).toBeCloseTo(s.scenes[i - 1]!.end, 1);
  });

  it('follows the bible structures', () => {
    expect(buildScript([ep('1.1')], brief({ duration_sec: 8 })).scenes).toHaveLength(1);
    const s15 = buildScript([findMaterial('invoice.1')!], brief({ duration_sec: 15 }));
    expect(s15.scenes.map((s) => s.kind)).toEqual(['hook', 'turn', 'button']);
    expect(s15.scenes.map((s) => s.line?.text)).toEqual(['CHAGY. We need to talk.', 'One Christmas. One garage. Emotional damage.', 'And this meeting.']);
    // Close to the bible's 2 / 9 / 4 split (lines may borrow a little time).
    expect(s15.scenes[1]!.end - s15.scenes[1]!.start).toBeGreaterThan(7);
    const s30 = buildScript([findMaterial('invoice.1')!], brief({ duration_sec: 30 }));
    expect(s30.scenes.map((s) => s.kind)).toEqual(['hook', 'setup', 'turn', 'button']);
    const s60 = buildScript([ep('1.1')], brief({ duration_sec: 60 }));
    expect(s60.scenes.map((s) => s.kind)).toEqual(['hook', 'setup', 'complication', 'turn', 'choice', 'ending']);
  });

  it('gives every line enough time to be spoken', () => {
    for (const e of EPISODES) {
      for (const d of [15, 30, 60]) {
        const s = buildScript([episodeMaterial(e)], brief({ duration_sec: d }));
        for (const sc of s.scenes) if (sc.line && d >= 30) expect(sc.end - sc.start, `${e.id} ${d}s ${sc.line.text}`).toBeGreaterThanOrEqual(speakSeconds(sc.line.text) - 0.01);
      }
    }
  });

  it('fitSlots keeps the total length', () => {
    const slots = fitSlots([
      { kind: 'hook', beat: { visual: '', line: { who: 'PAKO', text: 'one two three four five six seven eight nine ten' } }, dur: 2 },
      { kind: 'turn', beat: { visual: '' }, dur: 9 },
    ]);
    expect(slots[0]!.dur + slots[1]!.dur).toBeCloseTo(11);
    expect(slots[0]!.dur).toBeGreaterThan(4);
  });

  it('builds compilations of 3–6 linked episodes with a recap', () => {
    expect(compilationCount(180)).toBe(3);
    expect(compilationCount(480)).toBe(6);
    const ms = pickForBrief(brief({ duration_sec: 300, episode_id: '1.1', allow_proposed: true }), emptyLedger(), approveOwnerBible({}));
    expect(ms.map((m) => m.id)).toEqual(['ep.1.1', 'ep.1.2', 'ep.1.3', 'ep.1.4', 'ep.1.5'].slice(0, compilationCount(300)));
    const s = buildScript(ms, brief({ duration_sec: 300, aspect: '16:9' }));
    expect(s.scenes[0]!.kind).toBe('recap');
    expect(s.scenes[s.scenes.length - 1]!.kind).toBe('outro');
    expect(s.scenes[s.scenes.length - 1]!.end).toBe(300);
  });

  it('labels skits and adds the series hashtag', () => {
    const s = buildScript([findMaterial('rates.1')!], brief({ duration_sec: 15 }));
    expect(s.canon).toBe('SKIT');
    expect(s.caption).toContain('skit, not canon');
    expect(s.hashtags).toEqual(expect.arrayContaining(['#PAKO', '#PAKORatesIt', '#skit']));
  });

  it('writes the bible output format', () => {
    const s = buildScript([ep('1.7')], brief({ duration_sec: 30 }));
    const j = outputJson(s, brief(), { voice: 'none', music: 'synth', aiDisclosure: 'AI-assisted video.' });
    expect(j).toMatchObject({ title: s.title, canon_level: 'CANON', approval_status: 'approved', thumbnail_text: s.thumbnail });
    expect((j.scenes as unknown[]).length).toBe(s.scenes.length);
    expect(String(j.caption)).toContain('AI-assisted');
  });
});

describe('batches and ledger', () => {
  const start = new Date(2026, 11, 2);

  it('with allow_proposed off uses only CANON and SKIT material', () => {
    const posts = planBatch(brief({ batch_size: 20 }), emptyLedger(), {}, { series: ['story', 'invoice', 'rates_it', 'ask_merc', 'quiz', 'garage_files', 'countdown'], startDate: start, postsPerDay: 1 });
    expect(posts).toHaveLength(20);
    for (const p of posts) expect(['CANON', 'SKIT']).toContain(p.script.canon);
    const story = posts.filter((p) => p.script.series === 'story').map((p) => p.script.items[0]);
    expect(story).toEqual(['ep.1.7', 'ep.3.1', 'ep.3.4']);
  });

  it('keeps story in order, never repeats, and never runs a tone three times', () => {
    const approvals = approveOwnerBible({});
    for (const id of materialFor('countdown').map((m) => m.id)) approvals[id] = 'approved';
    const posts = planBatch(brief({ batch_size: 40, allow_proposed: true }), emptyLedger(), approvals, {
      series: ['story', 'invoice', 'rates_it', 'frozen_frame', 'ask_merc', 'countdown', 'quiz'],
      startDate: start,
      postsPerDay: 2,
    });
    expect(posts).toHaveLength(40);
    const items = posts.flatMap((p) => p.script.items);
    expect(new Set(items).size).toBe(items.length);
    const jokes = posts.flatMap((p) => p.script.jokes);
    expect(new Set(jokes).size).toBe(jokes.length);
    const story = posts.filter((p) => p.script.series === 'story').map((p) => p.script.items[0]!);
    const order = EPISODES.map((e) => `ep.${e.id}`);
    expect([...story].sort((a, b) => order.indexOf(a) - order.indexOf(b))).toEqual(story);
    const tones = posts.map((p) => p.script.tone);
    let runs = 0;
    for (let i = 2; i < tones.length; i++) if (tones[i] === tones[i - 1] && tones[i] === tones[i - 2]) runs++;
    expect(runs).toBe(0);
    // A countdown post every day from 2 to 21 December.
    const cds = posts.filter((p) => p.script.series === 'countdown');
    expect(cds[0]!.script.items[0]).toBe('countdown.2');
    expect(cds.every((p) => p.slot === 0)).toBe(true);
  });

  it('stops short rather than break the tone rule', () => {
    // Only dry comedy available: two in a row, then nothing safe is left.
    const posts = planBatch(brief({ batch_size: 6 }), emptyLedger(), {}, { series: ['invoice', 'rates_it'], startDate: start, postsPerDay: 1 });
    expect(posts).toHaveLength(2);
  });

  it('opens each season with its trailer', () => {
    const approvals: Record<string, 'approved'> = {};
    for (const m of [...materialFor('story'), ...materialFor('trailer')]) approvals[m.id] = 'approved';
    const posts = planBatch(brief({ batch_size: 30, allow_proposed: true, season: 4 }), emptyLedger(), approvals, {
      series: ['story', 'trailer', 'invoice', 'ask_merc', 'quiz', 'rates_it'],
      startDate: new Date(2027, 0, 5),
      postsPerDay: 2,
    });
    const ids = posts.map((p) => p.script.items[0]!);
    const t4 = ids.indexOf('trailer.4');
    expect(t4).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf('ep.4.1')).toBeGreaterThan(t4);
    for (const t of ids.filter((i) => i.startsWith('trailer.'))) {
      const n = t.split('.')[1];
      const premiere = ids.indexOf(`ep.${n}.1`);
      if (premiere >= 0) expect(premiere).toBeGreaterThan(ids.indexOf(t));
    }
  });

  it('respects the ledger', () => {
    let ledger = emptyLedger();
    const first = buildScript([findMaterial('invoice.1')!], brief());
    ledger = recordPost(ledger, first, start);
    // The same line inside an episode is also spent (3.2 uses it as its invoice line).
    const posts = planBatch(brief({ batch_size: 5 }), ledger, {}, { series: ['invoice'], startDate: start, postsPerDay: 1 });
    expect(posts.map((p) => p.script.items[0])).not.toContain('invoice.1');
    expect(ledger.facts).toContain('habit');
    expect(breaksToneRule(['action', 'action'], 'action')).toBe(true);
    expect(breaksToneRule(['action', 'mystery'], 'action')).toBe(false);
  });

  it('counts countdown days to 24 December', () => {
    expect(countdownDay(new Date(2026, 11, 5))).toBe(5);
    expect(countdownDay(new Date(2026, 11, 25))).toBeNull();
    expect(countdownDay(new Date(2026, 10, 30))).toBeNull();
  });

  it('tracks lore coverage', () => {
    const l = recordPost(emptyLedger(), buildScript([ep('1.7')], brief()), start);
    const c = loreCoverage(l, false);
    expect(c.known).toBe(4);
    expect(c.total).toBe(FACTS.filter((f) => f.canon === 'CANON').length);
  });
});
