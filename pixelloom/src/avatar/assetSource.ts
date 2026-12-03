/** Where an avatar file comes from. IPFS sources can be fetched from any gateway and cached. */
export type AvatarSource = { kind: 'ipfs'; cid: string; path: string } | { kind: 'url'; url: string };

const CID_V0 = /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/;
const CID_V1 = /^b[a-z2-7]{50,}$/;
const SAFE_PATH = /^(\/[\w.\-~%]+)*$/;

export const isCid = (s: string): boolean => CID_V0.test(s) || CID_V1.test(s);

function cleanPath(p: string): string | null {
  const path = p.replace(/\/+$/, '');
  if (!path) return '';
  if (!SAFE_PATH.test(path) || path.split('/').includes('..')) return null;
  return path;
}

const isLocal = (host: string): boolean => host === 'localhost' || host === '127.0.0.1';

/**
 * Accepts `ipfs://CID[/path]`, a bare CID, any gateway URL (`https://gw/ipfs/CID`,
 * `https://CID.ipfs.gw`), or a plain HTTPS URL to a .glb/.vrm. Returns null if unusable.
 */
export function parseAvatarSource(raw: string): AvatarSource | null {
  const input = raw.trim().replace(/^["'`]+|["'`]+$/g, '');
  if (!input) return null;

  const ipfs = /^ipfs:\/\/(?:ipfs\/)?([^/?#]+)([^?#]*)/i.exec(input);
  if (ipfs) {
    const path = cleanPath(ipfs[2] ?? '');
    return isCid(ipfs[1]!) && path !== null ? { kind: 'ipfs', cid: ipfs[1]!, path } : null;
  }

  const bare = /^([^/?#\s]+)((?:\/[^?#\s]*)?)$/.exec(input);
  if (bare && isCid(bare[1]!)) {
    const path = cleanPath(bare[2] ?? '');
    return path === null ? null : { kind: 'ipfs', cid: bare[1]!, path };
  }

  // Files bundled with the site, e.g. "/avatars/pizzarophuges-v1.glb" (same origin, no CORS).
  if (/^\/(?!\/)/.test(input)) {
    const path = input.split(/[?#]/)[0]!;
    return /^(\/[\w.\-~]+)+$/.test(path) && !path.split('/').includes('..') ? { kind: 'url', url: path } : null;
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url.hostname))) return null;
  if (url.username || url.password) return null;

  const pathStyle = /^\/ipfs\/([^/]+)(.*)$/.exec(url.pathname);
  if (pathStyle && isCid(pathStyle[1]!)) {
    const path = cleanPath(pathStyle[2] ?? '');
    if (path !== null) return { kind: 'ipfs', cid: pathStyle[1]!, path };
  }
  const sub = /^([^.]+)\.ipfs\./.exec(url.hostname);
  if (sub && isCid(sub[1]!)) {
    const path = cleanPath(url.pathname);
    if (path !== null) return { kind: 'ipfs', cid: sub[1]!, path };
  }
  return { kind: 'url', url: url.toString() };
}

/** Splits pasted text (commas, spaces, newlines) into unique sources. */
export function splitSources(raw: string): AvatarSource[] {
  const seen = new Set<string>();
  const out: AvatarSource[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const s = parseAvatarSource(part);
    if (!s) continue;
    const key = sourceKey(s);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  }
  return out;
}

/** Stable id for a source (used for the library, the cache, and the saved selection). */
export const sourceKey = (s: AvatarSource): string => (s.kind === 'ipfs' ? `ipfs:${s.cid}${s.path}` : s.url);

export const sourceToString = (s: AvatarSource): string => (s.kind === 'ipfs' ? `ipfs://${s.cid}${s.path}` : s.url);

/** Normalises a gateway setting to "https://host[/prefix]" (no trailing /ipfs). Null if invalid. */
export function normalizeGateway(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url.hostname))) return null;
  const prefix = url.pathname.replace(/\/ipfs(\/.*)?$/, '').replace(/\/+$/, '');
  return `${url.origin}${prefix}`;
}

export const FALLBACK_GATEWAYS = ['https://gateway.pinata.cloud', 'https://ipfs.io', 'https://dweb.link'] as const;

/** Candidate download URLs in order: the user's gateway first, then public fallbacks. */
export function candidateUrls(src: AvatarSource, preferredGateway: string): string[] {
  if (src.kind === 'url') return [src.url];
  const gateways = [normalizeGateway(preferredGateway), ...FALLBACK_GATEWAYS].filter((g): g is string => !!g);
  return [...new Set(gateways)].map((g) => `${g}/ipfs/${src.cid}${src.path}`);
}

/** True if the bytes start with a binary glTF 2.0 header. */
export function isGlb(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 20) return false;
  const v = new DataView(bytes);
  return v.getUint32(0, true) === 0x46546c67 /* "glTF" */ && v.getUint32(4, true) === 2;
}
