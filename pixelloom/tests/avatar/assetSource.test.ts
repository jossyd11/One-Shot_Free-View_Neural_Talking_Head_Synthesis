import { describe, expect, it } from 'vitest';
import {
  candidateUrls,
  isCid,
  isGlb,
  normalizeGateway,
  parseAvatarSource,
  sourceKey,
  sourceToString,
  splitSources,
} from '../../src/avatar/assetSource';

const CID_A = 'bafybeiaxfru4l24hawqchhrsf6nt4c7ed5qux3k77aip4hq5z7quifqoi4';
const CID_B = 'bafybeib2tclwf2hghd5vzxopbysajvlry4f4m4gm7xdmkud5mbseb7gdfm';
const CID_V0 = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
const GW = 'https://amber-above-tern-129.mypinata.cloud';

describe('isCid', () => {
  it('accepts CIDv0 and base32 CIDv1', () => {
    expect(isCid(CID_A)).toBe(true);
    expect(isCid(CID_V0)).toBe(true);
    expect(isCid('bafy-not-a-cid')).toBe(false);
    expect(isCid('QmShort')).toBe(false);
  });
});

describe('parseAvatarSource', () => {
  it.each([
    [CID_B, { kind: 'ipfs', cid: CID_B, path: '' }],
    [`  "${CID_B}" `, { kind: 'ipfs', cid: CID_B, path: '' }],
    [`ipfs://${CID_B}`, { kind: 'ipfs', cid: CID_B, path: '' }],
    [`ipfs://ipfs/${CID_B}/avatar.glb`, { kind: 'ipfs', cid: CID_B, path: '/avatar.glb' }],
    [`${GW}/ipfs/${CID_B}`, { kind: 'ipfs', cid: CID_B, path: '' }],
    [`https://gateway.pinata.cloud/ipfs/${CID_V0}/models/a.glb?x=1`, { kind: 'ipfs', cid: CID_V0, path: '/models/a.glb' }],
    [`https://${CID_A}.ipfs.dweb.link/`, { kind: 'ipfs', cid: CID_A, path: '' }],
    ['https://example.com/avatars/me.glb', { kind: 'url', url: 'https://example.com/avatars/me.glb' }],
    ['http://localhost:5173/me.vrm', { kind: 'url', url: 'http://localhost:5173/me.vrm' }],
    ['/avatars/pizzarophuges-v2.glb', { kind: 'url', url: '/avatars/pizzarophuges-v2.glb' }],
    ['/avatars/a.glb?v=2', { kind: 'url', url: '/avatars/a.glb' }],
  ])('%s', (input, expected) => expect(parseAvatarSource(input)).toEqual(expected));

  it.each([
    '',
    'not a source',
    'http://example.com/a.glb', // plain http off localhost
    'javascript:alert(1)',
    'https://user:pass@example.com/a.glb',
    `ipfs://${CID_B}/../secret`,
    'ipfs://notacid',
    '//evil.example/a.glb', // protocol-relative: another origin
    '/avatars/../secret.glb',
    '/avatars/a b.glb',
  ])('rejects %s', (input) => expect(parseAvatarSource(input)).toBeNull());
});

describe('splitSources', () => {
  it('splits the comma-separated CID list from Pinata and de-duplicates', () => {
    const list = splitSources(`${CID_A},${CID_B}\n${GW}/ipfs/${CID_A}`);
    expect(list.map(sourceKey)).toEqual([`ipfs:${CID_A}`, `ipfs:${CID_B}`]);
    expect(sourceToString(list[0]!)).toBe(`ipfs://${CID_A}`);
  });
});

describe('gateways', () => {
  it('normalises gateway settings', () => {
    expect(normalizeGateway(`${GW}/`)).toBe(GW);
    expect(normalizeGateway(`${GW}/ipfs/${CID_B}`)).toBe(GW);
    expect(normalizeGateway('https://proxy.example/ipfs-gw/ipfs')).toBe('https://proxy.example/ipfs-gw');
    expect(normalizeGateway('ftp://x')).toBeNull();
    expect(normalizeGateway('nope')).toBeNull();
  });

  it('tries the preferred gateway first, then public fallbacks, without duplicates', () => {
    const urls = candidateUrls({ kind: 'ipfs', cid: CID_B, path: '' }, `${GW}/`);
    expect(urls[0]).toBe(`${GW}/ipfs/${CID_B}`);
    expect(urls).toContain(`https://gateway.pinata.cloud/ipfs/${CID_B}`);
    expect(new Set(urls).size).toBe(urls.length);
    expect(candidateUrls({ kind: 'ipfs', cid: CID_B, path: '' }, 'https://gateway.pinata.cloud')).toHaveLength(3);
    expect(candidateUrls({ kind: 'url', url: 'https://x.y/a.glb' }, GW)).toEqual(['https://x.y/a.glb']);
  });
});

describe('isGlb', () => {
  const header = (magic: number, version: number): ArrayBuffer => {
    const b = new ArrayBuffer(24);
    const v = new DataView(b);
    v.setUint32(0, magic, true);
    v.setUint32(4, version, true);
    return b;
  };
  it('checks the binary glTF 2.0 magic', () => {
    expect(isGlb(header(0x46546c67, 2))).toBe(true);
    expect(isGlb(header(0x46546c67, 1))).toBe(false);
    expect(isGlb(new TextEncoder().encode('<html>not found</html>...').buffer as ArrayBuffer)).toBe(false);
    expect(isGlb(new ArrayBuffer(4))).toBe(false);
  });
});
