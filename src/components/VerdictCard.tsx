import type { ReactNode } from 'react';
import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { fmtNum } from '../physics/rfMath';
import { Term } from './Term';

/** Největší „odstranitelná“ ztráta a rada, co s ní. */
function biggestProblem(p: SimParams, L: LinkResult): { text: string; tip: string } | null {
  const items: { db: number; text: string; tip: string }[] = [
    { db: L.envLoss, text: `prostředí (${p.env === 'urban' ? 'budovy' : 'stromy'}) ubírá ${fmtNum(L.envLoss, 0)} dB`, tip: p.fMHz > 300 ? 'Zkus nižší frekvenci (169 MHz) nebo zvedni antény nad koruny/střechy.' : 'Zvedni antény nad koruny stromů nebo střechy.' },
    p.obstacleOn && L.obstacleLoss > 0
      ? { db: L.groundLoss + L.obstacleLoss, text: `${p.obstacleType === 'hill' ? 'kopec' : 'vzrostlý les'} stíní Fresnelovu zónu (−${fmtNum(L.groundLoss + L.obstacleLoss, 0)} dB)`, tip: 'Zvedni antény nad překážku nebo ji obejdi (přesuň vysílač).' }
      : { db: L.groundLoss, text: `antény jsou nízko u země (−${fmtNum(L.groundLoss, 0)} dB)`, tip: 'Zvedni anténu – i pár metrů výšky pomůže víc než dvojnásobný výkon.' },
    { db: L.polLoss, text: `antény jsou vůči sobě natočené (−${fmtNum(L.polLoss, 0)} dB)`, tip: 'Postav obě antény stejně – ideálně svisle.' },
    { db: L.gTxNominal - L.gTxDbi + (p.rxAnt === 'yagi' ? 10 - L.gRxDbi : 0), text: 'anténa nemíří správným směrem', tip: 'Natoč směrovou anténu na protistanici nebo použij všesměrový prut.' },
    { db: L.cableLoss, text: `ztráty v kabelu ${fmtNum(L.cableLoss, 1)} dB`, tip: 'Kratší a kvalitnější kabel.' },
  ];
  const best = items.filter((i) => i.db > 3).sort((a, b) => b.db - a.db)[0];
  return best ? { text: best.text, tip: best.tip } : null;
}

export function VerdictCard({ p, L, range }: { p: SimParams; L: LinkResult; range: number }) {
  const bars = L.lbtBusy ? 0 : Math.max(0, Math.min(5, Math.ceil((L.marginDb + 2) / 4)));
  let tone: 'ok' | 'warn' | 'bad', icon: string, title: string, sentence: string;
  if (L.lbtBusy) {
    tone = 'warn'; icon = '⏸'; title = 'Vysílač čeká';
    sentence = 'Kanál je obsazený rušením a zapnuté LBT nedovolí vysílat. Vypni rušičku nebo LBT.';
  } else if (L.marginDb >= 3) {
    tone = 'ok'; icon = '✓'; title = L.belowNoiseDecoded ? 'Signál dorazí – i když je pod šumem!' : 'Signál dorazí';
    sentence = L.belowNoiseDecoded
      ? `Signál je ${fmtNum(-L.snrDb, 0)} dB slabší než šum, ale LoRa ho i tak „vyslechne“. FSK by tady neuspělo.`
      : `Máš rezervu ${fmtNum(L.marginDb, 0)} dB. S tímto nastavením by spojení vydrželo zhruba do ${range >= 200 ? '200+' : fmtNum(range, 1)} km.`;
  } else if (L.marginDb >= -1) {
    tone = 'warn'; icon = '≈'; title = 'Na hraně';
    sentence = `Část paketů dorazí, část ne (asi ${Math.round(L.successProb * 100)} %). Stačí málo a spojení vypadne.`;
  } else {
    tone = 'bad'; icon = '✗'; title = 'Signál nedorazí';
    sentence = `Chybí ${fmtNum(-L.marginDb, 0)} dB. Dosah při tomto nastavení je asi ${fmtNum(range, 1)} km, protistanice je na ${fmtNum(p.distKm, 1)} km.`;
  }
  const prob = biggestProblem(p, L);
  const c = { ok: 'text-lab-sig border-lab-sig/50 bg-lab-sig/5', warn: 'text-lab-warn border-lab-warn/50 bg-lab-warn/5', bad: 'text-lab-bad border-lab-bad/50 bg-lab-bad/5' }[tone];
  const barCol = { ok: 'bg-lab-sig', warn: 'bg-lab-warn', bad: 'bg-lab-bad' }[tone];

  return (
    <div className={`panel border ${c} p-4 flex flex-wrap gap-5 items-center`}>
      <div className="flex items-center gap-4 min-w-[260px] flex-1">
        <div className={`w-14 h-14 rounded-full border-2 flex items-center justify-center text-3xl font-bold ${c}`}>{icon}</div>
        <div>
          <div className="text-xl font-semibold">{title}</div>
          <div className="text-[13px] text-lab-text/90 max-w-xl leading-snug">{sentence}</div>
          {prob && tone !== 'ok' && (
            <div className="text-[12px] text-lab-dim mt-1">Největší problém: <span className="text-lab-warn">{prob.text}</span>. 💡 {prob.tip}</div>
          )}
          {!L.reg.ok && <div className="text-[12px] text-lab-bad mt-1">⚠ Takto by vysílání v ČR nebylo legální – viz záložka „Pravidla ČTÚ“.</div>}
        </div>
      </div>
      <div className="flex items-end gap-1 h-12" title="Síla spojení">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className={`w-3 rounded-sm ${i <= bars ? barCol : 'bg-lab-line'}`} style={{ height: `${i * 20}%` }} />
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
        <Big label={<Term k="rssi">Síla signálu</Term>} value={`${fmtNum(L.rssiDbm, 0)} dBm`} />
        <Big label={<Term k="snr">Odstup od šumu</Term>} value={`${L.snrDb >= 0 ? '+' : ''}${fmtNum(L.snrDb, 0)} dB`} />
        <Big label={<Term k="margin">Rezerva</Term>} value={`${L.marginDb >= 0 ? '+' : ''}${fmtNum(L.marginDb, 0)} dB`} />
        <Big label="Odhad dosahu" value={range >= 200 ? '200+ km' : `${fmtNum(range, 1)} km`} />
      </div>
    </div>
  );
}

function Big({ label, value }: { label: ReactNode; value: string }) {
  return (
    <div>
      <div className="text-lab-dim">{label}</div>
      <div className="font-mono text-lg text-lab-text">{value}</div>
    </div>
  );
}
