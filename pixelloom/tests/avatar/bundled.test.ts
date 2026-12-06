import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../src/avatar/library';

/** Extensions the studio's loader can decode (GLTFLoader + MeshoptDecoder + three-vrm). */
const SUPPORTED = new Set(['EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp', 'KHR_texture_transform', 'KHR_materials_emissive_strength', 'VRMC_vrm', 'VRM']);

interface Gltf {
  extensionsRequired?: string[];
  skins?: { joints: number[] }[];
  meshes: { extras?: { targetNames?: string[] }; primitives: { targets?: unknown[] }[] }[];
  animations?: { name?: string }[];
}

function readGlb(path: string): Gltf {
  const b = readFileSync(path);
  expect(b.readUInt32LE(0), 'glTF magic').toBe(0x46546c67);
  expect(b.readUInt32LE(4), 'glTF version').toBe(2);
  expect(b.readUInt32LE(8), 'header length matches the file').toBe(b.byteLength);
  const len = b.readUInt32LE(12);
  expect(b.readUInt32LE(16), 'first chunk is JSON').toBe(0x4e4f534a);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8')) as Gltf;
}

const bundled = PRESETS.filter((p) => p.source?.startsWith('/avatars/'));

describe('bundled characters', () => {
  it('every bundled preset file exists in public/ and is small enough for phones', () => {
    expect(bundled.map((p) => p.label)).toEqual(expect.arrayContaining(['Pizzarophuges', 'Chagy', 'PIXPAKO']));
    for (const p of bundled) {
      const file = resolve(__dirname, '../../public', p.source!.slice(1));
      expect(existsSync(file), p.source).toBe(true);
      expect(statSync(file).size, p.source).toBeLessThan(5 * 1024 * 1024);
    }
  });

  it.each(bundled.map((p) => [p.label, p.source!] as const))('%s is a valid, skinned GLB the loader can decode', (_label, source) => {
    const j = readGlb(resolve(__dirname, '../../public', source.slice(1)));
    for (const ext of j.extensionsRequired ?? []) expect(SUPPORTED.has(ext), `${source} requires ${ext}`).toBe(true);
    expect(j.skins?.length, 'skin').toBeGreaterThan(0);
    expect(j.animations?.length, 'animation clips').toBeGreaterThan(0);
  });

  it('Pizzarophuges and Chagy keep their 16 mouth shapes and their clips', () => {
    const pizza = readGlb(resolve(__dirname, '../../public/avatars/pizzarophuges-v2.glb'));
    const chagy = readGlb(resolve(__dirname, '../../public/avatars/chagy-v1.glb'));
    for (const j of [pizza, chagy]) {
      expect(j.meshes[0]!.extras?.targetNames).toHaveLength(16);
      expect(j.meshes[0]!.extras!.targetNames).toContain('jawOpen');
    }
    expect(pizza.animations).toHaveLength(21);
    const names = chagy.animations!.map((a) => a.name);
    expect(names).toHaveLength(29);
    expect(names).toEqual(expect.arrayContaining(['Idle', 'Hello_Wave', 'Two_Hand_Cheer', 'Applause', 'Talk_Explain', 'Talk_Agree', 'Talk_Emphasis']));
  });
});
