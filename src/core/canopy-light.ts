import { stream } from './rng';
import type { CanopyLightParams, CanopyLightStats, LeafAssembly, Segment, Vec3 } from './types';

// In metres, fixed to the ground, not to the bounds of the requested age. The three
// coordinates stay well inside ±1024 cells for the supported tree / grid sizes.
const Z = 2048, X = Z * Z;
const address = (x: number, y: number, z: number) => x * X + z * Z + y;

/** Beer-style transmission along five sky directions through an occupied voxel grid.
 * Optical weights describe representative leaf groups, not measured irradiance. */
export class CanopyLightGrid {
  private mass = new Map<number, number>();
  private cache = new Map<number, number>();
  private levels: number;
  constructor(private cell: number, heightM: number) { this.levels = Math.ceil(heightM / cell) + 1; }
  cellAt(p: Vec3): number { return address(Math.floor(p[0]/this.cell), Math.floor(p[1]/this.cell), Math.floor(p[2]/this.cell)); }
  add(cell: number, opticalDepth: number): void {
    const m = (this.mass.get(cell) ?? 0) + opticalDepth;
    if (m < 1e-9) this.mass.delete(cell); else this.mass.set(cell, m);
    this.cache.clear();
  }
  sky(cell: number): number {
    const hit = this.cache.get(cell);
    if (hit !== undefined) return hit;
    let up=0, east=0, west=0, north=0, south=0;
    // Skip the site's own voxel: a bud's own cohort must not black it out.
    for (let j=1; j<=this.levels; j++) {
      const top=cell+j, offset=Math.ceil(j*0.5);
      up+=this.mass.get(top)??0;
      east+=this.mass.get(top+offset*X)??0; west+=this.mass.get(top-offset*X)??0;
      north+=this.mass.get(top+offset*Z)??0; south+=this.mass.get(top-offset*Z)??0;
    }
    const value = (2*Math.exp(-up) + Math.exp(-east) + Math.exp(-west) + Math.exp(-north) + Math.exp(-south))/6;
    this.cache.set(cell,value);
    return value;
  }
}

/** Leaf sites on completed wood form the late-summer canopy; transient leaves on a
 * moving apical tip aren't stationary occluders. Keep past cohorts even if their
 * bearer is already dead in the requested snapshot. */
export class LightCohorts {
  readonly formed: number[] = [];
  readonly sites: LeafAssembly[] = [];
}

type Shadow = [cell: number, depth: number];
export function competeForSky(params: CanopyLightParams, seed: number, age: number, maxHeight: number,
  segments: Segment[], leaves: LeafAssembly[], cohorts: LightCohorts, fertile: Segment[],
  frozenEnd: (id: number, lastLivingYear: number)=>Vec3|undefined = ()=>undefined) {
  const years=Math.ceil(age), n=segments.length;
  const bins=(): number[][]=>Array.from({length:years+1},()=>[]);
  const births=bins(), flushes=bins(), losses=bins(), children: number[][]=Array.from({length:n},()=>[]);
  const cast: Shadow[][]=Array.from({length:n},()=>[]), grid=new CanopyLightGrid(params.cellSizeM,maxHeight);
  const cell=new Float64Array(n), alive=new Uint8Array(n), admitted=new Uint8Array(n), shaded=new Uint16Array(n);
  const hasFoliage=new Uint8Array(n), died=new Int32Array(n), roots=new Set<number>();
  const stats: CanopyLightStats={admittedShoots:0,suppressedBuds:0,shedShoots:0};
  for (const s of segments) {
    const i=s.id; if (s.birthYear<=years) births[s.birthYear].push(i);
    if (s.parentId>=0) children[s.parentId].push(i);
    if (s.deathYear!==null && s.deathYear<=years) losses[s.deathYear].push(i);
    cell[i]=grid.cellAt(s.start); // a fixed, already formed insertion, never next year's tip
  }
  for (const l of cohorts.sites) {
    const i=l.segmentId, when=cohorts.formed[i];
    if (when>age) continue;
    const s=segments[i], a=s.start,b=s.end,t=l.t;
    const key=grid.cellAt([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]);
    const area=l.leaf.lengthM*l.leaf.widthM*0.7; // elliptical single broadleaf, biological not mesh size
    const depth=area*params.extinction/(params.cellSizeM*params.cellSizeM);
    const group=cast[i];
    if (!group.length) flushes[when].push(i);
    const existing=group.find(row=>row[0]===key);
    if (existing) existing[1]+=depth; else group.push([key,depth]);
  }
  function shed(i: number, year: number): void {
    if (!alive[i]) return;
    alive[i]=0; died[i]=year; roots.delete(i);
    if (hasFoliage[i]) for (const [k,w] of cast[i]) grid.add(k,-w);
    for (const child of children[i]) shed(child,year);
  }
  for (let y=1;y<=years;y++) {
    // Freeze last summer's field through BOTH the senescence and bud decisions.
    // Don't let earlier-visited siblings artificially brighten/darken later ones.
    const shadeLoss: number[]=[];
    // A fractional snapshot can already show the growing leader of year ceil(age),
    // but cannot record a completed shade year or a death dated in the future.
    if (y<=age) for (const i of roots) {
      if (grid.sky(cell[i]) < params.shadeThreshold) shaded[i]++; else shaded[i]=0;
      if (shaded[i]>=params.shadeYears) shadeLoss.push(i);
    }
    const lit = births[y].map(i=>segments[i].order>=3 ? grid.sky(cell[i]) : 1);
    for (const i of losses[y]) shed(i,y);
    for (const i of shadeLoss) if (alive[i]) { shed(i,y); stats.shedShoots++; }
    for (let k=0;k<births[y].length;k++) {
      const i=births[y][k], s=segments[i], p=segments[s.parentId];
      if (p && !alive[p.id]) continue; // a bud cannot emerge after its parent died
      const exposure=lit[k];
      if (s.order>=3 && p && s.order>p.order) {
        if (stream(seed,s.path,y,'local-sky-bud').chance(params.budSuppression*(1-exposure))) {
          stats.suppressedBuds++; continue; // never born; unlike shed wood, no historical node
        }
        roots.add(i); stats.admittedShoots++;
      }
      if (s.order>=3) s.lightAtBirth=exposure;
      admitted[i]=alive[i]=1;
    }
    for (const i of flushes[y]) if (alive[i]) {
      hasFoliage[i]=1;
      for (const [k,w] of cast[i]) grid.add(k,w);
    }
  }
  // Snapshot indices are dense; permanent identities, insertion points and parents
  // stay unchanged. Retain genuinely born dead wood, never foliage or fruit on it.
  const ids=new Int32Array(n).fill(-1), kept: Segment[]=[];
  for (const s of segments) if (admitted[s.id]) {
    const old=s.id; ids[old]=kept.length;
    const end=died[old] && died[old]<=cohorts.formed[old] ? frozenEnd(old,died[old]-1) : undefined;
    kept.push({...s,id:ids[old],parentId:s.parentId<0?-1:ids[s.parentId],end:end??s.end,deathYear:died[old]||null});
  }
  return {segments:kept, leaves:leaves.filter(l=>alive[l.segmentId]).map(l=>({...l,segmentId:ids[l.segmentId]})),
    fertile:fertile.filter(s=>alive[s.id]).map(s=>kept[ids[s.id]]), stats};
}
