import { describe, expect, it } from 'vitest';
import { CanopyLightGrid, competeForSky, LightCohorts } from '../src/core/canopy-light';
import { generate, heightTarget } from '../src/core/growth';
import { getSpecies, SPECIES_IDS } from '../src/species';
import type { CanopyLightParams, LeafAssembly, Segment, Vec3 } from '../src/core/types';

const pack=getSpecies('cinnamomum-camphora');
const trial: CanopyLightParams={cellSizeM:1,extinction:100,budSuppression:1,shadeThreshold:0.6,shadeYears:2};
const seg=(id:number,parentId:number,path:string,order:number,birthYear:number,start:Vec3,end:Vec3):Segment=>
  ({id,parentId,path,order,birthYear,start,end,kind:order===0?'trunk':order<=2?'branch':'twig',deathYear:null,radiusStart:.01,radiusEnd:.005,lightAtBirth:1});
const leaf=(segmentId:number):LeafAssembly=>({kind:'single',segmentId,t:.5,rotation:[0,1,0],leaf:{lengthM:1,widthM:1,petioleM:0,shapeId:'ovate',color:'#339933'}});

// Two buds at the same height, but only one has a canopy above it. The occluding
// leaf is on a fixed, dated axis, not a shadow attached to the bud under test.
function fixture(age:number, strength=1) {
  const S=[seg(0,-1,'trunk',0,1,[0,0,0],[0,.2,0]),seg(1,0,'left',2,1,[0,.2,0],[.1,.2,.1]),
    seg(2,0,'right',2,1,[0,.2,0],[6.1,.2,.1]),seg(3,1,'old-left',3,2,[.1,.2,.1],[.3,.45,.3]),
    seg(4,2,'old-right',3,2,[6.1,.2,.1],[6.3,.45,.3]),seg(5,0,'roof',1,2,[0,.2,0],[.1,2.4,.1]),
    seg(6,1,'late-left',3,3,[.1,.2,.1],[.25,.3,.1]),seg(7,2,'late-right',3,3,[6.1,.2,.1],[6.25,.3,.1])];
  const c=new LightCohorts(); c.formed.push(...S.map(s=>s.birthYear)); c.sites.push(leaf(5));
  return competeForSky({...trial,budSuppression:strength,shadeThreshold:.75},73,age,3,S,[],c,[]);
}

describe('one-tree competition for last summer’s sky',()=>{
  it('uses local occluders, not height alone, and invalidates cached light when foliage disappears',()=>{
    const g=new CanopyLightGrid(1,5), low=g.cellAt([0,0,0]), open=g.cellAt([6,0,0]), above=g.cellAt([0,1,0]);
    expect(g.sky(low)).toBe(1);g.add(above,4);expect(g.sky(low)).toBeLessThan(.8);expect(g.sky(open)).toBe(1);
    g.add(above,-4);expect(g.sky(low)).toBe(1);
  });
  it('does not use this year’s flush to prune its siblings; retries shade each year and spares structural axes',()=>{
    const born=fixture(2), one=fixture(3,0), two=fixture(4,0);
    const s=(t:typeof born,path:string)=>t.segments.find(s=>s.path===path)!;
    expect(s(born,'old-left').lightAtBirth).toBe(1);expect(s(one,'late-left').lightAtBirth).toBeLessThan(.75);
    expect(s(one,'late-right').lightAtBirth).toBe(1);expect(s(one,'old-left').deathYear).toBeNull();
    expect(s(two,'old-left').deathYear).toBe(4);expect(s(two,'old-right').deathYear).toBeNull();
    expect(two.segments.filter(s=>s.order<3).every(s=>s.deathYear===null)).toBe(true);
  });
  it('actually changes twig recruitment and shedding without displacing protected scaffolds',()=>{
    const original=structuredClone(pack);delete original.architecture.canopyLight;
    const on=generate(pack,20261204,80), off=generate(original,20261204,80);
    expect(on.stats.canopyLight!.suppressedBuds).toBeGreaterThan(0);expect(on.stats.canopyLight!.shedShoots).toBeGreaterThan(0);
    expect(on.segments.length).toBeLessThan(off.segments.length);expect(on.leaves.length).toBeLessThan(off.leaves.length);
    const fixed=(s:Segment)=>[s.path,s.start,s.end,s.birthYear,s.deathYear];
    expect(on.segments.filter(s=>s.order<=2).map(fixed)).toEqual(off.segments.filter(s=>s.order<=2).map(fixed));
    expect(on.stats.dbhM).toBeCloseTo(off.stats.dbhM,6);
    expect(generate(pack,20261204,80).hash).toBe(on.hash);
    expect(SPECIES_IDS.filter(id=>getSpecies(id).architecture.canopyLight)).toEqual([pack.id]);
  });
  it('keeps birth, death and resting endpoints in older snapshots; fractional trunk age still works',()=>{
    const old=generate(pack,20261205,205), byPath=new Map(old.segments.map(s=>[s.path,s]));
    for(const age of [14,38,59,80,94,159]) {
      const tree=generate(pack,20261205,age);
      expect(tree.segments.map(s=>s.path).sort()).toEqual(old.segments.filter(s=>s.birthYear<=age).map(s=>s.path).sort());
      expect(tree.segments.every(s=>{const later=byPath.get(s.path)!;return (s.order<3||s.lightAtBirth===later.lightAtBirth) && s.deathYear===(later.deathYear!==null&&later.deathYear<=age?later.deathYear:null)
        && (s.deathYear===null||s.end.every((x,k)=>Math.abs(x-later.end[k])<1e-7));})).toBe(true);
      expect(tree.leaves.every(l=>tree.segments[l.segmentId].deathYear===null)).toBe(true);
      expect(tree.organs.every(l=>tree.segments[l.segmentId].deathYear===null)).toBe(true);
    }
    for(const age of [7.4,20.65,94.5]) {
      const tree=generate(pack,42,age);
      expect(tree.stats.heightM).toBeCloseTo(heightTarget(pack,age),4);
      expect(tree.segments.every(s=>s.deathYear===null||s.deathYear<=age)).toBe(true);
    }
  },12000);
});
