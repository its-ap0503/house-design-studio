import { describe, expect, it } from 'vitest';
import designs from '@/data/designs.json';
import { type Design, makeDesign } from '@/design/generate';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import { writeGlb } from '@/render/glb';

const design = (designs as unknown as Design[]).find((d) => d.id === 'm020')!;
const project = makeDesign(design)!;

describe('3D model file', () => {
  it('holds the whole house in its true size, with every number in range', async () => {
    const { ctx, chunks } = new HouseBuilder(buildItem, buildSite).build(project);
    const asked = new Set<string>();
    const bytes = await writeGlb(project, ctx, chunks, async (m) => {
      asked.add(m.id);
      return { colour: new Uint8Array([1, 2, 3]), relief: new Uint8Array([4]), rough: new Uint8Array([5, 6]) };
    });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(8, true)).toBe(bytes.length);
    const length = view.getUint32(12, true);
    const file = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
    const at = 28 + length;
    expect(at % 4).toBe(0);
    expect(asked.size).toBeGreaterThan(10);
    expect(file.materials.length).toBeGreaterThanOrEqual(asked.size);

    const width: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3 };
    for (const a of file.accessors) {
      const v = file.bufferViews[a.bufferView];
      expect((a.byteOffset ?? 0) + a.count * width[a.type]! * 4).toBeLessThanOrEqual(v.byteLength);
      expect(v.byteOffset + v.byteLength).toBeLessThanOrEqual(file.buffers[0].byteLength);
    }
    let [low, high, wide] = [Infinity, -Infinity, 0];
    for (const m of file.meshes) for (const p of m.primitives) {
      const [pos, idx] = [file.accessors[p.attributes.POSITION], file.accessors[p.indices]];
      const v = file.bufferViews[idx.bufferView];
      const numbers = new Uint32Array(bytes.slice(at + v.byteOffset, at + v.byteOffset + idx.count * 4).buffer);
      let most = 0;
      for (const n of numbers) most = Math.max(most, n);
      expect(most).toBeLessThan(pos.count);
      for (const n of [...pos.min, ...pos.max]) expect(Number.isFinite(n)).toBe(true);
      wide = Math.max(wide, pos.max[0] - pos.min[0]);
      low = Math.min(low, pos.min[1]);
      high = Math.max(high, pos.max[1]);
    }
    // Y points up in this kind of file, so the ridge is the highest point there.
    const top = project.levels.reduce((a, l) => Math.max(a, l.elevation + l.height), 0);
    expect(high).toBeGreaterThan(top);
    expect(low).toBeGreaterThan(-5);
    expect(wide).toBeGreaterThan(5);
    expect(file.scenes[0].nodes.length).toBe(1);
  });
});
