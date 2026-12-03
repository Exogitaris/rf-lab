/**
 * Modulace: LoRa (CSS), FSK/GFSK a OFDM (Wi-Fi) – požadované SNR, citlivost, Time on Air.
 */
import { thermalNoiseDbm } from './rfMath';

export type Modulation = 'lora' | 'fsk' | 'ofdm';
export type SF = 7 | 8 | 9 | 10 | 11 | 12;
export const SFS: SF[] = [7, 8, 9, 10, 11, 12];

/** Šumové číslo přijímače (typicky SX126x / SX127x ≈ 6 dB). */
export const RX_NF_DB = 6;

/** Minimální SNR pro demodulaci LoRa (Semtech datasheet SX1276, CR 4/5). */
export const LORA_SNR_LIMIT: Record<SF, number> = {
  7: -7.5, 8: -10, 9: -12.5, 10: -15, 11: -17.5, 12: -20,
};

/** Požadované SNR pro FSK (BER ~1e-3, nekoherentní 2-FSK) a OFDM (Wi-Fi MCS0/1). */
export const FSK_SNR_REQ = 10;
export const OFDM_SNR_REQ = 10;

export function requiredSnrDb(mod: Modulation, sf: SF): number {
  if (mod === 'lora') return LORA_SNR_LIMIT[sf];
  if (mod === 'ofdm') return OFDM_SNR_REQ;
  return FSK_SNR_REQ;
}

/** Citlivost = tepelný šum v pásmu + NF + požadované SNR. */
export function sensitivityDbm(mod: Modulation, sf: SF, bwHz: number): number {
  return thermalNoiseDbm(bwHz, RX_NF_DB) + requiredSnrDb(mod, sf);
}

/** Doba trvání jednoho LoRa symbolu: Tsym = 2^SF / BW */
export const loraSymbolTimeS = (sf: SF, bwHz: number): number => Math.pow(2, sf) / bwHz;

export interface ToaBreakdown {
  toaS: number;
  preambleS: number;
  payloadS: number;
  symbols: number;
  bitrateBps: number;
}

/**
 * LoRa Time on Air dle Semtech AN1200.13:
 *  Tpreamble = (nPreamble + 4,25)·Tsym
 *  nPayload  = 8 + max( ceil( (8PL − 4SF + 28 + 16CRC − 20IH) / (4(SF − 2DE)) )·(CR + 4), 0 )
 * Výchozí: preambule 8 symbolů, explicitní hlavička, CRC zapnuto, CR 4/5,
 * Low Data Rate Optimize zapnuto, pokud Tsym > 16 ms.
 */
export function loraTimeOnAir(payloadBytes: number, sf: SF, bwHz: number, cr = 1, nPreamble = 8): ToaBreakdown {
  const tSym = loraSymbolTimeS(sf, bwHz);
  const de = tSym > 0.016 ? 1 : 0;
  const ih = 0;
  const crc = 1;
  const tPre = (nPreamble + 4.25) * tSym;
  const num = 8 * payloadBytes - 4 * sf + 28 + 16 * crc - 20 * ih;
  const den = 4 * (sf - 2 * de);
  const nPayload = 8 + Math.max(Math.ceil(num / den) * (cr + 4), 0);
  const tPay = nPayload * tSym;
  const bitrate = sf * (bwHz / Math.pow(2, sf)) * (4 / (4 + cr));
  return { toaS: tPre + tPay, preambleS: tPre, payloadS: tPay, symbols: nPreamble + 4.25 + nPayload, bitrateBps: bitrate };
}

/**
 * FSK: přenosová rychlost ≈ 0,384·BW (např. 25 kHz kanál → 9,6 kb/s),
 * rámec = preambule 4 B + sync 4 B + délka 1 B + data + CRC 2 B.
 */
export function fskTimeOnAir(payloadBytes: number, bwHz: number): ToaBreakdown {
  const bitrate = 0.384 * bwHz;
  const overhead = 4 + 4 + 1 + 2;
  const bits = (overhead + payloadBytes) * 8;
  const pre = (8 * 8) / bitrate;
  const toa = bits / bitrate;
  return { toaS: toa, preambleS: pre, payloadS: toa - pre, symbols: bits, bitrateBps: bitrate };
}

/** OFDM (Wi-Fi 802.11g, 6 Mb/s base rate): preambule 20 µs + 4 µs/OFDM symbol (24 bitů). */
export function ofdmTimeOnAir(payloadBytes: number): ToaBreakdown {
  const bits = 16 + 8 * (payloadBytes + 34) + 6; // service + MAC hlavička/FCS + tail
  const nSym = Math.ceil(bits / 24);
  const pre = 20e-6;
  const toa = pre + nSym * 4e-6;
  return { toaS: toa, preambleS: pre, payloadS: toa - pre, symbols: nSym, bitrateBps: 6e6 };
}

export function timeOnAir(mod: Modulation, payloadBytes: number, sf: SF, bwHz: number): ToaBreakdown {
  if (mod === 'lora') return loraTimeOnAir(payloadBytes, sf, bwHz);
  if (mod === 'ofdm') return ofdmTimeOnAir(payloadBytes);
  return fskTimeOnAir(payloadBytes, bwHz);
}

export const MOD_NAMES: Record<Modulation, string> = {
  lora: 'LoRa (CSS)',
  fsk: 'FSK / GFSK',
  ofdm: 'OFDM (Wi-Fi)',
};
