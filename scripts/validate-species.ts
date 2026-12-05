import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import type { SpeciesPack } from '../src/core/types';

const root = process.cwd();
const schema = JSON.parse(fs.readFileSync(path.join(root, 'schema/species.schema.json'), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema);

const dir = path.join(root, 'species');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
let failed = false;

for (const file of files) {
  const full = path.join(dir, file);
  const pack = JSON.parse(fs.readFileSync(full, 'utf8')) as SpeciesPack;
  const ok = validate(pack);
  const errors: string[] = [];
  if (file !== `${pack.id}.json`) errors.push('file name must match the species id');
  if (!ok) {
    for (const e of validate.errors ?? []) {
      errors.push(`${e.instancePath || '/'} ${e.message ?? 'invalid'}`);
    }
  }
  errors.push(...semanticErrors(pack));
  if (errors.length) {
    failed = true;
    console.error(`FAIL ${file}`);
    for (const e of errors) console.error(`  - ${e}`);
  } else {
    console.log(`OK   ${file} (${pack.id}, ${pack.commonNames.zh})`);
  }
}

if (!files.length) {
  console.error('no species packs found');
  process.exit(1);
}

console.log(`\n${files.length} pack(s) checked.`);
if (failed) process.exit(1);

function semanticErrors(p: SpeciesPack): string[] {
  const e: string[] = [];
  const range = (name: string, r: { min: number; max: number }) => {
    if (!(r.min > 0 && r.max > 0 && r.min <= r.max)) e.push(`${name}: invalid range`);
  };
  range('leaves.bladeLengthM', p.leaves.bladeLengthM);
  range('leaves.bladeWidthM', p.leaves.bladeWidthM);
  range('leaves.petioleM', p.leaves.petioleM);
  range('reproductive.flowerSizeM', p.reproductive.flowerSizeM);
  range('reproductive.fruitSizeM', p.reproductive.fruitSizeM);
  if (p.architecture.pendulousCrown) {
    if (p.architecture.crownHabit) e.push('crownHabit and pendulousCrown are mutually exclusive');
    range('pendulousCrown.shootDropM', p.architecture.pendulousCrown.shootDropM);
    if (p.architecture.maxOrder < 4 || p.shoots.leafAssembly !== 'single') {
      e.push('pendulousCrown needs four branch orders and single leaves');
    }
  }

  const habit = p.architecture.crownHabit;
  if (p.reproductive.peakBloom && (!habit || p.shoots.leafAssembly !== 'single' ||
      !(p.reproductive.placement === 'branch-tip' || (p.reproductive.placement === 'axillary' && p.reproductive.axilFruitSet !== undefined)) ||
      !['peach-blossom', 'osmanthus-flower', 'maple-flower', 'maple-corymb'].includes(p.reproductive.geometry.flower))) {
    e.push('peakBloom needs supported broadleaf flowers on leaf axils or shoot tips');
  }
  if (p.architecture.lowForkedCrown && (p.architecture.trunk !== 'sympodial' || (habit !== 'spreading-dome' && habit !== 'light-framework'))) {
    e.push('lowForkedCrown needs a sympodial broadleaf framework');
  }
  if (p.reproductive.axilFruitSet !== undefined && (!habit || p.reproductive.placement !== 'axillary' || p.shoots.leafAssembly !== 'single')) {
    e.push('axilFruitSet needs a crown with single leaves and axillary flowers');
  }
  if (p.architecture.canopyLight && habit !== 'spreading-dome') {
    e.push('canopyLight currently requires the spreading-dome habit');
  }
  if (habit) {
    const assembly = habit === 'ascending-spurs' || habit === 'tiered-rosettes' ? 'fascicle' : habit === 'tiered-sprays' ? 'spray' : 'single';
    if (p.shoots.leafAssembly !== assembly) e.push(`${habit} needs ${assembly} leaves`);
    if (p.architecture.maxOrder < (habit === 'tiered-sprays' || habit === 'tiered-rosettes' ? 3 : 4)) e.push(`${habit} needs more branch orders`);
  }
  for (let i = 1; i < p.morphology.crownShapeByAge.length; i++) {
    if (p.morphology.crownShapeByAge[i].ageYears <= p.morphology.crownShapeByAge[i - 1].ageYears) {
      e.push('crownShapeByAge: ages not strictly ascending');
    }
  }
  if (p.growth.hMaxM > p.morphology.maxHeightM) e.push('growth.hMaxM > morphology.maxHeightM');
  if (p.growth.dMaxM > p.morphology.maxDbhM) e.push('growth.dMaxM > morphology.maxDbhM');
  if (p.architecture.branchAngleByOrderDeg.length > p.architecture.maxOrder) {
    e.push('branchAngleByOrderDeg longer than maxOrder');
  }
  if (p.shoots.internodeByOrderM.length > p.architecture.maxOrder + 1) {
    e.push('internodeByOrderM longer than maxOrder + 1');
  }
  const mature = p.morphology.crownShapeByAge[p.morphology.crownShapeByAge.length - 1].widthToHeight;
  const ratio = p.growth.wMaxM / p.growth.hMaxM;
  if (Math.abs(ratio - mature) > 0.15) e.push(`wMax/hMax ${ratio.toFixed(2)} inconsistent with mature W/H ${mature.toFixed(2)}`);
  if (p.phenology.evergreen && p.phenology.leafFallMonth !== null) e.push('evergreen species must have leafFallMonth=null');
  if (p.phenology.flowerBeforeLeafOut && (p.phenology.evergreen || !p.reproductive.floweringMonths.some(m => m >= 3 && m <= 5))) {
    e.push('flowerBeforeLeafOut needs a spring-flowering deciduous species');
  }
  if (!p.phenology.evergreen && p.phenology.leafFallMonth === null) e.push('deciduous species should have leafFallMonth');
  if (p.reproductive.maturityAgeYears > p.maxAgeYears) e.push('maturityAgeYears > maxAgeYears');
  if (p.reproductive.independentConeSites && !(p.reproductive.breedingSystem === 'monoecious' && p.reproductive.flowerType === 'cone' && p.reproductive.fruitType === 'cone')) {
    e.push('independentConeSites needs monoecious pollen/seed cones');
  }
  for (const key of ['floweringMonths', 'fruitingMonths'] as const) {
    const months = p.reproductive[key];
    for (let i = 0; i < months.length; i++) {
      if (months[i] < 1 || months[i] > 12) e.push(`${key} out of 1..12`);
      if (i > 0 && months[i] <= months[i - 1]) e.push(`${key} not strictly ascending`);
    }
  }
  if (p.shoots.dimorphic && p.shoots.leafAssembly !== 'fascicle') e.push('dimorphic species should use fascicle leaves');
  if (!p.calibration.sourceIds.length) e.push('calibration.sourceIds empty');
  if (p.architecture.firstBranchHeightM !== undefined) {
    if (!(p.architecture.firstBranchHeightM > 0)) e.push('firstBranchHeightM must be >0');
    if (p.architecture.firstBranchHeightM >= p.growth.hMaxM) e.push('firstBranchHeightM >= hMax');
  }
  if (p.architecture.branchTierGapM !== undefined && !(p.architecture.branchTierGapM > 0)) {
    e.push('branchTierGapM must be >0');
  }
  const basePoints = p.architecture.crownBaseRatioByAge;
  if (basePoints) {
    for (let i = 0; i < basePoints.length; i++) {
      if (basePoints[i].ratio < 0 || basePoints[i].ratio > 0.95) e.push('crownBaseRatio out of 0..0.95');
      if (i > 0 && basePoints[i].ageYears <= basePoints[i - 1].ageYears) e.push('crownBaseRatio ages not ascending');
    }
  }
  const thirds = p.architecture.branchAngleByCrownThirdDeg;
  if (thirds) {
    for (const key of ['lower', 'middle', 'upper'] as const) {
      if (thirds[key] < 0 || thirds[key] > 90) e.push(`branchAngleByCrownThirdDeg.${key} out of 0..90`);
    }
  }
  return e;
}
