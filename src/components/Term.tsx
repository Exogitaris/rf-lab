import type { ReactNode } from 'react';

/** Slovníček pojmů pro úplné začátečníky. */
export const GLOSSARY = {
  dbm: { t: 'dBm', d: 'Jednotka výkonu v logaritmické stupnici. 0 dBm = 1 mW, každých +10 dB = 10× víc. Přijímané signály bývají kolem −80 až −140 dBm (miliardtiny miliwattu).' },
  db: { t: 'dB (decibel)', d: 'Poměr dvou výkonů. +3 dB ≈ 2× víc, +10 dB = 10× víc, −20 dB = 100× méně. Díky dB stačí zisky a ztráty jen sčítat a odčítat.' },
  rssi: { t: 'RSSI', d: 'Síla přijatého signálu na anténě přijímače (v dBm). Čím blíž k nule, tím silnější.' },
  snr: { t: 'SNR – odstup signálu od šumu', d: 'O kolik dB je signál silnější než šum. Kladné = signál je nad šumem. LoRa umí dekódovat i záporné SNR (signál schovaný pod šumem).' },
  margin: { t: 'Rezerva (link margin)', d: 'Kolik dB ti zbývá nad hranicí, kdy přijímač ještě rozumí. Kladná rezerva = spojení funguje; 10 dB a víc = spolehlivě i při pohybu a fadingu.' },
  noise: { t: 'Šum', d: 'Náhodné rádiové „syčení“ – tepelný šum přijímače a rušení z okolí (elektronika, město). Signál se musí od šumu odlišit.' },
  sensitivity: { t: 'Citlivost přijímače', d: 'Nejslabší signál, který přijímač ještě dekóduje. Záleží na šířce pásma a modulaci.' },
  sf: { t: 'Spreading Factor (SF)', d: 'U LoRa „jak pomalu a pečlivě se mluví“. Vyšší SF = paket trvá déle, ale přijímač ho vyslechne i hluboko pod šumem → větší dosah. Každý krok SF zdvojnásobí dobu vysílání.' },
  bw: { t: 'Šířka pásma (BW)', d: 'Kolik frekvencí signál zabírá. Užší pásmo = méně šumu (lepší citlivost), ale pomalejší přenos.' },
  gain: { t: 'Zisk antény (dBi)', d: 'Anténa nevyrábí energii – jen ji soustředí do některých směrů. 7 dBi „palačinka“ posílá víc do horizontu, ale skoro nic nahoru a dolů.' },
  erp: { t: 'ERP / EIRP', d: 'Výkon, který reálně odchází z antény (výkon vysílače − kabel + zisk antény). Zákonné limity ČTÚ platí právě pro ERP.' },
  fspl: { t: 'Útlum volného prostoru (FSPL)', d: 'Signál se s rostoucí vzdáleností „ředí“ do stále větší plochy. Dvojnásobná vzdálenost = −6 dB. Vyšší frekvence ztrácí víc.' },
  fresnel: { t: 'Fresnelova zóna', d: 'Doutníkovitý prostor kolem přímé spojnice, kterým signál ve skutečnosti „teče“. Nestačí, že na sebe antény vidí – i zem nebo stromy v této zóně signál oslabí. Volných by mělo být aspoň 60 %.' },
  polarization: { t: 'Polarizace', d: 'Směr, ve kterém kmitá elektrické pole. Když jedna anténa stojí a druhá leží, ztratíš až 20 dB.' },
  duty: { t: 'Duty Cycle (střída)', d: 'Kolik procent času smí zařízení vysílat. 1 % = max. 36 s za hodinu. Hlídá, aby se o sdílené pásmo podělili všichni.' },
  toa: { t: 'Time on Air', d: 'Jak dlouho trvá odvysílat jeden paket.' },
  lbt: { t: 'LBT – Listen Before Talk', d: 'Zařízení nejdřív poslouchá, a když je kanál obsazený, počká. Šetří energii i ostatní uživatele.' },
  lora: { t: 'LoRa (CSS)', d: 'Modulace, která posílá data „chirpy“ – tóny plynule klouzající přes celé pásmo. Je pomalá, ale extrémně odolná vůči šumu.' },
  fsk: { t: 'FSK', d: 'Klasická modulace: jednička a nula jsou dva různé tóny. Rychlá a jednoduchá, ale potřebuje signál zřetelně nad šumem.' },
  spectrum: { t: 'Spektrum', d: 'Graf, který ukazuje, jak silné signály jsou na kterých frekvencích. Vlevo/vpravo = frekvence, nahoru = síla.' },
  waterfall: { t: 'Vodopád', d: 'Spektrum v čase: každý řádek je jeden okamžik, nové řádky přibývají nahoře. Barva = síla signálu.' },
  vor10: { t: 'VO-R/10', d: 'Všeobecné oprávnění ČTÚ: v těchto pásmech smí kdokoli vysílat bez licence, pokud dodrží limity výkonu a Duty Cycle.' },
} as const;

export type TermKey = keyof typeof GLOSSARY;

export function Term({ k, children }: { k: TermKey; children?: ReactNode }) {
  const g = GLOSSARY[k];
  return (
    <span className="relative group inline-flex items-center gap-0.5 cursor-help">
      <span className="border-b border-dotted border-lab-dim/70">{children ?? g.t}</span>
      <span className="text-[9px] text-lab-noise/80 leading-none">?</span>
      <span className="pointer-events-none absolute left-0 top-full z-50 mt-1 w-64 rounded-md border border-lab-line bg-[#0d1620] p-2 text-[11px] font-normal normal-case tracking-normal text-lab-text shadow-xl hidden group-hover:block">
        <span className="block font-semibold text-lab-sig mb-0.5">{g.t}</span>
        {g.d}
      </span>
    </span>
  );
}
