import { useRef, type MutableRefObject } from 'react';
import type { LinkResult } from '../physics/link';
import type { SimParams } from '../state/params';
import type { Emitter } from '../physics/world';
import { ANTENNAS, azimuthPatternDb, fmtNum, sumDbm } from '../physics/rfMath';
import { useCanvasLoop } from './useCanvasLoop';

interface Live { p: SimParams; L: LinkResult; emitters: Emitter[] }

const NB = 400;

/** Tvar spektra zdroje (lineárně, normováno na šířku kanálu přijímače). */
function shape(e: Emitter, fHz: number, chanBw: number): number {
  const d = Math.abs(fHz - e.dfHz);
  const half = e.bwHz / 2;
  const roll = Math.max(e.bwHz * 0.08, chanBw * 0.01);
  let s: number;
  if (e.kind === 'narrow') s = Math.exp(-0.5 * (d / (half * 0.6)) ** 2);
  else if (d <= half - roll) s = 1;
  else if (d >= half + roll) s = 1e-4 * Math.exp(-(d - half) / (chanBw * 0.3));
  else s = 0.5 * (1 + Math.cos((Math.PI * (d - half + roll)) / (2 * roll))) + 1e-4;
  const level = e.rxDbm + 10 * Math.log10(chanBw / Math.max(e.bwHz, 1));
  return Math.pow(10, level / 10) * s;
}

/** Spektrum na výstupu přijímací antény – co všechno anténa „slyší“ v okolí kanálu. */
export function RxSpectrum({ live }: { live: MutableRefObject<Live> }) {
  const jitter = useRef(new Float64Array(NB));
  const ref = useCanvasLoop((ctx, w, h) => {
    const { p, L, emitters } = live.current;
    const bw = p.bwKHz * 1000;
    const span = 6 * bw;
    const noise = sumDbm(L.thermalDbm, L.ambientDbm);
    const left = 40, right = 8, top = 10, bottom = 22;
    const pw = w - left - right, ph = h - top - bottom;
    const lv = emitters.map((e) => e.rxDbm + 10 * Math.log10(bw / Math.max(e.bwHz, 1)));
    const yMax = Math.ceil((Math.max(noise + 30, ...lv) + 8) / 10) * 10;
    const yMin = Math.floor((Math.min(noise, L.sensitivityDbm) - 12) / 10) * 10;
    const Y = (db: number) => top + ph - ((Math.min(yMax, Math.max(yMin, db)) - yMin) / (yMax - yMin)) * ph;
    const X = (f: number) => left + ((f + span / 2) / span) * pw;

    ctx.fillStyle = '#04070b';
    ctx.fillRect(0, 0, w, h);
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.strokeStyle = 'rgba(90,169,255,0.08)';
    ctx.fillStyle = '#6f8496';
    ctx.beginPath();
    for (let db = yMin; db <= yMax; db += 10) {
      ctx.moveTo(left, Y(db) + 0.5); ctx.lineTo(w - right, Y(db) + 0.5);
      ctx.fillText(`${db}`, 4, Y(db) + 3);
    }
    for (let k = -3; k <= 3; k++) {
      ctx.moveTo(X(k * bw) + 0.5, top); ctx.lineTo(X(k * bw) + 0.5, top + ph);
      const kHz = (k * bw) / 1000;
      ctx.fillText(Math.abs(kHz) >= 1000 ? `${kHz / 1000} MHz` : `${kHz}`, X(k * bw) - 8, h - 6);
    }
    ctx.stroke();

    // kanál přijímače
    ctx.fillStyle = 'rgba(57,255,159,0.06)';
    ctx.fillRect(X(-bw / 2), top, X(bw / 2) - X(-bw / 2), ph);

    // jednotlivé zdroje – barevné výplně
    const noiseLin = Math.pow(10, noise / 10);
    for (const e of emitters) {
      ctx.beginPath();
      ctx.moveTo(X(-span / 2), Y(yMin));
      for (let i = 0; i < NB; i++) {
        const f = -span / 2 + (span * i) / (NB - 1);
        ctx.lineTo(X(f), Y(10 * Math.log10(shape(e, f, bw) + 1e-30)));
      }
      ctx.lineTo(X(span / 2), Y(yMin));
      ctx.closePath();
      ctx.fillStyle = e.color + '33';
      ctx.fill();
    }
    // celková stopa = šum + všechny zdroje + jitter
    const J = jitter.current;
    ctx.beginPath();
    for (let i = 0; i < NB; i++) {
      const f = -span / 2 + (span * i) / (NB - 1);
      let lin = noiseLin;
      for (const e of emitters) lin += shape(e, f, bw);
      J[i] = J[i] * 0.7 + (Math.random() - 0.5) * 2.4;
      const y = Y(10 * Math.log10(lin) + J[i]);
      i ? ctx.lineTo(X(f), y) : ctx.moveTo(X(f), y);
    }
    ctx.strokeStyle = '#c9d7e3';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.lineWidth = 1;

    // hladiny
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#5aa9ff';
    ctx.beginPath(); ctx.moveTo(left, Y(noise)); ctx.lineTo(w - right, Y(noise)); ctx.stroke();
    ctx.strokeStyle = '#ffb547';
    ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(X(-bw / 2), Y(L.sensitivityDbm)); ctx.lineTo(X(bw / 2), Y(L.sensitivityDbm)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#5aa9ff';
    ctx.fillText('šum', w - right - 26, Y(noise) - 3);

    // popisky špiček
    emitters.forEach((e, i) => {
      const peak = lv[i];
      ctx.fillStyle = e.color;
      const txt = e.id === 'tx' ? 'TX' : e.kind === 'jammer' ? 'rušička' : e.name.split(' ')[0];
      ctx.fillText(txt, Math.min(Math.max(X(e.dfHz) - 12, left), w - right - 40), Math.max(top + 9, Y(peak) - 4));
    });
  });
  return <canvas ref={ref} className="w-full h-[200px] rounded" />;
}

/** Horní pohled na RX anténu: diagram v azimutu + odkud přicházejí zdroje. */
export function RxCompass({ p, emitters }: { p: SimParams; emitters: Emitter[] }) {
  const ant = ANTENNAS[p.rxAnt];
  const R = 70, S = 2 * R + 34, c = S / 2;
  const toXY = (azDeg: number, r: number) => {
    // 0° = směr k TX (nahoru); kladný azimut (+z) je při pohledu k TX vlevo
    const a = (azDeg * Math.PI) / 180;
    return [c - r * Math.sin(a), c - r * Math.cos(a)];
  };
  const pts: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const az = (i / 120) * 360;
    const g = ant.gainDbi - ant.mismatchDb + azimuthPatternDb(ant, ((az - p.rxAimDeg) * Math.PI) / 180);
    const r = (Math.max(-20, Math.min(12, g)) + 20) / 32 * R;
    const [x, y] = toXY(az, r);
    pts.push(`${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return (
    <svg width={S} height={S} viewBox={`0 0 ${S} ${S}`} className="shrink-0">
      {[0.375, 0.6875, 1].map((f) => <circle key={f} cx={c} cy={c} r={R * f} fill="none" stroke="#16222e" strokeDasharray="2 3" />)}
      <path d={pts.join(' ') + 'Z'} fill="rgba(90,169,255,.18)" stroke="#5aa9ff" strokeWidth="1.5" />
      {emitters.map((e) => {
        const [x, y] = toXY(e.azFromRxDeg, R + 8);
        return (
          <g key={e.id}>
            <line x1={c} y1={c} x2={x} y2={y} stroke={e.color} strokeOpacity="0.35" strokeDasharray="2 3" />
            <circle cx={x} cy={y} r="5" fill={e.color} />
          </g>
        );
      })}
      <rect x={c - 2} y={c - 2} width="4" height="4" fill="#c9d7e3" />
      <text x={c} y={12} textAnchor="middle" fontSize="9" fill="#39ff9f" fontFamily="JetBrains Mono">↑ k TX</text>
    </svg>
  );
}

export function EmitterTable({ emitters }: { emitters: Emitter[] }) {
  return (
    <table className="w-full text-[11px]">
      <thead>
        <tr className="text-lab-dim text-left">
          <th className="font-normal">Zdroj</th><th className="font-normal text-right">směr</th><th className="font-normal text-right">zisk antény</th><th className="font-normal text-right">přijato</th>
        </tr>
      </thead>
      <tbody>
        {emitters.map((e) => (
          <tr key={e.id} title={e.note}>
            <td><span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: e.color }} />{e.name}</td>
            <td className="text-right font-mono text-lab-dim">{Math.round(e.azFromRxDeg)}°</td>
            <td className={`text-right font-mono ${e.rxGainDbi < -5 ? 'text-lab-sig' : 'text-lab-text'}`}>{e.rxGainDbi >= 0 ? '+' : ''}{fmtNum(e.rxGainDbi, 1)} dBi</td>
            <td className="text-right font-mono">{fmtNum(e.rxDbm, 1)} dBm</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
