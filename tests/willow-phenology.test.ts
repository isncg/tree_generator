import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { generate } from '../src/core/growth';
import { add, cross, dist, dot, len, mul, sub } from '../src/core/math';
import type { Season, TreeModel, Vec3 } from '../src/core/types';
import { buildTreeGeometry, pickWillowCloseup, type BuiltTree, type DrawnWillowSite } from '../src/render/geometry';
import { getSpecies, organPhase, seasonMonths } from '../src/species';
import { isWillowFlower, willowSitesForSeason } from '../src/species/willow-phenology';

const sp = getSpecies('salix-babylonica');
const female = generate(sp, 20261204, 80), male = generate(sp, 20261205, 80);
const seasons: Season[] = ['winter', 'spring', 'summer', 'autumn'];
const v = (a: Vec3) => new Vector3(...a);
const stages = (m: TreeModel, month: number) => new Map(willowSitesForSeason(m, sp, 'spring', month)!.map(s => [s.key, s.stage]));

function organBuffers(g: BuiltTree) {
  const start = (g.stats.branchTriangles + g.stats.leafTriangles) * 9;
  return ['position', 'color'].map(k => (g.geometry.getAttribute(k).array as Float32Array).subarray(start));
}

const bytes = (a: Float32Array) => Buffer.from(a.buffer,a.byteOffset,a.byteLength);
function sameOrganBuffers(a: BuiltTree, b: BuiltTree) {
  const other = organBuffers(b);
  return organBuffers(a).every((arr,i) => bytes(arr).equals(bytes(other[i])));
}

function inspectGeometry(g: BuiltTree, site: DrawnWillowSite) {
  const xyz = g.geometry.getAttribute('position'), rgb = g.geometry.getAttribute('color');
  const colors = new Set<string>(), fruitLevels = new Set<number>();
  let maxRadius = 0, maxHeight = 0, gold = false, greener = false, tawny = false;
  const first = site.firstTriangle * 3, end = first + site.triangleCount * 3;
  for (let i = first; i < end; i++) {
    const q: Vec3 = [xyz.getX(i), xyz.getY(i), xyz.getZ(i)];
    const offset = sub(q, site.anchor), height = dot(offset, site.axis), radius = len(cross(offset, site.axis));
    maxRadius = Math.max(maxRadius, radius); maxHeight = Math.max(maxHeight, height);
    if (radius > 0.0014) fruitLevels.add(Math.round((height - site.stalkM) / site.lengthM * 10));
    const r = rgb.getX(i), a = rgb.getY(i), b = rgb.getZ(i);
    colors.add(`${r},${a},${b}`);
    gold ||= r > 0.65 && r > 1.3 * a && a > 3 * b;
    greener ||= a > 1.35 * r && a > 3 * b;
    tawny ||= r > 1.2 * a && a > 2 * b;
    if (i === first) expect(dist(q, site.anchor)).toBeLessThan(1e-6);
  }
  expect(maxHeight).toBeCloseTo(site.stalkM + site.lengthM, 5);
  expect(colors.size).toBeGreaterThanOrEqual(3);
  return { maxRadius, fruitLevels, gold, greener, tawny };
}

describe('willow monthly display, independently of the growth records', () => {
  it.each([male, female])('$sex: counts physical instances and mesh faces for all twelve months', tree => {
    for (const season of seasons) for (const month of seasonMonths(season)) {
      const g = buildTreeGeometry(tree, sp, season, { month });
      try {
        const s = g.stats, sites = g.willowSites!;
        const flowering = month === 3 || month === 4, fruiting = tree.sex === 'female' && (month === 4 || month === 5);
        expect(s.flowerInstances > 0).toBe(flowering);
        expect(s.fruitInstances > 0).toBe(fruiting);
        expect(s.organInstances).toBe(flowering || fruiting ? tree.organs.length : 0);
        expect(sites.filter(x => isWillowFlower(x.stage)).length).toBe(s.flowerInstances);
        expect(sites.length).toBe(s.flowerInstances + s.fruitInstances);
        let face = s.branchTriangles + s.leafTriangles;
        expect(sites.every(site => {
          const start = face; face += site.triangleCount;
          return site.firstTriangle === start && site.triangleCount > 0 && tree.segments[site.segmentId].deathYear === null;
        })).toBe(true);
        expect(face).toBe(s.triangles);
        for (const a of organBuffers(g)) {
          expect(a.length).toBe(s.organTriangles * 9);
          expect(a.every(Number.isFinite)).toBe(true);
          expect(a.some(x => x !== 0)).toBe(flowering || fruiting);
        }
        expect(s.triangles).toBeLessThanOrEqual(60000);
      } finally { g.geometry.dispose(); }
    }
  });

  it('leaves both models, the wooden scaffold and the original female summer mesh intact; default spring is April', () => {
    expect([male.hash, male.stats.flowerCount, male.stats.fruitCount]).toEqual(['1f7798539992b6b6',227,0]);
    expect([female.hash, female.stats.flowerCount, female.stats.fruitCount]).toEqual(['3d2b937b73c7f95e',0,216]);
    const records = JSON.stringify(female.organs);
    const spring = buildTreeGeometry(female, sp, 'spring'), april = buildTreeGeometry(female, sp, 'spring', {month:4});
    const summer = buildTreeGeometry(female, sp, 'summer', {month:4}), bare = buildTreeGeometry(female, sp, 'spring', {showLeaves:false});
    try {
      expect(summer.stats.triangles).toBe(47286);
      expect(april.stats).toEqual(spring.stats);
      expect(sameOrganBuffers(april,spring)).toBe(true);
      expect(sameOrganBuffers(bare,april)).toBe(true);
      for (const name of ['position', 'color']) {
        const prefix = (g: BuiltTree) => (g.geometry.getAttribute(name).array as Float32Array).subarray(0, g.stats.branchTriangles * 9);
        expect(bytes(prefix(bare)).equals(bytes(prefix(summer)))).toBe(true);
      }
      expect(JSON.stringify(female.organs)).toBe(records);
    } finally { for (const g of [spring, april, summer, bare]) g.geometry.dispose(); }
  });

  it('keeps exactly one spike on each original female site as it flowers, sets green capsules and ripens', () => {
    const sites = [3,4,5].map(month => willowSitesForSeason(female,sp,'spring',month)!);
    expect(sites.every(row => row.length === female.organs.length && new Set(row.map(s => s.key)).size === row.length)).toBe(true);
    expect(new Set(sites[0].map(s => s.stage))).toEqual(new Set(['female-flower']));
    expect(new Set(sites[1].map(s => s.stage))).toEqual(new Set(['female-flower','young-fruit']));
    expect(new Set(sites[2].map(s => s.stage))).toEqual(new Set(['young-fruit','ripe-fruit']));
    expect(sites[0].every((a,i) => {
      const b = sites[1][i], c = sites[2][i], record = female.organs[i];
      return a.key === b.key && b.key === c.key && [a,b,c].every(s => dist(s.anchor,record.position) < 1e-10 && dist(s.axis,a.axis) < 1e-10)
        && (b.stage !== 'young-fruit' || c.stage === 'ripe-fruit');
    })).toBe(true);
    const younger = stages(generate(sp, female.seed, 35), 4), older = stages(female, 4);
    expect(younger.size).toBeGreaterThan(5);
    expect([...younger].every(([key, stage]) => older.get(key) === stage)).toBe(true);
  });

  it('keeps all sites, including a heavy crop, within the actual leafy mesh budget', () => {
    const tree = generate(sp,9,80);
    expect(tree.organs.length).toBeGreaterThan(230);
    for (const month of [3,4,5]) {
      const g = buildTreeGeometry(tree,sp,'spring',{month});
      try {
        expect(g.stats.organInstances).toBe(tree.organs.length);
        expect(g.stats.triangles).toBeLessThanOrEqual(60000);
      } finally { g.geometry.dispose(); }
    }
  });

  it('uses branch-local position, not the record ordinal, traversal order, world origin or a separate flower/fruit lottery', () => {
    const record = female.organs[0], twig = female.segments[record.segmentId];
    const organs = Array.from({length:30}, (_,i) => ({...record, id:i, path:`unused/${i}`,
      position:add(twig.start, mul(sub(twig.end, twig.start), (i+1)/32)) }));
    const fixture = {...female, organs}, before = stages(fixture, 4);
    expect(new Set(before.values())).toEqual(new Set(['female-flower','young-fruit']));
    const shifted = (p: Vec3) => add(p, [100,-40,75]);
    const moved = {...fixture, segments:fixture.segments.map(s=>({...s,start:shifted(s.start),end:shifted(s.end)})),
      organs:[...organs].reverse().map((o,i)=>({...o, id:i, path:`other/${i}`, position:shifted(o.position)}))};
    expect(stages(moved,4)).toEqual(before);
    expect(willowSitesForSeason({...fixture, organs:[...organs,...organs]},sp,'spring',4)?.length).toBe(organs.length);
  });

  it('produces coloured, differently shaped catkins and multiple millimetre capsules on an actual rachis', () => {
    for (const [tree,month] of [[male,3],[female,3],[female,4],[female,5]] as const) {
      const g = buildTreeGeometry(tree,sp,'spring',{month});
      try {
        for (const stage of new Set(g.willowSites!.map(s => s.stage))) {
          const site = g.willowSites!.find(x => x.stage === stage)!;
          const features = inspectGeometry(g,site);
          expect(site.lengthM).toBeLessThanOrEqual(stage === 'male-flower' ? 0.030 : 0.060);
          if (stage === 'male-flower') {
            expect(features.gold).toBe(true);
            expect(features.maxRadius / site.lengthM).toBeGreaterThan(0.15);
          } else if (stage === 'female-flower') {
            expect(features.gold).toBe(false);
            expect(features.greener).toBe(true);
            expect(features.maxRadius / site.lengthM).toBeLessThan(0.13);
          } else {
            expect(site.capsuleM).toBeGreaterThanOrEqual(0.003);
            expect(site.capsuleM).toBeLessThanOrEqual(0.004);
            expect(features.maxRadius).toBeLessThanOrEqual(site.capsuleM);
            expect(features.fruitLevels.size).toBeGreaterThanOrEqual(5);
            expect(stage === 'ripe-fruit' ? features.tawny : features.greener).toBe(true);
          }
        }
      } finally { g.geometry.dispose(); }
    }
  });

  it('renders no spikes before maturity or on a dead attachment', () => {
    for (const seed of [male.seed, female.seed]) for (const month of [3,4,5]) {
      const young = generate(sp, seed, sp.reproductive.maturityAgeYears - 1), g = buildTreeGeometry(young, sp, 'spring', {month});
      try { expect(young.organs).toHaveLength(0); expect(g.stats.organTriangles).toBe(0); expect(g.willowSites).toEqual([]); }
      finally { g.geometry.dispose(); }
    }
    const organ = female.organs[0];
    const dead = {...female, organs:[organ], segments:female.segments.map(s => s.id === organ.segmentId ? {...s, deathYear:female.age} : s)};
    expect(willowSitesForSeason(dead,sp,'spring',4)).toEqual([]);
  });

  it('frames a side view of a single real spike, unobstructed from either side with leaves ON', () => {
    const mat = new MeshBasicMaterial({side:DoubleSide});
    try {
      for (const [tree,month,kind] of [[male,4,'flower'],[female,3,'flower'],[female,4,'fruit'],[female,5,'fruit']] as const) {
        const g = buildTreeGeometry(tree,sp,'spring',{month}), mesh = new Mesh(g.geometry, mat);
        try {
          const shot = pickWillowCloseup(mesh,g.willowSites!,kind)!;
          expect(shot).toBeDefined();
          expect(shot.site.detailed).toBe(true);
          expect(pickWillowCloseup(mesh,[...g.willowSites!].reverse(),kind)?.site.key).toBe(shot.site.key);
          const fraction = shot.site.lengthM / (2 * shot.distance * Math.tan(38 * Math.PI / 360));
          expect(fraction).toBeGreaterThan(0.15); expect(fraction).toBeLessThan(0.48);
          for (const sign of [-1,1]) for (const t of [0.25,0.53,0.80]) {
            const eye = shot.target.clone().addScaledVector(shot.direction, sign * shot.distance);
            const aim = v(shot.site.anchor).addScaledVector(v(shot.site.axis),shot.site.stalkM + t * shot.site.lengthM);
            const hit = new Raycaster(eye,aim.sub(eye).normalize()).intersectObject(mesh)[0];
            expect(hit.faceIndex!).toBeGreaterThanOrEqual(shot.site.firstTriangle);
            expect(hit.faceIndex!).toBeLessThan(shot.site.firstTriangle + shot.site.triangleCount);
          }
        } finally { g.geometry.dispose(); }
      }
    } finally { mat.dispose(); }
  });

  it('retains the seasonal organ pass for other species; a willow month cannot change its coloured triangles', () => {
    // Triangles per existing organ measured before adding the willow pass. Use the
    // current model's live records so unrelated crown work can change their number.
    for (const [id,season,faces,digest] of [['ginkgo-biloba','spring',10,'c3b0100eef051f2a'],['ginkgo-biloba','autumn',8,'9aae45d6dca7d819'],
      ['metasequoia-glyptostroboides','autumn',12,'e27eaa15768b2669'],['cinnamomum-camphora','spring',8,null],
      ['betula-platyphylla','summer',8,'0ff72ebbfe601307']] as const) {
      const spec = getSpecies(id), tree = generate(spec,20261204,80), phase = organPhase(spec,season);
      const original = buildTreeGeometry(tree,spec,season,{showLeaves:false}), withMonth = buildTreeGeometry(tree,spec,season,{showLeaves:false,month:5});
      try {
        const live = tree.organs.filter(o => tree.segments[o.segmentId].deathYear === null).length;
        expect(live).toBeGreaterThan(0);
        expect(original.willowSites).toBeUndefined();
        expect(original.stats.flowerInstances).toBe(phase === 'flower' ? live : 0);
        expect(original.stats.fruitInstances).toBe(phase === 'fruit' ? live : 0);
        expect(original.stats.organTriangles).toBe(live * faces);
        expect(sameOrganBuffers(original,withMonth)).toBe(true);
        if (digest) {
          const hash = createHash('sha256');
          for (const a of organBuffers(original)) hash.update(bytes(a));
          expect(hash.digest('hex').slice(0,16)).toBe(digest);
        }
      } finally { original.geometry.dispose(); withMonth.geometry.dispose(); }
    }
  }, 20000);
});
