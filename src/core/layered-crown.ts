import { clamp, dist, lerp } from './math';
import { stream } from './rng';
import { competeForSky, LightCohorts } from './canopy-light';
import { cedarFormationYear, cedarShoots } from './cedar-shoots';
import { oppositeLeaves } from './opposite-leaves';
import type { CrownHabit, LeafAssembly, LeafParams, Segment, SpeciesPack, Vec3 } from './types';

type RNG = ReturnType<typeof stream>;
type Point = (t: number) => Vec3;
export function crownRatioAtAge(spec: SpeciesPack, age: number): number {
  const points=spec.morphology.crownShapeByAge;
  if (age<=points[0].ageYears) return points[0].widthToHeight;
  for (let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i];
    if (age<=b.ageYears) return lerp(a.widthToHeight,b.widthToHeight,(age-a.ageYears)/(b.ageYears-a.ageYears));
  }
  return points[points.length-1].widthToHeight;
}
const TAU = 2*Math.PI, GOLDEN = Math.PI*(3-Math.sqrt(5));
const offset = (p: Vec3, az: number, reach: number, rise: number): Vec3 =>
  [p[0] + reach*Math.cos(az), p[1]+rise, p[2]+reach*Math.sin(az)];

/** First year whose monotone growth envelope reaches a node. The date is intrinsic
 * to that bud (including when rendering a sapling), not to the requested snapshot. */
function reaches(curve: number[], value: number): number {
  let lo=0, hi=curve.length;
  while (lo<hi) { const mid=(lo+hi)>>>1; if (curve[mid]>=value) hi=mid; else lo=mid+1; }
  return lo;
}

export function growLayeredCrown(spec: SpeciesPack, habit: CrownHabit, seed: number, age: number,
  heightAt: (age: number)=>number, baseAt: (age: number)=>number,
  leafParams: (light: number, rng: RNG)=>LeafParams, finishFertile: (seg: Segment)=>void) {
  const segments: Segment[]=[], leaves: LeafAssembly[]=[];
  const light = habit==='spreading-dome' ? spec.architecture.canopyLight : undefined;
  const cohorts = light ? new LightCohorts() : undefined;
  // Only multi-year tips need a position between birth and completion. Keep their
  // unbent goals so a tip that dies mid-extension never lengthens in later snapshots.
  const growingTips = new Map<number,{from:Vec3; to:Vec3; begin:number; finish:number}>();
  const bearingFruit: Segment[]=[];
  const fertile=(s: Segment)=>bearingFruit.push(s);
  const rosettes = habit==='tiered-rosettes';
  const fan = habit==='ascending-spurs', tiered=habit==='tiered-sprays'||rosettes, dome=habit==='spreading-dome';
  const rngFor = (path: string, purpose: string) => stream(seed,path,0,purpose);
  const indiv = rngFor('0',habit), az0=TAU*indiv.nextFloat(), hMax=spec.growth.hMaxM;
  const spread = 0.94 + 0.12*indiv.nextFloat(), twist=indiv.signed(), aspect=0.91+0.11*indiv.nextFloat();
  const height = Array.from({length:spec.maxAgeYears+1},(_,a)=>heightAt(a));
  const cedar = rosettes ? cedarShoots(spec,seed,age,height,append,axis,leaves,leafParams,fertile) : undefined;
  const width = height.map((h,a)=>0.5*h*crownRatioAtAge(spec,a)*spread);
  const base = height.map((h,a)=>h*baseAt(a));
  const maxR=0.5*Math.min(spec.growth.wMaxM,hMax*crownRatioAtAge(spec,spec.maxAgeYears))*spread;
  const azimuthFraction=spec.leaves.phyllotaxisDeg*Math.PI/180;
  const oppositeBuds = spec.architecture.branchPattern === 'opposite' && spec.shoots.leafAssembly === 'single';
  const lowForks = spec.architecture.lowForkedCrown === true;
  function trunkAt(y: number): Vec3 {
    const z=y/hMax, bend=tiered?0.008:dome?0.088:fan?0.032:0.044;
    if (lowForks) {
      // A successor axis leans away from its low competing scaffold. Its bend
      // is defined in fixed metres so a change of age cannot move an old fork.
      const fromFork = Math.max(0, y - (spec.architecture.firstBranchHeightM ?? 0));
      const reach = fromFork * (0.13 + 0.24*(1-spec.architecture.apicalDominance));
      return offset([0,0,0], az0+twist+1.1*Math.sin(z*4.3+twist), reach, y);
    }
    return offset([0,0,0],az0+twist*1.15+0.83*Math.sin(z*6.2+twist), y*bend*(0.52+0.55*Math.sin(3.9*z)), y);
  }
  function append(parent: Segment|undefined, path: string, order: number, y: number, end: Vec3,
    dead: number|null, kind: Segment['kind']=order===0?'trunk':order<3?'branch':'twig'): Segment {
    const s: Segment={id:segments.length,parentId:parent?.id??-1,path,order,kind,start:parent?.end??[0,0,0],end,
      birthYear:y,deathYear:dead,radiusStart:0,radiusEnd:0,lightAtBirth:clamp(0.44+0.32*end[1]/hMax+0.32*Math.hypot(end[0],end[2])/maxR,0.42,1)};
    segments.push(s);
    if (cohorts) cohorts.formed[s.id]=y;
    return s;
  }
  const dateOf=(p: Vec3) => {
    const c=trunkAt(p[1]), radius=Math.hypot(p[0]-c[0],p[2]-c[2]);
    return rosettes ? cedarFormationYear(height,width,p[1],radius) : Math.max(reaches(height,p[1]),reaches(width,radius));
  };
  function firstSeason(anchor: Segment, path: string, direction: number, year: number, dead: number|null) {
    const r=rngFor(path,'first-flush'), len=clamp(height[year]*0.085,0.08,0.68)*(0.72+0.55*r.nextFloat());
    for (let k=0;k<2;k++) {
      const az=direction+(k===0?-1:1)*(0.6+0.7*r.nextFloat());
      const end=offset(anchor.end,az,len,Math.min(Math.max(0,height[year]-anchor.end[1])*0.45,len*(0.26+0.55*r.nextFloat())));
      const s=append(anchor,`${path}/flush${k}`,2,year,end,dead);
      if (fan) {
        if (dead===null) singles(s,az,3);
        spur(s,`${s.path}/s`,az,year,dead);
      } else if (dead===null || cohorts) { if (tiered) sprays(s,5,0.95); else singles(s,az,dome?7:5); }
    }
  }
  function juvenileLaterals(anchor: Segment, year: number) {
    if (cedar) return cedar.youngTier(anchor,az0+year*GOLDEN,year);
    if (year>age || year>24 || anchor.end[1]>hMax*0.51) return;
    const path=`${anchor.path}/early`, r=rngFor(path,'young-laterals'), senesces=year+7+r.int(6);
    const dead=age>=senesces?senesces:null, size=clamp(height[year]*(tiered?0.17:0.13),0.14,tiered?2.2:1.55);
    for (let j=0;j<(tiered?4:2);j++) {
      const az=az0+year*GOLDEN+j*(tiered?TAU/4:2.4)+r.signed()*0.4;
      const p=offset(anchor.end,az,size*(0.72+0.4*r.nextFloat()),Math.min(Math.max(0,height[year]-anchor.end[1])*0.8,size*0.6));
      const branchPath=`${path}${j}`;
      const mid=tiered?append(anchor,`${branchPath}/mid`,1,year,offset(anchor.end,az,size*0.43,(p[1]-anchor.end[1])*0.37),dead):anchor;
      if (tiered) firstSeason(mid,mid.path,az,year,dead);
      const s=append(mid,branchPath,1,year,p,dead);
      firstSeason(s,s.path,az,year,dead);
      if ((dead===null || cohorts) && !tiered && !fan) singles(s,az,4);
    }
  }
  // A limb makes leafy laterals along its length while its distal axis is extending.
  // These stay on the actual forks (also in bare views): no synthetic leaf volume.
  function leafyLateral(base: Segment, az: number, year: number, dead: number|null) {
    const r=rngFor(base.path,'leafy-lateral'), size=clamp(height[year]/hMax,0.18,1);
    if (!fan && !dome && !r.chance(lowForks ? 0.95 : 0.72)) return;
    const n=dome?3:2, side=r.chance(0.5)?1:-1;
    for (let j=0;j<n;j++) {
      const a=az+side*(j%2?-1:1)*(0.52+1.13*r.nextFloat())+(j===2?0.82:0);
      const reach=size*(lowForks ? 4*spec.shoots.internodeByOrderM[0] : fan?1.55:dome?1.74:1.12)*(0.52+0.8*r.nextFloat());
      const rise=Math.min(Math.max(0,height[year]-base.end[1])*0.68,reach*(0.10+0.71*r.nextFloat()));
      const path=`${base.path}/spr${j}`;
      const m=append(base,`${path}:1`,3,year,offset(base.end,a,reach*0.48,rise*0.47),dead);
      const tip=append(m,`${path}:2`,3,year,offset(m.end,a+0.53*r.signed(),reach*0.52,rise*0.53),dead);
      if (fan) {
        spur(m,`${m.path}/s`,a-0.7,year,dead); spur(tip,`${tip.path}/s`,a+0.7,year,dead);
        if (dead===null) { singles(m,a,3); singles(tip,a+GOLDEN,4); }
      } else if (dead===null || cohorts) { singles(m,a,dome?6:4); singles(tip,a+GOLDEN,dome?6:4); }
    }
  }
  // Each supporting axis is extended in short, dated sections. Only a growing
  // tip can move. Daughters start at completed nodes; no old fork is scaled or displaced.
  function axis(anchor: Segment, path: string, order: number, start: number, years: number, steps: number,
    curve: Point, until: number, dead: number|null, visit: (s: Segment,i: number,t: number,formed: number)=>void) {
    let prev=anchor, last=start-1;
    for (let i=1;i<=steps;i++) {
      const t=i/steps, goal=curve(t);
      const begin=Math.max(last+1,start+Math.floor((i-1)*years/steps));
      if (begin>until) break;
      const finish=Math.max(begin,start+Math.ceil(i*years/steps)-1,dateOf(goal));
      let k=clamp((until-begin+1)/(finish-begin+1),0,1);
      // Delayed distal nodes may lie beyond the full-life envelope. Do not
      // interpolate through the present year's height ceiling before formation.
      const ceiling=height[Math.min(Math.floor(until),spec.maxAgeYears)];
      if (goal[1]>prev.end[1] && until<finish) k=Math.min(k,clamp((ceiling-prev.end[1])/(goal[1]-prev.end[1]),0,1));
      const p: Vec3=k===1?goal:[lerp(prev.end[0],goal[0],k),lerp(prev.end[1],goal[1],k),lerp(prev.end[2],goal[2],k)];
      const s=append(prev,`${path}:${i}`,order,begin,p,dead);
      if (cohorts) cohorts.formed[s.id]=finish;
      if (cohorts && order>=3 && finish>begin) growingTips.set(s.id,{from:prev.end,to:goal,begin,finish});
      if (until<finish) { if (dead===null && order>0) juvenile(s); break; }
      visit(s,i,t,finish); prev=s; last=finish;
    }
  }
  // Narrow terminal leaves come off wood, not random points in a crown volume.
  function singles(s: Segment, az: number, count: number, permanent=true) {
    const r=rngFor(s.path,'blades');
    if (spec.leaves.arrangement === 'opposite' && spec.shoots.leafAssembly === 'single') {
      const pairSites = oppositeLeaves(s, az, count, r, leafParams);
      if (s.deathYear === null) leaves.push(...pairSites);
      if (cohorts && permanent) cohorts.sites.push(...pairSites);
      return;
    }
    for (let j=0;j<count;j++) {
      const a=az+j*azimuthFraction+0.38*r.signed();
      const site: LeafAssembly={kind:'single',segmentId:s.id,t:(j+0.13+0.74*r.nextFloat())/count,
        rotation:[Math.cos(a),0.18+0.70*r.signed(),Math.sin(a)],leaf:leafParams(s.lightAtBirth,r)};
      if (s.deathYear===null) leaves.push(site);
      if (cohorts && permanent) cohorts.sites.push(site);
    }
  }
  function fascicle(s: Segment, t: number) {
    const r=rngFor(s.path,'spur-leaves'), n=spec.shoots.assemblyLeafCount;
    leaves.push({kind:'fascicle',segmentId:s.id,t,count:n.min+r.int(n.max-n.min+1),spreadDeg:60+42*r.nextFloat(),leaf:leafParams(s.lightAtBirth,r)});
  }
  function sprays(s: Segment, count: number, scale: number) {
    const r=rngFor(s.path,'sprays');
    for (let j=0;j<count;j++) leaves.push({kind:'spray',segmentId:s.id,t:(j+0.20+0.6*r.nextFloat())/count,
      lengthM:(0.18+0.18*r.nextFloat())*scale,ranks:2,leaf:leafParams(s.lightAtBirth,r)});
  }
  function juvenile(s: Segment) {
    if (cedar) return cedar.needles(s);
    // A leader carries scattered single ginkgo blades, unlike the short spur rosettes.
    if (tiered) sprays(s,2,0.47); else singles(s,az0+s.birthYear*GOLDEN,fan?2:3,false);
  }
  function spur(s: Segment, path: string, az: number, year: number, dead: number|null) {
    const r=rngFor(path,'short-shoot'), n=spec.shoots.shortShootInternodeM;
    const sp=append(s,path,4,year,offset(s.end,az,n*(2+6*r.nextFloat()),Math.min(Math.max(0,height[year]-s.end[1]),n*(1+4*r.nextFloat()))),dead,'short-shoot');
    if (dead===null) {
      fascicle(sp,0.96);
      if (rngFor(path,'fertile-spur').chance(0.40)) fertile(sp);
    }
  }
  // Forks carry fans on real woody spurs (ginkgo), two-ranked deciduous sprays
  // (redwood), or alternating individual leaf blades (evergreen dome / open birch).
  function twig(anchor: Segment, path: string, az: number, reach: number, lift: number, start: number, until: number, dead: number|null) {
    const r=rngFor(path,'twig'), bend=0.49*r.signed(), dip=tiered?reach*(0.22+0.2*r.nextFloat()):0;
    const rise=Math.min(lift,Math.max(0,hMax*0.999-anchor.end[1])*0.86);
    const count=tiered?2:3;
    axis(anchor,path,3,start,count,count,t=>offset(anchor.end,az+bend*t,reach*t,rise*t-dip*t*t),until,dead,(s,i,t,yr)=>{
      const side=i%2?-1:1;
      if (fan) spur(s,`${s.path}/s`,az+side*(0.75+0.55*r.nextFloat()),yr,dead);
      else if (tiered) { if (dead===null) { sprays(s,2,0.74+0.45*t); if (i===count) fertile(s); } }
      else {
        if (dead===null || cohorts) singles(s,az+i*GOLDEN,dome?5:3);
        if (i===1 && !dome) return;
        const q=rngFor(s.path,'forklet'), a=az+side*(0.6+0.8*q.nextFloat());
        const len=reach*(dome?0.44:0.40)*(0.55+0.65*q.nextFloat());
        const f=append(s,`${s.path}/f`,4,yr,offset(s.end,a,len,Math.min(Math.max(0,height[yr]-s.end[1])*0.65,len*(0.12+0.67*q.nextFloat()))),dead);
        if (dead===null || cohorts) { singles(f,a+0.2,dome?7:5); if (dead===null) fertile(f); }
      }
    });
  }
  function bough(anchor: Segment, path: string, az: number, reach: number, lift: number, yr: number, until: number, dead: number|null) {
    if (cedar) return cedar.bough(anchor,path,az,reach,lift,yr,until,dead);
    const r=rngFor(path,'bough'), bend=(dome?0.65:0.38)*r.signed();
    const rise=Math.min(lift,Math.max(0,hMax*0.997-anchor.end[1])*0.84);
    const steps=tiered?3:4;
    axis(anchor,path,2,yr,steps+r.int(3),steps,t=>offset(anchor.end,az+bend*t,reach*t,
      rise*(tiered?0.6*t+0.4*t*t:dome?1-(1-t)**1.4:0.64*t+0.36*t*t)),until,dead,(s,i,t,formed)=>{
      if (!tiered && (i!==1 || fan)) leafyLateral(s,az+bend*t,formed,dead);
      if (tiered && dead===null) sprays(s,2,0.93);
      if (i===1 && !tiered && !dome) { if (fan) spur(s,`${s.path}/s`,az,formed,dead); return; }
      const q=rngFor(s.path,'twig-site'), side=i%2?-1:1;
      const n=tiered?1:dome?(i%2===0?2:1):1+(i===steps&&q.chance(0.7)?1:0);
      for (let k=0;k<n;k++) {
        const a=az+bend*t+(k===0?side:-side)*(0.45+1.04*q.nextFloat());
        const size=(tiered?0.64:dome?0.63:0.65)*reach*(1.17-0.32*t)*(0.68+0.64*q.nextFloat());
        twig(s,`${s.path}/t${k}`,a,size,size*(tiered?0.23:fan?0.8:dome?0.42:0.63)*(0.5+q.nextFloat()),formed+1,until,dead);
      }
    });
  }
  function scaffold(anchor: Segment,index: number,k: number,az: number,yr: number,death: number) {
    const until=Math.min(age,death-1); if (yr>until) return;
    const dead=death<=age?death:null, path=`${anchor.path}/L${k}`, r=rngFor(path,'framework');
    const z=anchor.end[1]/hMax;
    // Wide-ovoid crowns have shoulders above the lowest fork; the conifer instead
    // tapers continuously to a single leader. Multiple bearings sample each whorl.
    const profile=tiered?Math.min(1.12,1.47*(1-z)**0.92):dome?
      Math.max(0.045,(1-z)**0.47)*(1.17-0.10*z):fan?
      Math.max(0.05,(1-z)**0.57)*(0.88+0.39*Math.sin(z*Math.PI)):
      Math.max(0.04,(1-z)**0.62)*(0.88+0.55*Math.sin(z*Math.PI));
    const individual=1+0.11*r.signed(), major=fan && index%4===1?1.12:1;
    const radius=maxR*profile*individual*major*(1-(1-aspect)*Math.sin(az-az0)**2);
    const reach=radius*(tiered?0.78:dome?0.62:fan?0.73:0.72);
    const thirds=spec.architecture.branchAngleByCrownThirdDeg;
    const angle=thirds ? (z<0.48?thirds.lower:z<0.74?thirds.middle:thirds.upper) : spec.architecture.scaffoldAngleDeg.mean;
    const slope=1/Math.tan(clamp(angle+5*r.signed(),24,87)*Math.PI/180);
    const rise=lowForks ? Math.min((hMax-anchor.end[1])*0.84,reach*(slope+0.32+0.75*(1-z)**2)) :
      Math.min((hMax-anchor.end[1])*(dome?0.71:0.77),reach*(dome?0.73+0.58*r.nextFloat():slope*(tiered?0.80:1.16)+0.10));
    const yaw=(dome?0.67:rosettes?0.29:tiered?0.19:0.44)*r.signed();
    const arc=lowForks?0.21*rise:rosettes?0.09*reach:(dome?0.28:tiered?-0.11:fan?-0.21:-0.13)*rise;
    const steps=tiered?6:dome?7:6;
    const years=Math.max(steps,Math.round((tiered?8:dome?12:fan?14:9)*(0.68+0.64*r.nextFloat())));
    axis(anchor,path,1,yr,years,steps,t=>offset(anchor.end,az+yaw*Math.sin(t*2.25),reach*t,
      rise*t+arc*Math.sin(t*Math.PI)),until,dead,(s,i,t,formed)=>{
      const q=rngFor(s.path,'bough-site'), side=i%2?1:-1;
      if (formed<=30 && !tiered) firstSeason(s,`${s.path}/early`,az,formed,dead);
      if (!tiered && i>=2) leafyLateral(s,az+yaw*t,formed,dead);
      if (i===1 && !tiered && !dome) return;
      const pairs=tiered?(i===steps?1:2):dome?(i%2===0?2:1):1+(i%3===0&&q.chance(0.62)?1:0);
      for (let j=0;j<pairs;j++) {
        const angle=dome?0.48+1.52*q.nextFloat():rosettes?0.55+0.73*q.nextFloat():0.39+(tiered?0.52:0.9)*q.nextFloat();
        const a=az+yaw*t+(j===0?side:-side)*angle;
        const size=radius*(tiered?0.31:dome?0.43:0.32)*(1.23-0.66*t)*(0.80+0.4*q.nextFloat());
        const up=size*(tiered?0.13+0.37*q.nextFloat():fan?0.92+0.72*q.nextFloat():dome?0.35+q.nextFloat():0.6+0.77*q.nextFloat());
        bough(s,`${s.path}/b${j}`,a,size,up,formed+1,until,dead);
      }
    });
  }
  // Split annual leader increments exactly at tier elevations. A whorl shares a node,
  // unlike random uncorrelated azimuths along one sparsely branched vertical stick.
  let trunk: Segment|undefined, tier=0;
  const gap=spec.architecture.branchTierGapM??1;
  let yNext=(spec.architecture.firstBranchHeightM??1)*(0.86+0.28*indiv.nextFloat());
  for (let year=1;year<=Math.ceil(age);year++) {
    const h=heightAt(Math.min(age,year));
    while (yNext<=h) {
      trunk=append(trunk,`0/T${tier}`,0,year,trunkAt(yNext),null);
      if (cedar && tier===0 && year===1) cedar.seedling(trunk,az0,year);
      const r=rngFor(trunk.path,'tier');
      // Opposite axillary buds share a node. Not every bud becomes a lasting
      // scaffold, so real pairs alternate with solitary surviving laterals.
      const n=oppositeBuds ? (tier === 0 || r.chance(0.28) ? 2 : 1) : tiered?4+r.int(3):dome?1+(tier%3===0?1:0):fan?1+(r.chance(0.21)?1:0):1+(r.chance(0.24)?1:0);
      const phase=az0+tier*(oppositeBuds ? Math.PI/2 : GOLDEN)+(tiered?0.65:0.32)*r.signed() +
        (oppositeBuds && n === 1 && r.chance(0.5) ? Math.PI : 0);
      const death=reaches(base,yNext+1e-6);
      for (let k=0;k<n;k++) scaffold(trunk,tier,k,phase+TAU*k/n+(tiered?0.21:0.32)*r.signed(),year+1,death);
      const upper=tiered?1-0.24*yNext/hMax:1;
      yNext+=gap*upper*(1+(dome?0.43:tiered?0.19:0.32)*r.signed()); tier++;
    }
    if (trunk && h-trunk.end[1]<1e-7) continue;
    if (cedar && year<=6) {
      const mid=lerp(height[year-1],height[year],0.79);
      if (mid>(trunk?.end[1]??0) && mid<h) {
        trunk=append(trunk,`0@${year}/flush-node`,0,year,trunkAt(mid),null);
        cedar.leaderBuds(trunk,az0+year*GOLDEN,year);
      }
    }
    trunk=append(trunk,`0@${year}`,0,year,trunkAt(h),null);
    cedar?.noddingTip(trunk,az0+year*GOLDEN,year);
    juvenileLaterals(trunk,year+1);
    if (year>=age-1 && dist(trunk.start,trunk.end)>0.025) juvenile(trunk);
  }
  // Crowns round over on the *outside*, not at a common horizontal clipping
  // plane. Bend living and historical wood in the same seed-fixed frame so a
  // branch formed at ten has exactly the same insertion at eighty. The leader
  // is the neutral axis; shoots, fruit and later mesh all follow the bent wood.
  function bend(p: Vec3): Vec3 {
    const c=trunkAt(p[1]), radial=Math.min(1.25,Math.hypot(p[0]-c[0],p[2]-c[2])/maxR);
    const upper=clamp((p[1]/hMax-0.16)/0.69,0,1), a=Math.atan2(p[2]-c[2],p[0]-c[0]);
    const drop=lowForks ? 0.055+0.11*spec.architecture.weeping : dome?0.41:fan?0.33:0.24;
    const fall=hMax*drop*radial**1.9*upper**1.25*(0.95+0.11*Math.sin(3*a+az0));
    return [p[0],p[1]-fall,p[2]];
  }
  if (!tiered) for (const s of segments) {
    s.end=bend(s.end);
    if (s.parentId>=0) s.start=segments[s.parentId].end;
  }
  if (light && cohorts) {
    const result=competeForSky(light,seed,age,hMax,segments,leaves,cohorts,bearingFruit,(id,y)=>{
      const g=growingTips.get(id); if (!g) return;
      const {from,to,begin,finish}=g;
      let f=clamp((y-begin+1)/(finish-begin+1),0,1);
      if (to[1]>from[1]) f=Math.min(f,clamp((height[y]-from[1])/(to[1]-from[1]),0,1));
      return bend([lerp(from[0],to[0],f),lerp(from[1],to[1],f),lerp(from[2],to[2],f)]);
    });
    for (const s of result.fertile) finishFertile(s);
    return {segments:result.segments,leaves:result.leaves,canopyLight:result.stats};
  }
  for (const s of bearingFruit) finishFertile(s);
  return {segments,leaves};
}

/** Taper follows living downstream wood, with a separate leader floor. A dead basal
 * whorl no longer fattens the trunk or the visible fork that replaced it. */
export function crownRadii(segments: Segment[], h: number, targetDbh: number, seedling: number) {
  const load=new Float64Array(segments.length);
  for (let i=segments.length-1;i>=0;i--) {
    const s=segments[i]; if (s.deathYear!==null) continue;
    load[i]+=dist(s.start,s.end)*[1,0.9,0.42,0.19,0.07][s.order];
    if (s.parentId>=0) load[s.parentId]+=load[i];
  }
  const base=Math.max(seedling,targetDbh/2,Math.min(0.024,h*0.0025));
  for (const s of segments) {
    const p=segments[s.parentId], frac=Math.sqrt(load[s.id]/Math.max(1e-9,load[0]));
    const taper=s.order===0?(1-clamp(s.start[1]/h,0,1))**0.84:0;
    const floor=[0.0012,0.0026,0.0018,0.0010,0.00065][s.order];
    s.radiusStart=Math.min(p?.radiusStart??Infinity, Math.max(floor,base*taper,base*frac));
    s.radiusEnd=s.radiusStart*(s.order<2?0.86:0.60);
    if (p && p.order===s.order) p.radiusEnd=s.radiusStart;
  }
}

/** An annual cut can fall millimetres below a whorl. Keep its pipe-model radius
 * loss, but spread it over a physical tier of the leader, not that tiny internode. */
export function spreadWhorlTaper(segments: Segment[], tierGap: number): void {
  const stem = segments.filter(s => s.order === 0 && s.deathYear === null);
  if (stem.length < 2 || tierGap <= 0) return;
  const y = [stem[0].start[1], ...stem.map(s => s.end[1])];
  const radius = [stem[0].radiusStart, ...stem.map(s => s.radiusEnd)];
  const tip = stem.length;

  for (let i = 0; i < tip; i++) {
    const loss = stem[i].radiusStart - stem[i].radiusEnd;
    if (loss <= 0 || y[i + 1] - y[i] >= tierGap) continue;
    const mid = (y[i] + y[i + 1]) / 2;
    // Near the apex keep the transition centred on the whorl. Simply clipping
    // its upper half would push most of the load loss below living branches.
    const half = Math.min(tierGap / 2, mid - y[0], y[tip] - mid);
    if (2 * half <= y[i + 1] - y[i]) continue;
    const lo = mid - half, hi = mid + half;
    let j = i;
    while (j > 0 && y[j - 1] > lo) j--;
    for (; j < tip && y[j] < hi; j++) {
      if (y[j] <= lo) continue;
      const t = (y[j] - lo) / (hi - lo), eased = t * t * (3 - 2 * t);
      // Replace this one drop's original contribution at each affected node.
      // Both ends of the stem and every radius outside this interval stay put.
      radius[j] += loss * ((j > i ? 1 : 0) - eased);
    }
  }
  for (let i = 0; i < tip; i++) {
    stem[i].radiusStart = radius[i];
    stem[i].radiusEnd = radius[i + 1];
  }
  // A large lateral (occasionally an early flush) must still fit the adjusted
  // trunk at its insertion. Scale that limb as a unit to keep its own joins.
  const reduced = new Map<number, number>();
  for (const s of segments) {
    if (s.order === 0 || s.deathYear !== null) continue;
    const parent = segments[s.parentId];
    const scale = parent.order === 0 ? parent.radiusEnd / s.radiusStart : reduced.get(parent.id);
    if (scale !== undefined && scale < 1) {
      s.radiusStart *= scale; s.radiusEnd *= scale; reduced.set(s.id, scale);
    }
  }
}
