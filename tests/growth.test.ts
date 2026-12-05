import { describe, expect, it } from 'vitest';
import { crownBaseRatioAtAge, dbhTarget, generate, heightTarget } from '../src/core/growth';
import { getSpecies, organPhase, seasonLeafColor, SPECIES_IDS } from '../src/species';
import { buildTreeGeometry } from '../src/render/geometry';

const ginkgo = getSpecies('ginkgo-biloba');

describe('determinism', () => {
  it('same species/seed/age produces the same canonical hash', () => {
    const a = generate(ginkgo, 12345, 40);
    const b = generate(ginkgo, 12345, 40);
    expect(a.hash).toBe(b.hash);
    expect(a.stats.segmentCount).toBe(b.stats.segmentCount);
  });

  it('different seeds produce different trees', () => {
    const a = generate(ginkgo, 1, 40);
    const b = generate(ginkgo, 2, 40);
    expect(a.hash).not.toBe(b.hash);
  });

  it('age N is a structural prefix of age M > N', () => {
    const young = generate(ginkgo, 777, 15);
    const old = generate(ginkgo, 777, 35);
    const oldPaths = new Set(old.segments.map((s) => s.path));
    expect(young.segments.every((s) => oldPaths.has(s.path))).toBe(true);
  });
});

describe('growth targets', () => {
  it('height follows the species curve and stays below hMax', () => {
    for (const id of SPECIES_IDS) {
      const spec = getSpecies(id);
      const tree = generate(spec, 42, Math.min(80, spec.maxAgeYears));
      expect(tree.stats.heightM).toBeGreaterThan(0.5);
      expect(tree.stats.heightM).toBeLessThanOrEqual(spec.growth.hMaxM + 2.0);
      expect(Math.abs(tree.stats.heightM - heightTarget(spec, tree.age))).toBeLessThan(0.25);
    }
  }, 20000);

  it('produces finite geometry and plausible bounds for every species', () => {
    for (const id of SPECIES_IDS) {
      const spec = getSpecies(id);
      const tree = generate(spec, 20261204, Math.min(45, spec.maxAgeYears));
      expect(Number.isFinite(tree.stats.dbhM)).toBe(true);
      expect(tree.stats.dbhM).toBeGreaterThan(0);
      expect(tree.stats.crownWidthM).toBeGreaterThan(0);
      expect(tree.bounds.max[1]).toBeGreaterThan(0);
      expect(tree.segments.every((s) => s.start.every(Number.isFinite) && s.end.every(Number.isFinite))).toBe(true);
    }
  });

  it('does not produce reproductive organs before maturity', () => {
    expect(generate(ginkgo, 9, 5).organs.length).toBe(0);
    expect(generate(ginkgo, 9, 50).organs.length).toBeGreaterThan(0);
  });

  it('calibrates DBH to the species curve', () => {
    for (const id of SPECIES_IDS) {
      const spec = getSpecies(id);
      const age = Math.min(60, spec.maxAgeYears);
      const tree = generate(spec, 11, age);
      expect(tree.stats.dbhM).toBeCloseTo(dbhTarget(spec, age), 5);
    }
  });

  it('keeps branch insertion heights fixed as the trunk thickens', () => {
    const young = generate(ginkgo, 777, 20);
    const old = generate(ginkgo, 777, 80);
    const oldByPath = new Map(old.segments.map((s) => [s.path, s]));
    for (const branch of young.segments.filter((s) => s.order === 1)) {
      const later = oldByPath.get(branch.path);
      if (!later) continue;
      expect(later.start[1]).toBeCloseTo(branch.start[1], 6);
    }
    for (const branch of old.segments.filter((s) => s.order === 1)) {
      const parent = old.segments[branch.parentId];
      if (!parent || parent.order >= branch.order) continue;
      expect(branch.start[1]).toBeCloseTo(parent.end[1], 6);
    }
  });

  it('produces species-specific branch tiers and crown bases', () => {
    for (const [id, minRatio, maxRatio, minGap, maxGap] of [
      ['ginkgo-biloba', 0.08, 0.25, 0.5, 1.3],
      ['metasequoia-glyptostroboides', 0.25, 0.45, 1.2, 2.6],
    ] as const) {
      const spec = getSpecies(id);
      const tree = generate(spec, 20261204, 80);
      const roots = tree.segments.filter(
        (s) => s.order === 1 && s.parentId >= 0 && tree.segments[s.parentId]?.order === 0 && s.deathYear === null,
      );
      const ys = [...new Set(roots.map((s) => +s.start[1].toFixed(2)))].sort((a, b) => a - b);
      const gaps = ys.slice(1).map((v, i) => v - ys[i]);
      const gapMean = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length);
      const firstRatio = (ys[0] ?? 0) / tree.stats.heightM;
      expect(firstRatio).toBeGreaterThan(minRatio);
      expect(firstRatio).toBeLessThan(maxRatio);
      expect(gapMean).toBeGreaterThan(minGap);
      expect(gapMean).toBeLessThan(maxGap);
      expect(tree.stats.crownBaseM / tree.stats.heightM).toBeGreaterThanOrEqual(minRatio - 0.02);
      expect(crownBaseRatioAtAge(spec, 80)).toBeGreaterThan(0);
      expect(
        tree.segments.some(
          (s) => s.deathYear === null && s.parentId >= 0 && tree.segments[s.parentId]?.deathYear !== null,
        ),
      ).toBe(false);
    }
  });

  it('tapers the trunk and keeps child branches thinner than their parent', () => {
    const tree = generate(ginkgo, 20261204, 80);
    const trunk = tree.segments.filter((s) => s.order === 0);
    const baseRadius = Math.max(...trunk.filter((s) => s.start[1] < 2).map((s) => s.radiusStart));
    const topRadius = Math.min(...trunk.filter((s) => s.start[1] > tree.stats.heightM * 0.8).map((s) => s.radiusStart));
    expect(baseRadius).toBeGreaterThan(topRadius * 3);

    const byId = new Map(tree.segments.map((s) => [s.id, s]));
    for (const child of tree.segments) {
      if (child.order === 0) continue;
      const parent = byId.get(child.parentId);
      if (!parent) continue;
      expect(child.radiusStart).toBeLessThanOrEqual(parent.radiusStart * 1.0001);
    }
  });
});

describe('seasons', () => {
  it('drops leaves in winter for deciduous species', () => {
    const summer = buildTreeGeometry(generate(ginkgo, 5, 25), ginkgo, 'summer');
    const winter = buildTreeGeometry(generate(ginkgo, 5, 25), ginkgo, 'winter');
    expect(summer.stats.leafFaces).toBeGreaterThan(0);
    expect(winter.stats.leafFaces).toBe(0);
    expect(winter.stats.triangles).toBeLessThan(summer.stats.triangles);
  });

  it('renders a visible leaf mass for every species', () => {
    for (const id of SPECIES_IDS) {
      const spec = getSpecies(id);
      const tree = generate(spec, 20261204, Math.min(80, spec.maxAgeYears));
      const built = buildTreeGeometry(tree, spec, 'summer');
      expect(built.stats.leafFaces).toBeGreaterThan(3000);
      expect(built.stats.leafTriangles).toBeGreaterThan(0);
    }
  }, 20000);

  it('uses autumn colour when present and exposes organs by month', () => {
    const autumn = seasonLeafColor(ginkgo, 'autumn');
    expect(autumn).toBe(ginkgo.leaves.colorAutumn);
    expect(organPhase(ginkgo, 'spring')).toBe('flower');
    expect(organPhase(ginkgo, 'autumn')).toBe('fruit');
  });
});
