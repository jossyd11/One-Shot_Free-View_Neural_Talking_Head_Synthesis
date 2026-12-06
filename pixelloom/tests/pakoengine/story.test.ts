import { describe, expect, it } from 'vitest';
import * as BIBLE from '../../src/pakoengine/bible';
import { EPISODES, SEASONS } from '../../src/pakoengine/bible';
import { CRAFT } from '../../src/pakoengine/craft';
import { DEFAULT_BRIEF, MAX_SHOT_SEC, approveOwnerBible, buildScript, episodeMaterial, findMaterial, materialFor, outputJson, planBatch, emptyLedger, type Brief, type Script } from '../../src/pakoengine/planner';
import * as STORY from '../../src/pakoengine/story';
import { ARCS, THREADS, WORLD_RULES } from '../../src/pakoengine/story';
import { checkCopy, type CopyKind } from '../../src/pakoengine/style';

const brief = (b: Partial<Brief> = {}): Brief => ({ ...DEFAULT_BRIEF, ...b });
const ep = (id: string) => episodeMaterial(EPISODES.find((e) => e.id === id)!);
const order = (id: string): number => EPISODES.findIndex((e) => e.id === id);
const allApproved = (): Record<string, 'approved'> => Object.fromEntries([...materialFor('story'), ...materialFor('trailer')].map((m) => [m.id, 'approved' as const]));

describe('story layer', () => {
  it('has writing notes for every episode, with short hooks', () => {
    for (const e of EPISODES) {
      const c = CRAFT[e.id];
      expect(c, e.id).toBeDefined();
      for (const h of c!.hooks) expect(h.split(/\s+/).length, `${e.id}: ${h}`).toBeLessThanOrEqual(8);
      expect(c!.question.endsWith('?'), e.id).toBe(true);
    }
    expect(Object.keys(CRAFT)).toHaveLength(EPISODES.length);
  });

  it('keeps CANON episodes canon in their writing notes too', () => {
    const proposedWords = /\b(pip|invoice|hum|knot|maru|mama crust|half a second|holding|squirrel|tab)\b/i;
    for (const e of EPISODES.filter((x) => x.canon === 'CANON')) {
      const text = JSON.stringify(CRAFT[e.id]);
      expect(text, e.id).not.toMatch(proposedWords);
      expect(text, e.id).not.toMatch(/\bONE\b/); // the character, not the number
    }
  });

  it('threads point at real episodes, plant before they pay, and mysteries never pay off', () => {
    for (const t of THREADS) {
      const idx = t.beats.map((b) => order(b.ep));
      for (const [k, i] of idx.entries()) expect(i, `${t.id} ${t.beats[k]!.ep}`).toBeGreaterThanOrEqual(0);
      expect([...idx].sort((a, b) => a - b), t.id).toEqual(idx);
      expect(t.beats[0]!.role, t.id).toBe('plant');
      if (t.kind === 'payoff') expect(t.beats.at(-1)!.role, t.id).toBe('payoff');
      else expect(t.beats.some((b) => b.role === 'payoff'), t.id).toBe(false);
    }
  });

  it('every season plants or pays at least three threads', () => {
    for (const s of SEASONS) {
      const n = THREADS.flatMap((t) => t.beats).filter((b) => b.ep.startsWith(`${s.n}.`)).length;
      expect(n, `S${s.n}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('world rules and arcs point at real episodes and characters', () => {
    for (const r of WORLD_RULES) expect(order(r.shownIn), r.id).toBeGreaterThanOrEqual(0);
    expect(ARCS.map((a) => a.who)).toEqual(expect.arrayContaining(['PAKO', 'CHAGY', 'Pip', 'ONE', 'MARU']));
  });

  it('never answers an open mystery, in any layer', () => {
    const text = JSON.stringify([EPISODES, CRAFT, STORY]).toLowerCase();
    expect(text).not.toMatch(/hired by|the client (is|was)|the plate (is|was|belongs)|plate belongs|maru (is|was) waiting for (a|an|the|her|his|its) |tab was paid by|the half-second runs (forward|backward)/);
  });
});

describe('copy check', () => {
  const kindFor = (path: string): CopyKind => (/\.line\.text$/.test(path) ? 'line' : /onScreen|hooks|\.text$|\.name$/.test(path) ? 'screen' : 'prose');

  it('passes on every line of the bible, the writing notes and the story layer', () => {
    const issues: string[] = [];
    const walk = (v: unknown, path: string): void => {
      if (typeof v === 'string') for (const i of checkCopy(v, kindFor(path))) issues.push(`${path}: ${i.rule} "${i.found}"`);
      else if (Array.isArray(v)) v.forEach((x, k) => walk(x, `${path}[${k}]`));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    walk({ ...BIBLE }, 'bible');
    walk(CRAFT, 'craft');
    walk({ ...STORY }, 'story');
    expect(issues).toEqual([]);
  });

  it('flags generic copy', () => {
    expect(checkCopy('Get ready for an EPIC journey!!! 🔥🔥').map((i) => i.rule)).toEqual(expect.arrayContaining(['grand word', 'hype word', 'emoji', 'exclamation marks']));
    expect(checkCopy("Don't forget to like and subscribe").map((i) => i.rule)).toContain('begging CTA');
    expect(checkCopy('#a #b #c #d #e #f').map((i) => i.rule)).toContain('too many hashtags');
    expect(checkCopy('"I don\'t do jobs anymore."\n\nPAKO · Part 1')).toEqual([]);
  });

  it('passes on every generated caption and pinned comment', () => {
    const a = { ...approveOwnerBible({}), ...allApproved() };
    const scripts: Script[] = [];
    for (const s of ['story', 'trailer', 'invoice', 'rates_it', 'garage_files', 'frozen_frame', 'ask_merc', 'shield_moments', 'countdown', 'quiz'] as const)
      for (const m of materialFor(s)) for (const cta of ['follow', 'comment', 'play'] as const) scripts.push(buildScript([m], brief({ cta, allow_proposed: true, duration_sec: 30 }), a));
    const bad = scripts.flatMap((s) => [...checkCopy(s.caption), ...checkCopy(s.pinned)].map((i) => `${s.title}: ${i.rule} "${i.found}"`));
    expect(bad).toEqual([]);
    for (const s of scripts) expect(s.hashtags.length, s.title).toBeLessThanOrEqual(5);
  });
});

describe('edited like a real short', () => {
  it('opens on the chosen hook line', () => {
    for (const h of [0, 1, 2]) {
      const s = buildScript([ep('1.1')], brief({ duration_sec: 15, hook: h }));
      expect(s.scenes[0]!.onScreen).toBe(CRAFT['1.1']!.hooks[h]);
      expect(s.hook).toBe(h);
    }
  });

  it('cold opens show the decisive image first, then rewind; its line lands later', () => {
    const s = buildScript([ep('1.6')], brief({ duration_sec: 30, allow_proposed: true }), allApproved());
    expect(s.scenes[0]!.kind).toBe('cold_open');
    expect(s.scenes[0]!.line).toBeUndefined();
    expect(s.scenes[1]!.transition).toBe('rewind');
    expect(s.scenes.find((x) => x.kind === 'choice')!.line?.text).toBe("I'll be quick.");
    expect(s.scenes.at(-1)!.end).toBe(30);
  });

  it('60 s episodes recap the previous episode only when it may go out', () => {
    const with60 = buildScript([ep('1.2')], brief({ duration_sec: 60, allow_proposed: true }), allApproved());
    expect(with60.scenes[0]!.kind).toBe('previously');
    expect(with60.scenes[0]!.transition).toBe('previously');
    const noPrev = buildScript([ep('1.2')], brief({ duration_sec: 60, allow_proposed: true }), { 'ep.1.2': 'approved' });
    expect(noPrev.scenes[0]!.kind).not.toBe('previously');
    expect(with60.scenes.at(-1)!.end).toBe(60);
  });

  it('no camera set-up holds longer than the pacing limit in shorts', () => {
    for (const e of EPISODES) {
      for (const d of [15, 30, 60]) {
        const s = buildScript([episodeMaterial(e)], brief({ duration_sec: d, allow_proposed: true }), allApproved());
        for (const sc of s.scenes) {
          const marks = [sc.start, ...(sc.cuts ?? []).map((c) => c.at), sc.end];
          for (let k = 1; k < marks.length; k++) expect(marks[k]! - marks[k - 1]!, `${e.id} ${d}s ${sc.kind}`).toBeLessThanOrEqual(MAX_SHOT_SEC + 0.05);
          for (const c of sc.cuts ?? []) if (c.shot === 'insert') expect(sc.props).toContain(c.focus);
          const seq = [sc.shot, ...(sc.cuts ?? []).map((c) => c.shot)];
          for (let k = 1; k < seq.length; k++) if (seq[k] !== 'insert') expect(seq[k], `${e.id} ${d}s ${sc.kind} cut ${k}`).not.toBe(seq[k - 1]);
        }
      }
    }
  });

  it('packages every post for posting', () => {
    const s = buildScript([ep('4.1')], brief({ duration_sec: 30, allow_proposed: true, cta: 'comment' }), allApproved());
    expect(s.part).toBe(EPISODES.findIndex((e) => e.id === '4.1') + 1);
    expect(s.caption).toContain(`Part ${s.part}`);
    expect(s.caption).toContain(CRAFT['4.1']!.pinned);
    expect(s.funnel).toBe('invest');
    expect(s.threads.map((t) => t.id)).toEqual(expect.arrayContaining(['crate', 'doorbell']));
    expect(s.tease).toContain('Mercenary Row');
    const j = outputJson(s, brief(), { voice: 'none', music: 'synth', aiDisclosure: 'Made with AI-assisted video.' });
    expect(j).toMatchObject({ question: CRAFT['4.1']!.question, pinned_comment: CRAFT['4.1']!.pinned, funnel_stage: 'invest', part: s.part });
    expect((j.hook_variants as string[]).length).toBe(3);
    const skit = buildScript([findMaterial('invoice.5')!], brief());
    expect(skit.funnel).toBe('discover');
    expect(skit.pinned).toContain('invoice');
  });

  it('rotates hooks across a batch', () => {
    const posts = planBatch(brief({ batch_size: 6, allow_proposed: true }), emptyLedger(), allApproved(), { series: ['story', 'ask_merc', 'quiz'], startDate: new Date(2027, 0, 5), postsPerDay: 1 });
    expect(posts.map((p) => p.script.hook)).toEqual([0, 1, 2, 0, 1, 2].map((h, i) => Math.min(h, posts[i]!.script.hooks.length - 1)));
  });
});
