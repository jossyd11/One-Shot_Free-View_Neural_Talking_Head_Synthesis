import type { MusicSort } from '../app/settings';
import type { TrackMeta } from './MusicStore';

const ACCEPT = /\.(mp3|wav|wave|ogg|oga|opus|flac|m4a|aac|webm)$/i;

export const isAudioFile = (f: { name: string; type: string }): boolean => f.type.startsWith('audio/') || ACCEPT.test(f.name);

/** "my_song-final.mp3" -> "my song-final" (display only; never parsed as HTML). */
export function cleanName(file: string): string {
  const base = file.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return (base || 'Untitled').slice(0, 120);
}

export function formatTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/**
 * Playlist order. "ramp" builds energy: calm openers first, bangers last, like a DJ warming up a
 * room (the idea behind the Spotify dance-friendly-playlist project, from our own analysis).
 */
export function sortTracks(tracks: readonly TrackMeta[], by: MusicSort): TrackMeta[] {
  const ready = (t: TrackMeta): number => (t.analysis ? 0 : 1); // un-analysed tracks go last
  const key: Record<MusicSort, (a: TrackMeta, b: TrackMeta) => number> = {
    added: (a, b) => a.addedAt - b.addedAt,
    name: (a, b) => a.name.localeCompare(b.name),
    danceability: (a, b) => (b.analysis?.danceability ?? 0) - (a.analysis?.danceability ?? 0),
    bpm: (a, b) => (a.analysis?.bpm ?? 0) - (b.analysis?.bpm ?? 0),
    ramp: (a, b) => rampScore(a) - rampScore(b),
  };
  return [...tracks].sort((a, b) => ready(a) - ready(b) || key[by](a, b) || a.addedAt - b.addedAt);
}

const rampScore = (t: TrackMeta): number => (t.analysis ? 0.6 * t.analysis.energy + 0.4 * t.analysis.danceability : 0);

export function nextIndex(count: number, current: number, dir: 1 | -1): number {
  if (count <= 0) return -1;
  return (((current + dir) % count) + count) % count;
}

/** Ducking level for this frame (1 = full volume). */
export function duckLevel(opts: { enabled: boolean; level: number; aiSpeaking: boolean }): number {
  return opts.enabled && opts.aiSpeaking ? Math.max(0, Math.min(1, opts.level)) : 1;
}

/** Whether Dance mode should be dancing right now. */
export function shouldDance(o: { mode: 'auto' | 'on' | 'off'; playing: boolean; danceability: number; threshold: number }): boolean {
  if (!o.playing || o.mode === 'off') return false;
  return o.mode === 'on' || o.danceability >= o.threshold;
}
