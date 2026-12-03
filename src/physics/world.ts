/**
 * Čistá logika 3D světa: výšková mapa terénu, mapa pokrytí (síla signálu v každém bodě)
 * a okolní vysílače, které „slyší“ přijímací anténa. Bez závislosti na three.js.
 *
 * Souřadnice v km: TX leží v (0, 0), RX v (D, 0); osa x = směr TX→RX, osa z = do strany.
 */
import type { SimParams } from '../state/params';
import { DEVICE_TEMPLATES, type Device, type DeviceKind } from './devices';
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

export function obstacleHeightAt(p: SimParams, xKm: number): number {
  if (!p.obstacleOn) return 0;
  const D = p.distKm;
  const c = p.obstaclePos * D;
  if (p.obstacleType === 'hill') {
    const half = Math.max(0.12 * D, 0.03);
    const u = (xKm - c) / half;
    if (Math.abs(u) >= 1) return 0;
    return p.obstacleH * 0.5 * (1 + Math.cos(Math.PI * u));
  }
  // blok vzrostlého lesa – plochý vrch s mírným náběhem
  const half = Math.max(0.1 * D, 0.03);
  const u = Math.abs(xKm - c) / half;
  if (u >= 1) return 0;
  return u < 0.85 ? p.obstacleH : p.obstacleH * (1 - (u - 0.85) / 0.15);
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
  /** síla signálu z TX v každém bodě (dBm) – rezerva = rssi − citlivost se počítá až při barvení */
  rssi: Float32Array;
}

/** Mapa pokrytí. Nezávisí na zařízeních v okolí, takže se při jejich přetahování nepřepočítává. */
export function computeCoverage(p: SimParams, n = 72): Coverage {
  const ext = worldExtent(p.distKm);
  const heights = new Float32Array(n * n);
  const rssi = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const z = ext.z0 + ((ext.z1 - ext.z0) * j) / (n - 1);
    for (let i = 0; i < n; i++) {
      const x = ext.x0 + ((ext.x1 - ext.x0) * i) / (n - 1);
      heights[j * n + i] = groundM(p, x, z);
      rssi[j * n + i] = signalAt(p, 0, x, z).rssiDbm;
    }
  }
  return { n, ext, heights, rssi };
}

// ------------------------------------------------------------ zařízení v okolí

/** Útlum terénu (difrakce přes kopce/les nebo odraz od země – větší z obou) mezi dvěma body. */
export function terrainLossBetween(
  p: SimParams, ax: number, az: number, haM: number, bx: number, bz: number, hbM: number, samples = 18,
): number {
  const d = Math.max(Math.hypot(bx - ax, bz - az), 0.005);
  const ga = groundM(p, ax, az), gb = groundM(p, bx, bz);
  const ta = ga + haM, tb = gb + hbM;
  let maxNu = -Infinity;
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const g = blockingM(p, ax + t * (bx - ax), az + t * (bz - az)) + earthBulgeM(t * d, (1 - t) * d);
    const los = ta + t * (tb - ta);
    const nu = fresnelNu(g - los, fresnelRadiusM(t * d, (1 - t) * d, p.fMHz));
    if (nu > maxNu) maxNu = nu;
  }
  return Math.max(knifeEdgeLossDb(maxNu), planeEarthExcessDb(d, p.fMHz, Math.max(haM, 0.5), Math.max(hbM, 0.5)));
}

export interface DeviceRx {
  dev: Device;
  name: string;
  color: string;
  xKm: number;
  zKm: number;
  distKm: number;
  /** azimut z pohledu RX, ° od směru RX→TX (kladně na stranu +z) */
  azFromRxDeg: number;
  rxGainDbi: number;
  /** celkový výkon zařízení na vstupu přijímače (dBm) */
  rxDbm: number;
  /** jaká část výkonu padne do našeho kanálu (0…1) */
  inBandFrac: number;
  /** výkon v našem kanálu (dBm), −∞ = mimo kanál */
  inBandDbm: number;
}

/** Jaká část signálu [df ± bw/2] padne do kanálu [−0,5; 0,5] (vše v násobcích šířky kanálu). */
export function overlapFrac(dfBw: number, bwBw: number): number {
  const lo = Math.max(-0.5, dfBw - bwBw / 2), hi = Math.min(0.5, dfBw + bwBw / 2);
  return hi > lo ? (hi - lo) / Math.max(bwBw, 1e-6) : 0;
}

/** Číslování zařízení stejného typu („Rušička 2“). */
export function deviceNames(devices: Device[]): Map<string, string> {
  const count: Partial<Record<DeviceKind, number>> = {};
  const total: Partial<Record<DeviceKind, number>> = {};
  for (const d of devices) total[d.kind] = (total[d.kind] ?? 0) + 1;
  const out = new Map<string, string>();
  for (const d of devices) {
    const k = (count[d.kind] = (count[d.kind] ?? 0) + 1);
    out.set(d.id, DEVICE_TEMPLATES[d.kind].name + ((total[d.kind] ?? 0) > 1 ? ` ${k}` : ''));
  }
  return out;
}

/** Co z každého zařízení dorazí do přijímače (stejný model šíření jako hlavní spoj). */
export function devicesAtRx(p: SimParams): DeviceRx[] {
  const D = Math.max(p.distKm, 0.01);
  const rxA = ANTENNAS[p.rxAnt];
  const names = deviceNames(p.devices);
  return p.devices.map((dev) => {
    const t = DEVICE_TEMPLATES[dev.kind];
    const x = dev.u * D, z = dev.v * D;
    const dist = Math.max(Math.hypot(D - x, z), 0.005);
    const az = (Math.atan2(z, D - x) * 180) / Math.PI;
    const elRad = Math.atan2(t.hM - p.hRx, dist * 1000);
    const g = effectiveGainDbi(rxA, elRad, wrapDeg(az - p.rxAimDeg));
    const loss = fsplDb(dist, p.fMHz) + environmentLossDb(p.env, p.fMHz, dist, t.hM, p.hRx)
      + terrainLossBetween(p, x, z, t.hM, D, 0, p.hRx);
    const rxDbm = dev.eirpDbm - loss + g;
    const frac = overlapFrac(dev.dfBw, dev.bwBw);
    return {
      dev, name: names.get(dev.id) ?? t.name, color: t.color, xKm: x, zKm: z, distKm: dist, azFromRxDeg: az,
      rxGainDbi: g, rxDbm, inBandFrac: frac, inBandDbm: frac > 0 ? rxDbm + 10 * Math.log10(frac) : -Infinity,
    };
  });
}

// ------------------------------------------------------------ zdroje pro spektrum přijímače

export type EmitterKind = 'signal' | DeviceKind;

export interface Emitter {
  id: string;
  name: string;
  kind: EmitterKind;
  color: string;
  xKm: number;
  zKm: number;
  azFromRxDeg: number;
  dfHz: number;
  bwHz: number;
  rxDbm: number;
  rxGainDbi: number;
  note: string;
}

export function computeEmitters(p: SimParams, rssiDbm: number, gRxToTx: number, devs: DeviceRx[]): Emitter[] {
  const bw = p.bwKHz * 1000;
  const list: Emitter[] = [{
    id: 'tx', name: 'Tvůj vysílač (TX)', kind: 'signal', color: '#39ff9f', xKm: 0, zKm: 0, azFromRxDeg: 0,
    dfHz: 0, bwHz: bw, rxDbm: rssiDbm, rxGainDbi: gRxToTx, note: 'Užitečný signál, který chceš přijmout.',
  }];
  for (const d of devs) {
    list.push({
      id: d.dev.id, name: d.name, kind: d.dev.kind, color: d.color, xKm: d.xKm, zKm: d.zKm, azFromRxDeg: d.azFromRxDeg,
      dfHz: d.dev.dfBw * bw, bwHz: d.dev.bwBw * bw, rxDbm: d.rxDbm, rxGainDbi: d.rxGainDbi,
      note: d.inBandFrac <= 0 ? 'Mimo tvůj kanál – nevadí.' : d.inBandFrac >= 0.99 ? 'Celé v tvém kanálu – zvedá šum.' : `Do tvého kanálu zasahuje ${Math.round(d.inBandFrac * 100)} %.`,
    });
  }
  return list;
}
