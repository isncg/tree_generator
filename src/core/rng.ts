const MASK64 = (1n << 64n) - 1n;
const MULT = 6364136223846793005n;

/** FNV-1a 32-bit. Fixed implementation; do not replace with a language hash. */
export function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export class Pcg32 {
  private state = 0n;
  private readonly inc: bigint;

  constructor(seed: number, sequence = 0xda3e39cb) {
    this.inc = ((BigInt(sequence >>> 0) << 1n) | 1n) & MASK64;
    this.nextUint32();
    this.state = (this.state + BigInt(seed >>> 0)) & MASK64;
    this.nextUint32();
  }

  nextUint32(): number {
    const old = this.state;
    this.state = (old * MULT + this.inc) & MASK64;
    const xorshifted = Number((((old >> 18n) ^ old) >> 27n) & 0xffffffffn) >>> 0;
    const rot = Number(old >> 59n);
    return ((xorshifted >>> rot) | (xorshifted << ((-rot) & 31))) >>> 0;
  }

  nextFloat(): number {
    return this.nextUint32() / 4294967296;
  }

  /** Quantized probability check to keep topology decisions cross-platform stable. */
  chance(probability: number): boolean {
    const q = Math.floor(Math.max(0, Math.min(1, probability)) * 1_000_000);
    return this.nextUint32() % 1_000_000 < q;
  }

  int(maxExclusive: number): number {
    return Math.floor(this.nextFloat() * maxExclusive);
  }

  signed(): number {
    return this.nextFloat() * 2 - 1;
  }
}

export function streamSeed(seed: number, path: string, year: number, purpose: string): number {
  let h = seed >>> 0;
  h = (h ^ fnv1a32(path)) >>> 0;
  h = (h ^ Math.imul(year, 0x9e3779b1)) >>> 0;
  h = (h ^ fnv1a32(purpose)) >>> 0;
  return h >>> 0;
}

export function stream(seed: number, path: string, year: number, purpose: string): Pcg32 {
  return new Pcg32(streamSeed(seed, path, year, purpose));
}

/** Stable sex for dioecious species; not a user input. */
export function sexFromSeed(seed: number): 'male' | 'female' {
  return (fnv1a32(`sex:${seed >>> 0}`) & 1) === 0 ? 'female' : 'male';
}
