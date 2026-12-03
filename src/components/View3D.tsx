import { useEffect, useMemo, useRef, useState } from 'react';
import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { computeCoverage, computeEmitters } from '../physics/world';
import { ANTENNAS, fmtNum, type AntennaId } from '../physics/rfMath';
import { DEFAULT_DEVICES, DEVICE_ORDER, DEVICE_TEMPLATES, makeDevice, patchDevice, type DeviceKind } from '../physics/devices';
import { WorldScene } from '../three/WorldScene';
import { EmitterTable, RxCompass, RxSpectrum } from './RxSpectrum';
import { Card, Seg, Select, Slider, Toggle } from './ui';
import { Term } from './Term';

const antOptions = (Object.keys(ANTENNAS) as AntennaId[]).map((id) => ({ value: id, label: `${ANTENNAS[id].name} (${ANTENNAS[id].gainDbi > 0 ? '+' : ''}${ANTENNAS[id].gainDbi} dBi)` }));

const fmtKHz = (k: number) => (Math.abs(k) >= 1000 ? `${fmtNum(k / 1000, 2)} MHz` : `${fmtNum(k, 0)} kHz`);

export function View3D({ p, L, set }: { p: SimParams; L: LinkResult; set: (patch: Partial<SimParams>) => void }) {
  const host = useRef<HTMLDivElement | null>(null);
  const scene = useRef<WorldScene | null>(null);
  const [showCoverage, setShowCoverage] = useState(true);
  const [showPatterns, setShowPatterns] = useState(true);
  const [showFresnel, setShowFresnel] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [speed, setSpeed] = useState<number>(1);

  // Mapa pokrytí nezávisí na zařízeních → při jejich přetahování se nepřepočítává.
  const { devices: _devices, ...pNoDev } = p;
  const covKey = JSON.stringify(pNoDev);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const coverage = useMemo(() => computeCoverage(p), [covKey]);
  const emitters = useMemo(() => computeEmitters(p, L.rssiDbm, L.gRxDbi, L.devices), [p, L.rssiDbm, L.gRxDbi, L.devices]);
  const live = useRef({ p, L, emitters });
  live.current = { p, L, emitters };

  // přetahování ve scéně potřebuje vždy aktuální seznam zařízení
  const devRef = useRef(p.devices);
  devRef.current = p.devices;

  useEffect(() => {
    if (!host.current) return;
    const s = new WorldScene(host.current, {
      onSelect: setSelectedId,
      onMove: (id, u, v) => set({ devices: patchDevice(devRef.current, id, { u, v }) }),
    });
    scene.current = s;
    return () => { s.dispose(); scene.current = null; };
  }, [set]);

  useEffect(() => { scene.current?.setTimeScale(speed); }, [speed]);

  const selected = p.devices.find((d) => d.id === selectedId) ?? null;
  useEffect(() => {
    if (selectedId && !selected) setSelectedId(null);
  }, [selectedId, selected]);

  useEffect(() => {
    scene.current?.update({ p, L, coverage, emitters, showCoverage, showPatterns, showFresnel, selectedId: selected?.id ?? null });
  }, [p, L, coverage, emitters, showCoverage, showPatterns, showFresnel, selected]);

  const rxDirectional = ANTENNAS[p.rxAnt].directional;

  const addDevice = (kind: DeviceKind) => {
    const d = makeDevice(kind);
    set({ devices: [...p.devices, d] });
    setSelectedId(d.id);
  };
  const removeDevice = (id: string) => set({ devices: p.devices.filter((d) => d.id !== id) });

  const selRx = selected ? L.devices.find((d) => d.dev.id === selected.id) : undefined;
  const selT = selected ? DEVICE_TEMPLATES[selected.kind] : null;

  return (
    <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1.6fr)_minmax(360px,1fr)] gap-3">
      <div className="space-y-3 min-w-0">
        <Card title="3D svět – vysílač, přijímač a terén" right={
          <button onClick={() => scene.current?.resetCamera()} className="text-[11px] px-2 py-0.5 rounded border border-lab-line text-lab-dim hover:text-lab-text">⟲ výchozí pohled</button>
        }>
          <div ref={host} className="relative w-full h-[560px] rounded overflow-hidden bg-lab-bg" />
          <div className="flex flex-wrap gap-x-5 gap-y-2 mt-2 items-center">
            <Toggle label="Mapa pokrytí (barva terénu)" checked={showCoverage} onChange={setShowCoverage} />
            <Toggle label="Vyzařovací diagramy antén" checked={showPatterns} onChange={setShowPatterns} />
            <Toggle label="Fresnelova zóna" checked={showFresnel} onChange={setShowFresnel} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2">
            <div className="w-56">
              <Seg<number> label="Rychlost času" value={speed} onChange={setSpeed} options={[
                { value: 1, label: '1× skutečně' }, { value: 10, label: '10×' }, { value: 60, label: '60×' },
              ]} />
            </div>
            <div className="flex-1 min-w-[220px] text-[11px] text-lab-text/80 leading-snug">
              Každá kulička je <b>jedna zpráva</b> – vysílač ji posílá každých <b>{fmtNum(p.intervalS, p.intervalS < 10 ? 1 : 0)} s</b> (nastavíš
              vlevo v části Provoz). <span className="text-lab-sig">Zelená</span> dorazí, <span className="text-lab-warn">oranžová</span> je
              na hraně, <span className="text-lab-bad">červená</span> cestou zanikne. Odpočet je nad vysílačem.
            </div>
          </div>
          <div className="text-[11px] text-lab-dim mt-1.5">
            🖱 zařízení <b className="text-lab-text">chyť a táhni</b> po mapě · levé tlačítko jinde = otáčení · kolečko = zoom · pravé = posun
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] text-lab-dim">
            <span>Síla signálu na mapě (rezerva):</span>
            <span className="inline-flex items-center gap-1"><i className="w-8 h-2 rounded-sm" style={{ background: 'linear-gradient(90deg,#2e1f29,#e63a3f)' }} /> nedorazí</span>
            <span className="inline-flex items-center gap-1"><i className="w-8 h-2 rounded-sm" style={{ background: 'linear-gradient(90deg,#ffd940,#1f804d)' }} /> na hraně (0–10 dB)</span>
            <span className="inline-flex items-center gap-1"><i className="w-8 h-2 rounded-sm" style={{ background: 'linear-gradient(90deg,#1f804d,#8cffd9)' }} /> silný (10–40+ dB)</span>
          </div>
          <p className="text-[12px] text-lab-text/80 mt-2 leading-snug">
            Barva terénu ukazuje, jak silný signál by přijímač naměřil, kdyby stál právě tam. Za kopci vznikají tmavé
            „rádiové stíny“, v lese signál slábne rychleji. Paprsek mezi anténami mění barvu podle toho, kolik signálu
            zbývá. Průhledný „doutník“ je <Term k="fresnel">Fresnelova zóna</Term> – když do ní zasahuje terén, zbarví se do oranžova/červena.
          </p>
        </Card>
      </div>

      <div className="space-y-3 min-w-0">
        <Card title="Zařízení v okolí" right={
          <button onClick={() => { set({ devices: DEFAULT_DEVICES }); setSelectedId(null); }}
            className="text-[11px] px-2 py-0.5 rounded border border-lab-line text-lab-dim hover:text-lab-text">↺ výchozí</button>
        }>
          <p className="text-[12px] text-lab-text/80 leading-snug mb-2">
            Přidej další vysílače nebo rušičku a přetáhni je po mapě. Vadí jen to, co padne do <b>tvého kanálu</b> –
            pak to zvedá <Term k="noise">šum</Term> a zhoršuje <Term k="snr">SNR</Term>.
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {DEVICE_ORDER.map((k) => {
              const t = DEVICE_TEMPLATES[k];
              return (
                <button key={k} onClick={() => addDevice(k)} title={t.help}
                  className="flex items-center gap-1.5 text-left text-[12px] px-2 py-1.5 rounded-md border border-lab-line bg-lab-panel hover:border-lab-dim">
                  <span className="text-lab-sig font-bold">+</span><span>{t.icon}</span><span className="truncate">{t.name}</span>
                </button>
              );
            })}
          </div>

          <ul className="mt-3 space-y-1">
            {L.devices.length === 0 && <li className="text-[12px] text-lab-dim">V okolí není žádné zařízení – rádiové ticho.</li>}
            {L.devices.map((d) => {
              const sel = d.dev.id === selected?.id;
              const hurts = d.inBandFrac > 0;
              return (
                <li key={d.dev.id}
                  className={`flex items-center gap-2 rounded-md border px-2 py-1 text-[12px] cursor-pointer ${sel ? 'border-lab-sig bg-lab-sig/10' : 'border-lab-line hover:border-lab-dim'}`}
                  onClick={() => setSelectedId(sel ? null : d.dev.id)}>
                  <i className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: d.color }} />
                  <span className="flex-1 min-w-0 truncate">{d.name}</span>
                  <span className={`font-mono text-[11px] ${hurts ? 'text-lab-bad' : 'text-lab-dim'}`} title={hurts ? 'Zasahuje do tvého kanálu' : 'Mimo tvůj kanál'}>
                    {hurts ? '⚠ ' : ''}{fmtNum(d.rxDbm, 0)} dBm
                  </span>
                  <button onClick={(e) => { e.stopPropagation(); removeDevice(d.dev.id); }} aria-label={`Odebrat ${d.name}`}
                    className="text-lab-dim hover:text-lab-bad px-1">✕</button>
                </li>
              );
            })}
          </ul>

          {selected && selT && selRx && (
            <div className="mt-3 rounded-md border border-lab-line p-2.5 space-y-2" style={{ borderColor: selT.color }}>
              <div className="flex items-center gap-2">
                <span>{selT.icon}</span>
                <b className="text-[13px]" style={{ color: selT.color }}>{selRx.name}</b>
                <button onClick={() => removeDevice(selected.id)} className="ml-auto text-[11px] px-2 py-0.5 rounded border border-lab-line text-lab-dim hover:text-lab-bad hover:border-lab-bad">🗑 odebrat</button>
              </div>
              <div className="text-[11px] text-lab-text/75 leading-snug">{selT.help}</div>
              <Slider label="Výkon vysílání (EIRP)" value={selected.eirpDbm} min={-30} max={30}
                onChange={(v) => set({ devices: patchDevice(p.devices, selected.id, { eirpDbm: v }) })} display={`${selected.eirpDbm} dBm`} />
              <Slider label="Frekvence vůči tvému kanálu" value={selected.dfBw} min={-3} max={3} step={0.1}
                onChange={(v) => set({ devices: patchDevice(p.devices, selected.id, { dfBw: v }) })}
                display={selected.dfBw === 0 ? 'přesně na něm' : `${selected.dfBw > 0 ? '+' : '−'}${fmtKHz(Math.abs(selected.dfBw) * p.bwKHz)}`} />
              <div className="grid grid-cols-3 gap-1 text-[11px] font-mono">
                <div className="rounded bg-lab-bg/60 px-1.5 py-1"><div className="text-lab-dim text-[10px]">vzdálenost</div>{fmtNum(selRx.distKm * 1000, 0)} m</div>
                <div className="rounded bg-lab-bg/60 px-1.5 py-1"><div className="text-lab-dim text-[10px]">u přijímače</div>{fmtNum(selRx.rxDbm, 0)} dBm</div>
                <div className="rounded bg-lab-bg/60 px-1.5 py-1"><div className="text-lab-dim text-[10px]">v kanálu</div>
                  <span className={selRx.inBandFrac > 0 ? 'text-lab-bad' : 'text-lab-sig'}>{selRx.inBandFrac > 0 ? `${Math.round(selRx.inBandFrac * 100)} %` : 'nic'}</span>
                </div>
              </div>
              <div className="text-[10px] text-lab-dim">Tip: schovej ho za kopec, odtáhni dál nebo k němu otoč „záda“ směrové antény Yagi.</div>
            </div>
          )}
        </Card>

        <Card title="Co slyší přijímací anténa">
          <p className="text-[12px] text-lab-text/80 leading-snug mb-2">
            Anténa nepřijímá jen tvůj vysílač – „slyší“ i ostatní zařízení v okolí. <Term k="spectrum">Spektrum</Term> níže ukazuje,
            co dorazí do přijímače. Zkus změnit typ RX antény nebo ji natočit: směrová Yagi potlačí zdroje z boku a zezadu.
          </p>
          <Select<AntennaId> label="Anténa přijímače (RX)" value={p.rxAnt} options={antOptions} onChange={(v) => set({ rxAnt: v })} />
          <div className="mt-2">
            <Slider label={rxDirectional ? 'Natočení Yagi (0° = míří na TX)' : 'Natočení (jen pro směrovou Yagi)'} value={p.rxAimDeg} min={0} max={180}
              disabled={!rxDirectional} onChange={(v) => set({ rxAimDeg: v })} display={`${p.rxAimDeg}°`} />
          </div>
          <div className="mt-3">
            <RxSpectrum live={live} />
          </div>
          <div className="text-[10px] text-lab-dim mt-1">Osa X: frekvence kolem naladěného kanálu (zeleně), osa Y: síla v dBm. Bílá čára = co přijímač skutečně vidí.</div>
          <div className="flex gap-3 items-start mt-3">
            <RxCompass p={p} emitters={emitters} />
            <div className="flex-1 min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-lab-dim mb-1">Pohled shora na RX anténu</div>
              <EmitterTable emitters={emitters} />
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
