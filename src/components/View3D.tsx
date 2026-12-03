import { useEffect, useMemo, useRef, useState } from 'react';
import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { computeCoverage, computeEmitters } from '../physics/world';
import { ANTENNAS, type AntennaId } from '../physics/rfMath';
import { WorldScene } from '../three/WorldScene';
import { EmitterTable, RxCompass, RxSpectrum } from './RxSpectrum';
import { Card, Select, Slider, Toggle } from './ui';
import { Term } from './Term';

const antOptions = (Object.keys(ANTENNAS) as AntennaId[]).map((id) => ({ value: id, label: `${ANTENNAS[id].name} (${ANTENNAS[id].gainDbi > 0 ? '+' : ''}${ANTENNAS[id].gainDbi} dBi)` }));

export function View3D({ p, L, set }: { p: SimParams; L: LinkResult; set: (patch: Partial<SimParams>) => void }) {
  const host = useRef<HTMLDivElement | null>(null);
  const scene = useRef<WorldScene | null>(null);
  const [showCoverage, setShowCoverage] = useState(true);
  const [showPatterns, setShowPatterns] = useState(true);
  const [showFresnel, setShowFresnel] = useState(true);

  const coverage = useMemo(() => computeCoverage(p, L.sensitivityDbm), [p, L.sensitivityDbm]);
  const emitters = useMemo(() => computeEmitters(p, L.rssiDbm, L.gRxDbi), [p, L.rssiDbm, L.gRxDbi]);
  const live = useRef({ p, L, emitters });
  live.current = { p, L, emitters };

  useEffect(() => {
    if (!host.current) return;
    const s = new WorldScene(host.current);
    scene.current = s;
    return () => { s.dispose(); scene.current = null; };
  }, []);

  useEffect(() => {
    scene.current?.update({ p, L, coverage, emitters, showCoverage, showPatterns, showFresnel });
  }, [p, L, coverage, emitters, showCoverage, showPatterns, showFresnel]);

  const rxDirectional = ANTENNAS[p.rxAnt].directional;

  return (
    <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1.6fr)_minmax(360px,1fr)] gap-3">
      <Card title="3D svět – vysílač, přijímač a terén" right={
        <button onClick={() => scene.current?.resetCamera()} className="text-[11px] px-2 py-0.5 rounded border border-lab-line text-lab-dim hover:text-lab-text">⟲ výchozí pohled</button>
      }>
        <div ref={host} className="relative w-full h-[560px] rounded overflow-hidden bg-lab-bg" />
        <div className="flex flex-wrap gap-x-5 gap-y-2 mt-2 items-center">
          <Toggle label="Mapa pokrytí (barva terénu)" checked={showCoverage} onChange={setShowCoverage} />
          <Toggle label="Vyzařovací diagramy antén" checked={showPatterns} onChange={setShowPatterns} />
          <Toggle label="Fresnelova zóna" checked={showFresnel} onChange={setShowFresnel} />
          <span className="text-[11px] text-lab-dim">🖱 levé tlačítko = otáčení · kolečko = zoom · pravé = posun</span>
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

      <div className="space-y-3 min-w-0">
        <Card title="Co slyší přijímací anténa">
          <p className="text-[12px] text-lab-text/80 leading-snug mb-2">
            Anténa nepřijímá jen tvůj vysílač – „slyší“ i ostatní vysílače v okolí. <Term k="spectrum">Spektrum</Term> níže ukazuje,
            co dorazí do přijímače. Zkus změnit typ RX antény nebo ji natočit: směrová Yagi potlačí zdroje z boku a zezadu.
          </p>
          <Select<AntennaId> label="Anténa přijímače (RX)" value={p.rxAnt} options={antOptions} onChange={(v) => set({ rxAnt: v })} />
          <div className="mt-2">
            <Slider label={rxDirectional ? 'Natočení Yagi (0° = míří na TX)' : 'Natočení (jen pro směrovou Yagi)'} value={p.rxAimDeg} min={0} max={180}
              disabled={!rxDirectional} onChange={(v) => set({ rxAimDeg: v })} display={`${p.rxAimDeg}°`} />
          </div>
          <div className="mt-2">
            <Toggle label="Zapnout rušičku v okolí" checked={p.jammerOn} onChange={(v) => set({ jammerOn: v })} color="jam" />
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
