import { useEffect, useState, type ReactNode } from 'react';
import type { SimParams } from '../state/params';
import { BW_OPTIONS } from '../state/params';
import type { LinkResult } from '../physics/link';
import { ANTENNAS, ENVIRONMENTS, dbmToMw, fmtLength, fmtNum, fmtPowerMw, type AntennaId, type EnvId } from '../physics/rfMath';
import { LORA_SNR_LIMIT, SFS, sensitivityDbm, type Modulation, type SF } from '../physics/lora';
import { Readout, Section, Seg, Select, Slider, Toggle } from './ui';
import { Term } from './Term';
import { JAMMER_DEFAULT_POS, hasJammer, makeDevice, patchDevice } from '../physics/devices';

interface Props {
  p: SimParams;
  L: LinkResult;
  set: (patch: Partial<SimParams>) => void;
  expert: boolean;
}

const antOptions = (Object.keys(ANTENNAS) as AntennaId[]).map((id) => ({ value: id, label: `${ANTENNAS[id].name} (${ANTENNAS[id].gainDbi > 0 ? '+' : ''}${ANTENNAS[id].gainDbi} dBi)` }));

const FREQ_BUTTONS = [
  { f: 169.45, label: '169 MHz', sub: 'VHF tracker' },
  { f: 433.92, label: '433 MHz', sub: 'ISM' },
  { f: 868.1, label: '868 MHz', sub: 'LoRa EU' },
  { f: 869.525, label: '869,5 MHz', sub: '„turbo“' },
  { f: 2412, label: '2,4 GHz', sub: 'Wi-Fi' },
];

function FreqInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [txt, setTxt] = useState(String(value));
  useEffect(() => setTxt(String(value)), [value]);
  const commit = () => {
    const v = parseFloat(txt.replace(',', '.'));
    if (!Number.isNaN(v)) onChange(Math.min(2500, Math.max(100, v)));
    else setTxt(String(value));
  };
  return (
    <input
      value={txt}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
      className="w-24 bg-lab-bg border border-lab-line rounded px-2 py-0.5 text-xs font-mono text-lab-sig text-right focus:border-lab-sig outline-none"
      aria-label="Frekvence v MHz"
    />
  );
}

function Help({ children }: { children: ReactNode }) {
  return <div className="text-[11px] text-lab-dim leading-snug -mt-1">{children}</div>;
}

export function ControlPanel({ p, L, set, expert }: Props) {
  const isLora = p.mod === 'lora';
  const jam = p.devices.find((d) => d.kind === 'jammer');
  const jamRx = jam ? L.devices.find((d) => d.dev.id === jam.id) : undefined;
  return (
    <div className="space-y-2" key={expert ? 'x' : 'b'}>
      {/* 1 – kde */}
      <Section title="1 · Kde: vzdálenost a terén">
        {!expert && <Help>Jak daleko od sebe jsou vysílač a přijímač a co je mezi nimi.</Help>}
        <Slider label="Vzdálenost vysílač ↔ přijímač" value={p.distKm} min={0.1} max={15} step={0.05} log onChange={(v) => set({ distKm: +v.toFixed(2) })}
          display={p.distKm < 1 ? `${Math.round(p.distKm * 1000)} m` : `${fmtNum(p.distKm, 2)} km`} />
        <Select<EnvId> label="Prostředí" value={p.env} onChange={(v) => set({ env: v })}
          options={(Object.keys(ENVIRONMENTS) as EnvId[]).map((id) => ({ value: id, label: ENVIRONMENTS[id].name }))} />
        <div className="grid grid-cols-2 gap-3">
          <Slider label="Výška antény TX" value={p.hTx} min={0.3} max={50} step={0.1} log onChange={(v) => set({ hTx: +v.toFixed(1) })} display={`${fmtNum(p.hTx, 1)} m`} />
          <Slider label="Výška antény RX" value={p.hRx} min={0.3} max={50} step={0.1} log onChange={(v) => set({ hRx: +v.toFixed(1) })} display={`${fmtNum(p.hRx, 1)} m`} />
        </div>
        <Toggle label="Překážka na trase (kopec / les)" checked={p.obstacleOn} onChange={(v) => set({ obstacleOn: v })} color="warn" />
        {p.obstacleOn && (
          <>
            <Seg value={p.obstacleType} onChange={(v) => set({ obstacleType: v })} options={[{ value: 'hill', label: '⛰ Kopec' }, { value: 'trees', label: '🌲 Vzrostlý les' }]} />
            <Slider label="Výška překážky" value={p.obstacleH} min={2} max={150} onChange={(v) => set({ obstacleH: v })} display={`${p.obstacleH} m`} />
            <Slider label="Poloha na trase" value={Math.round(p.obstaclePos * 100)} min={5} max={95} onChange={(v) => set({ obstaclePos: v / 100 })} display={`${Math.round(p.obstaclePos * 100)} %`} />
          </>
        )}
      </Section>

      {/* 2 – vysílač a antény */}
      <Section title="2 · Vysílač a antény">
        {!expert && <Help>Kolik energie vysíláš a jakou anténou ji posíláš do světa.</Help>}
        <Slider label="Výkon vysílače" value={p.txDbm} min={0} max={30} step={1} onChange={(v) => set({ txDbm: v })}
          display={<>{p.txDbm} dBm <span className="text-lab-dim">=</span> {fmtPowerMw(dbmToMw(p.txDbm))}</>}
          hint={<><Term k="dbm">Co je dBm?</Term> +3 dB = dvojnásobek výkonu.</>} />
        {expert && (
          <div className="flex gap-1 flex-wrap">
            {[0, 10, 14, 20, 22, 27, 30].map((d) => (
              <button key={d} onClick={() => set({ txDbm: d })} className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${d === p.txDbm ? 'border-lab-sig text-lab-sig' : 'border-lab-line text-lab-dim hover:text-lab-text'}`}>
                {d} dBm·{fmtPowerMw(dbmToMw(d)).replace(' ', '')}
              </button>
            ))}
          </div>
        )}
        <Select<AntennaId> label="Anténa vysílače (TX)" value={p.txAnt} options={antOptions} onChange={(v) => set({ txAnt: v })} />
        {ANTENNAS[p.txAnt].directional && (
          <Slider label="Natočení Yagi TX (0° = míří na RX)" value={p.txAimDeg} min={0} max={180} onChange={(v) => set({ txAimDeg: v })} display={`${p.txAimDeg}°`} />
        )}
        <Select<AntennaId> label="Anténa přijímače (RX)" value={p.rxAnt} options={antOptions} onChange={(v) => set({ rxAnt: v })} />
        {ANTENNAS[p.rxAnt].directional && (
          <Slider label="Natočení Yagi RX (0° = míří na TX)" value={p.rxAimDeg} min={0} max={180} onChange={(v) => set({ rxAimDeg: v })} display={`${p.rxAimDeg}°`} />
        )}
        <Help><Term k="gain">Co znamená dBi?</Term> {ANTENNAS[p.txAnt].note}</Help>
        <Slider label={<Term k="polarization">Natočení antén vůči sobě</Term>} value={p.polDeg} min={0} max={90} onChange={(v) => set({ polDeg: v })}
          display={<>{p.polDeg}° <span className={L.polLoss > 3 ? 'text-lab-warn' : 'text-lab-dim'}>(−{fmtNum(L.polLoss, 1)} dB)</span></>}
          hint="0° = obě stojí svisle · 90° = jedna leží" />
        {expert && (
          <>
            <Slider label="Ztráty v kabelu a konektorech" value={p.cableDb} min={0} max={6} step={0.1} onChange={(v) => set({ cableDb: v })} display={`${fmtNum(p.cableDb, 1)} dB`} />
            <div className="grid grid-cols-2 gap-2">
              <Readout label="EIRP" value={`${fmtNum(L.eirpDbm, 1)} dBm`} />
              <Readout label="ERP" value={`${fmtNum(L.erpDbm, 1)} dBm · ${fmtPowerMw(L.erpMw)}`} tone={L.reg.band && L.erpMw > L.reg.maxErpMw ? 'bad' : 'sig'} />
            </div>
          </>
        )}
      </Section>

      {/* 3 – rádio */}
      <Section title="3 · Rádio: frekvence a modulace">
        {!expert && <Help>Na jaké frekvenci a „jakým jazykem“ zařízení mluví.</Help>}
        <div className="grid grid-cols-3 gap-1">
          {FREQ_BUTTONS.map((b) => (
            <button key={b.f} onClick={() => set({ fMHz: b.f })}
              className={`px-1.5 py-1 rounded border text-left ${Math.abs(p.fMHz - b.f) < 0.001 ? 'border-lab-sig bg-lab-sig/10' : 'border-lab-line hover:border-lab-dim'}`}>
              <div className={`text-[11px] font-mono ${Math.abs(p.fMHz - b.f) < 0.001 ? 'text-lab-sig' : 'text-lab-text'}`}>{b.label}</div>
              <div className="text-[9px] text-lab-dim">{b.sub}</div>
            </button>
          ))}
        </div>
        {expert && (
          <>
            <div className="flex items-center justify-between text-xs">
              <span className="text-lab-dim">Přesná frekvence</span>
              <span className="flex items-center gap-1"><FreqInput value={p.fMHz} onChange={(v) => set({ fMHz: v })} /><span className="text-lab-dim">MHz</span></span>
            </div>
            <Slider label="" value={p.fMHz} min={100} max={2500} step={0.025} log onChange={(v) => set({ fMHz: +v.toFixed(3) })} display=" " />
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Readout label="Délka vlny λ" value={fmtLength(L.lambdaM)} tone="noise" />
          <Readout label="Ideální anténa λ/4" value={fmtLength(L.quarterM)} tone="sig" />
        </div>
        <Seg<Modulation> label="Modulace" value={p.mod} onChange={(v) => set({ mod: v })} options={[
          { value: 'lora', label: 'LoRa (CSS)' }, { value: 'fsk', label: 'FSK / GFSK' }, { value: 'ofdm', label: 'OFDM (Wi-Fi)' },
        ]} />
        <Help>{p.mod === 'lora' ? <Term k="lora">LoRa: pomalá, ale slyší i pod šumem</Term> : p.mod === 'fsk' ? <Term k="fsk">FSK: rychlé, potřebuje silný signál</Term> : 'OFDM: velmi rychlé (Wi-Fi), krátký dosah'}</Help>
        {isLora && (
          <>
            <Seg<SF> label={expert ? 'Spreading Factor' : 'Odolnost LoRa (Spreading Factor)'} value={p.sf} onChange={(v) => set({ sf: v })}
              options={SFS.map((s) => ({ value: s, label: `SF${s}`, title: `limit SNR ${LORA_SNR_LIMIT[s]} dB` }))} />
            <Help>
              <Term k="sf">SF{p.sf}</Term>: slyší až <span className="text-lab-sig font-mono">{LORA_SNR_LIMIT[p.sf]} dB</span> pod šumem, citlivost{' '}
              <span className="text-lab-sig font-mono">{fmtNum(sensitivityDbm('lora', p.sf, p.bwKHz * 1000), 1)} dBm</span>.
            </Help>
          </>
        )}
        {expert && (
          <Seg<number> label="Šířka pásma (Bandwidth)" value={p.bwKHz} onChange={(v) => set({ bwKHz: v })}
            options={BW_OPTIONS.map((b) => ({ value: b, label: b >= 1000 ? `${b / 1000} MHz` : `${b} kHz` }))} />
        )}
      </Section>

      {/* 4 – rušení */}
      <Section title="4 · Šum a rušení" defaultOpen={expert} badge={hasJammer(p.devices) ? <span className="text-[10px] font-mono text-lab-jam">RUŠIČKA</span> : undefined}>
        {!expert && <Help>Rádiový „hluk“ v okolí, přes který musí signál „překřičet“.</Help>}
        <Seg label="Okolní šum" value={p.noiseMode} onChange={(v) => set({ noiseMode: v })} options={[
          { value: 'forest', label: 'Klidná příroda' }, { value: 'city', label: 'Město' }, ...(expert ? [{ value: 'custom' as const, label: 'Vlastní' }] : []),
        ]} />
        {p.noiseMode === 'custom' && (
          <Slider label="Vlastní hladina šumu (na 125 kHz)" value={p.noiseCustomDbm} min={-130} max={-80} onChange={(v) => set({ noiseCustomDbm: v })} display={`${p.noiseCustomDbm} dBm`} />
        )}
        <Toggle label="Rušička v okolí" checked={jam !== undefined} color="jam"
          onChange={(v) => set({ devices: v ? [...p.devices, makeDevice('jammer', JAMMER_DEFAULT_POS)] : p.devices.filter((d) => d.kind !== 'jammer') })} />
        {jam && (
          <>
            <Slider label="Výkon rušičky (EIRP)" value={jam.eirpDbm} min={-30} max={30} onChange={(v) => set({ devices: patchDevice(p.devices, jam.id, { eirpDbm: v }) })}
              display={`${jam.eirpDbm} dBm`} />
            {jamRx && <Help>U přijímače z ní zbývá {fmtNum(jamRx.rxDbm, 0)} dBm (vzdálenost {fmtNum(jamRx.distKm * 1000, 0)} m). Polohu změníš přetažením ve 🌍 3D světě.</Help>}
            {expert && (
              <Slider label="Šířka rušeného pásma" value={Math.round(jam.bwBw * p.bwKHz)} min={5} max={40000} step={5} log
                onChange={(v) => set({ devices: patchDevice(p.devices, jam.id, { bwBw: v / p.bwKHz }) })}
                display={jam.bwBw * p.bwKHz >= 1000 ? `${fmtNum((jam.bwBw * p.bwKHz) / 1000, 1)} MHz` : `${fmtNum(jam.bwBw * p.bwKHz, 0)} kHz`} />
            )}
          </>
        )}
        <Toggle label={<><Term k="lbt">Listen Before Talk</Term> (čekat, když je obsazeno)</>} checked={p.lbt} onChange={(v) => set({ lbt: v })} />
        <Help>
          {p.lbt
            ? L.lbtBusy ? '⏸ Kanál je obsazený – zařízení čeká a nevysílá.' : '✓ Kanál volný – zařízení smí vysílat.'
            : 'Bez LBT zařízení vysílá vždy – při rušení pakety zaniknou.'}
        </Help>
      </Section>

      {/* 5 – provoz */}
      <Section title="5 · Provoz a pravidla ČTÚ" defaultOpen={expert}>
        {!expert && <Help>Jak často a jak velké zprávy posíláš – a jestli je to v ČR legální.</Help>}
        <Slider label="Velikost zprávy (paketu)" value={p.payloadB} min={10} max={220} onChange={(v) => set({ payloadB: v })} display={`${p.payloadB} B`} />
        <Slider label="Posílat polohu každých" value={p.intervalS} min={2} max={300} step={0.5} log onChange={(v) => set({ intervalS: v })} display={`${fmtNum(p.intervalS, p.intervalS < 10 ? 1 : 0)} s`} />
        <div className="grid grid-cols-2 gap-2">
          <Readout label="Doba vysílání (ToA)" value={L.toa.toaS < 1 ? `${fmtNum(L.toa.toaS * 1000, L.toa.toaS < 0.01 ? 2 : 1)} ms` : `${fmtNum(L.toa.toaS, 2)} s`} />
          <Readout label="Duty Cycle" value={`${fmtNum(L.dutyPct, L.dutyPct < 1 ? 3 : 2)} %`} tone={L.reg.band && L.dutyPct > L.reg.band.maxDutyPct ? 'bad' : 'sig'} />
        </div>
        <div className={`text-[11px] rounded px-2 py-1 border ${L.reg.ok ? 'border-lab-sig/40 text-lab-sig' : 'border-lab-bad/50 text-lab-bad'}`}>
          {L.reg.ok ? <>✓ V limitu <Term k="vor10">VO-R/10</Term></> : `⚠ ${L.reg.violations[0]}`}
        </div>
      </Section>
    </div>
  );
}
