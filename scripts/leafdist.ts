import { generate } from '../src/core/growth';
import { getSpecies } from '../src/species';
import type { Vec3 } from '../src/core/types';

const spec = getSpecies('ginkgo-biloba');
const tree = generate(spec, 20261204, 80);
const leaves = tree.leaves;
const q = { left: 0, right: 0, top: 0, bottom: 0 };
let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

const posOf = (l: (typeof leaves)[number]): Vec3 => {
  const s = tree.segments[l.segmentId];
  return [s.start[0] + (s.end[0] - s.start[0]) * l.t, s.start[1] + (s.end[1] - s.start[1]) * l.t, s.start[2] + (s.end[2] - s.start[2]) * l.t];
};

for (const l of leaves) {
  const p = posOf(l);
  if (p[0] < 0) q.left++;
  else q.right++;
  if (p[1] > tree.stats.heightM * 0.55) q.top++;
  else q.bottom++;
  minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
  minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
}
console.log('leaves', leaves.length, 'quadrants', q);
console.log('leaf bbox', { minX, maxX, minY, maxY }, 'tree height', tree.stats.heightM);
console.log('segments by order', tree.segments.reduce((m, s) => { m[s.order] = (m[s.order] ?? 0) + 1; return m; }, {} as Record<number, number>));
console.log('leaves by segment order', leaves.reduce((m, l) => { const o = tree.segments[l.segmentId]?.order ?? -1; m[o] = (m[o] ?? 0) + 1; return m; }, {} as Record<number, number>));
