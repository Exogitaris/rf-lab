import type { AntennaId, EnvId } from '../physics/rfMath';
import type { Modulation, SF } from '../physics/lora';
import { DEFAULT_DEVICES, type Device } from '../physics/devices';

export type NoiseMode = 'forest' | 'city' | 'custom';
export type ObstacleType = 'hill' | 'trees';

export interface SimParams {
  // A. frekvence a modulace
  fMHz: number;
  mod: Modulation;
  sf: SF;
  bwKHz: number;
  // B. vysílač, přijímač, antény
  txDbm: number;
  txAnt: AntennaId;
  rxAnt: AntennaId;
  txAimDeg: number; // odchylka natočení Yagi TX od směru na RX
  rxAimDeg: number;
  polDeg: number;
  cableDb: number;
  hTx: number;
  hRx: number;
  // C. prostředí
  distKm: number;
  env: EnvId;
  obstacleOn: boolean;
  obstacleType: ObstacleType;
  obstaclePos: number; // 0..1 podél trasy
  obstacleH: number; // m
  // D. rušení
  noiseMode: NoiseMode;
  noiseCustomDbm: number;
  /** zařízení v okolí (rušičky, cizí vysílače…) – lze přidávat, mazat a přesouvat ve 3D světě */
  devices: Device[];
  lbt: boolean;
  // E. provoz
  payloadB: number;
  intervalS: number;
}

export const BW_OPTIONS = [25, 50, 125, 250, 500, 20000];

export interface Preset {
  id: string;
  label: string;
  sub: string;
  params: Partial<SimParams>;
}

export const PRESETS: Preset[] = [
  {
    id: 'lora868', label: 'LoRa EU868', sub: '868,1 MHz · 25 mW · SF10',
    params: { fMHz: 868.1, txDbm: 14, bwKHz: 125, mod: 'lora', sf: 10, txAnt: 'whip', rxAnt: 'whip', payloadB: 20, intervalS: 60, lbt: false },
  },
  {
    id: 'mesh869', label: 'Meshtastic 869,5', sub: 'lesní turbo · 22 dBm · SF11',
    params: { fMHz: 869.525, txDbm: 22, bwKHz: 125, mod: 'lora', sf: 11, txAnt: 'ext3', rxAnt: 'ext3', payloadB: 20, intervalS: 15, lbt: false },
  },
  {
    id: 'vhf169', label: 'VHF tracker 169', sub: 'styl Garmin · 200 mW · FSK',
    params: { fMHz: 169.45, txDbm: 23, bwKHz: 25, mod: 'fsk', txAnt: 'whip', rxAnt: 'whip', payloadB: 14, intervalS: 2.5, lbt: false },
  },
  {
    id: 'ism433', label: '433 MHz ISM', sub: '10 mW · SF9',
    params: { fMHz: 433.92, txDbm: 10, bwKHz: 125, mod: 'lora', sf: 9, txAnt: 'whip', rxAnt: 'whip', payloadB: 20, intervalS: 10, lbt: false },
  },
  {
    id: 'wifi', label: 'Wi-Fi 2,4 GHz', sub: '100 mW · 20 MHz',
    params: { fMHz: 2412, txDbm: 20, bwKHz: 20000, mod: 'ofdm', txAnt: 'pcb', rxAnt: 'whip', payloadB: 100, intervalS: 2, lbt: true },
  },
];

export const DEFAULT_PARAMS: SimParams = {
  fMHz: 868.1,
  mod: 'lora',
  sf: 10,
  bwKHz: 125,
  txDbm: 14,
  txAnt: 'whip',
  rxAnt: 'whip',
  txAimDeg: 0,
  rxAimDeg: 0,
  polDeg: 0,
  cableDb: 0.5,
  hTx: 2,
  hRx: 2,
  distKm: 2,
  env: 'winterForest',
  obstacleOn: false,
  obstacleType: 'hill',
  obstaclePos: 0.5,
  obstacleH: 25,
  noiseMode: 'forest',
  noiseCustomDbm: -112,
  devices: DEFAULT_DEVICES,
  lbt: false,
  payloadB: 20,
  intervalS: 60,
};
