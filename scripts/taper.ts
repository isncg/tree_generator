import { generate } from '../src/core/growth';
import { getSpecies } from '../src/species';

for (const id of ['ginkgo-biloba', 'metasequoia-glyptostroboides', 'cinnamomum-camphora', 'salix-babylonica', 'betula-platyphylla']) {
  const spec = getSpecies(id);
  const tree = generate(spec, 20261204, 60);
  const trunk = tree.segments.filter((s) => s.order === 0).sort((a, b) => a.start[1] - b.start[1]);
  const samples = [0.02, 0.2, 0.4, 0.6, 0.8, 0.95].map((f) => {
    const targetY = tree.stats.heightM * f;
    let best = trunk[0];
    for (const s of trunk) if (Math.abs(s.start[1] - targetY) < Math.abs(best.start[1] - targetY)) best = s;
    return [f, best.radiusStart * 2, best.radiusEnd * 2];
  });
  const branch = tree.segments.find((s) => s.order === 1);
  console.log(id, 'H', tree.stats.heightM.toFixed(1), 'DBH', (tree.stats.dbhM * 100).toFixed(1), 'trunk diam', samples.map((s) => `${s[0]}:${s[1].toFixed(2)}/${s[2].toFixed(2)}`).join(' '), 'first branch', branch ? (branch.radiusStart * 2).toFixed(2) : '-');
}
