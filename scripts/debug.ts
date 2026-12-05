import { generate } from '../src/core/growth';
import { SPECIES_IDS, SPECIES_PACKS } from '../src/species';

const seed = 20261204;
const ages = [10, 50, 100];

for (const id of SPECIES_IDS) {
  const spec = SPECIES_PACKS[id];
  console.log(`\n=== ${spec.commonNames.zh} (${id}) ===`);
  for (const age of new Set(ages.map(a => Math.min(a, spec.maxAgeYears)))) {
    const t0 = performance.now();
    const tree = generate(spec, seed, age);
    const ms = performance.now() - t0;
    const s = tree.stats;
    console.log(
      `age ${String(age).padStart(3)}  H ${s.heightM.toFixed(2).padStart(6)}m  DBH ${(s.dbhM * 100).toFixed(1).padStart(5)}cm  ` +
        `crown ${s.crownWidthM.toFixed(2).padStart(5)}m  seg ${String(s.segmentCount).padStart(5)}  ` +
        `leaf ${String(s.renderedLeafCount).padStart(5)}  organs ${String(tree.organs.length).padStart(3)}  ` +
        `${ms.toFixed(0).padStart(4)}ms  hash ${tree.hash}`,
    );
    if (tree.warnings.length) console.log(`      warnings: ${tree.warnings.join('; ')}`);
  }
}
