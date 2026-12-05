import type { Season, SpeciesPack, TreeModel } from '../core/types';
import { streamSeed } from '../core/rng';
import { organPhase } from '../species';
import type { GardenSite } from './garden-detail';
import { gardenOrganBatch, gardenOrganCost } from './garden-organs';

export const CROWN_FACE_TARGET = 59000;

/** Plan only this season's actual organs, after drawing wood and before sampling
 * leaves. Keep leaf-on crowns leafy; bare spring peaches can use more of the mesh. */
export function planPeakBloom(model: TreeModel, spec: SpeciesPack, season: Season, woodTriangles: number) {
  const r = spec.reproductive, phase = organPhase(spec, season);
  if (!phase) return { triangles: 0, draw: (_start: number) => ({ sites: [] as GardenSite[], geometry: undefined }) };
  const isFlower = phase === 'flower', id = r.geometry[phase];
  const full = gardenOrganCost(id)!, simple = gardenOrganCost(id, true)!;
  const available = Math.max(0, CROWN_FACE_TARGET - woodTriangles);
  const eligible = model.organs.filter(o => model.segments[o.segmentId].deathYear === null && (isFlower || (model.sex !== 'male' && o.kind === 'fruit')));
  // Hash order, not tree traversal or camera bearing, distributes any sampling over the crown.
  const ranked = eligible.map(o => ({ o, rank: streamSeed(model.seed, o.path, 0, 'bloom-lod') })).sort((a,b) =>
    Number(b.o.kind==='fruit')-Number(a.o.kind==='fruit') || a.rank-b.rank || a.o.id-b.o.id);
  const flowerShare = spec.phenology.evergreen ? 0.45 : spec.phenology.flowerBeforeLeafOut ? 1 : 0.30;
  const budget = isFlower ? Math.floor(available * flowerShare) : available;
  // Reserve some fully modelled clusters around the crown even when flowers fill
  // the allowance. Protect the bloom stage of any later fruit before sampling extras.
  const guaranteed = Math.min(24, eligible.length, Math.max(1, Math.floor(budget/(4*full))));
  const kept = ranked.slice(0, Math.max(0, Math.floor((budget-guaranteed*(full-simple))/simple)));
  kept.sort((a,b) => a.rank-b.rank || a.o.id-b.o.id);
  const dense = isFlower && full > simple && kept.length > 96;
  const fine = full === simple ? kept.length : Math.min(dense ? 96 : kept.length, Math.floor((budget-kept.length*simple)/(full-simple)));
  const triangles = kept.length*simple + fine*(full-simple);
  return { triangles, draw(start: number) {
    const sites: GardenSite[] = [];
    if (!kept.length) return { sites, geometry: undefined };
    const batch = gardenOrganBatch(id, isFlower ? r.flowerColor : r.fruitColor, triangles);
    for (let i = 0; i < kept.length; i++) {
      const {o} = kept[i], compact = i >= fine, triangleCount = compact ? simple : full;
      const size = isFlower && o.kind === 'fruit' ? (r.flowerSizeM.min+r.flowerSizeM.max)/2 : o.sizeM;
      batch.append(o.position, o.normal, size, compact);
      sites.push({ key: o.path, kind: phase, geometryId: id, anchor: o.position, normal: o.normal,
        firstTriangle: start, triangleCount, detailed: !compact });
      start += triangleCount;
    }
    return { sites, geometry: batch.finish() };
  } };
}
