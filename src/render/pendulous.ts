import { BufferGeometry, Float32BufferAttribute, Color } from 'three';
import type { PendulousCrown, SpeciesPack, TreeModel, Vec3 } from '../core/types';
import { add, clamp, cross, dot, lerp, mul, normalize, perpendicular, sub } from '../core/math';
import { fnv1a32 } from '../core/rng';

/** Non-indexed wood and blade batches, with the same attributes as the shared organ pass. */
export function pendulousMeshes(model: TreeModel, spec: SpeciesPack, habit: PendulousCrown, leafColor: string, showLeaves: boolean) {
  const wood = new Batch(), blades = new Batch();
  const bark = new Color(spec.bark.color), twig = new Color(habit.twigColor), base = new Color(leafColor);
  const tint = new Color();
  const height = model.stats.heightM, radius = model.stats.crownWidthM * 0.5;
  const continuation = new Int32Array(model.segments.length).fill(-1);
  for (const s of model.segments) if (s.parentId >= 0 && model.segments[s.parentId].order === s.order) continuation[s.parentId] = s.id;
  const rings: Vec3[][] = [];
  for (const s of model.segments) {
    const p = model.segments[s.parentId], next = model.segments[continuation[s.id]];
    // A two-sided strip suffices for a millimetre twig; use solid, shared
    // rings for the load-bearing limbs (the material is double sided).
    const sides = [9, 7, 5, 3, 2][s.order];
    const boost = [1.14, 1.13, 1.1, 1.13, 1.55][s.order];
    const dir = normalize(sub(s.end, s.start));
    const tangent = next ? normalize(add(dir, normalize(sub(next.end, next.start)))) : dir;
    const start = p?.order === s.order ? rings[p.id] : ring(s.start, dir, s.radiusStart * boost, sides);
    // Transport the first spoke into the next ring, so neighbouring segments share
    // vertices instead of leaving seams or twisting the narrow whips into ribbons.
    const end = ring(s.end, tangent, s.radiusEnd * boost, sides, sub(start[0], s.start));
    rings[s.id] = end;
    const hash = fnv1a32(s.path);
    tint.copy(bark).lerp(twig, [0, 0.03, 0.13, 0.52, 0.91][s.order]).multiplyScalar(0.86 + 0.18*(hash % 13)/12);
    for (let k = 0; k < (sides === 2 ? 1 : sides); k++) {
      const n = (k+1)%sides;
      wood.tri(start[k], start[n], end[n], tint);
      wood.tri(start[k], end[n], end[k], tint);
    }
  }
  let leafFaces = 0;
  if (showLeaves) {
    for (const l of model.leaves) {
      if (l.kind !== 'single') continue;
      const s = model.segments[l.segmentId];
      const pos = add(s.start, mul(sub(s.end, s.start), l.t));
      const dir = normalize(l.rotation);
      const side = normalize(cross(dir, [0, 1, 0]));
      // At whole-tree scale one blade represents a few neighbouring leaves. Its
      // base is on the shoot; no displaced sleeves, random volume cards or fillers.
      const scale = lerp(1.0, 3.00, clamp(height/12, 0, 1));
      const length = l.leaf.lengthM * scale, width = l.leaf.widthM * scale * 2.12;
      const mid = add(pos, mul(dir, length * 0.38));
      const tip = add(add(pos, mul(dir, length)), [0, -0.12 * length, 0]);
      const exposure = clamp(0.50*pos[1]/height + 0.5*Math.hypot(pos[0],pos[2])/Math.max(0.1,radius), 0, 1);
      const shade = (0.54 + 0.89 * exposure) * (0.82 + 0.32 * l.t);
      tint.copy(base).multiplyScalar(shade);
      // The shaded side is important at the crown's rim. In the dense core
      // a single tapered blade reads the same at normal viewing distance.
      if (exposure > 0.75 || height < 6) {
        const left = add(mid, mul(side, -width*0.5)), right = add(mid, mul(side, width*0.5));
        blades.tri(pos, left, tip, tint); blades.tri(pos, tip, right, tint);
      } else {
        blades.tri(pos, add(mid, mul(side, l.t < 0.5 ? -width : width)), tip, tint);
      }
      leafFaces++;
    }
  }
  return { wood: wood.geometry(), blades: leafFaces ? blades.geometry() : undefined, leafFaces };
}

function ring(center: Vec3, axis: Vec3, r: number, sides: number, previous?: Vec3): Vec3[] {
  const u = previous ? normalize(sub(previous, mul(axis, dot(axis, previous)))) : perpendicular(axis);
  const v = normalize(cross(axis, u));
  return Array.from({length: sides}, (_, i) => {
    const a = i * 2*Math.PI / sides;
    return add(center, add(mul(u, r*Math.cos(a)), mul(v, r*Math.sin(a))));
  });
}

class Batch {
  private positions: number[] = [];
  private colors: number[] = [];
  tri(a: Vec3, b: Vec3, c: Vec3, col: Color) {
    this.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(col.r, col.g, col.b);
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    return g;
  }
}
