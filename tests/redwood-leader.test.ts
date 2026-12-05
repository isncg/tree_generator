import { describe, expect, it } from 'vitest';
import { dbhTarget, generate } from '../src/core/growth';
import type { TreeModel } from '../src/core/types';
import { buildTreeGeometry } from '../src/render/geometry';
import { getSpecies } from '../src/species';

const pack = getSpecies('metasequoia-glyptostroboides');

// Isolate the actual generated leader so branch intersections can't masquerade as
// ledges. Keep the original model height, age, seed, paths, radii and bark frames.
function leaderOnly(tree: TreeModel): TreeModel {
  const segments = tree.segments.filter(s => s.order === 0).map((s, i) => ({ ...s, id: i, parentId: i - 1 }));
  return { ...tree, segments, leaves: [], organs: [] };
}

describe('dawn redwood leader taper', () => {
  it.each([20261204, 42, 777])('spreads whorl taper over height, including very short annual segments (seed %i)', seed => {
    for (const age of [5, 10, 40, 80, 200]) {
      const tree = generate(pack, seed, age), h = tree.stats.heightM;
      const stem = leaderOnly(tree).segments;
      const meanTaper = stem[0].radiusStart / h;
      let steepest = 0;
      for (const [i, s] of stem.entries()) {
        if (i) expect(s.radiusStart).toBe(stem[i - 1].radiusEnd);
        expect(s.radiusEnd).toBeGreaterThan(0);
        expect(s.radiusEnd).toBeLessThanOrEqual(s.radiusStart);
        if (s.end[1] < h * 0.94) steepest = Math.max(steepest, (s.radiusStart - s.radiusEnd) / (s.end[1] - s.start[1]));
      }
      expect(steepest, `age ${age}: radius lost per metre of height`).toBeLessThan(5 * meanTaper);
      const whorlBranches = tree.segments.filter(s => s.order === 1 && s.deathYear === null && tree.segments[s.parentId].order === 0);
      expect(whorlBranches.every(s => s.radiusStart <= tree.segments[s.parentId].radiusEnd + 1e-10)).toBe(true);
      expect(tree.stats.dbhM).toBeCloseTo(dbhTarget(pack, age), 6);
    }
  });

  it.each([20261204, 42, 777])('has no shelf-like bark faces above the root flare (seed %i)', seed => {
    const tree = generate(pack, seed, 80), h = tree.stats.heightM;
    const { geometry } = buildTreeGeometry(leaderOnly(tree), pack, 'winter');
    try {
      const pos = geometry.getAttribute('position'), norm = geometry.getAttribute('normal');
      let checked = 0, steepest = 0;
      for (let i = 0; i < pos.count; i += 3) {
        const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
        if (y < 0.15 * h || y > 0.94 * h) continue; // exclude the intentional buttress and terminal cap
        checked++;
        steepest = Math.max(steepest, Math.abs(norm.getY(i)));
      }
      expect(checked).toBeGreaterThan(100);
      expect(steepest).toBeLessThan(0.16); // side-wall normals stay nearly horizontal from every bearing
    } finally { geometry.dispose(); }
  });
});
