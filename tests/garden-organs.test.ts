import { describe, expect, it } from 'vitest';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from 'three';
import { generate } from '../src/core/growth';
import type { Vec3 } from '../src/core/types';
import { buildGardenOrgan, gardenOrganCost } from '../src/render/garden-organs';
import { buildTreeGeometry } from '../src/render/geometry';
import { getSpecies } from '../src/species';

const organs = [
  ['maple-flower', 0.006, 20], ['paired-samara', 0.018, 18],
  ['osmanthus-flower', 0.0065, 20], ['osmanthus-drupe', 0.013, 18],
  ['peach-blossom', 0.030, 20], ['peach-drupe', 0.060, 20],
  ['cedar-pollen-cone', 0.065, 16], ['cedar-seed-cone', 0.095, 20],
] as const;
const origin: Vec3 = [0, 0, 0], up: Vec3 = [0, 1, 0];
const build = (id: string, size = 1, anchor = origin, normal = up) => buildGardenOrgan(id, anchor, normal, size, '#d79a69')!;
const vectors = (g: BufferGeometry, attribute = 'position') => {
  const xyz = g.getAttribute(attribute);
  return Array.from({ length: xyz.count }, (_, i) => new Vector3().fromBufferAttribute(xyz, i));
};
const key = (p: Vector3) => p.toArray().join(',');

// Reconstruct connectivity from the actual non-indexed vertices, not from
// triangle order. With the green stalks removed each floret must separate.
function components(g: BufferGeometry, removeStalks = false) {
  const positions = vectors(g), colors = vectors(g, 'color'), edges = new Map<string, Set<string>>();
  const uses = new Map<string, number>();
  for (let i = 0; i < positions.length; i += 3) {
    if (removeStalks && colors[i].y > colors[i].x) continue;
    const face = positions.slice(i, i + 3).map(key);
    for (const v of face) {
      if (!edges.has(v)) edges.set(v, new Set());
      for (const w of face) edges.get(v)!.add(w);
      uses.set(v, (uses.get(v) ?? 0) + 1);
    }
  }
  const groups: number[][] = [];
  for (const start of edges.keys()) {
    const group: number[] = [], todo = [start];
    while (todo.length) {
      const v = todo.pop()!, neighbors = edges.get(v);
      if (!neighbors) continue;
      edges.delete(v); group.push(uses.get(v)!); todo.push(...neighbors);
    }
    groups.push(group);
  }
  return groups;
}

function withRays(id: string, check: (hit: (from: Vec3, dir: Vec3) => boolean) => void) {
  const g = build(id), mat = new MeshBasicMaterial({ side: DoubleSide }), mesh = new Mesh(g, mat);
  const ray = new Raycaster();
  try { check((from, dir) => { ray.set(new Vector3(...from), new Vector3(...dir)); return ray.intersectObject(mesh).length > 0; }); }
  finally { g.dispose(); mat.dispose(); }
}

describe('garden organ meshes', () => {
  it.each(organs)('%s: connected to the twig, at metre scale and inside the 20-face reservation', (id, size, faces) => {
    const anchor: Vec3 = [2.25, 4.5, -1.75], normal: Vec3 = [0.6, -0.8, 0.2];
    const g = build(id, size, anchor, normal), small = build(id, size / 8, origin, normal);
    try {
      expect(g.index).toBeNull(); expect(Object.keys(g.attributes).sort()).toEqual(['color', 'position']);
      const p = vectors(g), at = new Vector3(...anchor), scaled = vectors(small);
      expect(p.length / 3).toBe(faces); expect(faces).toBeLessThanOrEqual(20);
      expect(gardenOrganCost(id)).toBe(p.length / 3);
      const colors = g.getAttribute('color');
      expect(colors.count).toBe(p.length); expect(colors.itemSize).toBe(3);
      expect(colors.array.every(c => c >= 0 && c <= 1)).toBe(true);
      expect(new Set(vectors(g, 'color').map(key)).size).toBeGreaterThanOrEqual(3);
      expect(p.some(v => v.equals(at))).toBe(true); expect(components(g)).toHaveLength(1);
      for (let i = 0; i < p.length; i += 3) {
        const u = p[i + 1].clone().sub(p[i]), v = p[i + 2].clone().sub(p[i]);
        expect(u.cross(v).length() / size ** 2).toBeGreaterThan(1e-6);
      }
      const offsets = p.map(v => v.sub(at));
      expect(Math.max(...offsets.map(v => v.length()))).toBeLessThan(size * 2.25);
      expect(offsets.every((v, i) => v.distanceTo(scaled[i].multiplyScalar(8)) < 5e-7)).toBe(true);
    } finally { g.dispose(); small.dispose(); }
  });

  it('keeps the maple nutlets joined, with open air between their two drooping wings', () => {
    const g = build('paired-samara');
    try {
      const p = vectors(g);
      expect(p.every(v => v.y <= 0)).toBe(true);
      for (const sign of [-1, 1]) {
        const wing = p.filter(v => sign * v.x > 0.6);
        expect(Math.max(...wing.map(v => sign * v.x))).toBeGreaterThan(0.9);
        expect(wing.every(v => v.y < -0.5)).toBe(true);
        expect(Math.max(...wing.map(v => v.y)) - Math.min(...wing.map(v => v.y))).toBeGreaterThan(0.22);
      }
    } finally { g.dispose(); }
    withRays('paired-samara', hit => {
      for (const x of [-0.73, 0.73]) expect(hit([x, -0.79, 2], [0, 0, -1])).toBe(true);
      expect(hit([0, -0.79, 2], [0, 0, -1])).toBe(false);
    });
  });

  it('has two five-pointed maple florets, versus three four-lobed osmanthus florets in one axil', () => {
    for (const [id, heads, lobes, corners] of [['maple-flower', 2, 5, 1], ['osmanthus-flower', 3, 4, 2]] as const) {
      const g = build(id);
      try {
        const headsWithoutStalks = components(g, true);
        expect(headsWithoutStalks).toHaveLength(heads);
        for (const head of headsWithoutStalks) {
          expect(head.filter(uses => uses === 1)).toHaveLength(lobes * corners);
          if (id === 'osmanthus-flower') expect(head.filter(uses => uses > 1)).toEqual([lobes]);
        }
      } finally { g.dispose(); }
    }
  });

  it('resolves five broad peach petals separated by five notches in a face-on ray sweep', () => {
    withRays('peach-blossom', hit => {
      const silhouette = Array.from({ length: 180 }, (_, i) => {
        const a = 2 * Math.PI * i / 180;
        return hit([0.42 * Math.cos(a), 2, 0.42 * Math.sin(a)], [0, -1, 0]);
      });
      expect(silhouette.filter((on, i) => on && !silhouette[(i + silhouette.length - 1) % silhouette.length])).toHaveLength(5);
    });
  });

  it.each([true,false])('retains ten separate, attached maple florets at 6 mm diameter (compact: %s)', compact => {
    const size=0.006, id='maple-corymb', g=buildGardenOrgan(id,origin,up,size,'#a94c57',compact)!;
    try {
      const vertices=vectors(g);
      expect(vertices.length/3).toBe(gardenOrganCost(id,compact));
      expect(components(g)).toHaveLength(1);
      const florets=components(g,true); expect(florets).toHaveLength(10);
      if (!compact) expect(florets.every(group=>group.filter(n=>n===1).length===5)).toBe(true);
      const length=-Math.min(...vertices.map(p=>p.y));
      expect(length).toBeGreaterThan(0.030); expect(length).toBeLessThan(0.040);
      expect(vertices.some(p=>p.x===0 && p.y===0 && p.z===0)).toBe(true);
    } finally {g.dispose();}
  });

  it('gives the hanging peach two cheeks and a recessed suture, but keeps the olive-like drupe narrow', () => {
    const peach = build('peach-drupe'), olive = build('osmanthus-drupe');
    try {
      const p = vectors(peach), o = vectors(olive);
      expect([...p, ...o].every(v => v.y <= 0)).toBe(true);
      const width = (vs: Vector3[]) => Math.max(...vs.map(v => v.x)) - Math.min(...vs.map(v => v.x));
      expect(width(p)).toBeGreaterThan(0.8); expect(width(o)).toBeLessThan(0.65);
      const cheeks = p.filter(v => Math.abs(v.x) > 0.2 && v.z > 0.3 && v.y > -0.3);
      expect(cheeks.some(v => v.x < 0) && cheeks.some(v => v.x > 0)).toBe(true);
      expect(p.some(v => Math.abs(v.x) < 0.05 && v.z > 0.18 && cheeks.every(c => v.z < c.z - 0.07 && v.y < c.y - 0.06))).toBe(true);
    } finally { peach.dispose(); olive.dispose(); }
  });

  it('stands both cedar cones upright on a drooping support, with a broad upper shoulder only on the seed cone', () => {
    for (const [id, seed] of [['cedar-seed-cone', true], ['cedar-pollen-cone', false]] as const) {
      const g = build(id, 0.08, origin, [0.3, -0.95, 0.1]);
      try {
        const p = vectors(g);
        expect(Math.min(...p.map(v => v.y))).toBe(0); expect(Math.max(...p.map(v => v.y))).toBeCloseTo(0.08, 7);
        const radii = p.filter(v => v.y > 0.8 * 0.08).map(v => Math.hypot(v.x, v.z) / 0.08);
        expect(Math.max(...radii) > 0.27).toBe(seed);
        const widthToHeight = 2 * Math.max(...p.map(v => Math.hypot(v.x, v.z))) / 0.08;
        expect(widthToHeight).toBeGreaterThan(seed ? 0.55 : 0.15);
        expect(widthToHeight).toBeLessThan(seed ? 0.85 : 0.35);
      } finally { g.dispose(); }
    }
  });

  it('uses the same live peach site for its spring flower and summer fruit, and emits neither in winter', () => {
    const spec = getSpecies('prunus-persica'), model = generate(spec, 20261204, 35);
    const record = model.organs.find(o => o.kind === 'fruit' && model.segments[o.segmentId].deathYear === null)!;
    const tree = { ...model, organs: [record] }, r = spec.reproductive;
    for (const season of ['spring', 'summer', 'winter'] as const) {
      const { geometry, stats } = buildTreeGeometry(tree, spec, season, { showLeaves: false });
      try {
        if (season === 'winter') { expect(stats.organInstances).toBe(0); expect(stats.organTriangles).toBe(0); continue; }
        const flower = season === 'spring';
        expect([stats.flowerInstances, stats.fruitInstances]).toEqual(flower ? [1, 0] : [0, 1]);
        const expected = buildGardenOrgan(flower ? 'peach-blossom' : 'peach-drupe', record.position, record.normal,
          flower ? (r.flowerSizeM.min + r.flowerSizeM.max) / 2 : record.sizeM, flower ? r.flowerColor : r.fruitColor)!;
        try {
          for (const attr of ['position', 'color']) {
            const actual = geometry.getAttribute(attr).array.subarray(9 * (stats.branchTriangles + stats.leafTriangles));
            expect(actual).toEqual(expected.getAttribute(attr).array);
          }
        } finally { expected.dispose(); }
      } finally { geometry.dispose(); }
    }
  });

  it('leaves every other ID, including existing samaras and cones, to the original renderer', () => {
    for (const id of ['birch-samara', 'metasequoia-cone', 'ginkgo-pollen-cone', 'paired-samara-copy', 'constructor']) {
      expect(buildGardenOrgan(id, origin, up, 0.01, '#ffcc88')).toBeNull();
      expect(gardenOrganCost(id)).toBeUndefined();
    }
  });
});
