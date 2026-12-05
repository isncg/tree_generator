import { add, lerp, normalize, sub } from './math';
import { stream } from './rng';
import type { ReproductiveOrgan, Segment, SpeciesPack } from './types';

/** One terminal cluster per living fine shoot. Carry the existing fruit-bearing
 * subset forward; a larger spring display does not create autumn samaras. */
export function terminalFlowers(spec: SpeciesPack, seed: number, age: number, segments: Segment[],
  crop: ReproductiveOrgan[]): ReproductiveOrgan[] {
  const r = spec.reproductive, peak = r.peakBloom;
  if (!peak || age < r.maturityAgeYears) return crop;
  const parents = new Set(segments.filter(s => s.deathYear === null).map(s => s.parentId));
  const previous = new Map(crop.map(o => [o.segmentId, o]));
  const sites: { s: Segment; path: string; rank: number; sizeM: number }[] = [];
  for (const s of segments) {
    if (s.deathYear !== null || s.order < 3 || parents.has(s.id)) continue;
    const path = `${s.path}/terminal`, rng = stream(seed, path, s.birthYear, 'terminal-bloom');
    const rank = rng.nextFloat() / Math.max(0.1, s.lightAtBirth);
    if (!previous.has(s.id) && (s.birthYear >= age || rank >= peak.density)) continue;
    sites.push({ s, path, rank: previous.has(s.id) ? -1 : rank, sizeM: lerp(r.flowerSizeM.min, r.flowerSizeM.max, rng.nextFloat()) });
  }
  return sites.sort((a, b) => a.rank - b.rank || (a.path < b.path ? -1 : 1)).slice(0, peak.maxSites)
    .map(({ s, path, sizeM }, id) => {
      const old = previous.get(s.id), kind = old?.kind ?? 'flower';
      return { id, path, segmentId: s.id, kind, geometryId: r.geometry[kind], position: s.end,
        normal: normalize(add(normalize(sub(s.end, s.start)), [0, 0.5, 0])), sizeM: old?.sizeM ?? sizeM,
        birthYear: old?.birthYear ?? Math.max(r.maturityAgeYears, s.birthYear + 1), count: 1 };
    });
}
