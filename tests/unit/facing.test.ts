import { describe, expect, it } from 'vitest';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import designs from '@/data/designs.json';
import { type Design, makeDesign } from '@/design/generate';
import { offsetRegions, pointInRegion } from '@/geometry/polygon';

/* The light on a surface comes from the room it says it faces. A garden wall that says "bathroom" is black in the sun. */
describe('the room a surface says it faces', () => {
  const list = designs as Design[];
  for (const id of ['m008', 'm031', 'd021', 'd291', 'h241', 'h421']) {
    it(`is the one it stands in: ${id}`, () => {
      const project = makeDesign(list.find((d) => d.id === id)!)!;
      const { ctx, chunks } = new HouseBuilder(buildItem, buildSite).build(project);
      // Every room a little smaller, to be surely inside, and as far as a reveal or sill reaches into the wall.
      const rooms = new Map(ctx.geoms.map((g) => [g.level.id, g.rooms.map((r) => ({ id: r.id, sky: r.room?.open === 'sky', deep: offsetRegions([r.region], -0.1), wide: offsetRegions([r.region], 0.45) }))]));
      const wrong: string[] = [];
      let seen = 0;
      for (const c of chunks) for (const p of c.parts) {
        const here = rooms.get(p.levelId ?? '');
        if (!here) continue;
        const e = p.entityId ? project.entities[p.entityId] : undefined;
        if (e?.kind === 'railing' && e.use !== 'railing' && p.cls === 'railing' && p.space !== 'outside') wrong.push(`${e.use} ${p.space}`);
        if (p.space === undefined || p.cls === 'ceiling' || p.cls === 'cap') continue;
        seen++;
        const around = here.find((r) => r.id === p.space)?.wide;
        const v = p.mesh.positions;
        for (let i = 0; i < v.length; i += 3) {
          const at = { x: v[i]!, y: -v[i + 2]! };
          const inside = here.find((r) => !r.sky && r.deep.some((q) => pointInRegion(at, q)));
          if (around ? around.some((q) => pointInRegion(at, q)) : !inside) continue;
          wrong.push(`${p.cls} ${e?.kind ?? ''} ${p.entityId ?? ''} says ${p.space} at ${at.x.toFixed(2)}, ${at.y.toFixed(2)}${inside ? `, in ${inside.id}` : ''}`);
          break;
        }
      }
      expect(seen).toBeGreaterThan(50);
      expect(wrong).toEqual([]);
    });
  }
});

describe('an open plot', () => {
  it('is staked out until a wall, fence or hedge stands around it', () => {
    const project = makeDesign((designs as Design[]).find((d) => d.id === 'm008')!)!;
    const builder = new HouseBuilder(buildItem, buildSite);
    const lime = (): number => builder.build(project).chunks.find((c) => c.id === 'site')!.parts.filter((p) => p.material === 'paint:#f4f1e8:matt').length;
    expect(lime()).toBe(0);
    project.entities = Object.fromEntries(Object.entries(project.entities).filter(([, e]) => e.kind !== 'railing' || e.use === 'railing'));
    expect(lime()).toBe(1);
  });
});
