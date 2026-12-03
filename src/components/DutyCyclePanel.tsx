import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { fmtNum, fmtPowerMw } from '../physics/rfMath';
import { fskTimeOnAir, loraTimeOnAir } from '../physics/lora';
import { Card } from './ui';

interface Row { name: string; toa: number; interval: number; dc: number; color: string; current?: boolean }

const fmtT = (s: number) => (s < 1 ? `${fmtNum(s * 1000, s < 0.01 ? 2 : 0)} ms` : `${fmtNum(s, 2)} s`);

export function DutyCyclePanel({ p, L }: { p: SimParams; L: LinkResult }) {
  const bandDc = L.reg.band ? L.reg.band.maxDutyPct / 100 : 0.01;
  const garmin = fskTimeOnAir(14, 25_000).toaS;
  const sf12 = loraTimeOnAir(51, 12, 125_000).toaS;
  const rows: Row[] = [
    { name: `Tvoje nastavení (${fmtNum(p.fMHz, 2)} MHz)`, toa: L.toa.toaS, interval: p.intervalS, dc: bandDc, color: '#39ff9f', current: true },
    { name: 'Garmin VHF: 20 ms paket @ 1 %', toa: garmin, interval: 2.5, dc: 0.01, color: '#5aa9ff' },
    { name: 'LoRa SF12 ~2 s paket @ 10 % (869,5)', toa: sf12, interval: 30, dc: 0.1, color: '#ffb547' },
  ];
  const W = Math.min(600, Math.max(40, Math.ceil((Math.max(p.intervalS, 20) * 2.5) / 10) * 10));
  const width = 600, rowH = 30, labelH = 14, top = 6;
  const X = (s: number) => (s / W) * width;
  const height = top + rows.length * (rowH + labelH) + 16;

  return (
    <Card title="⑤ Duty Cycle – časová osa vysílání a povinného mlčení">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full">
        {rows.map((r, ri) => {
          const y = top + ri * (rowH + labelH) + labelH;
          const silence = r.dc < 1 ? r.toa * (1 / r.dc - 1) : 0;
          const n = Math.ceil(W / r.interval) + 1;
          const violates = r.toa + silence > r.interval + 1e-9;
          return (
            <g key={r.name}>
              <text x={0} y={y - 4} fontSize="10" fill={r.current ? '#c9d7e3' : '#6f8496'} fontFamily="Inter">
                {r.name} · ToA {fmtT(r.toa)} · mlčet ≥ {fmtT(silence)} · interval {fmtT(r.interval)}
              </text>
              <rect x={0} y={y} width={width} height={rowH - 8} fill="#070b10" stroke="#1c2a38" />
              {Array.from({ length: n }).map((_, i) => {
                const t0 = i * r.interval;
                if (t0 > W) return null;
                return (
                  <g key={i}>
                    <rect x={X(t0 + r.toa)} y={y + 3} width={Math.max(0, Math.min(X(silence), width - X(t0 + r.toa)))} height={rowH - 14}
                      fill={violates ? 'rgba(255,77,106,0.25)' : 'rgba(255,181,71,0.13)'} />
                    <rect x={X(t0)} y={y} width={Math.max(2, X(r.toa))} height={rowH - 8} fill={r.color} opacity={0.95} />
                  </g>
                );
              })}
            </g>
          );
        })}
        {Array.from({ length: 6 }).map((_, i) => (
          <text key={i} x={(i / 5) * width - (i === 5 ? 24 : 0)} y={height - 2} fontSize="9" fill="#6f8496" fontFamily="JetBrains Mono">{Math.round((i / 5) * W)} s</text>
        ))}
        <line x1="0" x2="0" y1={top} y2={height - 12} stroke="#c9d7e3" strokeOpacity="0.5">
          <animate attributeName="x1" from="0" to={width} dur={`${Math.min(W, 60)}s`} repeatCount="indefinite" />
          <animate attributeName="x2" from="0" to={width} dur={`${Math.min(W, 60)}s`} repeatCount="indefinite" />
        </line>
      </svg>
      <div className="flex flex-wrap gap-x-4 text-[11px] text-lab-dim mt-1">
        <span><i className="inline-block w-3 h-2 bg-lab-sig mr-1" />vysílání (ToA)</span>
        <span><i className="inline-block w-3 h-2 bg-lab-warn/30 mr-1" />povinné mlčení = ToA·(1/DC − 1)</span>
        <span><i className="inline-block w-3 h-2 bg-lab-bad/40 mr-1" />další paket přijde dřív, než smí</span>
      </div>
      <div className="text-[11px] text-lab-dim mt-2 leading-snug">
        1 % znamená 36 s vysílání za hodinu. 20ms paket Garminu tedy smí jít každé ~2 s, zatímco 2s LoRa paket na SF12 i s 10% limitem musí poté mlčet 18 s – nízký SF a krátký paket = víc zpráv.
      </div>

      <div className={`mt-3 rounded-md border px-3 py-2 ${L.reg.ok ? 'border-lab-sig bg-lab-sig/10' : 'border-lab-bad bg-lab-bad/10'}`}>
        <div className={`font-mono font-semibold text-sm ${L.reg.ok ? 'text-lab-sig' : 'text-lab-bad'}`}>
          {L.reg.ok ? '✓ V limitu VO-R/10' : '⚠ Nesplňuje podmínky VO-R/10'}
          {L.reg.band && <span className="text-[11px] font-normal text-lab-dim ml-2">pásmo {L.reg.band.name} ({L.reg.band.source})</span>}
        </div>
        {L.reg.violations.map((v) => <div key={v} className="text-[12px] text-lab-bad mt-1">• {v}</div>)}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 text-[11px] font-mono">
          <div><span className="text-lab-dim">ERP </span>{fmtPowerMw(L.erpMw)}{L.reg.band && <span className="text-lab-dim"> / {fmtPowerMw(L.reg.maxErpMw)}</span>}</div>
          <div><span className="text-lab-dim">DC </span>{fmtNum(L.dutyPct, 2)} %{L.reg.band && <span className="text-lab-dim"> / {fmtNum(L.reg.band.maxDutyPct, L.reg.band.maxDutyPct < 1 ? 1 : 0)} %</span>}</div>
          <div><span className="text-lab-dim">ToA </span>{fmtT(L.toa.toaS)}</div>
          <div><span className="text-lab-dim">max/h </span>{L.reg.band ? `${fmtNum(L.reg.allowedTxPerHourS, 1)} s` : '—'}</div>
        </div>
        {L.reg.infos.map((i) => <div key={i} className="text-[11px] text-lab-dim mt-1">{i}</div>)}
      </div>
    </Card>
  );
}
