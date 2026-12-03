/**
 * Simulace SDR přijímače: syntéza I/Q vzorků (šum, LoRa chirpy, FSK, OFDM, rušička)
 * a jejich zpracování přes FFT → spektrum (dBm normováno na šířku kanálu) a řádek vodopádu.
 *
 * Dvě cesty:
 *  1) „reálný čas“ – vzorky odpovídají skutečnému časování (Fs = 2,5·BW), slouží pro horní spektrum,
 *  2) „zpomalený čas“ – pro vodopád; LoRa chirp se v každém řádku posune jen o BW/R,
 *     takže je vidět šikmá čára, jejíž sklon odpovídá SF. Amplituda je kompenzována tak,
 *     aby SNR na bin odpovídalo skutečnosti (slabý signál pod šumem je ve vodopádu i tak slabý).
 */
import { FFT, fftshift, gaussian, hannWindow, powerDb } from './fft';
import { dbmToMw } from './rfMath';
import type { Modulation, SF } from './lora';

export const FFT_N = 1024;

export interface SdrConfig {
  mod: Modulation;
  sf: SF;
  bwHz: number;
  rssiDbm: number;
  /** tepelný + okolní šum v šířce kanálu (bez rušičky) */
  noiseDbm: number;
  jammerOn: boolean;
  /** celkový výkon rušičky na vstupu přijímače */
  jammerDbm: number;
  jammerBwHz: number;
  /** LBT blokuje vysílání */
  txBlocked: boolean;
}

type SymKind = 'up' | 'down' | 'data' | 'gap';
interface Sym { kind: SymKind; offset: number; rows: number }

export class SdrEngine {
  readonly n = FFT_N;
  private fft = new FFT(FFT_N);
  private win = hannWindow(FFT_N);
  private re = new Float64Array(FFT_N);
  private im = new Float64Array(FFT_N);
  private jre = new Float64Array(FFT_N);
  private jim = new Float64Array(FFT_N);
  private tmp = new Float64Array(FFT_N);
  /** výstup: aktuální spektrum (zpomalená cesta – řádek vodopádu), dB */
  readonly row = new Float64Array(FFT_N);
  /** výstup: průměrované spektrum (reálný čas), dB */
  readonly avg = new Float64Array(FFT_N);
  readonly peak = new Float64Array(FFT_N);
  private avgLin = new Float64Array(FFT_N);

  cfg: SdrConfig;
  fs = 312_500;
  private rtPhase = 0;
  private rtFreq = 0;
  private wfPhase = 0;
  private seq: Sym[] = [];
  private seqIdx = 0;
  private rowInSym = 0;
  private bitsLeft = 0;
  private bitVal = 1;
  /** stav pro UI */
  txActive = false;
  phaseLabel = '';
  packets = 0;

  constructor(cfg: SdrConfig) {
    this.cfg = cfg;
    this.setConfig(cfg);
    this.avgLin.fill(1e-20);
    this.peak.fill(-200);
  }

  setConfig(cfg: SdrConfig): void {
    const changedShape = !this.cfg || cfg.mod !== this.cfg.mod || cfg.sf !== this.cfg.sf || cfg.bwHz !== this.cfg.bwHz;
    this.cfg = cfg;
    this.fs = cfg.bwHz * 2.5;
    if (changedShape || this.seq.length === 0) {
      this.seq = [];
      this.seqIdx = 0;
      this.rowInSym = 0;
      this.avgLin.fill(1e-20);
      this.peak.fill(-200);
      this.buildSequence();
    }
  }

  /** Řádků vodopádu na jeden LoRa symbol – roste 2× s každým SF. */
  rowsPerSymbol(): number {
    return 10 * Math.pow(2, this.cfg.sf - 7);
  }

  /** Posun dB → „dBm v šířce kanálu“: + 10·log10(N · BW / Fs). */
  get displayOffsetDb(): number {
    return 10 * Math.log10((this.n * this.cfg.bwHz) / this.fs);
  }

  private buildSequence(): void {
    const c = this.cfg;
    const seq: Sym[] = [];
    if (c.mod === 'lora') {
      const R = this.rowsPerSymbol();
      for (let i = 0; i < 6; i++) seq.push({ kind: 'up', offset: 0, rows: R });
      seq.push({ kind: 'down', offset: 0, rows: R });
      seq.push({ kind: 'down', offset: 0, rows: Math.round(R * 1.25) });
      const nData = c.sf >= 11 ? 3 : c.sf >= 9 ? 6 : 10;
      for (let i = 0; i < nData; i++) seq.push({ kind: 'data', offset: Math.random(), rows: R });
      seq.push({ kind: 'gap', offset: 0, rows: Math.max(40, R * 2) });
    } else if (c.mod === 'fsk') {
      seq.push({ kind: 'data', offset: 0, rows: 16 });
      seq.push({ kind: 'gap', offset: 0, rows: 60 });
    } else {
      seq.push({ kind: 'data', offset: 0, rows: 4 });
      seq.push({ kind: 'gap', offset: 0, rows: 14 });
      seq.push({ kind: 'data', offset: 0, rows: 2 });
      seq.push({ kind: 'gap', offset: 0, rows: 26 });
    }
    this.seq = seq;
  }

  /** Pásmový šum v rozsahu [fLo, fHi] (Hz kolem středu) o výkonu P [mW] – syntéza přes IFFT. */
  private bandNoise(fLo: number, fHi: number, pMw: number): void {
    const n = this.n;
    this.jre.fill(0);
    this.jim.fill(0);
    if (pMw <= 0) return;
    const lo = Math.max(-n / 2, Math.round((fLo / this.fs) * n));
    const hi = Math.min(n / 2 - 1, Math.round((fHi / this.fs) * n));
    const m = Math.max(1, hi - lo + 1);
    const sigma = Math.sqrt((pMw * n * n) / m / 2);
    for (let b = lo; b <= hi; b++) {
      const k = (b + n) % n;
      this.jre[k] = gaussian() * sigma;
      this.jim[k] = -gaussian() * sigma; // konjugace pro IFFT trik
    }
    this.fft.transform(this.jre, this.jim);
    for (let i = 0; i < n; i++) {
      this.jre[i] /= n;
      this.jim[i] = -this.jim[i] / n;
    }
  }

  private addNoiseAndJammer(): void {
    const c = this.cfg;
    const n = this.n;
    // šum přes celé zobrazené pásmo: N_kanál · Fs / BW
    const nTot = dbmToMw(c.noiseDbm) * (this.fs / c.bwHz);
    const s = Math.sqrt(nTot / 2);
    for (let i = 0; i < n; i++) {
      this.re[i] += gaussian() * s;
      this.im[i] += gaussian() * s;
    }
    if (c.jammerOn) {
      const jbw = Math.max(c.jammerBwHz, this.fs / n * 2);
      const inSpan = Math.min(1, this.fs / jbw);
      const half = Math.min(jbw, this.fs) / 2;
      this.bandNoise(-half, half, dbmToMw(c.jammerDbm) * inSpan);
      for (let i = 0; i < n; i++) {
        this.re[i] += this.jre[i];
        this.im[i] += this.jim[i];
      }
    }
  }

  private analyze(out: Float64Array): void {
    const w = this.win.w;
    for (let i = 0; i < this.n; i++) {
      this.re[i] *= w[i];
      this.im[i] *= w[i];
    }
    this.fft.transform(this.re, this.im);
    powerDb(this.re, this.im, this.win.powerSum, this.tmp, this.displayOffsetDb);
    fftshift(this.tmp, out);
  }

  /** Jeden snímek: posune stav paketu, spočítá reálné spektrum i řádek vodopádu. */
  step(): void {
    const c = this.cfg;
    const n = this.n;
    const fs = this.fs;
    const bw = c.bwHz;
    const sym = this.seq[this.seqIdx];
    const tx = sym.kind !== 'gap' && !c.txBlocked;
    this.txActive = tx;
    this.phaseLabel = c.txBlocked ? 'LBT: kanál obsazen – čekám'
      : sym.kind === 'gap' ? 'ticho (mezi pakety)'
      : c.mod !== 'lora' ? 'vysílání paketu'
      : sym.kind === 'up' ? 'preambule (up-chirpy)'
      : sym.kind === 'down' ? 'synchronizace (down-chirpy)'
      : 'data (posunuté chirpy)';
    const sMw = dbmToMw(c.rssiDbm);

    // ---------- 1) reálný čas → průměrované spektrum
    this.re.fill(0);
    this.im.fill(0);
    if (tx) {
      const a = Math.sqrt(sMw);
      if (c.mod === 'lora') {
        const tsymSamples = (Math.pow(2, c.sf) * fs) / bw;
        const kRate = bw / tsymSamples; // Hz na vzorek
        const dir = sym.kind === 'down' ? -1 : 1;
        for (let i = 0; i < n; i++) {
          this.rtFreq += dir * kRate;
          if (this.rtFreq > bw / 2) this.rtFreq -= bw;
          if (this.rtFreq < -bw / 2) this.rtFreq += bw;
          this.rtPhase += (2 * Math.PI * this.rtFreq) / fs;
          this.re[i] = a * Math.cos(this.rtPhase);
          this.im[i] = a * Math.sin(this.rtPhase);
        }
      } else if (c.mod === 'fsk') {
        const bitSamples = fs / (0.384 * bw);
        const dev = 0.25 * bw;
        for (let i = 0; i < n; i++) {
          if (--this.bitsLeft <= 0) {
            this.bitsLeft = bitSamples;
            this.bitVal = Math.random() < 0.5 ? -1 : 1;
          }
          this.rtPhase += (2 * Math.PI * this.bitVal * dev) / fs;
          this.re[i] = a * Math.cos(this.rtPhase);
          this.im[i] = a * Math.sin(this.rtPhase);
        }
      } else {
        this.bandNoise(-0.415 * bw, 0.415 * bw, sMw);
        for (let i = 0; i < n; i++) { this.re[i] = this.jre[i]; this.im[i] = this.jim[i]; }
      }
      this.rtPhase %= 2 * Math.PI * 1000;
    }
    this.addNoiseAndJammer();
    this.analyze(this.row);
    const alpha = 0.12;
    for (let i = 0; i < n; i++) {
      const lin = Math.pow(10, this.row[i] / 10);
      this.avgLin[i] = this.avgLin[i] * (1 - alpha) + lin * alpha;
      this.avg[i] = 10 * Math.log10(this.avgLin[i]);
      this.peak[i] = Math.max(this.peak[i] - 0.35, this.avg[i]);
    }

    // ---------- 2) zpomalený čas → řádek vodopádu
    this.re.fill(0);
    this.im.fill(0);
    if (tx) {
      if (c.mod === 'lora') {
        const R = this.rowsPerSymbol();
        const tFrame = n / fs;
        const tSym = Math.pow(2, c.sf) / bw;
        const swept = Math.min(1, tFrame / tSym);
        const a = Math.sqrt(sMw / (R * swept));
        const dir = sym.kind === 'down' ? -1 : 1;
        const frac0 = this.rowInSym / R;
        let f = dir === 1 ? (-0.5 + ((frac0 + sym.offset) % 1)) * bw : (0.5 - frac0) * bw;
        const df = (dir * bw) / R / n;
        for (let i = 0; i < n; i++) {
          f += df;
          if (f > bw / 2) f -= bw;
          if (f < -bw / 2) f += bw;
          this.wfPhase += (2 * Math.PI * f) / fs;
          this.re[i] = a * Math.cos(this.wfPhase);
          this.im[i] = a * Math.sin(this.wfPhase);
        }
        this.wfPhase %= 2 * Math.PI * 1000;
      } else {
        // FSK / OFDM jsou v reálném čase úzké/krátké – použijeme stejné vzorky
        this.regenRealtimeBurst(sMw);
      }
    }
    this.addNoiseAndJammer();
    this.analyze(this.row);

    // posun stavového automatu paketu
    this.rowInSym++;
    if (this.rowInSym >= sym.rows) {
      this.rowInSym = 0;
      this.seqIdx++;
      if (this.seqIdx >= this.seq.length) {
        this.seqIdx = 0;
        if (!c.txBlocked) this.packets++;
        this.buildSequence();
      }
    }
  }

  private regenRealtimeBurst(sMw: number): void {
    const c = this.cfg;
    if (c.mod === 'fsk') {
      // zpomalený čas: jeden bit = jeden řádek → dva úzké tóny (±deviace) = svislé záblesky.
      // Energie je kompenzována, aby SNR na bin odpovídalo reálnému rozprostření přes ~0,8·BW.
      const binsInBw = (this.n * c.bwHz) / this.fs;
      const aa = Math.sqrt((sMw * 2) / (0.25 * binsInBw));
      const dev = 0.25 * c.bwHz;
      const bit = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < this.n; i++) {
        this.wfPhase += (2 * Math.PI * bit * dev) / this.fs;
        this.re[i] = aa * Math.cos(this.wfPhase);
        this.im[i] = aa * Math.sin(this.wfPhase);
      }
      this.wfPhase %= 2 * Math.PI * 1000;
      return;
    }
    // OFDM: široký plochý blok subnosných
    this.bandNoise(-0.415 * c.bwHz, 0.415 * c.bwHz, sMw);
    for (let i = 0; i < this.n; i++) { this.re[i] = this.jre[i]; this.im[i] = this.jim[i]; }
  }
}
