import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { fmtNum } from '../physics/rfMath';
import { FSK_SNR_REQ, LORA_SNR_LIMIT } from '../physics/lora';
import { Card } from './ui';

interface Step { label: string; delta: number; kind: 'start' | 'gain' | 'loss' | 'end' }

export function LinkBudgetPanel({ p, L }: { p: SimParams; L: LinkResult }) {
  const steps: Step[] = [
    { label: 'TX výkon', delta: p.txDbm, kind: 'start' },
    { label: 'Zisk TX antény (efekt.)', delta: L.gTxDbi, kind: L.gTxDbi >= 0 ? 'gain' : 'loss' },
    { label: 'Kabel a konektory', delta: -L.cableLoss, kind: 'loss' },
    { label: 'Útlum volného prostoru FSPL', delta: -L.fspl, kind: 'loss' },
    { label: 'Zem (odraz, 2-paprsek)', delta: -L.groundLoss, kind: 'loss' },
    { label: 'Překážka / Fresnel (difrakce)', delta: -L.obstacleLoss, kind: 'loss' },
    { label: 'Les / zástavba', delta: -L.envLoss, kind: 'loss' },
    { label: 'Ztráta polarizací', delta: -L.polLoss, kind: 'loss' },
    { label: 'Zisk RX antény (efekt.)', delta: L.gRxDbi, kind: L.gRxDbi >= 0 ? 'gain' : 'loss' },
  ];
  let run = 0;
  const rows = steps.map((s) => {
    const from = s.kind === 'start' ? 0 : run;
    run = s.kind === 'start' ? s.delta : run + s.delta;
    return { ...s, from, to: run };
  });
  const lo = Math.floor((Math.min(L.rssiDbm, L.sensitivityDbm, L.noiseDbm) - 10) / 10) * 10;
  const hi = Math.ceil((Math.max(p.txDbm + Math.max(L.gTxDbi, 0), 0) + 5) / 10) * 10;
  const pct = (v: number) => ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100;

  let badge: { text: string; cls: string };
  if (L.lbtBusy) badge = { text: 'LBT: ČEKÁ NA VOLNÝ KANÁL', cls: 'border-lab-warn text-lab-warn bg-lab-warn/10' };
  else if (L.belowNoiseDecoded) badge = { text: 'DEKÓDOVÁNO POD ŠUMEM', cls: 'border-lab-sig text-lab-sig bg-lab-sig/15 shadow-[0_0_16px_rgba(57,255,159,.35)]' };
  else if (L.marginDb >= 3) badge = { text: 'DEKÓDOVÁNO', cls: 'border-lab-sig text-lab-sig bg-lab-sig/10' };
  else if (L.marginDb >= -1) badge = { text: 'NA HRANĚ', cls: 'border-lab-warn text-lab-warn bg-lab-warn/10' };
  else badge = { text: 'ZTRACENO V ŠUMU', cls: 'border-lab-bad text-lab-bad bg-lab-bad/10' };

  const fskMargin = L.snrDb - FSK_SNR_REQ;
  const loraMargin = L.snrDb - LORA_SNR_LIMIT[p.sf];

  return (
    <Card title="④ Link budget – sčítání decibelů">
      <div className="space-y-1">
        {rows.map((r) => {
          const a = pct(Math.min(r.from, r.to)), b = pct(Math.max(r.from, r.to));
          const col = r.kind === 'start' ? 'bg-lab-text/60' : r.kind === 'gain' ? 'bg-lab-sig/80' : 'bg-lab-bad/70';
          const zero = Math.abs(r.delta) < 0.05 && r.kind !== 'start';
          return (
            <div key={r.label} className={`grid grid-cols-[150px_62px_1fr] items-center gap-2 text-[11px] ${zero ? 'opacity-35' : ''}`}>
              <span className="text-lab-dim truncate" title={r.label}>{r.label}</span>
              <span className={`font-mono text-right ${r.kind === 'loss' ? 'text-lab-bad' : r.kind === 'gain' ? 'text-lab-sig' : 'text-lab-text'}`}>
                {r.kind === 'start' ? `${fmtNum(r.delta, 1)}` : `${r.delta >= 0 ? '+' : '−'}${fmtNum(Math.abs(r.delta), 1)}`}
              </span>
              <div className="relative h-3 bg-lab-bg rounded-sm">
                <div className={`absolute top-0 h-full rounded-sm ${col}`} style={{ left: `${a}%`, width: `${Math.max(0.6, b - a)}%` }} />
              </div>
            </div>
          );
        })}
        <div className="grid grid-cols-[150px_62px_1fr] items-center gap-2 text-[11px] pt-1 border-t border-lab-line">
          <span className="text-lab-text font-semibold">= Přijatý signál RSSI</span>
          <span className="font-mono text-right text-lab-sig font-semibold">{fmtNum(L.rssiDbm, 1)}</span>
          <div className="relative h-5 bg-lab-bg rounded-sm">
            <div className="absolute top-0 h-full w-[3px] bg-lab-sig shadow-[0_0_8px_#39ff9f]" style={{ left: `${pct(L.rssiDbm)}%` }} />
            <div className="absolute top-0 h-full border-l-2 border-dashed border-lab-noise" style={{ left: `${pct(L.noiseDbm)}%` }} title="šum" />
            <div className="absolute top-0 h-full border-l-2 border-dotted border-lab-warn" style={{ left: `${pct(L.sensitivityDbm)}%` }} title="citlivost" />
          </div>
        </div>
        <div className="grid grid-cols-[150px_62px_1fr] gap-2 text-[10px] font-mono text-lab-dim">
          <span />
          <span />
          <div className="flex justify-between"><span>{lo} dBm</span><span className="text-lab-noise">┆ šum</span><span className="text-lab-warn">┊ citlivost</span><span>{hi} dBm</span></div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mt-3">
        <Metric label="Šum v kanálu" value={`${fmtNum(L.noiseDbm, 1)} dBm`} cls="text-lab-noise" />
        <Metric label="SNR" value={`${L.snrDb >= 0 ? '+' : ''}${fmtNum(L.snrDb, 1)} dB`} cls={L.snrDb < 0 ? 'text-lab-warn' : 'text-lab-sig'} />
        <Metric label="Link margin" value={`${L.marginDb >= 0 ? '+' : ''}${fmtNum(L.marginDb, 1)} dB`} cls={L.marginDb >= 3 ? 'text-lab-sig' : L.marginDb >= -1 ? 'text-lab-warn' : 'text-lab-bad'} />
      </div>
      <div className={`mt-3 border rounded-md px-3 py-2 text-center font-mono font-semibold tracking-wider ${badge.cls}`}>
        {badge.text}
        <div className="text-[10px] font-normal tracking-normal opacity-80">
          požadované SNR {fmtNum(L.reqSnrDb, 1)} dB · úspěšnost paketů ≈ {Math.round(L.successProb * 100)} %
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-2 text-[11px]">
        <Compare name={`LoRa SF${p.sf}`} req={LORA_SNR_LIMIT[p.sf]} margin={loraMargin} active={p.mod === 'lora'} />
        <Compare name="FSK" req={FSK_SNR_REQ} margin={fskMargin} active={p.mod === 'fsk'} />
      </div>
    </Card>
  );
}

function Metric({ label, value, cls }: { label: string; value: string; cls: string }) {
  return (
    <div className="bg-lab-bg/60 border border-lab-line rounded px-2 py-1.5 text-center">
      <div className="text-[10px] text-lab-dim uppercase tracking-wider">{label}</div>
      <div className={`font-mono text-lg ${cls}`}>{value}</div>
    </div>
  );
}

function Compare({ name, req, margin, active }: { name: string; req: number; margin: number; active: boolean }) {
  const ok = margin >= 0;
  return (
    <div className={`border rounded px-2 py-1 ${active ? 'border-lab-dim' : 'border-lab-line opacity-75'}`}>
      <div className="flex justify-between">
        <span className="text-lab-dim">ve stejné situaci: <span className="text-lab-text">{name}</span></span>
        <span className={`font-mono ${ok ? 'text-lab-sig' : 'text-lab-bad'}`}>{ok ? '✓ OK' : '✗ SELŽE'}</span>
      </div>
      <div className="text-[10px] text-lab-dim font-mono">limit SNR {req > 0 ? '+' : ''}{req} dB · rezerva {margin >= 0 ? '+' : ''}{fmtNum(margin, 1)} dB</div>
    </div>
  );
}
