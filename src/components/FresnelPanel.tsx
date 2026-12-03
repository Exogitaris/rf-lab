import { useRef, type MutableRefObject, type PointerEvent as RPointerEvent } from 'react';
import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { ENVIRONMENTS, fmtNum, fresnelRadiusM } from '../physics/rfMath';
import { useCanvasLoop } from './useCanvasLoop';
import { Card } from './ui';

interface Live { p: SimParams; L: LinkResult }
interface Packet { born: number; dieAt: number; fate: 'ok' | 'edge' | 'lost' | 'deferred' }

const M = { l: 46, r: 18, t: 22, b: 28 };

export function FresnelPanel({ live, set, L, p }: { live: MutableRefObject<Live>; set: (patch: Partial<SimParams>) => void } & Live) {
  const packets = useRef<Packet[]>([]);
  const lastSpawn = useRef(0);
  const drag = useRef<{ active: boolean }>({ active: false });
  const geom = useRef({ w: 0, h: 0, yMax: 1 });

  const ref = useCanvasLoop((ctx, w, h, t) => {
    const { p, L } = live.current;
    geom.current.w = w;
    geom.current.h = h;
    const D = p.distKm;
    const prof = L.profile;
    let yMax = Math.max(p.hTx, p.hRx) + 5;
    for (const pt of prof) yMax = Math.max(yMax, pt.groundM + 5, pt.losM + pt.r1M * 1.08);
    const canopy = ENVIRONMENTS[p.env].canopyM;
    yMax = Math.max(yMax, canopy + 6);
    geom.current.yMax = yMax;
    const pw = w - M.l - M.r;
    const ph = h - M.t - M.b;
    const X = (km: number) => M.l + (km / D) * pw;
    const Y = (m: number) => M.t + ph - (m / yMax) * ph;

    // pozadí
    const g = ctx.createLinearGradient(0, M.t, 0, h);
    g.addColorStop(0, '#081320');
    g.addColorStop(1, '#05080c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // mřížka a osy
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.strokeStyle = 'rgba(90,169,255,0.08)';
    ctx.fillStyle = '#6f8496';
    const yStep = niceStep(yMax / 5);
    ctx.beginPath();
    for (let m = 0; m <= yMax; m += yStep) {
      ctx.moveTo(M.l, Y(m) + 0.5); ctx.lineTo(w - M.r, Y(m) + 0.5);
      ctx.fillText(`${Math.round(m)} m`, 4, Y(m) + 3);
    }
    const xStep = niceStep(D / 6);
    for (let k = 0; k <= D + 1e-9; k += xStep) {
      ctx.moveTo(X(k) + 0.5, M.t); ctx.lineTo(X(k) + 0.5, M.t + ph);
      ctx.fillText(D < 1 ? `${Math.round(k * 1000)} m` : `${fmtNum(k, xStep < 1 ? 1 : 0)} km`, X(k) - 10, h - 8);
    }
    ctx.stroke();

    // Fresnelova zóna (elipsoid) – výplň
    ctx.beginPath();
    prof.forEach((pt, i) => { const x = X(pt.xKm), y = Y(pt.losM + pt.r1M); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    for (let i = prof.length - 1; i >= 0; i--) ctx.lineTo(X(prof[i].xKm), Y(prof[i].losM - prof[i].r1M));
    ctx.closePath();
    ctx.fillStyle = 'rgba(90,169,255,0.10)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,169,255,0.6)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // 60 % hranice (vůle bez útlumu)
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(90,169,255,0.35)';
    ctx.beginPath();
    prof.forEach((pt, i) => { const x = X(pt.xKm), y = Y(pt.losM - 0.6 * pt.r1M); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    ctx.setLineDash([]);

    // les / zástavba podél trasy (prostředí) – jen vizuálně
    if (p.env !== 'free') {
      const col = ENVIRONMENTS[p.env].color;
      for (let i = 0; i < 70; i++) {
        const xk = ((i + 0.5) / 70) * D;
        const gnd = groundAt(prof, xk, D);
        const hh = canopy * (0.75 + 0.25 * Math.sin(i * 12.9898));
        const x = X(xk);
        if (p.env === 'urban') {
          ctx.fillStyle = col + '66';
          ctx.fillRect(x - 3, Y(gnd + hh), 6, Y(gnd) - Y(gnd + hh));
        } else {
          ctx.fillStyle = col + (p.env === 'winterForest' ? '55' : '88');
          ctx.beginPath();
          ctx.moveTo(x, Y(gnd + hh));
          ctx.lineTo(x - 5, Y(gnd + hh * 0.25));
          ctx.lineTo(x + 5, Y(gnd + hh * 0.25));
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // terén (zakřivení Země + překážka)
    ctx.beginPath();
    ctx.moveTo(X(0), Y(0));
    prof.forEach((pt) => ctx.lineTo(X(pt.xKm), Y(pt.groundM)));
    ctx.lineTo(X(D), Y(0));
    ctx.closePath();
    const tg = ctx.createLinearGradient(0, Y(yMax * 0.5), 0, h);
    tg.addColorStop(0, '#4a3a26');
    tg.addColorStop(1, '#1a140c');
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.strokeStyle = '#c48a4a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    prof.forEach((pt, i) => { const x = X(pt.xKm), y = Y(pt.groundM); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    if (p.obstacleOn && p.obstacleType === 'trees') {
      // koruny stromů na bloku lesa
      ctx.fillStyle = '#2f7a3a';
      prof.forEach((pt, i) => {
        if (pt.obstacleM > 1 && i % 2 === 0) {
          ctx.beginPath();
          ctx.arc(X(pt.xKm), Y(pt.groundM), Math.max(3, (Y(0) - Y(pt.obstacleM)) * 0.12), 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }

    // zvýraznění průniku do Fresnelovy zóny
    for (let i = 1; i < prof.length; i++) {
      const a = prof[i - 1], b = prof[i];
      const intrA = a.groundM - (a.losM - a.r1M), intrB = b.groundM - (b.losM - b.r1M);
      if (intrA > 0 || intrB > 0) {
        const sev = Math.max(a.obstructionPct, b.obstructionPct);
        ctx.fillStyle = sev > 40 ? 'rgba(255,77,106,0.55)' : 'rgba(255,181,71,0.45)';
        ctx.beginPath();
        ctx.moveTo(X(a.xKm), Y(Math.max(a.losM - a.r1M, 0)));
        ctx.lineTo(X(a.xKm), Y(Math.min(a.groundM, a.losM + a.r1M)));
        ctx.lineTo(X(b.xKm), Y(Math.min(b.groundM, b.losM + b.r1M)));
        ctx.lineTo(X(b.xKm), Y(Math.max(b.losM - b.r1M, 0)));
        ctx.closePath();
        ctx.fill();
      }
    }

    // přímá spojnice (LOS)
    ctx.strokeStyle = 'rgba(201,215,227,0.5)';
    ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(X(0), Y(p.hTx)); ctx.lineTo(X(D), Y(p.hRx)); ctx.stroke();
    ctx.setLineDash([]);

    // stožáry
    drawMast(ctx, X(0), Y(0), Y(p.hTx), 'TX', '#39ff9f');
    drawMast(ctx, X(D), Y(0), Y(p.hRx), 'RX', '#5aa9ff');

    // pakety
    const fate = L.fate;
    if (t - lastSpawn.current > 1.1) {
      lastSpawn.current = t;
      const lost = fate === 'lost' ? true : fate === 'edge' ? Math.random() > L.successProb : false;
      packets.current.push({ born: t, dieAt: lost ? 0.35 + Math.random() * 0.5 : 2, fate: fate === 'deferred' ? 'deferred' : lost ? 'lost' : fate });
    }
    const travel = 1.6;
    packets.current = packets.current.filter((pk) => t - pk.born < travel + 0.6);
    for (const pk of packets.current) {
      const u = (t - pk.born) / travel;
      if (pk.fate === 'deferred') {
        const a = 0.5 + 0.5 * Math.sin((t - pk.born) * 8);
        ctx.fillStyle = `rgba(255,181,71,${a})`;
        ctx.fillText('⏸ LBT', X(0) + 8, Y(p.hTx) - 12);
        continue;
      }
      const uu = Math.min(u, pk.dieAt, 1);
      const x = X(uu * D);
      const y = Y(p.hTx + (p.hRx - p.hTx) * uu);
      let alpha = 1;
      if (u > pk.dieAt) alpha = Math.max(0, 1 - (u - pk.dieAt) * 3);
      else if (pk.fate === 'lost') alpha = Math.max(0.15, 1 - u / pk.dieAt * 0.8);
      else if (u > 1) alpha = Math.max(0, 1 - (u - 1) * 2);
      const col = pk.fate === 'ok' ? '57,255,159' : pk.fate === 'edge' ? '255,181,71' : '255,77,106';
      ctx.fillStyle = `rgba(${col},${alpha})`;
      ctx.shadowColor = `rgba(${col},1)`;
      ctx.shadowBlur = 12 * alpha;
      ctx.beginPath();
      ctx.arc(x, y, u > pk.dieAt ? 4 + (u - pk.dieAt) * 20 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      if (u >= 1 && u < 1.3 && pk.fate !== 'lost') {
        ctx.fillStyle = `rgba(${col},${alpha})`;
        ctx.fillText(pk.fate === 'ok' ? '✓ přijato' : '≈ na hraně', X(D) - 70, Y(p.hRx) - 14);
      }
      if (pk.fate === 'lost' && u > pk.dieAt && u < pk.dieAt + 0.3) {
        ctx.fillStyle = `rgba(${col},${alpha})`;
        ctx.fillText('✗ zaniklo', x - 20, y - 10);
      }
    }

    // anotace
    const mid = prof[Math.floor(prof.length / 2)];
    ctx.fillStyle = '#5aa9ff';
    ctx.fillText(`r₁ ve středu = ${fmtNum(mid.r1M, 1)} m`, X(D / 2) - 50, Y(mid.losM + mid.r1M) - 6);
    if (L.maxObstructionPct > 0) {
      const sev = L.maxObstructionPct;
      ctx.fillStyle = sev > 40 ? '#ff4d6a' : '#ffb547';
      const xo = X(L.maxObstructionAtKm);
      ctx.fillText(`zastínění ${Math.round(sev)} %`, Math.min(xo + 6, w - 120), M.t + 12);
      ctx.strokeStyle = ctx.fillStyle;
      ctx.beginPath(); ctx.moveTo(xo, M.t + 16); ctx.lineTo(xo, M.t + ph); ctx.stroke();
    }
  });

  // ---- tažení překážky myší
  const onPointer = (e: RPointerEvent<HTMLCanvasElement>, kind: 'down' | 'move' | 'up') => {
    const { p } = live.current;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { w, h, yMax } = geom.current;
    const pw = w - M.l - M.r, ph = h - M.t - M.b;
    const pos = (px - M.l) / pw;
    const hM = ((M.t + ph - py) / ph) * yMax;
    if (kind === 'down') {
      if (!p.obstacleOn) {
        if (pos > 0.05 && pos < 0.95) set({ obstacleOn: true, obstaclePos: pos, obstacleH: Math.max(2, Math.round(hM)) });
        drag.current.active = true;
      } else {
        drag.current.active = Math.abs(pos - p.obstaclePos) < 0.15;
      }
      if (drag.current.active) e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (kind === 'move' && drag.current.active) {
      set({ obstaclePos: Math.min(0.95, Math.max(0.05, pos)), obstacleH: Math.min(150, Math.max(2, Math.round(hM))) });
    }
    if (kind === 'up') drag.current.active = false;
  };

  const r1mid = fresnelRadiusM(p.distKm / 2, p.distKm / 2, p.fMHz);
  return (
    <Card title="② Terénní profil a 1. Fresnelova zóna" right={
      <div className="text-[11px] font-mono text-lab-dim">
        r = 17,32·√(d₁d₂ / f·D) → <span className="text-lab-noise">{fmtNum(r1mid, 1)} m</span> · zastínění{' '}
        <span className={L.maxObstructionPct > 40 ? 'text-lab-bad' : 'text-lab-sig'}>{Math.round(L.maxObstructionPct)} %</span>
      </div>
    }>
      <canvas
        ref={ref}
        className="w-full h-[260px] rounded cursor-crosshair touch-none"
        onPointerDown={(e) => onPointer(e, 'down')}
        onPointerMove={(e) => onPointer(e, 'move')}
        onPointerUp={(e) => onPointer(e, 'up')}
      />
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-lab-dim">
        <span><i className="inline-block w-3 h-2 bg-lab-noise/40 mr-1" />1. Fresnelova zóna (čárkovaně 60 % vůle)</span>
        <span><i className="inline-block w-3 h-2 bg-lab-warn/70 mr-1" />průnik &lt; 40 %</span>
        <span><i className="inline-block w-3 h-2 bg-lab-bad/70 mr-1" />průnik &gt; 40 % (penalizace)</span>
        <span>Svislé měřítko je zvětšené. Klikni/táhni pro {p.obstacleOn ? 'posun' : 'vložení'} překážky.</span>
      </div>
    </Card>
  );
}

function groundAt(prof: { xKm: number; groundM: number }[], xKm: number, D: number): number {
  const i = Math.min(prof.length - 1, Math.max(0, Math.round((xKm / D) * (prof.length - 1))));
  return prof[i].groundM;
}

function niceStep(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-6))));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
}

function drawMast(ctx: CanvasRenderingContext2D, x: number, yBase: number, yTop: number, label: string, color: string) {
  ctx.strokeStyle = '#8091a3';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, yBase); ctx.lineTo(x, yTop); ctx.stroke();
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.arc(x, yTop, 4, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.font = 'bold 11px "JetBrains Mono", monospace';
  ctx.fillText(label, x + (label === 'TX' ? 6 : -24), yTop - 6);
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.lineWidth = 1;
}
