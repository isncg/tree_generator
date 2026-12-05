import { describe, expect, it } from 'vitest';
import { dbhTarget, generate, heightTarget } from '../src/core/growth';
import { add, dist, mul, sub } from '../src/core/math';
import type { TreeModel, Vec3 } from '../src/core/types';
import { buildTreeGeometry } from '../src/render/geometry';
import { getSpecies } from '../src/species';

const ids=['ginkgo-biloba','metasequoia-glyptostroboides','cinnamomum-camphora','betula-platyphylla'] as const;
const seeds=[42,777,20261204];
// Measure the projected width of occupied foliage on the actual live graph, not
// twice the most distant branch from (0,0), nor one lucky fixed camera direction.
function anchors(t: TreeModel): Vec3[] {
  return t.leaves.map(l=>{ const s=t.segments[l.segmentId]; return add(s.start,mul(sub(s.end,s.start),l.t)); });
}
function span(p: Vec3[],az: number): number {
  let lo=Infinity,hi=-Infinity;
  for (const q of p) {const v=q[0]*Math.cos(az)+q[2]*Math.sin(az); lo=Math.min(lo,v); hi=Math.max(hi,v);}
  return p.length?hi-lo:0;
}

describe('species crown architecture',()=>{
  it.each(ids)('%s: buds, fork origins, losses and living attachments are consistent across ages',id=>{
    const pack=getSpecies(id), old=generate(pack,42,pack.maxAgeYears);
    const byPath=new Map(old.segments.map(s=>[s.path,s]));
    expect(byPath.size).toBe(old.segments.length);
    for (const age of [1,7,15,35,80]) {
      const t=generate(pack,42,age);
      expect(t.stats.heightM).toBeCloseTo(heightTarget(pack,age),3);
      expect(t.leaves.length).toBeGreaterThan(0);
      if (age===7 || age===15) expect(t.leaves.length).toBeGreaterThan(35);
      if (age>=35) expect(t.stats.dbhM).toBeCloseTo(dbhTarget(pack,age),5);
      expect(new Set(t.segments.map(s=>s.path))).toEqual(new Set(old.segments.filter(s=>s.birthYear<=age).map(s=>s.path)));
      expect(t.segments.every(s=>{
        const later=byPath.get(s.path)!, parent=t.segments[s.parentId];
        return s.birthYear===later.birthYear && dist(s.start,later.start)<1e-7 &&
          s.deathYear===(later.deathYear!==null && later.deathYear<=age?later.deathYear:null) &&
          (!parent || (parent.id<s.id && dist(s.start,parent.end)<1e-7 && (s.deathYear!==null || parent.deathYear===null)));
      })).toBe(true);
      expect(t.leaves.every(l=>t.segments[l.segmentId].deathYear===null && l.t>0 && l.t<=1)).toBe(true);
      expect(t.organs.every(o=>{const s=t.segments[o.segmentId]; return s.deathYear===null &&
        Math.abs(dist(s.start,o.position)+dist(o.position,s.end)-dist(s.start,s.end))<1e-7;})).toBe(true);
    }
  });
  it('separates four mature habits in multiple projections and seeds',()=>{
    for (const seed of seeds) {
      const trees=ids.map(id=>generate(getSpecies(id),seed,80)), pts=trees.map(anchors);
      for (let i=0;i<6;i++) {
        const ratios=pts.map((p,n)=>span(p,i*Math.PI/6)/trees[n].stats.heightM);
        const [ginkgo,redwood,camphor,birch]=ratios;
        expect(camphor).toBeGreaterThan(0.84);
        expect(camphor).toBeGreaterThan(ginkgo);
        expect(ginkgo).toBeGreaterThan(0.59);
        expect(birch).toBeGreaterThan(0.45);
        expect(redwood).toBeGreaterThan(0.30);
        expect(redwood).toBeLessThan(Math.min(ginkgo,birch));
      }
    }
  });
  it('supports ginkgo fans on short spurs and redwood sprays on genuinely whorled wood',()=>{
    const g=generate(getSpecies(ids[0]),42,80), spurs=g.leaves.filter(l=>l.kind==='fascicle');
    expect(spurs.length).toBeGreaterThan(400);
    expect(spurs.every(l=>l.kind==='fascicle' && l.count>=3 && l.count<=8 && g.segments[l.segmentId].kind==='short-shoot' && dist(g.segments[l.segmentId].start,g.segments[l.segmentId].end)<0.05)).toBe(true);
    const t=generate(getSpecies(ids[1]),42,80), tiers=new Map<number,number>();
    for (const s of t.segments) if (s.order===1 && s.deathYear===null && t.segments[s.parentId].order===0) tiers.set(s.parentId,(tiers.get(s.parentId)??0)+1);
    expect([...tiers.values()].filter(n=>n>=3).length).toBeGreaterThan(7);
    expect(t.leaves.every(l=>l.kind==='spray' && l.ranks===2)).toBe(true);
    const p=anchors(t), h=t.stats.heightM;
    for (const a of [0,Math.PI/3,2*Math.PI/3]) expect(span(p.filter(q=>q[1]>0.83*h),a)).toBeLessThan(span(p.filter(q=>q[1]>0.35*h&&q[1]<0.64*h),a));
  });
  it('preserves the previous willow model and leaf-and-wood mesh budget',()=>{
    const sp=getSpecies('salix-babylonica'), t=generate(sp,20261204,80), m=buildTreeGeometry(t,sp,'summer');
    try {expect(t.hash).toBe('3d2b937b73c7f95e'); expect(m.stats.triangles).toBe(47286);} finally {m.geometry.dispose();}
  });
  it.each(ids)('%s: all seasons respect the mesh budget, and hiding leaves leaves the same wood',id=>{
    const sp=getSpecies(id);
    for (const age of [80,sp.maxAgeYears]) {
      const model=generate(sp,20261204,age), bare=buildTreeGeometry(model,sp,'summer',{showLeaves:false});
      try {
        expect(bare.stats.leafFaces).toBe(0);
        const woodyFloats=bare.stats.branchTriangles*9;
        const positions=bare.geometry.getAttribute('position').array as Float32Array;
        const expected=Buffer.from(positions.buffer,positions.byteOffset,woodyFloats*Float32Array.BYTES_PER_ELEMENT);
        for (const season of ['spring','summer','autumn','winter'] as const) {
          const g=buildTreeGeometry(model,sp,season);
          try {
            const a=g.geometry.getAttribute('position').array as Float32Array;
            expect(g.stats.branchTriangles).toBe(bare.stats.branchTriangles);
            expect(Buffer.from(a.buffer,a.byteOffset,expected.byteLength).equals(expected)).toBe(true);
            expect(a.every(Number.isFinite)).toBe(true);
            expect(g.stats.triangles).toBeLessThanOrEqual(60000);
            if (season==='winter' && !sp.phenology.evergreen) expect(g.stats.leafFaces).toBe(0);
            else expect(g.stats.leafFaces).toBeGreaterThan(3000);
          } finally {g.geometry.dispose();}
        }
      } finally {bare.geometry.dispose();}
    }
  },20000);
});
