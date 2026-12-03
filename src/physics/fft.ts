/**
 * Jednoduchá in-place radix-2 FFT (Cooley–Tukey) nad oddělenými poli re/im,
 * fftshift, okna a převod na výkon v dB. Bez alokací v horké smyčce.
 */

export class FFT {
  readonly n: number;
  private readonly rev: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;

  constructor(n: number) {
    if ((n & (n - 1)) !== 0) throw new Error('FFT: délka musí být mocnina 2');
    this.n = n;
    const bits = Math.log2(n);
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / n);
    }
  }

  /** Dopředná FFT in-place. */
  transform(re: Float64Array, im: Float64Array): void {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const j = this.rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = this.cos[k * step];
          const wi = this.sin[k * step];
          const a = start + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }
}

/** Hannovo okno + jeho výkonová suma Σw² (pro korektní kalibraci výkonu). */
export function hannWindow(n: number): { w: Float64Array; powerSum: number } {
  const w = new Float64Array(n);
  let s = 0;
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    s += w[i] * w[i];
  }
  return { w, powerSum: s };
}

/** fftshift: přesune nulovou frekvenci doprostřed (záporné frekvence vlevo). */
export function fftshift(src: Float64Array, dst: Float64Array): void {
  const n = src.length;
  const h = n >> 1;
  for (let i = 0; i < n; i++) dst[i] = src[(i + h) % n];
}

/**
 * Výkon v každém binu v dB (výkonová hustota na bin, Σ přes biny = celkový výkon).
 * P_k = |X_k|² / (N · Σw²)
 */
export function powerDb(re: Float64Array, im: Float64Array, powerSum: number, out: Float64Array, offsetDb = 0): void {
  const n = re.length;
  const norm = 1 / (n * powerSum);
  for (let i = 0; i < n; i++) {
    const p = (re[i] * re[i] + im[i] * im[i]) * norm;
    out[i] = 10 * Math.log10(p + 1e-30) + offsetDb;
  }
}

/** Gaussovský šum (Box–Muller). */
export function gaussian(): number {
  let u = 0;
  while (u === 0) u = Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
