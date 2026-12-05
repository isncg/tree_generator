import { add, clamp, cross, dot, mul, normalize, perpendicular, rotateAxis, sub } from '../core/math';
import type { LeafParams, Vec3 } from '../core/types';
import { Batch, noise } from './crown-wood';

type Outline = { edge: [number, number][]; aspect: [number, number]; fold: number };
// One half of the actual outline (lateral width, axial length), from base to apex.
// On the maple, the two sinuses are retained even at whole-crown resolution.
const outlines: Record<string, Outline | undefined> = {
  'palmate-lobed':    { edge: [[0.48, 0.22], [0.21, 0.25], [0.39, 0.74], [0.10, 0.44]], aspect: [0.84, 1.32], fold: 0.035 },
  'elliptic-leathery': { edge: [[0.34, 0.16], [0.50, 0.43], [0.32, 0.78]], aspect: [0.28, 0.55], fold: 0.064 },
  'narrow-lanceolate': { edge: [[0.48, 0.34], [0.28, 0.69]], aspect: [0.13, 0.32], fold: 0.042 },
};

// Four lamina facets still show a broad shoulder, tapered ends and the midrib.
// Save rim subdivisions before discarding opposite pairs in dense evergreen bloom.
const compactEllipse: Outline = { ...outlines['elliptic-leathery']!, edge: [[0.49, 0.31], [0.40, 0.72]] };
const outlineFor = (shape: string, compact: boolean) => compact && shape === 'elliptic-leathery' ? compactEllipse : outlines[shape];
export function gardenBladeCost(shape: string, compact = false): number | undefined {
  const outline = outlineFor(shape, compact);
  return outline && 1 + 2 * outline.edge.length; // connected petiole + lamina
}

/** Draw the specified blade, not the default blade of its supporting crown habit. */
export function drawGardenBlade(out: Batch, anchor: Vec3, dir: Vec3, stalk: Vec3, leaf: LeafParams,
  scale: number, color: Vec3, seed: number, compact = false): boolean {
  const shape = outlineFor(leaf.shapeId, compact);
  if (!shape) return false;
  const length = leaf.lengthM * scale;
  const width = length * clamp(leaf.widthM / leaf.lengthM, ...shape.aspect);
  const ref = cross(dir, [0, 1, 0]);
  const side = rotateAxis(dot(ref, ref) > 1e-8 ? normalize(ref) : perpendicular(dir), dir, (noise(seed, 1) - 0.5) * 1.2);
  const up = cross(side, dir), stalkLength = leaf.petioleM * scale;
  const base = add(anchor, mul(stalk, stalkLength));
  const tip = add(base, add(mul(dir, length), mul(up, -0.045 * length)));
  const dark = mul(color, 0.79), bright = mul(color, 1.12);
  if (stalkLength > 0) {
    const middle = sub(add(anchor, mul(stalk, stalkLength * 0.50)), mul(side, Math.min(0.035 * length, 0.095 * stalkLength)));
    out.tri(anchor, middle, base, dark, dark, color);
  }
  for (const hand of [1, -1]) {
    const edgeColor = hand > 0 ? color : bright;
    let previous: Vec3 | undefined;
    for (const [x, y] of shape.edge) {
      const vertex = add(base, add(mul(dir, length * y), add(mul(side, hand * width * x), mul(up, -shape.fold * length * Math.sin(Math.PI * y)))));
      if (previous) {
        if (hand > 0) out.tri(base, previous, vertex, dark, edgeColor, edgeColor);
        else out.tri(base, vertex, previous, dark, edgeColor, edgeColor);
      }
      previous = vertex;
    }
    if (hand > 0) out.tri(base, previous!, tip, dark, edgeColor, bright);
    else out.tri(base, tip, previous!, dark, bright, edgeColor);
  }
  return true;
}
