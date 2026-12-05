import { describe, expect, it } from 'vitest';
import { AZURE_VOICES, DEFAULT_VOICES, KOKORO_VOICES, Pacer, deliveryFor } from '../../src/pakoengine/voices';
import { encodeWav, kokoroSpeed } from '../../src/pakoengine/kokoro';
import type { Speaker } from '../../src/pakoengine/bible';

describe('voice delivery', () => {
  const az = DEFAULT_VOICES.azure;

  it('gives PAKO a dry delivery and the hum his whisper', () => {
    expect(deliveryFor('PAKO', 'dry_comedy', 'azure', az)).toEqual({ voice: az.pako, rate: -6, pitch: -4 });
    expect(deliveryFor('THE HUM', 'mystery', 'azure', az)).toMatchObject({ voice: az.pako, style: 'whispering' });
    expect(deliveryFor('PIP', 'heartfelt', 'azure', az).voice).toBe('en-US-AnaNeural');
  });

  it('only uses Azure voice names that are on the list, for every character', () => {
    const ids = new Set(AZURE_VOICES.map((v) => v.id));
    const cast: Speaker[] = ['PAKO', 'CHAGY', 'MAMA CRUST', 'DISPATCHER', 'PIP', 'SQUIRREL', 'MARU', 'BIGBANG', 'THE HUM', 'ONE', 'OLD BRASS'];
    for (const who of cast) {
      const d = deliveryFor(who, 'action', 'azure', az);
      expect(ids.has(d.voice), who).toBe(true);
      expect(Math.abs(d.rate ?? 0)).toBeLessThanOrEqual(30);
      expect(Math.abs(d.pitch ?? 0)).toBeLessThanOrEqual(20);
    }
  });

  it('sends OpenAI only the chosen voices, no Azure-only settings', () => {
    const o = DEFAULT_VOICES.openai;
    expect(deliveryFor('PAKO', 'mystery', 'openai', o)).toEqual({ voice: 'onyx' });
    expect(deliveryFor('THE HUM', 'mystery', 'openai', o)).toEqual({ voice: 'onyx' });
    expect(deliveryFor('CHAGY', 'mystery', 'openai', o)).toEqual({ voice: 'nova' });
  });
});

describe('Kokoro (free, in the browser)', () => {
  const k = DEFAULT_VOICES.kokoro;
  const cast: Speaker[] = ['PAKO', 'CHAGY', 'MAMA CRUST', 'DISPATCHER', 'PIP', 'SQUIRREL', 'MARU', 'BIGBANG', 'THE HUM', 'ONE', 'OLD BRASS'];

  it('uses only listed Kokoro voices, with speed and no Azure-only settings', () => {
    const ids = new Set(KOKORO_VOICES.map((v) => v.id));
    for (const who of cast) {
      const d = deliveryFor(who, 'mystery', 'kokoro', k);
      expect(ids.has(d.voice), who).toBe(true);
      expect(d.style).toBeUndefined();
      expect(d.pitch).toBeUndefined();
      expect(kokoroSpeed(d.rate)).toBeGreaterThanOrEqual(0.7);
      expect(kokoroSpeed(d.rate)).toBeLessThanOrEqual(1.4);
    }
    for (const v of Object.values(k)) expect(ids.has(v)).toBe(true);
  });

  it('encodes lines as 16-bit mono WAV for the browser cache', () => {
    const wav = new DataView(encodeWav(new Float32Array([0, 1, -1, 2]), 24000));
    const tag = (o: number): string => String.fromCharCode(...[0, 1, 2, 3].map((i) => wav.getUint8(o + i)));
    expect(tag(0)).toBe('RIFF');
    expect(tag(8)).toBe('WAVE');
    expect(wav.getUint32(24, true)).toBe(24000);
    expect(wav.getUint32(40, true)).toBe(8);
    expect(wav.getInt16(46, true)).toBe(32767);
    expect(wav.getInt16(48, true)).toBe(-32768);
    expect(wav.getInt16(50, true)).toBe(32767); // clipped
  });
});

describe('free-tier pacing', () => {
  it('allows 18 lines per rolling minute, then waits for the oldest to age out', async () => {
    let now = 0;
    const slept: number[] = [];
    const pacer = new Pacer(18, 60_000, () => now, async (ms) => {
      slept.push(ms);
      now += ms;
    });
    for (let i = 0; i < 18; i++) {
      await pacer.wait();
      now += 100;
    }
    expect(slept).toEqual([]);
    expect(pacer.delay()).toBeGreaterThan(58_000);
    await pacer.wait();
    expect(now).toBeGreaterThanOrEqual(60_000);
    expect(slept.every((ms) => ms <= 1000)).toBe(true);
  });
});
