import { describe, expect, it } from 'vitest';
import { generate } from '../src/core/growth';
import { dist, sub, normalize } from '../src/core/math';
import type { TreeModel } from '../src/core/types';
import { buildTreeGeometry } from '../src/render/geometry';
import { getSpecies } from '../src/species';

const willow = getSpecies('salix-babylonica');
const seeds = [0, 42, 777, 20261204, 0xffffffff];

function shoots(tree: TreeModel) {
  // Follow topology, not the builder's naming convention. Each whip must have
  // one root on an outer spray and one terminal tip, even in the bare mesh.
  const roots = new Int32Array(tree.segments.length);
  const ends = new Map<number, number>();
  for (const s of tree.segments) if (s.order === 4) {
    const root = tree.segments[s.parentId].order < 4 ? s.id : roots[s.parentId];
    roots[s.id] = root;
    ends.set(root, s.id);
  }
  return [...ends].map(([a, b]) => [tree.segments[a], tree.segments[b]] as const);
}

describe('pendulous crown', () => {
  it('spreads in multiple directions on rising scaffolds, not just one outlier limb', () => {
    for (const seed of seeds) {
      const t = generate(willow, seed, 80), height = t.stats.heightM;
      const branches = t.segments.filter(s => s.order === 1);
      const forks = branches.filter(s => t.segments[s.parentId].order === 0);
      expect(forks.length).toBeGreaterThanOrEqual(4);
      expect(t.stats.crownBaseM / height).toBeLessThan(0.25);
      expect(branches.filter(s => s.end[1] > s.start[1]).length / branches.length).toBeGreaterThan(0.85);
      const crown = t.segments.filter(s => s.order >= 3);
      for (const az of [0, Math.PI/4, Math.PI/2, 3*Math.PI/4]) {
        const proj = crown.map(s => s.end[0]*Math.cos(az) + s.end[2]*Math.sin(az));
        const aspect = (Math.max(...proj) - Math.min(...proj)) / height;
        expect(aspect).toBeGreaterThan(0.78);
        expect(aspect).toBeLessThan(1.5);
      }
    }
  });

  it('carries attached, long, near-vertical whips with uneven hem and no ground mat', () => {
    for (const seed of seeds) {
      const t = generate(willow, seed, 80), lines = shoots(t);
      expect(t.segments.every(s => s.parentId < 0 || (s.parentId < s.id && dist(t.segments[s.parentId].end, s.start) < 1e-10))).toBe(true);
      expect(lines.length).toBeGreaterThan(100);
      const long = lines.filter(([a, b]) => a.start[1] - b.end[1] > 0.18*t.stats.heightM);
      expect(long.length / lines.length).toBeGreaterThan(0.6);
      expect(lines.filter(([,b]) => normalize(sub(b.end, b.start))[1] < -0.9).length / lines.length).toBeGreaterThan(0.85);
      const hem = lines.map(([,b]) => b.end[1]).sort((a,b) => a-b);
      expect(hem[0]).toBeGreaterThan(0.08);
      expect(hem[0]).toBeLessThan(0.16*t.stats.heightM);
      expect(hem[Math.floor(hem.length*0.85)] - hem[Math.floor(hem.length*0.15)]).toBeGreaterThan(2);
      expect(t.leaves.every(l => t.segments[l.segmentId].order >= 3 && l.kind === 'single' && l.leaf.shapeId === 'lanceolate' && l.t > 0 && l.t < 1)).toBe(true);
      expect(t.organs.every(o => {
        const s = t.segments[o.segmentId];
        return Math.abs(dist(o.position, s.start) + dist(o.position, s.end) - dist(s.start, s.end)) < 1e-8;
      })).toBe(true);
    }
  });

  it('keeps fork origins, birth years and ancestry stable as a sapling matures', () => {
    const old = generate(willow, 777, 80);
    const oldByPath = new Map(old.segments.map(s => [s.path, s]));
    expect(oldByPath.size).toBe(old.segments.length);
    for (const age of [1, 5, 10, 18, 35, 55]) {
      const young = generate(willow, 777, age);
      expect(young.leaves.length).toBeGreaterThan(0);
      expect(new Set(young.segments.map(s=>s.path))).toEqual(new Set(old.segments.filter(s=>s.birthYear <= age).map(s=>s.path)));
      expect(young.segments.every(s => {
        const later = oldByPath.get(s.path)!;
        return dist(later.start, s.start) < 1e-9 && s.birthYear === later.birthYear &&
          young.segments[s.parentId]?.path === old.segments[later.parentId]?.path;
      })).toBe(true);
    }
    expect(generate(willow, 777, 18).hash).toBe(generate(willow, 777, 18).hash);
    expect(generate(willow, 42, 18).hash).not.toBe(generate(willow, 777, 18).hash);
  });

  it('renders the same wood in winter and leaf-off, budgets the actual summer and spring mesh', () => {
    const t = generate(willow, 20261204, 80);
    const summer = buildTreeGeometry(t, willow, 'summer');
    const bare = buildTreeGeometry(t, willow, 'summer', {showLeaves:false});
    const winter = buildTreeGeometry(t, willow, 'winter');
    const spring = buildTreeGeometry(t, willow, 'spring');
    try {
      expect(summer.stats.leafFaces).toBe(t.leaves.length);
      expect(winter.stats.leafFaces).toBe(0);
      expect(winter.stats.triangles).toBe(summer.stats.branchTriangles);
      expect(Buffer.from(winter.geometry.getAttribute('position').array.buffer as ArrayBuffer).equals(
        Buffer.from(bare.geometry.getAttribute('position').array.buffer as ArrayBuffer))).toBe(true);
      expect(spring.stats.organInstances).toBeGreaterThan(0);
      for (const g of [summer, spring]) {
        expect(g.geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true);
        expect(g.stats.triangles).toBeLessThanOrEqual(60000);
      }
    } finally { for (const mesh of [summer, bare, winter, spring]) mesh.geometry.dispose(); }
  });
});
