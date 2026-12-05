import { describe, expect, it } from 'vitest';
import { generate } from '../src/core/growth';
import type { SpeciesPack } from '../src/core/types';
import { buildTreeGeometry, type BuiltTree } from '../src/render/geometry';
import { getSpecies } from '../src/species';

const cases = [
  ['prunus-persica', 'spring', 'summer', 1800],
  ['osmanthus-fragrans', 'autumn', 'spring', 750],
  ['acer-palmatum', 'spring', 'autumn', 210],
] as const;

function footprint(g: BuiltTree, angle: number): number {
  // Summed projected area of the ACTUAL flower triangles, not a substitute for
  // depth-tested framebuffer coverage. Check that several bearings see real geometry.
  const xyz = g.geometry.getAttribute('position').array;
  const x = Math.cos(angle), z = Math.sin(angle);
  let area = 0;
  for (let j=(g.stats.branchTriangles+g.stats.leafTriangles)*9; j<xyz.length; j+=9) {
    const ax=xyz[j+3]-xyz[j], ay=xyz[j+4]-xyz[j+1], az=xyz[j+5]-xyz[j+2];
    const bx=xyz[j+6]-xyz[j], by=xyz[j+7]-xyz[j+1], bz=xyz[j+8]-xyz[j+2];
    area += Math.abs((ay*bz-az*by)*x+(az*bx-ax*bz)*0.26+(ax*by-ay*bx)*z)/2;
  }
  return area;
}

describe('peak bloom is visible at whole-tree scale', () => {
  it.each(cases)('%s covers the crown with attached blossoms, not a single busy limb', (id, season, _fruit, minimum) => {
    const p=getSpecies(id);
    for (const seed of [42, 777, 20261204]) {
      const age=Math.min(80,p.maxAgeYears), m=generate(p,seed,age), g=buildTreeGeometry(m,p,season);
      try {
        const sites=g.gardenSites!, flowers=sites.map(s=>s.anchor), n=sites.length;
        expect(n).toBe(g.stats.flowerInstances); expect(n).toBeGreaterThan(minimum);
        expect(new Set(sites.map(s=>s.key)).size).toBe(n);
        const bounds=([0,2] as const).map(k=>{const c=flowers.map(p=>p[k]); return (Math.min(...c)+Math.max(...c))/2;});
        const sectors=Array<number>(8).fill(0);
        for (const [x,,z] of flowers) sectors[Math.floor((Math.atan2(z-bounds[1],x-bounds[0])+Math.PI)*4/Math.PI)%8]++;
        expect(Math.min(...sectors)).toBeGreaterThan(n*0.018);
        const byShoot=new Map<number,number>(), drawn=new Set(sites.map(s=>s.key));
        for (const o of m.organs) if (drawn.has(o.path)) byShoot.set(o.segmentId,(byShoot.get(o.segmentId)??0)+1);
        if (id==='acer-palmatum') {
          const parents=new Set(m.segments.filter(s=>s.deathYear===null).map(s=>s.parentId));
          expect(byShoot.size).toBe(n);
          expect(m.organs.every(o=>!parents.has(o.segmentId) && o.position.every((v,k)=>v===m.segments[o.segmentId].end[k]))).toBe(true);
        } else expect([...byShoot.values()].filter(n=>n>=2).length).toBeGreaterThan(n*0.09);
        expect(sites.some(s=>s.detailed)).toBe(true);
        expect(sites.some(s=>s.detailed===false)).toBe(true);
        expect(g.geometry.getAttribute('position').count/3).toBe(g.stats.triangles);
        expect(g.stats.triangles).toBeLessThanOrEqual(60000);
      } finally { g.geometry.dispose(); }
    }
  });

  it.each(cases)('%s increases floral silhouette without increasing the fruit crop', (id, flowerSeason, fruitSeason) => {
    const p=getSpecies(id), old: SpeciesPack={...p,reproductive:{...p.reproductive,peakBloom:undefined,
      geometry:{...p.reproductive.geometry,flower:id==='acer-palmatum'?'maple-flower':p.reproductive.geometry.flower}}};
    for (const seed of [42,20261204]) {
      const age=Math.min(80,p.maxAgeYears), tree=generate(p,seed,age), reference=generate(old,seed,age);
      const fruitRecords=(m: typeof tree) => m.organs.filter(o=>o.kind==='fruit').map(o=>[o.segmentId,o.sizeM]).sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
      expect(fruitRecords(tree)).toEqual(fruitRecords(reference));
      const bloom=buildTreeGeometry(tree,p,flowerSeason), before=buildTreeGeometry(reference,old,flowerSeason);
      const fruit=buildTreeGeometry(tree,p,fruitSeason), bare=buildTreeGeometry(tree,p,flowerSeason,{showLeaves:false});
      try {
        for (let k=0;k<6;k++) expect(footprint(bloom,k*Math.PI/6)).toBeGreaterThan(footprint(before,k*Math.PI/6)*(id==='prunus-persica'?4:id==='osmanthus-fragrans'?2:15));
        if (id==='osmanthus-fragrans') expect(bloom.stats.leafFaces).toBeGreaterThan(0.90*before.stats.leafFaces);
        if (id==='prunus-persica') expect(bloom.stats.leafFaces).toBe(0);
        expect(bare.gardenSites!.map(s=>[s.key,s.triangleCount])).toEqual(bloom.gardenSites!.map(s=>[s.key,s.triangleCount]));
        const flowerKeys=new Set(bloom.gardenSites!.map(s=>s.key));
        expect(fruit.gardenSites!.every(s=>s.kind==='fruit' && flowerKeys.has(s.key))).toBe(true);
        expect(fruit.stats.fruitInstances).toBe(fruitRecords(reference).length);
      } finally { for (const b of [bloom,before,fruit,bare]) b.geometry.dispose(); }
    }
  });

  it.each(cases)('%s produces no flowers before reproductive maturity', (id,season) => {
    const p=getSpecies(id), age=p.reproductive.maturityAgeYears-1, m=generate(p,42,age), b=buildTreeGeometry(m,p,season);
    try { expect(m.organs).toHaveLength(0); expect(b.stats.organTriangles).toBe(0); } finally { b.geometry.dispose(); }
  });
});
