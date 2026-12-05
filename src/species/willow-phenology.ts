import { add, clamp, dot, lerp, mul, normalize, perpendicular, rotateAxis, sub } from '../core/math';
import { fnv1a32 } from '../core/rng';
import type { Season, SpeciesPack, TreeModel, Vec3 } from '../core/types';
import { seasonMonths } from './index';

export type WillowStage = 'male-flower' | 'female-flower' | 'young-fruit' | 'ripe-fruit';
export const isWillowFlower = (stage: WillowStage) => stage === 'male-flower' || stage === 'female-flower';

export interface WillowSite {
  key: string;
  segmentId: number;
  stage: WillowStage;
  early: boolean;
  anchor: Vec3;  // The model's original attachment on the centreline of a live twig.
  twigAxis: Vec3;
  axis: Vec3;    // A lateral catkin, not a cylinder buried along the twig.
  stalkM: number;
  lengthM: number;
  capsuleM: number;
}

/** A female model record marks a potential fruiting site, not a fruit visible all year.
 * This view neither changes the records nor consumes randomness from the growth model. */
export function willowSitesForSeason(model: TreeModel, spec: SpeciesPack, season: Season, requestedMonth?: number): WillowSite[] | undefined {
  if (spec.id !== 'salix-babylonica') return undefined;
  const months = seasonMonths(season);
  const month = requestedMonth !== undefined && months.includes(requestedMonth) ? requestedMonth : months[1];
  const r = spec.reproductive;
  const flowering = r.floweringMonths.includes(month), fruiting = r.fruitingMonths.includes(month);
  const male = model.sex === 'male';
  const sites: WillowSite[] = [];
  if (model.age < r.maturityAgeYears || (male ? !flowering : model.sex !== 'female' || !(flowering || fruiting))) return sites;

  const seen = new Set<string>();
  for (const organ of model.organs) {
    const twig = model.segments[organ.segmentId];
    if (!twig || twig.deathYear !== null || organ.birthYear > model.age) continue;
    const wood = sub(twig.end, twig.start), squared = dot(wood, wood);
    if (squared < 1e-12) continue;
    const t = clamp(dot(sub(organ.position, twig.start), wood) / squared, 0, 1);
    // organ.path ends in a global ordinal. A branch path + local insertion fraction
    // survives reordering, growth elsewhere in the crown and changes of world origin.
    const key = `${twig.path}@${Math.round(t * 1e6)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const h = fnv1a32(`${model.seed}:${key}`), timing = (h & 0xffff) / 65536;
    const early = timing < 0.48;
    let stage: WillowStage;
    if (male) stage = 'male-flower';
    else if (!fruiting || (flowering && !early)) stage = 'female-flower';
    else stage = !flowering && timing < 0.76 ? 'ripe-fruit' : 'young-fruit';
    const twigAxis = normalize(wood);
    const side = rotateAxis(perpendicular(twigAxis), twigAxis, (h >>> 16) / 65536 * 2 * Math.PI);
    const axis = normalize(add(side, mul(twigAxis, -0.32)));
    const range = male ? r.flowerSizeM : r.fruitSizeM;
    const u = clamp((organ.sizeM - range.min) / Math.max(1e-9, range.max - range.min), 0, 1);
    // Catkin length is not the size of one capsule (3–4 mm). The male spike is
    // typically shorter and stouter; a few female spikes reach the pack's 6 cm limit.
    const length = male ? lerp(r.flowerSizeM.min, 0.030, u ** 2) : lerp(0.020, r.flowerSizeM.max, u ** 2.5);
    const stalkM = lerp(twig.radiusStart, twig.radiusEnd, t) * 1.55 + 0.0025;
    sites.push({ key, segmentId: twig.id, stage, early, anchor: organ.position, twigAxis, axis, stalkM,
      lengthM: isWillowFlower(stage) ? length : Math.min(0.060, length * 1.10),
      capsuleM: male ? 0 : organ.sizeM });
  }
  return sites;
}
