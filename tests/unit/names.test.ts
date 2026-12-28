import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

it('has no two files whose names differ only in capitals, which Windows takes for one', () => {
  const seen = new Map<string, string>();
  const clashes: string[] = [];
  for (const dir of ['src', 'electron', 'scripts']) {
    for (const f of readdirSync(dir, { recursive: true }).map(String).filter((n) => /\.(tsx?|mjs)$/.test(n))) {
      const key = `${dir}/${f}`.replace(/\.\w+$/, '').toLowerCase();
      if (seen.has(key)) clashes.push(`${seen.get(key)} and ${f}`);
      seen.set(key, f);
    }
  }
  expect(clashes).toEqual([]);
});
