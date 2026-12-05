import type { LeafAssembly, TreeModel, Vec3 } from '../core/types';
import { add, clamp, cross, lerp, mul, normalize, perpendicular, rotateAxis } from '../core/math';
import { Batch, type drawWood, key, mix, noise, smooth } from './crown-wood';

type Wood = ReturnType<typeof drawWood>;
const TAU = Math.PI*2;

/** A single tapered needle, or one sector of unresolved adjacent needles at
 * whole-crown scale. Its base is the actual wood insertion in either case. */
function needle(out: Batch, anchor: Vec3, dir: Vec3, side: Vec3, length: number, width: number,
  detailed: boolean, color: Vec3) {
  const shade = mul(color,0.68), lit = mul(color,1.16);
  const tip = add(anchor,mul(dir,length));
  const middle = add(anchor,mul(dir,length*0.46));
  if (!detailed) { out.tri(anchor,add(middle,mul(side,width)),tip,shade,color,lit); return; }
  // Two subtly different facets meet on the longitudinal ridge of the
  // triangular-section needle. No petiole, broad lamina or planar rachis.
  const across = normalize(cross(dir,side));
  const a = add(middle,add(mul(side,width*0.54),mul(across,-width*0.24)));
  const b = add(middle,add(mul(side,-width*0.46),mul(across,-width*0.24)));
  out.tri(anchor,a,tip,shade,color,lit); out.tri(anchor,tip,b,shade,lit,mul(color,0.88));
}

export function cedarFoliage(model: TreeModel, w: Wood, budget: number,
  tint: (exposure: number, seed: number) => Vec3) {
  const blades=new Batch(), h=model.stats.heightM, radius=Math.max(0.04,model.stats.crownWidthM*0.5);
  // Once framed as a small tree, enlarge the projected tuft before individual
  // one-millimetre needles all become subpixel. A seedling stays at true scale.
  const lod=lerp(0.30*smooth(0.62,2.7,h),1,smooth(1.6,7.1,h));
  const seedOf=(l: LeafAssembly) => key(w.seed[l.segmentId],Math.round(l.t*1048576));
  const rosettes: number[]=[], singles: number[]=[]; let biologicalNeedles=0;
  const rank=new Uint32Array(model.leaves.length);
  for (let i=0; i<model.leaves.length; i++) {
    const l=model.leaves[i];
    if (!w.alive[l.segmentId] || l.kind==='spray') continue;
    if (l.kind==='fascicle') { rosettes.push(i); biologicalNeedles+=l.count; } else singles.push(i);
    rank[i]=key(seedOf(l),53);
  }
  // Preserve coverage across shoots before buying multiple facets on any
  // one of them. Stable local ranks prevent a traversal-order clipping plane.
  const pick=(indices: number[],count: number) => {
    if (count<indices.length) { indices.sort((a,b)=>rank[a]-rank[b]); indices.length=count; }
  };
  const detailed=h<3.0, cost=detailed?2:1;
  const units=Math.max(0,Math.floor(budget/cost));
  const singleLimit=Math.min(singles.length,Math.max(units-biologicalNeedles,Math.floor(units*0.16)));
  pick(singles,singleLimit);
  const forRosettes=units-singles.length;
  pick(rosettes,Math.floor(forRosettes/5));
  const per=forRosettes/Math.max(1,rosettes.length);
  const anchorAndTint=(l: LeafAssembly, seed: number) => {
    const s=model.segments[l.segmentId], anchor=mix(s.start,s.end,clamp(l.t,0,1));
    const y=clamp(anchor[1]/Math.max(0.01,h),0,1), taper=Math.max(0.09,1.09-0.92*y);
    const edge=clamp(Math.hypot(anchor[0],anchor[2])/(radius*taper),0,1);
    const sun=clamp((anchor[0]*0.82+anchor[2]*0.57)/radius,-1,1);
    return {anchor,color:tint(clamp(0.07+0.52*edge+0.22*y+0.13*s.lightAtBirth+0.12*sun,0,1),seed)};
  };
  let faces=0;
  for (const i of singles) {
    const l=model.leaves[i]; if (l.kind!=='single') continue;
    const seed=seedOf(l), {anchor,color}=anchorAndTint(l,seed), dir=normalize(l.rotation);
    const side=rotateAxis(perpendicular(dir),dir,TAU*noise(seed,1));
    needle(blades,anchor,dir,side,l.leaf.lengthM*lerp(1,4.9,lod),l.leaf.widthM*lerp(1,12,lod),detailed,color); faces++;
  }
  for (let j=0; j<rosettes.length; j++) {
    const l=model.leaves[rosettes[j]]; if (l.kind!=='fascicle') continue;
    const seed=seedOf(l), {anchor,color}=anchorAndTint(l,seed), axis=w.dir[l.segmentId];
    const base=perpendicular(axis), phase=noise(seed,10)*TAU;
    // In a close/small tree resolve every real needle. Across a mature tree
    // each pointed sector represents neighbouring needles and nearby short
    // shoots along that tuft; keep a ring of gaps, not a solid cone, disk or
    // redwood-style pair of serrated ranks. Sum of quotas never exceeds budget.
    const rays=Math.min(l.count,Math.floor((j+1)*per)-Math.floor(j*per));
    const scale=lerp(1,11.5,lod), span=l.spreadDeg*Math.PI/180;
    for (let k=0; k<rays; k++) {
      const s=key(seed,k), az=phase+TAU*(k+0.22*(noise(s,1)-0.5))/rays;
      const radial=rotateAxis(base,axis,az);
      const lean=span*(0.54+0.55*noise(s,2));
      const dir=normalize(add(mul(axis,Math.cos(lean)),mul(radial,Math.sin(lean))));
      const side=normalize(cross(axis,radial));
      const length=l.leaf.lengthM*scale*(0.81+0.35*noise(s,3));
      const width=lerp(l.leaf.widthM,length*Math.min(0.48,(1.85+noise(s,4))/rays),lod);
      needle(blades,anchor,dir,side,length,width,detailed,mul(color,0.88+0.24*noise(s,5))); faces++;
    }
  }
  return {blades:faces?blades.geometry():undefined,leafFaces:faces};
}
