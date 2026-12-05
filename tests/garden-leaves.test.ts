import { describe, expect, it } from 'vitest';
import type { LeafParams, Vec3 } from '../src/core/types';
import { Batch } from '../src/render/crown-wood';
import { drawGardenBlade, gardenBladeCost } from '../src/render/garden-leaves';

const dir: Vec3 = [1, 0, 0], start: Vec3 = [0, 0, 0], color: Vec3 = [0.3, 0.5, 0.1];
function leaf(shapeId: string): LeafParams {
  return { shapeId, lengthM: 0.1, widthM: 0.09, petioleM: 0.012, color: '#529938' };
}
describe('garden leaf outlines', () => {
  it.each(['palmate-lobed', 'elliptic-leathery', 'narrow-lanceolate'])('%s starts on wood and costs exactly the reserved triangles', shape => {
    const b = new Batch();
    expect(drawGardenBlade(b, start, dir, dir, leaf(shape), 1, color, 1)).toBe(true);
    const mesh = b.geometry();
    try {
      const a = mesh.getAttribute('position');
      expect(a.count / 3).toBe(gardenBladeCost(shape));
      expect([a.getX(0), a.getY(0), a.getZ(0)]).toEqual(start);
      // Finite, attached facets including the stalk: never a bounding rectangle or crossed card.
      for (let i = 0; i < a.count; i += 3) {
        const ax = a.getX(i+1)-a.getX(i), ay = a.getY(i+1)-a.getY(i), az = a.getZ(i+1)-a.getZ(i);
        const bx = a.getX(i+2)-a.getX(i), by = a.getY(i+2)-a.getY(i), bz = a.getZ(i+2)-a.getZ(i);
        expect(Math.hypot(ay*bz-az*by, az*bx-ax*bz, ax*by-ay*bx)).toBeGreaterThan(1e-9);
      }
    } finally { mesh.dispose(); }
  });
  it('keeps the two deep sinuses on either side of the central maple lobe', () => {
    const b = new Batch(), l = leaf('palmate-lobed');
    drawGardenBlade(b, start, dir, dir, l, 1, color, 5);
    const g=b.geometry();
    try {
      const a=g.getAttribute('position');
      // Each fan triangle ends on the next edge vertex. Test the axial retreat after
      // the lateral lobe and before the central tip on BOTH sides of the midrib.
      for (const [outer, sinus, tip] of [[8,11,14], [19,22,25]]) {
        expect(a.getX(outer) - a.getX(sinus)).toBeGreaterThan(l.lengthM * 0.25);
        expect(a.getX(tip) - a.getX(sinus)).toBeGreaterThan(l.lengthM * 0.50);
      }
    } finally { g.dispose(); }
  });
});
