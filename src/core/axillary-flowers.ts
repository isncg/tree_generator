import { add, clamp, dot, len, lerp, mul, normalize, perpendicular, sub } from './math';
import { fnv1a32, stream } from './rng';
import type { LeafAssembly, ReproductiveOrgan, Segment, SpeciesPack, TreeModel } from './types';

type Blade = Extract<LeafAssembly, { kind: 'single' }>;
type Axil = { key: string; rank: number; leaf: Blade };

function sample(seed: number, key: string): number {
  let bits = fnv1a32(key) ^ seed;
  bits = Math.imul(bits ^ (bits >>> 16), 0x21f0aaad);
  bits = Math.imul(bits ^ (bits >>> 15), 0x735a2d97);
  return ((bits ^ (bits >>> 15)) >>> 0) / 0x100000000;
}
const ranked = (a: { rank: number; key: string }, b: { rank: number; key: string }) =>
  a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** Use actual leaf axils (also visible as bare nodes before leaf-out), not arbitrary
 * points on a twig. A fixed site can flower without setting fruit. Sample across the
 * whole live crown, so the organ limit never clips the last-visited limb or tier. */
export function axillaryFlowers(spec: SpeciesPack, seed: number, age: number, sex: TreeModel['sex'],
  segments: Segment[], leaves: LeafAssembly[], limit: number): ReproductiveOrgan[] {
  const r = spec.reproductive;
  const fruitSet = r.axilFruitSet;
  if (age < r.maturityAgeYears || fruitSet === undefined || !limit) return [];
  const crop: Axil[] = [], bloom: Axil[] = [];
  const shootRank = new Map<number, number>();
  let previous: Blade | undefined;
  for (const leaf of leaves) {
    if (leaf.kind !== 'single') continue;
    const s = segments[leaf.segmentId];
    if (s.deathYear !== null || s.order < 2 || s.birthYear >= age) continue;
    // On an opposite pair the second blade has its own axil on the other side.
    const side = previous?.t === leaf.t && previous.segmentId === s.id ? 1 : 0;
    previous = leaf;
    const key = `${s.path}/ax${Math.round(leaf.t * 1048576)}:${side}`;
    const rank = sample(seed, key) / Math.max(0.1, s.lightAtBirth);
    if (rank < r.cropDensity * 0.27) crop.push({ key, rank, leaf });
    if (r.peakBloom && rank < r.peakBloom.density) {
      // A flowering shoot carries runs of occupied nodes, interspersed with quieter shoots.
      let twig = shootRank.get(s.id);
      if (twig === undefined) { twig = sample(seed, `${s.path}/flush`); shootRank.set(s.id, twig); }
      bloom.push({ key, rank: 0.64 * twig + 0.36 * rank, leaf });
    }
  }
  const chosen = crop.sort(ranked).slice(0, limit), cropSites = chosen.length;
  if (r.peakBloom) {
    const occupied = new Set(chosen.map(site => site.key));
    for (const site of bloom.sort(ranked)) {
      if (chosen.length >= r.peakBloom.maxSites) break;
      if (!occupied.has(site.key)) { chosen.push(site); occupied.add(site.key); }
    }
  }
  return chosen.map(({ key, leaf }, id) => {
    const s = segments[leaf.segmentId], axis = sub(s.end, s.start), dir = normalize(axis);
    const rng = stream(seed, key, s.birthYear, 'axil-stage');
    const kind = id < cropSites && sex !== 'male' && rng.chance(fruitSet) ? 'fruit' : 'flower';
    const range = kind === 'flower' ? r.flowerSizeM : r.fruitSizeM;
    const lateral = sub(leaf.rotation, mul(dir, dot(leaf.rotation, dir)));
    const outward = len(lateral) > 1e-6 ? normalize(lateral) : perpendicular(dir);
    const normal = normalize(add(outward, mul(dir, 0.24)));
    // Start inside the bark surface, so a millimetre-scale corolla clears wood but
    // its stalk stays attached. The axial projection is exactly the leaf node t.
    const radius = lerp(s.radiusStart, s.radiusEnd, clamp(leaf.t, 0, 1));
    const position = add(add(s.start, mul(axis, leaf.t)), mul(outward, 0.72 * radius));
    return { id, path: key, segmentId: s.id, kind, geometryId: r.geometry[kind], position, normal,
      sizeM: lerp(range.min, range.max, rng.nextFloat()), birthYear: Math.max(r.maturityAgeYears, s.birthYear + 1), count: 1 };
  });
}
