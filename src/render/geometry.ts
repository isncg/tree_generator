import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { LeafAssembly, Season, Segment, SpeciesPack, TreeModel, Vec3 } from '../core/types';
import { add, clamp, cross, dot, hexToRgb, len, lerp, mul, normalize, perpendicular, rotateAxis, sub } from '../core/math';
import { leavesVisible, organPhase, seasonLeafColor } from '../species';
import { pendulousMeshes } from './pendulous';
import { crownMeshes } from './crown';

export interface TreeMeshStats {
  triangles: number;
  branchTriangles: number;
  leafTriangles: number;
  organTriangles: number;
  leafFaces: number;
  organInstances: number;
}

export interface BuiltTree {
  geometry: THREE.BufferGeometry;
  stats: TreeMeshStats;
}

const V = (v: Vec3) => new THREE.Vector3(v[0], v[1], v[2]);

export function buildTreeGeometry(
  model: TreeModel,
  spec: SpeciesPack,
  season: Season,
  options: { showLeaves?: boolean } = {},
): BuiltTree {
  const geoms: THREE.BufferGeometry[] = [];
  const bark = hexToRgb(spec.bark.color);
  const leafBase = seasonLeafColor(spec, season);
  const showLeaves = options.showLeaves !== false && leavesVisible(spec, season);
  const phase = organPhase(spec, season);
  const habit = spec.architecture.pendulousCrown;
  const layered = spec.architecture.crownHabit;
  const crown = habit ? pendulousMeshes(model, spec, habit, leafBase, showLeaves)
    : layered ? crownMeshes(model, spec, layered, leafBase, showLeaves) : undefined;
  if (crown) {
    const { wood, blades, leafFaces } = crown;
    geoms.push(wood);
    if (blades) geoms.push(blades);
    return finishTreeGeometry(geoms, model, spec, phase, undefined, leafFaces,
      wood.getAttribute('position').count / 3, blades ? blades.getAttribute('position').count / 3 : 0);
  }
  let leafFaces = 0;

  const denseWeeping = spec.architecture.weeping > 0.6;
  const order2Stride = 4;
  // Only draw a segment when its parent is drawn. Sampling whole branch chains
  // (root + continuations) keeps every visible twig physically attached.
  const visible = new Uint8Array(model.segments.length);
  for (let i = 0; i < model.segments.length; i++) {
    const seg = model.segments[i];
    if (seg.deathYear !== null) continue;
    if (seg.order <= 1) {
      visible[i] = 1;
      continue;
    }
    const parent = seg.parentId >= 0 ? model.segments[seg.parentId] : undefined;
    if (!parent || !visible[seg.parentId]) continue;
    if (seg.order === 2) {
      if (parent.order === 1) {
        if (hashString(seg.path) % order2Stride === 0) visible[i] = 1;
      } else {
        visible[i] = 1;
      }
    } else if (seg.order === 3) {
      if (parent.order === 2) {
        if (hashString(seg.path) % 9 === 0) visible[i] = 1;
      } else {
        visible[i] = 1;
      }
    }
  }
  for (let i = 0; i < model.segments.length; i++) {
    const seg = model.segments[i];
    if (!visible[i]) continue;
    const length = distance(seg.start, seg.end);
    if (length < 1e-4 || seg.radiusStart < 0.0015) continue;
    const sides = seg.order === 0 ? 6 : seg.order === 1 ? 5 : seg.order === 2 ? 4 : 2;
    const radiusBoost = showLeaves ? 2.7 : 3.4;
    const geo = new THREE.CylinderGeometry(
      Math.max(0.0008, seg.radiusEnd * radiusBoost),
      Math.max(0.001, seg.radiusStart * radiusBoost),
      length,
      sides,
      1,
      seg.order > 1,
    );
    const dir = normalize(sub(seg.end, seg.start));
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(dir));
    const mid = mul(add(seg.start, seg.end), 0.5);
    geo.applyQuaternion(q);
    geo.translate(mid[0], mid[1], mid[2]);
    const shade = 0.82 + 0.18 * ((hashString(seg.path) % 17) / 16);
    colorize(geo, shadeRgb(bark, shade));
    geoms.push(toPlainGeometry(geo));

    // A short flared collar hides the hard cylinder junction and suggests the
    // load-transfer swelling at the base of a real branch.
    if (seg.parentId >= 0 && seg.order >= 1 && seg.order <= 2) {
      const parent = model.segments[seg.parentId];
      if (parent && parent.order < seg.order) {
        const collar = buildCollar(seg, parent, dir, radiusBoost, bark, shade);
        if (collar) geoms.push(collar);
      }
    }
  }

  const branchTriangles = triangleCount(geoms);

  if (showLeaves) {
    const targetAssemblies = spec.shoots.leafAssembly === 'spray' ? 4200 : spec.leaves.shape === 'fan-notched' ? 6500 : denseWeeping ? 15000 : 9000;
    const leafGroups = new Map<number, number[]>();
    const visibleLeaves: number[] = [];
    for (let i = 0; i < model.leaves.length; i++) {
      const leaf = model.leaves[i];
      if (!visible[leaf.segmentId]) continue;
      visibleLeaves.push(i);
      const group = leafGroups.get(leaf.segmentId);
      if (group) group.push(i);
      else leafGroups.set(leaf.segmentId, [i]);
    }

    // Lush summer foliage must cover the supporting branches. First guarantee
    // at least one leaf assembly on every visible branch segment, then sample
    // additional assemblies up to the triangle budget. A global stride alone
    // leaves some visible twigs completely bare.
    const chosen = new Set<number>();
    for (const seg of model.segments) {
      if (!visible[seg.id] || seg.deathYear !== null || seg.order < 1) continue;
      const group = leafGroups.get(seg.id);
      if (group && group.length) {
        chosen.add(group[0]);
        if (seg.order <= 2 && group.length > 1) chosen.add(group[Math.floor(group.length / 2)]);
      }
    }
    const step = Math.max(1, Math.ceil(visibleLeaves.length / targetAssemblies));
    for (let i = 0; i < visibleLeaves.length; i += step) chosen.add(visibleLeaves[i]);

    for (const i of [...chosen].sort((a, b) => a - b)) {
      const leaf = model.leaves[i];
      const seg = model.segments[leaf.segmentId];
      if (!seg) continue;
      const built = buildLeaf(leaf, seg, spec, leafBase, i, model.stats.heightM);
      for (const g of built) geoms.push(g);
      leafFaces += built.length;
    }
    // Every visible segment gets foliage spread along its length, not a single
    // tuft at one point. Offsetting the clusters perpendicular to the segment
    // lets the canopy close over the branch cylinder from several angles.
    for (const seg of model.segments) {
      if (!visible[seg.id] || seg.deathYear !== null || seg.order < 1) continue;
      const dir = normalize(sub(seg.end, seg.start));
      const perp = normalize(perpendicular(dir));
      const spray = spec.shoots.leafAssembly === 'spray';
      const stops = spray ? [0.5] : [0.28, 0.68];
      for (let k = 0; k < stops.length; k++) {
        const t = stops[k];
        const phase = ((seg.id + k * 17) % 360) * (Math.PI / 180);
        const side = rotateAxis(perp, dir, phase);
        const at = add(add(seg.start, mul(dir, distance(seg.start, seg.end) * t)), mul(side, 0.12 + 0.12 * ((seg.id + k) % 5)));
        const sleeve = buildTipCluster(at, dir, spec, leafBase, seg.id + 991 + k * 37, model.stats.heightM, 1, 1);
        for (const g of sleeve) geoms.push(g);
        leafFaces += sleeve.length;
      }
    }
    // Fill branch tips: the outer crown is where the canopy reads as sparse.
    let tipClusters = 0;
    for (const seg of model.segments) {
      if (!visible[seg.id]) continue;
      if (seg.deathYear !== null || seg.order < 2 || seg.order > 3) continue;
      if (hashString(seg.path) % 7 !== 0) continue;
      if (tipClusters >= 700) break;
      const dir = normalize(sub(seg.end, seg.start));
      const tip = buildTipCluster(seg.end, dir, spec, leafBase, tipClusters, model.stats.heightM);
      for (const g of tip) geoms.push(g);
      leafFaces += tip.length;
      tipClusters++;
    }
    for (const g of buildCanopyFiller(model, spec, leafBase, visible)) {
      geoms.push(g);
      leafFaces++;
    }
  }

  const leafTriangles = triangleCount(geoms) - branchTriangles;
  return finishTreeGeometry(geoms, model, spec, phase, visible, leafFaces, branchTriangles, leafTriangles);
}

function finishTreeGeometry(geoms: THREE.BufferGeometry[], model: TreeModel, spec: SpeciesPack,
  phase: ReturnType<typeof organPhase>, visible: Uint8Array | undefined, leafFaces: number,
  branchTriangles: number, leafTriangles: number): BuiltTree {
  let organInstances = 0;
  if (phase) {
    for (const organ of model.organs) {
      if (visible ? !visible[organ.segmentId] : model.segments[organ.segmentId].deathYear !== null) continue;
      if (organ.kind === 'flower' && phase !== 'flower') continue;
      if (organ.kind === 'fruit' && phase === 'flower' && model.sex === 'male') continue;
      const isFlower = phase === 'flower';
      const geometryId = isFlower ? spec.reproductive.geometry.flower : organ.geometryId;
      const color = isFlower ? spec.reproductive.flowerColor : spec.reproductive.fruitColor;
      const size = isFlower
        ? (spec.reproductive.flowerSizeM.min + spec.reproductive.flowerSizeM.max) / 2
        : organ.sizeM;
      const g = buildOrgan(geometryId, organ.position, organ.normal, size, color);
      if (g) {
        geoms.push(g);
        organInstances++;
      }
    }
  }

  const organTriangles = triangleCount(geoms) - branchTriangles - leafTriangles;
  const merged = mergeGeometries(geoms, false);
  if (!merged) throw new Error('mergeGeometries failed');
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  return {
    geometry: merged,
    stats: {
      triangles: merged.getAttribute('position').count / 3,
      branchTriangles,
      leafTriangles,
      organTriangles,
      leafFaces,
      organInstances,
    },
  };
}

function buildCollar(
  seg: Segment,
  parent: Segment,
  dir: Vec3,
  radiusBoost: number,
  bark: [number, number, number],
  shade: number,
): THREE.BufferGeometry | null {
  const childR = Math.max(0.003, seg.radiusStart * radiusBoost);
  const parentR = Math.max(childR * 1.1, parent.radiusStart * radiusBoost);
  const length = Math.max(0.04, Math.min(childR * 2.6, distance(seg.start, seg.end) * 0.35));
  const bottom = Math.min(parentR * 0.92, childR * 2.1);
  const top = childR * 1.02;
  if (bottom <= top * 1.01) return null;
  const geo = new THREE.CylinderGeometry(top, bottom, length, 6, 1, false);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(dir));
  geo.applyQuaternion(q);
  const center = add(seg.start, mul(dir, length * 0.5));
  geo.translate(center[0], center[1], center[2]);
  colorize(geo, shadeRgb(bark, shade * 0.97));
  return toPlainGeometry(geo);
}

function buildCanopyFiller(model: TreeModel, spec: SpeciesPack, baseColor: string, visible: Uint8Array): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(hashString(model.hash));
  const height = model.stats.heightM;
  const baseT = Math.min(0.95, Math.max(0.02, model.stats.crownBaseM / Math.max(1e-6, height)));
  // Anchor filler clusters to real twigs. Random volume points read as detached
  // leaf cards at the crown fringe, especially on willow and birch.
  const twigs = model.segments.filter(
    (s) => visible[s.id] && s.deathYear === null && s.order >= 2 && s.order <= 3 && s.start[1] / Math.max(1e-6, height) >= baseT,
  );
  const clusters = twigs.length ? (spec.shoots.leafAssembly === 'spray' ? 1100 : 1400) : 0;
  for (let i = 0; i < clusters; i++) {
    const seg = twigs[Math.floor(rnd() * twigs.length)];
    const dirSeg = normalize(sub(seg.end, seg.start));
    const t = 0.35 + 0.65 * rnd();
    const y = seg.start[1] + (seg.end[1] - seg.start[1]) * t;
    const x = seg.start[0] + (seg.end[0] - seg.start[0]) * t;
    const z = seg.start[2] + (seg.end[2] - seg.start[2]) * t;
    const dir = normalize(add(dirSeg, [0, 0.15, 0]));
    const cluster = buildTipCluster([x, y, z], dir, spec, baseColor, i + 17, height, 2, 1);
    for (const g of cluster) out.push(g);
  }
  return out;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildTipCluster(
  position: Vec3,
  dirInput: Vec3,
  spec: SpeciesPack,
  baseColor: string,
  index: number,
  heightM: number,
  leafCount = 4,
  sprayCount = 2,
): THREE.BufferGeometry[] {
  const dir = normalize(dirInput);
  const az0 = (index * 2.399963229728653) % (Math.PI * 2);
  const upWeight = spec.architecture.weeping > 0.6 ? 0.2 : 0.45;
  const normal = normalize(add([Math.cos(az0) * 0.95, upWeight, Math.sin(az0) * 0.95], mul(perpendicular(dir), 0.12)));
  const tint = 0.84 + 0.26 * ((index % 13) / 12);
  const color = shadeRgb(hexToRgb(baseColor), tint);
  const avgLength = (spec.leaves.bladeLengthM.min + spec.leaves.bladeLengthM.max) / 2;
  const avgWidth = (spec.leaves.bladeWidthM.min + spec.leaves.bladeWidthM.max) / 2;
  const length = Math.max(0.12, avgLength * (spec.leaves.shape === 'fan-notched' ? 8.0 : 7.0));
  const width = Math.max(0.06, avgWidth * 6.5);
  const out: THREE.BufferGeometry[] = [];
  if (spec.shoots.leafAssembly === 'spray') {
    // Conifer sprays need a readable branchlet, not four tiny broadleaf cards.
    const sprayLength = Math.max(1.15, heightM * 0.05);
    const sprayWidth = Math.max(0.8, heightM * 0.035);
    for (let i = 0; i < sprayCount; i++) {
      const az = az0 + i * Math.PI;
      const sprayDir = normalize([Math.cos(az) * 0.9, 0.28, Math.sin(az) * 0.9]);
      const sprayNormal = normalize([Math.cos(az + Math.PI / 2) * 0.25, 0.9, Math.sin(az + Math.PI / 2) * 0.25]);
      out.push(sprayLeaf(position, sprayDir, sprayNormal, sprayLength * (0.85 + 0.15 * i), sprayWidth, color));
    }
    return out;
  }
  const count = leafCount;
  for (let i = 0; i < count; i++) {
    const az = az0 + (i / count) * Math.PI * 2;
    const leafDir = normalize(add(mul(dir, 0.55), mul(rotateAxis(perpendicular(dir), dir, az), 0.9)));
    const leafNormal = normalize(rotateAxis(normal, dir, az * 0.7));
    const u = normalize(cross(leafNormal, leafDir));
    const origin = add(position, mul(leafDir, 0.03));
    out.push(polygonLeaf(origin, u, leafDir, length * (0.8 + 0.3 * ((i + 1) / count)), width, spec.leaves.shape, color));
  }
  return out;
}

function buildLeaf(
  leaf: LeafAssembly,
  seg: Segment,
  spec: SpeciesPack,
  baseColor: string,
  index: number,
  heightM: number,
): THREE.BufferGeometry[] {
  const segDir = normalize(sub(seg.end, seg.start));
  const segPos: Vec3 = add(seg.start, mul(segDir, distance(seg.start, seg.end) * clamp(leaf.t, 0, 1)));
  const normal = leafPlaneNormal(seg, spec, index);
  const tint = 0.86 + 0.24 * (((index * 37) % 17) / 16);
  const color = shadeRgb(hexToRgb(baseColor), tint);
  const out: THREE.BufferGeometry[] = [];

  // Rendered leaf faces are deliberately larger than botanical leaves. Summer
  // foliage needs enough overlap to cover the scaffold; use roughly 0.3-1.0 m
  // faces and add sleeves along every visible segment rather than one tuft.
  const LEAF_SCALE = leaf.leaf.shapeId === 'fan-notched' ? 8.5 : 7.0;
  if (leaf.kind === 'single') {
    const dir = normalize(add(mul(segDir, 0.82), mul(perpendicular(segDir), 0.28)));
    const u = normalize(cross(normal, dir));
    const origin = add(segPos, mul(dir, leaf.leaf.petioleM));
    out.push(polygonLeaf(origin, u, dir, leaf.leaf.lengthM * LEAF_SCALE, leaf.leaf.widthM * LEAF_SCALE, leaf.leaf.shapeId, color));
    return out;
  }

  if (leaf.kind === 'fascicle') {
    const count = Math.max(2, Math.min(5, leaf.count));
    for (let i = 0; i < count; i++) {
      const az = (i / count) * Math.PI * 2 + 0.35;
      const dir = normalize(add(rotateAxis(segDir, normal, az), mul(normal, -0.12)));
      const u = normalize(cross(normal, dir));
      const origin = add(segPos, mul(dir, 0.002));
      out.push(polygonLeaf(origin, u, dir, leaf.leaf.lengthM * LEAF_SCALE, leaf.leaf.widthM * LEAF_SCALE, leaf.leaf.shapeId, color));
    }
    return out;
  }

  // spray: a feathery low-poly branchlet, not one broad card. Alternate
  // leaflets along a central axis give Metasequoia its pinnate silhouette and
  // keep the spray readable from the side.
  const sprayLength = Math.max(1.15, heightM * 0.045);
  const sprayWidth = Math.max(0.8, heightM * 0.03);
  out.push(sprayLeaf(segPos, segDir, normal, sprayLength, sprayWidth, color));
  return out;
}

function leafPlaneNormal(seg: Segment, spec: SpeciesPack, index: number): Vec3 {
  const dir = normalize(sub(seg.end, seg.start));
  const az = (((index * 137.508) % 360) * Math.PI) / 180;
  const upWeight = spec.architecture.weeping > 0.6 ? 0.18 : 0.42;
  const flat = normalize([Math.cos(az), 0, Math.sin(az)]);
  let normal = normalize(add([0, upWeight, 0], mul(flat, 0.95)));
  if (Math.abs(dot(normal, dir)) > 0.92) normal = normalize(cross(dir, flat));
  return normal;
}

function sprayLeaf(
  origin: Vec3,
  dirInput: Vec3,
  normalInput: Vec3,
  length: number,
  width: number,
  color: [number, number, number],
): THREE.BufferGeometry {
  const dir = normalize(dirInput);
  const normal = normalize(normalInput);
  const side = normalize(cross(normal, dir));
  const positions: number[] = [];
  const colors: number[] = [];
  const pairs = 3;
  for (let i = 0; i < pairs; i++) {
    const t = 0.18 + (i / pairs) * 0.68;
    const axis = add(origin, mul(dir, length * t));
    const w = width * (0.55 + 0.45 * Math.sin(Math.PI * t));
    const forward = normalize(add(mul(dir, 0.45), mul(side, 0.9)));
    const leafletLength = length * (0.24 + 0.04 * i);
    for (const sign of [-1, 1]) {
      const d = normalize(add(forward, mul(side, sign * 0.95)));
      const tip = add(axis, mul(d, leafletLength));
      const baseA = add(axis, mul(side, sign * w));
      const baseB = add(axis, mul(dir, -w * 0.35));
      pushTriangle(positions, colors, baseA, baseB, tip, color);
      pushTriangle(positions, colors, baseA, tip, add(axis, mul(dir, w * 0.15)), color);
    }
  }
  const tip = add(origin, mul(dir, length));
  const left = add(origin, mul(dir, length * 0.9));
  pushTriangle(positions, colors, left, add(left, mul(side, width * 0.25)), tip, color);
  return makeGeometry(positions, colors);
}

function polygonLeaf(
  origin: Vec3,
  u: Vec3,
  v: Vec3,
  length: number,
  width: number,
  shape: string,
  color: [number, number, number],
): THREE.BufferGeometry {
  const w = Math.max(0.002, width);
  const l = Math.max(0.004, length);
  let pts: Array<[number, number]>;
  if (shape === 'linear' || shape === 'lanceolate') {
    pts = [[0, 0], [w * 0.5, l * 0.3], [0, l], [-w * 0.5, l * 0.3]];
  } else if (shape === 'triangular') {
    pts = [[0, 0], [w * 0.5, l * 0.12], [w * 0.28, l * 0.72], [0, l], [-w * 0.28, l * 0.72], [-w * 0.5, l * 0.12]];
  } else if (shape === 'fan-notched') {
    pts = [
      [0, 0],
      [-w * 0.5, l * 0.52],
      [-w * 0.2, l * 0.86],
      [0, l * 0.72],
      [w * 0.2, l * 0.86],
      [w * 0.5, l * 0.52],
    ];
  } else {
    pts = [[0, 0], [w * 0.48, l * 0.22], [w * 0.34, l * 0.66], [0, l], [-w * 0.34, l * 0.66], [-w * 0.48, l * 0.22]];
  }
  const positions: number[] = [];
  const colors: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pointsToWorld(pts[0], origin, u, v);
    const b = pointsToWorld(pts[i], origin, u, v);
    const c = pointsToWorld(pts[i + 1], origin, u, v);
    pushTriangle(positions, colors, a, b, c, color);
  }
  return makeGeometry(positions, colors);
}

function ribbonLeaf(
  origin: Vec3,
  dir: Vec3,
  normal: Vec3,
  length: number,
  width: number,
  color: [number, number, number],
): THREE.BufferGeometry {
  const u = normalize(cross(normal, dir));
  const positions: number[] = [];
  const colors: number[] = [];
  const steps = 2;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const p0 = add(origin, mul(dir, length * t0));
    const p1 = add(origin, mul(dir, length * t1));
    const w0 = width * (0.45 + 0.55 * Math.sin(Math.PI * t0));
    const w1 = width * (0.45 + 0.55 * Math.sin(Math.PI * t1));
    pushTriangle(positions, colors, add(p0, mul(u, w0)), add(p0, mul(u, -w0)), add(p1, mul(u, w1)), color);
    pushTriangle(positions, colors, add(p0, mul(u, -w0)), add(p1, mul(u, -w1)), add(p1, mul(u, w1)), color);
  }
  return makeGeometry(positions, colors);
}

function buildOrgan(
  geometryId: string,
  position: Vec3,
  normal: Vec3,
  size: number,
  colorHex: string,
): THREE.BufferGeometry | null {
  const s = Math.max(0.003, size);
  let geo: THREE.BufferGeometry;
  if (geometryId.includes('cone') && !geometryId.includes('pollen')) {
    geo = new THREE.ConeGeometry(s * 0.55, s * 1.8, 6, 1, false);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(normal));
    geo.applyQuaternion(q);
  } else if (geometryId.includes('catkin')) {
    geo = new THREE.CylinderGeometry(s * 0.22, s * 0.22, s * 2.4, 5, 1, false);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(normal));
    geo.applyQuaternion(q);
  } else if (geometryId.includes('pollen')) {
    geo = new THREE.ConeGeometry(s * 0.35, s * 1.2, 5, 1, false);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(normal));
    geo.applyQuaternion(q);
  } else {
    geo = new THREE.OctahedronGeometry(s * 0.9, 0);
  }
  geo.translate(position[0], position[1], position[2]);
  colorize(geo, hexToRgb(colorHex));
  return toPlainGeometry(geo);
}

function makeGeometry(positions: number[], colors: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function pushTriangle(
  positions: number[],
  colors: number[],
  a: Vec3,
  b: Vec3,
  c: Vec3,
  color: [number, number, number],
): void {
  positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  for (let i = 0; i < 3; i++) colors.push(color[0], color[1], color[2]);
}

function pointsToWorld(p: [number, number], origin: Vec3, u: Vec3, v: Vec3): Vec3 {
  return add(origin, add(mul(u, p[0]), mul(v, p[1])));
}

function colorize(geo: THREE.BufferGeometry, color: [number, number, number]): void {
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color[0];
    colors[i * 3 + 1] = color[1];
    colors[i * 3 + 2] = color[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function toPlainGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const plain = geo.index ? geo.toNonIndexed() : geo;
  plain.deleteAttribute('uv');
  plain.deleteAttribute('uv1');
  plain.deleteAttribute('normal');
  return plain;
}

function shadeRgb(rgb: [number, number, number], k: number): [number, number, number] {
  return [clamp(rgb[0] * k, 0, 1), clamp(rgb[1] * k, 0, 1), clamp(rgb[2] * k, 0, 1)];
}

function triangleCount(geoms: THREE.BufferGeometry[]): number {
  let n = 0;
  for (const g of geoms) n += (g.getAttribute('position')?.count ?? 0) / 3;
  return n;
}

function distance(a: Vec3, b: Vec3): number {
  return len(sub(a, b));
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
  return h;
}
