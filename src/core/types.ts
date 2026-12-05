import type { SpeciesId } from '../species/catalog';
export type { SpeciesId };

export type Vec3 = [number, number, number];

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export interface Range {
  min: number;
  max: number;
}

export interface CrownShape {
  ageYears: number;
  widthToHeight: number;
  shape: 'conical' | 'columnar' | 'ovoid' | 'broad-ovoid' | 'rounded' | 'weeping' | 'irregular';
}

export type CrownHabit = 'ascending-spurs' | 'tiered-sprays' | 'spreading-dome' | 'light-framework' | 'tiered-rosettes';

export interface CanopyLightParams {
  cellSizeM: number;
  extinction: number;
  budSuppression: number;
  shadeThreshold: number;
  shadeYears: number;
}

export interface CanopyLightStats {
  admittedShoots: number;
  suppressedBuds: number;
  shedShoots: number;
}

export interface PendulousCrown {
  scaffoldCount: number;
  shootDropM: Range;
  twigColor: string;
}

export interface SpeciesPack {
  schemaVersion: '1.0';
  id: SpeciesId;
  version: string;
  scientificName: string;
  commonNames: { zh: string; en: string };
  family: string;
  habit: 'tree' | 'shrub';
  maxAgeYears: number;
  morphology: {
    maxHeightM: number;
    maxDbhM: number;
    crownShapeByAge: CrownShape[];
    buttress: number;
    selfPruning: number;
    seedlingRadiusM?: number;
  };
  architecture: {
    trunk: 'monopodial' | 'sympodial';
    branchPattern: 'whorled' | 'alternate' | 'opposite' | 'spiral';
    maxOrder: number;
    scaffoldAngleDeg: { mean: number; sd: number };
    branchAngleByOrderDeg: number[];
    apicalDominance: number;
    weeping: number;
    directionNoise: number;
    pendulousCrown?: PendulousCrown;
    crownHabit?: CrownHabit;
    /** A low fork shares the crown with the continuing leader; fine branches are scaled to the species' shoots. */
    lowForkedCrown?: boolean;
    canopyLight?: CanopyLightParams;
    basalShoots?: number;
    firstBranchHeightM?: number;
    branchTierGapM?: number;
    crownBaseRatioByAge?: Array<{ ageYears: number; ratio: number }>;
    branchAngleByCrownThirdDeg?: { lower: number; middle: number; upper: number };
  };
  shoots: {
    internodeByOrderM: number[];
    dimorphic: boolean;
    shortShootInternodeM: number;
    leafAssembly: 'single' | 'fascicle' | 'spray';
    assemblyLeafCount: { min: number; max: number };
  };
  leaves: {
    type: 'broadleaf' | 'needle' | 'fan' | 'scale';
    arrangement: 'alternate' | 'opposite' | 'whorled' | 'fascicled';
    phyllotaxisDeg: number;
    bladeLengthM: Range;
    bladeWidthM: Range;
    petioleM: Range;
    densityPerMeter: number;
    colorSpring: string;
    colorSummer: string;
    colorAutumn: string | null;
    shape: string;
  };
  bark: {
    color: string;
    roughness: number;
    fissure: 'none' | 'vertical' | 'horizontal' | 'exfoliating' | 'mixed';
    exfoliation: number;
  };
  phenology: {
    leafOutMonth: number;
    leafFallMonth: number | null;
    evergreen: boolean;
    flowerBeforeLeafOut?: boolean;
  };
  reproductive: {
    breedingSystem: 'dioecious' | 'monoecious' | 'hermaphroditic' | 'androdioecious' | 'andromonoecious';
    maturityAgeYears: number;
    flowerType: 'catkin' | 'cone' | 'panicle' | 'spike' | 'solitary' | 'corymb' | 'cyme';
    fruitType: 'cone' | 'berry' | 'capsule' | 'samara' | 'drupe' | 'seed' | 'nut';
    flowerColor: string;
    fruitColorImmature: string;
    fruitColor: string;
    flowerSizeM: Range;
    fruitSizeM: Range;
    floweringMonths: number[];
    fruitingMonths: number[];
    cropDensity: number;
    /** Peak-flowering display on live axils/tips; extra flowers are never extra fruit. */
    peakBloom?: { density: number; maxSites: number };
    /** For leaf-axil flowering: fraction of sampled flower sites retained as fruit (a display parameter). */
    axilFruitSet?: number;
    /** Pollen and seed cones occupy different shoots, even during overlapping seasons. */
    independentConeSites?: boolean;
    placement: 'short-shoot' | 'axillary' | 'terminal' | 'pendulous' | 'branch-tip';
    geometry: { flower: string; fruit: string };
  };
  allometry: {
    heightDbhExponent: number;
    crownWidthRatio: number;
    leafAreaIndex: number;
    pipeAlpha: number;
    pipeSafety: number;
    taper: number;
  };
  growth: {
    hMaxM: number;
    kH: number;
    pH: number;
    dMaxM: number;
    kD: number;
    pD: number;
    t0Years: number;
    wMaxM: number;
    kW: number;
    pW: number;
  };
  calibration: {
    sourceIds: string[];
    notes: string;
    calibratedAt: string;
    calibrated: boolean;
  };
}

export interface Segment {
  id: number;
  parentId: number;
  path: string;
  order: number;
  kind: 'trunk' | 'branch' | 'twig' | 'short-shoot';
  start: Vec3;
  end: Vec3;
  radiusStart: number;
  radiusEnd: number;
  birthYear: number;
  deathYear: number | null;
  lightAtBirth: number;
}

export interface LeafParams {
  lengthM: number;
  widthM: number;
  petioleM: number;
  color: string;
  shapeId: string;
}

export type LeafAssembly =
  | { kind: 'single'; segmentId: number; t: number; rotation: Vec3; leaf: LeafParams }
  | { kind: 'fascicle'; segmentId: number; t: number; count: number; spreadDeg: number; leaf: LeafParams }
  | { kind: 'spray'; segmentId: number; t: number; lengthM: number; ranks: number; leaf: LeafParams };

export interface ReproductiveOrgan {
  id: number;
  path: string;
  segmentId: number;
  kind: 'flower' | 'fruit';
  geometryId: string;
  position: Vec3;
  normal: Vec3;
  sizeM: number;
  birthYear: number;
  count: number;
}

export interface TreeStats {
  canopyLight?: CanopyLightStats;
  heightM: number;
  dbhM: number;
  crownWidthM: number;
  crownBaseM: number;
  leafCount: number;
  renderedLeafCount: number;
  segmentCount: number;
  branchCountByOrder: number[];
  totalBranchLengthM: number;
  flowerCount: number;
  fruitCount: number;
  generationMs: number;
}

export interface TreeModel {
  species: SpeciesId;
  speciesVersion: string;
  engineVersion: string;
  seed: number;
  age: number;
  sex: 'male' | 'female' | 'monoecious' | 'hermaphroditic' | 'andromonoecious';
  segments: Segment[];
  leaves: LeafAssembly[];
  organs: ReproductiveOrgan[];
  stats: TreeStats;
  bounds: { min: Vec3; max: Vec3 };
  hash: string;
  warnings: string[];
}
