import type { Studio } from '../../app/Studio';
import { PRESETS, STYLES, type Vibe, type VibeReaction } from '../../vibes/library';
import type { VibeStatus, VibesSnapshot } from '../../vibes/VibeController';
import { $, toast } from '../dom';
import { tr } from '../../i18n';

const STYLE_LABEL: Record<string, string> = { auto: tr('Match the music'), hype: tr('Hype'), groove: tr('Groove'), chill: tr('Chill'), disco: tr('Disco') };
const DANCE_LABEL: Record<string, string> = { follow: tr('Dance settings'), always: tr('Always dance'), never: tr("Don't dance") };
const GESTURE_LABEL: Record<string, string> = { none: tr('None'), wave: tr('Wave'), cheer: tr('Cheer'), clap: tr('Clap') };
const EMOTION_LABEL: Record<string, string> = { none: tr('None'), happy: tr('Happy'), surprised: tr('Surprised'), relaxed: tr('Relaxed'), sad: tr('Sad'), angry: tr('Angry') };

function select(label: string, value: string, options: Record<string, string>, onChange: (v: string) => void, wide = false): HTMLLabelElement {
  const l = document.createElement('label');
  if (wide) l.className = 'wide';
  l.append(label);
  const s = document.createElement('select');
  for (const [v, text] of Object.entries(options)) s.add(new Option(text, v));
  s.value = value;
  s.addEventListener('change', () => onChange(s.value));
  l.appendChild(s);
  return l;
}

export function statusText(st: VibeStatus): string {
  const counts = tr("{yes} yes · {no} no", { yes: st.yes, no: st.no });
  if (!st.ready) return tr("Needs {need} · {counts}", { need: st.need, counts });
  const acc = st.accuracy === null ? 'learning' : tr("{v}% right on songs it hasn't seen", { v: Math.round(st.accuracy * 100) });
  return tr("Ready · {acc} · {counts}", { acc, counts });
}

/** Vibes section of the Music tab. Cards are rebuilt only when vibes are added/removed. */
export function bindVibesPanel(studio: Studio): void {
  const vibes = studio.vibes;
  const list = $('#vibe-list');
  const progress = $('#vibe-progress');
  const job = $('#vibe-job');
  const preset = $<HTMLSelectElement>('#vibe-preset');
  PRESETS.forEach((p, i) => preset.add(new Option(tr("{name} (preset)", { name: p.name }), String(i))));
  preset.add(new Option(tr('Custom vibe'), 'custom'));
  let shownIds = '';
  let activeId: string | null = null;
  const cards = new Map<string, { root: HTMLElement; status: HTMLElement; teach: HTMLButtonElement; name: HTMLInputElement }>();

  const card = (v: Vibe): HTMLElement => {
    const root = document.createElement('div');
    root.className = 'vibe-card';
    const head = document.createElement('div');
    head.className = 'vibe-head';
    const name = document.createElement('input');
    name.type = 'text';
    name.className = 'vibe-name';
    name.maxLength = 32;
    name.value = v.name;
    name.setAttribute('aria-label', tr('Vibe name'));
    name.addEventListener('change', () => vibes.updateVibe(v.id, { name: name.value }));
    const teach = document.createElement('button');
    teach.type = 'button';
    teach.className = 'btn';
    teach.addEventListener('click', () => vibes.setTeaching(vibes.teaching === v.id ? null : v.id));
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'card-x';
    x.textContent = '×';
    x.setAttribute('aria-label', tr("Delete vibe {name}", { name: v.name }));
    x.addEventListener('click', () => {
      if (confirm(tr("Delete the \"{name}\" vibe and its yes/no marks?", { name: v.name }))) vibes.removeVibe(v.id);
    });
    head.append(name, teach, x);
    const status = document.createElement('small');
    status.className = 'vibe-status';

    const r = v.reaction;
    const set = (patch: Partial<VibeReaction>): void => vibes.updateVibe(v.id, { reaction: patch });
    const grid = document.createElement('div');
    grid.className = 'vibe-grid';
    grid.append(
      select(tr('Dance style'), r.style, Object.fromEntries(STYLES.map((s) => [s, STYLE_LABEL[s]!])), (s) => set({ style: s as VibeReaction['style'] })),
      select(tr('Dancing'), r.dance, DANCE_LABEL, (d) => set({ dance: d as VibeReaction['dance'] })),
      select(tr('Gesture when it starts'), r.gesture, GESTURE_LABEL, (g) => set({ gesture: g as VibeReaction['gesture'] })),
      select(tr('Emotion when it starts'), r.emotion, EMOTION_LABEL, (e) => set({ emotion: e as VibeReaction['emotion'] })),
    );
    const inten = document.createElement('label');
    inten.className = 'wide';
    const out = document.createElement('output');
    out.textContent = `${r.intensity.toFixed(2)}×`;
    inten.append(tr('Dance intensity '), out);
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0.3';
    range.max = '1.5';
    range.step = '0.05';
    range.value = String(r.intensity);
    range.addEventListener('input', () => (out.textContent = `${Number(range.value).toFixed(2)}×`));
    range.addEventListener('change', () => set({ intensity: Number(range.value) }));
    inten.appendChild(range);
    const line = document.createElement('label');
    line.className = 'wide';
    line.append(tr('Say when it starts (optional, once per song)'));
    const li = document.createElement('input');
    li.type = 'text';
    li.maxLength = 120;
    li.value = r.line;
    li.placeholder = tr('e.g. Oh, this is my jam!');
    li.addEventListener('change', () => set({ line: li.value }));
    line.appendChild(li);
    grid.append(inten, line);
    root.append(head, status, grid);
    cards.set(v.id, { root, status, teach, name });
    return root;
  };

  const render = (snap: VibesSnapshot): void => {
    const ids = snap.vibes.map((s) => s.vibe.id).join(',');
    if (ids !== shownIds) {
      shownIds = ids;
      cards.clear();
      list.replaceChildren(...snap.vibes.map((s) => card(s.vibe)));
    }
    for (const st of snap.vibes) {
      const c = cards.get(st.vibe.id);
      if (!c) continue;
      c.status.textContent = statusText(st);
      c.status.classList.toggle('ok', st.ready);
      const teaching = snap.teaching === st.vibe.id;
      c.root.classList.toggle('teaching', teaching);
      c.root.classList.toggle('active', activeId === st.vibe.id);
      c.teach.textContent = teaching ? tr('Done') : tr('Teach');
      c.teach.title = teaching ? tr('Stop marking songs') : tr('Mark playlist songs yes or no for this vibe');
      if (document.activeElement !== c.name) c.name.value = st.vibe.name;
    }
    progress.textContent = !snap.enabled
      ? ''
      : snap.total === 0
        ? tr('Add songs to the playlist below to start teaching.')
        : snap.embedded < snap.total
          ? tr("Listening to your songs: {embedded} of {total} done.", { embedded: snap.embedded, total: snap.total })
          : snap.teaching
            ? tr('Teaching: press Yes or No on songs in the playlist below.')
            : tr("All {total} songs heard. Press Teach on a vibe to mark songs.", { total: snap.total });
  };
  studio.events.on('vibes', render);
  studio.events.on('vibeActive', ({ vibe }) => {
    activeId = vibe?.id ?? null;
    const el = $('#np-vibe');
    el.hidden = !vibe;
    el.textContent = vibe?.name ?? '';
    render(vibes.snapshot());
  });
  studio.events.on('vibeJob', ({ text, progress: p }) => {
    job.hidden = text === null;
    if (text) {
      job.textContent = p !== undefined ? tr("listening {v}%", { v: Math.round(p * 100) }) : 'listening';
      job.title = text;
    }
  });

  $('#vibe-add').addEventListener('click', () => {
    const v = vibes.addVibe(preset.value === 'custom' ? undefined : Number(preset.value));
    if (!v) return toast(tr('You can have up to 8 vibes.'), 'error');
    toast(tr("\"{name}\" added. Mark at least 2 songs yes and 2 no in the playlist.", { name: v.name }), 'ok', 5000);
  });

  render(vibes.snapshot());
}
