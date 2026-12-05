import { BufferAttribute, BufferGeometry, Color } from 'three';
import { add, clamp, cross, dot, len, lerp, mul, normalize, perpendicular, sub } from '../core/math';
import { fnv1a32 } from '../core/rng';
import type { CrownHabit, Segment, SpeciesPack, TreeModel, Vec3 } from '../core/types';
const TAU = 2 * Math.PI;

/** CSS colours are sRGB; everything after this conversion is in linear working space. */
export function linear(css: string): Vec3 {
  const c = new Color(css);
  return [c.r, c.g, c.b];
}
export function mix(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
export function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
/** Addressable noise: no traversal-order PRNG, no seasonal or age seed. */
export function key(seed: number, channel: number): number {
  let x = (seed ^ Math.imul(channel + 1, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}
export const noise = (seed: number, channel: number) => key(seed, channel) / 0x100000000;

/** Non-indexed position/linear vertex colour ONLY: the shared organ/normal pass needs this layout. */
export class Batch {
  private p = new Float32Array(9 * 128);
  private c = new Float32Array(this.p.length);
  private used = 0;
  get triangles(): number { return this.used / 9; }
  tri(a: Vec3, b: Vec3, c: Vec3, ca: Vec3, cb: Vec3 = ca, cc: Vec3 = ca): void {
    const i = this.used;
    if (i + 9 > this.p.length) {
      const p = new Float32Array(this.p.length * 2), col = new Float32Array(p.length);
      p.set(this.p); col.set(this.c); this.p = p; this.c = col;
    }
    this.p.set(a, i); this.p.set(b, i + 3); this.p.set(c, i + 6);
    this.c.set(ca, i); this.c.set(cb, i + 3); this.c.set(cc, i + 6);
    this.used += 9;
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.p.subarray(0, this.used), 3));
    g.setAttribute('color', new BufferAttribute(this.c.subarray(0, this.used), 3));
    return g;
  }
}

interface Section { u: Vec3; p: Vec3[]; c: Vec3[] }
interface Flute { angle: number; reach: number; width: number; strength: number }
interface Bark {
  habit: CrownHabit; old: Vec3; young: Vec3; transition: Vec3; scar: Vec3;
  height: number; baseY: number; flareH: number; flare: number; flutes: Flute[];
}
const twigColors: Record<CrownHabit, string> = {
  'ascending-spurs': '#76654e', 'tiered-sprays': '#774d36',
  'tiered-rosettes': '#928472',
  'spreading-dome': '#6e794f', 'light-framework': '#55362e',
};

function bark(model: TreeModel, spec: SpeciesPack, habit: CrownHabit): Bark {
  const height = Math.max(0.05, model.stats.heightM);
  const root = model.segments.find(s => s.parentId < 0 && s.deathYear === null);
  const r = root?.radiusStart ?? 0;
  const seed = key(model.seed, 37), flutes: Flute[] = [];
  const n = 5 + Math.floor(2 * noise(seed, 0));
  for (let i = 0; i < n; i++) {
    const k = key(seed, i);
    flutes.push({ angle: TAU * (i + noise(seed, 1) + (noise(k, 2) - 0.5) * 0.36) / n,
      reach: 0.74 + noise(k, 3) * 0.40, width: 0.28 + noise(k, 4) * 0.14,
      strength: 0.73 + noise(k, 5) * 0.40 });
  }
  const packBark = linear(spec.bark.color);
  return { habit, height, baseY: root?.start[1] ?? 0,
    flareH: Math.min(height * 0.14, 4.0 * r),
    flare: habit === 'tiered-sprays' ? smooth(0.036, 0.25, r) * (0.54 + spec.morphology.buttress) : 0,
    flutes, old: habit === 'spreading-dome' ? mix(packBark, linear('#504b43'), 0.64) : packBark,
    young: linear(twigColors[habit]), transition: linear(habit === 'spreading-dome' ? '#87624e' : '#946d55'), scar: linear('#52483f') };
}

function paleFraction(radius: number, years: number): number {
  return smooth(0.024, 0.071, radius) * smooth(4, 13, years);
}
function barkColor(b: Bark, radius: number, years: number): Vec3 {
  if (b.habit === 'light-framework') {
    const copper = mix(b.young, b.transition, 0.78 * smooth(0.004, 0.041, radius));
    return mix(copper, b.old, paleFraction(radius, years));
  }
  if (b.habit === 'spreading-dome') {
    const shoot = mix(b.young, b.transition, smooth(0.003, 0.026, radius));
    return mix(shoot, b.old, smooth(0.017, 0.092, radius));
  }
  const old = smooth(0.006, 0.085, radius) * (0.65 + 0.35 * smooth(2, 15, years));
  return mix(b.young, b.old, old);
}

function sidesAt(b: Bark, s: Segment, center: Vec3, radius: number): number {
  const rel = radius / Math.max(1.5, b.height);
  if (s.order === 0 && b.flare > 0.04 && center[1] - b.baseY < b.flareH * 1.15) return 30;
  if (s.order === 0) return rel > 0.009 ? 12 : rel > 0.003 ? 9 : rel > 0.001 ? 7 : 5;
  // A subpixel twig can be a transported, double-sided strip. Never a constant
  // camera-facing card: neighbouring bearings follow their own local frames.
  // The trunk and larger limbs remain closed tubes at every age.
  const fine = s.order >= 3 && rel < (b.habit === 'spreading-dome' ? 0.00110 : 0.00065);
  if ((fine || ((b.habit === 'tiered-sprays' || b.habit === 'tiered-rosettes') && s.order === 2 && rel < 0.00075)) && b.height > 4) return 2;
  return rel > 0.006 ? 8 : rel > 0.0022 ? 6 : rel > 0.0008 ? 5 : rel > 0.00038 ? 4 : 3;
}

function nextSides(b: Bark, s: Segment, center: Vec3, r: number, previous: number, fromY: number): number {
  if (previous === 2) return 2;
  const desired = Math.max(3, sidesAt(b, s, center, r));
  // Two polygons of the same radius but different side counts have different
  // outlines. On a short leader interval their connecting facets look like a shelf.
  if ((b.habit === 'tiered-sprays' || b.habit === 'tiered-rosettes') && s.order === 0 && desired < previous &&
      center[1] - fromY < 2 * s.radiusStart) return previous;
  return desired;
}

function section(b: Bark, s: Segment, center: Vec3, axis: Vec3, spoke: Vec3, r: number,
  years: number, chain: number, pole = false, sides?: number): Section {
  const projected = sub(spoke, mul(axis, dot(axis, spoke)));
  const u = dot(projected, projected) > 1e-9 ? normalize(projected) : perpendicular(axis);
  const color = barkColor(b, r, years);
  if (pole || r <= 0) return { u, p: [center], c: [color] };
  const v = cross(axis, u), n = sides ?? sidesAt(b, s, center, r), p: Vec3[] = [], c: Vec3[] = [];
  const y = Math.max(0, center[1] - b.baseY), phase = TAU * noise(chain, 11);
  const rough = b.habit === 'light-framework' ? 0.025 : 0.047;
  for (let i = 0; i < n; i++) {
    const a = TAU * i / n;
    // Longitudinal bark lanes follow the transported frame, not each annual cylinder.
    const lane = 0.63 * Math.cos(3 * a + phase + y * 0.13) + 0.37 * Math.cos(7 * a - phase + y * 0.21);
    let flare = 0;
    if (s.order === 0 && b.flare > 0 && y < b.flareH * 1.15) {
      const h = y / b.flareH;
      // Irregular, independently vanishing buttresses, not a uniformly inflated cone.
      flare = 0.16 * Math.pow(Math.max(0, 1 - h), 2.8);
      for (const f of b.flutes) {
        const da = Math.atan2(Math.sin(a - f.angle), Math.cos(a - f.angle));
        const shoulder = Math.max(0, 1 - (da / f.width) ** 2);
        flare += f.strength * shoulder * shoulder * Math.pow(Math.max(0, 1 - h / f.reach), 2.0);
      }
      flare *= b.flare;
    }
    const radius = r * (1 + rough * lane + flare);
    p.push(add(center, add(mul(u, radius * Math.cos(a)), mul(v, radius * Math.sin(a)))));
    c.push(mul(color, 0.98 + (b.habit === 'light-framework' ? 0.046 : 0.12) * lane + Math.min(0.08, flare * 0.1)));
  }
  return { u, p, c };
}

/** Zipper together complete oriented rings; also stitches a change of side count without cracks. */
function bridge(batch: Batch, a: Section, b: Section): void {
  const n = a.p.length, m = b.p.length;
  if (n === 2 && m <= 2) {
    batch.tri(a.p[0], a.p[1], b.p[0], a.c[0], a.c[1], b.c[0]);
    if (m === 2) batch.tri(a.p[1], b.p[1], b.p[0], a.c[1], b.c[1], b.c[0]);
    return;
  }
  if (m === 1 || n === 1) {
    if (m === 1 && n > 1) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; batch.tri(a.p[i], a.p[j], b.p[0], a.c[i], a.c[j], b.c[0]);
    }
    if (n === 1 && m > 1) for (let i = 0; i < m; i++) {
      const j = (i + 1) % m; batch.tri(a.p[0], b.p[j], b.p[i], a.c[0], b.c[j], b.c[i]);
    }
    return;
  }
  let i = 0, j = 0;
  while (i < n || j < m) {
    const ai = i % n, bj = j % m, an = (i + 1) % n, bn = (j + 1) % m;
    const left = (i + 1) * m, right = (j + 1) * n;
    if (left <= right) batch.tri(a.p[ai], a.p[an], b.p[left === right ? bn : bj],
      a.c[ai], a.c[an], b.c[left === right ? bn : bj]);
    if (right <= left) batch.tri(a.p[ai], b.p[bn], b.p[bj], a.c[ai], b.c[bn], b.c[bj]);
    if (left <= right) i++;
    if (right <= left) j++;
  }
}
function cap(batch: Batch, ring: Section, bottom = false): void {
  if (bottom && ring.p.length > 3) {
    // The fluted foot is star-shaped, not necessarily convex: a fan from one
    // boundary vertex would bridge grooves in the buttress footprint.
    let center: Vec3 = [0,0,0], tint: Vec3 = [0,0,0];
    for (let i = 0; i < ring.p.length; i++) { center = add(center, ring.p[i]); tint = add(tint, ring.c[i]); }
    center = mul(center, 1 / ring.p.length); tint = mul(tint, 1 / ring.p.length);
    for (let i = 0; i < ring.p.length; i++) {
      const j = (i + 1) % ring.p.length;
      batch.tri(center, ring.p[j], ring.p[i], tint, ring.c[j], ring.c[i]);
    }
    return;
  }
  for (let i = 1; i + 1 < ring.p.length; i++) {
    const j = bottom ? i + 1 : i, k = bottom ? i : i + 1;
    batch.tri(ring.p[0], ring.p[j], ring.p[k], ring.c[0], ring.c[j], ring.c[k]);
  }
}

/** Short, discontinuous lenticels mapped onto the actual two triangles of ONE pale bark facet. */
function lenticels(batch: Batch, b: Bark, a: Section, z: Section, length: number, r: number,
  pale: number, seed: number): void {
  const n = a.p.length;
  if (n !== z.p.length || n < 4 || pale < 0.57 || length < 0.018) return;
  const count = Math.min(32, Math.floor(length * (8 + 34 * r) * pale + noise(seed, 18)));
  for (let j = 0; j < count; j++) {
    const k = key(seed, j), i = Math.floor(n * noise(k, 1)), next = (i + 1) % n;
    const a0 = a.p[i], a1 = a.p[next], z0 = z.p[i], z1 = z.p[next];
    const edge = sub(a1, a0), faceW = len(edge);
    if (faceW < 0.009) continue;
    const width = Math.min(0.79, (0.015 + r * (0.14 + noise(k, 2) * 0.37)) / faceW);
    const hh = Math.min(0.07, (0.0015 + faceW * width * (0.073 + 0.115 * noise(k, 3))) / length);
    const u = width * 0.5 + (1 - width) * noise(k, 4), t = 0.085 + 0.83 * noise(k, 5);
    const normal = normalize(cross(edge, sub(z1, a0)));
    const lift = mul(normal, Math.min(0.0012, r * 0.006));
    const point = (x: number, y: number): Vec3 => {
      const pos = x >= y ? add(mul(a0, 1 - x), add(mul(a1, x - y), mul(z1, y)))
        : add(mul(a0, 1 - y), add(mul(z1, x), mul(z0, y - x)));
      return add(pos, lift);
    };
    const slant = hh * (noise(k, 6) - 0.5), left = point(u - width * 0.5, t - slant);
    const right = point(u + width * 0.5, t + slant);
    const shade = mix(a.c[i], b.scar, 0.62 + 0.32 * noise(k, 7));
    batch.tri(left, point(u + width * 0.14, t - hh), right, shade);
    batch.tri(left, right, point(u - width * 0.08, t + hh * 0.73), shade);
  }
}

export function drawWood(batch: Batch, model: TreeModel, spec: SpeciesPack, habit: CrownHabit) {
  const segments = model.segments, b = bark(model, spec, habit), n = segments.length;
  const alive = new Uint8Array(n), children = new Uint32Array(n), next = new Int32Array(n).fill(-1);
  const seed = new Uint32Array(n), chain = new Uint32Array(n), dir: Vec3[] = [], ends: (Section | undefined)[] = [];
  for (const s of segments) {
    const i = s.id, parent = s.parentId;
    if (s.deathYear !== null || (parent >= 0 && !alive[parent])) continue;
    alive[i] = 1; dir[i] = normalize(sub(s.end, s.start)); seed[i] = (fnv1a32(s.path) ^ model.seed) >>> 0;
    if (parent < 0) continue;
    children[parent]++;
    if (segments[parent].order !== s.order || len(sub(s.start, segments[parent].end)) > 1e-5) continue;
    // At a fork only the real axial continuation inherits its parent's end ring.
    const other = next[parent];
    if (other < 0 || dot(dir[i], dir[parent]) > dot(dir[other], dir[parent])) next[parent] = i;
  }
  for (const s of segments) {
    const i = s.id;
    if (!alive[i]) continue;
    const parent = s.parentId, cont = next[i], inherited = parent >= 0 && next[parent] === i;
    chain[i] = inherited ? chain[parent] : seed[i];
    const years = Math.max(0, model.age - s.birthYear), axial = dir[i];
    // A ginkgo spur is millimetres long: a single attached peg is enough, even
    // in winter. Reserving complete tubes for each spur strips old trees of leaves.
    if (s.kind === 'short-shoot' && !children[i] && b.height>5) {
      const side=mul(perpendicular(axial),s.radiusStart), col=barkColor(b,s.radiusStart,years);
      batch.tri(add(s.start,side),sub(s.start,side),s.end,col);
      continue;
    }
    let start = inherited ? ends[parent] : undefined;
    if (!start) {
      const u = perpendicular(axial), angle = TAU * noise(chain[i], 61);
      const spoke = add(mul(u, Math.cos(angle)), mul(cross(axial, u), Math.sin(angle)));
      start = section(b, s, s.start, axial, spoke, s.radiusStart, years, chain[i]);
    }
    if (parent < 0) cap(batch, start, true);
    let fromY = s.start[1];
    // Annual internodes can span an entire root flare. Sample its profile inside the
    // actual trunk segment; the flutes must narrow BEFORE the rest of the trunk does.
    if (s.order === 0 && b.flare > 0.04 && s.end[1] > s.start[1]) {
      for (const stop of [0.16, 0.39, 0.71, 1.15]) {
        const t = (b.baseY + stop * b.flareH - s.start[1]) / (s.end[1] - s.start[1]);
        if (t <= 0.015 || t >= 0.985) continue;
        const center = mix(s.start, s.end, t), r = lerp(s.radiusStart, s.radiusEnd, t);
        const ring = section(b, s, center, axial, start.u, r, years, chain[i], false,
          nextSides(b, s, center, r, start.p.length, fromY));
        bridge(batch, start, ring); start = ring; fromY = center[1];
      }
    }
    const bisector = cont >= 0 ? add(axial, dir[cont]) : axial;
    const tangent = dot(bisector,bisector) > 1e-8 ? normalize(bisector) : axial;
    const pointed = !children[i] && s.kind !== 'short-shoot' && s.radiusEnd < Math.max(0.0004, b.height * 0.00024)
      && s.radiusEnd < s.radiusStart * 0.92;
    const end = section(b, s, s.end, tangent, start.u, s.radiusEnd, years, chain[i], pointed,
      nextSides(b, s, s.end, s.radiusEnd, start.p.length, fromY));
    bridge(batch, start, end);
    if (b.habit === 'light-framework' && spec.bark.fissure === 'exfoliating' && s.order <= 1) {
      const r = (s.radiusStart + s.radiusEnd) * 0.5;
      lenticels(batch, b, start, end, len(sub(s.end, s.start)), r, paleFraction(r, years), seed[i]);
    }
    if (cont >= 0) ends[i] = end;
    else cap(batch, end);
    if (inherited) ends[parent] = undefined;
  }
  return { alive, dir, seed, chain };
}
