import { generate } from '../src/core/growth';
import { getSpecies } from '../src/species';
import type { Segment } from '../src/core/types';

for (const id of ['ginkgo-biloba', 'metasequoia-glyptostroboides']) {
  const spec = getSpecies(id);
  for (const age of [20, 80]) {
    const tree = generate(spec, 20261204, age);
    const H = tree.stats.heightM;
    const branches = tree.segments.filter((s) => s.order === 1);
    const bands = new Array(10).fill(0);
    const lengthBands = new Array(10).fill(0);
    for (const s of tree.segments) {
      if (s.order < 1 || s.deathYear !== null) continue;
      const y = (s.start[1] / H) * 10;
      const b = Math.min(9, Math.max(0, Math.floor(y)));
      bands[b]++;
      lengthBands[b] += Math.hypot(s.end[0] - s.start[0], s.end[1] - s.start[1], s.end[2] - s.start[2]);
    }
    const roots = branches.filter((s) => s.parentId >= 0 && tree.segments[s.parentId]?.order === 0 && s.deathYear === null);
    const firstY = roots.length ? Math.min(...roots.map((s) => s.start[1])) : 0;
    const tiers = [...new Set(roots.map((s) => s.start[1].toFixed(2)))].map(Number).sort((a, b) => a - b);
    const gaps = tiers.slice(1).map((v, i) => v - tiers[i]).filter((v) => v > 0.05);
    const meanGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
    const angles = roots.map((s) => angleFromVertical(s));
    const tercile = (i: number) => {
      const subset = branches.filter((s) => {
        const y = s.start[1] / H;
        return i === 0 ? y < 1 / 3 : i === 1 ? y >= 1 / 3 && y < 2 / 3 : y >= 2 / 3;
      });
      if (!subset.length) return null;
      const vals = subset.map(angleFromVertical).sort((a, b) => a - b);
      return [vals[Math.floor(vals.length * 0.1)], vals[Math.floor(vals.length * 0.9)]];
    };
    console.log(JSON.stringify({
      species: id, age, H: +H.toFixed(1), crown: +tree.stats.crownWidthM.toFixed(1),
      firstBranchY: +firstY.toFixed(2), firstBranchRatio: +(firstY / H).toFixed(3),
      order1Count: branches.length, meanTierGapM: +meanGap.toFixed(2),
      angleAll: [Math.min(...angles), Math.max(...angles)].map((v) => +v.toFixed(1)),
      angleTerciles: [tercile(0), tercile(1), tercile(2)],
      branchCountByHeightDecile: bands,
      branchLengthByHeightDecile: lengthBands.map((v) => +v.toFixed(1)),
    }));
  }
}

function angleFromVertical(s: Segment): number {
  const dx = s.end[0] - s.start[0];
  const dy = s.end[1] - s.start[1];
  const dz = s.end[2] - s.start[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-9) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, dy / len))) * 180) / Math.PI;
}
