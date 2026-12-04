import { describe, expect, it, vi } from 'vitest';
import { AvatarLibrary, PRESETS } from '../../src/avatar/library';
import { Speaker } from '../../src/audio/speech';
import { visemeOpenness } from '../../src/audio/visemes';

class MemoryStorage {
  m = new Map<string, string>();
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void { this.m.set(k, v); }
}

const CID = 'bafybeiaxfru4l24hawqchhrsf6nt4c7ed5qux3k77aip4hq5z7quifqoi4';
const CHAGY_CID = 'bafybeib2tclwf2hghd5vzxopbysajvlry4f4m4gm7xdmkud5mbseb7gdfm';
const NEW_CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';

describe('AvatarLibrary', () => {
  it('ships Pizzarophuges and Chagy with the site, with Chagy also on IPFS as a backup', () => {
    expect(PRESETS.find((p) => p.id === `ipfs:${CID}`)!.persona).toBe('Chagy');
    const pizza = PRESETS.find((p) => p.id === 'bundled:pizzarophuges')!;
    expect(pizza).toMatchObject({ source: '/avatars/pizzarophuges-v2.glb', persona: 'Pizzarophuges', removable: false });
    // Chagy keeps its old id (the CID), so a saved choice still finds it.
    const chagy = PRESETS.find((p) => p.id === `ipfs:${CHAGY_CID}`)!;
    expect(chagy).toMatchObject({ label: 'Chagy', source: '/avatars/chagy-v1.glb', fallback: `ipfs://${CHAGY_CID}`, removable: false });
  });

  it('accepts same-site avatar paths', () => {
    const lib = new AvatarLibrary(new MemoryStorage() as unknown as Storage, 'k');
    expect(lib.add('/avatars/custom.glb')).toMatchObject({ id: '/avatars/custom.glb', note: 'This site' });
  });

  it('adds, de-duplicates, persists and removes user avatars', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    const lib = new AvatarLibrary(storage, 'k');
    expect(lib.add(`https://gw.example/ipfs/${CID}`)!.id).toBe(`ipfs:${CID}`); // already a preset
    const e = lib.add(NEW_CID)!;
    expect(e).toMatchObject({ id: `ipfs:${NEW_CID}`, source: `ipfs://${NEW_CID}`, removable: true });
    expect(lib.add(`ipfs://${NEW_CID}`)).toBe(e);
    expect(lib.add('garbage')).toBeNull();
    const reloaded = new AvatarLibrary(storage, 'k');
    expect(reloaded.get(e.id)?.label).toBe(e.label);
    reloaded.rename(e.id, '  Stage outfit  ');
    expect(new AvatarLibrary(storage, 'k').get(e.id)!.label).toBe('Stage outfit');
    reloaded.remove(e.id);
    expect(new AvatarLibrary(storage, 'k').get(e.id)).toBeUndefined();
  });

  it('only stores small JPEG data-URL thumbnails and drops tampered entries', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    const lib = new AvatarLibrary(storage, 'k');
    lib.setThumb('x', 'data:image/jpeg;base64,AAAA');
    lib.setThumb('y', 'https://evil.example/track.png');
    lib.setThumb('z', `data:image/jpeg;base64,${'A'.repeat(70_000)}`);
    expect(lib.thumb('x')).toBe('data:image/jpeg;base64,AAAA');
    expect(lib.thumb('y')).toBeUndefined();
    expect(lib.thumb('z')).toBeUndefined();
    storage.setItem('k', JSON.stringify({ saved: [{ label: 'bad', source: 'javascript:alert(1)' }], thumbs: { a: 'javascript:x' } }));
    const tampered = new AvatarLibrary(storage, 'k');
    expect(tampered.entries()).toHaveLength(PRESETS.length);
    expect(tampered.thumb('a')).toBeUndefined();
  });
});

describe('Speaker caption-only lip-sync', () => {
  it('moves the mouth while a caption is shown with no voice', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const speaker = new Speaker(() => null);
    speaker.enqueue('Hello everyone, welcome back to the stream');
    await vi.advanceTimersByTimeAsync(0);
    let peak = 0;
    for (let i = 0; i < 40; i++) {
      await vi.advanceTimersByTimeAsync(50);
      peak = Math.max(peak, visemeOpenness(speaker.visemes(0.05)));
    }
    expect(speaker.speaking).toBe(true);
    expect(peak).toBeGreaterThan(0.3);
    await vi.runAllTimersAsync();
    expect(speaker.speaking).toBe(false);
    expect(visemeOpenness(speaker.visemes(1))).toBe(0);
    vi.useRealTimers();
  });
});
