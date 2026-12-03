import { useRef, type MutableRefObject } from 'react';
import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { SdrEngine, type SdrConfig } from '../physics/sdr';
import { fmtNum, sumDbm } from '../physics/rfMath';
import { useCanvasLoop } from './useCanvasLoop';
import { Card } from './ui';

interface Live { p: SimParams; L: LinkResult }

const WF_ROWS = 260;

/** Barevná mapa vodopádu: černá → modrá → azurová → zelená → žlutá → červená → bílá */
const LUT: Uint8ClampedArray = (() => {
  const stops: [number, number, number, number][] = [
    [0, 2, 4, 10], [0.18, 10, 30, 90], [0.38, 20, 120, 200], [0.55, 40, 220, 140],
    [0.72, 240, 230, 60], [0.88, 255, 80, 50], [1, 255, 240, 240],
  ];
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0;
    while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
    const [a, b] = [stops[k], stops[k + 1]];
    const u = (v - a[0]) / (b[0] - a[0]);
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * u;
  }
  return lut;
})();

function cfgFrom(p: SimParams, L: LinkResult): SdrConfig {
  return {
    mod: p.mod,
    sf: p.sf,
    bwHz: p.bwKHz * 1000,
    rssiDbm: L.rssiDbm,
    // rušičky kreslí SDR samo; ostatní zařízení v kanálu přičteme k šumovému pozadí
    noiseDbm: sumDbm(L.thermalDbm, L.ambientDbm, ...L.devices.filter((d) => d.dev.kind !== 'jammer' && d.inBandFrac > 0).map((d) => d.inBandDbm)),
    jammerOn: L.jammerRxDbm !== null,
    jammerDbm: L.jammerRxDbm ?? -200,
    jammerBwHz: L.jammerBwHz,
    txBlocked: L.lbtBusy,
  };
}

export function SpectrumPanel({ live, p, L }: { live: MutableRefObject<Live> } & Live) {
  const engine = useRef<SdrEngine | null>(null);
  const wf = useRef<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData } | null>(null);
  const status = useRef({ label: '', tx: false, packets: 0 });

  const ref = useCanvasLoop((ctx, w, h) => {
    const { p, L } = live.current;
    const cfg = cfgFrom(p, L);
    if (!engine.current) engine.current = new SdrEngine(cfg);
    const eng = engine.current;
    eng.setConfig(cfg);
    if (!wf.current) {
      const c = document.createElement('canvas');
      c.width = eng.n;
      c.height = WF_ROWS;
      const cx = c.getContext('2d')!;
      cx.fillStyle = '#02040a';
      cx.fillRect(0, 0, c.width, c.height);
      wf.current = { canvas: c, ctx: cx, img: cx.createImageData(eng.n, 1) };
    }
    eng.step();
    status.current = { label: eng.phaseLabel, tx: eng.txActive, packets: eng.packets };

    const N = eng.n;
    const fs = eng.fs;
    const left = 46, right = 12;
    const specTop = 20, specH = Math.round(h * 0.42);
    const wfTop = specTop + specH + 26;
    const wfH = h - wfTop - 8;
    const pw = w - left - right;
    const noise = L.noiseDbm;
    const sens = L.sensitivityDbm;
    const jam = L.jammerRxDbm ?? -200;
    const yMin = Math.floor((Math.min(sens, noise) - 15) / 10) * 10;
    const yMax = Math.ceil((Math.max(noise + 35, L.rssiDbm + 12, jam + 10)) / 10) * 10;
    const Y = (db: number) => specTop + specH - ((db - yMin) / (yMax - yMin)) * specH;
    const Xf = (hz: number) => left + ((hz + fs / 2) / fs) * pw;

    ctx.fillStyle = '#04070b';
    ctx.fillRect(0, 0, w, h);
    ctx.font = '10px "JetBrains Mono", monospace';

    // mřížka spektra
    ctx.strokeStyle = 'rgba(90,169,255,0.08)';
    ctx.fillStyle = '#6f8496';
    ctx.beginPath();
    for (let db = yMin; db <= yMax; db += 10) {
      ctx.moveTo(left, Y(db) + 0.5); ctx.lineTo(w - right, Y(db) + 0.5);
      ctx.fillText(`${db}`, 6, Y(db) + 3);
    }
    const spanK = fs / 1000;
    const tickK = spanK > 20000 ? 10000 : spanK > 2000 ? 1000 : spanK > 600 ? 200 : spanK > 200 ? 50 : spanK > 80 ? 20 : 10;
    for (let k = -Math.floor(spanK / 2 / tickK) * tickK; k <= spanK / 2; k += tickK) {
      ctx.moveTo(Xf(k * 1000) + 0.5, specTop); ctx.lineTo(Xf(k * 1000) + 0.5, specTop + specH);
      const lab = Math.abs(k) >= 1000 ? `${fmtNum(k / 1000, 0)} MHz` : `${k}`;
      ctx.fillText(lab, Xf(k * 1000) - 10, specTop + specH + 12);
    }
    ctx.stroke();
    ctx.fillText('dBm', 6, 12);
    ctx.fillText(`Δf [kHz] kolem ${fmtNum(p.fMHz, 3)} MHz · RBW ${fmtNum(fs / N / 1000, 2)} kHz`, w - right - 300, 12);

    // pásmo signálu a rušičky
    const bw = p.bwKHz * 1000;
    ctx.fillStyle = 'rgba(57,255,159,0.05)';
    ctx.fillRect(Xf(-bw / 2), specTop, Xf(bw / 2) - Xf(-bw / 2), specH);
    if (L.jammerRxDbm !== null) {
      const jb = Math.min(L.jammerBwHz, fs);
      ctx.fillStyle = 'rgba(255,90,209,0.08)';
      ctx.fillRect(Xf(-jb / 2), specTop, Xf(jb / 2) - Xf(-jb / 2), specH);
    }

    // peak hold
    ctx.strokeStyle = 'rgba(57,255,159,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x = left + (i / (N - 1)) * pw;
      const y = Math.max(specTop, Math.min(specTop + specH, Y(eng.peak[i])));
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
    // průměrované spektrum
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x = left + (i / (N - 1)) * pw;
      const y = Math.max(specTop, Math.min(specTop + specH, Y(eng.avg[i])));
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.strokeStyle = '#39ff9f';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.lineTo(w - right, specTop + specH);
    ctx.lineTo(left, specTop + specH);
    ctx.closePath();
    ctx.fillStyle = 'rgba(57,255,159,0.08)';
    ctx.fill();

    // referenční hladiny
    hline(ctx, left, w - right, Y(noise), '#5aa9ff', `šum ${fmtNum(noise, 1)} dBm`, [5, 4]);
    hline(ctx, left, w - right, Y(sens), '#ffb547', `citlivost ${fmtNum(sens, 1)} dBm`, [2, 3]);
    ctx.strokeStyle = '#39ff9f';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(Xf(-bw / 2), Y(L.rssiDbm)); ctx.lineTo(Xf(bw / 2), Y(L.rssiDbm)); ctx.stroke();
    ctx.fillStyle = '#39ff9f';
    ctx.fillText(`RSSI ${fmtNum(L.rssiDbm, 1)} dBm`, Math.min(Xf(bw / 2) + 4, w - right - 110), Y(L.rssiDbm) - 4);
    ctx.lineWidth = 1;

    // ---- vodopád
    const W = wf.current;
    W.ctx.drawImage(W.canvas, 0, 0, N, WF_ROWS - 1, 0, 1, N, WF_ROWS - 1);
    const lo = noise - 10, hi = noise + 35;
    const d = W.img.data;
    for (let i = 0; i < N; i++) {
      const v = Math.max(0, Math.min(255, ((eng.row[i] - lo) / (hi - lo)) * 255)) | 0;
      d[i * 4] = LUT[v * 3]; d[i * 4 + 1] = LUT[v * 3 + 1]; d[i * 4 + 2] = LUT[v * 3 + 2]; d[i * 4 + 3] = 255;
    }
    W.ctx.putImageData(W.img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(W.canvas, left, wfTop, pw, wfH);
    ctx.strokeStyle = '#1c2a38';
    ctx.strokeRect(left + 0.5, wfTop + 0.5, pw - 1, wfH - 1);
    // hranice kanálu
    ctx.strokeStyle = 'rgba(57,255,159,0.35)';
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(Xf(-bw / 2), wfTop); ctx.lineTo(Xf(-bw / 2), wfTop + wfH);
    ctx.moveTo(Xf(bw / 2), wfTop); ctx.lineTo(Xf(bw / 2), wfTop + wfH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#6f8496';
    ctx.fillText('čas ↓', 8, wfTop + 12);
    ctx.fillStyle = status.current.tx ? '#39ff9f' : L.lbtBusy ? '#ffb547' : '#6f8496';
    ctx.fillText(`● ${status.current.label}`, left + 6, wfTop - 8);
    ctx.fillStyle = '#6f8496';
    const slow = p.mod === 'lora' ? `vodopád zpomalen: 1 symbol SF${p.sf} = ${eng.rowsPerSymbol()} řádků` : 'vodopád zpomalen';
    ctx.fillText(slow, w - right - slow.length * 6.1, wfTop - 8);
  });

  return (
    <Card title="③ SDR spektrální analyzátor & vodopád (I/Q → okno → FFT 1024 → fftshift → dB)" right={
      <div className="text-[11px] font-mono flex gap-3">
        <span className="text-lab-noise">SNR {fmtNum(L.snrDb, 1)} dB</span>
        {L.jammerRxDbm !== null && <span className="text-lab-jam">RUŠIČKA {fmtNum(L.jammerRxDbm, 0)} dBm</span>}
      </div>
    }>
      <canvas ref={ref} className="w-full h-[440px] rounded" />
      <div className="text-[11px] text-lab-dim mt-2 leading-snug">
        Horní graf: průměrované spektrum normované na šířku kanálu (zeleně), peak-hold (tlumeně), hladina šumu (modře) a citlivosti (oranžově).
        Vodopád: {p.mod === 'lora' ? 'LoRa CSS – šikmé „chirpy“; čím vyšší SF, tím strmější a delší (2× na každý krok SF). Preambule = stejné up-chirpy, pak 2,25 down-chirpu, data = posunuté chirpy.' : p.mod === 'fsk' ? 'FSK – krátké úzké svislé záblesky na dvou tónech (±deviace).' : 'OFDM – široký plochý blok desítek subnosných.'}
      </div>
    </Card>
  );
}

function hline(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number, color: string, label: string, dash: number[]) {
  ctx.strokeStyle = color;
  ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(x0, y + 0.5); ctx.lineTo(x1, y + 0.5); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.fillText(label, x0 + 4, y - 3);
}
