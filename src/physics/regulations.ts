/**
 * Zjednodušená validace proti všeobecnému oprávnění ČTÚ VO-R/10 (zařízení krátkého dosahu)
 * a VO-R/12 (širokopásmové datové systémy 2,4 GHz). Hodnoty dle přílohy pro
 * nespecifická SRD zařízení – pro výuku, nikoliv jako právní výklad.
 */
import { DBI_TO_DBD, dbmToMw, fmtNum, fmtPowerMw } from './rfMath';

export interface Band {
  id: string;
  name: string;
  fMinMHz: number;
  fMaxMHz: number;
  /** max. výkon ERP v mW (u 2,4 GHz převedeno z e.i.r.p.) */
  maxErpMw: number;
  /** max. střída v procentech (100 = bez omezení) */
  maxDutyPct: number;
  /** max. šířka kanálu v kHz (undefined = neomezeno) */
  maxBwKHz?: number;
  source: string;
  note?: string;
}

export const BANDS: Band[] = [
  { id: '169', name: '169,400–169,475 MHz', fMinMHz: 169.4, fMaxMHz: 169.475, maxErpMw: 500, maxDutyPct: 1, maxBwKHz: 50, source: 'VO-R/10', note: 'Měřiče, sledování osob a zvířat.' },
  { id: '433', name: '433,050–434,790 MHz', fMinMHz: 433.05, fMaxMHz: 434.79, maxErpMw: 10, maxDutyPct: 10, source: 'VO-R/10' },
  { id: '863', name: '863,000–865,000 MHz', fMinMHz: 863, fMaxMHz: 865, maxErpMw: 25, maxDutyPct: 0.1, source: 'VO-R/10', note: 'Alternativně LBT + AFA.' },
  { id: '865', name: '865,000–868,000 MHz', fMinMHz: 865, fMaxMHz: 868, maxErpMw: 25, maxDutyPct: 1, source: 'VO-R/10', note: 'Alternativně LBT + AFA.' },
  { id: '868', name: '868,000–868,600 MHz (g1)', fMinMHz: 868, fMaxMHz: 868.6, maxErpMw: 25, maxDutyPct: 1, source: 'VO-R/10', note: 'Hlavní LoRaWAN kanály 868,1 / 868,3 / 868,5.' },
  { id: '868.7', name: '868,700–869,200 MHz (g2)', fMinMHz: 868.7, fMaxMHz: 869.2, maxErpMw: 25, maxDutyPct: 0.1, source: 'VO-R/10' },
  { id: '869.4', name: '869,400–869,650 MHz (g3)', fMinMHz: 869.4, fMaxMHz: 869.65, maxErpMw: 500, maxDutyPct: 10, source: 'VO-R/10', note: '„Turbo“ podpásmo – 500 mW ERP, 10 % střída.' },
  { id: '869.7', name: '869,700–870,000 MHz (g4)', fMinMHz: 869.7, fMaxMHz: 870, maxErpMw: 25, maxDutyPct: 1, source: 'VO-R/10' },
  { id: '2400', name: '2 400–2 483,5 MHz', fMinMHz: 2400, fMaxMHz: 2483.5, maxErpMw: 100 / Math.pow(10, DBI_TO_DBD / 10), maxDutyPct: 100, source: 'VO-R/12', note: 'Wi-Fi: 100 mW e.i.r.p., přístup ke kanálu přes LBT/DAA.' },
];

export interface RegInput {
  fMHz: number;
  bwKHz: number;
  erpDbm: number;
  dutyPct: number;
}

export interface RegResult {
  band: Band | null;
  ok: boolean;
  violations: string[];
  infos: string[];
  allowedTxPerHourS: number;
  maxErpMw: number;
}

export function findBand(fMHz: number): Band | null {
  return BANDS.find((b) => fMHz >= b.fMinMHz && fMHz <= b.fMaxMHz) ?? null;
}

export function checkRegulations(inp: RegInput): RegResult {
  const band = findBand(inp.fMHz);
  const violations: string[] = [];
  const infos: string[] = [];
  const erpMw = dbmToMw(inp.erpDbm);

  if (!band) {
    violations.push(`Mimo bezlicenční pásmo: ${fmtNum(inp.fMHz, 3)} MHz neleží v žádném pásmu VO-R/10 – provoz vyžaduje individuální oprávnění.`);
    return { band: null, ok: false, violations, infos, allowedTxPerHourS: 0, maxErpMw: 0 };
  }

  const lo = inp.fMHz - inp.bwKHz / 2000;
  const hi = inp.fMHz + inp.bwKHz / 2000;
  if (lo < band.fMinMHz - 1e-9 || hi > band.fMaxMHz + 1e-9) {
    violations.push(`Kanál ${fmtNum(lo, 3)}–${fmtNum(hi, 3)} MHz přesahuje okraj pásma ${band.name} – zmenši šířku pásma nebo posuň nosnou.`);
  }
  if (band.maxBwKHz && inp.bwKHz > band.maxBwKHz) {
    violations.push(`Překročena max. šířka kanálu: ${inp.bwKHz} kHz > ${band.maxBwKHz} kHz.`);
  }
  if (erpMw > band.maxErpMw * 1.005) {
    violations.push(`Překročen limit ERP: ${fmtPowerMw(erpMw)} > ${fmtPowerMw(band.maxErpMw)} – sniž výkon TX nebo zisk antény.`);
  }
  if (inp.dutyPct > band.maxDutyPct + 1e-9) {
    violations.push(`Překročen Duty Cycle ${fmtNum(band.maxDutyPct, band.maxDutyPct < 1 ? 1 : 0)} %: skutečná střída ${fmtNum(inp.dutyPct, 2)} % – prodluž interval, zkrať paket nebo sniž SF.`);
  }
  if (band.note) infos.push(band.note);
  infos.push(`Limit pásma: ${fmtPowerMw(band.maxErpMw)} ERP, střída ≤ ${fmtNum(band.maxDutyPct, band.maxDutyPct < 1 ? 1 : 0)} % (${band.source}).`);

  return {
    band,
    ok: violations.length === 0,
    violations,
    infos,
    allowedTxPerHourS: (band.maxDutyPct / 100) * 3600,
    maxErpMw: band.maxErpMw,
  };
}
