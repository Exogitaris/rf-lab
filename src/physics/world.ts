/**
 * Čistá logika 3D světa: výšková mapa terénu, mapa pokrytí (síla signálu v každém bodě)
 * a okolní vysílače, které „slyší“ přijímací anténa. Bez závislosti na three.js.
 *
 * Souřadnice v km: TX leží v (0, 0), RX v (D, 0); osa x = směr TX→RX, osa z = do strany.
 */
import type { SimParams } from '../state/params';
import { JAMMER_AZ_DEG, obstacleHeightAt } from './link';
import {
  ANTENNAS, earthBulgeM, effectiveGainDbi, environmentLossDb, fresnelNu, fresnelRadiusM, fsplDb, knifeEdgeLossDb,
  planeEarthExcessDb, polarizationLossDb,
} from './rfMath';

export interface WorldExtent { x0: number; x1: number; z0: number; z1: number }

/** Rozsah zobrazeného světa v km (roste se vzdáleností TX–RX). */
export function worldExtent(D: number): WorldExtent {
  const half = 0.92 * D;
  return { x0: D / 2 - half, x1: D / 2 + half, z0: -half, z1: half };
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Okolní kopce mimo trasu (m). Koridor mezi TX a RX je zarovnaný, aby 3D pohled
 * odpovídal 2D profilu – terén mimo trasu ale vrhá „rádiové stíny“ na mapě pokrytí.
 */
export function hillsM(D: number, xKm: number, zKm: number): number {
  const u = xKm / D, v = zKm / D;
  const n =
    0.55 * Math.sin(u * 4.1 + 1.3) * Math.cos(v * 3.3 - 0.4) +
    0.30 * Math.sin(u * 7.9 - v * 5.2 + 2.1) +
    0.20 * Math.cos(u * 11.3 + v * 9.7) +
    0.35 * Math.cos(v * 2.2 + 0.7);
  const base = Math.max(0, n + 0.35) * 32; // 0 … ~45 m
  // zarovnání koridoru TX–RX a okolí stožárů
  const along = u < 0 ? -u : u > 1 ? u - 1 : 0;
  const corridor = smooth(0.05, 0.28, Math.sqrt(v * v + along * along));
  const nearTx = smooth(0.04, 0.14, Math.hypot(u, v));
  const nearRx = smooth(0.04, 0.14, Math.hypot(u - 1, v));
  return base * corridor * nearTx * nearRx;
}

/** Překážka z ovládacího panelu rozšířená do 3D (hřbet kolmo na trasu). */
export function obstacle3dM(p: SimParams, xKm: number, zKm: number): number {
  if (!p.obstacleOn) return 0;
  const D = p.distKm;
  const lateral = 0.32 * D;
  const fz = Math.abs(zKm) / lateral;
  if (fz >= 1) return 0;
  const w = 0.5 * (1 + Math.cos(Math.PI * fz));
  // stejný podélný tvar jako ve 2D profilu, škálovaný do stran
  return obstacleHeightAt(p, xKm) * (p.obstacleType === 'trees' ? (fz < 0.85 ? 1 : w) : w);
}

export function groundM(p: SimParams, xKm: number, zKm: number): number {
  return hillsM(p.distKm, xKm, zKm) + (p.obstacleType === 'hill' ? obstacle3dM(p, xKm, zKm) : 0);
}

/** Výška všeho, co může stínit (terén + blok lesa). */
export function blockingM(p: SimParams, xKm: number, zKm: number): number {
  return hillsM(p.distKm, xKm, zKm) + obstacle3dM(p, xKm, zKm);
}

const wrapDeg = (a: number) => {
  let x = ((a + 180) % 360 + 360) % 360 - 180;
  return x;
};

export interface PointSignal {
  rssiDbm: number;
  marginDb: number;
  terrainLossDb: number;
}

/**
 * Síla signálu z TX v bodě (x, z), kdyby tam stál přijímač ve výšce hRx.
 * Stejný model jako hlavní link: FSPL + prostředí + max(difrakce, odraz od země) + antény.
 */
export function signalAt(p: SimParams, sensitivityDbm: number, xKm: number, zKm: number, samples = 18): PointSignal {
  const d = Math.max(Math.hypot(xKm, zKm), 0.005);
  const hP = groundM(p, xKm, zKm);
  const hTop = hP + p.hRx;
  let maxNu = -Infinity;
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const g = blockingM(p, t * xKm, t * zKm) + earthBulgeM(t * d, (1 - t) * d);
    const los = p.hTx + t * (hTop - p.hTx);
    const r1 = fresnelRadiusM(t * d, (1 - t) * d, p.fMHz);
    const nu = fresnelNu(g - los, r1);
    if (nu > maxNu) maxNu = nu;
  }
  const diff = knifeEdgeLossDb(maxNu);
  const ground = planeEarthExcessDb(d, p.fMHz, Math.max(p.hTx, 0.5), Math.max(p.hRx, 0.5));
  const terrainLoss = Math.max(diff, ground);
  const el = Math.atan2(hTop - p.hTx, d * 1000);
  const azDeg = (Math.atan2(zKm, xKm) * 180) / Math.PI;
  const gTx = effectiveGainDbi(ANTENNAS[p.txAnt], el, wrapDeg(azDeg - p.txAimDeg));
  const rxA = ANTENNAS[p.rxAnt];
  const gRx = rxA.gainDbi - rxA.mismatchDb;
  const rssi = p.txDbm - p.cableDb + gTx - fsplDb(d, p.fMHz) - environmentLossDb(p.env, p.fMHz, d, p.hTx, p.hRx)
    - terrainLoss - polarizationLossDb(p.polDeg) + gRx;
  return { rssiDbm: rssi, marginDb: rssi - sensitivityDbm, terrainLossDb: terrainLoss };
}

export interface Coverage {
  n: number; // vrcholů na stranu
  ext: WorldExtent;
  heights: Float32Array; // m
  margins: Float32Array; // dB
}

export function computeCoverage(p: SimParams, sensitivityDbm: number, n = 72): Coverage {
  const ext = worldExtent(p.distKm);
  const heights = new Float32Array(n * n);
  const margins = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const z = ext.z0 + ((ext.z1 - ext.z0) * j) / (n - 1);
    for (let i = 0; i < n; i++) {
      const x = ext.x0 + ((ext.x1 - ext.x0) * i) / (n - 1);
      heights[j * n + i] = groundM(p, x, z);
      margins[j * n + i] = signalAt(p, sensitivityDbm, x, z).marginDb;
    }
  }
  return { n, ext, heights, margins };
}

// ------------------------------------------------------------ okolní vysílače

export type EmitterKind = 'signal' | 'lora' | 'narrow' | 'wide' | 'jammer';

export interface Emitter {
  id: string;
  name: string;
  kind: EmitterKind;
  color: string;
  xKm: number;
  zKm: number;
  /** azimut z pohledu RX, ° od směru RX→TX (kladně na stranu +z) */
  azFromRxDeg: number;
  dfHz: number;
  bwHz: number;
  /** přijatý výkon (dBm) s aktuální RX anténou */
  rxDbm: number;
  /** zisk RX antény směrem k vysílači */
  rxGainDbi: number;
  note: string;
}

/** Bod ve vzdálenosti dist od RX pod azimutem az (° od směru na TX, kladně k +z). */
function fromRx(D: number, azDeg: number, distKm: number): [number, number] {
  const a = (azDeg * Math.PI) / 180;
  return [D - Math.cos(a) * distKm, Math.sin(a) * distKm];
}

export function computeEmitters(p: SimParams, rssiDbm: number, gRxToTx: number): Emitter[] {
  const D = p.distKm;
  const bw = p.bwKHz * 1000;
  const rxA = ANTENNAS[p.rxAnt];
  const list: Emitter[] = [];
  const gainToward = (az: number) => effectiveGainDbi(rxA, 0, wrapDeg(az - p.rxAimDeg));

  list.push({
    id: 'tx', name: 'Tvůj vysílač (TX)', kind: 'signal', color: '#39ff9f', xKm: 0, zKm: 0, azFromRxDeg: 0,
    dfHz: 0, bwHz: bw, rxDbm: rssiDbm, rxGainDbi: gRxToTx, note: 'Užitečný signál, který chceš přijmout.',
  });

  const bg: { id: string; name: string; kind: EmitterKind; color: string; az: number; dist: number; df: number; bwF: number; eirp: number; note: string }[] = [
    { id: 'node', name: 'Cizí LoRa uzel', kind: 'lora', color: '#5aa9ff', az: 35, dist: 0.55, df: -1.8, bwF: 1, eirp: 14, note: 'Soused na vedlejším kanálu.' },
    { id: 'telem', name: 'Úzkopásmová telemetrie', kind: 'narrow', color: '#ffb547', az: 160, dist: 0.32, df: 1.6, bwF: 0.12, eirp: 10, note: 'Za zády přijímače.' },
    { id: 'emi', name: 'Rušivá elektronika (měnič, LED)', kind: 'wide', color: '#c48aff', az: -65, dist: 0.3, df: 0.7, bwF: 1.4, eirp: -8, note: 'Široký šum, zasahuje i do tvého kanálu.' },
  ];
  for (const b of bg) {
    const dist = b.dist * D;
    const [x, z] = fromRx(D, b.az, dist);
    const g = gainToward(b.az);
    const loss = fsplDb(dist, p.fMHz) + environmentLossDb(p.env, p.fMHz, dist, 3, p.hRx) + planeEarthExcessDb(dist, p.fMHz, 3, Math.max(p.hRx, 0.5));
    list.push({
      id: b.id, name: b.name, kind: b.kind, color: b.color, xKm: x, zKm: z, azFromRxDeg: b.az,
      dfHz: b.df * bw, bwHz: b.bwF * bw, rxDbm: b.eirp - loss + g, rxGainDbi: g, note: b.note,
    });
  }
  if (p.jammerOn) {
    const [x, z] = fromRx(D, JAMMER_AZ_DEG, 0.22 * D);
    const g = gainToward(JAMMER_AZ_DEG);
    list.push({
      id: 'jam', name: 'Rušička', kind: 'jammer', color: '#ff5ad1', xKm: x, zKm: z, azFromRxDeg: JAMMER_AZ_DEG,
      dfHz: 0, bwHz: p.jammerBwKHz * 1000, rxDbm: p.jammerDbm + g, rxGainDbi: g, note: 'Přímo v tvém kanálu – zvedá šum.',
    });
  }
  return list;
}
