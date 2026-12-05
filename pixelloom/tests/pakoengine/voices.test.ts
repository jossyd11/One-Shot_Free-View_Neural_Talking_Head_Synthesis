import { describe, expect, it } from 'vitest';
import { AZURE_VOICES, DEFAULT_VOICES, Pacer, deliveryFor } from '../../src/pakoengine/voices';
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
