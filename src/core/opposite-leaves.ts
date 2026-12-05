import { add, cross, mul, normalize, perpendicular, rotateAxis, sub } from './math';
import type { Pcg32 } from './rng';
import type { LeafAssembly, LeafParams, Segment, Vec3 } from './types';

/** One node carries two opposite blades; the next node turns roughly a quarter turn. */
export function oppositeLeaves(segment: Segment, azimuth: number, count: number, rng: Pcg32,
  makeLeaf: (light: number, rng: Pcg32) => LeafParams,
): Extract<LeafAssembly, { kind: 'single' }>[] {
  const sites: Extract<LeafAssembly, { kind: 'single' }>[] = [];
  const axis = normalize(sub(segment.end, segment.start));
  const ref = perpendicular(axis), binormal = cross(axis, ref);
  const first = add(mul(ref, Math.cos(azimuth)), mul(binormal, Math.sin(azimuth)));
  const nodes = Math.max(1, Math.round(count / 2));
  for (let i = 0; i < nodes; i++) {
    const t = (i + 0.17 + 0.66 * rng.nextFloat()) / nodes;
    const radial = rotateAxis(first, axis, i * Math.PI / 2 + 0.13 * rng.signed());
    const lift: Vec3 = [0, 0.15 + 0.18 * rng.signed(), 0];
    const tilt = add(mul(axis, 0.20), lift);
    for (const sign of [1, -1]) sites.push({ kind: 'single', segmentId: segment.id, t,
      rotation: normalize(add(mul(radial, sign), tilt)), leaf: makeLeaf(segment.lightAtBirth, rng) });
  }
  return sites;
}
