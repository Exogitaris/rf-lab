# RF·LAB – simulátor radiotechniky, šíření signálu a SDR

```
npm install
npm run dev      # vývojový server
npm run build    # tsc --noEmit + vite build
```

## Struktura
- `src/physics/rfMath.ts` – dBm↔mW, λ, FSPL, Fresnelova zóna, difrakce (ITU-R P.526), 2-paprskový odraz, antény, útlum prostředí
- `src/physics/lora.ts` – SNR limity SF7–SF12, citlivost, Time on Air (Semtech AN1200.13), FSK/OFDM ToA
- `src/physics/fft.ts` – radix-2 FFT, Hannovo okno, fftshift, výkon v dB
- `src/physics/regulations.ts` – pásma a limity VO-R/10 (169 / 433 / 863–870 MHz) a VO-R/12 (2,4 GHz)
- `src/physics/link.ts` – kompletní link budget, terénní profil, SNR, margin, Duty Cycle
- `src/physics/sdr.ts` – syntéza I/Q (LoRa chirpy, FSK, OFDM, šum, rušička) → FFT → spektrum + vodopád
- `src/physics/explain.ts` – pravidla pro panel „Co se právě děje“
- `src/physics/devices.ts` – zařízení v okolí (rušička, cizí LoRa uzel, telemetrie, rušivá elektronika); ve 3D světě je lze přidávat, mazat a přetahovat myší
- `src/physics/world.ts` – výšková mapa 3D terénu, mapa pokrytí (síla signálu v každém bodě), šíření od zařízení v okolí k přijímači (jejich rušení v kanálu zvedá šum spoje)
- `src/three/WorldScene.ts` – three.js scéna (terén, les/zástavba, antény a jejich 3D diagramy, Fresnelova zóna, pakety); načítá se líně až při otevření 3D pohledu
- `src/components/*` – UI (režim Začátečník/Pokročilý, záložky, slovníček pojmů v `Term.tsx`); canvasy běží ve vlastní smyčce `requestAnimationFrame` a čtou stav z refu

Modely jsou zjednodušené pro výuku; limity ČTÚ jsou orientační.
