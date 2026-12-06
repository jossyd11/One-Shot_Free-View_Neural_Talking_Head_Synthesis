import '../styles.css';
import '../premium.css';
import './pakoengine.css';
import { SecretStore, SettingsStore } from '../app/settings';
import { download, fileStamp } from '../output/Recorder';
import { $, $$, toast } from '../ui/dom';
import { setupFx } from '../ui/fx';
import { setupPwa } from '../ui/pwa';
import { guardGpu, reportUnexpectedErrors } from '../ui/resilience';
import { bindTheme } from '../ui/theme';
import { useLiteCharacter, readDeviceHints } from '../pixpako/render/quality';
import {
  ACTS,
  CANON_CORE,
  CAST,
  DURATIONS,
  EPISODES,
  GAGS,
  GROWTH_STAGES,
  GUARDRAILS,
  METRICS,
  MYSTERIES,
  PLACES,
  PLAYABLE_TODAY,
  RULES,
  SEASONS,
  SERIES,
  STORY_ONLY,
  TONE_LABEL,
  TRAITS,
  VOICE_LINES,
  VOICE_NOTES,
  seriesInfo,
  type Canon,
  type Entry,
  type Origin,
  type SeriesId,
} from './bible';
import { MUSIC_LABEL, Player, renderSoundtrack, type MusicChoice, type Soundtrack } from './audio';
import {
  DEFAULT_BRIEF,
  approvalOf,
  approveOwnerBible,
  buildScript,
  emptyLedger,
  findMaterial,
  loreCoverage,
  materialFor,
  outputJson,
  pickForBrief,
  planBatch,
  recordPost,
  type Approvals,
  type BatchPost,
  type Brief,
  type Ledger,
  type Script,
} from './planner';
import { Director, SET_LABEL } from './render';
import { clearLines, countLines, getLine, putLine, voiceKey } from './voiceCache';
import { AZURE_VOICES, DEFAULT_VOICES, KOKORO_VOICES, OPENAI_VOICES, Pacer, deliveryFor, type Delivery, type ServerProvider, type VoicePrefs, type VoiceProvider } from './voices';
import { KOKORO_DOWNLOAD_MB, KokoroVoice, encodeWav, kokoroSpeed } from './kokoro';
import type { Speaker, Tone } from './bible';
import { checkCopy } from './style';
import { ARCS, FUNNEL, SPINE, THREADS, WORLD_RULES, WRITING_RULES } from './story';
import { CRAFT } from './craft';

// ---- Persistent state ---------------------------------------------------------------------------

const KEYS = {
  brief: 'pakoengine.brief.v1',
  ledger: 'pakoengine.ledger.v1',
  approvals: 'pakoengine.approvals.v1',
  guard: 'pakoengine.guardrails.v1',
  metrics: 'pakoengine.metrics.v1',
  sound: 'pakoengine.sound.v1',
} as const;

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? ({ ...fallback, ...(JSON.parse(raw) as object) } as T) : fallback;
  } catch {
    return fallback;
  }
}
const save = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the session still works */
  }
};

type VoiceMode = 'none' | 'browser' | 'cloud';
interface SoundPrefs {
  music: MusicChoice;
  level: number;
  sfx: boolean;
  voice: VoiceMode;
  /** Cloud voice provider and the voices chosen per provider. */
  provider: VoiceProvider;
  voices: Record<VoiceProvider, VoicePrefs>;
  captions: boolean;
  hd: boolean;
}

let brief: Brief = load(KEYS.brief, DEFAULT_BRIEF);
let ledger: Ledger = load(KEYS.ledger, emptyLedger());
let approvals: Approvals = load<Approvals>(KEYS.approvals, {});
const guard: Record<string, boolean> = load(KEYS.guard, {});
const metrics: Record<string, Record<string, number>> = load(KEYS.metrics, {});
const sound: SoundPrefs = load(KEYS.sound, { music: 'auto', level: 0.7, sfx: true, voice: 'none', provider: 'kokoro', voices: DEFAULT_VOICES, captions: true, hd: false });
// Older saved settings (one OpenAI voice pair) get the new shape.
sound.voices = { kokoro: { ...DEFAULT_VOICES.kokoro, ...sound.voices?.kokoro }, azure: { ...DEFAULT_VOICES.azure, ...sound.voices?.azure }, openai: { ...DEFAULT_VOICES.openai, ...sound.voices?.openai } };
if (!['kokoro', 'azure', 'openai'].includes(sound.provider)) sound.provider = 'kokoro';

const studio = new SettingsStore();
const secrets = new SecretStore();

// ---- Shell ----------------------------------------------------------------------------------------

reportUnexpectedErrors(toast);
setupFx();
setupPwa(document.getElementById('btn-install') as HTMLButtonElement | null);
bindTheme(studio, document.getElementById('btn-theme'));

const canvas = $<HTMLCanvasElement>('#pe-canvas');
const director = new Director(canvas);

/** Fits the output canvas inside the stage at its own aspect ratio (CSS % heights don't resolve here). */
const stageEl = $('#pe-stage');
function fitCanvas(): void {
  const pad = 32;
  const w = Math.max(50, stageEl.clientWidth - pad);
  const h = Math.max(50, stageEl.clientHeight - pad);
  const k = Math.min(w / canvas.width, h / canvas.height);
  canvas.style.width = `${Math.floor(canvas.width * k)}px`;
  canvas.style.height = `${Math.floor(canvas.height * k)}px`;
}
new ResizeObserver(fitCanvas).observe(stageEl);
new MutationObserver(fitCanvas).observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
guardGpu(director.renderer.domElement);
const player = new Player();
player.onEnd = () => stopPlayback();

let script: Script | null = null;
let soundtrack: Soundtrack | null = null;
let soundDirty = true;
let playing = false;
let exporting = false;
let scrubT = 0;
let upload: AudioBuffer | null = null;
let clipVideo: HTMLVideoElement | null = null;
let batch: BatchPost[] = [];
const voiceCache = new Map<string, AudioBuffer>();
let speechTimers: number[] = [];

const busy = (text: string | null): void => {
  $('#pe-busy').hidden = !text;
  if (text) $('#pe-busy-text').textContent = text;
};

// ---- Tabs ---------------------------------------------------------------------------------------

for (const b of $$<HTMLButtonElement>('.pe-tabs button')) {
  b.addEventListener('click', () => {
    for (const x of $$<HTMLButtonElement>('.pe-tabs button')) {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-selected', String(x === b));
    }
    for (const p of $$<HTMLElement>('.pe-pane')) {
      const on = p.dataset.pane === b.dataset.tab;
      p.hidden = !on;
      p.classList.toggle('on', on);
    }
    if (b.dataset.tab === 'bible') renderBible();
    if (b.dataset.tab === 'growth') renderGrowth();
    if (b.dataset.tab === 'batch') renderLedger();
  });
}

const showTab = (tab: string): void => $<HTMLButtonElement>(`.pe-tabs button[data-tab="${tab}"]`).click();

// ---- Segmented controls ---------------------------------------------------------------------------

/** Binds a segmented control once; returns a function that repaints it (no extra listeners). */
function seg(id: string, value: string, onPick: (v: string) => void): (v: string) => void {
  const host = $(id);
  const buttons = $$<HTMLButtonElement>('button', host);
  const paint = (v: string): void =>
    buttons.forEach((b) => {
      b.type = 'button';
      b.classList.toggle('on', b.dataset.v === v);
      b.setAttribute('aria-pressed', String(b.dataset.v === v));
    });
  paint(value);
  for (const b of buttons)
    b.addEventListener('click', () => {
      if (exporting) return;
      paint(b.dataset.v!);
      onPick(b.dataset.v!);
    });
  return paint;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const canonTag = (c: Canon, origin?: Origin): HTMLElement => {
  const s = el('span', 'pe-tags');
  s.append(el('span', `pe-tag ${c.toLowerCase()}`, c));
  if (origin === 'engine') s.append(el('span', 'pe-tag engine', 'PAKOENGINE draft'));
  return s;
};

// ---- Create form ----------------------------------------------------------------------------------

const seriesSel = $<HTMLSelectElement>('#f-series');
for (const s of SERIES) {
  const o = el('option', undefined, `${s.name} · ${s.canon}${s.origin === 'engine' ? ' · new' : ''}`);
  o.value = s.id;
  seriesSel.append(o);
}
seriesSel.value = brief.series;
seriesSel.addEventListener('change', () => {
  setBrief({ series: seriesSel.value as SeriesId, episode_id: null, item_id: null });
  fillItems();
});

const seasonSel = $<HTMLSelectElement>('#f-season');
{
  const all = el('option', undefined, 'All seasons, from the start');
  all.value = '';
  seasonSel.append(all);
  for (const s of SEASONS) {
    const o = el('option', undefined, `Season ${s.n} · ${s.title}${s.origin === 'engine' ? ' (draft)' : ''}`);
    o.value = String(s.n);
    seasonSel.append(o);
  }
}
seasonSel.addEventListener('change', () => {
  setBrief({ season: seasonSel.value ? Number(seasonSel.value) : null, episode_id: null });
  fillItems();
});

function paintSeasonCard(): void {
  const card = $('#f-season-card');
  const n = brief.series === 'trailer' ? Number((brief.item_id ?? '').split('.')[1]) || null : brief.season;
  const season = SEASONS.find((s) => s.n === n);
  card.hidden = !season || !(brief.series === 'story' || brief.series === 'trailer');
  if (season) card.textContent = `"${season.tagline}" ${season.logline} Theme: ${season.theme}. Arc: ${season.arc} Season question: ${season.question}`;
}

const itemSel = $<HTMLSelectElement>('#f-item');
function fillItems(): void {
  $('#f-season-row').hidden = brief.series !== 'story';
  seasonSel.value = brief.season ? String(brief.season) : '';
  paintSeasonCard();
  itemSel.innerHTML = '';
  const auto = el('option', undefined, brief.series === 'story' ? 'Next episode in order' : 'Next unposted');
  auto.value = '';
  itemSel.append(auto);
  $('#f-item-label').textContent = brief.series === 'story' ? 'Episode' : 'Item';
  for (const m of materialFor(brief.series)) {
    if (brief.series === 'story' && brief.season && m.episode!.season !== brief.season) continue;
    const a = approvalOf(m, approvals, brief.allow_proposed);
    const flags = [ledger.used[m.id] ? '✓ posted' : '', a === 'needs_approval' ? 'needs approval' : a === 'rejected' ? 'rejected' : '', m.origin === 'engine' && m.series === 'story' ? 'draft' : ''].filter(Boolean);
    const o = el('option', undefined, `${m.title}${flags.length ? `  (${flags.join(', ')})` : ''}`);
    o.value = m.series === 'story' ? m.episode!.id : m.id;
    itemSel.append(o);
  }
  itemSel.value = (brief.series === 'story' ? brief.episode_id : brief.item_id) ?? '';
  const info = seriesInfo(brief.series);
  $('#f-series-hint').textContent = `${info.pitch} Canon level: ${info.canon}.`;
}
itemSel.addEventListener('change', () => {
  const v = itemSel.value || null;
  setBrief(brief.series === 'story' ? { episode_id: v } : { item_id: v });
  paintSeasonCard();
});

const durHost = $('#f-duration');
for (const d of DURATIONS) {
  const b = el('button', undefined, d.label);
  b.dataset.v = String(d.sec);
  durHost.append(b);
}
const durHint = (): void => {
  $('#f-duration-hint').textContent = DURATIONS.find((d) => d.sec === brief.duration_sec)?.structure ?? '';
};
const paintDuration = seg('#f-duration', String(brief.duration_sec), (v) => {
  const sec = Number(v);
  // The bible: 9:16 by default, 16:9 for compilations.
  setBrief({ duration_sec: sec, ...(sec >= 120 && brief.aspect === '9:16' ? { aspect: '16:9' as const } : {}) });
  paintAspect(brief.aspect);
  durHint();
});
durHint();
const paintAspect = seg('#f-aspect', brief.aspect, (v) => setBrief({ aspect: v as Brief['aspect'] }));
seg('#f-quality', sound.hd ? '1080' : '720', (v) => {
  sound.hd = v === '1080';
  saveSound();
  director.setFormat(brief.aspect, sound.hd);
  redraw();
});
const paintTone = seg('#f-tone', brief.tone, (v) => setBrief({ tone: v as Brief['tone'] }));
const paintCta = seg('#f-cta', brief.cta, (v) => setBrief({ cta: v as Brief['cta'] }));

const proposed = $<HTMLInputElement>('#f-proposed');
proposed.checked = brief.allow_proposed;
proposed.addEventListener('change', () => {
  setBrief({ allow_proposed: proposed.checked });
  fillItems();
});

const musicSel = $<HTMLSelectElement>('#f-music');
for (const [k, label] of Object.entries(MUSIC_LABEL)) {
  const o = el('option', undefined, label);
  o.value = k;
  musicSel.append(o);
}
musicSel.value = sound.music;
const uploadRow = $('#f-upload-row');
uploadRow.hidden = sound.music !== 'upload';
musicSel.addEventListener('change', () => {
  sound.music = musicSel.value as MusicChoice;
  uploadRow.hidden = sound.music !== 'upload';
  saveSound();
});
$<HTMLInputElement>('#f-upload').addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    upload = await player.decode(await f.arrayBuffer());
    soundDirty = true;
    toast(`Loaded ${f.name}`, 'ok');
  } catch {
    toast('That file is not an audio format this browser can read.', 'error');
  }
});
$<HTMLInputElement>('#f-upload-rights').addEventListener('change', () => (soundDirty = true));
const level = $<HTMLInputElement>('#f-level');
level.value = String(sound.level);
level.addEventListener('input', () => {
  sound.level = Number(level.value);
  saveSound();
});
const sfx = $<HTMLInputElement>('#f-sfx');
sfx.checked = sound.sfx;
sfx.addEventListener('change', () => {
  sound.sfx = sfx.checked;
  saveSound();
});
const captions = $<HTMLInputElement>('#f-captions');
captions.checked = sound.captions;
captions.addEventListener('change', () => {
  sound.captions = captions.checked;
  saveSound();
  redraw();
});

/** Which providers the site has keys for (from /api/config); null until known (or on a static host). */
let providers: Record<ServerProvider, boolean> | null = null;
const kokoro = new KokoroVoice();

const voiceSelects: Record<keyof VoicePrefs, HTMLSelectElement> = {
  pako: $<HTMLSelectElement>('#f-voice-pako'),
  cast: $<HTMLSelectElement>('#f-voice-cast'),
  pip: $<HTMLSelectElement>('#f-voice-pip'),
};
function fillVoices(): void {
  const list = sound.provider === 'kokoro' ? KOKORO_VOICES : sound.provider === 'azure' ? AZURE_VOICES : OPENAI_VOICES;
  for (const [k, sel] of Object.entries(voiceSelects) as [keyof VoicePrefs, HTMLSelectElement][]) {
    sel.replaceChildren(...list.map((v) => Object.assign(el('option', undefined, v.label), { value: v.id })));
    sel.value = sound.voices[sound.provider][k];
  }
}
for (const [k, sel] of Object.entries(voiceSelects) as [keyof VoicePrefs, HTMLSelectElement][]) {
  sel.addEventListener('change', () => {
    sound.voices[sound.provider][k] = sel.value;
    saveSound();
  });
}
const paintProvider = seg('#f-provider', sound.provider, (v) => {
  sound.provider = v as VoiceProvider;
  saveSound();
  fillVoices();
  voiceHint();
});
fillVoices();
const token = $<HTMLInputElement>('#f-token');
token.value = secrets.get(studio.value.aiMode === 'proxy' ? 'proxyToken' : 'aiKey');
token.addEventListener('change', () => secrets.set(studio.value.aiMode === 'proxy' ? 'proxyToken' : 'aiKey', token.value.trim()));
const voiceHint = (): void => {
  $('#f-cloud').hidden = sound.voice !== 'cloud';
  const has = (p: ServerProvider): string => (providers === null ? '' : providers[p] ? ' Ready on this site.' : ' Not set up on this site yet (see the README).');
  $('#f-token-row').hidden = sound.provider === 'kokoro';
  $('#f-provider-hint').textContent =
    sound.provider === 'kokoro'
      ? `Kokoro runs in this browser: no key, no account, no limits. The first use downloads the voice (about ${KOKORO_DOWNLOAD_MB} MB) once; after that it works offline. Lines are saved in this browser.${kokoro.loaded ? ' Loaded.' : ''}`
      : sound.provider === 'azure'
      ? `Azure AI Speech free tier: 0.5 million characters a month at no cost, 20 lines a minute (PAKOENGINE paces itself). Lines you've made are saved in this browser and reused for free.${has('azure')}`
      : `OpenAI voice, paid per character.${has('openai')}`;
  $('#f-voice-hint').textContent =
    sound.voice === 'none'
      ? 'No voice: word-by-word captions carry the lines.'
      : sound.voice === 'browser'
        ? "Your browser's voice reads the lines in the preview. Browsers don't let pages record that voice, so exported videos stay captions-only. Use Cloud voice to export with voice."
        : sound.provider === 'kokoro'
          ? 'AI voice made in this browser. Lines are recorded into the video. Disclose the AI voice when you post.'
          : sound.provider === 'azure' || studio.value.aiMode === 'proxy'
          ? 'Cloud voice through this site (/api/tts). Lines are recorded into the video. Disclose the AI voice when you post.'
          : `Cloud voice with your own key (${studio.value.aiBaseUrl || 'OpenAI'}). Disclose the AI voice when you post.`;
};
seg('#f-voice', sound.voice, (v) => {
  sound.voice = v as VoiceMode;
  saveSound();
  voiceHint();
});
voiceHint();

function saveSound(): void {
  save(KEYS.sound, sound);
  soundDirty = true;
}

// Gameplay clip (Shield Moments must be real gameplay).
$<HTMLInputElement>('#f-clip').addEventListener('change', (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  const v = document.createElement('video');
  v.src = URL.createObjectURL(f);
  v.muted = true;
  v.playsInline = true;
  v.loop = true;
  v.preload = 'auto';
  v.addEventListener('loadeddata', () => redraw(), { once: true });
  releaseClip();
  clipVideo = v;
  $('#f-clip-clear').hidden = false;
  applyClip();
});
function releaseClip(): void {
  if (!clipVideo) return;
  clipVideo.pause();
  URL.revokeObjectURL(clipVideo.src);
  clipVideo.removeAttribute('src');
  clipVideo.load();
  clipVideo = null;
}
$('#f-clip-clear').addEventListener('click', () => {
  if (exporting) return;
  releaseClip();
  ($<HTMLInputElement>('#f-clip')).value = '';
  $('#f-clip-clear').hidden = true;
  applyClip();
});
$<HTMLInputElement>('#f-clip-own').addEventListener('change', () => applyClip());
/**
 * Gameplay footage is only ever used for Shield Moments (CANON, real saves). Any other post keeps
 * the 3D set, so PROPOSED story material is never presented as gameplay.
 */
const clipActive = (): HTMLVideoElement | null =>
  clipVideo && $<HTMLInputElement>('#f-clip-own').checked && script?.series === 'shield_moments' ? clipVideo : null;
function applyClip(announce = true, draw = true): void {
  director.setClip(clipActive());
  if (announce && clipVideo && !$<HTMLInputElement>('#f-clip-own').checked) toast('Tick "This is my own PIXPAKO recording" to use the clip.');
  else if (announce && clipVideo && script && script.series !== 'shield_moments') toast('The gameplay clip is used for Shield Moments only. Other posts use the 3D set.');
  if (draw) redraw();
  updateExport();
}

// Config JSON (the bible's format).
const configBox = $<HTMLTextAreaElement>('#f-config');
const showConfig = (): void => {
  const { item_id: _ignored, ...rest } = brief;
  configBox.value = JSON.stringify(rest, null, 2);
};
$('#f-config-apply').addEventListener('click', () => {
  try {
    const raw = JSON.parse(configBox.value) as Partial<Brief>;
    const next: Partial<Brief> = {};
    if (typeof raw.series === 'string' && SERIES.some((s) => s.id === raw.series)) next.series = raw.series;
    if (typeof raw.duration_sec === 'number') next.duration_sec = Math.max(6, Math.min(480, raw.duration_sec));
    if (raw.aspect === '9:16' || raw.aspect === '16:9') next.aspect = raw.aspect;
    if (raw.tone === 'auto' || (typeof raw.tone === 'string' && raw.tone in TONE_LABEL)) next.tone = raw.tone;
    if (typeof raw.allow_proposed === 'boolean') next.allow_proposed = raw.allow_proposed;
    if (typeof raw.batch_size === 'number') next.batch_size = Math.max(1, Math.min(60, Math.round(raw.batch_size)));
    if (raw.cta === 'follow' || raw.cta === 'comment' || raw.cta === 'play') next.cta = raw.cta;
    if (typeof raw.season === 'number' || raw.season === null) next.season = raw.season;
    if (typeof raw.episode_id === 'string' || raw.episode_id === null) next.episode_id = raw.episode_id && EPISODES.some((e) => e.id === raw.episode_id) ? raw.episode_id : null;
    if (typeof raw.language === 'string') next.language = raw.language;
    // A different series means the old episode / item no longer applies.
    if (next.series && next.series !== brief.series) {
      next.item_id = null;
      if (next.episode_id === undefined) next.episode_id = null;
    }
    setBrief(next);
    syncForm();
    toast('Config applied.', 'ok');
  } catch {
    toast('That is not valid JSON.', 'error');
  }
});
$('#f-config-copy').addEventListener('click', () => {
  void navigator.clipboard?.writeText(configBox.value).then(() => toast('Config copied.', 'ok'));
});

function syncForm(): void {
  seriesSel.value = brief.series;
  fillItems();
  paintDuration(String(brief.duration_sec));
  paintAspect(brief.aspect);
  paintTone(brief.tone);
  paintCta(brief.cta);
  proposed.checked = brief.allow_proposed;
  durHint();
}

function setBrief(patch: Partial<Brief>): void {
  if (exporting) {
    toast('Wait for the export to finish.');
    syncForm();
    return;
  }
  brief = { ...brief, ...patch };
  save(KEYS.brief, brief);
  showConfig();
  rebuild();
}

// ---- Script -------------------------------------------------------------------------------------

let captionEdit: string | null = null;
let pinnedEdit: string | null = null;
let thumbEdit: string | null = null;
let tagsEdit: string | null = null;

/** Bumped whenever the script changes, so a soundtrack mixed for an older script is thrown away. */
let scriptGen = 0;

function rebuild(): void {
  if (exporting) return;
  stopPlayback();
  scriptGen++;
  soundtrack = null;
  // A new post needs its own review.
  $<HTMLInputElement>('#x-review').checked = false;
  const ms = pickForBrief(brief, ledger, approvals);
  if (!ms.length) {
    script = null;
    $('#s-title').textContent = 'Nothing left to make';
    $('#s-scenes').innerHTML = '';
    const n = $('#s-approval');
    n.hidden = false;
    n.textContent =
      brief.series === 'shield_moments' || seriesInfo(brief.series).canon !== 'PROPOSED'
        ? 'Every item in this series is already posted. Pick one from the list, or reset the ledger in the Batch tab.'
        : 'This series is PROPOSED. Switch on "Allow PROPOSED material" and approve items in the Bible tab, or pick one from the list to preview it as a draft.';
    updateExport();
    return;
  }
  script = buildScript(ms, brief, approvals);
  captionEdit = thumbEdit = tagsEdit = pinnedEdit = null;
  soundDirty = true;
  director.setFormat(brief.aspect, sound.hd);
  director.reset();
  scrubT = 0;
  const scrub = $<HTMLInputElement>('#t-scrub');
  scrub.max = String(script.duration_sec);
  scrub.value = '0';
  renderScript();
  applyClip(false, false);
  settle(Math.min(script.duration_sec * 0.15, 1.2));
  updateExport();
}

function renderScript(): void {
  if (!script) return;
  $('#s-title').textContent = script.title;
  const tags = $('#s-tags');
  tags.innerHTML = '';
  tags.append(canonTag(script.canon, script.origin));
  tags.append(el('span', `pe-tag ${script.approval === 'approved' ? 'ok' : 'warn'}`, script.approval === 'approved' ? 'Approved material' : script.approval === 'rejected' ? 'Rejected' : 'Needs approval'));
  tags.append(el('span', 'pe-tag', TONE_LABEL[script.tone]), el('span', 'pe-tag', `${script.duration_sec}s · ${script.aspect}`));
  const note = $('#s-approval');
  if (script.approval !== 'approved') {
    note.hidden = false;
    note.innerHTML = '';
    note.append(
      script.approval === 'rejected'
        ? 'You rejected some of this material. It previews as a draft and cannot be exported.'
        : 'This post uses PROPOSED material. It previews with a DRAFT mark. To export: approve it and switch on "Allow PROPOSED material".',
    );
    if (script.approval === 'needs_approval') {
      const b = el('button', 'btn pe-small', 'Approve and allow');
      b.type = 'button';
      b.addEventListener('click', () => {
        for (const id of script!.items) approvals[id] = 'approved';
        save(KEYS.approvals, approvals);
        proposed.checked = true;
        setBrief({ allow_proposed: true });
        fillItems();
        toast('Approved. You can still reject it in the Bible tab.', 'ok');
      });
      note.append(' ', b);
    }
  } else note.hidden = true;

  renderPack();
  const list = $('#s-scenes');
  list.innerHTML = '';
  for (const s of script.scenes) {
    const li = el('li');
    const head = el('div', 'pe-scene-head');
    head.append(el('span', 'mono', `${fmt(s.start)}–${fmt(s.end)}`), el('b', undefined, s.kind), el('span', 'muted', `${SET_LABEL[s.set]} · ${s.shot}`));
    li.append(head, el('p', 'pe-visual', s.visual));
    if (s.line) {
      const q = el('p', 'pe-line');
      q.append(el('b', undefined, `${s.line.who}: `), s.line.text);
      li.append(q);
    }
    if (s.onScreen) li.append(el('p', 'pe-onscreen', `On screen: ${s.onScreen}`));
    li.append(el('p', 'pe-sound', `Sound: ${s.sound}`));
    if (s.cuts?.length || s.transition) {
      const notes = [s.transition === 'rewind' ? 'rewinds in' : s.transition === 'previously' ? 'recap look' : '', ...(s.cuts ?? []).map((c) => `${fmt(c.at)} ${c.shot}${c.focus ? ` (${c.focus})` : ''}`)].filter(Boolean);
      li.append(el('p', 'pe-scene-cuts', `Edit: ${notes.join(' · ')}`));
    }
    li.addEventListener('click', () => seek(s.start + 0.05));
    list.append(li);
  }
  $<HTMLTextAreaElement>('#s-caption').value = captionEdit ?? script.caption;
  $<HTMLInputElement>('#s-tags-input').value = tagsEdit ?? script.hashtags.join(' ');
  $<HTMLInputElement>('#s-thumb').value = thumbEdit ?? script.thumbnail;
  $<HTMLTextAreaElement>('#s-pinned').value = pinnedEdit ?? script.pinned;
  checkPostCopy();
  updateTime();
}

/** The question, hook choice, threads and tease above the scene list. */
function renderPack(): void {
  if (!script) return;
  $('#s-question').textContent = script.question;
  const hooks = $('#s-hooks');
  hooks.replaceChildren(
    ...script.hooks.map((text, k) => {
      const b = el('button');
      b.type = 'button';
      b.classList.toggle('on', k === script!.hook);
      b.setAttribute('aria-pressed', String(k === script!.hook));
      b.append(el('b', undefined, 'ABC'[k]), text);
      b.addEventListener('click', () => setBrief({ hook: k }));
      return b;
    }),
  );
  const threads = $('#s-threads');
  threads.replaceChildren(
    ...script.threads.map((t) => {
      const li = el('li', THREADS.find((x) => x.id === t.id)?.kind ?? '');
      li.append(el('b', undefined, t.role === 'plant' ? 'Plants' : t.role === 'payoff' ? 'Pays off' : 'Echoes'), `${t.name}: ${t.note}`);
      return li;
    }),
  );
  const f = FUNNEL[script.funnel];
  $('#s-tease').textContent = `${f.name}: ${f.goal} ${script.tease}${script.detail ? ` Linger on: ${script.detail}` : ''}`;
}

/** Live copy check on the caption and pinned comment as they are written. */
function checkPostCopy(): void {
  const out = $('#s-copy');
  const issues = [...checkCopy($<HTMLTextAreaElement>('#s-caption').value, 'caption'), ...checkCopy($<HTMLTextAreaElement>('#s-pinned').value, 'caption')];
  out.className = `pe-copy ${issues.length ? 'warn' : 'ok'}`;
  out.textContent = issues.length ? `Copy check: ${issues.map((i) => `${i.rule} ("${i.found}"). ${i.tip}`).join(' ')}` : 'Copy check: reads like a person wrote it.';
}
$<HTMLTextAreaElement>('#s-pinned').addEventListener('input', (e) => {
  pinnedEdit = (e.target as HTMLTextAreaElement).value;
  checkPostCopy();
});
$<HTMLTextAreaElement>('#s-caption').addEventListener('input', (e) => {
  captionEdit = (e.target as HTMLTextAreaElement).value;
  checkPostCopy();
});
$<HTMLInputElement>('#s-tags-input').addEventListener('input', (e) => (tagsEdit = (e.target as HTMLInputElement).value));
$<HTMLInputElement>('#s-thumb').addEventListener('input', (e) => (thumbEdit = (e.target as HTMLInputElement).value));

const fmt = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function ctaLine(): string {
  if (!script) return '';
  return brief.cta === 'play' ? 'Play PAKO in PIXPAKO' : brief.cta === 'comment' ? 'Comment below' : 'Follow for more PAKO';
}

const frameInfo = (t: number, s: Script | null = script) => ({
  t,
  voice: soundtrack?.voice,
  draft: s?.approval !== 'approved',
  cta: ctaLine(),
  captions: sound.captions,
});

/** Renders the frame at time t after running the scene briefly, so poses look right after a jump. */
function settle(t: number): void {
  if (!script || !director.loaded) {
    if (script) director.frame(script, frameInfo(t));
    return;
  }
  director.reset();
  const sc = script.scenes.find((s) => t >= s.start && t < s.end) ?? script.scenes[0]!;
  const from = Math.max(sc.start, t - 1);
  for (let x = from; x < t; x += 1 / 30) director.frame(script, frameInfo(x));
  director.frame(script, frameInfo(t));
}

function redraw(): void {
  if (!playing && !exporting) settle(scrubT);
}

function seek(t: number): void {
  if (!script || exporting) return;
  const was = playing;
  stopPlayback();
  scrubT = Math.max(0, Math.min(script.duration_sec - 0.01, t));
  $<HTMLInputElement>('#t-scrub').value = String(scrubT);
  settle(scrubT);
  updateTime();
  if (was) void startPlayback();
}

function updateTime(): void {
  if (!script) return;
  $('#t-time').textContent = `${fmt(scrubT)} / ${fmt(script.duration_sec)}`;
}

// ---- Sound ----------------------------------------------------------------------------------------

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path}`;
}

const pacer = new Pacer();
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Error text from a failed voice request (our proxy sends { error: { message } }). */
async function voiceError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: string | { message?: string } };
    return (typeof j.error === 'string' ? j.error : j.error?.message) ?? `Voice service returned ${res.status}.`;
  } catch {
    return res.status === 404 ? 'No voice service here (/api/tts is missing). Deploy to Netlify to use cloud voice.' : `Voice service returned ${res.status}.`;
  }
}

/**
 * One spoken line: from memory, else from the browser's saved lines, else from the provider.
 * Azure requests are paced to the free tier and retried when it says "busy".
 */
async function cloudVoice(text: string, d: Delivery, onWait?: (msg: string) => void): Promise<AudioBuffer> {
  const provider = sound.provider;
  const key = voiceKey([provider, d.voice, d.style ?? '', d.rate ?? 0, d.pitch ?? 0, text]);
  const hit = voiceCache.get(key);
  if (hit) return hit;
  const saved = await getLine(key);
  if (saved) {
    const buf = await player.decode(saved.slice(0));
    voiceCache.set(key, buf);
    return buf;
  }
  if (provider === 'kokoro') {
    if (!kokoro.loaded) onWait?.(`Downloading the free voice (about ${KOKORO_DOWNLOAD_MB} MB, first time only)…`);
    const out = await kokoro.speak(text, d.voice, kokoroSpeed(d.rate), (loaded, total) =>
      onWait?.(`Downloading the free voice: ${Math.round((loaded / Math.max(1, total)) * 100)}% (first time only)…`),
    );
    const data = encodeWav(out.audio, out.sampleRate);
    void putLine(key, data.slice(0));
    const buf = await player.decode(data);
    voiceCache.set(key, buf);
    voiceHint();
    return buf;
  }
  const s = studio.value;
  const direct = provider === 'openai' && s.aiMode === 'direct';
  for (let attempt = 0; ; attempt++) {
    if (provider === 'azure') await pacer.wait((ms) => onWait?.(`Free voice: next line in ${Math.ceil(ms / 1000)} s (20 lines a minute)…`));
    let res: Response;
    if (direct) {
      const k = secrets.get('aiKey');
      res = await fetch(joinUrl(s.aiBaseUrl.trim() || 'https://api.openai.com/v1', 'audio/speech'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(k ? { authorization: `Bearer ${k}` } : {}) },
        body: JSON.stringify({ model: 'tts-1', input: text, voice: d.voice, response_format: 'mp3' }),
      });
    } else {
      const t = secrets.get('proxyToken');
      res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(t ? { 'x-pixelloom-token': t } : {}) },
        body: JSON.stringify({ input: text, provider, voice: d.voice, style: d.style, rate: d.rate, pitch: d.pitch }),
      });
    }
    if (res.ok) {
      const data = await res.arrayBuffer();
      void putLine(key, data.slice(0));
      const buf = await player.decode(data);
      voiceCache.set(key, buf);
      return buf;
    }
    // Busy (free tier limit or a busy region): wait and retry a few times.
    if (res.status === 429 && attempt < 3) {
      const wait = 15_000 * (attempt + 1);
      for (let left = wait; left > 0; left -= 1000) {
        onWait?.(`The free voice is busy. Retrying in ${Math.ceil(left / 1000)} s…`);
        await sleep(1000);
      }
      continue;
    }
    const msg = await voiceError(res);
    // The free in-browser voice has no quota, so point to it whenever a server voice can't help.
    throw new Error(res.status === 429 || res.status === 503 || res.status === 404 ? `${msg} You can switch to "Free in browser", which has no limits.` : msg);
  }
}

const deliveryOf = (who: Speaker, tone: Tone): Delivery => deliveryFor(who, tone, sound.provider, sound.voices[sound.provider]);

// Test voice: one PAKO line through the chosen provider, with a clear message on any problem.
$('#f-voice-test').addEventListener('click', async () => {
  const status = $('#f-voice-status');
  status.textContent = 'Testing…';
  try {
    const buf = await cloudVoice('Adding it to the bill.', deliveryOf('PAKO', 'dry_comedy'), (m) => (status.textContent = m));
    const src = player.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(player.ctx.destination);
    await player.ctx.resume();
    src.start();
    status.textContent = `Works. ${sound.provider === 'kokoro' ? 'Free in-browser voice (Kokoro)' : sound.provider === 'azure' ? 'Free voice (Azure)' : 'OpenAI voice'} · ${buf.duration.toFixed(1)} s.`;
  } catch (err) {
    status.textContent = `Not working: ${err instanceof Error ? err.message : String(err)}`;
  }
});
$('#f-voice-clear').addEventListener('click', async () => {
  const n = await countLines();
  await clearLines();
  voiceCache.clear();
  soundDirty = true;
  $('#f-voice-status').textContent = `Cleared ${n} saved line${n === 1 ? '' : 's'}.`;
});

// Which voice providers this site has (on Netlify). Picks the free one when it is the only one.
void fetch('/api/config')
  .then((r) => (r.ok ? (r.json() as Promise<{ ttsProviders?: Record<ServerProvider, boolean> }>) : null))
  .then((c) => {
    if (!c?.ttsProviders) return;
    providers = c.ttsProviders;
    // A server voice that isn't set up falls back to the free in-browser voice, which always works.
    if (sound.provider !== 'kokoro' && !providers[sound.provider]) {
      sound.provider = 'kokoro';
      paintProvider(sound.provider);
      fillVoices();
      save(KEYS.sound, sound);
    }
    voiceHint();
  })
  .catch(() => undefined);

/**
 * Mixes the soundtrack for the current script. Returns false when the script changed while it was
 * mixing (the result belongs to an old script and is dropped).
 */
async function ensureSoundtrack(): Promise<boolean> {
  const target = script;
  const gen = scriptGen;
  if (!target) return false;
  if (!soundDirty && soundtrack) return true;
  const voices = new Map<number, AudioBuffer>();
  if (sound.voice === 'cloud') {
    const lines = target.scenes.map((s, i) => ({ s, i })).filter((x) => x.s.line);
    let done = 0;
    for (const { s, i } of lines) {
      busy(`Recording voice ${++done}/${lines.length}…`);
      const n = done;
      voices.set(i, await cloudVoice(s.line!.text, deliveryOf(s.line!.who, target.tone), (m) => busy(`Voice ${n}/${lines.length}: ${m}`)));
      if (gen !== scriptGen) return false;
    }
  }
  if (sound.music === 'upload' && (!upload || !$<HTMLInputElement>('#f-upload-rights').checked)) {
    toast(upload ? 'Confirm you own or license the track to use it. Playing without music.' : 'Choose a track file first. Playing without music.');
  }
  busy('Mixing sound…');
  const mixed = await renderSoundtrack(target, {
    music: sound.music,
    musicLevel: sound.level,
    sfx: sound.sfx,
    upload: sound.music === 'upload' && $<HTMLInputElement>('#f-upload-rights').checked ? upload : null,
    voices,
  });
  if (gen !== scriptGen) return false;
  soundtrack = mixed;
  soundDirty = false;
  return true;
}

function speakInBrowser(from: number): void {
  if (sound.voice !== 'browser' || !script || typeof speechSynthesis === 'undefined') return;
  speechSynthesis.cancel();
  speechTimers.forEach((t) => clearTimeout(t));
  speechTimers = [];
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
  script.scenes.forEach((s) => {
    if (!s.line || s.start + 0.12 < from) return;
    speechTimers.push(
      window.setTimeout(() => {
        const u = new SpeechSynthesisUtterance(s.line!.text);
        u.rate = s.line!.who === 'PAKO' ? 0.92 : 1;
        u.pitch = s.line!.who === 'PAKO' ? 0.8 : s.line!.who === 'PIP' ? 1.5 : 1.1;
        const v = s.line!.who === 'PAKO' ? voices[0] : voices[1] ?? voices[0];
        if (v) u.voice = v;
        speechSynthesis.speak(u);
      }, (s.start + 0.12 - from) * 1000),
    );
  });
}

// ---- Playback -------------------------------------------------------------------------------------

/** True while a play request is waiting for the sound to mix; repeated clicks are ignored. */
let starting = false;

async function startPlayback(): Promise<void> {
  if (!script || exporting || starting || playing) return;
  starting = true;
  try {
    if (!(await ensureSoundtrack())) return;
    if (!script || exporting) return;
    if (scrubT >= script.duration_sec - 0.05) scrubT = 0;
    settle(scrubT);
    await player.play(soundtrack?.buffer ?? null, scrubT);
    const clip = clipActive();
    if (clip) {
      clip.currentTime = scrubT % (clip.duration || 1);
      void clip.play().catch(() => undefined);
    }
    speakInBrowser(scrubT);
    playing = true;
    document.body.classList.add('pe-playing');
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'error', 6000);
  } finally {
    starting = false;
    busy(null);
  }
}

function stopPlayback(): void {
  if (!playing) return;
  playing = false;
  scrubT = player.time;
  player.stop();
  clipVideo?.pause();
  speechTimers.forEach((t) => clearTimeout(t));
  speechTimers = [];
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  document.body.classList.remove('pe-playing');
  if (script && scrubT >= script.duration_sec - 0.05) scrubT = script.duration_sec - 0.01;
}

const toggle = (): void => {
  if (exporting) return;
  if (playing) stopPlayback();
  else void startPlayback();
};
$('#t-play').addEventListener('click', toggle);
$('#pe-bigplay').addEventListener('click', toggle);
$('#t-restart').addEventListener('click', () => {
  seek(0);
  void startPlayback();
});
$<HTMLInputElement>('#t-scrub').addEventListener('input', (e) => seek(Number((e.target as HTMLInputElement).value)));
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || /INPUT|TEXTAREA|SELECT|BUTTON/.test((e.target as HTMLElement).tagName)) return;
  e.preventDefault();
  toggle();
});

function loop(): void {
  requestAnimationFrame(loop);
  const current = exporting ? exportScript : script;
  if (!current || !(playing || exportScript)) return;
  const t = Math.min(player.time, current.duration_sec);
  director.frame(current, frameInfo(t, current));
  scrubT = t;
  $<HTMLInputElement>('#t-scrub').value = String(t);
  updateTime();
  if (t >= current.duration_sec - 0.001 && playing) stopPlayback();
}
requestAnimationFrame(loop);

// ---- Export ---------------------------------------------------------------------------------------

function exportBlocker(): string {
  if (!script) return 'Nothing to export.';
  if (script.approval !== 'approved') return 'Approve the PROPOSED material first (see the note above).';
  if (script.series === 'shield_moments' && !clipActive()) return 'Shield Moments must be real gameplay: add your own PIXPAKO recording on the left.';
  if (!$<HTMLInputElement>('#x-review').checked) return 'Tick the review box to confirm a person approved this post.';
  if (typeof MediaRecorder === 'undefined' || !('captureStream' in canvas)) return 'This browser cannot record video. Try a recent Chrome, Edge or Firefox.';
  return '';
}

function updateExport(): void {
  const why = exportBlocker();
  $<HTMLButtonElement>('#x-video').disabled = !!why || exporting;
  $<HTMLButtonElement>('#x-thumb').disabled = !script || exporting;
  $<HTMLButtonElement>('#x-json').disabled = !script;
  $<HTMLButtonElement>('#x-posted').disabled = !script || script.approval !== 'approved' || !$<HTMLInputElement>('#x-review').checked || exporting;
  $('#x-hint').textContent = why || `Records in real time (${script ? fmt(script.duration_sec) : ''}). Keep this tab open and visible until it finishes.`;
}
$<HTMLInputElement>('#x-review').addEventListener('change', updateExport);

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);

function pickMime(): string {
  const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return types.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

/** The script being recorded. The preview loop draws this one while exporting, whatever the form says. */
let exportScript: Script | null = null;
let abortExport: ((why: string) => void) | null = null;

function lockForExport(on: boolean): void {
  exporting = on;
  document.body.classList.toggle('pe-exporting', on);
  // Nothing on the left or in the script panel can change the post mid-recording.
  for (const sel of ['.pe-side', '.pe-script-head', '#s-scenes', '.pe-tabs']) {
    const node = document.querySelector<HTMLElement>(sel);
    if (node) node.inert = on;
  }
  $<HTMLInputElement>('#t-scrub').disabled = on;
  updateExport();
}

$('#x-video').addEventListener('click', async () => {
  if (exporting || exportBlocker() || !script) return;
  const s = script;
  const gen = scriptGen;
  stopPlayback();
  lockForExport(true); // synchronously, so a second click can't start a second export
  busy('Preparing…');
  let timer = 0;
  let video: MediaStreamTrack[] = [];
  try {
    if (!(await ensureSoundtrack()) || gen !== scriptGen) throw new Error('The post changed. Try again.');
    const mime = pickMime();
    video = canvas.captureStream(30).getVideoTracks();
    const audio = player.stream.stream.getAudioTracks();
    const rec = new MediaRecorder(new MediaStream([...video, ...audio]), { mimeType: mime || undefined, videoBitsPerSecond: sound.hd ? 12_000_000 : 6_000_000, audioBitsPerSecond: 160_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>((res) => (rec.onstop = () => res()));
    exportScript = s;
    director.reset();
    const clip = clipActive();
    if (clip) {
      clip.currentTime = 0;
      void clip.play().catch(() => undefined);
    }
    rec.start(250);
    await player.play(soundtrack?.buffer ?? null, 0);
    busy('Recording… 0%');
    timer = window.setInterval(() => busy(`Recording… ${Math.min(100, Math.round((player.time / s.duration_sec) * 100))}%`), 250);
    // Done when the audio clock passes the end, or (if audio stalls) when the wall clock does.
    const deadline = performance.now() + (s.duration_sec + 3) * 1000;
    const outcome = await new Promise<string>((res) => {
      abortExport = res;
      const check = (): void => {
        if (player.time >= s.duration_sec || !player.isPlaying || performance.now() > deadline) res('');
        else setTimeout(check, 40);
      };
      check();
    });
    abortExport = null;
    rec.stop();
    await stopped;
    if (outcome) throw new Error(outcome);
    const type = rec.mimeType || mime || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    download(new Blob(chunks, { type }), `pako-${slug(s.title)}-${s.aspect.replace(':', 'x')}.${ext}`);
    toast(`Exported ${ext.toUpperCase()}. Mark it as posted once it is live.`, 'ok', 5000);
    scrubT = s.duration_sec - 0.01;
  } catch (err) {
    toast(`Export stopped: ${err instanceof Error ? err.message : String(err)}`, 'error', 7000);
  } finally {
    abortExport = null;
    window.clearInterval(timer);
    video.forEach((t) => t.stop());
    player.stop();
    clipActive()?.pause();
    exportScript = null;
    busy(null);
    lockForExport(false);
    redraw();
  }
});

// The picture only renders while the tab is visible; a hidden tab would record a frozen frame.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && abortExport) abortExport('the tab was hidden. Keep PAKOENGINE visible while it records.');
});

$('#x-thumb').addEventListener('click', async () => {
  if (!script || exporting) return;
  stopPlayback();
  // Unapproved posts get a DRAFT mark on the thumbnail too, so a clean image can't leak early.
  const blob = await director.thumbnail(script, $<HTMLInputElement>('#s-thumb').value || script.thumbnail, script.approval !== 'approved');
  if (blob) download(blob, `pako-${slug(script.title)}-thumbnail.png`);
  settle(scrubT);
});

function disclosure(): string {
  return sound.voice === 'cloud' ? 'Made with AI-assisted video and an AI voice.' : 'Made with AI-assisted video.';
}

function postJson(s: Script): Record<string, unknown> {
  const j = outputJson(s, brief, { voice: sound.voice === 'cloud' ? `AI ${sound.provider} (PAKO: ${sound.voices[sound.provider].pako}, cast: ${sound.voices[sound.provider].cast}, Pip: ${sound.voices[sound.provider].pip})` : sound.voice === 'browser' ? 'none in export (browser preview only)' : 'none (captions)', music: MUSIC_LABEL[sound.music], aiDisclosure: disclosure() });
  if (s === script) {
    if (captionEdit !== null) j.caption = `${captionEdit}\n\n${disclosure()}`.trim();
    if (tagsEdit !== null) j.hashtags = tagsEdit.split(/\s+/).filter(Boolean);
    if (thumbEdit !== null) j.thumbnail_text = thumbEdit;
    if (pinnedEdit !== null) j.pinned_comment = pinnedEdit;
  }
  return j;
}

$('#x-json').addEventListener('click', () => {
  if (!script) return;
  download(new Blob([JSON.stringify(postJson(script), null, 2)], { type: 'application/json' }), `pako-${slug(script.title)}.json`);
});

$('#x-posted').addEventListener('click', () => {
  if (!script) return;
  ledger = recordPost(ledger, script);
  save(KEYS.ledger, ledger);
  toast('Added to the ledger. It will not be repeated.', 'ok');
  renderLedger();
  fillItems();
  setBrief(brief.series === 'story' ? { episode_id: null } : { item_id: null });
});

// ---- Batch ----------------------------------------------------------------------------------------

const today = new Date();
const bStart = $<HTMLInputElement>('#b-start');
bStart.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const bSize = $<HTMLInputElement>('#b-size');
bSize.value = String(brief.batch_size);
bSize.addEventListener('change', () => (brief = { ...brief, batch_size: Math.max(1, Math.min(60, Number(bSize.value) || 14)) }));
let ppd: 1 | 2 = 2;
seg('#b-ppd', '2', (v) => (ppd = v === '1' ? 1 : 2));
const bSeries = $('#b-series');
const defaultMix: SeriesId[] = ['story', 'trailer', 'invoice', 'rates_it', 'ask_merc', 'frozen_frame', 'quiz', 'countdown', 'garage_files'];
for (const s of SERIES) {
  const l = el('label', 'pe-check');
  const c = el('input');
  c.type = 'checkbox';
  c.value = s.id;
  c.checked = defaultMix.includes(s.id);
  l.append(c, ` ${s.name}`, el('small', 'muted', ` ${s.canon}`));
  bSeries.append(l);
}

$('#b-plan').addEventListener('click', () => {
  const series = $$<HTMLInputElement>('input', bSeries).filter((c) => c.checked).map((c) => c.value as SeriesId);
  const [y, m, d] = bStart.value.split('-').map(Number);
  const start = y && m && d ? new Date(y, m - 1, d) : new Date();
  brief.batch_size = Math.max(1, Math.min(60, Number(bSize.value) || 14));
  save(KEYS.brief, brief);
  batch = planBatch(brief, ledger, approvals, { series, startDate: start, postsPerDay: ppd });
  const note = $('#b-note');
  note.hidden = batch.length >= brief.batch_size;
  note.textContent = `Planned ${batch.length} of ${brief.batch_size}. The rest would repeat material or run one vibe three times in a row. Add series with other vibes, allow PROPOSED material, or approve more items.`;
  // The mix across the funnel: strangers need Discover posts, fans need Invest and Belong.
  const mix = (Object.keys(FUNNEL) as (keyof typeof FUNNEL)[]).map((k) => `${FUNNEL[k].name} ${batch.filter((p) => p.script.funnel === k).length}`).join(' · ');
  if (batch.length) {
    note.hidden = false;
    note.textContent = `${batch.length >= brief.batch_size ? '' : note.textContent + ' '}Mix: ${mix}. Hooks rotate A/B/C so you can compare them.`.trim();
  }
  renderBatch();
  $<HTMLButtonElement>('#b-json').disabled = !batch.length;
});

function renderBatch(): void {
  const list = $('#b-list');
  list.innerHTML = '';
  for (const p of batch) {
    const li = el('li');
    const b = el('button', 'pe-batch-row');
    b.type = 'button';
    const meta = el('span', 'pe-batch-meta mono', `${p.date}${p.slot ? ' · 2' : ''}`);
    const title = el('b', undefined, p.script.title);
    const sub = el('span', 'muted', `${seriesInfo(p.script.series).name} · ${TONE_LABEL[p.script.tone]} · ${p.script.duration_sec}s · ${FUNNEL[p.script.funnel].name} · hook ${'ABC'[p.script.hook]}: "${p.script.hooks[p.script.hook] ?? ''}"`);
    b.append(meta, title, sub, canonTag(p.script.canon, p.script.origin));
    b.addEventListener('click', () => {
      const first = p.script.items[0]!;
      const m = findMaterial(first);
      setBrief(m?.series === 'story' ? { series: 'story', episode_id: m.episode!.id, item_id: null, season: null } : { series: p.script.series, item_id: first, episode_id: null });
      syncForm();
      showTab('create');
    });
    li.append(b);
    list.append(li);
  }
}

$('#b-json').addEventListener('click', () => {
  const out = { engine: 'PAKOENGINE', created: new Date().toISOString(), config: brief, posts: batch.map((p) => ({ date: p.date, slot: p.slot, ...postJson(p.script) })) };
  download(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), `pakoengine-batch-${fileStamp()}.json`);
});

function renderLedger(): void {
  const n = Object.keys(ledger.used).length;
  $('#b-ledger').textContent = n ? `${n} items posted, ${ledger.jokes.length} jokes and lines spent. Recent vibes: ${ledger.tones.slice(-4).map((t) => TONE_LABEL[t]).join(', ') || 'none'}.` : 'Nothing posted yet. Use "Mark as posted" after a post goes live.';
  $('#chip-ledger-text').textContent = `${n} posted`;
}
$('#b-reset').addEventListener('click', () => {
  if (!confirm('Forget everything that was marked as posted? Batches may then repeat old posts.')) return;
  ledger = emptyLedger();
  save(KEYS.ledger, ledger);
  renderLedger();
  fillItems();
  rebuild();
});

// ---- Bible ----------------------------------------------------------------------------------------

let bibleFilter = 'all';
seg('#bi-filter', 'all', (v) => {
  bibleFilter = v;
  renderBible();
});
$('#bi-approve-owner').addEventListener('click', () => {
  approvals = approveOwnerBible(approvals);
  save(KEYS.approvals, approvals);
  toast('Approved every PROPOSED item from your bible. PAKOENGINE drafts still need your review.', 'ok', 5000);
  renderBible();
  fillItems();
  rebuild();
});

const passes = (canon: Canon, origin: Origin): boolean =>
  bibleFilter === 'all' || (bibleFilter === 'engine' ? origin === 'engine' : canon === bibleFilter);

/** Approve / Reject toggles. SKITs are usable by default, so they only get Reject. */
function approveButtons(id: string, skit = false): HTMLElement {
  const wrap = el('span', 'pe-approve');
  const state = approvals[id];
  const options = skit ? ([['rejected', 'Reject']] as const) : ([['approved', 'Approve'], ['rejected', 'Reject']] as const);
  for (const [v, label] of options) {
    const b = el('button', `pe-mini${state === v ? ' on' : ''}`, state === v ? (v === 'approved' ? 'Approved' : 'Rejected') : label);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (approvals[id] === v) delete approvals[id];
      else approvals[id] = v;
      save(KEYS.approvals, approvals);
      renderBible();
      fillItems();
      rebuild();
    });
    wrap.append(b);
  }
  return wrap;
}

function entryList(title: string, entries: readonly Entry[]): HTMLElement | null {
  const shown = entries.filter((e) => passes(e.canon, e.origin));
  if (!shown.length) return null;
  const sec = el('section', 'pe-bible-sec');
  sec.append(el('h3', undefined, title));
  const ul = el('ul', 'pe-entries');
  for (const e of shown) {
    const li = el('li');
    const head = el('div', 'pe-entry-head');
    head.append(el('b', undefined, e.name), canonTag(e.canon, e.origin));
    li.append(head, el('p', undefined, e.text));
    ul.append(li);
  }
  sec.append(ul);
  return sec;
}

/** The story above the episodes: spine, world rules, writing rules, arcs and threads. */
function spineSection(): HTMLElement {
  const sec = el('section', 'pe-bible-sec');
  const h = el('h3', undefined, 'Story spine');
  h.append(' ', el('span', 'pe-tag engine', 'PAKOENGINE draft'));
  sec.append(h, el('p', undefined, SPINE.premise));
  const facts = el('dl', 'pe-season-facts');
  for (const [k, v] of [['Series question', SPINE.question], ['Theme', SPINE.theme], ['The lie he believes', SPINE.lie], ['The truth he learns', SPINE.truth]] as const) facts.append(el('dt', undefined, k), el('dd', undefined, v));
  sec.append(facts);
  const shape = el('ul', 'pe-plain');
  for (const x of SPINE.shape) shape.append(el('li', undefined, x));
  sec.append(shape);
  const list = (title: string, items: string[]): HTMLElement => {
    const d = el('details', 'pe-ep');
    const sum = el('summary');
    sum.append(el('b', undefined, title), el('span', 'muted', `${items.length}`));
    const ul = el('ul', 'pe-plain');
    for (const x of items) ul.append(el('li', undefined, x));
    d.append(sum, ul);
    return d;
  };
  sec.append(
    list('World rules', WORLD_RULES.map((r) => `${r.rule} (first shown in ${r.shownIn})`)),
    list('Writing rules', [...WRITING_RULES]),
    list('Character arcs', ARCS.map((a) => `${a.who}: ${a.start} → ${a.end} ${a.stages.map((x) => `[S${x.seasons}] ${x.beat}`).join(' ')}`)),
    list('Threads (setups and payoffs)', THREADS.map((t) => `${t.name} (${t.kind === 'mystery' ? 'mystery, never resolved' : 'pays off'}): ${t.beats.map((b) => `${b.ep} ${b.role}`).join(' → ')}`)),
  );
  return sec;
}

function renderBible(): void {
  const body = $('#bi-body');
  body.innerHTML = '';
  if (bibleFilter === 'all' || bibleFilter === 'CANON') {
    const core = el('section', 'pe-bible-sec');
    core.append(el('h3', undefined, 'Canon core'));
    const ol = el('ul', 'pe-plain');
    for (const c of CANON_CORE) ol.append(el('li', undefined, c));
    core.append(ol, el('p', 'pe-hint', `Playable today: ${PLAYABLE_TODAY.join(', ')}. Story only: ${STORY_ONLY.join(', ')}.`));
    body.append(core);
  }
  if (bibleFilter === 'all' || bibleFilter === 'engine') body.append(spineSection());
  const voice = entryList('PAKO', TRAITS);
  if (voice) body.append(voice);
  const lines = entryList('Voice', VOICE_LINES);
  if (lines) {
    const notes = el('ul', 'pe-plain');
    for (const n of VOICE_NOTES) notes.append(el('li', undefined, n));
    lines.append(notes);
    body.append(lines);
  }
  if (bibleFilter === 'all') {
    const rules = el('section', 'pe-bible-sec');
    rules.append(el('h3', undefined, 'Rules'));
    const ul = el('ul', 'pe-plain');
    for (const r of RULES) ul.append(el('li', undefined, r));
    rules.append(ul);
    body.append(rules);
  }
  for (const [title, list] of [['Acts', ACTS], ['Places', PLACES], ['Cast', CAST], ['Running gags', GAGS]] as const) {
    const s = entryList(title, list);
    if (s) body.append(s);
  }
  const mys = MYSTERIES.filter((m) => bibleFilter === 'all' || bibleFilter === 'PROPOSED' || (bibleFilter === 'engine' && m.origin === 'engine'));
  if (mys.length) {
    const s = el('section', 'pe-bible-sec');
    s.append(el('h3', undefined, 'Open mysteries (never resolve)'));
    const ul = el('ul', 'pe-plain');
    for (const m of mys) {
      const li = el('li', undefined, m.question);
      if (m.origin === 'engine') li.append(' ', el('span', 'pe-tag engine', 'PAKOENGINE draft'));
      ul.append(li);
    }
    s.append(ul);
    body.append(s);
  }

  // Seasons with their episodes.
  for (const season of SEASONS) {
    const eps = EPISODES.filter((e) => e.season === season.n && passes(e.canon, e.origin));
    if (!eps.length) continue;
    const s = el('section', 'pe-bible-sec');
    const h = el('h3', undefined, `Season ${season.n} · ${season.title}`);
    if (season.origin === 'engine') h.append(' ', el('span', 'pe-tag engine', 'PAKOENGINE draft'));
    const card = el('div', 'pe-season');
    card.append(el('p', 'pe-tagline', season.tagline), el('p', 'pe-hint', season.logline));
    const facts = el('dl', 'pe-season-facts');
    for (const [k, v] of [['Theme', season.theme], ['Arc', season.arc], ['Season question', season.question], ['Home set', SET_LABEL[season.set]]] as const) facts.append(el('dt', undefined, k), el('dd', undefined, v));
    card.append(facts);
    const trailer = el('button', 'btn pe-small', 'Make trailer');
    trailer.type = 'button';
    trailer.addEventListener('click', () => {
      setBrief({ series: 'trailer', item_id: `trailer.${season.n}`, episode_id: null, duration_sec: brief.duration_sec >= 120 ? 30 : brief.duration_sec });
      syncForm();
      showTab('create');
    });
    const tActs = el('div', 'pe-actions');
    tActs.append(trailer);
    if (season.origin === 'engine') {
      const all = el('button', 'btn pe-small', `Approve all of Season ${season.n}`);
      all.type = 'button';
      all.addEventListener('click', () => {
        for (const e of EPISODES.filter((x) => x.season === season.n)) if (approvals[`ep.${e.id}`] !== 'rejected') approvals[`ep.${e.id}`] = 'approved';
        approvals[`trailer.${season.n}`] = 'approved';
        save(KEYS.approvals, approvals);
        toast(`Season ${season.n} approved. You can still reject single episodes.`, 'ok');
        renderBible();
        fillItems();
        rebuild();
      });
      tActs.append(all);
    }
    card.append(tActs);
    s.append(h, card);
    for (const e of eps) {
      const d = el('details', 'pe-ep');
      const sum = el('summary');
      sum.append(el('span', 'mono', e.id), el('b', undefined, e.title), canonTag(e.canon, e.origin));
      if (ledger.used[`ep.${e.id}`]) sum.append(el('span', 'pe-tag ok', 'posted'));
      d.append(sum);
      const beats = el('ol', 'pe-beats');
      for (const [k, b] of [['Hook', e.hook], ['Setup', e.setup], ['Complication', e.complication], ['Turn', e.turn], ['Choice', e.choice], ['Ending', e.ending]] as const) {
        const li = el('li');
        li.append(el('b', undefined, `${k}: `), b.visual);
        if (b.line) li.append(el('q', undefined, `${b.line.who}: ${b.line.text}`));
        if (b.onScreen) li.append(el('i', undefined, ` [${b.onScreen}]`));
        beats.append(li);
      }
      d.append(beats);
      const c = CRAFT[e.id];
      if (c) {
        const box = el('div', 'pe-craft');
        box.append(
          el('p', undefined, `Question: ${c.question}`),
          el('p', undefined, `Hooks: A "${c.hooks[0]}" · B "${c.hooks[1]}" · C "${c.hooks[2]}"`),
          el('p', undefined, `Linger on: ${c.detail}`),
          el('p', undefined, `Pinned comment: ${c.pinned}`),
          el('p', undefined, `Opening: ${c.opening === 'cold' ? 'cold open (the decisive moment first, then rewind)' : 'straight'}`),
        );
        const ts = THREADS.flatMap((t) => t.beats.filter((b) => b.ep === e.id).map((b) => `${b.role === 'plant' ? 'plants' : b.role === 'payoff' ? 'pays off' : 'echoes'} "${t.name}"`));
        if (ts.length) box.append(el('p', undefined, `Threads: ${ts.join(' · ')}`));
        d.append(box);
      }
      if (e.invoice) d.append(el('p', 'pe-hint', `Invoice line: ${e.invoice}`));
      if (e.draftedBeats && e.origin === 'owner') d.append(el('p', 'pe-hint', 'Title from your bible; beats drafted by PAKOENGINE.'));
      const acts = el('div', 'pe-actions');
      if (e.canon === 'PROPOSED') acts.append(approveButtons(`ep.${e.id}`));
      const make = el('button', 'btn pe-small', 'Make video');
      make.type = 'button';
      make.addEventListener('click', () => {
        setBrief({ series: 'story', episode_id: e.id, item_id: null });
        syncForm();
        showTab('create');
      });
      acts.append(make);
      d.append(acts);
      s.append(d);
    }
    body.append(s);
  }

  // Series and their items.
  const s = el('section', 'pe-bible-sec');
  s.append(el('h3', undefined, 'Endless series'));
  for (const info of SERIES.filter((x) => x.id !== 'story')) {
    const items = materialFor(info.id).filter((m) => passes(m.canon, m.origin));
    if (!items.length && !passes(info.canon, info.origin)) continue;
    const d = el('details', 'pe-ep');
    const sum = el('summary');
    sum.append(el('b', undefined, info.name), canonTag(info.canon, info.origin), el('span', 'muted', `${materialFor(info.id).length} items`));
    d.append(sum, el('p', 'pe-hint', info.pitch));
    const ul = el('ul', 'pe-items');
    for (const m of items) {
      const li = el('li');
      const label = m.item?.turn.line?.text ?? m.item?.turn.onScreen ?? m.title;
      li.append(el('span', undefined, m.series === 'invoice' || m.series === 'countdown' ? label : `${m.title.replace(/^[^:]+:\s*/, '')}: ${label}`));
      if (m.origin === 'engine') li.append(el('span', 'pe-tag engine', 'draft'));
      if (ledger.used[m.id]) li.append(el('span', 'pe-tag ok', 'posted'));
      if (m.canon === 'PROPOSED' || m.origin === 'engine') li.append(approveButtons(m.id, m.canon === 'SKIT'));
      ul.append(li);
    }
    d.append(ul);
    s.append(d);
  }
  body.append(s);
}

// ---- Growth ---------------------------------------------------------------------------------------

function renderGrowth(): void {
  const lore = loreCoverage(ledger, brief.allow_proposed);
  $('#g-lore-fill').style.width = `${lore.total ? (lore.known / lore.total) * 100 : 0}%`;
  $('#g-lore').textContent = `${lore.known} of ${lore.total} facts shown so far${brief.allow_proposed ? ' (CANON and PROPOSED)' : ' (CANON only)'}. ${lore.next.length ? `Next to reveal: ${lore.next.join(' · ')}` : 'Fans have seen everything. Time for a new season.'}`;

  const stages = $('#g-stages');
  stages.innerHTML = '';
  stages.append(el('span', 'pe-label', 'From stranger to fan'));
  const fl = el('ul', 'pe-plain');
  for (const f of Object.values(FUNNEL)) fl.append(el('li', undefined, `${f.name}: ${f.goal} Watch: ${f.measure}.`));
  stages.append(fl);
  stages.append(el('span', 'pe-label', 'Growth plan'));
  const days = Math.max(0, Math.ceil((new Date(today.getFullYear(), 11, 24).getTime() - today.getTime()) / 86400000));
  stages.append(el('p', 'pe-note', today.getMonth() === 11 && today.getDate() <= 24 ? `Christmas Countdown is live: ${days} days to Christmas Eve. Post today's countdown (December ${today.getDate()}).` : 'Christmas Countdown runs 1–24 December.'));
  for (const g of GROWTH_STAGES) {
    const d = el('details', 'pe-ep');
    const sum = el('summary');
    sum.append(el('b', undefined, g.name), el('span', 'muted', g.weeks));
    d.append(sum, el('p', 'pe-hint', g.goal));
    const ul = el('ul', 'pe-plain');
    for (const m of g.moves) ul.append(el('li', undefined, m));
    d.append(ul);
    stages.append(d);
  }
  stages.append(el('p', 'pe-hint', 'No tool can promise an audience size. What compounds is a consistent voice, a daily habit, and mysteries fans want to talk about.'));

  const gHost = $('#g-guard');
  gHost.innerHTML = '';
  for (const g of GUARDRAILS) {
    const l = el('label', 'pe-check');
    const c = el('input');
    c.type = 'checkbox';
    c.checked = !!guard[g.id];
    c.addEventListener('change', () => {
      guard[g.id] = c.checked;
      save(KEYS.guard, guard);
    });
    l.append(c, ` ${g.text}`);
    gHost.append(l);
  }

  const mHost = $('#g-metrics');
  mHost.innerHTML = '';
  const posted = Object.entries(ledger.used).filter(([, d]) => d !== 'planned').sort((a, b) => (a[1] < b[1] ? 1 : -1));
  if (!posted.length) {
    mHost.append(el('p', 'pe-hint', 'Mark posts as posted to log their results here.'));
    return;
  }
  const table = el('table', 'pe-table');
  const head = el('tr');
  head.append(el('th', undefined, 'Post'), ...METRICS.map((m) => el('th', undefined, m.name)), el('th', undefined, 'Follows / 1k'));
  table.append(head);
  const totals = { views: 0, follows: 0 };
  for (const [id, date] of posted.slice(0, 40)) {
    const m = findMaterial(id);
    const row = el('tr');
    row.append(el('td', undefined, `${date} · ${m?.title ?? id}`));
    const rec = (metrics[id] ??= {});
    const per = el('td', 'mono');
    const calc = (): void => {
      per.textContent = rec.views ? ((rec.follows ?? 0) / rec.views * 1000).toFixed(1) : '–';
    };
    for (const k of METRICS) {
      const td = el('td');
      const inp = el('input');
      inp.type = 'number';
      inp.min = '0';
      inp.placeholder = k.hint;
      inp.value = rec[k.id] !== undefined ? String(rec[k.id]) : '';
      inp.addEventListener('change', () => {
        if (inp.value === '') delete rec[k.id];
        else rec[k.id] = Number(inp.value);
        save(KEYS.metrics, metrics);
        calc();
      });
      td.append(inp);
      row.append(td);
    }
    calc();
    row.append(per);
    table.append(row);
    totals.views += rec.views ?? 0;
    totals.follows += rec.follows ?? 0;
  }
  mHost.append(el('div', 'pe-table-wrap'));
  mHost.lastElementChild!.append(table);
  if (totals.views) mHost.append(el('p', 'pe-hint', `Overall: ${(totals.follows / totals.views * 1000).toFixed(1)} follows per 1,000 views across ${totals.views.toLocaleString()} views.`));
}

// ---- Start ----------------------------------------------------------------------------------------

fillItems();
showConfig();
renderLedger();
rebuild();

const hints = readDeviceHints();
director
  .load(useLiteCharacter(hints, 2))
  .then(() => {
    const chip = $('#chip-model');
    chip.classList.add('on');
    $('#chip-model-text').textContent = 'PAKO ready';
    redraw();
  })
  .catch((err: unknown) => {
    $('#chip-model').classList.add('err');
    $('#chip-model-text').textContent = 'PAKO failed to load';
    toast(`Could not load the PAKO model: ${err instanceof Error ? err.message : String(err)}`, 'error', 8000);
  });

// Debug handle for the browser test harness.
(window as unknown as { pakoengine: unknown }).pakoengine = {
  director,
  get script() {
    return script;
  },
  setBrief,
  player,
};

