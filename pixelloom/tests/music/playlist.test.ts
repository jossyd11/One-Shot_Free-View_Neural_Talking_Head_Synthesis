import { describe, expect, it } from 'vitest';
import { cleanName, duckLevel, formatTime, isAudioFile, nextIndex, shouldDance, sortTracks } from '../../src/music/playlist';
import type { TrackMeta } from '../../src/music/MusicStore';
import type { TrackAnalysis } from '../../src/music/analysis';
import { mixFrame } from '../../src/tracking/mixFrame';
import { EMPTY_FRAME, ZERO_VISEMES } from '../../src/tracking/types';
import { IDLE_POSE } from '../../src/dance/choreographer';

const t = (name: string, addedAt: number, a?: Partial<TrackAnalysis>): TrackMeta => ({
  id: name, name, size: 1, type: 'audio/mpeg', addedAt, duration: 180, status: a ? 'ready' : 'pending',
  analysis: a ? ({ bpm: 120, danceability: 0.5, energy: 0.5, ...a } as TrackAnalysis) : null,
});

describe('playlist helpers', () => {
  it('recognises audio files by type or extension', () => {
    expect(isAudioFile({ name: 'a.mp3', type: '' })).toBe(true);
    expect(isAudioFile({ name: 'a.bin', type: 'audio/flac' })).toBe(true);
    expect(isAudioFile({ name: 'avatar.glb', type: 'model/gltf-binary' })).toBe(false);
  });

  it('cleans names and formats times', () => {
    expect(cleanName('my_song__final.mp3')).toBe('my song final');
    expect(cleanName('.mp3')).toBe('Untitled');
    expect(cleanName(`${'x'.repeat(300)}.wav`)).toHaveLength(120);
    expect(formatTime(125.7)).toBe('2:05');
    expect(formatTime(NaN)).toBe('0:00');
  });

  it('sorts by danceability, warm-up ramp and BPM, with unanalysed tracks last', () => {
    const list = [
      t('chill', 1, { danceability: 0.3, energy: 0.2, bpm: 80 }),
      t('pending', 2),
      t('banger', 3, { danceability: 0.9, energy: 0.95, bpm: 128 }),
      t('mid', 4, { danceability: 0.6, energy: 0.5, bpm: 100 }),
    ];
    expect(sortTracks(list, 'danceability').map((x) => x.name)).toEqual(['banger', 'mid', 'chill', 'pending']);
    expect(sortTracks(list, 'ramp').map((x) => x.name)).toEqual(['chill', 'mid', 'banger', 'pending']);
    expect(sortTracks(list, 'bpm').map((x) => x.name)).toEqual(['chill', 'mid', 'banger', 'pending']);
    expect(sortTracks(list, 'added').map((x) => x.name)).toEqual(['chill', 'banger', 'mid', 'pending']);
    expect(list[0]!.name).toBe('chill'); // input not mutated
  });

  it('wraps next/previous', () => {
    expect(nextIndex(3, 2, 1)).toBe(0);
    expect(nextIndex(3, 0, -1)).toBe(2);
    expect(nextIndex(3, -1, 1)).toBe(0);
    expect(nextIndex(0, 0, 1)).toBe(-1);
  });

  it('ducks only while the AI speaks and ducking is on', () => {
    expect(duckLevel({ enabled: true, level: 0.3, aiSpeaking: true })).toBe(0.3);
    expect(duckLevel({ enabled: true, level: 0.3, aiSpeaking: false })).toBe(1);
    expect(duckLevel({ enabled: false, level: 0.3, aiSpeaking: true })).toBe(1);
    expect(duckLevel({ enabled: true, level: 7, aiSpeaking: true })).toBe(1);
  });

  it('decides when to dance', () => {
    const base = { playing: true, danceability: 0.6, threshold: 0.5 };
    expect(shouldDance({ ...base, mode: 'auto' })).toBe(true);
    expect(shouldDance({ ...base, mode: 'auto', danceability: 0.4 })).toBe(false);
    expect(shouldDance({ ...base, mode: 'on', danceability: 0 })).toBe(true);
    expect(shouldDance({ ...base, mode: 'off' })).toBe(false);
    expect(shouldDance({ ...base, mode: 'on', playing: false })).toBe(false);
  });

  it('mixFrame passes the dance state through to avatars', () => {
    const dance = { pose: IDLE_POSE, weight: 0.7 };
    const f = mixFrame({ face: EMPTY_FRAME, mic: ZERO_VISEMES, speech: ZERO_VISEMES, aiSpeaking: false, mode: 'face', emotion: null, eyeTracking: true, dance });
    expect(f.dance).toBe(dance);
    expect(mixFrame({ face: EMPTY_FRAME, mic: ZERO_VISEMES, speech: ZERO_VISEMES, aiSpeaking: false, mode: 'face', emotion: null, eyeTracking: true }).dance).toBeNull();
  });
});
