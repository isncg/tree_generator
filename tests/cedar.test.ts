import { describe, expect, it } from 'vitest';
import { dbhTarget, generate, heightTarget } from '../src/core/growth';
import { add, cross, dist, dot, len, mul, normalize, perpendicular, sub } from '../src/core/math';
import type { LeafAssembly, Segment, TreeModel, Vec3 } from '../src/core/types';
import { buildTreeGeometry } from '../src/render/geometry';
import { getSpecies } from '../src/species';

const cedar=getSpecies('cedrus-deodara');
const site=(t: TreeModel,l: LeafAssembly): Vec3 => {
  const s=t.segments[l.segmentId]; return add(s.start,mul(sub(s.end,s.start),l.t));
};
function span(points: Vec3[],angle: number) {
  let lo=Infinity, hi=-Infinity;
  for (const p of points) { const x=p[0]*Math.cos(angle)+p[2]*Math.sin(angle); lo=Math.min(lo,x); hi=Math.max(hi,x); }
  return points.length?hi-lo:0;
}

// Project the *emitted* needle facets, not wood bounds or biological counts.
// Summed area includes overlap; it estimates visibility, not canopy cover.
function projectedNeedleArea(p: ArrayLike<number>, first: number, count: number, az: number) {
  const dx=Math.sin(az), dz=Math.cos(az); let area=0;
  for (let i=first*9; i<(first+count)*9; i+=9) {
    const x=p[i+3]-p[i], y=p[i+4]-p[i+1], z=p[i+5]-p[i+2];
    const a=p[i+6]-p[i], b=p[i+7]-p[i+1], c=p[i+8]-p[i+2];
    area+=Math.abs(dx*(y*c-z*b)+dz*(x*b-y*a))/2;
  }
  return area;
}

describe('deodar cedar',()=>{
  it('keeps permanent and juvenile insertions, growth dates and dead wood consistent',()=>{
    const old=generate(cedar,42,cedar.maxAgeYears), later=new Map(old.segments.map(s=>[s.path,s]));
    for (const age of [1,3,7,20,45,80]) {
      const t=generate(cedar,42,age), paths=new Set(t.segments.map(s=>s.path));
      if (age===1) expect(t.hash).toBe('252d3db1d4099f5c');
      expect(paths.size).toBe(t.segments.length);
      expect(paths).toEqual(new Set(old.segments.filter(s=>s.birthYear<=age).map(s=>s.path)));
      expect(t.segments.every(s=>{
        const next=later.get(s.path)!, parent=t.segments[s.parentId];
        return next.birthYear===s.birthYear && dist(s.start,next.start)<1e-8 &&
          s.deathYear===(next.deathYear!==null && next.deathYear<=age?next.deathYear:null) &&
          (s.deathYear===null || dist(s.end,next.end)<1e-8) &&
          (!parent || (dist(parent.end,s.start)<1e-8 && parent.path===old.segments[next.parentId].path));
      })).toBe(true);
      expect(t.stats.heightM).toBeCloseTo(heightTarget(cedar,age),6);
      if (age>3) expect(t.stats.dbhM).toBeCloseTo(dbhTarget(cedar,age),5);
      expect(t.leaves.every(l=>{
        const s=t.segments[l.segmentId];
        return s.deathYear===null && l.kind!=='spray' && l.leaf.shapeId==='needle-rosette' &&
          (l.kind==='single' || (s.kind==='short-shoot' && l.t===1 && dist(s.start,s.end)<0.02 && l.count>=15 && l.count<=20));
      })).toBe(true);
      if (age===1) {
        expect(t.leaves.filter(l=>l.kind==='fascicle').length).toBeGreaterThan(20);
        expect(t.leaves.some(l=>l.kind==='single' && t.segments[l.segmentId].order===0)).toBe(true);
      }
    }
  });

  it.each([42,777,20261204])('has near-horizontal tiers, drooping twigs, and a broad tapered live crown (seed %i)',seed=>{
    // Compare the width actually occupied by foliage from several bearings;
    // the farthest bare wood endpoint is not evidence for a pyramidal canopy.
    for (const age of [7,30,80]) {
      const t=generate(cedar,seed,age), h=t.stats.heightM, p=t.leaves.map(l=>site(t,l));
      const low=p.filter(q=>q[1]<0.40*h), top=p.filter(q=>q[1]>0.78*h);
      for (let k=0; k<6; k++) {
        const az=k*Math.PI/6, baseWidth=span(low,az);
        expect(baseWidth/h).toBeGreaterThan(age===7?0.53:0.73);
        expect(span(top,az)).toBeLessThan(0.58*baseWidth);
      }
      if (age!==80) continue;
      const live=t.segments.filter(s=>s.deathYear===null), rootCounts=new Map<number,number>();
      const scaffolds=live.filter(s=>s.order===1 && t.segments[s.parentId].order===0);
      for (const s of scaffolds) rootCounts.set(s.parentId,(rootCounts.get(s.parentId)??0)+1);
      expect([...rootCounts.values()].filter(n=>n>=4).length).toBeGreaterThan(7);
      const strong=live.filter(s=>s.order===1 && s.start[1]<0.66*h);
      const level=strong.filter(s=>Math.abs(s.end[1]-s.start[1])<0.32*Math.hypot(s.end[0]-s.start[0],s.end[2]-s.start[2]));
      expect(level.length/strong.length).toBeGreaterThan(0.58);
      const tips=live.filter(s=>s.kind==='twig' && t.segments[s.parentId]?.kind==='twig');
      const slope=(s:Segment)=>(s.end[1]-s.start[1])/Math.hypot(s.end[0]-s.start[0],s.end[2]-s.start[2]);
      // A whole tilted stick is not the deodar fringe: it steepens at the free end.
      expect(tips.length).toBeGreaterThan(100);
      expect(tips.filter(s=>slope(s)<-0.65 && slope(s)<slope(t.segments[s.parentId])-0.30).length/tips.length).toBeGreaterThan(0.90);
    }
  });

  it('resolves a seedling rosette into narrow needles rooted at one bud, around the full axis',()=>{
    const t=generate(cedar,777,1), l=t.leaves.find(l=>l.kind==='fascicle')!;
    if (l.kind!=='fascicle') throw new Error('missing cedar rosette');
    const s=t.segments[l.segmentId], anchor=site(t,l), dir=normalize(sub(s.end,s.start)), x=perpendicular(dir), z=cross(dir,x);
    const g=buildTreeGeometry({...t,leaves:[l]},cedar,'winter');
    try {
      const p=g.geometry.getAttribute('position').array, start=g.stats.branchTriangles*9;
      const read=(at: number):Vec3=>[p[at],p[at+1],p[at+2]];
      expect(g.stats.leafTriangles).toBe(2*l.count);
      expect(g.stats.leafFaces).toBe(l.count);
      const sectors=new Set<number>();
      for (let i=0; i<l.count; i++) {
        const tri=start+18*i, tip=sub(read(tri+6),anchor), side=sub(read(tri+3),anchor);
        expect(dist(read(tri),anchor)).toBeLessThan(1e-6);
        expect(dist(read(tri+9),anchor)).toBeLessThan(1e-6);
        expect(dist(read(tri+12),read(tri+6))).toBeLessThan(1e-7);
        expect(len(tip)).toBeGreaterThanOrEqual(0.8*l.leaf.lengthM);
        expect(len(tip)).toBeLessThan(1.18*l.leaf.lengthM);
        expect(len(cross(normalize(tip),side))).toBeLessThan(l.leaf.widthM);
        sectors.add(Math.floor((Math.atan2(dot(tip,z),dot(tip,x))+Math.PI)*8/(2*Math.PI))%8);
      }
      expect(sectors.size).toBe(8);
    } finally {g.geometry.dispose();}
  });

  it('keeps visible winter foliage on saplings and old trees, without changing wood or exceeding the merged budget',()=>{
    for (const age of [1,3,7,30,80,cedar.maxAgeYears]) {
      const t=generate(cedar,20261204,age), bare=buildTreeGeometry(t,cedar,'winter',{showLeaves:false});
      try {
        const wood=bare.geometry.getAttribute('position').array, n=bare.stats.branchTriangles*9;
        const asBytes=(a: typeof wood,start: number,count: number)=>Buffer.from(a.buffer,a.byteOffset+start*a.BYTES_PER_ELEMENT,count*a.BYTES_PER_ELEMENT);
        expect(bare.stats.leafTriangles).toBe(0);
        let summer: Buffer|undefined;
        for (const season of ['summer','autumn','winter'] as const) {
          const g=buildTreeGeometry(t,cedar,season);
          try {
            const {stats}=g, p=g.geometry.getAttribute('position').array;
            expect(stats.triangles).toBe(p.length/9);
            expect(stats.triangles).toBeLessThanOrEqual(60000);
            expect(asBytes(p,0,n).equals(asBytes(wood,0,n))).toBe(true);
            expect(stats.leafFaces).toBeGreaterThan(age<3?400:1500);
            const blades=asBytes(p,n,stats.leafTriangles*9);
            if (summer) expect(blades.equals(summer)).toBe(true); else summer=Buffer.from(blades);
            if (season==='winter') for (const az of [0,Math.PI/3,2*Math.PI/3]) {
              const area=projectedNeedleArea(p,stats.branchTriangles,stats.leafTriangles,az);
              expect(area/t.stats.heightM**2).toBeGreaterThan(age===1?0.02:age===3?0.04:0.16);
            }
            if (season==='autumn' && age>=80) {
              expect(stats.flowerInstances).toBeGreaterThan(0);
              expect(stats.fruitInstances).toBeGreaterThan(0);
              expect(stats.organTriangles).toBeGreaterThan(0);
            }
          } finally {g.geometry.dispose();}
        }
      } finally {bare.geometry.dispose();}
    }
  },20000);
});
