/**
 * Čistá RF matematika – bez závislosti na Reactu.
 * Všechny výkony v dBm, zisky v dBi/dB, vzdálenosti v km/m dle názvu.
 */

export const C = 299_792_458; // m/s
export const DBI_TO_DBD = 2.15; // ERP = EIRP − 2,15 dB

// ---------------------------------------------------------------- převody
export const dbmToMw = (dbm: number): number => Math.pow(10, dbm / 10);
export const mwToDbm = (mw: number): number => 10 * Math.log10(Math.max(mw, 1e-30));
export const dbToLin = (db: number): number => Math.pow(10, db / 10);
export const linToDb = (lin: number): number => 10 * Math.log10(Math.max(lin, 1e-30));

/** Výkonový součet několika hladin v dBm (např. šum + rušička). */
export function sumDbm(...levels: number[]): number {
  return mwToDbm(levels.reduce((acc, l) => acc + dbmToMw(l), 0));
}

/** Délka vlny v metrech: λ = 300 / f[MHz] */
export const wavelengthM = (fMHz: number): number => 300 / fMHz;

/** Ideální čtvrtvlnná anténa (bez zkracovacího činitele) v metrech. */
export const quarterWaveM = (fMHz: number): number => wavelengthM(fMHz) / 4;

/** Útlum volného prostoru FSPL [dB] = 32,44 + 20 log10(d_km) + 20 log10(f_MHz) */
export function fsplDb(dKm: number, fMHz: number): number {
  const d = Math.max(dKm, 0.001);
  return 32.44 + 20 * Math.log10(d) + 20 * Math.log10(fMHz);
}

/**
 * Poloměr 1. Fresnelovy zóny v metrech:
 * r = 17,32 · sqrt( d1·d2 / (f_GHz · D) ),  d1, d2, D v km.
 */
export function fresnelRadiusM(d1Km: number, d2Km: number, fMHz: number): number {
  const D = d1Km + d2Km;
  if (d1Km <= 0 || d2Km <= 0 || D <= 0) return 0;
  return 17.32 * Math.sqrt((d1Km * d2Km) / ((fMHz / 1000) * D));
}

/** Vyboulení Země (efektivní poloměr k = 4/3) v metrech, d1, d2 v km. */
export function earthBulgeM(d1Km: number, d2Km: number, k = 4 / 3): number {
  return (d1Km * d2Km) / (12.742 * k);
}

/**
 * Útlum difrakcí na jedné ostré hraně (ITU-R P.526):
 * J(ν) = 6,9 + 20 log10( sqrt((ν−0,1)² + 1) + ν − 0,1 ) pro ν > −0,78, jinak 0.
 */
export function knifeEdgeLossDb(nu: number): number {
  if (nu <= -0.78) return 0;
  return 6.9 + 20 * Math.log10(Math.sqrt((nu - 0.1) ** 2 + 1) + nu - 0.1);
}

/**
 * Parametr ν z výšky překážky nad spojnicí (h > 0 = překážka zasahuje nad přímku)
 * a poloměru 1. Fresnelovy zóny: ν = √2 · h / r1.
 */
export const fresnelNu = (hAboveLosM: number, r1M: number): number =>
  r1M > 0 ? (Math.SQRT2 * hAboveLosM) / r1M : 0;

/**
 * Model odrazu od rovinné země (2-paprskový). Vrací dodatečnou ztrátu oproti FSPL
 * za bodem zlomu d_c = 4π·h1·h2/λ (ztráta tam roste 40 dB/dekádu místo 20).
 */
/**
 * Minimální efektivní výška antény nad zemí (Bullington, svislá polarizace, průměrná půda εr = 15, σ = 5 mS/m).
 * Těsně u země přebírá roli povrchová vlna, takže anténa „se chová“, jako by byla aspoň v této výšce.
 * 169 MHz ≈ 1,1 m, 868 MHz ≈ 0,22 m – proto dlouhé vlny u nízkých antén (pes, člověk) ztrácejí méně.
 */
export function minEffectiveHeightM(fMHz: number): number {
  const lambda = wavelengthM(fMHz);
  const er = 15, sigma = 0.005;
  return (lambda / (2 * Math.PI)) * Math.pow((er + 1) ** 2 + (60 * sigma * lambda) ** 2, 0.25);
}

export function planeEarthExcessDb(dKm: number, fMHz: number, h1Raw: number, h2Raw: number): number {
  const dM = Math.max(dKm * 1000, 1);
  const lambda = wavelengthM(fMHz);
  const h0 = minEffectiveHeightM(fMHz);
  const h1 = Math.hypot(Math.max(h1Raw, 0.05), h0);
  const h2 = Math.hypot(Math.max(h2Raw, 0.05), h0);
  const breakpoint = (4 * Math.PI * h1 * h2) / lambda;
  if (dM <= breakpoint) return 0;
  const pe = 40 * Math.log10(dM) - 20 * Math.log10(h1) - 20 * Math.log10(h2);
  return Math.max(0, pe - fsplDb(dKm, fMHz));
}

/** Ztráta nesouhlasem polarizace: 20·log|cos θ|, omezeno na 20 dB (reálná křížová izolace). */
export function polarizationLossDb(angleDeg: number): number {
  const c = Math.abs(Math.cos((angleDeg * Math.PI) / 180));
  return Math.min(20, -20 * Math.log10(Math.max(c, 1e-6)));
}

/** Tepelný šum kT·B + šumové číslo přijímače: −174 dBm/Hz + 10 log10(B) + NF */
export function thermalNoiseDbm(bwHz: number, nfDb: number): number {
  return -174 + 10 * Math.log10(bwHz) + nfDb;
}

// ---------------------------------------------------------------- antény

export type AntennaId = 'pcb' | 'whip' | 'ext3' | 'collinear' | 'yagi';

export interface AntennaDef {
  id: AntennaId;
  name: string;
  short: string;
  gainDbi: number;
  /** dodatečná ztráta nepřizpůsobením (PSV) v dB */
  mismatchDb: number;
  /** exponent cos^n pro elevační diagram (pole) */
  elevN: number;
  directional: boolean;
  note: string;
}

export const ANTENNAS: Record<AntennaId, AntennaDef> = {
  pcb: {
    id: 'pcb', name: 'Interní PCB / špatně naladěná', short: 'PCB −2 dBi', gainDbi: -2, mismatchDb: 1.5, elevN: 1,
    directional: false, note: 'Vysoké PSV – část výkonu se odrazí zpět do vysílače.',
  },
  whip: {
    id: 'whip', name: 'Krátký všesměrový prut (λ/4)', short: 'Prut 2 dBi', gainDbi: 2, mismatchDb: 0, elevN: 1.6,
    directional: false, note: 'Tlustý „donut“ – vyzařuje dobře i šikmo nahoru/dolů.',
  },
  ext3: {
    id: 'ext3', name: 'Externí anténa (λ/2 dipól)', short: 'Ext. 3 dBi', gainDbi: 3, mismatchDb: 0, elevN: 3,
    directional: false, note: 'O něco plošší donut než krátký prut.',
  },
  collinear: {
    id: 'collinear', name: 'Vysokozisková všesměrová tyč', short: 'Kolineár 7 dBi', gainDbi: 7, mismatchDb: 0, elevN: 22,
    directional: false, note: 'Plochá „palačinka“ – zisk do horizontu za cenu slabého vyzařování nad/pod sebe.',
  },
  yagi: {
    id: 'yagi', name: 'Směrová Yagi', short: 'Yagi 10 dBi', gainDbi: 10, mismatchDb: 0, elevN: 6,
    directional: true, note: 'Úzký kužel – nutno mířit na protistanici.',
  },
};

/** Normovaný elevační diagram (dB, ≤ 0) pro úhel el (rad, 0 = horizont). */
export function elevationPatternDb(ant: AntennaDef, elRad: number): number {
  const c = Math.abs(Math.cos(elRad));
  let field = Math.pow(c, ant.elevN);
  if (ant.id === 'pcb') {
    // „hrbolatý“ deformovaný diagram – PCB anténa nad zemní plochou desky
    field *= 0.75 + 0.25 * Math.abs(Math.cos(3 * elRad + 0.6));
  }
  return Math.max(-30, 20 * Math.log10(Math.max(field, 1e-6)));
}

/** Normovaný azimutální diagram (dB, ≤ 0), az v rad, 0 = směr hlavního laloku. */
export function azimuthPatternDb(ant: AntennaDef, azRad: number): number {
  if (!ant.directional) {
    if (ant.id === 'pcb') return -3 * (0.5 - 0.5 * Math.cos(2 * azRad)); // mírně nesymetrická
    return 0;
  }
  // Yagi: hlavní lalok HPBW ≈ 50°, předozadní poměr 15 dB, malé boční laloky
  const a = Math.abs(((azRad + Math.PI) % (2 * Math.PI)) - Math.PI);
  const main = 20 * Math.log10(Math.max(Math.pow(Math.max(Math.cos(a), 0), 4.5), 1e-6));
  const side = -18 + 4 * Math.cos(4 * a);
  const back = a > (2.6) ? -15 : -40;
  return Math.max(main, side, back, -30);
}

/**
 * Efektivní zisk antény ve směru na protistanici.
 * elRad – elevační úhel k protistanici, azMisalignDeg – odchylka natočení (jen Yagi).
 */
export function effectiveGainDbi(ant: AntennaDef, elRad: number, azMisalignDeg: number): number {
  const az = ant.directional ? (azMisalignDeg * Math.PI) / 180 : 0;
  return ant.gainDbi - ant.mismatchDb + elevationPatternDb(ant, elRad) + azimuthPatternDb(ant, az);
}

// ---------------------------------------------------------------- prostředí

export type EnvId = 'free' | 'winterForest' | 'summerForest' | 'urban';

export interface EnvDef {
  id: EnvId;
  name: string;
  canopyM: number;
  color: string;
}

export const ENVIRONMENTS: Record<EnvId, EnvDef> = {
  free: { id: 'free', name: 'Volný prostor (přímá viditelnost)', canopyM: 0, color: '#3b4b5c' },
  winterForest: { id: 'winterForest', name: 'Suchý zimní les', canopyM: 18, color: '#6b7a4a' },
  summerForest: { id: 'summerForest', name: 'Hustý mokrý letní les', canopyM: 22, color: '#2f7a3a' },
  urban: { id: 'urban', name: 'Městská zástavba', canopyM: 15, color: '#6b6f80' },
};

/**
 * Frekvenčně závislý útlum prostředí (vegetace / zástavba) v dB.
 * Saturující model inspirovaný ITU-R P.833:  A = Am·(1 − e^(−γ·d/Am)) + s·d_km
 *   Am – max. útlum „vstupu“ do prostředí (roste s f^0,75),
 *   γ  – měrný útlum dB/m, s – pomalý nárůst na km (rozptyl, stínění).
 * Pokud jsou obě antény nad korunami/střechami, útlum výrazně klesá.
 */
export function environmentLossDb(env: EnvId, fMHz: number, dKm: number, hTx: number, hRx: number): number {
  if (env === 'free') return 0;
  const fG = fMHz / 1000;
  const dM = dKm * 1000;
  let Am: number, gamma: number, s: number;
  switch (env) {
    case 'summerForest':
      Am = 0.18 * Math.pow(fMHz, 0.752);
      gamma = 0.25 * Math.pow(fG, 0.8);
      s = 4.0 * Math.pow(fG, 0.7);
      break;
    case 'winterForest':
      Am = 0.11 * Math.pow(fMHz, 0.752);
      gamma = 0.12 * Math.pow(fG, 0.8);
      s = 2.0 * Math.pow(fG, 0.7);
      break;
    case 'urban':
    default:
      Am = 1.2 * Math.pow(fMHz, 0.4);
      gamma = 0.1;
      s = 6.0 * Math.pow(fG, 0.3);
      break;
  }
  const raw = Am * (1 - Math.exp((-gamma * dM) / Am)) + s * dKm;
  const canopy = ENVIRONMENTS[env].canopyM;
  const above = (hTx > canopy ? 1 : 0) + (hRx > canopy ? 1 : 0);
  const factor = above === 2 ? 0.25 : above === 1 ? 0.6 : 1;
  return raw * factor;
}

// ---------------------------------------------------------------- formátování

export function fmtPowerMw(mw: number): string {
  if (mw >= 1000) return `${(mw / 1000).toFixed(mw >= 10000 ? 0 : 2)} W`;
  if (mw >= 10) return `${mw.toFixed(0)} mW`;
  if (mw >= 1) return `${mw.toFixed(1)} mW`;
  return `${mw.toFixed(2)} mW`;
}

export function fmtLength(m: number): string {
  if (m >= 1) return `${m.toFixed(2).replace('.', ',')} m`;
  return `${(m * 100).toFixed(1).replace('.', ',')} cm`;
}

export const fmtNum = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
