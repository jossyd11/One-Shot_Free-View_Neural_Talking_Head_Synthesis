import { describe, expect, it } from 'vitest';
import { Material, Texture, type BufferGeometry, type Mesh, type WebGLRenderer } from 'three';
import type { ArcadeGame, RenderModel } from '../../src/pixpako/arcade/types';
import { ArcadeView } from '../../src/pixpako/render/ArcadeView';
import { makeProp } from '../../src/pixpako/render/props';

/**
 * GPU resources freed by the arcade renderer. Runs headless: a stub renderer, no DOM. Disposal is
 * observed through three.js 'dispose' events, which is what frees GPU memory in a real renderer.
 */

const stubRenderer = { render: () => undefined } as unknown as WebGLRenderer;
const stubLayer = { replaceChildren: () => undefined, appendChild: () => undefined } as unknown as HTMLElement;

const model = (extra: Partial<RenderModel> = {}): RenderModel => ({ camera: { x: 0, y: 2 }, arena: { width: 20 }, actors: [], ...extra });
const game = (m: () => RenderModel): ArcadeGame => ({ info: { id: 'tug' }, render: m }) as unknown as ArcadeGame;

/** Every geometry and material in the view's scene right now. */
function resources(view: ArcadeView): { geos: Set<BufferGeometry>; mats: Set<Material> } {
  const geos = new Set<BufferGeometry>();
  const mats = new Set<Material>();
  view.scene.traverse((o) => {
    const m = o as Mesh;
    if (m.geometry) geos.add(m.geometry);
    for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mats.add(mat);
  });
  return { geos, mats };
}

const disposed = <T extends { addEventListener(t: 'dispose', f: () => void): void }>(things: Iterable<T>): Set<T> => {
  const out = new Set<T>();
  for (const t of things) t.addEventListener('dispose', () => out.add(t));
  return out;
};

describe('ArcadeView frees what it removes', () => {
  const full = model({
    markers: [
      { id: 'm1', x: 1, y: 0, r: 1, color: '#f00', fill: 0.5 },
      { id: 'm2', x: -1, y: 0, r: 2, color: '#0f0', fill: 1 },
    ],
    lines: [{ id: 'l1', from: [0, 0, 0], to: [1, 2, 0], color: '#fff', width: 0.1 }],
    balls: [{ id: 'b1', x: 0, y: 1, r: 0.3 }],
    boxes: [{ id: 'x1', x: 0, y: 0, w: 1, h: 1, color: '#c00', ribbon: '#ff0' }],
  } as Partial<RenderModel>);

  it('disposes the materials of removed markers, lines, balls and boxes, but never shared geometry', () => {
    let m = full;
    const view = new ArcadeView(stubRenderer, stubLayer, stubLayer);
    const g = game(() => m);
    view.frame(g, 0.016);
    const before = resources(view);
    // The arena (floor, mountains, snow) stays; everything the game drew goes away.
    m = model();
    const matsGone = disposed(before.mats);
    const geosGone = disposed(before.geos);
    view.frame(g, 0.016);
    const after = resources(view);
    const removedMats = [...before.mats].filter((x) => !after.mats.has(x));
    expect(removedMats.length).toBeGreaterThanOrEqual(6); // 2 per marker, 1 line, 1 ball, box + ribbon
    for (const x of removedMats) expect(matsGone.has(x), x.type).toBe(true);
    // Unit geometries are shared by every instance: removing objects must not free them.
    expect(geosGone.size).toBe(0);
  });

  it('reset() frees the same things as removal does', () => {
    const view = new ArcadeView(stubRenderer, stubLayer, stubLayer);
    view.frame(game(() => full), 0.016);
    const before = resources(view);
    const matsGone = disposed(before.mats);
    view.reset();
    view.frame(game(() => model()), 0.016);
    const after = resources(view);
    for (const x of before.mats) if (!after.mats.has(x)) expect(matsGone.has(x), x.type).toBe(true);
  });

  it('settles: repeating a game many times does not grow the scene', () => {
    const view = new ArcadeView(stubRenderer, stubLayer, stubLayer);
    const counts: number[] = [];
    for (let round = 0; round < 5; round++) {
      view.frame(game(() => full), 0.016);
      view.frame(game(() => model()), 0.016);
      view.reset();
      counts.push(resources(view).mats.size);
    }
    expect(new Set(counts).size).toBe(1);
  });
});

describe('weapon props free their textures', () => {
  it('disposes geometry, materials and texture maps', () => {
    const prop = makeProp('sword');
    const meshes: Mesh[] = [];
    prop.traverse((o) => (o as Mesh).isMesh && meshes.push(o as Mesh));
    // Headless runs have no canvas, so give one part a texture like the candy-cane stripes.
    const tex = new Texture();
    const mat = meshes[0]!.material as Material & { map: Texture | null };
    mat.map = tex;
    let texFreed = false;
    tex.addEventListener('dispose', () => (texFreed = true));
    const geos = disposed(meshes.map((m) => m.geometry));
    const mats = disposed(meshes.map((m) => m.material as Material));
    (prop.userData.dispose as () => void)();
    expect(texFreed).toBe(true);
    expect(geos.size).toBe(new Set(meshes.map((m) => m.geometry)).size);
    expect(mats.size).toBe(new Set(meshes.map((m) => m.material)).size);
  });
});

describe('PakoActor frees its skeleton', () => {
  it('disposes the cloned skeleton (and the bone texture the renderer gives it)', async () => {
    const { Bone, BufferGeometry: Geo, Float32BufferAttribute, Group, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } = await import('three');
    const { PakoActor } = await import('../../src/pixpako/render/PakoModel');
    // A one-bone skinned mesh stands in for the PIXPAKO GLB.
    const bone = new Bone();
    const geo = new Geo();
    geo.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    geo.setAttribute('skinIndex', new Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
    geo.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    const mesh = new SkinnedMesh(geo, new MeshBasicMaterial());
    mesh.add(bone);
    mesh.bind(new Skeleton([bone]));
    const scene = new Group();
    scene.add(mesh);
    const asset = { gltf: { scene, animations: [] }, clips: new Map(), height: 1 } as unknown as ConstructorParameters<typeof PakoActor>[0];
    const actor = new PakoActor(asset, 1.7, '#ff6b6b');
    let skel: InstanceType<typeof Skeleton> | null = null;
    actor.root.traverse((o) => {
      if ((o as InstanceType<typeof SkinnedMesh>).isSkinnedMesh) skel = (o as InstanceType<typeof SkinnedMesh>).skeleton;
    });
    expect(skel).not.toBeNull();
    expect(skel).not.toBe(mesh.skeleton); // a clone, not the original
    skel!.computeBoneTexture(); // what the renderer does on first draw
    let freed = false;
    skel!.boneTexture!.addEventListener('dispose', () => (freed = true));
    actor.dispose();
    expect(freed).toBe(true);
    // The shared original is untouched.
    expect(mesh.skeleton.bones[0]).toBe(bone);
  });
});
