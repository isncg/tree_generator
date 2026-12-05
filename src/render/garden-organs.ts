import { BufferAttribute, BufferGeometry } from 'three';
import { add, cross, mul, normalize, perpendicular } from '../core/math';
import type { Vec3 } from '../core/types';
import { linear, mix } from './crown-wood';

const UP: Vec3 = [0, 1, 0], ROOT: Vec3 = [0, 0, 0];
const TAU = Math.PI * 2;
type Ink = 'body' | 'shade' | 'rim' | 'petal' | 'stalk' | 'pollen' | 'blush';
type Tri = (a: Vec3, b: Vec3, c: Vec3, ca: Ink, cb?: Ink, cc?: Ink) => void;

// Author topology once, in units of the pack's flower diameter, fruit length
// or cone height. The origin is the insertion on the shoot, never the centroid.
function form(lateral: boolean, draw: (tri: Tri) => void) {
  const points: Vec3[] = [], inks: Ink[] = [];
  draw((a, b, c, ca, cb = ca, cc = ca) => { points.push(a, b, c); inks.push(ca, cb, cc); });
  return { lateral, points, inks };
}

function stalk(tri: Tri, a: Vec3, b: Vec3, width: number, folded = true) {
  const axis = normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), side = perpendicular(axis);
  const mid = mul(add(a, b), 0.5);
  tri(a, add(mid, mul(side, width)), b, 'stalk');
  if (folded) tri(a, b, add(mid, mul(cross(axis, side), width)), 'stalk');
}

function whorl(center: Vec3, axis: Vec3) {
  axis = normalize(axis);
  const u = perpendicular(axis), v = cross(axis, u);
  return (angle: number, radius: number, depth: number) => add(center,
    add(mul(axis, depth), add(mul(u, radius * Math.cos(angle)), mul(v, radius * Math.sin(angle)))));
}

function mapleFlower(tri: Tri) {
  const fork: Vec3 = [0, -0.44, 0.14];
  stalk(tri, ROOT, fork, 0.045);
  // Two nodding flowers in a corymb. A pale nectar disc sits inside five
  // pointed, red sepals; the pedicel joins the underside of that same disc.
  for (const sign of [-1, 1]) {
    const p = whorl([sign * 0.53, -1.04 + 0.07 * sign, 0.25], [0.42 * sign, -0.77, 0.52]);
    const disc = Array.from({ length: 5 }, (_, i) => p(TAU * i / 5, 0.16, 0));
    stalk(tri, fork, disc[0], 0.032, false);
    for (let i = 1; i < 4; i++) tri(disc[0], disc[i], disc[i + 1], 'petal', 'pollen', 'petal');
    for (let i = 0; i < 5; i++) tri(disc[i], p(TAU * (i + 0.5) / 5, 0.50, 0.11), disc[(i + 1) % 5], 'shade', 'body', 'body');
  }
}

/** The whole terminal corymb, not just its distal pair. Ten nodding florets
 * share a peduncle and five forks. Units still refer to ONE corolla diameter. */
function mapleCorymb(tri: Tri, compact: boolean) {
  const joint: Vec3 = [0.12, -2.0, 0.55];
  stalk(tri, ROOT, joint, 0.07, !compact);
  for (let i = 0; i < 5; i++) {
    const a = TAU*i/5;
    const fork: Vec3 = [1.02*Math.cos(a), -3.30 + 0.21*Math.sin(2*a), 0.6+1.02*Math.sin(a)];
    stalk(tri, joint, fork, 0.045, false);
    for (const sign of [-1, 1]) {
      const theta = a+sign*0.26, r = sign > 0 ? 2.18 : 1.42, x = Math.cos(theta), z = Math.sin(theta);
      const p = whorl([r*x, -4.94+0.28*sign+0.16*Math.cos(2*a), 0.6+r*z], [0.6*x, -0.88, 0.6*z]);
      if (compact) {
        // At whole-tree scale keep all ten individually attached corollas and
        // their air gaps. Resolve the five sepals on the fixed detailed sites.
        const rim = [p(0,0.46,0.02), p(TAU/4,0.5,0.09), p(TAU/2,0.46,0.03), p(-TAU/4,0.5,0.09)];
        stalk(tri, fork, rim[0], 0.033, false);
        tri(rim[0],rim[1],rim[2],'body','body','pollen'); tri(rim[0],rim[2],rim[3],'body','pollen','shade');
      } else {
        const disc = Array.from({length:5}, (_,j) => p(TAU*j/5,0.16,0));
        stalk(tri, fork, disc[0], 0.033, false);
        for (let j=1; j<4; j++) tri(disc[0],disc[j],disc[j+1],'petal','pollen','petal');
        for (let j=0; j<5; j++) tri(disc[j],p(TAU*(j+0.5)/5,0.50,0.11),disc[(j+1)%5],'shade','body','body');
      }
    }
  }
}

function samaras(tri: Tri) {
  const joint: Vec3 = [0, -0.44, 0.11];
  stalk(tri, ROOT, joint, 0.025);
  for (const sign of [-1, 1]) {
    const p = (x: number, y: number, z: number): Vec3 => [sign * x, y, z];
    const face: Tri = (a, b, c, ca, cb = ca, cc = ca) => {
      if (sign > 0) tri(a, b, c, ca, cb, cc); else tri(a, c, b, ca, cc, cb);
    };
    // Each swollen nutlet shares an edge with its swept, thin papery wing.
    const back = p(0.12, -0.48, 0.24), belly = p(0.11, -0.65, 0.07), root = p(0.23, -0.54, 0.13);
    face(joint, back, belly, 'shade'); face(joint, root, back, 'body');
    face(joint, belly, root, 'shade'); face(back, root, belly, 'rim');
    const lead = p(0.69, -0.63, 0.23), tip = p(0.95, -0.80, 0.21);
    const edge = p(0.81, -0.97, 0.11), heel = p(0.47, -0.87, 0.045);
    face(root, lead, tip, 'shade', 'rim', 'rim'); face(root, tip, edge, 'body', 'rim', 'body');
    face(root, edge, heel, 'body', 'body', 'rim'); face(root, heel, belly, 'shade', 'rim', 'shade');
  }
}

function osmanthusFlowers(tri: Tri) {
  const fork: Vec3 = [0, 0.27, 0];
  stalk(tri, ROOT, fork, 0.055);
  // One axil, three short pedicels. Each tiny corolla opens in its own plane;
  // its four blunt lobes flare from a common golden throat.
  for (let i = 0; i < 3; i++) {
    const a = TAU * i / 3, x = Math.cos(a), z = Math.sin(a);
    const mouth: Vec3 = [0.57 * x, 0.77 + 0.08 * i, 0.57 * z];
    const p = whorl(mouth, [0.65 * x, 1, 0.65 * z]);
    stalk(tri, fork, mouth, 0.033);
    for (let j = 0; j < 4; j++) {
      const angle = TAU * j / 4 + a;
      tri(mouth, p(angle - 0.46, 0.48, 0.085), p(angle + 0.46, 0.48, 0.105), 'pollen', 'body', 'petal');
    }
  }
}

function peachBlossom(tri: Tri) {
  const throat: Vec3 = [0, 0.16, 0], p = whorl(throat, UP);
  stalk(tri, ROOT, throat, 0.065);
  // Adjacent petals meet at the sinus; their broad outer rims remain distinct.
  const sinus = Array.from({ length: 5 }, (_, i) => p(TAU * (i - 0.5) / 5, 0.28, 0.065));
  for (let i = 0; i < 5; i++) {
    const a = TAU * i / 5, left = p(a - 0.29, 0.50, 0.145), right = p(a + 0.29, 0.50, 0.155);
    tri(throat, sinus[i], left, 'shade', 'body', 'petal'); tri(throat, left, right, 'shade', 'petal', 'petal');
    tri(throat, right, sinus[(i + 1) % 5], 'shade', 'petal', 'body');
  }
  for (let i = 0; i < 3; i++) {
    const a = TAU * i / 3;
    tri(throat, p(a - 0.24, 0.12, 0.14), p(a + 0.24, 0.10, 0.16), 'body', 'pollen', 'pollen');
  }
}

// Crown-scale forms remove tiny folds and stamens, not sites, reach or petals.
function peachOutline(tri: Tri) {
  const throat: Vec3 = [0, 0.16, 0], p = whorl(throat, UP);
  stalk(tri, ROOT, throat, 0.065, false);
  for (let i = 0; i < 5; i++) {
    const a = TAU * i / 5, left = p(a - 0.30, 0.50, 0.145), right = p(a + 0.30, 0.50, 0.155);
    tri(throat, left, right, 'shade', 'petal', 'petal');
    tri(throat, right, p(a + Math.PI / 5, 0.30, 0.065), 'shade', 'petal', 'body');
  }
}

function osmanthusOutline(tri: Tri) {
  for (let i = 0; i < 3; i++) {
    const a = TAU * i / 3, x = Math.cos(a), z = Math.sin(a);
    const mouth: Vec3 = [0.57 * x, 0.77 + 0.08 * i, 0.57 * z], p = whorl(mouth, [0.65*x, 1, 0.65*z]);
    stalk(tri, ROOT, mouth, 0.033, false);
    for (let j = 0; j < 4; j++) {
      const angle = a + TAU*j/4;
      tri(mouth, p(angle-0.53, 0.48, 0.085), p(angle+0.53, 0.48, 0.105), 'pollen', 'body', 'petal');
    }
  }
}

type Painted = { p: Vec3; ink: Ink };
const painted = (p: Vec3, ink: Ink): Painted => ({ p, ink });
function ring(n: number, y: number, radius: number, twist: number, z: number, ink: Ink) {
  return Array.from({ length: n }, (_, i) => {
    const a = TAU * i / n + twist;
    return painted([radius * Math.sin(a), y, z + radius * Math.cos(a)], ink);
  });
}

// Close and stitch two ordered rings. Allow a different number of shoulder
// and belly vertices so the peach can spend a vertex on its suture, not a pole.
function body(tri: Tri, bottom: Painted, low: Painted[], high: Painted[], top: Painted, scales = false) {
  const face = (a: Painted, b: Painted, c: Painted) => tri(a.p, b.p, c.p, a.ink, b.ink, c.ink);
  const n = low.length, m = high.length;
  for (let i = 0; i < n; i++) face(bottom, low[(i + 1) % n], low[i]);
  for (let i = 0; i < m; i++) face(high[i], high[(i + 1) % m], top);
  let i = 0, j = 0;
  while (i < n || j < m) {
    const a = low[i % n], b = high[j % m];
    if ((i + 1) * m <= (j + 1) * n) {
      const next = low[++i % n];
      if (scales) tri(a.p, next.p, b.p, 'body', 'rim', 'shade'); else face(a, next, b);
    } else {
      face(a, high[++j % m], b);
    }
  }
}

function peach(tri: Tri) {
  const socket: Vec3 = [0, -0.30, 0.06];
  stalk(tri, ROOT, socket, 0.032);
  // Two cheeks rise above the stem socket; their shared meridian is recessed
  // and darker. Only the sunward cheek carries the red blush.
  const shoulder = [painted([0, -0.31, 0.26], 'shade'), painted([0.36, -0.20, 0.38], 'blush'),
    painted([0.46, -0.35, -0.25], 'blush'), painted([-0.30, -0.30, -0.42], 'body'), painted([-0.38, -0.22, 0.37], 'rim')];
  const belly = [painted([0, -0.79, 0.33], 'shade'), painted([0.45, -0.68, 0.17], 'blush'),
    painted([0.08, -0.79, -0.40], 'body'), painted([-0.44, -0.69, -0.04], 'body')];
  body(tri, painted([0.015, -1.05, 0.07], 'body'), belly, shoulder, painted(socket, 'shade'));
}

function olive(tri: Tri) {
  const socket: Vec3 = [0, -0.27, 0.14];
  stalk(tri, ROOT, socket, 0.035);
  body(tri, painted([0, -1.27, 0.14], 'shade'), ring(4, -1.00, 0.24, 0, 0.14, 'body'),
    ring(4, -0.58, 0.29, TAU / 12, 0.14, 'rim'), painted(socket, 'body'));
}

function cedarCone(tri: Tri, seed: boolean) {
  // A blunt shoulder and twisted belt of woody scale edges versus a slender
  // pollen spike. Both grow upwards even on a downturned cedar bough.
  const n = seed ? 5 : 4;
  body(tri, painted(ROOT, 'shade'), ring(n, 0.22, seed ? 0.37 : 0.145, 0, 0, 'body'),
    ring(n, seed ? 0.87 : 0.69, seed ? 0.32 : 0.11, Math.PI / n, 0, 'rim'), painted([0, 1, 0], 'body'), seed);
}

const forms = new Map([
  ['maple-flower', form(false, mapleFlower)], ['paired-samara', form(false, samaras)],
  ['maple-corymb', form(false, tri => mapleCorymb(tri, false))],
  ['osmanthus-flower', form(true, osmanthusFlowers)], ['osmanthus-drupe', form(false, olive)],
  ['peach-blossom', form(true, peachBlossom)], ['peach-drupe', form(false, peach)],
  ['cedar-pollen-cone', form(false, tri => cedarCone(tri, false))], ['cedar-seed-cone', form(false, tri => cedarCone(tri, true))],
]);
const stalkInk = linear('#78804f'), pollenInk = linear('#f1c259'), blushInk = linear('#bb4852'), petalInk = linear('#ffefdc');
const crownFlowers = new Map([
  ['maple-corymb', form(false, tri => mapleCorymb(tri, true))],
  ['peach-blossom', form(true, peachOutline)], ['osmanthus-flower', form(true, osmanthusOutline)],
]);
const organForm = (id: string, compact: boolean) => (compact ? crownFlowers.get(id) : undefined) ?? forms.get(id);
type Form = ReturnType<typeof form>;
type Palette = Record<Ink, Vec3>;

export const gardenOrganCost = (id: string, compact = false): number | undefined => {
  const shape = organForm(id, compact);
  return shape && shape.points.length / 3;
};

function organPalette(colorHex: string): Palette {
  const base = linear(colorHex);
  return {
    body: base, shade: mul(base, 0.62), rim: base.map(c => c + 0.34 * c * (1 - c)) as Vec3,
    petal: mix(base, petalInk, 0.34), stalk: stalkInk, pollen: pollenInk, blush: mix(base, blushInk, 0.62),
  };
}

function writeShape(shape: Form, anchor: Vec3, normal: Vec3, sizeM: number, palette: Palette,
  positions: Float32Array, colors: Float32Array, offset: number): number {
  const n = normalize(normal), h = Math.hypot(n[0], n[2]);
  const x: Vec3 = h > 1e-9 ? [n[2] / h, 0, -n[0] / h] : [1, 0, 0];
  const y = shape.lateral ? n : UP, z = cross(x, y);
  for (let i = 0; i < shape.points.length; i++) {
    const [a, b, c] = shape.points[i];
    for (let k = 0; k < 3; k++) positions[offset+k] = anchor[k] + sizeM * (a * x[k] + b * y[k] + c * z[k]);
    colors.set(palette[shape.inks[i]], offset);
    offset += 3;
  }
  return offset;
}

function buffers(positions: Float32Array, colors: Float32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

/** Null leaves all pre-existing geometry IDs to the original renderer. */
export function buildGardenOrgan(id: string, anchor: Vec3, normal: Vec3, sizeM: number, colorHex: string, compact = false): BufferGeometry | null {
  const shape = organForm(id, compact);
  if (!shape) return null;
  const p = new Float32Array(shape.points.length * 3), c = new Float32Array(p.length);
  writeShape(shape, anchor, normal, sizeM, organPalette(colorHex), p, c, 0);
  return buffers(p, c);
}

/** Emit thousands of attached organs straight into one buffer, using the same
 * templates as the single-organ API. No per-flower GPU geometries or materials. */
export function gardenOrganBatch(id: string, color: string, triangles: number) {
  const full = forms.get(id);
  if (!full) throw new Error(`Unknown garden organ: ${id}`);
  const simple = crownFlowers.get(id) ?? full, palette = organPalette(color);
  const p = new Float32Array(triangles * 9), c = new Float32Array(p.length);
  let offset = 0;
  return {
    append(anchor: Vec3, normal: Vec3, size: number, compact: boolean) {
      offset = writeShape(compact ? simple : full, anchor, normal, size, palette, p, c, offset);
    },
    finish() {
      if (offset !== p.length) throw new Error('Garden organ budget does not match emitted topology');
      return buffers(p, c);
    },
  };
}
