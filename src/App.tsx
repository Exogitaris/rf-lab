import { lazy, Suspense, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_PARAMS, PRESETS, type SimParams } from './state/params';
import { computeLink, estimateRangeKm, type LinkResult } from './physics/link';
import { explain } from './physics/explain';
import { ControlPanel } from './components/ControlPanel';
import { WavePanel } from './components/WavePanel';
import { FresnelPanel } from './components/FresnelPanel';
import { SpectrumPanel } from './components/SpectrumPanel';
import { LinkBudgetPanel } from './components/LinkBudgetPanel';
import { DutyCyclePanel } from './components/DutyCyclePanel';
import { ExplainPanel } from './components/ExplainPanel';
import { VerdictCard } from './components/VerdictCard';
import { Term } from './components/Term';

// three.js je velký – načte se, až když uživatel poprvé otevře 3D pohled
const View3D = lazy(() => import('./components/View3D').then((m) => ({ default: m.View3D })));

type View = '2d' | '3d';
type Tab = 'path' | 'budget' | 'spectrum' | 'antenna' | 'rules' | 'all';

const TABS: { id: Tab; label: string; intro: ReactNode; expertOnly?: boolean }[] = [
  { id: 'path', label: '🏔 Trasa signálu', intro: <>Boční pohled na cestu mezi anténami. Modrý „doutník“ je <Term k="fresnel">Fresnelova zóna</Term> – prostor, kterým signál skutečně proudí. Když do ní zasahuje zem, kopec nebo les (červeně), signál slábne. Kliknutím do grafu přidáš/posuneš kopec.</> },
  { id: 'budget', label: '🧮 Kolik signálu zbude', intro: <>Rádiové „účetnictví“: začneš výkonem vysílače, antény přidají <Term k="gain">zisk</Term>, cesta ubírá (<Term k="fspl">útlum</Term>, les, kopec…). Co zbude, musí být nad hranicí, kterou přijímač ještě slyší.</> },
  { id: 'spectrum', label: '📡 Spektrum a vodopád', intro: <>Takhle signál „vidí“ softwarové rádio (SDR). Nahoře <Term k="spectrum">spektrum</Term> (síla podle frekvence), dole <Term k="waterfall">vodopád</Term> (spektrum v čase). LoRa kreslí šikmé čáry, FSK krátké svislé čárky.</> },
  { id: 'antenna', label: '📏 Vlna a antény', intro: <>Jak dlouhá je rádiová vlna, proč má anténa na 169 MHz 44 cm a na 2,4 GHz jen 3 cm, a kam která anténa vyzařuje (<Term k="gain">zisk</Term> do horizontu vs. nahoru).</> },
  { id: 'rules', label: '⚖ Pravidla ČTÚ', intro: <>Bezlicenční pásma sdílí všichni, proto mají pravidla: maximální výkon a <Term k="duty">Duty Cycle</Term> – kolik procent času smíš vysílat. Časová osa ukazuje vysílání a povinné mlčení.</> },
  { id: 'all', label: '▦ Vše najednou', intro: 'Všechny panely laboratoře v jednom pohledu.', expertOnly: true },
];

function loadFlag(key: string): boolean {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}
function saveFlag(key: string) {
  try { localStorage.setItem(key, '1'); } catch { /* bez úložiště */ }
}

export default function App() {
  const [p, setP] = useState<SimParams>(DEFAULT_PARAMS);
  const set = useCallback((patch: Partial<SimParams>) => setP((prev) => ({ ...prev, ...patch })), []);
  const [view, setView] = useState<View>('2d');
  const [expert, setExpert] = useState(false);
  const [tab, setTab] = useState<Tab>('path');
  const [introHidden, setIntroHidden] = useState(() => loadFlag('rflab.introHidden'));

  const L = useMemo(() => computeLink(p), [p]);
  const range = useMemo(() => estimateRangeKm(p), [p]);
  const notes = useMemo(() => explain(p, L, range), [p, L, range]);

  // Canvasy čtou aktuální stav z refu ve vlastní rAF smyčce → React nepřekresluje 60× za sekundu.
  const live = useRef<{ p: SimParams; L: LinkResult }>({ p, L });
  live.current = { p, L };

  const activePreset = PRESETS.find((pr) => Object.entries(pr.params).every(([k, v]) => p[k as keyof SimParams] === v))?.id;
  const tabs = TABS.filter((t) => expert || !t.expertOnly);
  const curTab = tabs.find((t) => t.id === tab) ?? tabs[0];

  return (
    <div className="min-h-full flex flex-col">
      <header className="sticky top-0 z-30 border-b border-lab-line bg-lab-bg/95 backdrop-blur px-4 py-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div>
            <h1 className="font-mono text-lab-sig text-lg leading-none tracking-wider">RF·LAB<span className="text-lab-dim">/sim</span></h1>
            <div className="text-[10px] text-lab-dim">simulátor rádiového spojení</div>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-lab-dim mr-1">Scénář:</span>
            {PRESETS.map((pr) => (
              <button
                key={pr.id}
                onClick={() => set(pr.params)}
                title={pr.sub}
                className={`text-left px-2.5 py-1 rounded-md border transition-all ${
                  activePreset === pr.id ? 'border-lab-sig bg-lab-sig/10' : 'border-lab-line hover:border-lab-dim bg-lab-panel'
                }`}
              >
                <div className={`text-xs font-semibold ${activePreset === pr.id ? 'text-lab-sig' : 'text-lab-text'}`}>{pr.label}</div>
                {expert && <div className="text-[10px] text-lab-dim font-mono">{pr.sub}</div>}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-3">
            <Switch value={view} onChange={setView} options={[{ v: '2d', l: '📊 Přehled 2D' }, { v: '3d', l: '🌍 3D svět' }]} />
            <Switch value={expert ? 'x' : 'b'} onChange={(v) => setExpert(v === 'x')} options={[{ v: 'b', l: 'Začátečník' }, { v: 'x', l: 'Pokročilý' }]} small />
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row gap-3 p-3">
        <aside className="lg:w-[330px] shrink-0 lg:sticky lg:top-[64px] lg:h-[calc(100vh-76px)] lg:overflow-y-auto scroll-thin pr-1">
          <ControlPanel p={p} L={L} set={set} expert={expert} />
          <div className="text-[10px] text-lab-dim mt-3 leading-snug px-1">
            Modely jsou zjednodušené pro výuku (FSPL, odraz od země, difrakce ITU-R P.526, vegetace ITU-R P.833, LoRa ToA dle Semtech).
            Limity VO-R/10 jsou orientační.
          </div>
        </aside>

        <main className="flex-1 min-w-0 space-y-3">
          {!introHidden && (
            <div className="panel p-3 border-lab-noise/40 flex gap-3 items-start">
              <div className="text-2xl">👋</div>
              <div className="flex-1 text-[13px] leading-snug">
                <div className="font-semibold text-lab-text mb-1">Jak začít</div>
                <ol className="list-decimal ml-4 space-y-0.5 text-lab-text/85">
                  <li>Nahoře vyber <b>scénář</b> – třeba „LoRa EU868“ nebo „VHF tracker 169“.</li>
                  <li>Vlevo posouvej <b>vzdálenost</b>, měň <b>prostředí</b> a <b>výšku antén</b> a sleduj, jestli signál dorazí.</li>
                  <li>Neznámé pojmy mají tečkované podtržení a <span className="text-lab-noise">?</span> – najeď na ně myší.</li>
                  <li>Přepni na <b>🌍 3D svět</b> a uvidíš mapu pokrytí a co všechno anténa „slyší“.</li>
                </ol>
              </div>
              <button onClick={() => { setIntroHidden(true); saveFlag('rflab.introHidden'); }} className="text-lab-dim hover:text-lab-text text-sm" aria-label="Skrýt nápovědu">✕</button>
            </div>
          )}

          <VerdictCard p={p} L={L} range={range} />

          {view === '3d' ? (
            <Suspense fallback={<div className="panel p-10 text-center text-lab-dim">Načítám 3D svět…</div>}>
              <View3D p={p} L={L} set={set} />
            </Suspense>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)] gap-3 items-start">
              <div className="min-w-0 space-y-3">
                <nav className="flex flex-wrap gap-1" role="tablist">
                  {tabs.map((t) => (
                    <button
                      key={t.id}
                      role="tab"
                      aria-selected={curTab.id === t.id}
                      onClick={() => setTab(t.id)}
                      className={`px-3 py-1.5 rounded-md text-[13px] border transition-colors ${
                        curTab.id === t.id ? 'border-lab-sig text-lab-sig bg-lab-sig/10' : 'border-lab-line text-lab-dim hover:text-lab-text bg-lab-panel'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </nav>
                <div className="text-[13px] text-lab-text/85 leading-snug px-1">{curTab.intro}</div>
                {curTab.id === 'path' && <FresnelPanel live={live} set={set} p={p} L={L} />}
                {curTab.id === 'budget' && <LinkBudgetPanel p={p} L={L} />}
                {curTab.id === 'spectrum' && <SpectrumPanel live={live} p={p} L={L} />}
                {curTab.id === 'antenna' && <WavePanel live={live} p={p} L={L} />}
                {curTab.id === 'rules' && <DutyCyclePanel p={p} L={L} />}
                {curTab.id === 'all' && (
                  <div className="grid grid-cols-1 2xl:grid-cols-2 gap-3">
                    <FresnelPanel live={live} set={set} p={p} L={L} />
                    <SpectrumPanel live={live} p={p} L={L} />
                    <LinkBudgetPanel p={p} L={L} />
                    <DutyCyclePanel p={p} L={L} />
                    <div className="2xl:col-span-2"><WavePanel live={live} p={p} L={L} /></div>
                  </div>
                )}
              </div>
              <div className="min-w-0 xl:sticky xl:top-[64px]">
                <ExplainPanel notes={expert ? notes : notes.slice(0, 4)} />
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function Switch<T extends string>({ value, onChange, options, small }: { value: T; onChange: (v: T) => void; options: { v: T; l: string }[]; small?: boolean }) {
  return (
    <div className="flex rounded-lg border border-lab-line bg-lab-panel p-0.5">
      {options.map((o) => (
        <button
          key={o.v}
          onClick={() => onChange(o.v)}
          className={`${small ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-[13px]'} rounded-md transition-colors ${
            value === o.v ? 'bg-lab-sig/15 text-lab-sig' : 'text-lab-dim hover:text-lab-text'
          }`}
        >
          {o.l}
        </button>
      ))}
    </div>
  );
}
