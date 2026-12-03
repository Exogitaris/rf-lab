/**
 * Zařízení v okolí přijímače (rušička, cizí vysílače, rušivá elektronika), která uživatel
 * může v 3D světě přidávat, mazat a přesouvat. Poloha je relativní k délce trasy TX–RX,
 * takže při změně vzdálenosti zůstanou zařízení na „stejném místě“ krajiny.
 */
export type DeviceKind = 'jammer' | 'lora' | 'narrow' | 'wide';

export interface Device {
  id: string;
  kind: DeviceKind;
  /** poloha: x / D (0 = TX, 1 = RX), z / D */
  u: number;
  v: number;
  /** vyzářený výkon (dBm EIRP) */
  eirpDbm: number;
  /** posun frekvence od středu našeho kanálu v násobcích šířky kanálu */
  dfBw: number;
  /** šířka signálu v násobcích šířky kanálu */
  bwBw: number;
}

export interface DeviceTemplate {
  kind: DeviceKind;
  name: string;
  icon: string;
  color: string;
  eirpDbm: number;
  dfBw: number;
  bwBw: number;
  hM: number;
  /** pro začátečníky: co to je a co dělá se spojením */
  help: string;
}

export const DEVICE_TEMPLATES: Record<DeviceKind, DeviceTemplate> = {
  jammer: {
    kind: 'jammer', name: 'Rušička', icon: '📛', color: '#ff5ad1', eirpDbm: 10, dfBw: 0, bwBw: 1.6, hM: 3,
    help: 'Vysílá šum přímo do tvého kanálu. Čím blíž k přijímači, tím víc přehluší užitečný signál.',
  },
  lora: {
    kind: 'lora', name: 'Cizí LoRa uzel', icon: '📶', color: '#5aa9ff', eirpDbm: 14, dfBw: -1.8, bwBw: 1, hM: 3,
    help: 'Jiné zařízení na vedlejším kanálu. Dokud se kanály nepřekrývají, tvému spojení nevadí. Posuň ho frekvencí na svůj kanál a uvidíš, co se stane.',
  },
  narrow: {
    kind: 'narrow', name: 'Úzkopásmová telemetrie', icon: '📟', color: '#ffb547', eirpDbm: 10, dfBw: 1.6, bwBw: 0.12, hM: 3,
    help: 'Úzký signál (např. čidlo nebo dálkové ovládání). V kanálu zabere jen malý kousek.',
  },
  wide: {
    kind: 'wide', name: 'Rušivá elektronika', icon: '💡', color: '#c48aff', eirpDbm: -20, dfBw: 0.7, bwBw: 1.4, hM: 2,
    help: 'Měniče, LED zdroje, nabíječky… Nevysílají schválně, ale „syčí“ v širokém pásmu a zvedají šum.',
  },
};

export const DEVICE_ORDER: DeviceKind[] = ['jammer', 'lora', 'narrow', 'wide'];

let seq = 0;
export function newDeviceId(kind: DeviceKind): string {
  seq += 1;
  return `${kind}-${Date.now().toString(36)}-${seq}`;
}

/** Bod pod azimutem az (° od směru RX→TX, kladně k +z) ve vzdálenosti dist (×D) od RX. */
export function fromRxRel(azDeg: number, dist: number): { u: number; v: number } {
  const a = (azDeg * Math.PI) / 180;
  return { u: 1 - Math.cos(a) * dist, v: Math.sin(a) * dist };
}

export function makeDevice(kind: DeviceKind, at?: { u: number; v: number }): Device {
  const t = DEVICE_TEMPLATES[kind];
  // nové zařízení postavíme kousek od přijímače, každé trochu jinde
  const pos = at ?? fromRxRel(-120 + ((seq * 67) % 240), 0.22 + ((seq * 13) % 10) / 100);
  return { id: newDeviceId(kind), kind, u: pos.u, v: pos.v, eirpDbm: t.eirpDbm, dfBw: t.dfBw, bwBw: t.bwBw };
}

/** Výchozí okolí: tři běžné zdroje, rušička vypnutá. */
export const DEFAULT_DEVICES: Device[] = [
  { id: 'node', kind: 'lora', ...fromRxRel(35, 0.55), eirpDbm: 14, dfBw: -1.8, bwBw: 1 },
  { id: 'telem', kind: 'narrow', ...fromRxRel(160, 0.32), eirpDbm: 10, dfBw: 1.6, bwBw: 0.12 },
  { id: 'emi', kind: 'wide', ...fromRxRel(-65, 0.3), eirpDbm: -20, dfBw: 0.7, bwBw: 1.4 },
];

export const JAMMER_DEFAULT_POS = fromRxRel(70, 0.22);

export const hasJammer = (devices: Device[]) => devices.some((d) => d.kind === 'jammer');

export function patchDevice(devices: Device[], id: string, patch: Partial<Device>): Device[] {
  return devices.map((d) => (d.id === id ? { ...d, ...patch } : d));
}
