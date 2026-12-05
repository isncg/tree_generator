import type {
  LeafAssembly,
  LeafParams,
  ReproductiveOrgan,
  Segment,
  SpeciesPack,
  TreeModel,
  TreeStats,
  Vec3,
} from './types';
import { add, clamp, cross, dist, dot, len, mul, normalize, perpendicular, rotateAxis, randomUnit, sub } from './math';
import { fnv1a32, sexFromSeed, stream } from './rng';
import { growPendulous, pendulousRadii } from './pendulous';
import { axillaryFlowers } from './axillary-flowers';
import { terminalFlowers } from './terminal-flowers';
import { crownRadii, growLayeredCrown, spreadWhorlTaper } from './layered-crown';


const ENGINE_VERSION = '0.1.0';
const MAX_ACTIVE_BUDS = 600;
const MAX_SEGMENTS = 50000;
const MAX_LEAVES = 30000;
const MAX_ORGANS = 400;

interface Bud {
  path: string;
  order: number;
  pos: Vec3;
  dir: Vec3;
  birthYear: number;
  parentId: number;
  isApical: boolean;
  vigor: number;
}

interface BuildState {
  canopyLight?: TreeStats['canopyLight'];
  species: SpeciesPack;
  seed: number;
  sex: TreeModel['sex'];
  segments: Segment[];
  leaves: LeafAssembly[];
  organs: ReproductiveOrgan[];
  warnings: string[];
  nextTrunkTierY: number;
  trunkTierGapM: number;
}

export function generate(species: SpeciesPack, seed: number, ageInput: number): TreeModel {
  const started = performanceNow();
  const age = Math.max(1, Math.min(species.maxAgeYears, Number.isFinite(ageInput) ? ageInput : 1));
  const warnings: string[] = [];
  if (age !== ageInput) warnings.push(`age clamped to ${age}`);

  const system = species.reproductive.breedingSystem;
  const sex: TreeModel['sex'] = system === 'dioecious' ? sexFromSeed(seed)
    : system === 'androdioecious' ? (sexFromSeed(seed) === 'male' ? 'male' : 'hermaphroditic')
    : system;

  const state: BuildState = {
    species,
    seed,
    sex,
    segments: [],
    leaves: [],
    organs: [],
    warnings,
    nextTrunkTierY: species.architecture.firstBranchHeightM ?? 0.8,
    trunkTierGapM: species.architecture.branchTierGapM ?? 0.6,
  };
  const habit = species.architecture.pendulousCrown;
  if (habit) {
    const crown = growPendulous(species, habit, seed, Math.ceil(age), (y) => heightTarget(species, y),
      (light, rng) => makeLeafParams(species, light, rng),
      (seg) => maybeAttachOrgan(state, seg, seg.birthYear, seg.lightAtBirth, stream(seed, seg.path, seg.birthYear, 'organ')));
    state.segments = crown.segments;
    state.leaves = crown.leaves;
    const target = dbhTarget(species, age);
    pendulousRadii(state.segments, age, target, species.morphology.seedlingRadiusM ?? 0.005);
    const dbh = dbhOf(state);
    if (dbh > 0 && target > 0) {
      for (const seg of state.segments) { seg.radiusStart *= target / dbh; seg.radiusEnd *= target / dbh; }
    }
  } else if (species.architecture.crownHabit) {
    const axillary = species.reproductive.axilFruitSet !== undefined;
    const crown = growLayeredCrown(species, species.architecture.crownHabit, seed, age,
      y => heightTarget(species,y), y => crownBaseRatioAtAge(species,y),
      (light,rng) => makeLeafParams(species,light,rng),
      seg => { if (!axillary) maybeAttachOrgan(state,seg,seg.birthYear,seg.lightAtBirth,stream(seed,seg.path,seg.birthYear,'organ')); });
    state.canopyLight = crown.canopyLight;
    state.segments = crown.segments;
    state.leaves = crown.leaves;
    const target = dbhTarget(species,age);
    crownRadii(state.segments,heightTarget(species,age),target,species.morphology.seedlingRadiusM ?? 0.005);
    if (species.architecture.crownHabit === 'tiered-sprays' || species.architecture.crownHabit === 'tiered-rosettes') {
      spreadWhorlTaper(state.segments, species.architecture.branchTierGapM ?? 1);
    }
    const dbh = dbhOf(state);
    if (dbh > 0 && target > 0) for (const seg of state.segments) {
      seg.radiusStart *= target/dbh; seg.radiusEnd *= target/dbh;
    }
    if (axillary) state.organs = axillaryFlowers(species, seed, age, sex, state.segments, state.leaves, MAX_ORGANS);
    else if (species.reproductive.peakBloom && species.reproductive.placement === 'branch-tip') {
      state.organs = terminalFlowers(species, seed, age, state.segments, state.organs);
    }
  } else {
    growAnnualBuds(state, age);
  }
  return finishModel(state, age, started);
}

function growAnnualBuds(state: BuildState, age: number): void {
  const { species, seed } = state;
  let buds: Bud[] = [
    {
      path: '0',
      order: 0,
      pos: [0, 0, 0],
      dir: [0, 1, 0],
      birthYear: 0,
      parentId: -1,
      isApical: true,
      vigor: 1,
    },
  ];

  const targetYear = Math.ceil(age);
  for (let year = 1; year <= targetYear; year++) {
    const targetH = heightTarget(species, year);
    const prevH = heightTarget(species, year - 1);
    const annual = Math.max(0.01, targetH - prevH);
    const currentHeight = treeHeight(state.segments);
    const newBuds: Bud[] = [];

    buds.sort((a, b) => a.path.localeCompare(b.path));
    for (const bud of buds) {
      const rng = stream(seed, bud.path, year, 'growth');
      const light = lightFor(bud, currentHeight, rng);
      if (state.segments.length >= MAX_SEGMENTS && bud.order !== 0) continue;
      const survival = bud.isApical ? 1 : 0.55 + 0.45 * light;
      if (!bud.isApical && year - bud.birthYear > budLifetime(bud.order)) continue;
      if (!bud.isApical && (bud.order > species.architecture.maxOrder || !rng.chance(survival))) {
        continue;
      }
      if (bud.order > species.architecture.maxOrder) continue;

      const length =
        bud.order === 0
          ? annual
          : annualExtension(species, bud.order, light, rng, year);
      if (!Number.isFinite(length) || length <= 1e-5) continue;

      const newDir =
        bud.order === 0
          ? apicalDirection(bud.dir, rng)
          : continueDirection(species, bud, light, rng);
      const end = add(bud.pos, mul(newDir, length));
      if (end[1] < 0.02) end[1] = 0.02;
      const seg: Segment = {
        id: state.segments.length,
        parentId: bud.parentId,
        path: `${bud.path}@${year}`,
        order: bud.order,
        kind: bud.order === 0 ? 'trunk' : bud.order >= 3 ? 'twig' : 'branch',
        start: bud.pos,
        end,
        radiusStart: 0.005,
        radiusEnd: 0.004,
        birthYear: year,
        deathYear: null,
        lightAtBirth: light,
      };
      state.segments.push(seg);

      attachLeaves(state, seg, light, rng);
      maybeAttachOrgan(state, seg, year, light, rng);

      // Apical continuation.
      newBuds.push({
        path: bud.path,
        order: bud.order,
        pos: end,
        dir: newDir,
        birthYear: year,
        parentId: seg.id,
        isApical: true,
        vigor: bud.vigor,
      });

      const tierReached = bud.order !== 0 || end[1] >= state.nextTrunkTierY;
      if (tierReached && bud.order < species.architecture.maxOrder && state.segments.length < MAX_SEGMENTS) {
        const rawK = lateralCount(species, bud.order, light, bud.vigor, rng);
        const k = bud.order === 0 ? Math.max(1, rawK) : rawK;
        for (let j = 0; j < k; j++) {
          const childPath = `${seg.path}/${j}`;
          const dirJ = childDirection(species, end, newDir, bud.order, j, k, light, rng, year, targetYear);
          newBuds.push({
            path: childPath,
            order: bud.order + 1,
            pos: end,
            dir: dirJ,
            birthYear: year,
            parentId: seg.id,
            isApical: false,
            vigor: clamp(bud.vigor * 0.8 * (0.7 + 0.4 * light), 0.15, 1),
          });
        }
        if (bud.order === 0) {
          state.nextTrunkTierY += state.trunkTierGapM * (0.85 + 0.3 * rng.nextFloat());
        }
      } else if (tierReached && bud.order < species.architecture.maxOrder) {
        warnOnce(state, 'budget: segment cap reached; lateral growth stopped');
      }
    }

    buds = newBuds;
    if (buds.length > MAX_ACTIVE_BUDS) {
      buds.sort((a, b) => b.vigor - a.vigor || a.path.localeCompare(b.path));
      buds = buds.slice(0, MAX_ACTIVE_BUDS);
      warnOnce(state, `budget: active buds capped at ${MAX_ACTIVE_BUDS}`);
    }
    if (state.leaves.length > MAX_LEAVES) {
      state.leaves.length = MAX_LEAVES;
      warnOnce(state, `budget: leaf assemblies capped at ${MAX_LEAVES}`);
    }
  }

  applyCrownBasePruning(state, age, targetYear);
  assignRadii(state, age);
}

function finishModel(state: BuildState, age: number, started: number): TreeModel {
  const { species, seed, sex, warnings } = state;
  const stats = computeStats(state, started);
  if (state.canopyLight) stats.canopyLight = state.canopyLight;
  const bounds = computeBounds(state);
  const hash = canonicalHash(state, age);

  return {
    species: species.id,
    speciesVersion: species.version,
    engineVersion: ENGINE_VERSION,
    seed,
    age,
    sex,
    segments: state.segments,
    leaves: state.leaves,
    organs: state.organs,
    stats,
    bounds,
    hash,
    warnings,
  };
}

function performanceNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function warnOnce(state: BuildState, message: string): void {
  if (!state.warnings.includes(message)) state.warnings.push(message);
}

export function heightTarget(spec: SpeciesPack, t: number): number {
  const g = spec.growth;
  return g.hMaxM * Math.pow(1 - Math.exp(-g.kH * Math.max(0, t)), g.pH);
}

export function dbhTarget(spec: SpeciesPack, t: number): number {
  const g = spec.growth;
  return g.dMaxM * Math.pow(1 - Math.exp(-g.kD * Math.max(0, t - g.t0Years)), g.pD);
}

export function crownTarget(spec: SpeciesPack, t: number): number {
  const g = spec.growth;
  return g.wMaxM * Math.pow(1 - Math.exp(-g.kW * Math.max(0, t)), g.pW);
}

function lightFor(bud: Bud, currentHeight: number, rng: { signed(): number }): number {
  const rel = currentHeight > 0.1 ? bud.pos[1] / currentHeight : 0.45;
  const orderPenalty = bud.isApical ? 0 : 0.06 * Math.min(3, bud.order);
  return clamp(0.42 + 0.58 * rel - orderPenalty + 0.06 * rng.signed(), 0.16, 1);
}

function apicalDirection(dir: Vec3, rng: { signed(): number }): Vec3 {
  return normalize([
    dir[0] * 0.85 + 0.05 * rng.signed(),
    1,
    dir[2] * 0.85 + 0.05 * rng.signed(),
  ]);
}

function annualExtension(
  spec: SpeciesPack,
  order: number,
  light: number,
  rng: { nextFloat(): number },
  year: number,
): number {
  // Branch extension tracks height growth, so crown width scales with the
  // species' W/H target instead of exploding on young trees.
  const dh = Math.max(0, heightTarget(spec, year) - heightTarget(spec, year - 1));
  const orderFactor = [1, 1, 0.65, 0.4, 0.25][Math.min(order, 4)] ?? 0.25;
  const ratio = spec.growth.wMaxM / Math.max(1e-6, spec.growth.hMaxM);
  const increment = 0.5 * ratio * dh * orderFactor;
  return clamp(increment * (0.8 + 0.4 * light) * (0.8 + 0.4 * rng.nextFloat()), 0.002, 1.0);
}

function lateralCount(
  spec: SpeciesPack,
  parentOrder: number,
  light: number,
  vigor: number,
  rng: { nextFloat(): number },
): number {
  const base = parentOrder === 0 ? 1 : parentOrder === 1 ? 2 : parentOrder === 2 ? 2 : 1;
  const dominance = 1 - spec.architecture.apicalDominance * 0.35;
  const k = Math.round(base * light * vigor * dominance * (0.65 + 0.7 * rng.nextFloat()));
  return clamp(k, 0, base + 1);
}

function budLifetime(order: number): number {
  // Lateral shoots do not live forever; this is what keeps the active-bud count bounded.
  return [999, 60, 25, 10, 5][order] ?? 5;
}

function continueDirection(
  spec: SpeciesPack,
  bud: Bud,
  light: number,
  rng: { nextFloat(): number; signed(): number },
): Vec3 {
  let dir = normalize(add(bud.dir, mul([0, 1, 0], 0.02 * light)));
  const weeping = spec.architecture.weeping * (bud.order >= 2 ? 0.12 : bud.order === 1 ? 0.09 : 0.02);
  dir = normalize(add(dir, mul([0, -1, 0], weeping)));
  dir = normalize(add(dir, mul(randomUnit(rng), 0.07)));
  return dir;
}

function childDirection(
  spec: SpeciesPack,
  parentPos: Vec3,
  parentDirInput: Vec3,
  parentOrder: number,
  index: number,
  count: number,
  light: number,
  rng: { nextFloat(): number; signed(): number },
  year: number,
  finalYear: number,
): Vec3 {
  const parentDir = normalize(parentDirInput);
  const order = Math.min(parentOrder, spec.architecture.branchAngleByOrderDeg.length - 1);
  let mean = spec.architecture.branchAngleByOrderDeg[order] ?? 50;
  const byThird = spec.architecture.branchAngleByCrownThirdDeg;
  if (byThird) {
    const h = Math.max(1e-6, spec.growth.hMaxM);
    const f = clamp(parentPos[1] / h, 0, 1);
    mean = f < 0.4 ? byThird.lower : f < 0.7 ? byThird.middle : byThird.upper;
  }
  const angle = ((mean + 8 * rng.signed()) * Math.PI) / 180;
  const axis = perpendicular(parentDir);
  let dir = rotateAxis(parentDir, axis, angle);

  const pattern = spec.architecture.branchPattern;
  const phase = rng.nextFloat() * Math.PI * 2;
  let az: number;
  if (pattern === 'whorled') {
    az = (index / Math.max(1, count)) * Math.PI * 2 + phase;
  } else if (pattern === 'opposite') {
    az = index * Math.PI + (parentOrder % 2) * (Math.PI / 2) + phase;
  } else {
    az = index * ((spec.leaves.phyllotaxisDeg * Math.PI) / 180) + phase;
  }
  dir = rotateAxis(dir, parentDir, az);

  const radial: Vec3 = len([parentPos[0], 0, parentPos[2]]) > 0.01
    ? normalize([parentPos[0], 0, parentPos[2]])
    : normalize([rng.signed(), 0.1, rng.signed()]);
  const outward = parentOrder === 0 ? 0.06 : 0;
  dir = normalize(add(add(dir, mul([0, 1, 0], 0.08 * light)), mul(radial, outward)));
  const weeping = spec.architecture.weeping * (parentOrder >= 2 ? 0.5 : 0.08);
  dir = normalize(add(dir, mul([0, -1, 0], weeping)));
  dir = normalize(add(dir, mul(randomUnit(rng), spec.architecture.directionNoise * 0.25)));
  return dir;
}

function attachLeaves(
  state: BuildState,
  seg: Segment,
  light: number,
  rng: { nextFloat(): number; signed(): number },
): void {
  const spec = state.species;
  if (seg.order === 0) {
    // A few short-shoot leaves on the upper trunk keep the leader from ending as a bare post.
    if (seg.end[1] < spec.growth.hMaxM * 0.6) return;
    if (rng.nextFloat() > 0.16) return;
    state.leaves.push({
      kind: 'single',
      segmentId: seg.id,
      t: 0.85 + 0.12 * rng.nextFloat(),
      rotation: [rng.signed(), rng.signed(), rng.signed()],
      leaf: makeLeafParams(spec, light, rng),
    });
    return;
  }
  const length = dist(seg.start, seg.end);
  if (length < 1e-4) return;

  const leaf = makeLeafParams(spec, light, rng);
  const assembly = spec.shoots.leafAssembly;
  const density = spec.leaves.densityPerMeter;

  if (assembly === 'single') {
    const n = clamp(Math.round(density * Math.min(1.2, length) * 0.55), 1, 3);
    for (let i = 0; i < n; i++) {
      state.leaves.push({
        kind: 'single',
        segmentId: seg.id,
        t: 0.25 + 0.7 * ((i + rng.nextFloat()) / n),
        rotation: [rng.signed(), rng.signed(), rng.signed()],
        leaf,
      });
    }
    return;
  }

  if (assembly === 'fascicle') {
    if (rng.nextFloat() < 0.65) {
      state.leaves.push({
        kind: 'fascicle',
        segmentId: seg.id,
        t: 0.8 + 0.15 * rng.nextFloat(),
        count: 2 + Math.floor(rng.nextFloat() * 3),
        spreadDeg: 55 + 25 * rng.nextFloat(),
        leaf,
      });
    }
    return;
  }

  // spray: one low-poly ribbon per lateral shoot
  if (rng.nextFloat() < 0.75) {
    state.leaves.push({
      kind: 'spray',
      segmentId: seg.id,
      t: 0.55 + 0.35 * rng.nextFloat(),
      lengthM: Math.max(0.02, Math.min(0.18, length * 1.2)),
      ranks: 2,
      leaf,
    });
  }
}

function makeLeafParams(
  spec: SpeciesPack,
  light: number,
  rng: { nextFloat(): number },
): LeafParams {
  const scale = 0.75 + 0.4 * light + 0.2 * (rng.nextFloat() - 0.5);
  return {
    lengthM: clamp((spec.leaves.bladeLengthM.min + (spec.leaves.bladeLengthM.max - spec.leaves.bladeLengthM.min) * rng.nextFloat()) * scale, 0.005, 0.3),
    widthM: clamp((spec.leaves.bladeWidthM.min + (spec.leaves.bladeWidthM.max - spec.leaves.bladeWidthM.min) * rng.nextFloat()) * scale, 0.001, 0.2),
    petioleM: spec.leaves.petioleM.min + (spec.leaves.petioleM.max - spec.leaves.petioleM.min) * rng.nextFloat(),
    color: spec.leaves.colorSummer,
    shapeId: spec.leaves.shape,
  };
}

function maybeAttachOrgan(
  state: BuildState,
  seg: Segment,
  year: number,
  light: number,
  rng: { nextFloat(): number; signed(): number },
): void {
  const spec = state.species;
  if (year < spec.reproductive.maturityAgeYears) return;
  if (seg.order === 0) return;
  if (state.organs.length >= MAX_ORGANS) {
    warnOnce(state, `budget: organs capped at ${MAX_ORGANS}`);
    return;
  }
  if (rng.nextFloat() > spec.reproductive.cropDensity * 0.18 * light) return;

  const isMale = state.sex === 'male';
  const separateSexesOnShoots = spec.reproductive.independentConeSites || spec.reproductive.breedingSystem === 'andromonoecious';
  const pollenOnly = isMale || (separateSexesOnShoots && rng.nextFloat() < 0.5);
  const kind: 'flower' | 'fruit' = pollenOnly ? 'flower' : 'fruit';
  const geometryId = spec.reproductive.geometry[kind];
  const range = kind === 'flower' ? spec.reproductive.flowerSizeM : spec.reproductive.fruitSizeM;
  const sizeM = range.min + (range.max - range.min) * rng.nextFloat();
  const normal = normalize(add(normalize(sub(seg.end, seg.start)), [0, 0.5, 0]));
  const count = spec.reproductive.fruitType === 'berry' || spec.reproductive.fruitType === 'cone' ? 1 + Math.floor(rng.nextFloat() * 3) : 1;
  const t = Math.min(0.95, 0.45 + 0.5 * rng.nextFloat());
  const axis = sub(seg.end, seg.start);
  // t is a fraction on the actual wood, including a centimetre-long ginkgo spur.
  const position = add(seg.start, mul(axis, t));
  state.organs.push({
    id: state.organs.length,
    path: `${seg.path}/o${state.organs.length}`,
    segmentId: seg.id,
    kind,
    geometryId,
    position,
    normal,
    sizeM,
    birthYear: year,
    count,
  });
}

export function crownBaseRatioAtAge(spec: SpeciesPack, age: number): number {
  const points = spec.architecture.crownBaseRatioByAge;
  if (!points?.length) return 0;
  if (age <= points[0].ageYears) return points[0].ratio;
  for (let i = 1; i < points.length; i++) {
    if (age <= points[i].ageYears) {
      const a = points[i - 1];
      const b = points[i];
      const t = (age - a.ageYears) / Math.max(1e-6, b.ageYears - a.ageYears);
      return a.ratio + (b.ratio - a.ratio) * t;
    }
  }
  return points[points.length - 1].ratio;
}

function applyCrownBasePruning(state: BuildState, age: number, targetYear: number): void {
  const ratio = crownBaseRatioAtAge(state.species, age);
  if (ratio <= 0) return;
  const crownBase = treeHeight(state.segments) * ratio;
  const n = state.segments.length;
  const killed = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = state.segments[i];
    const parent = s.parentId >= 0 ? state.segments[s.parentId] : null;
    if (parent && killed[s.parentId]) {
      killed[i] = 1;
    } else if (s.order === 1 && parent?.order === 0) {
      killed[i] = s.start[1] < crownBase ? 1 : 0;
    }
    if (killed[i] && s.deathYear === null) s.deathYear = targetYear;
  }
  if (killed.some((v) => v === 1)) {
    state.leaves = state.leaves.filter((leaf) => !killed[leaf.segmentId]);
    state.organs = state.organs.filter((organ) => !killed[organ.segmentId]);
  }
}

function assignRadii(state: BuildState, age: number): void {
  const n = state.segments.length;
  const subtreeArea = new Float64Array(n);
  const localLeafArea = new Float64Array(n);

  for (const leaf of state.leaves) {
    const seg = state.segments[leaf.segmentId];
    if (!seg) continue;
    localLeafArea[leaf.segmentId] += leafAreaForAssembly(leaf, state.species);
  }

  // Pipe model: supported leaf area flows down the parent chain. Segment ids are
  // creation-ordered, so a reverse pass can accumulate children before parents.
  for (let i = n - 1; i >= 0; i--) {
    subtreeArea[i] += localLeafArea[i];
    const parentId = state.segments[i].parentId;
    if (parentId >= 0 && parentId < i) subtreeArea[parentId] += subtreeArea[i];
  }

  const safety = state.species.allometry.pipeSafety;
  for (let i = 0; i < n; i++) {
    const s = state.segments[i];
    const startArea = Math.max(1e-8, subtreeArea[i]);
    const endArea = Math.max(1e-8, subtreeArea[i] - localLeafArea[i]);
    s.radiusStart = Math.max(0.002, Math.sqrt(startArea / Math.PI) * safety);
    s.radiusEnd = Math.max(0.0015, Math.sqrt(endArea / Math.PI) * safety);
  }

  // Basal flare: a small, local widening at the ground line. It is deliberately
  // not part of the pipe area, so it does not affect DBH at 1.3 m.
  const flareAt = (y: number): number => 1 + 0.28 * (1 - clamp(y / 0.8, 0, 1));
  for (const s of state.segments) {
    if (s.order !== 0) continue;
    s.radiusStart *= flareAt(s.start[1]);
    s.radiusEnd *= flareAt(s.end[1]);
  }

  // A pure leaf-area pipe can make long, shaded limbs wire-thin. Give each
  // branch chain a length-based minimum slenderness, measured from its own base
  // rather than from the short annual segment.
  const chainLength = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = state.segments[i];
    const parent = s.parentId >= 0 ? state.segments[s.parentId] : null;
    const inherited = parent && parent.order === s.order ? chainLength[s.parentId] : 0;
    chainLength[i] = inherited + dist(s.start, s.end);
    if (s.order < 1) continue;
    const minR = s.order === 1
      ? 0.005 + 0.008 * Math.pow(chainLength[i], 0.8)
      : s.order === 2
        ? 0.002 + 0.006 * Math.pow(chainLength[i], 0.8)
        : 0.0015 + 0.004 * Math.pow(chainLength[i], 0.8);
    s.radiusStart = Math.max(s.radiusStart, minR);
    s.radiusEnd = Math.max(s.radiusEnd, minR * 0.62);
  }

  // Low-poly trees read better with slightly heavier limbs than a strict
  // leaf-area pipe predicts; keep the trunk/DBH calibration authoritative.
  for (const s of state.segments) {
    if (s.order === 0) continue;
    const girth = s.order === 1 ? 2.4 : s.order === 2 ? 1.8 : 1.35;
    s.radiusStart *= girth;
    s.radiusEnd *= girth;
  }

  // Calibrate the whole pipe network to the species DBH target; changing the
  // target changes girth without changing the taper/branching pattern.
  const targetDbh = dbhTarget(state.species, age);
  const currentDbh = dbhOf(state);
  if (currentDbh > 1e-5 && targetDbh > 1e-5) {
    const scale = targetDbh / currentDbh;
    for (const s of state.segments) {
      s.radiusStart *= scale;
      s.radiusEnd *= scale;
    }
  }

  // Enforce a strict child < parent thickness hierarchy after all local rules.
  for (const s of state.segments) {
    if (s.parentId < 0) continue;
    const parent = state.segments[s.parentId];
    if (!parent) continue;
    const maxChild = parent.radiusStart * 0.985;
    if (s.radiusStart > maxChild) s.radiusStart = maxChild;
    if (s.radiusEnd > s.radiusStart) s.radiusEnd = s.radiusStart;
  }

  // Keep branch bases on the parent axis. The rendered parent cylinder encloses
  // the base, and the collar hides the junction; offsetting the base outward can
  // leave a visible gap on curved or leaning parents.
}

function leafAreaForAssembly(leaf: LeafAssembly, spec: SpeciesPack): number {
  const blade = Math.PI * 0.5 * leaf.leaf.lengthM * leaf.leaf.widthM;
  if (leaf.kind === 'single') return blade;
  if (leaf.kind === 'fascicle') return blade * Math.max(1, leaf.count);
  const avgCount = (spec.shoots.assemblyLeafCount.min + spec.shoots.assemblyLeafCount.max) / 2;
  return blade * Math.max(1, avgCount);
}

function dbhOf(state: BuildState): number {
  let best: number | null = null;
  const y = 1.3;
  for (const s of state.segments) {
    if (s.order !== 0) continue;
    const y0 = s.start[1];
    const y1 = s.end[1];
    if ((y0 <= y && y1 >= y) || (y1 <= y && y0 >= y)) {
      const t = Math.abs(y1 - y0) < 1e-6 ? 0.5 : (y - y0) / (y1 - y0);
      const r = s.radiusStart + (s.radiusEnd - s.radiusStart) * t;
      if (best === null || r * 2 > best) best = r * 2;
    }
  }
  return best ?? 0;
}

function computeStats(state: BuildState, started: number): TreeStats {
  let height = 0;
  let crown = 0;
  let crownBase = Infinity;
  let totalLength = 0;
  const byOrder = new Array<number>(state.species.architecture.maxOrder + 1).fill(0);
  for (const s of state.segments) {
    if (s.deathYear !== null) continue;
    height = Math.max(height, s.start[1], s.end[1]);
    totalLength += dist(s.start, s.end);
    if (s.order >= 1) {
      const parent = s.parentId >= 0 ? state.segments[s.parentId] : null;
      if (s.order === 1 && parent?.order === 0) {
        crownBase = Math.min(crownBase, s.start[1]);
      }
      crown = Math.max(crown, Math.hypot(s.start[0], s.start[2]), Math.hypot(s.end[0], s.end[2]));
    }
    byOrder[Math.min(s.order, byOrder.length - 1)] += 1;
  }
  let leaves = 0;
  let rendered = 0;
  for (const leaf of state.leaves) {
    rendered += leaf.kind === 'fascicle' ? leaf.count : 1;
    leaves += leaf.kind === 'single' ? 1 : leaf.kind === 'fascicle'
      ? (state.species.shoots.assemblyLeafCount.min + state.species.shoots.assemblyLeafCount.max) / 2
      : (state.species.shoots.assemblyLeafCount.min + state.species.shoots.assemblyLeafCount.max) / 2;
  }
  let flowers = 0;
  let fruits = 0;
  for (const o of state.organs) {
    if (o.kind === 'flower') flowers += o.count;
    else fruits += o.count;
  }
  return {
    heightM: height,
    dbhM: dbhOf(state),
    crownWidthM: crown * 2,
    crownBaseM: Number.isFinite(crownBase) ? crownBase : 0,
    leafCount: Math.round(leaves),
    renderedLeafCount: rendered,
    segmentCount: state.segments.length,
    branchCountByOrder: byOrder,
    totalBranchLengthM: totalLength,
    flowerCount: flowers,
    fruitCount: fruits,
    generationMs: performanceNow() - started,
  };
}

function computeBounds(state: BuildState): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const addPoint = (p: Vec3) => {
    min[0] = Math.min(min[0], p[0]);
    min[1] = Math.min(min[1], p[1]);
    min[2] = Math.min(min[2], p[2]);
    max[0] = Math.max(max[0], p[0]);
    max[1] = Math.max(max[1], p[1]);
    max[2] = Math.max(max[2], p[2]);
  };
  for (const s of state.segments) {
    if (s.deathYear !== null) continue;
    addPoint(s.start);
    addPoint(s.end);
  }
  for (const o of state.organs) addPoint(o.position);
  if (!Number.isFinite(min[0])) {
    return { min: [0, 0, 0], max: [0, 0, 0] };
  }
  return { min, max };
}

function canonicalHash(state: BuildState, age: number): string {
  const parts: string[] = [
    state.species.id,
    state.species.version,
    ENGINE_VERSION,
    String(state.seed),
    String(age),
    state.sex,
  ];
  for (const s of state.segments) {
    parts.push(
      s.path,
      s.kind,
      String(s.order),
      q(s.start[0]), q(s.start[1]), q(s.start[2]),
      q(s.end[0]), q(s.end[1]), q(s.end[2]),
      q(s.radiusStart, 5), q(s.radiusEnd, 5),
      String(s.birthYear),
    );
  }
  for (const l of state.leaves) {
    parts.push(
      l.kind,
      state.segments[l.segmentId]?.path ?? '',
      q(l.t),
      q(l.leaf.lengthM, 5),
      q(l.leaf.widthM, 5),
      l.leaf.shapeId,
    );
  }
  for (const o of state.organs) {
    parts.push(o.path, o.kind, o.geometryId, q(o.position[0]), q(o.position[1]), q(o.position[2]), q(o.sizeM, 5), String(o.count));
  }
  const text = parts.join('|');
  const a = fnv1a32(text).toString(16).padStart(8, '0');
  const b = fnv1a32(`${text}#b`).toString(16).padStart(8, '0');
  return `${a}${b}`;
}

function q(v: number, digits = 4): string {
  return v.toFixed(digits);
}

function treeHeight(segments: Segment[]): number {
  let h = 0;
  for (const s of segments) h = Math.max(h, s.end[1]);
  return h;
}
