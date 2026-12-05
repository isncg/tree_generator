import type { Season, SpeciesId, SpeciesPack } from '../core/types';
import { catalog } from './catalog';

export const SPECIES_PACKS = catalog as Record<SpeciesId, SpeciesPack>;
export const SPECIES_IDS = Object.keys(catalog) as SpeciesId[];

export function getSpecies(id: string): SpeciesPack {
  if (!Object.hasOwn(SPECIES_PACKS, id)) throw new Error(`UNKNOWN_SPECIES: ${id}`);
  return SPECIES_PACKS[id as SpeciesId];
}

export { crownRatioAtAge } from '../core/layered-crown';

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
  // For a precocious bloomer the spring button depicts anthesis, not the later leafy flush.
  if (season === 'spring' && spec.phenology.flowerBeforeLeafOut) return false;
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
