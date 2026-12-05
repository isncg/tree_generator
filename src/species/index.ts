import type { Season, SpeciesId, SpeciesPack } from '../core/types';
import ginkgo from '../../species/ginkgo-biloba.json';
import metasequoia from '../../species/metasequoia-glyptostroboides.json';
import camphor from '../../species/cinnamomum-camphora.json';
import salix from '../../species/salix-babylonica.json';
import betula from '../../species/betula-platyphylla.json';

const RAW: Record<SpeciesId, unknown> = {
  'ginkgo-biloba': ginkgo,
  'metasequoia-glyptostroboides': metasequoia,
  'cinnamomum-camphora': camphor,
  'salix-babylonica': salix,
  'betula-platyphylla': betula,
};

export const SPECIES_PACKS = RAW as Record<SpeciesId, SpeciesPack>;

export const SPECIES_IDS: SpeciesId[] = [
  'ginkgo-biloba',
  'metasequoia-glyptostroboides',
  'cinnamomum-camphora',
  'salix-babylonica',
  'betula-platyphylla',
];

export function getSpecies(id: string): SpeciesPack {
  const spec = SPECIES_PACKS[id as SpeciesId];
  if (!spec) throw new Error(`UNKNOWN_SPECIES: ${id}`);
  return spec;
}

export function crownRatioAtAge(spec: SpeciesPack, age: number): number {
  const points = spec.morphology.crownShapeByAge;
  if (age <= points[0].ageYears) return points[0].widthToHeight;
  for (let i = 1; i < points.length; i++) {
    if (age <= points[i].ageYears) {
      const a = points[i - 1];
      const b = points[i];
      const t = (age - a.ageYears) / Math.max(1e-6, b.ageYears - a.ageYears);
      return a.widthToHeight + (b.widthToHeight - a.widthToHeight) * t;
    }
  }
  return points[points.length - 1].widthToHeight;
}

export function seasonMonths(season: Season): number[] {
  return season === 'spring' ? [3, 4, 5] : season === 'summer' ? [6, 7, 8] : season === 'autumn' ? [9, 10, 11] : [12, 1, 2];
}

export function seasonLeafColor(spec: SpeciesPack, season: Season): string {
  if (season === 'spring') return spec.leaves.colorSpring;
  if (season === 'autumn' && spec.leaves.colorAutumn) return spec.leaves.colorAutumn;
  return spec.leaves.colorSummer;
}

export function leavesVisible(spec: SpeciesPack, season: Season): boolean {
  if (spec.phenology.evergreen) return true;
  return season !== 'winter';
}

/** Which reproductive geometry (if any) is visible in this season. */
export function organPhase(spec: SpeciesPack, season: Season): 'flower' | 'fruit' | null {
  const months = seasonMonths(season);
  const flowering = months.some((m) => spec.reproductive.floweringMonths.includes(m));
  const fruiting = months.some((m) => spec.reproductive.fruitingMonths.includes(m));
  if (fruiting) return 'fruit';
  if (flowering) return 'flower';
  return null;
}
