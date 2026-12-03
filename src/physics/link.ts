/**
 * Kompletní výpočet rádiového spoje z parametrů simulace (čistá funkce).
 */
import type { SimParams } from '../state/params';
import {
  ANTENNAS, DBI_TO_DBD, dbmToMw, earthBulgeM, effectiveGainDbi, environmentLossDb, fresnelNu,
  fresnelRadiusM, fsplDb, knifeEdgeLossDb, planeEarthExcessDb, polarizationLossDb, quarterWaveM, sumDbm,
  thermalNoiseDbm, wavelengthM,
} from './rfMath';
import { RX_NF_DB, requiredSnrDb, timeOnAir, type ToaBreakdown } from './lora';
import { checkRegulations, type RegResult } from './regulations';
import { devicesAtRx, obstacleHeightAt, type DeviceRx } from './world';

export const LBT_THRESHOLD_DBM = -90;

export interface ProfilePoint {
  xKm: number;
  groundM: number; // zakřivení Země + překážka
  obstacleM: number; // výška samotné překážky nad terénem
  losM: number;
  r1M: number;
  obstructionPct: number; // průnik do 1. FZ v % poloměru
}

export type PacketFate = 'ok' | 'edge' | 'lost' | 'deferred';

export interface LinkResult {
  lambdaM: number;
  quarterM: number;
  bwHz: number;
  // antény
  elevTxDeg: number;
  gTxDbi: number;
  gRxDbi: number;
  gTxNominal: number;
  eirpDbm: number;
  erpDbm: number;
  erpMw: number;
  // ztráty
  fspl: number;
  envLoss: number;
  groundLoss: number;
  obstacleLoss: number;
  polLoss: number;
  cableLoss: number;
  // terén
  profile: ProfilePoint[];
  maxObstructionPct: number;
  maxObstructionAtKm: number;
  maxNu: number;
  // příjem
  rssiDbm: number;
  thermalDbm: number;
  ambientDbm: number;
  /** součet rušení ze všech zařízení v okolí, které padne do našeho kanálu (null = žádné) */
  interfInBandDbm: number | null;
  /** co z jednotlivých zařízení dorazí do přijímače */
  devices: DeviceRx[];
  /** celkový výkon rušiček na vstupu přijímače (pro simulované SDR), null = žádná */
  jammerRxDbm: number | null;
  jammerBwHz: number;
  noiseDbm: number;
  snrDb: number;
  reqSnrDb: number;
  sensitivityDbm: number;
  marginDb: number;
  successProb: number;
  belowNoiseDecoded: boolean;
  lbtBusy: boolean;
  fate: PacketFate;
  // provoz
  toa: ToaBreakdown;
  dutyPct: number;
  silenceAfterS: number;
  reg: RegResult;
}

const PROFILE_N = 160;

export function ambientNoiseDbm(p: SimParams, bwHz: number): number {
  const ref = p.noiseMode === 'forest' ? -120 : p.noiseMode === 'city' ? -105 : p.noiseCustomDbm;
  // hladina je zadána pro referenční šířku 125 kHz, škálujeme na šířku kanálu
  return ref + 10 * Math.log10(bwHz / 125_000);
}


export function computeLink(p: SimParams): LinkResult {
  const bwHz = p.bwKHz * 1000;
  const D = Math.max(p.distKm, 0.01);
  const dM = D * 1000;
  const txA = ANTENNAS[p.txAnt];
  const rxA = ANTENNAS[p.rxAnt];

  // úhel elevace k protistanici (kladný = RX je výš)
  const el = Math.atan2(p.hRx - p.hTx, dM);
  const gTx = effectiveGainDbi(txA, el, p.txAimDeg);
  const gRx = effectiveGainDbi(rxA, -el, p.rxAimDeg);
  const gTxNominal = txA.gainDbi - txA.mismatchDb;
  const eirp = p.txDbm - p.cableDb + gTxNominal;
  const erp = eirp - DBI_TO_DBD;

  const fspl = fsplDb(D, p.fMHz);
  const envLoss = environmentLossDb(p.env, p.fMHz, D, p.hTx, p.hRx);
  const polLoss = polarizationLossDb(p.polDeg);

  // terénní profil a Fresnelova zóna
  const profile: ProfilePoint[] = [];
  let maxNu = -Infinity;
  let maxObs = 0;
  let maxObsAt = D / 2;
  for (let i = 0; i <= PROFILE_N; i++) {
    const x = (i / PROFILE_N) * D;
    const bulge = earthBulgeM(x, D - x);
    const obst = obstacleHeightAt(p, x);
    const ground = bulge + obst;
    const los = p.hTx + ((p.hRx - p.hTx) * x) / D;
    const r1 = fresnelRadiusM(x, D - x, p.fMHz);
    let obsPct = 0;
    if (i > 0 && i < PROFILE_N && r1 > 0) {
      obsPct = Math.max(0, ((ground - (los - r1)) / r1) * 100);
      const nu = fresnelNu(ground - los, r1);
      if (nu > maxNu) maxNu = nu;
      if (obsPct > maxObs) { maxObs = obsPct; maxObsAt = x; }
    }
    profile.push({ xKm: x, groundM: ground, obstacleM: obst, losM: los, r1M: r1, obstructionPct: obsPct });
  }
  const diffLoss = knifeEdgeLossDb(maxNu);
  const groundLoss = planeEarthExcessDb(D, p.fMHz, Math.max(p.hTx, 0.5), Math.max(p.hRx, 0.5));
  // dvoupaprskový model a difrakce popisují stejný jev (zem v FZ) – nesčítáme je dvakrát
  const obstacleLoss = Math.max(0, diffLoss - groundLoss);

  const rssi = p.txDbm - p.cableDb + gTx - fspl - envLoss - groundLoss - obstacleLoss - polLoss + gRx;

  const thermal = thermalNoiseDbm(bwHz, RX_NF_DB);
  const ambient = ambientNoiseDbm(p, bwHz);
  const devices = devicesAtRx(p);
  const inBand = devices.filter((d) => d.inBandFrac > 0).map((d) => d.inBandDbm);
  const jamInBand: number | null = inBand.length ? sumDbm(...inBand) : null;
  const jams = devices.filter((d) => d.dev.kind === 'jammer');
  const jammerRxDbm = jams.length ? sumDbm(...jams.map((d) => d.rxDbm)) : null;
  const jammerBwHz = jams.length ? Math.max(...jams.map((d) => d.dev.bwBw)) * bwHz : 0;
  const noise = jamInBand === null ? sumDbm(thermal, ambient) : sumDbm(thermal, ambient, jamInBand);
  const snr = rssi - noise;
  const req = requiredSnrDb(p.mod, p.sf);
  const margin = snr - req;
  const successProb = 1 / (1 + Math.exp(-margin / 1.6));
  const channelEnergy = jamInBand === null ? ambient : sumDbm(ambient, jamInBand);
  const lbtBusy = p.lbt && channelEnergy > LBT_THRESHOLD_DBM;

  let fate: PacketFate = margin >= 3 ? 'ok' : margin >= -1 ? 'edge' : 'lost';
  if (lbtBusy) fate = 'deferred';

  const toa = timeOnAir(p.mod, p.payloadB, p.sf, bwHz);
  const dutyPct = (toa.toaS / p.intervalS) * 100;

  const reg = checkRegulations({ fMHz: p.fMHz, bwKHz: p.bwKHz, erpDbm: erp, dutyPct: lbtBusy ? 0 : dutyPct });
  const bandDc = reg.band ? reg.band.maxDutyPct / 100 : 0.01;

  return {
    lambdaM: wavelengthM(p.fMHz),
    quarterM: quarterWaveM(p.fMHz),
    bwHz,
    elevTxDeg: (el * 180) / Math.PI,
    gTxDbi: gTx,
    gRxDbi: gRx,
    gTxNominal,
    eirpDbm: eirp,
    erpDbm: erp,
    erpMw: dbmToMw(erp),
    fspl,
    envLoss,
    groundLoss,
    obstacleLoss,
    polLoss,
    cableLoss: p.cableDb,
    profile,
    maxObstructionPct: maxObs,
    maxObstructionAtKm: maxObsAt,
    maxNu,
    rssiDbm: rssi,
    thermalDbm: thermal,
    ambientDbm: ambient,
    interfInBandDbm: jamInBand,
    devices,
    jammerRxDbm,
    jammerBwHz,
    noiseDbm: noise,
    snrDb: snr,
    reqSnrDb: req,
    sensitivityDbm: noise + req,
    marginDb: margin,
    successProb,
    belowNoiseDecoded: p.mod === 'lora' && snr < 0 && margin >= 0 && !lbtBusy,
    lbtBusy,
    fate,
    toa,
    dutyPct,
    silenceAfterS: bandDc < 1 ? toa.toaS * (1 / bandDc - 1) : 0,
    reg,
  };
}

/** Maximální dosah (km) při současném nastavení – binární hledání marginu = 0. */
export function estimateRangeKm(p: SimParams): number {
  let lo = 0.01, hi = 200;
  const m = (d: number) => computeLinkMarginFast(p, d);
  if (m(lo) < 0) return 0;
  if (m(hi) > 0) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = Math.sqrt(lo * hi);
    if (m(mid) >= 0) lo = mid; else hi = mid;
  }
  return lo;
}

function computeLinkMarginFast(p: SimParams, d: number): number {
  // bez překážky (ta je vázaná na konkrétní trasu)
  return computeLink({ ...p, distKm: d, obstacleOn: false }).marginDb;
}
