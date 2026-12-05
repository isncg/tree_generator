import { add, clamp, dist, mul, normalize, perpendicular, rotateAxis, sub } from './math';
import { stream } from './rng';
import type { LeafAssembly, LeafParams, Segment, SpeciesPack, Vec3 } from './types';

type Append = (parent: Segment, path: string, order: number, year: number, end: Vec3,
  death: number | null, kind?: Segment['kind']) => Segment;
type Axis = (anchor: Segment, path: string, order: number, start: number, years: number, steps: number,
  curve: (t: number) => Vec3, until: number, death: number | null,
  visit: (s: Segment, step: number, t: number, formed: number) => void) => void;

/** A new tier cannot immediately span the same width as an old, low tier.
 * Find the first annual pyramid that contains this fixed bud, not just the
 * first year its height and its radius separately fit in a bounding cylinder. */
export function cedarFormationYear(height: number[], width: number[], y: number, radius: number): number {
  let lo=0, hi=height.length;
  while (lo<hi) {
    const mid=(lo+hi)>>>1, h=height[mid];
    if (h>y && radius<=width[mid]*Math.min(1.13, 1.44*(1-y/h)**0.91)) hi=mid; else lo=mid+1;
  }
  return lo;
}

/** Cedrus uses the shared dated leader/whorls. Only the secondary axes, their
 * hanging free ends and the two kinds of needle-bearing shoots differ. */
export function cedarShoots(spec: SpeciesPack, seed: number, age: number, height: number[],
  append: Append, axis: Axis, leaves: LeafAssembly[],
  leafParams: (light: number, r: ReturnType<typeof stream>) => LeafParams, fertile: (s: Segment) => void) {
  const rng = (path: string, channel: string) => stream(seed, path, 0, channel);
  const golden = spec.leaves.phyllotaxisDeg * Math.PI / 180;
  const at = (p: Vec3, az: number, reach: number, rise: number): Vec3 =>
    [p[0] + reach * Math.cos(az), p[1] + rise, p[2] + reach * Math.sin(az)];
  function blade(light: number, r: ReturnType<typeof stream>, short: boolean) {
    const leaf = leafParams(light,r), len=spec.leaves.bladeLengthM, w=spec.leaves.bladeWidthM;
    leaf.lengthM=clamp(leaf.lengthM*(short?0.92:1),len.min,len.max);
    leaf.widthM=clamp(leaf.widthM,w.min,w.max);
    return leaf;
  }

  // Single needles spiral all the way around the new extension, not in the two
  // ranks of Metasequoia. Older wood carries perennial dwarf shoots instead.
  function needles(s: Segment) {
    if (s.deathYear !== null) return;
    const l = dist(s.start, s.end);
    if (l < 0.002) return;
    const r = rng(s.path, 'long-shoot-needles'), dir = normalize(sub(s.end, s.start)), u = perpendicular(dir);
    const count = clamp(Math.ceil(l * spec.leaves.densityPerMeter), 3, 22), phase = r.nextFloat() * 2 * Math.PI;
    for (let i = 0; i < count; i++) {
      const radial = rotateAxis(u, dir, phase + i*golden + r.signed()*0.11);
      leaves.push({kind:'single', segmentId:s.id, t:(i + 0.25 + 0.50*r.nextFloat())/count,
        rotation:normalize(add(radial, mul(dir, 0.28 + 0.43*r.nextFloat()))), leaf:blade(s.lightAtBirth, r, false)});
    }
  }

  // Dwarf shoots are short, persistent wood. Every rosette grows from the end
  // of its own peg, including on the small temporary laterals of a sapling.
  function dwarf(s: Segment, formed: number, dead: number | null, fertileSite = false) {
    const r = rng(s.path, 'cedar-spur'), stem = normalize(sub(s.end, s.start));
    const side = rotateAxis(perpendicular(stem), stem, r.nextFloat()*2*Math.PI);
    const dir = normalize(add(add(side, mul(stem, 0.22)), [0, 0.36, 0]));
    const end = add(s.end, mul(dir, spec.shoots.shortShootInternodeM*(2.7 + 4*r.nextFloat())));
    end[1] = Math.min(height[formed], Math.max(0.012, end[1]));
    const peg = append(s, `${s.path}/spur`, Math.min(spec.architecture.maxOrder, s.order+1), formed, end, dead, 'short-shoot');
    if (dead !== null) return;
    const n = spec.shoots.assemblyLeafCount;
    leaves.push({kind:'fascicle', segmentId:peg.id, t:1, count:n.min+r.int(n.max-n.min+1),
      spreadDeg:51 + 22*r.nextFloat(), leaf:blade(s.lightAtBirth, r, true)});
    if (fertileSite) fertile(peg);
  }

  // The stiff proximal branch stays nearly horizontal; the flexible outer
  // branchlet changes slope along its length, leaving a downward fringe.
  function bough(anchor: Segment, path: string, az: number, reach: number, lift: number,
    year: number, until: number, dead: number | null) {
    const r = rng(path, 'cedar-bough'), yaw = 0.31*r.signed(), rise = Math.min(lift, 0.24*reach);
    axis(anchor, path, 2, year, 4, 3, t => at(anchor.end, az+yaw*t, reach*t, rise*t*(1-0.72*t)), until, dead, (s,i,t,formed) => {
      dwarf(s, formed, dead);
      if (age-formed < 3) needles(s);
      const q = rng(s.path, 'cedar-fringe'), hand = i%2 ? -1 : 1;
      const a = az + yaw*t + hand*(0.56 + 0.69*q.nextFloat());
      const run = reach*(0.43 + 0.22*q.nextFloat()), bend = 0.24*q.signed();
      const up = Math.min(Math.max(0,height[formed]-s.end[1])*0.7, run*(0.15+0.13*q.nextFloat()));
      const drop = Math.min(Math.max(0,s.end[1]-0.04), run*(0.48 + spec.architecture.weeping*0.58 + 0.32*q.nextFloat()));
      axis(s, `${s.path}/t`, 3, formed+1, 2, 2, f => at(s.end, a+bend*f, run*f, up*f - drop*f*f), until, dead, (tip,j,_f,born) => {
        dwarf(tip, born, dead, j===2);
        if (age-born < 3) needles(tip);
      });
    });
  }

  function flush(anchor: Segment, path: string, az: number, year: number, dead: number | null, size: number) {
    const r = rng(path, 'cedar-juvenile-flush');
    for (const sign of [-1,1]) {
      const a = az + sign*(0.62+0.62*r.nextFloat()), length = size*(0.78+0.38*r.nextFloat());
      const node = append(anchor, `${path}/flush${sign}`, 2, year, at(anchor.end, a, length*0.51, Math.min(0.14*length,height[year]-anchor.end[1])), dead);
      const tip = append(node, `${node.path}/tip`, 2, year, at(node.end, a, length*0.49, -Math.min(length*0.36, node.end[1]-0.012)), dead);
      dwarf(node, year, dead); dwarf(tip, year, dead);
      if (age-year < 3) { needles(node); needles(tip); }
    }
  }

  // Temporary annual cohorts expand from the same insertion for several
  // years. Giving each new, high cohort its final radius on day one makes a
  // pole with a topknot, even if the eventual mature pyramid is correct.
  function youngTier(anchor: Segment, az: number, year: number) {
    if (year>age || year>24 || anchor.end[1]>spec.growth.hMaxM*0.51) return;
    const path=`${anchor.path}/early`, r=rng(path,'cedar-young-tier');
    const life=year+7+r.int(5), dead=life<=age?life:null, until=Math.min(age,life-1);
    const run=clamp(height[Math.min(year+4,height.length-1)]*(0.29+0.06*r.nextFloat()),0.15,2.4);
    for (let i=0; i<4; i++) {
      const a=az+i*Math.PI/2+r.signed()*0.16, length=run*(0.86+0.26*r.nextFloat());
      axis(anchor,`${path}${i}`,1,year,4,4,t=>at(anchor.end,a,length*t,length*(0.18*t-0.12*t*t)),until,dead,(s,_j,_t,formed)=>{
        flush(s,s.path,a,formed,dead,clamp(length*0.24,0.06,0.55));
        if (age-formed<3) needles(s);
      });
    }
  }

  function seedling(anchor: Segment, phase: number, year: number) {
    const dead = age >= year+6 ? year+6 : null;
    for (let i=0; i<4; i++) {
      const az = phase+i*Math.PI/2, size = height[year]*0.22;
      const mid = append(anchor, `${anchor.path}/basal${i}`, 1, year, at(anchor.end, az, size*0.52, size*0.12), dead);
      const tip = append(mid, `${mid.path}/tip`, 1, year, at(mid.end, az, size*0.48, -size*0.09), dead);
      for (const s of [mid,tip]) {
        flush(s, s.path, az, year, dead, height[year]*0.105);
        if (age-year < 3) needles(s);
      }
    }
  }

  function leaderBuds(anchor: Segment, az: number, year: number) {
    const dead=age>=year+5 ? year+5 : null;
    for (let i=0; i<3; i++) {
      const a=az+i*2*Math.PI/3, run=0.18*(height[year]-height[year-1]);
      const bud=append(anchor,`${anchor.path}/bud${i}`,2,year,at(anchor.end,a,run,-0.09*run),dead);
      dwarf(bud,year,dead); needles(bud);
      flush(bud,bud.path,a,year,dead,run*0.45);
    }
  }

  function noddingTip(anchor: Segment, az: number, year: number) {
    // A supple terminal extension nods below the year's highest bud. Its old
    // insertion remains in the graph after the next leader grows above it.
    const dead = age>=year+3 ? year+3 : null, length = clamp((height[year]-height[year-1])*0.37, 0.048, 0.32);

    const neck = append(anchor, `${anchor.path}/nod`, 2, year, at(anchor.end, az, length*0.43, -length*0.04), dead);
    const tip = append(neck, `${neck.path}/tip`, 2, year, at(neck.end, az+0.08, length*0.53, -length*0.48), dead);
    needles(neck); needles(tip);
    if (year>1) dwarf(tip, year, dead);
  }
  return { bough, youngTier, seedling, leaderBuds, noddingTip, needles };
}
