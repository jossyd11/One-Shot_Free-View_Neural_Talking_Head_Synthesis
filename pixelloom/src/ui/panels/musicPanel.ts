import type { Studio } from '../../app/Studio';
import type { TrackMeta } from '../../music/MusicStore';
import type { VibesSnapshot } from '../../vibes/VibeController';
import { formatTime } from '../../music/playlist';
import { $, $$, toast } from '../dom';
import { tr } from '../../i18n';

const pct = (v: number): string => `${Math.round(v * 100)}%`;

export function bindMusicPanel(studio: Studio, selectTab: (tab: string) => void): { toggleDance: () => void } {
  const music = studio.music;
  const list = $('#tracks');
  const dots = $$('#beat-dots i');
  dots[0]!.classList.add('down');
  const fill = $('#np-fill');
  const bar = $('#np-bar');
  const chip = $('#chip-music');
  const chipText = $('#chip-music-text');
  const playBtn = $<HTMLButtonElement>('#mu-play');
  const danceBtn = $('#btn-dance');
  const job = $('#mu-job');
  let tracks: TrackMeta[] = [];
  let currentId: string | null = null;
  let vibes: VibesSnapshot | null = null;

  // ---------------------------------------------------------------- playlist
  const row = (t: TrackMeta): HTMLElement => {
    const el = document.createElement('div');
    el.className = `track${t.id === currentId ? ' current' : ''}`;
    el.setAttribute('role', 'listitem');
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'track-main';
    main.title = tr("Play {name}", { name: t.name });
    const name = document.createElement('b');
    name.textContent = t.name; // file names are user input: textContent only
    const sub = document.createElement('small');
    const a = t.analysis;
    if (t.status === 'error') {
      sub.className = 'err';
      sub.textContent = t.error ?? tr('Could not analyse this file');
    } else if (!a) sub.textContent = tr('Analysing…');
    else sub.textContent = tr('{duration} · {bpm} BPM · {mood} · {pct} danceable', { duration: formatTime(t.duration), bpm: Math.round(a.bpm), mood: tr(a.mood), pct: pct(a.danceability) });
    main.append(name, sub);
    if (a) {
      const d = document.createElement('div');
      d.className = 'dbar';
      const i = document.createElement('i');
      i.style.width = pct(a.danceability);
      d.appendChild(i);
      main.appendChild(d);
    }
    // Vibes: detected vibes on every analysed song (>= 50%), or yes/no buttons while teaching.
    if (vibes?.enabled && !vibes.teaching) {
      const p = vibes.predictions[t.id] ?? {};
      const tags = document.createElement('div');
      tags.className = 'track-tags';
      for (const st of vibes.vibes) {
        const prob = p[st.vibe.id];
        if (prob === undefined || prob < 0.5) continue;
        const tag = document.createElement('span');
        tag.className = 'cap';
        tag.textContent = `${st.vibe.name} ${pct(prob)}`;
        tags.appendChild(tag);
      }
      if (tags.childElementCount) main.appendChild(tags);
    }
    main.addEventListener('click', () => void music.play(t.id));
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'card-x';
    x.textContent = '×';
    x.setAttribute('aria-label', tr("Remove {name}", { name: t.name }));
    x.addEventListener('click', () => {
      if (confirm(tr("Remove \"{name}\" from the playlist?", { name: t.name }))) void music.remove(t.id);
    });
    el.append(main);
    const teachId = vibes?.enabled ? vibes.teaching : null;
    if (teachId && t.analysis) {
      const label = studio.vibes.lib.labelsFor(teachId)[t.id];
      const vibeName = vibes!.vibes.find((v) => v.vibe.id === teachId)?.vibe.name ?? tr('this vibe');
      const box = document.createElement('div');
      box.className = 'teach';
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', tr("Is {name} {vibeName}?", { name: t.name, vibeName }));
      for (const [y, text] of [[1, tr('Yes')], [0, tr('No')]] as const) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.classList.toggle('on', label === y);
        b.setAttribute('aria-pressed', String(label === y));
        b.title = y ? tr('{text}, this song is {vibe}', { text, vibe: vibeName }) : tr('{text}, this song is not {vibe}', { text, vibe: vibeName });
        b.addEventListener('click', () => studio.vibes.label(teachId, t.id, label === y ? null : y));
        box.appendChild(b);
      }
      el.classList.add('with-teach');
      el.appendChild(box);
      const p = vibes!.predictions[t.id]?.[teachId];
      if (label === undefined && p !== undefined) main.title = tr("{vibeName}: {v} (guess)", { vibeName, v: pct(p) });
    }
    el.append(x);
    return el;
  };
  const renderList = (): void => list.replaceChildren(...tracks.map(row));
  studio.events.on('vibes', (snap) => {
    vibes = snap;
    renderList();
  });
  studio.events.on('library', (e) => {
    tracks = e.tracks;
    renderList();
    renderNowPlaying(music.current);
  });

  // ---------------------------------------------------------------- now playing
  const stat = (text: string): HTMLElement => {
    const s = document.createElement('span');
    s.className = 'cap';
    s.textContent = text;
    return s;
  };
  const renderNowPlaying = (t: TrackMeta | null): void => {
    $('#np-title').textContent = t?.name ?? tr('Nothing playing');
    const a = t?.analysis;
    $('#np-sub').textContent = !t
      ? tracks.length ? tr('Pick a song from the playlist.') : tr('Add songs below to start Dance Studio.')
      : a ? `${a.key} ${tr(a.mode)} · ${a.sections.length === 1 ? tr('1 section') : tr('{n} sections', { n: a.sections.length })}` : tr('Analysing…');
    const stats = $('#np-stats');
    stats.replaceChildren(
      ...(a ? [stat(`${Math.round(a.bpm)} BPM`), stat(tr("Danceability {v}", { v: pct(a.danceability) })), stat(tr("Energy {v}", { v: pct(a.energy) })), stat(a.mood)] : []),
    );
    $('#np-dur').textContent = formatTime(t ? music.player.duration || t.duration : 0);
    updateDanceNote();
  };
  studio.events.on('music', ({ playing, track }) => {
    currentId = track?.id ?? null;
    playBtn.textContent = playing ? tr('Pause') : tr('Play');
    chip.hidden = !playing;
    if (!playing) dots.forEach((d) => d.classList.remove('on'));
    renderNowPlaying(track);
    renderList();
  });

  // Beat dots + top-bar chip, driven by the audio clock (one event per beat).
  let pulseTimer: ReturnType<typeof setTimeout> | null = null;
  studio.events.on('beat', (b) => {
    dots.forEach((d, i) => d.classList.toggle('on', i === b.beatInBar));
    chipText.textContent = tr("♪ {v} BPM", { v: Math.round(b.bpm) });
    chip.classList.add('beat');
    if (pulseTimer) clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => chip.classList.remove('beat'), 90);
  });
  // Progress (4x a second is plenty for a seek bar).
  setInterval(() => {
    const d = music.player.duration;
    const p = music.player.position;
    fill.style.transform = `scaleX(${d ? Math.min(1, p / d) : 0})`;
    bar.setAttribute('aria-valuenow', String(d ? Math.round((p / d) * 100) : 0));
    $('#np-pos').textContent = formatTime(p);
  }, 250);

  const seekTo = (clientX: number): void => {
    const r = bar.getBoundingClientRect();
    if (music.player.duration) music.seek(((clientX - r.left) / r.width) * music.player.duration);
  };
  bar.addEventListener('click', (e) => seekTo(e.clientX));
  bar.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
    if (d) {
      e.preventDefault();
      music.seek(music.player.position + d);
    }
  });
  playBtn.addEventListener('click', () => {
    if (!tracks.length) return toast(tr('Add a song first.'));
    void music.toggle();
  });
  $('#mu-prev').addEventListener('click', () => void music.step(-1));
  $('#mu-next').addEventListener('click', () => void music.step(1));

  // ---------------------------------------------------------------- dance
  const updateDanceNote = (): void => {
    const caps = studio.stage.current?.capabilities;
    const a = music.current?.analysis;
    const s = studio.store.value;
    const parts: string[] = [];
    if (caps && !caps.dance) parts.push(tr('This character has no arms to animate, so it dances with a bounce, sway and nod.'));
    if (a && s.danceMode === 'auto' && a.danceability < s.danceThreshold) {
      parts.push(tr("This song is {pct} danceable, below your {threshold} threshold, so the avatar won't dance. Press Dance to dance anyway.", { pct: pct(a.danceability), threshold: pct(s.danceThreshold) }));
    }
    $('#dance-note').textContent = parts.join(' ');
  };
  studio.store.subscribe((_s, k) => (k === 'danceMode' || k === 'danceThreshold') && updateDanceNote());
  studio.events.on('avatar', updateDanceNote);
  studio.events.on('dance', ({ active }) => danceBtn.classList.toggle('active', active));

  const toggleDance = (): void => {
    if (music.dancing) return music.setDanceOverride(false);
    if (music.player.playing) return music.setDanceOverride(true);
    if (tracks.some((t) => t.analysis)) {
      void music.play().then(() => music.setDanceOverride(true));
      return;
    }
    selectTab('music');
    toast(tr('Add a song in the Music tab, then press Dance.'));
  };
  danceBtn.addEventListener('click', toggleDance);

  // ---------------------------------------------------------------- uploads
  const input = $<HTMLInputElement>('#music-file');
  const drop = $('#music-drop');
  const add = async (files: FileList | File[] | null | undefined): Promise<void> => {
    const arr = Array.from(files ?? []);
    if (!arr.length) return;
    const n = await music.addFiles(arr);
    if (n) toast(n === 1 ? tr('Added 1 song. Analysing tempo and beats…') : tr('Added {n} songs. Analysing tempo and beats…', { n }), 'ok');
  };
  input.addEventListener('change', () => {
    void add(input.files);
    input.value = '';
  });
  drop.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  });
  // Audio dropped anywhere while the Music tab is open goes to the playlist.
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation(); // don't let the avatar drop handler see it
    drop.classList.remove('over');
    void add(e.dataTransfer?.files);
  });

  studio.events.on('musicJob', ({ text }) => {
    job.hidden = text === null;
    if (text) job.title = text;
  });
  studio.events.on('musicError', ({ message }) => toast(message, 'error', 6000));

  return { toggleDance };
}
