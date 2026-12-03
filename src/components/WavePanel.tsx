import { useRef, useState, type MutableRefObject } from 'react';
import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { ANTENNAS, azimuthPatternDb, elevationPatternDb, fmtLength, fmtNum, quarterWaveM, type AntennaId } from '../physics/rfMath';
import { useCanvasLoop, drawGrid } from './useCanvasLoop';
import { Card, Seg } from './ui';

const OBJECTS = [
  { name: 'platební karta', cm: 8.56, w: 5.4, color: '#5aa9ff' },
  { name: 'propiska', cm: 14, w: 1, color: '#c9d7e3' },
  { name: 'smartphone', cm: 15, w: 7.2, color: '#8091a3' },
  { name: 'pravítko', cm: 30, w: 3, color: '#ffb547' },
  { name: 'PET lahev 1,5 l', cm: 33, w: 9, color: '#4fc3f7' },
  { name: 'baseballová pálka', cm: 84, w: 6, color: '#c48a4a' },
];

const REFS = [
  { f: 169.45, label: '169 MHz' },
  { f: 868, label: '868 MHz' },
  { f: 2440, label: '2,4 GHz' },
];

interface Live { p: SimParams; L: LinkResult }

function WaveCanvas({ live }: { live: MutableRefObject<Live> }) {
  const phase = useRef(0);
  const ref = useCanvasLoop((ctx, w, h, _t, dt) => {
    const { p, L } = live.current;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, w, h);
    const waveH = h * 0.46;
    drawGrid(ctx, 0, 0, w, waveH, 20);

    // měřítko: celá šířka = 3,2 m reálného prostoru
    const spanM = 3.2;
    const pxPerM = (w - 20) / spanM;
    const x0 = 10;
    const lambdaPx = L.lambdaM * pxPerM;
    phase.current += dt * 1.6; // zpomalená animace (reálně ~1e9 cyklů/s)
    const mid = waveH / 2 + 4;
    const amp = waveH * 0.33;

    // pravítko
    ctx.strokeStyle = '#2a3b4c';
    ctx.fillStyle = '#6f8496';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.beginPath();
    for (let cm = 0; cm <= spanM * 100; cm += 10) {
      const x = x0 + (cm / 100) * pxPerM;
      const big = cm % 50 === 0;
      ctx.moveTo(x, waveH - (big ? 10 : 5));
      ctx.lineTo(x, waveH);
      if (cm % 100 === 0) ctx.fillText(`${cm / 100} m`, x + 2, waveH - 12);
    }
    ctx.stroke();

    // H pole (kolmé – kresleno přerušovaně a menší)
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(90,169,255,.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let x = 0; x <= w - 20; x += 1) {
      const y = mid + Math.sin((2 * Math.PI * x) / lambdaPx - phase.current * 2 * Math.PI) * amp * 0.45;
      if (x === 0) ctx.moveTo(x0 + x, y); else ctx.lineTo(x0 + x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    // E pole
    ctx.strokeStyle = '#39ff9f';
    ctx.shadowColor = '#39ff9f';
    ctx.shadowBlur = 8;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= w - 20; x += 1) {
      const y = mid - Math.sin((2 * Math.PI * x) / lambdaPx - phase.current * 2 * Math.PI) * amp;
      if (x === 0) ctx.moveTo(x0 + x, y); else ctx.lineTo(x0 + x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // kóta jedné vlnové délky
    if (lambdaPx < w - 40) {
      const kx = x0 + 6;
      ctx.strokeStyle = '#ffb547';
      ctx.fillStyle = '#ffb547';
      ctx.beginPath();
      ctx.moveTo(kx, 14); ctx.lineTo(kx + lambdaPx, 14);
      ctx.moveTo(kx, 9); ctx.lineTo(kx, 19);
      ctx.moveTo(kx + lambdaPx, 9); ctx.lineTo(kx + lambdaPx, 19);
      ctx.stroke();
      ctx.fillText(`λ = ${fmtLength(L.lambdaM)}`, kx + Math.min(lambdaPx + 6, w - 120), 18);
    }
    ctx.fillStyle = '#6f8496';
    ctx.fillText(`${fmtNum(p.fMHz, 3)} MHz · reálné měřítko · E (zeleně) ⟂ H (modře)`, 10, waveH - 26 > 30 ? 34 : 30);

    // ---- srovnání velikosti antén λ/4
    const top = waveH + 14;
    const baseY = h - 18;
    const availH = baseY - top - 16;
    const maxCm = 90;
    const pxPerCm = availH / maxCm;
    ctx.fillStyle = '#6f8496';
    ctx.fillText('Fyzická délka čtvrtvlnné antény λ/4 (stejné měřítko)', 10, top + 2);
    // podlaha
    ctx.strokeStyle = '#1c2a38';
    ctx.beginPath(); ctx.moveTo(0, baseY + 0.5); ctx.lineTo(w, baseY + 0.5); ctx.stroke();

    const qCm = L.quarterM * 100;
    const items: { label: string; cm: number; color: string; width: number; active?: boolean; obj?: boolean }[] = [];
    items.push({ label: `TEĎ ${fmtNum(p.fMHz, p.fMHz < 1000 ? 1 : 0)} MHz`, cm: qCm, color: '#39ff9f', width: 4, active: true });
    REFS.forEach((r) => items.push({ label: r.label, cm: quarterWaveM(r.f) * 100, color: '#5aa9ff', width: 3 }));
    // nejbližší běžný objekt
    const obj = OBJECTS.reduce((best, o) => (Math.abs(Math.log(o.cm / qCm)) < Math.abs(Math.log(best.cm / qCm)) ? o : best), OBJECTS[0]);
    items.push({ label: obj.name, cm: obj.cm, color: obj.color, width: Math.max(3, obj.w * pxPerCm), obj: true });

    const slot = Math.min(110, (w - 20) / items.length);
    items.forEach((it, i) => {
      const cx = 10 + slot * i + slot / 2;
      const hh = Math.min(it.cm, maxCm) * pxPerCm;
      if (it.obj) {
        ctx.fillStyle = it.color + '55';
        ctx.strokeStyle = it.color;
        ctx.fillRect(cx - it.width / 2, baseY - hh, it.width, hh);
        ctx.strokeRect(cx - it.width / 2 + 0.5, baseY - hh + 0.5, it.width - 1, hh - 1);
      } else {
        ctx.fillStyle = it.color;
        if (it.active) { ctx.shadowColor = it.color; ctx.shadowBlur = 10; }
        ctx.fillRect(cx - it.width / 2, baseY - hh, it.width, hh);
        ctx.beginPath(); ctx.arc(cx, baseY - hh, it.width, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        // zemní plocha
        ctx.fillStyle = '#3b4b5c';
        ctx.fillRect(cx - 14, baseY - 2, 28, 3);
      }
      ctx.fillStyle = it.active ? '#39ff9f' : it.obj ? it.color : '#6f8496';
      ctx.textAlign = 'center';
      ctx.fillText(`${fmtNum(it.cm, 1)} cm`, cx, baseY - hh - 8);
      ctx.fillText(it.label, cx, baseY + 13);
      ctx.textAlign = 'left';
    });
  });
  return <canvas ref={ref} className="w-full h-[300px] rounded" />;
}

// ------------------------------------------------------------ polární grafy

const GMIN = -20, GMAX = 12;
const gToR = (g: number, R: number) => (Math.max(GMIN, Math.min(GMAX, g)) - GMIN) / (GMAX - GMIN) * R;

function PolarPlot({ title, pts, R, targetDeg, beamDeg, caption }: {
  title: string; pts: [number, number][]; R: number; targetDeg: number; beamDeg?: number; caption: string;
}) {
  const S = R * 2 + 30;
  const c = S / 2;
  const path = pts.map(([ang, g], i) => {
    const r = gToR(g, R);
    const x = c + r * Math.cos(ang);
    const y = c - r * Math.sin(ang);
    return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ') + 'Z';
  const tRad = (targetDeg * Math.PI) / 180;
  return (
    <div className="flex flex-col items-center">
      <div className="text-[10px] text-lab-dim uppercase tracking-wider mb-1">{title}</div>
      <svg width={S} height={S} viewBox={`0 0 ${S} ${S}`}>
        {[-20, -10, 0, 10].map((g) => (
          <circle key={g} cx={c} cy={c} r={gToR(g, R)} fill="none" stroke={g === 0 ? '#2a3b4c' : '#16222e'} strokeDasharray={g === 0 ? '' : '2 3'} />
        ))}
        <line x1={c - R} y1={c} x2={c + R} y2={c} stroke="#16222e" />
        <line x1={c} y1={c - R} x2={c} y2={c + R} stroke="#16222e" />
        <text x={c + gToR(0, R) + 2} y={c - 3} fontSize="8" fill="#3b4b5c" fontFamily="JetBrains Mono">0 dBi</text>
        <text x={c + gToR(10, R) - 8} y={c - 3} fontSize="8" fill="#3b4b5c" fontFamily="JetBrains Mono">10</text>
        <path d={path} fill="rgba(57,255,159,.16)" stroke="#39ff9f" strokeWidth="1.5" />
        {beamDeg !== undefined && (
          <line x1={c} y1={c} x2={c + R * Math.cos((beamDeg * Math.PI) / 180)} y2={c - R * Math.sin((beamDeg * Math.PI) / 180)} stroke="#39ff9f" strokeDasharray="3 3" />
        )}
        <line x1={c} y1={c} x2={c + (R + 8) * Math.cos(tRad)} y2={c - (R + 8) * Math.sin(tRad)} stroke="#ffb547" strokeWidth="1.5" />
        <circle cx={c + (R + 8) * Math.cos(tRad)} cy={c - (R + 8) * Math.sin(tRad)} r="3.5" fill="#ffb547" />
        <rect x={c - 1.5} y={c - 8} width="3" height="16" fill="#c9d7e3" />
      </svg>
      <div className="text-[10px] text-lab-dim text-center max-w-[180px] leading-tight">{caption}</div>
    </div>
  );
}

function AntennaPatterns({ p, L }: Live) {
  const [side, setSide] = useState<'tx' | 'rx'>('tx');
  const antId: AntennaId = side === 'tx' ? p.txAnt : p.rxAnt;
  const ant = ANTENNAS[antId];
  const aim = side === 'tx' ? p.txAimDeg : p.rxAimDeg;
  const elDeg = side === 'tx' ? L.elevTxDeg : -L.elevTxDeg;
  const N = 180;
  const elev: [number, number][] = [];
  const azim: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const phi = (i / N) * 2 * Math.PI;
    const x = Math.cos(phi);
    const front = x >= 0;
    const el = front ? Math.atan2(Math.sin(phi), x) : Math.atan2(Math.sin(phi), -x);
    const azOff = ant.directional ? ((front ? 0 : 180) - aim) : 0;
    elev.push([phi, ant.gainDbi - ant.mismatchDb + elevationPatternDb(ant, el) + azimuthPatternDb(ant, (azOff * Math.PI) / 180)]);
    azim.push([phi, ant.gainDbi - ant.mismatchDb + elevationPatternDb(ant, 0) + azimuthPatternDb(ant, phi - (aim * Math.PI) / 180)]);
  }
  const effG = side === 'tx' ? L.gTxDbi : L.gRxDbi;
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <Seg value={side} onChange={setSide} options={[{ value: 'tx', label: 'Anténa TX' }, { value: 'rx', label: 'Anténa RX' }]} />
        <div className="text-[11px] font-mono text-lab-dim">
          efektivní zisk k protistanici: <span className={effG < ant.gainDbi - 3 ? 'text-lab-warn' : 'text-lab-sig'}>{fmtNum(effG, 1)} dBi</span>
        </div>
      </div>
      <div className="flex flex-wrap justify-around gap-2">
        <PolarPlot title="Boční řez (elevace)" pts={elev} R={78} targetDeg={elDeg}
          caption={`${ant.short}: ${ant.id === 'collinear' ? 'plochá palačinka' : ant.directional ? 'úzký kužel' : 'donut'} · protistanice pod úhlem ${fmtNum(elDeg, 1)}°`} />
        <PolarPlot title="Horní pohled (azimut)" pts={azim} R={78} targetDeg={0} beamDeg={ant.directional ? aim : undefined}
          caption={ant.directional ? `Yagi natočena o ${aim}° od cíle (oranžově)` : 'Všesměrová – v horizontu stejně do všech stran'} />
      </div>
      <div className="text-[11px] text-lab-dim mt-1">{ant.note}</div>
    </div>
  );
}

export function WavePanel({ live, p, L }: { live: MutableRefObject<Live> } & Live) {
  return (
    <Card title="① Vlna, měřítko a vyzařovací diagram">
      <div className="grid grid-cols-1 2xl:grid-cols-[1.4fr_1fr] gap-3">
        <WaveCanvas live={live} />
        <AntennaPatterns p={p} L={L} />
      </div>
    </Card>
  );
}
