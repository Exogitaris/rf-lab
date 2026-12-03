/**
 * Pravidlový „komentátor“ – vysvětluje aktuální kombinaci nastavení lidskou řečí.
 */
import type { SimParams } from '../state/params';
import type { LinkResult } from './link';
import { ANTENNAS, ENVIRONMENTS, elevationPatternDb, environmentLossDb, fmtLength, fmtNum, fmtPowerMw, fsplDb, sumDbm } from './rfMath';
import { LORA_SNR_LIMIT, FSK_SNR_REQ } from './lora';

export type Level = 'ok' | 'info' | 'warn' | 'bad';
export interface Note { level: Level; title: string; text: string }

const f1 = (v: number) => fmtNum(v, 1);

export function explain(p: SimParams, L: LinkResult, rangeKm: number): Note[] {
  const out: Note[] = [];

  // --- celkový stav
  if (L.lbtBusy) {
    out.push({ level: 'warn', title: 'LBT drží vysílač zpátky',
      text: `Energie v kanálu (${f1(L.interfInBandDbm !== null ? sumDbm(L.ambientDbm, L.interfInBandDbm) : L.ambientDbm)} dBm) je nad prahem LBT −90 dBm. Slušné zařízení nevysílá a čeká – nic neplýtvá, ale ani nic nedoručí, dokud rušení neustane.` });
  } else if (L.belowNoiseDecoded) {
    out.push({ level: 'ok', title: 'DEKÓDOVÁNO POD ŠUMEM',
      text: `Přijatý signál ${f1(L.rssiDbm)} dBm je ${f1(-L.snrDb)} dB POD hladinou šumu, přesto ho LoRa SF${p.sf} dekóduje (limit ${f1(L.reqSnrDb)} dB SNR). Korelace chirpu „sesbírá“ energii celého symbolu – zisk zpracování ${f1(-L.reqSnrDb + 10)} dB oproti FSK, které by tu potřebovalo SNR ≥ +${FSK_SNR_REQ} dB a selhalo by.` });
  } else if (L.marginDb >= 3) {
    out.push({ level: 'ok', title: 'Spojení funguje',
      text: `RSSI ${f1(L.rssiDbm)} dBm, SNR ${f1(L.snrDb)} dB, rezerva ${f1(L.marginDb)} dB. Při současném nastavení (bez překážky) odhadovaný dosah ≈ ${rangeKm >= 200 ? '> 200' : f1(rangeKm)} km.` });
  } else if (L.marginDb >= -1) {
    out.push({ level: 'warn', title: 'Na hraně',
      text: `Rezerva jen ${f1(L.marginDb)} dB – fading (pohyb, listí ve větru) způsobí, že část paketů (~${Math.round((1 - L.successProb) * 100)} %) se ztratí.` });
  } else {
    out.push({ level: 'bad', title: 'Paket se nedoručí',
      text: `Chybí ${f1(-L.marginDb)} dB. SNR ${f1(L.snrDb)} dB je pod limitem ${f1(L.reqSnrDb)} dB. Dosah při tomto nastavení ≈ ${f1(rangeKm)} km.` });
  }

  // --- modulace
  if (p.mod === 'fsk' && L.snrDb < FSK_SNR_REQ && L.snrDb > LORA_SNR_LIMIT[12]) {
    out.push({ level: 'info', title: 'LoRa by to tady zvládla',
      text: `FSK potřebuje SNR ≈ +${FSK_SNR_REQ} dB, máš ${f1(L.snrDb)} dB. LoRa SF12 dekóduje až do −20 dB – rozdíl ${FSK_SNR_REQ + 20} dB odpovídá zhruba 3× větší vzdálenosti ve volném prostoru (cenou je až 100× delší vysílání).` });
  }
  if (p.mod === 'lora' && p.sf >= 11 && L.marginDb > 12) {
    out.push({ level: 'info', title: 'Zbytečně vysoký SF',
      text: `Rezerva ${f1(L.marginDb)} dB je velká – nižší SF zkrátí Time on Air (${f1(L.toa.toaS * 1000)} ms) a šetří baterii i Duty Cycle.` });
  }

  // --- antény
  const txA = ANTENNAS[p.txAnt];
  const elRad = (L.elevTxDeg * Math.PI) / 180;
  const elLoss = -elevationPatternDb(txA, elRad);
  if (p.txAnt === 'collinear' && elLoss > 2) {
    out.push({ level: 'warn', title: '„Palačinka“ míří vedle',
      text: `Protistanice je pod úhlem ${f1(Math.abs(L.elevTxDeg))}° od horizontu. Úzký elevační lalok 7dBi antény tam ztrácí ${f1(elLoss)} dB – efektivní zisk jen ${f1(L.gTxDbi)} dBi. Krátký prut (2 dBi, tlustý donut) by tu byl lepší.` });
  }
  if (ANTENNAS[p.txAnt].directional && p.txAimDeg > 20) {
    out.push({ level: 'warn', title: 'Yagi není namířená',
      text: `Odchylka ${p.txAimDeg}° od směru na protistanici – z 10 dBi zbývá ${f1(L.gTxDbi)} dBi. Směrová anténa je skvělá jen tehdy, když víš, kam mířit.` });
  }
  if (p.txAnt === 'pcb' || p.rxAnt === 'pcb') {
    out.push({ level: 'info', title: 'PCB anténa',
      text: `Interní anténa má −2 dBi a vysoké PSV (další ~1,5 dB se odrazí). Proti 2dBi prutu ztrácíš ~5,5 dB = ~47 % dosahu.` });
  }
  if (L.polLoss > 1) {
    out.push({ level: L.polLoss > 6 ? 'bad' : 'warn', title: 'Polarizace',
      text: `Antény jsou vůči sobě pootočené o ${p.polDeg}° → ztráta ${f1(L.polLoss)} dB (20·log|cos θ|). Ležící tracker na psu/batohu umí „sníst“ celou rezervu.` });
  }
  if (p.cableDb >= 2) {
    out.push({ level: 'warn', title: 'Ztráty v kabelu',
      text: `${f1(p.cableDb)} dB v kabelu znamená, že do antény dojde jen ${Math.round(100 * Math.pow(10, -p.cableDb / 10))} % výkonu.` });
  }

  // --- terén
  if (L.maxObstructionPct > 40) {
    const what = p.obstacleOn && Math.abs(L.maxObstructionAtKm - p.obstaclePos * p.distKm) < 0.15 * p.distKm
      ? (p.obstacleType === 'hill' ? 'kopec' : 'vzrostlý les') : 'zem / zakřivení Země';
    out.push({ level: L.maxObstructionPct > 100 ? 'bad' : 'warn', title: 'Fresnelova zóna zastíněna',
      text: `${what[0].toUpperCase() + what.slice(1)} zasahuje ${Math.round(L.maxObstructionPct)} % do 1. Fresnelovy zóny (${f1(L.maxObstructionAtKm)} km od TX). Nad 40 % už je to znát: difrakce/odraz ${f1(L.obstacleLoss + L.groundLoss)} dB. Zvedni anténu – i pár metrů nad terén pomáhá víc než výkon.` });
  }
  if (L.groundLoss > 6 && Math.max(p.hTx, p.hRx) < 5) {
    out.push({ level: 'info', title: 'Antény nízko u země',
      text: `S anténami ve výšce ${p.hTx} m / ${p.hRx} m se za bodem zlomu odraz od země odečítá od přímé vlny (2-paprskový model) – ztráta navíc ${f1(L.groundLoss)} dB, signál pak klesá 40 dB/dekádu místo 20.` });
  }

  // --- prostředí
  if (p.env !== 'free' && L.envLoss > 3) {
    const at169 = environmentLossDb(p.env, 169.45, p.distKm, p.hTx, p.hRx);
    const at2400 = environmentLossDb(p.env, 2412, p.distKm, p.hTx, p.hRx);
    out.push({ level: 'info', title: ENVIRONMENTS[p.env].name,
      text: `Prostředí ubírá ${f1(L.envLoss)} dB na ${f1(p.fMHz)} MHz. Pro srovnání na 169 MHz by to bylo ${f1(at169)} dB, na 2,4 GHz ${f1(at2400)} dB – delší vlna (${fmtLength(L.lambdaM)}) se listím a kmeny „protáhne“ snáz.` });
  }

  // --- rušení
  if (L.interfInBandDbm !== null) {
    const rise = L.noiseDbm - sumDbm(L.thermalDbm, L.ambientDbm);
    const worst = [...L.devices].filter((d) => d.inBandFrac > 0).sort((a, b) => b.inBandDbm - a.inBandDbm)[0];
    if (!p.lbt && rise > 3 && worst) {
      out.push({ level: 'bad', title: `${worst.name} zvedá šum`,
        text: `Šum v kanálu vzrostl o ${f1(rise)} dB na ${f1(L.noiseDbm)} dBm. Zařízení bez LBT vysílá dál, ale jeho pakety zanikají v rušení – plýtvá energií i Duty Cycle. Ve 3D světě můžeš zdroj odtáhnout dál, schovat za kopec nebo na něj otočit „záda“ směrové antény.` });
    }
  }

  // --- regulace
  if (!L.reg.ok) {
    out.push({ level: 'bad', title: 'Nesplňuje VO-R/10', text: L.reg.violations.join(' ') });
  }
  if (L.reg.band?.id === '869.4') {
    const d433 = 10 * Math.log10(500 / 10);
    const fsplDiff = fsplDb(1, 869.5) - fsplDb(1, 433.92);
    out.push({ level: 'info', title: 'Proč 869,5 MHz poráží 433 MHz',
      text: `Podpásmo 869,4–869,65 MHz povoluje 500 mW ERP a 10 % střídu. Proti 433 MHz (10 mW) je to +${f1(d433)} dB výkonu, zatímco vyšší frekvence stojí na FSPL jen ${f1(fsplDiff)} dB. Čistý zisk ≈ ${f1(d433 - fsplDiff)} dB.` });
  } else if (L.reg.band && (L.reg.band.id === '868' || L.reg.band.id === '433') && L.erpMw > L.reg.maxErpMw) {
    out.push({ level: 'info', title: 'Tip',
      text: `Potřebuješ víc výkonu? Podpásmo 869,4–869,65 MHz povoluje až 500 mW ERP (aktuálně máš ${fmtPowerMw(L.erpMw)}).` });
  }

  // --- provoz
  if (L.reg.band && L.reg.band.maxDutyPct < 100) {
    out.push({ level: 'info', title: 'Time on Air',
      text: `Paket ${p.payloadB} B trvá ${L.toa.toaS < 0.1 ? f1(L.toa.toaS * 1000) + ' ms' : fmtNum(L.toa.toaS, 2) + ' s'}; při limitu ${fmtNum(L.reg.band.maxDutyPct, L.reg.band.maxDutyPct < 1 ? 1 : 0)} % musí vysílač poté mlčet aspoň ${L.silenceAfterS < 10 ? fmtNum(L.silenceAfterS, 2) : f1(L.silenceAfterS)} s. Za hodinu smí vysílat max. ${f1(L.reg.allowedTxPerHourS)} s.` });
  }
  return out;
}
