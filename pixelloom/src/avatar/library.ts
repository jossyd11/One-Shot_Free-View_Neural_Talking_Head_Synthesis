import { parseAvatarSource, sourceKey, sourceToString } from './assetSource';
import { tr } from '../i18n';

export interface AvatarEntry {
  /** 'builtin', 'vrm-sample', or a source key like "ipfs:<cid>". */
  id: string;
  label: string;
  /** ipfs://… or https://… (absent for the built-in character). */
  source?: string;
  /** Tried when `source` fails, e.g. the IPFS copy of a file bundled with the site. */
  fallback?: string;
  note: string;
  removable: boolean;
  /** AI co-host name to use with this character (presets only). */
  persona?: string;
}

export const SAMPLE_VRM_URL =
  'https://pixiv.github.io/three-vrm/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm';

const ipfsPreset = (cid: string, label: string, note: string, persona?: string): AvatarEntry => ({
  persona,
  id: `ipfs:${cid}`,
  label,
  source: `ipfs://${cid}`,
  note,
  removable: false,
});

const CHAGY_CID = 'bafybeib2tclwf2hghd5vzxopbysajvlry4f4m4gm7xdmkud5mbseb7gdfm';

export const PRESETS: readonly AvatarEntry[] = Object.freeze([
  { id: 'builtin', label: 'Loomie', note: tr('Built-in · instant'), removable: false, persona: 'Loomie' },
  {
    id: 'bundled:pizzarophuges',
    label: 'Pizzarophuges',
    // Meshopt-compressed (10 MB → 1.9 MB, same look and the same 16 mouth shapes and 21 clips).
    source: '/avatars/pizzarophuges-v2.glb',
    note: tr('Bundled · 2 MB · lip-sync'),
    removable: false,
    persona: 'Pizzarophuges',
  },
  {
    // From Google Drive (pixpako.glb, 38 MB): 2048 px WebP textures, meshopt geometry/animation. Also the PIXPAKO game hero.
    id: 'bundled:pixpako',
    label: 'PIXPAKO',
    source: '/avatars/pixpako-v2.glb',
    note: tr('Bundled · 2 MB · body & fingers'),
    removable: false,
    persona: 'Pako',
  },
  {
    // chagy-lipsync-v3.glb from Google Drive (on IPFS as …gdfm), meshopt-compressed 27 MB → 2.2 MB and
    // served by the site, so it no longer depends on public IPFS gateways (which rate-limit).
    // The id stays the CID so a saved choice and its card thumbnail carry over.
    ...ipfsPreset(CHAGY_CID, 'Chagy', tr('Bundled · 2 MB · talks & gestures'), 'Chagy'),
    source: '/avatars/chagy-v1.glb',
    fallback: `ipfs://${CHAGY_CID}`,
  },
  ipfsPreset('bafybeiaxfru4l24hawqchhrsf6nt4c7ed5qux3k77aip4hq5z7quifqoi4', tr('Chagy (idle)'), tr('IPFS · 26 MB · idle only'), 'Chagy'),
  { id: 'vrm-sample', label: tr('VRM sample'), source: SAMPLE_VRM_URL, note: tr('Downloads ~10 MB'), removable: false },
]);

const MAX_SAVED = 24;
const MAX_THUMBS = 40;
const THUMB_PREFIX = 'data:image/jpeg;base64,';

/** User-added avatars and card thumbnails, persisted in localStorage. */
export class AvatarLibrary {
  private saved: AvatarEntry[] = [];
  private thumbs: Record<string, string> = {};

  constructor(
    private readonly storage: Storage | null,
    private readonly key = 'pixelloom.avatars.v1',
  ) {
    try {
      const raw = JSON.parse(storage?.getItem(key) ?? '{}') as { saved?: unknown; thumbs?: unknown };
      if (Array.isArray(raw.saved)) {
        for (const e of raw.saved as Partial<AvatarEntry>[]) {
          const src = typeof e?.source === 'string' ? parseAvatarSource(e.source) : null;
          if (src && typeof e.label === 'string') this.saved.push(entryFor(src, e.label.slice(0, 40)));
        }
      }
      if (raw.thumbs && typeof raw.thumbs === 'object') {
        for (const [id, url] of Object.entries(raw.thumbs as Record<string, unknown>)) {
          if (typeof url === 'string' && url.startsWith(THUMB_PREFIX)) this.thumbs[id] = url;
        }
      }
    } catch {
      /* corrupt storage: start empty */
    }
  }

  entries(): AvatarEntry[] {
    return [...PRESETS, ...this.saved];
  }

  get(id: string): AvatarEntry | undefined {
    return this.entries().find((e) => e.id === id);
  }

  /** Adds (or returns the existing) entry for a pasted source. */
  add(rawSource: string, label?: string): AvatarEntry | null {
    const src = parseAvatarSource(rawSource);
    if (!src) return null;
    const existing = this.get(sourceKey(src));
    if (existing) return existing;
    const entry = entryFor(src, label ?? defaultLabel(this.saved.length));
    this.saved.unshift(entry);
    this.saved = this.saved.slice(0, MAX_SAVED);
    this.persist();
    return entry;
  }

  remove(id: string): void {
    this.saved = this.saved.filter((e) => e.id !== id);
    delete this.thumbs[id];
    this.persist();
  }

  rename(id: string, label: string): void {
    const e = this.saved.find((x) => x.id === id);
    if (!e || !label.trim()) return;
    e.label = label.trim().slice(0, 40);
    this.persist();
  }

  thumb(id: string): string | undefined {
    return this.thumbs[id];
  }

  setThumb(id: string, dataUrl: string): void {
    if (!dataUrl.startsWith(THUMB_PREFIX) || dataUrl.length > 60_000) return;
    delete this.thumbs[id];
    this.thumbs[id] = dataUrl;
    const ids = Object.keys(this.thumbs);
    for (const old of ids.slice(0, Math.max(0, ids.length - MAX_THUMBS))) delete this.thumbs[old];
    this.persist();
  }

  private persist(): void {
    try {
      this.storage?.setItem(
        this.key,
        JSON.stringify({ saved: this.saved.map(({ label, source }) => ({ label, source })), thumbs: this.thumbs }),
      );
    } catch {
      /* quota: thumbnails are optional */
    }
  }
}

function entryFor(src: ReturnType<typeof parseAvatarSource> & object, label: string): AvatarEntry {
  const ipfs = src.kind === 'ipfs';
  return {
    id: sourceKey(src),
    label,
    source: sourceToString(src),
    note: ipfs ? `IPFS · ${src.cid.slice(0, 8)}…${src.cid.slice(-4)}` : src.url.startsWith('/') ? 'This site' : new URL(src.url).host,
    removable: true,
  };
}

const defaultLabel = (n: number): string => `My avatar ${n + 1}`;
