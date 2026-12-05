import { describe, expect, it } from 'vitest';
import { DoubleSide, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { generate } from '../src/core/growth';
import { add, dist, dot, mul, sub } from '../src/core/math';
import { getSpecies } from '../src/species';
import { buildTreeGeometry } from '../src/render/geometry';
import { pickGardenDetail } from '../src/render/garden-detail';

describe('garden scaffold and seasonal detail', () => {
  it.each(['acer-palmatum','osmanthus-fragrans','prunus-persica'])('%s forms a low fork instead of a pendulous outer twig curtain', id => {
    const p=getSpecies(id);
    for (const seed of [42,777,20261204]) {
      const tree=generate(p,seed,Math.min(80,p.maxAgeYears)), h=tree.stats.heightM;
      const twigs=tree.segments.filter(s=>s.deathYear===null && s.order>=3);
      expect(twigs.filter(s=>s.end[1]-s.start[1]<-0.44*Math.hypot(s.end[0]-s.start[0],s.end[2]-s.start[2])).length/twigs.length).toBeLessThan(0.08);
      expect(tree.stats.crownBaseM/h).toBeLessThan(0.28);
      const anchors=tree.leaves.map(l=>{const s=tree.segments[l.segmentId];return add(s.start,mul(sub(s.end,s.start),l.t));});
      // Width occupied by live leaves in every view, not twice the radius of one outlier.
      const target=p.morphology.crownShapeByAge.at(-1)!.widthToHeight;
      for (let k=0;k<6;k++) {
        const a=k*Math.PI/6;let lo=Infinity,hi=-Infinity;
        for (const [x,,z] of anchors) {const u=x*Math.cos(a)+z*Math.sin(a);lo=Math.min(lo,u);hi=Math.max(hi,u);}
        expect((hi-lo)/h).toBeGreaterThan(0.70*target);
        expect((hi-lo)/h).toBeLessThan(1.15*target);
      }
    }
  });
  it.each(['osmanthus-fragrans','prunus-persica'])('%s blossoms at actual leaf axils, sets fruit at a subset, and exposes the merged organ facets', id=>{
    const p=getSpecies(id), m=generate(p,20261204,Math.min(80,p.maxAgeYears));
    const nodes=new Map<number, number[]>();
    for (const l of m.leaves) {const a=nodes.get(l.segmentId)??[];a.push(l.t);nodes.set(l.segmentId,a);}
    for (const o of m.organs) {
      const s=m.segments[o.segmentId], axis=sub(s.end,s.start), t=dot(sub(o.position,s.start),axis)/dot(axis,axis);
      expect(nodes.get(s.id)?.some(n=>Math.abs(t-n)<1e-6)).toBe(true);
      expect(dist(o.position,add(s.start,mul(axis,t)))).toBeLessThanOrEqual(Math.max(s.radiusStart,s.radiusEnd));
    }
    const peach=id==='prunus-persica', flowers=buildTreeGeometry(m,p,peach?'spring':'autumn'), fruits=buildTreeGeometry(m,p,peach?'summer':'spring');
    try {
      const flowering=new Set(flowers.gardenSites!.map(site=>site.key));
      expect(flowering.size).toBeGreaterThan(100);
      expect(fruits.gardenSites!.every(s=>s.kind==='fruit' && flowering.has(s.key))).toBe(true);
      expect(fruits.stats.fruitInstances).toBeGreaterThan(0);
      expect(fruits.stats.fruitInstances).toBeLessThan(0.6*flowers.stats.flowerInstances);
    } finally { flowers.geometry.dispose();fruits.geometry.dispose(); }
  });
  it.each([['acer-palmatum','spring','flower'],['acer-palmatum','autumn','fruit'],['osmanthus-fragrans','autumn','flower'],['osmanthus-fragrans','spring','fruit'],['prunus-persica','spring','flower'],['prunus-persica','summer','fruit'],['cedrus-deodara','autumn','flower'],['cedrus-deodara','autumn','fruit']] as const)('%s can frame an attached %s organ with foliage enabled', (id,season,kind)=>{
    const p=getSpecies(id),m=generate(p,20261204,Math.min(80,p.maxAgeYears)),b=buildTreeGeometry(m,p,season);
    const mat=new MeshBasicMaterial({side:DoubleSide}),mesh=new Mesh(b.geometry,mat);
    try {
      const {stats,gardenSites}=b; let next=stats.branchTriangles+stats.leafTriangles;
      for (const site of gardenSites!) { expect(site.firstTriangle).toBe(next);next+=site.triangleCount; }
      expect(next).toBe(stats.triangles);
      const shot=pickGardenDetail(mesh,gardenSites!,kind,new Vector3(.55,.25,.78));
      expect(shot?.site.kind).toBe(kind);expect(shot?.visibility).toBeGreaterThanOrEqual(0.85);
      expect(shot!.target.distanceTo(new Vector3(...shot!.site.anchor))).toBeLessThan(0.16);
      expect(shot!.distance).toBeLessThan(1);
    } finally { b.geometry.dispose();mat.dispose(); }
  });
});
