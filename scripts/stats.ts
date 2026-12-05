import { generate } from '../src/core/growth';
import { getSpecies } from '../src/species';
import { buildTreeGeometry } from '../src/render/geometry';

const spec = getSpecies('ginkgo-biloba');
const tree = generate(spec, 20261204, 80);
const built = buildTreeGeometry(tree, spec, 'summer');
const byOrder = new Map<number, number>();
for (const s of tree.segments) byOrder.set(s.order, (byOrder.get(s.order) ?? 0) + 1);
console.log('orders', Object.fromEntries([...byOrder.entries()].sort((a, b) => a[0] - b[0])));
console.log('segments', tree.segments.length, 'leaves', tree.leaves.length, 'organs', tree.organs.length);
console.log('stats', built.stats);
