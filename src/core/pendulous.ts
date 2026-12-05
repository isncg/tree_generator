import { clamp, dist, lerp } from './math';
import { stream } from './rng';
import type { LeafAssembly, LeafParams, PendulousCrown, Segment, SpeciesPack, Vec3 } from './types';

type Point = (t: number) => Vec3;
const TAU = 2 * Math.PI;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const offset = (p: Vec3, az: number, length: number, dy: number): Vec3 =>
  [p[0] + Math.cos(az) * length, p[1] + dy, p[2] + Math.sin(az) * length];

/** A connected scaffold, forked sprays, and flexible terminal whips. Bud paths and
 * fork points depend on the year of formation, never on the final viewing age. */
export function growPendulous(
  spec: SpeciesPack, habit: PendulousCrown, seed: number, age: number, heightAt: (year: number) => number,
  leafParams: (light: number, rng: ReturnType<typeof stream>) => LeafParams,
  onFertileShoot: (seg: Segment) => void,
): { segments: Segment[]; leaves: LeafAssembly[] } {
  const segments: Segment[] = [], leaves: LeafAssembly[] = [];
  const rngFor = (path: string, purpose: string) => stream(seed, path, 0, purpose);
  const treeRng = rngFor('0', 'habit');
  const phase = TAU * treeRng.nextFloat();
  const forkY = (spec.architecture.firstBranchHeightM ?? 2.4) * (1 + 0.14 * treeRng.signed());
  const spread = spec.growth.wMaxM / 2 * (0.99 + 0.06 * treeRng.signed());
  const hMax = spec.growth.hMaxM;
  const count = habit.scaffoldCount;
  function append(parent: Segment | undefined, order: number, path: string, birth: number, end: Vec3): Segment {
    const seg: Segment = { id: segments.length, parentId: parent?.id ?? -1, path, order,
      kind: order === 0 ? 'trunk' : order < 3 ? 'branch' : 'twig', start: parent?.end ?? [0, 0, 0], end,
      radiusStart: 0, radiusEnd: 0, birthYear: birth, deathYear: null, lightAtBirth: 0.65 + 0.3 * end[1] / hMax };
    segments.push(seg);
    return seg;
  }

  // Each point on a woody axis is reached once, then remains in place. Only the
  // current tip elongates; child axes bud from completed nodes, not moving tips.
  function growAxis(parent: Segment, path: string, order: number, startYear: number, years: number,
    steps: number, curve: Point, onNode: (s: Segment, i: number, t: number, complete: boolean, nodeYear: number) => void) {
    const progress = clamp((age - startYear + 1) / years, 0, 1);
    for (let i = 1; i <= steps && (i - 1) / steps < progress - 1e-8; i++) {
      const t = Math.min(i / steps, progress);
      parent = append(parent, order, `${path}:${i}`, startYear + Math.floor((i - 1) * years / steps), curve(t));
      const nodeYear = startYear + Math.ceil(i * years / steps) - 1;
      onNode(parent, i, t, t >= i / steps - 1e-8, nodeYear);
    }
  }

  function dress(seg: Segment, phase: number) {
    const rng = rngFor(seg.path, 'leaves');
    const length = dist(seg.start, seg.end);
    const n = Math.max(1, Math.round(length * spec.leaves.densityPerMeter * 0.45));
    for (let i = 0; i < n; i++) {
      const az = phase + i*(spec.leaves.phyllotaxisDeg*Math.PI/180) + 0.35*rng.signed();
      const slope = 0.60 + 1.5*rng.nextFloat();
      leaves.push({ kind: 'single', segmentId: seg.id, t: (i + 0.2 + 0.6 * rng.nextFloat()) / n,
        rotation: [Math.cos(az), -slope, Math.sin(az)], leaf: leafParams(seg.lightAtBirth, rng) });
    }
  }

  function whip(anchor: Segment, path: string, az: number, size: number, drop: number) {
    const rng = rngFor(path, 'gravity');
    const reach = Math.min(drop * (0.2 + 0.24 * rng.nextFloat()), size * (0.65 + 1.05 * rng.nextFloat()));
    // A few vigorous outer shoots nearly reach the ground; most end higher.
    if (rng.chance(0.13)) drop *= 1.22 + 0.22*rng.nextFloat();
    // Clip the *length*, not each vertex: no mat of horizontal segments at ground level.
    drop = Math.min(drop, Math.max(0.06, anchor.end[1] - size * (0.22 + 0.55 * rng.nextFloat())));
    const flex = 0.24 * rng.signed(), leafAz = TAU * rng.nextFloat();
    const steps = Math.max(2, Math.ceil(drop / 1.25));
    let prev = anchor;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const p = offset(anchor.end, az + flex * t, reach * (1 - (1 - t) ** 2.6),
        -drop * t ** 1.48 + 0.45 * size * Math.sin(Math.PI * t));
      prev = append(prev, 4, `${path}:${i}`, anchor.birthYear, p);
      dress(prev, leafAz + 0.43 * t);
      onFertileShoot(prev);
    }
  }

  function fan(anchor: Segment, path: string, az: number, size: number, openness: number, nodeYear: number) {
    const rng = rngFor(path, 'spray');
    const reach = size * (0.55 + 0.85 * rng.nextFloat());
    const hook = size * (0.35 + 0.95 * rng.nextFloat());
    const sag = size * (0.1 + 0.85 * rng.nextFloat());
    const ceiling = Math.max(0, heightAt(nodeYear) - anchor.end[1]);
    const groupDrop = lerp(habit.shootDropM.min, habit.shootDropM.max,
      clamp(0.43 * openness + 0.65 * rng.nextFloat(), 0, 1)) * size;
    const turn = 0.26 * rng.signed(), leafAz = TAU * rng.nextFloat();
    let prev = anchor;
    for (let j = 1; j <= 3; j++) {
      const t = j / 3;
      const lift = Math.min(ceiling, hook * Math.sin(Math.PI * t)) - sag * t ** 1.6;
      prev = append(prev, 3, `${path}:${j}`, nodeYear, offset(anchor.end, az + turn*t, reach*t, lift));
      dress(prev, leafAz);
      if (j === 1 && !rng.chance(0.32)) continue;
      const angle = az + (j % 2 ? -1 : 1) * (0.35 + rng.nextFloat());
      whip(prev, `${path}/w${j}`, angle, size, groupDrop * (0.55 + 0.51*t + 0.22*rng.signed()));
    }
  }

  function bough(anchor: Segment, path: string, az: number, radial: number, rise: number, outer: number, start: number) {
    const rng = rngFor(path, 'fork');
    const turn = rng.signed() * 0.40;
    const sag = rise * (0.12 + 0.38 * outer) * rng.nextFloat();
    const years = 4 + rng.int(4);
    const curve: Point = t => offset(anchor.end, az + turn*t, radial*t,
      Math.min(heightAt(start + Math.ceil(years*t) - 1) - anchor.end[1], rise * (1 - (1-t)**1.8) - sag*t**2));
    growAxis(anchor, path, 2, start, years, 5, curve, (node, i, t, complete, nodeYear) => {
      if (!complete || i === 1) return;
      const r = rngFor(node.path, 'fan');
      const size = clamp(heightAt(nodeYear) / hMax, 0.14, 1);
      const direction = az + (i % 2 ? -1 : 1) * (0.35 + 0.95*r.nextFloat());
      fan(node, `${node.path}/f`, direction, size, outer * (0.5 + 0.5*t), nodeYear);
      if (i === 5 && r.chance(0.67)) fan(node, `${node.path}/g`, 2*az-direction, size, outer, nodeYear);
    });
  }

  function scaffold(anchor: Segment, index: number, start: number) {
    const path = `${anchor.path}/L`;
    const rng = rngFor(path, 'scaffold');
    const az = phase + index * GOLDEN_ANGLE + 0.18 * rng.signed();
    const outer = 1 - (index / (count - 1)) ** 1.65;
    const radial = spread * (0.23 + 0.43 * outer) * (1 + 0.11*rng.signed());
    const topY = hMax * (0.94 - 0.23*outer + 0.038*rng.signed());
    const rise = topY - anchor.end[1];
    const bend = rng.signed() * 0.35;
    const years = 17 + rng.int(7);
    const curve: Point = t => offset(anchor.end, az + bend*Math.sin(t*Math.PI*0.8), radial*t**1.16,
      Math.min(heightAt(start + Math.ceil(years*t) - 1) - anchor.end[1], rise * (1 - (1-t)**1.7)));
    growAxis(anchor, path, 1, start, years, 8, curve, (node, i, t, complete, nodeYear) => {
      if (!complete) return;
      // Before the long boughs develop, short leafy laterals dress the first
      // nodes. Their tips never become metre-long ropes on the mature trunk.
      if (i <= 2) {
        fan(node, `${node.path}/juvenile`, az + (i === 1 ? -0.7 : 0.55),
          clamp(heightAt(nodeYear)/hMax, 0.14, 0.75), 0.25, nodeYear);
      }
      if (i < 2) return;
      const r = rngFor(node.path, 'fork');
      const side = i % 2 ? -1 : 1;
      const reach = spread * (0.17 + 0.17*outer) * (1.13 - 0.30*t) * (0.74 + 0.45*r.nextFloat());
      const lift = hMax * (0.12 + 0.12*(1-t)) * (0.7 + 0.5*r.nextFloat());
      bough(node, `${node.path}/b`, az + side * (0.48 + 0.65*r.nextFloat()), reach, lift, outer, nodeYear + 1);
    });
  }

  // A bent, diminishing leader rather than a post up the middle of the crown.
  const lean = phase + 1.45, sway = treeRng.signed();
  function trunkAt(y: number): Vec3 {
    const t = y/hMax;
    return offset([0,0,0], lean + 0.46*Math.sin(t*5 + sway), y*(0.10 + 0.095*Math.sin(t*4)), y);
  }
  const forks = Array.from({length: count}, (_, i) => forkY + (hMax*0.69 - forkY) * (i/(count-1))**1.55);
  const leaderTop = hMax * 0.95;
  let trunk: Segment | undefined, next = 0;
  for (let y = 1; y <= Math.ceil(age); y++) {
    const h = heightAt(y);
    // Once the crown closes, a lateral fork carries the apex. Stop the original
    // axis rather than leaving years of naked, near-zero length leader above it.
    if (trunk && trunk.end[1] >= leaderTop - 1e-6) break;
    const trunkH = Math.min(h, leaderTop);
    while (next < count && forks[next] <= h) {
      trunk = append(trunk, 0, `0/F${next}`, y, trunkAt(forks[next]));
      scaffold(trunk, next++, y + 1);
    }
    if (trunk && trunkH - trunk.end[1] < 1e-6) continue;
    trunk = append(trunk, 0, `0@${y}`, y, trunkAt(trunkH));
    // Only a few leader buds become boughs. More central shoots would obscure
    // the open forks while contributing almost nothing to the silhouette.
    const prevH = heightAt(y-1);
    if (age >= y && ((y % 3 === 0 && h > hMax*0.47 && h-prevH > 0.038) || h >= leaderTop)) {
      const r = rngFor(trunk.path, 'leader');
      const az = phase + y*GOLDEN_ANGLE;
      if (h >= leaderTop) {
        const tip = trunk;
        growAxis(tip, `${tip.path}/crown`, 1, y+1, spec.maxAgeYears-y, 5,
          t => offset(tip.end, az+0.45*t, spread*0.09*t, heightAt(y+t*(spec.maxAgeYears-y))-tip.end[1]),
          (node, i, _t, complete, nodeYear) => {
            if (complete) fan(node, `${node.path}/f`, az+i*GOLDEN_ANGLE, 0.52, 0.2, nodeYear);
          });
      } else {
        bough(trunk, `${trunk.path}/b`, az, spread*(0.13 + 0.27*(1-h/hMax))*(0.85+0.4*r.nextFloat()),
          hMax * (0.10 + 0.045*r.nextFloat()), 0.3, y+1);
      }
    }
  }
  // A sapling carries leaves on its soft leader before the first forks harden.
  if (age < 16) for (const s of segments) {
    if (s.order < 3 && s.birthYear >= Math.ceil(age)-2) dress(s, phase + s.id*GOLDEN_ANGLE);
  }
  return { segments, leaves };
}

/** Radius follows the wood supported *at the fork*. Telescoping down the graph
 * avoids equally thick curtain wires and preserves taper even on leafless limbs. */
export function pendulousRadii(segments: Segment[], age: number, targetDbh: number, seedlingRadius: number) {
  const load = new Float64Array(segments.length);
  for (let i = segments.length - 1; i >= 0; i--) {
    const s = segments[i];
    load[i] += dist(s.start, s.end) * [1, 1, 0.45, 0.15, 0.06][s.order];
    if (s.parentId >= 0) load[s.parentId] += load[i];
  }
  const base = Math.max(seedlingRadius, targetDbh/2, 0.004 * Math.min(6, age));
  for (const s of segments) {
    const r = base * Math.sqrt(load[s.id] / load[0]);
    const floor = [0.0022, 0.008, 0.0045, 0.0028, 0.0014][s.order];
    s.radiusStart = Math.max(floor, r);
    s.radiusEnd = Math.max(floor*0.62, s.radiusStart*(s.order >= 3 ? 0.68 : 0.87));
  }
  // Give adjacent rings on a continuing axis the same radius.
  for (const s of segments) {
    const p = segments[s.parentId];
    if (p?.order === s.order) p.radiusEnd = s.radiusStart;
  }
  for (const s of segments) if (s.order === 0) {
    s.radiusStart *= 1 + 0.30 * Math.max(0, 1 - s.start[1]);
    s.radiusEnd *= 1 + 0.30 * Math.max(0, 1 - s.end[1]);
  }
}
