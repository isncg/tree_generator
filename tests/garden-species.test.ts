import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generate, heightTarget } from '../src/core/growth';
import { dist, dot } from '../src/core/math';
import type { Season } from '../src/core/types';
import { buildTreeGeometry } from '../src/render/geometry';
import { getSpecies, SPECIES_IDS } from '../src/species';

const ids = ['acer-palmatum', 'osmanthus-fragrans', 'prunus-persica', 'cedrus-deodara'] as const;
const seasons: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const reference = 20261204;

describe('species catalog', () => {
  it('offers every on-disk pack once, keeps its own id, and rejects unknown names', () => {
    const dir = fileURLToPath(new URL('../species/', import.meta.url));
    const files = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
    expect([...SPECIES_IDS].sort()).toEqual(files);
    for (const id of SPECIES_IDS) expect(getSpecies(id).id).toBe(id);
    expect(SPECIES_IDS[0]).toBe('ginkgo-biloba');
    expect(() => getSpecies('unknown')).toThrow('UNKNOWN_SPECIES');
    expect(() => getSpecies('constructor')).toThrow('UNKNOWN_SPECIES');
  });
  it.each([
    ['ginkgo-biloba', 'fd10e9f139028f1c', 57300],
    ['metasequoia-glyptostroboides', '1c2302cdb19dced8', 55356],
    ['cinnamomum-camphora', '4951097227500033', 57679],
    ['salix-babylonica', '3d2b937b73c7f95e', 47286],
    ['betula-platyphylla', '3f1b02f15110d01c', 58495],
  ] as const)('%s retains its reference individual and summer mesh', (id, hash, tris) => {
    const spec = getSpecies(id), t = generate(spec, reference, 80), g = buildTreeGeometry(t, spec, 'summer');
    try { expect([t.hash, g.stats.triangles]).toEqual([hash, tris]); } finally { g.geometry.dispose(); }
  });
});

describe('common garden trees', () => {
  it('does not show osmanthus drupes on a pollen-only individual', () => {
    const p = getSpecies('osmanthus-fragrans');
    for (const [seed, sex] of [[20261204, 'hermaphroditic'], [20261205, 'male']] as const) {
      const tree = generate(p, seed, 80), spring = buildTreeGeometry(tree, p, 'spring'), autumn = buildTreeGeometry(tree, p, 'autumn');
      try {
        expect(tree.sex).toBe(sex);
        expect(autumn.stats.flowerInstances).toBeGreaterThan(0);
        expect(spring.stats.fruitInstances > 0).toBe(sex !== 'male');
      } finally { spring.geometry.dispose(); autumn.geometry.dispose(); }
    }
  });
  it.each(ids)('%s: repeatable individuals, living attachments and persistent forks', id => {
    const spec = getSpecies(id), age = Math.min(80, spec.maxAgeYears);
    const older = generate(spec, reference, age), sapling = generate(spec, reference, 6);
    expect(generate(spec, reference, age).hash).toBe(older.hash);
    expect(generate(spec, 42, age).hash).not.toBe(older.hash);
    expect(older.stats.heightM).toBeCloseTo(heightTarget(spec, age), 3);
    expect(older.stats.heightM).toBeGreaterThan(sapling.stats.heightM);
    expect(sapling.leaves.length).toBeGreaterThan(0);
    expect(generate(spec, reference, 1).organs).toHaveLength(0);
    const laterByPath = new Map(older.segments.map(s => [s.path, s]));
    expect(sapling.segments.every(s => {
      const later = laterByPath.get(s.path);
      return !!later && later.birthYear === s.birthYear && dist(later.start, s.start) < 1e-6;
    })).toBe(true);
    expect(older.leaves.every(l => older.segments[l.segmentId].deathYear === null && l.t >= 0 && l.t <= 1)).toBe(true);
    expect(older.organs.length).toBeGreaterThan(0);
    expect(older.organs.every(o => older.segments[o.segmentId].deathYear === null)).toBe(true);
  });
  it.each(['acer-palmatum', 'osmanthus-fragrans'])('%s bears paired, opposite leaves on the actual nodes', id => {
    const spec = getSpecies(id), tree = generate(spec, 42, 35), leaves = tree.leaves;
    expect(leaves.length).toBeGreaterThan(100);
    const forks = new Map<number, number>();
    for (const s of tree.segments) if (s.order === 1 && s.deathYear === null && tree.segments[s.parentId].order === 0) {
      forks.set(s.parentId, (forks.get(s.parentId) ?? 0) + 1);
    }
    expect([...forks.values()].some(n => n === 2)).toBe(true);
    for (let i = 0; i < leaves.length; i += 2) {
      const a = leaves[i], b = leaves[i + 1];
      if (a?.kind !== 'single' || b?.kind !== 'single' || a.segmentId !== b.segmentId || a.t !== b.t || dot(a.rotation, b.rotation) >= -0.50) {
        throw new Error(`unpaired leaves at ${i}`);
      }
    }
  });
  it.each(ids)('%s keeps real seasonal foliage and fertile organs within the whole-tree budget', id => {
    const p = getSpecies(id), t = generate(p, reference, Math.min(80, p.maxAgeYears));
    const bare = buildTreeGeometry(t, p, 'summer', { showLeaves: false });
    try {
      expect(bare.stats.leafFaces).toBe(0);
      for (const season of seasons) {
        const g = buildTreeGeometry(t, p, season);
        try {
          const s = g.stats;
          expect(s.branchTriangles).toBe(bare.stats.branchTriangles);
          expect(s.triangles).toBe(g.geometry.getAttribute('position').count / 3);
          expect(s.triangles).toBe(s.branchTriangles + s.leafTriangles + s.organTriangles);
          expect(s.triangles).toBeLessThanOrEqual(60000);
          const leafy = (id === 'osmanthus-fragrans' || id === 'cedrus-deodara' || season !== 'winter') && !(id === 'prunus-persica' && season === 'spring');
          expect(s.leafFaces > 0).toBe(leafy);
          if ((id === 'prunus-persica' && season === 'spring') || (id === 'osmanthus-fragrans' && season === 'autumn')) expect(s.flowerInstances).toBeGreaterThan(0);
          if ((id === 'prunus-persica' && season === 'summer') || (id === 'acer-palmatum' && season === 'autumn')) expect(s.fruitInstances).toBeGreaterThan(0);
          if (id === 'cedrus-deodara' && season === 'autumn') {
            expect(s.flowerInstances).toBeGreaterThan(0);
            expect(s.fruitInstances).toBeGreaterThan(0);
          }
        } finally { g.geometry.dispose(); }
      }
    } finally { bare.geometry.dispose(); }
  }, 20000);
});
