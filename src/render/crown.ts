import type { BufferGeometry } from 'three';
import type { CrownHabit, LeafAssembly, LeafParams, SpeciesPack, TreeModel, Vec3 } from '../core/types';
import { add, clamp, cross, dot, lerp, mul, normalize, perpendicular, rotateAxis, sub } from '../core/math';
import { Batch, drawWood, key, linear, mix, noise, smooth } from './crown-wood';
import { cedarFoliage } from './cedar-foliage';
import { drawGardenBlade, gardenBladeCost } from './garden-leaves';
import { gardenOrganCost } from './garden-organs';
import { CROWN_FACE_TARGET } from './peak-bloom';

const UP: Vec3 = [0, 1, 0];
const TAU = 2 * Math.PI;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
type Spray = Extract<LeafAssembly, { kind: 'spray' }>;

function frame(dir: Vec3, reference: Vec3, bank: number) {
  let side = cross(dir, reference);
  side = dot(side, side) > 1e-7 ? normalize(side) : perpendicular(dir);
  side = rotateAxis(side, dir, bank);
  return { side, up: cross(side, dir) };
}

// Sunlit and shaded leaves are not two different seasonal materials. Vary the
// irradiance coherently through each crown, then vary individual leaves a little.
const canopyTones: Record<CrownHabit, [Vec3, Vec3]> = {
  'ascending-spurs': [[0.53, 0.61, 0.64], [1.37, 1.32, 1.08]],
  'tiered-sprays':   [[0.51, 0.65, 0.67], [1.41, 1.48, 1.20]],
  'tiered-rosettes': [[0.43, 0.55, 0.59], [1.39, 1.45, 1.34]],
  'spreading-dome':  [[0.43, 0.52, 0.57], [1.62, 1.56, 1.31]],
  'light-framework': [[0.75, 0.85, 0.84], [1.71, 1.66, 1.29]],
};
function leafTint(base: Vec3, habit: CrownHabit, exposure: number, seed: number): Vec3 {
  const k = mix(...canopyTones[habit], exposure);
  const variation = 0.89 + 0.22 * noise(seed, 4);
  return [base[0] * k[0] * variation, base[1] * k[1] * variation, base[2] * k[2] * variation];
}

/** One connected petiole, from the specified insertion to the precise basal vertex of the blade. */
function petiole(out: Batch, anchor: Vec3, base: Vec3, side: Vec3, up: Vec3,
  width: number, length: number, color: Vec3, detailed: boolean): void {
  if (length <= 0) return;
  const middle = add(mix(anchor, base, 0.51), mul(up, length * 0.032));
  const a = add(middle, mul(side, width));
  if (detailed) {
    const b = sub(middle, mul(side, width));
    out.tri(anchor, a, b, color); out.tri(a, base, b, color);
  } else out.tri(anchor, a, base, color);
}

// Three silhouettes, not three colours of the same diamond. A sparse/distant
// blade keeps its attachment, cleft or shoulders and midrib; only rim facets go.
function broadBlade(out: Batch, habit: CrownHabit, anchor: Vec3, dir: Vec3, stalk: Vec3,
  leaf: LeafParams, scale: number, adult: number, color: Vec3, seed: number, detail: number, compact = false): void {
  if (drawGardenBlade(out, anchor, dir, stalk, leaf, scale, color, seed, compact)) return;
  const fan = habit === 'ascending-spurs', birch = habit === 'light-framework';
  const length = leaf.lengthM * scale;
  // The pack samples width and length separately. Keep leaves within their
  // own shape family (a fan cannot turn into a narrow tongue by chance).
  const w = leaf.widthM * scale * (1 + adult * (fan ? 0.12 : birch ? 0.04 : 0.13));
  const width = habit === 'tiered-sprays' ? leaf.widthM * scale : fan ? clamp(w, 0.83 * length, 1.72 * length) : birch
    ? clamp(w, 0.53 * length, 1.02 * length) : clamp(w, 0.32 * length, 0.70 * length);
  const { side, up } = frame(dir, UP, (noise(seed, 1) - 0.5) * (birch ? 1.76 : fan ? 1.33 : 1.45));
  const stalkL = Math.max(0, leaf.petioleM) * scale;
  const base = add(anchor, mul(stalk, stalkL));
  const dark = mul(color, birch ? 0.89 : 0.80), bright = mul(color, birch ? 1.15 : 1.13);
  petiole(out, anchor, base, side, up, Math.min(width * 0.028, length * 0.018, stalkL * 0.09),
    stalkL, mul(color, fan ? 0.83 : 0.68), detail === 2);
  const xyz = (x: number, y: number, z: number): Vec3 => [
    base[0] + x * width * side[0] + length * (y * dir[0] + z * up[0]),
    base[1] + x * width * side[1] + length * (y * dir[1] + z * up[1]),
    base[2] + x * width * side[2] + length * (y * dir[2] + z * up[2]),
  ];
  const offset = (noise(seed, 2) - 0.5) * 0.09;
  if (fan) {
    // Two rounded lobes meet well *below* the rim. The radiating, lightly
    // pleated facets all converge at the distal end of this one leaf's stalk.
    const rim: Vec3[] = [xyz(0.50, 0.59 + offset, -0.072)];
    if (detail > 0) rim.push(xyz(0.44, 0.88, -0.017));
    rim.push(xyz(0.22, 0.99, 0.015));
    if (detail === 2) rim.push(xyz(0.074, 0.95, 0.004));
    rim.push(xyz(offset, 0.64 + 0.17 * noise(seed, 3), -0.048));
    if (detail === 2) rim.push(xyz(-0.075, 0.95, 0.009));
    rim.push(xyz(-0.23, 1.00 + offset, 0.026));
    if (detail > 0) rim.push(xyz(-0.44, 0.87, -0.014));
    rim.push(xyz(-0.50, 0.60 - offset, -0.062));
    for (let j = 1; j < rim.length; j++) {
      const edge = j % 2 ? color : bright;
      out.tri(base, rim[j - 1], rim[j], dark, edge, edge);
    }
    return;
  }
  if (habit === 'tiered-sprays') {
    // If the model has supplied an isolated needle (e.g. on a young leader),
    // it is ONE linear blade, not permission to synthesize an entire spray.
    const tip = xyz(0.02, 1, -0.044), half = Math.min(0.48, 0.075 * length / Math.max(1e-6, width));
    out.tri(base, xyz(half, 0.34, 0.018), tip, dark, color, bright);
    out.tri(base, tip, xyz(-half, 0.34, -0.014), dark, bright, color);
    return;
  }
  const tip = xyz(offset, 1, birch ? -0.040 : -0.077);
  // Clockwise from the base around one half of the leaf. Each side has its
  // own outline/lighting; the two halves share the longitudinal midrib.
  for (const sign of [1, -1]) {
    const edge = sign > 0 ? color : mul(color, birch ? 1.11 : 0.89);
    const p = (x: number, y: number, z: number) => xyz(sign * x, y, z);
    const tri = (a: Vec3, b: Vec3, c: Vec3, ca: Vec3, cb: Vec3, cc: Vec3) => {
      if (sign > 0) out.tri(a, b, c, ca, cb, cc); else out.tri(a, c, b, ca, cc, cb);
    };
    if (birch) {
      const shoulder = p(0.50, 0.19 + sign * (0.036 + offset), -0.044);
      if (detail === 0) { tri(base, shoulder, tip, dark, edge, bright); continue; }
      const tooth = p(0.31, 0.61 + sign * offset, -0.023);
      if (detail === 1) {
        tri(base, shoulder, tooth, dark, edge, edge); tri(base, tooth, tip, dark, edge, bright);
      } else {
        // Oblique base, acute tip and just a few coarse serrations, only where resolvable.
        const ridge = xyz(0, 0.44, 0.035), notch1 = p(0.39, 0.36, -0.038);
        const serration = p(0.42, 0.37, -0.040), notch2 = p(0.26, 0.62, -0.020);
        const upper = p(0.285, 0.64, -0.021);
        const rim = [base, shoulder, notch1, serration, tooth, notch2, upper, tip];
        for (let j = 1; j < rim.length; j++) tri(ridge, rim[j-1], rim[j], bright, edge, edge);
      }
    } else {
      // Camphor: entire, ovate lamina. A domed midrib and reflexed acuminate
      // tip turn the leathery blade into a surface rather than a flat hexagon.
      const low = p(detail ? 0.38 : 0.46, 0.22 + sign * offset, -0.050);
      const high = p(detail ? 0.32 : 0.39, 0.72 - sign * offset, -0.061);
      if (detail === 0) {
        tri(base, p(0.50,0.38 + sign*offset,-0.04), tip, dark, edge, bright);
      } else {
        const broad = p(0.50, 0.45 + sign * offset, -0.060);
        if (detail === 1) {
          tri(base, low, broad, dark, edge, edge); tri(base, broad, tip, dark, edge, bright);
          tri(broad, high, tip, edge, edge, bright);
        } else {
          const ridge = xyz(0, 0.44, 0.045), rim = [base, low, broad, high, tip];
          for (let j = 1; j < rim.length; j++) tri(ridge, rim[j-1], rim[j], bright, edge, edge);
        }
      }
    }
  }
}

function bladeDetail(habit: CrownHabit, allowance: number, seed: number): number {
  const [low, mid, high] = habit === 'light-framework' ? [3, 5, 16] : habit==='spreading-dome' ? [3,7,10] : [5, 7, 10];
  if (allowance < mid) return noise(seed, 33) < (allowance - low) / (mid - low) ? 1 : 0;
  return noise(seed, 33) < (allowance - mid) / (high - mid) ? 2 : 1;
}

function sprayBlade(out: Batch, anchor: Vec3, parent: Vec3, leaf: Spray, branchSeed: number,
  seed: number, handed: number, adult: number, color: Vec3, rachisColor: Vec3,
  allowance: number, biologicalPairs: number, canopyView: boolean): number {
  if (leaf.lengthM <= 0 || leaf.leaf.lengthM <= 0) return 0;
  // One small deciduous lateral, attached at t. Its orientation is relative to
  // the supporting twig; neighbouring insertions occupy opposite sides of it.
  const branchPlane = frame(parent, UP, (noise(branchSeed, 51) - 0.5) * 1.42);
  const forward = normalize(add(mul(parent, 0.36 + 0.27 * noise(seed, 10)),
    add(mul(branchPlane.side, handed * (0.88 + 0.09 * noise(seed, 11))), mul(branchPlane.up, 0.13 * (noise(seed, 12) - 0.5)))));
  const { side, up } = frame(forward, branchPlane.up, (noise(seed, 13) - 0.5) * 0.88);
  const length = Math.min(Math.max(leaf.lengthM, 0.49), leaf.lengthM * lerp(1, 2.30, adult));
  const needleL = Math.min(0.38 * length, leaf.leaf.lengthM * lerp(1, 3.65, adult));
  const droop = 0.025 + 0.10 * noise(seed, 14), curve = (noise(seed, 15) - 0.5) * 0.12;
  const tipWidth = Math.min(length * 0.009, Math.max(needleL * 0.035, leaf.leaf.widthM * (0.42 + 0.71 * adult)));
  const at = (t: number) => add(anchor, add(mul(forward, length * t),
    add(mul(up, length * (0.095 * t * (1 - t) - droop * t * t)), mul(side, length * curve * t * t))));
  const tip = at(1);
  // From across a 30m tree, an adjacent set of needles projects to one lobe.
  // Keep the two ranks and deep cuts with six facets on this actual branchlet,
  // instead of dropping most of the lower whorl to pay for subpixel outlines.
  if (adult>0.48 && (allowance<9.4 || canopyView)) {
    const L=length*(1+0.22*adult), width=L*(0.38+0.08*noise(seed,19));
    const along=(t: number)=>add(at(t),mul(forward,(L-length)*t));
    const end=along(1), center=along(0.51), tint=mul(color,1.15);
    for (const sign of [-1,1]) {
      const p=add(along(0.38),mul(side,sign*width)), notch=add(center,mul(side,sign*width*0.31));
      const last=add(along(0.76),mul(side,sign*width*0.65));
      if (sign>0) { out.tri(anchor,p,notch,color,tint,color); out.tri(anchor,notch,end,color,color,tint); out.tri(notch,last,end,color,tint,tint); }
      else { out.tri(anchor,notch,p,color,color,tint); out.tri(anchor,end,notch,color,tint,color); out.tri(notch,end,last,color,tint,tint); }
    }
    return 4;
  }
  const natural = clamp(Math.round(leaf.lengthM / Math.max(0.001, leaf.leaf.widthM * 3.7)), 3, biologicalPairs);
  const ideal = Math.min(natural, Math.round(lerp(biologicalPairs, 7 + 3 * noise(seed, 16), adult)));
  // At canopy resolution a rank is an attached group of adjacent needles. Size
  // follows THIS lateral and the unresolved needle count, not tree height in metres.
  // The opposing groups still leave open, deeply cut slots between them. A young
  // or isolated spray resolves towards individual, millimetre-wide physical needles.
  const coarse = adult * lerp(1, 0.30, smooth(17, 37, allowance)*(1-adult)**2);
  const pairs = Math.max(3, Math.min(ideal, Math.floor((allowance - 1) / 3)));
  const extra = clamp((allowance - (3 * pairs + 1)) / (2 * pairs), 0, 1);
  const dark = mul(color, 0.82), light = mul(color, 1.14), stem = mix(color, rachisColor, 0.15);
  // Alternating edges form a single slender, tapering triangle strip. Every
  // opposing pair below shares an EXACT axis vertex (also after Float32 packing).
  // A coarse needle costs one triangle, a close needle two; neither is a disconnected card.
  let prev = anchor, last = add(at(0.033), mul(side, tipWidth));
  for (let j = 0; j <= pairs; j++) {
    const k = key(seed, j + 41);
    const t = 0.075 + 0.86 * (j + 0.40 + 0.16 * (noise(k, 1) - 0.5)) / pairs;
    const edgeSign = j % 2 ? 1 : -1;
    const node = j === pairs ? tip : add(at(t), mul(side, edgeSign * tipWidth * (1 - 0.80 * t)));
    if (j % 2) out.tri(prev, node, last, stem); else out.tri(prev, last, node, stem);
    prev = last; last = node;
    if (j === pairs) break;
    const tangent = normalize(add(forward, add(mul(up, 0.095 * (1 - 2*t) - 2*droop*t), mul(side, 2*curve*t))));
    const section = frame(tangent, up, (t - 0.42) * 0.38);
    const compressed = clamp(natural / pairs, 1, 7) - 1;
    const hand = Math.min(0.38 * length, needleL * (1 + coarse * compressed * 0.82));
    const size = hand * (0.40 + 0.60 * Math.sin(Math.PI * (0.12 + 0.83 * t))) * (0.90 + 0.16 * noise(k, 2));
    for (const sign of [-1, 1]) {
      const away = normalize(add(mul(section.side, sign),
        add(mul(tangent, 0.19 + 0.43*t), mul(section.up, 0.14 + 0.18 * (noise(k, sign + 5) - 0.5)))));
      const end = add(node, add(mul(away, size), mul(section.up, -size * (0.09 + 0.13*t))));
      if (coarse > 0.65 && extra < 0.2) {
        // This wedge represents adjacent needles: bind both ends of its short
        // base to the preceding rachis edge. Reverse winding across the axis.
        const back = mix(node, prev, 0.74 + 0.14 * noise(k, sign + 8));
        if (sign > 0) out.tri(back, node, end, dark, color, light);
        else out.tri(node, back, end, color, dark, light);
        continue;
      }
      const wideDir = normalize(cross(away, section.up));
      const individualW = leaf.leaf.widthM * lerp(1, 3.5, adult);
      const width = Math.min(size * lerp(0.24, 0.66, coarse), individualW * (1 + compressed * (0.48 + 1.84 * coarse)), 0.55 * length / pairs);
      const shoulder = add(mix(node, end, 0.36), mul(section.up, size * 0.035));
      if (noise(k, sign + 18) < extra) {
        out.tri(node, add(shoulder, mul(wideDir, width * 0.52)), end, dark, color, light);
        out.tri(node, end, sub(shoulder, mul(wideDir, width * 0.48)), dark, light, color);
      } else out.tri(node, add(shoulder, mul(wideDir, width)), end, dark, color, light);
    }
  }
  return 2 * pairs; // Real, drawn needle/representative blade units. The rachis is NOT a leaf face.
}

/** Only when the minimum outline cost exceeds the whole-tree budget: stratify by
 * supporting axis, then segment, then leaf. Keep an entire sampled fascicle, never
 * half its fans. Scores use local paths/positions rather than global array order. */
function representatives(model: TreeModel, w: ReturnType<typeof drawWood>, groups: Map<number, number[]>,
  maxUnits: number, opposite = false): Uint8Array {
  const partner = new Map<number, number>();
  const byAxis = new Map<number, number[]>(), pq: { i: number; rank: number }[] = [];
  for (const id of groups.keys()) {
    let axis = byAxis.get(w.chain[id]);
    if (!axis) byAxis.set(w.chain[id], axis = []);
    axis.push(id);
  }
  const score = (i: number) => key(w.seed[model.leaves[i].segmentId], Math.round(model.leaves[i].t * 1048576));
  for (const [chain, axis] of byAxis) {
    axis.sort((a, b) => key(w.seed[a], 63) - key(w.seed[b], 63));
    for (let j = 0; j < axis.length; j++) {
      const members = groups.get(axis[j])!;
      // A pair is emitted consecutively at exactly the same node by oppositeLeaves.
      // Sample the node once; never clip away just one side to meet the budget.
      const group = (opposite ? members.filter((first, k) => {
        if (k % 2) return false;
        partner.set(first, members[k + 1]);
        return true;
      }) : members.slice()).sort((a, b) => score(a) - score(b));
      for (let k = 0; k < group.length; k++) {
        const rank = k === 0 ? j === 0 ? noise(chain, 78) : 1 + (j - 1 + noise(w.seed[axis[j]], 78)) / (axis.length - 1)
          : 2 + (k - 1 + noise(score(group[k]), 78)) / (group.length - 1);
        pq.push({ i: group[k], rank });
      }
    }
  }
  pq.sort((a, b) => a.rank - b.rank);
  const keep = new Uint8Array(model.leaves.length);
  for (const { i } of pq) {
    const l = model.leaves[i], units = opposite ? 2 : l.kind === 'fascicle' ? l.count : 1;
    if (units > maxUnits) continue;
    keep[i] = 1; maxUnits -= units;
    if (opposite) keep[partner.get(i)!] = 1;
    if (maxUnits < 1) break;
  }
  return keep;
}

/** Batch only modelled, living supports and their attached foliage; organs are merged by the caller. */
export function crownMeshes(model: TreeModel, spec: SpeciesPack, habit: CrownHabit,
  leafColor: string, showLeaves: boolean, reserveActiveOrgans?: (woodTriangles: number) => number): { wood: BufferGeometry; blades?: BufferGeometry; leafFaces: number } {
  const wood = new Batch(), w = drawWood(wood, model, spec, habit);
  const activeReserve = reserveActiveOrgans?.(wood.triangles);
  if (!showLeaves || !model.leaves.length) return { wood: wood.geometry(), leafFaces: 0 };
  const base = linear(leafColor);
  const {flower, fruit} = spec.reproductive.geometry;
  const reservePerSite = Math.max(gardenOrganCost(flower) ?? 20, gardenOrganCost(fruit) ?? 20);
  const budget = Math.max(0, CROWN_FACE_TARGET - wood.triangles - (activeReserve ?? model.organs.length * reservePerSite));
  if (habit === 'tiered-rosettes') {
    return { wood:wood.geometry(), ...cedarFoliage(model,w,budget,(light,seed)=>leafTint(base,habit,light,seed)) };
  }
  const blades = new Batch(), rachisColor = linear('#936541');
  const h = Math.max(0.01, model.stats.heightM), radius = Math.max(0.01, model.stats.crownWidthM * 0.5);
  const adult = smooth(1.1, habit === 'tiered-sprays' ? 21 : 16, h);
  const scale = lerp(1, habit === 'ascending-spurs' ? 4.60 : habit === 'light-framework' ? 3.80 : 5.15, adult);
  const root = model.segments.find(s => s.parentId < 0)?.start ?? [0, 0, 0];
  let units = 0;
  const byTwig = new Map<number, number[]>(), spraysByTwig = new Map<number, number[]>();
  const slots = new Uint32Array(model.leaves.length);
  for (let i = 0; i < model.leaves.length; i++) {
    const l = model.leaves[i];
    if (!w.alive[l.segmentId]) continue;
    units += l.kind === 'fascicle' ? l.count : 1;
    let group = byTwig.get(l.segmentId);
    if (!group) byTwig.set(l.segmentId, group = []);
    group.push(i);
    if (l.kind === 'spray') {
      let sprays = spraysByTwig.get(l.segmentId);
      if (!sprays) spraysByTwig.set(l.segmentId, sprays = []);
      sprays.push(i);
    }
  }
  for (const group of spraysByTwig.values()) {
    group.sort((a,b) => model.leaves[a].t - model.leaves[b].t || (model.leaves[a] as Spray).lengthM - (model.leaves[b] as Spray).lengthM);
    group.forEach((index, slot) => { slots[index] = slot; });
  }
  // Most trees keep every assembly. In very dense mature crowns the LOD samples
  // only actual supports, preferring coverage of different shoots over extra leaves
  // on the same one. Shape/anchors/counts never change when switching seasons.
  const minCost = habit === 'tiered-sprays' ? (adult>0.48?6:13) : habit === 'ascending-spurs' ? 5 : 3;
  const compact = spec.leaves.shape === 'elliptic-leathery' && !!spec.reproductive.peakBloom &&
    (activeReserve ?? 0) > 0.15 * (CROWN_FACE_TARGET - wood.triangles) && units * gardenBladeCost(spec.leaves.shape)! > budget;
  const gardenCost = gardenBladeCost(spec.leaves.shape, compact);
  const maxUnits = Math.max(1, Math.floor(budget / (gardenCost ?? minCost)));
  const opposite = spec.leaves.arrangement === 'opposite' && spec.shoots.leafAssembly === 'single';
  const keep = units > maxUnits ? representatives(model, w, byTwig, maxUnits, opposite) : undefined;
  const allowance = budget / Math.max(1, Math.min(units, maxUnits));
  const biologicalPairs = Math.max(3, Math.round((spec.shoots.assemblyLeafCount.min + spec.shoots.assemblyLeafCount.max) / 4));
  let leafFaces = 0;
  for (let i = 0; i < model.leaves.length; i++) {
    const l = model.leaves[i], id = l.segmentId;
    if (!w.alive[id] || (keep && !keep[i]) || l.leaf.lengthM <= 0 || l.leaf.widthM <= 0) continue;
    const seg = model.segments[id], t = clamp(l.t, 0, 1), anchor = mix(seg.start, seg.end, t), axial = w.dir[id];
    const seed = key(w.seed[id], Math.round(t * 1048576));
    const dx = anchor[0] - root[0], dz = anchor[2] - root[2];
    const y = clamp((anchor[1] - model.stats.crownBaseM) / Math.max(0.1, h - model.stats.crownBaseM), 0, 1);
    const layer = habit === 'tiered-sprays' ? 1.03 - 0.80*y : 0.51 + 0.49*Math.sin(Math.PI*y);
    const edge = clamp(Math.hypot(dx, dz) / (radius * layer), 0, 1);
    const sun = clamp((0.82*dx + 0.57*dz) / radius, -1, 1);
    const exposure = clamp(0.07 + 0.51*edge + 0.25*y + 0.16*seg.lightAtBirth + 0.095*sun, 0, 1);
    if (l.kind === 'spray') {
      const slot = slots[i];
      // Jitter follows the actual insertion. Only coincident members of an
      // opposite pair need a local tie-break; later unrelated leaves cannot re-seed it.
      const group = spraysByTwig.get(id)!;
      const coincident = (slot > 0 && model.leaves[group[slot - 1]].t === t) ||
        (slot + 1 < group.length && model.leaves[group[slot + 1]].t === t);
      const k = coincident ? key(seed, slot & 1) : seed;
      leafFaces += sprayBlade(blades, anchor, axial, l, w.chain[id], k,
        (slot + (w.seed[id] & 1)) % 2 ? -1 : 1, adult, leafTint(base, habit, exposure, k), rachisColor,
        allowance, biologicalPairs, units>=380);
    } else if (l.kind === 'single') {
      // This is a world direction, not Euler angles and not the supporting twig's tangent.
      const dir = dot(l.rotation, l.rotation) > 1e-10 ? normalize(l.rotation) : axial;
      const stalk = normalize(add(dir, mul(UP, 0.14)));
      broadBlade(blades, habit, anchor, dir, stalk, l.leaf, scale, adult, leafTint(base, habit, exposure, seed), seed,
        bladeDetail(habit, allowance, seed), compact);
      leafFaces++;
    } else {
      const basis = perpendicular(axial), phase = noise(seed, 2) * TAU;
      for (let j = 0; j < l.count; j++) {
        const k = key(seed, j), az = phase + GOLDEN_ANGLE*j + 0.21 * (noise(k, 11) - 0.5);
        const a = clamp(l.spreadDeg * Math.PI / 180 * (0.76 + 0.37 * noise(k, 12)), 0.47, 1.60);
        const radial = rotateAxis(basis, axial, az);
        const stalk = normalize(add(mul(axial, Math.cos(a)), mul(radial, Math.sin(a))));
        const dir = normalize(add(add(mul(stalk, 0.81), mul(radial, 0.40)), mul(UP, -0.18 - 0.14 * noise(k, 13))));
        broadBlade(blades, habit, anchor, dir, stalk, l.leaf, scale * (0.89 + 0.20*noise(k, 14)), adult,
          leafTint(base, habit, exposure, k), k, bladeDetail(habit, allowance, k));
        leafFaces++;
      }
    }
  }
  return { wood: wood.geometry(), blades: leafFaces ? blades.geometry() : undefined, leafFaces };
}
