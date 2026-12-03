/**
 * Imperativní three.js scéna: terén s mapou pokrytí, vegetace/zástavba, stožáry TX/RX,
 * 3D vyzařovací diagramy, elipsoid 1. Fresnelovy zóny, paprsek signálu, pakety a okolní vysílače.
 * React jen volá update(state); vykreslování běží ve vlastní smyčce requestAnimationFrame.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { SimParams } from '../state/params';
import type { LinkResult } from '../physics/link';
import { ANTENNAS, ENVIRONMENTS, azimuthPatternDb, elevationPatternDb, fmtNum, fresnelRadiusM, type AntennaDef } from '../physics/rfMath';
import { groundM, obstacle3dM, signalAt, type Coverage, type Emitter } from '../physics/world';

export interface SceneState {
  p: SimParams;
  L: LinkResult;
  coverage: Coverage;
  emitters: Emitter[];
  showCoverage: boolean;
  showPatterns: boolean;
  showFresnel: boolean;
  selectedId: string | null;
}

export interface SceneCallbacks {
  /** klik na zařízení (null = klik do prázdna) */
  onSelect?: (id: string | null) => void;
  /** přetažení zařízení – poloha relativně k délce trasy */
  onMove?: (id: string, u: number, v: number) => void;
}

const V = 0.25; // jednotek na metr výšky (svislé převýšení)
const WORLD = 110; // šířka světa v jednotkách

/** Barva podle rezervy signálu (dB). */
export function marginColor(m: number, out = new THREE.Color()): THREE.Color {
  if (m >= 40) return out.setRGB(0.55, 1, 0.85);
  if (m >= 10) { const t = (m - 10) / 30; return out.setRGB(0.12 + 0.43 * t, 0.5 + 0.5 * t, 0.3 + 0.55 * t); }
  if (m >= 0) { const t = m / 10; return out.setRGB(1 - 0.88 * t, 0.85 - 0.35 * t, 0.25 + 0.05 * t); }
  if (m >= -12) { const t = (m + 12) / 12; return out.setRGB(0.9 + 0.1 * t, 0.2 + 0.65 * t, 0.25 * t); }
  const t = Math.max(0, (m + 30) / 18);
  return out.setRGB(0.18 + 0.72 * t, 0.12 + 0.08 * t, 0.16);
}

function rand(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function disposeTree(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    if (o instanceof CSS2DObject) o.element.remove();
  });
}

function label(text: string, cls = ''): CSS2DObject {
  const el = document.createElement('div');
  el.className = `lbl3d ${cls}`;
  el.innerHTML = text;
  return new CSS2DObject(el);
}

interface Packet { mesh: THREE.Mesh; born: number; dieAt: number; color: THREE.Color }

export class WorldScene {
  private renderer: THREE.WebGLRenderer;
  private labels: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raf = 0;
  private ro: ResizeObserver;
  private clock = new THREE.Clock();

  private terrain: THREE.Mesh | null = null;
  private veg = new THREE.Group();
  private vegKey = '';
  private dyn = new THREE.Group(); // vše, co se přestaví při každé změně
  private packets: Packet[] = [];
  // pakety podle nastaveného intervalu vysílání (simulovaný čas lze zrychlit)
  private timeScale = 1;
  private prevT = 0;
  private simT = 0;
  private nextSpawn = 0.3; // první zprávu pošleme hned po otevření
  private lastSpawnSim = -1e9;
  private countdownEl: HTMLElement | null = null;
  private countdownText = '';
  private jamRings: THREE.Mesh[] = [];
  private state: SceneState | null = null;
  private S = 1; // jednotek na km
  private losA = new THREE.Vector3();
  private losB = new THREE.Vector3();
  // přetahování zařízení
  private pickables: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private dragId: string | null = null;
  private downAt: { x: number; y: number; id: string | null } | null = null;
  private pendingMove: { id: string; u: number; v: number } | null = null;
  private selRing: THREE.Mesh | null = null;

  constructor(private container: HTMLElement, private cb: SceneCallbacks = {}) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x05080c);
    container.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.domElement.style.position = 'absolute';
    this.labels.domElement.style.inset = '0';
    this.labels.domElement.style.pointerEvents = 'none';
    container.appendChild(this.labels.domElement);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2000);
    this.camera.position.set(-48, 52, 74);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 4, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 15;
    this.controls.maxDistance = 260;

    this.scene.fog = new THREE.Fog(0x05080c, 140, 320);
    this.scene.add(new THREE.HemisphereLight(0x9fc8ff, 0x1a140c, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-40, 80, 30);
    this.scene.add(sun);
    const grid = new THREE.GridHelper(WORLD * 2.2, 44, 0x13202c, 0x0c151e);
    grid.position.y = -0.6;
    this.scene.add(grid);
    this.scene.add(this.veg);
    this.scene.add(this.dyn);

    // capture fáze: náš handler běží dřív než OrbitControls, takže stihneme vypnout otáčení kamery
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown, { capture: true });
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    this.loop();
  }

  /** Zrychlení simulovaného času (1 = skutečný čas). */
  setTimeScale(k: number) {
    this.timeScale = Math.max(0.1, k);
  }

  resetCamera() {
    this.camera.position.set(-48, 52, 74);
    this.controls.target.set(0, 4, 0);
  }

  private resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ myš: výběr a přetahování
  private setNdc(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
  }

  private pickDevice(e: PointerEvent): string | null {
    this.setNdc(e);
    const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
    return hit ? (hit.object.userData.devId as string) : null;
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const id = this.pickDevice(e);
    this.downAt = { x: e.clientX, y: e.clientY, id };
    if (id) {
      this.dragId = id;
      this.controls.enabled = false;
      this.renderer.domElement.setPointerCapture(e.pointerId);
      this.renderer.domElement.style.cursor = 'grabbing';
      this.cb.onSelect?.(id);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragId) {
      if (e.buttons === 0) this.renderer.domElement.style.cursor = this.pickDevice(e) ? 'grab' : '';
      return;
    }
    if (!this.terrain || !this.state) return;
    this.setNdc(e);
    const hit = this.raycaster.intersectObject(this.terrain, false)[0];
    if (!hit) return;
    const D = this.state.p.distKm;
    const ext = this.state.coverage.ext;
    let x = hit.point.x / this.S + D / 2;
    let z = hit.point.z / this.S;
    x = Math.min(ext.x1, Math.max(ext.x0, x));
    z = Math.min(ext.z1, Math.max(ext.z0, z));
    // nepustíme zařízení přímo do stožáru přijímače
    const dr = Math.hypot(x - D, z), minD = 0.03 * D;
    if (dr < minD) { const k = minD / Math.max(dr, 1e-6); x = D + (x - D) * k; z = z * k; }
    this.pendingMove = { id: this.dragId, u: x / D, v: z / D };
  };

  private onUp = (e: PointerEvent) => {
    if (this.dragId) {
      if (this.renderer.domElement.hasPointerCapture(e.pointerId)) this.renderer.domElement.releasePointerCapture(e.pointerId);
      this.flushMove();
    } else if (this.downAt && !this.downAt.id && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) < 4) {
      this.cb.onSelect?.(null); // klik do prázdna (ne otočení kamery) zruší výběr
    }
    this.dragId = null;
    this.downAt = null;
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';
  };

  private flushMove() {
    if (!this.pendingMove) return;
    const m = this.pendingMove;
    this.pendingMove = null;
    this.cb.onMove?.(m.id, m.u, m.v);
  }

  /** km/m → světové souřadnice (střed trasy v počátku). */
  private W(xKm: number, hM: number, zKm: number, out = new THREE.Vector3()) {
    const D = this.state!.p.distKm;
    return out.set((xKm - D / 2) * this.S, hM * V, zKm * this.S);
  }

  update(st: SceneState) {
    this.state = st;
    const { p } = st;
    if (this.nextSpawn - this.simT > p.intervalS) this.nextSpawn = this.simT + p.intervalS;
    this.S = (WORLD * 0.55) / p.distKm; // trasa TX–RX má vždy ~60 jednotek
    this.buildTerrain();
    const vk = `${p.env}|${p.distKm}|${p.obstacleOn}|${p.obstacleType}|${p.obstaclePos}|${p.obstacleH}`;
    if (vk !== this.vegKey) { this.vegKey = vk; this.buildVegetation(); }
    disposeTree(this.dyn);
    this.dyn.clear();
    this.jamRings = [];
    this.pickables = [];
    this.selRing = null;
    this.buildStations();
    this.buildBeam();
    if (st.showFresnel) this.buildFresnel();
    this.buildEmitters();
    this.buildObstacleLabel();
  }

  // ------------------------------------------------------------ terén
  private buildTerrain() {
    const { coverage: c, showCoverage, L } = this.state!;
    const sens = L.sensitivityDbm;
    const n = c.n;
    const pos = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const tmp = new THREE.Color();
    const v = new THREE.Vector3();
    for (let j = 0; j < n; j++) {
      const z = c.ext.z0 + ((c.ext.z1 - c.ext.z0) * j) / (n - 1);
      for (let i = 0; i < n; i++) {
        const x = c.ext.x0 + ((c.ext.x1 - c.ext.x0) * i) / (n - 1);
        const k = j * n + i;
        const h = c.heights[k];
        this.W(x, h, z, v);
        pos.set([v.x, v.y, v.z], k * 3);
        if (showCoverage) marginColor(c.rssi[k] - sens, tmp);
        else tmp.setRGB(0.16 + h * 0.006, 0.24 + h * 0.004, 0.12);
        col.set([tmp.r, tmp.g, tmp.b], k * 3);
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1;
      idx.push(a, cc, b, b, cc, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    if (this.terrain) {
      this.terrain.geometry.dispose();
      this.terrain.geometry = g;
    } else {
      this.terrain = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: false }));
      this.scene.add(this.terrain);
      const wire = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x39ff9f, wireframe: true, transparent: true, opacity: 0.035 }));
      wire.name = 'wire';
      this.terrain.add(wire);
    }
    const wire = this.terrain.getObjectByName('wire') as THREE.Mesh | undefined;
    if (wire) wire.geometry = g;
  }

  // ------------------------------------------------------------ les / zástavba
  private buildVegetation() {
    disposeTree(this.veg);
    this.veg.clear();
    const { p, coverage: c } = this.state!;
    const env = ENVIRONMENTS[p.env];
    const r = rand(1234);
    const D = p.distKm;
    const place = (count: number, make: (x: number, z: number, i: number) => void) => {
      for (let i = 0; i < count; i++) {
        const x = c.ext.x0 + (c.ext.x1 - c.ext.x0) * r();
        const z = c.ext.z0 + (c.ext.z1 - c.ext.z0) * r();
        if (Math.hypot(x, z) < 0.1 * D || Math.hypot(x - D, z) < 0.1 * D) continue;
        if (x > 0 && x < D && Math.abs(z) < 0.05 * D) continue; // volný průhled na paprsek
        make(x, z, i);
      }
    };
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    if (p.env === 'winterForest' || p.env === 'summerForest') {
      const geo = new THREE.ConeGeometry(0.7, 1, 6);
      geo.translate(0, 0.5, 0);
      const mat = new THREE.MeshStandardMaterial({ color: p.env === "summerForest" ? 0x2b7a3c : 0x7a8466, roughness: 1, transparent: true, opacity: 0.85 });
      const N = 340;
      const inst = new THREE.InstancedMesh(geo, mat, N);
      let k = 0;
      place(N, (x, z) => {
        const h = env.canopyM * (0.65 + 0.5 * r());
        this.W(x, groundM(p, x, z), z, v);
        s.set(1, h * V, 1);
        m4.compose(v, q, s);
        inst.setMatrixAt(k++, m4);
      });
      inst.count = k;
      this.veg.add(inst);
    } else if (p.env === 'urban') {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      geo.translate(0, 0.5, 0);
      const mat = new THREE.MeshStandardMaterial({ color: 0x5a6070, roughness: 0.8 });
      const N = 320;
      const inst = new THREE.InstancedMesh(geo, mat, N);
      let k = 0;
      place(N, (x, z) => {
        const h = 6 + 24 * r() * r();
        this.W(x, groundM(p, x, z), z, v);
        s.set(1 + 1.5 * r(), h * V, 1 + 1.5 * r());
        m4.compose(v, q, s);
        inst.setMatrixAt(k++, m4);
      });
      inst.count = k;
      this.veg.add(inst);
    }
    // blok vzrostlého lesa jako překážka
    if (p.obstacleOn && p.obstacleType === 'trees') {
      const geo = new THREE.ConeGeometry(0.9, 1, 6);
      geo.translate(0, 0.5, 0);
      const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x2a8a3e, roughness: 1 }), 400);
      let k = 0;
      for (let i = 0; i < 400; i++) {
        const x = p.obstaclePos * D + (r() - 0.5) * 0.22 * D;
        const z = (r() - 0.5) * 0.6 * D;
        const h = obstacle3dM(p, x, z);
        if (h < 1) continue;
        this.W(x, groundM(p, x, z), z, v);
        s.set(1, h * V * (0.85 + 0.2 * r()), 1);
        m4.compose(v, q, s);
        inst.setMatrixAt(k++, m4);
      }
      inst.count = k;
      this.veg.add(inst);
    }
  }

  // ------------------------------------------------------------ stožáry a diagramy
  private patternMesh(ant: AntennaDef, radius: number, color: number): THREE.Group {
    const nEl = 36, nAz = 72;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= nEl; i++) {
      const el = -Math.PI / 2 + (Math.PI * i) / nEl;
      for (let j = 0; j <= nAz; j++) {
        const az = (2 * Math.PI * j) / nAz;
        const g = ant.gainDbi - ant.mismatchDb + elevationPatternDb(ant, el) + azimuthPatternDb(ant, az);
        const r = Math.max(0.02, (g + 25) / 37) * radius;
        pos.push(r * Math.cos(el) * Math.cos(az), r * Math.sin(el), r * Math.cos(el) * Math.sin(az));
      }
    }
    for (let i = 0; i < nEl; i++) for (let j = 0; j < nAz; j++) {
      const a = i * (nAz + 1) + j, b = a + 1, c = a + nAz + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })));
    grp.add(new THREE.Mesh(g.clone(), new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.45 })));
    return grp;
  }

  private buildStations() {
    const { p, L, showPatterns } = this.state!;
    const D = p.distKm;
    const tx = this.W(0, p.hTx, 0, this.losA);
    const rxGround = groundM(p, D, 0);
    const rx = this.W(D, rxGround + p.hRx, 0, this.losB);
    const mast = (top: THREE.Vector3, baseY: number, color: number) => {
      const h = Math.max(0.1, top.y - baseY);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, h, 8), new THREE.MeshStandardMaterial({ color: 0x8091a3 }));
      m.position.set(top.x, baseY + h / 2, top.z);
      this.dyn.add(m);
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.7, 16, 12), new THREE.MeshBasicMaterial({ color }));
      s.position.copy(top);
      this.dyn.add(s);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(1.3, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false }));
      halo.position.copy(top);
      this.dyn.add(halo);
      // svislý „maják“, aby byla stanice vidět i mezi stromy
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55 }));
      beacon.position.set(top.x, top.y + 3, top.z);
      this.dyn.add(beacon);
    };
    mast(tx, 0, 0x39ff9f);
    mast(rx, rxGround * V, 0x5aa9ff);

    const lt = label(`<b>TX</b> vysílač<br><span>${p.txDbm} dBm · ${ANTENNAS[p.txAnt].short}</span>`, 'tx');
    lt.position.copy(tx).add(new THREE.Vector3(0, 7, 0));
    this.dyn.add(lt);
    const cd = label('', 'info countdown');
    cd.position.copy(tx).add(new THREE.Vector3(0, 11.5, 0));
    this.countdownEl = cd.element as HTMLElement;
    this.countdownText = '';
    this.dyn.add(cd);
    const lr = label(`<b>RX</b> přijímač<br><span>${fmtNum(L.rssiDbm, 1)} dBm · ${ANTENNAS[p.rxAnt].short}</span>`, 'rx');
    lr.position.copy(rx).add(new THREE.Vector3(0, 7, 0));
    this.dyn.add(lr);

    if (showPatterns) {
      const pt = this.patternMesh(ANTENNAS[p.txAnt], 7, 0x39ff9f);
      pt.position.copy(tx);
      pt.rotation.y = -(p.txAimDeg * Math.PI) / 180;
      this.dyn.add(pt);
      const pr = this.patternMesh(ANTENNAS[p.rxAnt], 7, 0x5aa9ff);
      pr.position.copy(rx);
      pr.rotation.y = Math.PI + (p.rxAimDeg * Math.PI) / 180;
      this.dyn.add(pr);
    }
  }

  // ------------------------------------------------------------ paprsek signálu
  private buildBeam() {
    const { p, L } = this.state!;
    const D = p.distKm;
    const N = 60;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= N; i++) pts.push(this.losA.clone().lerp(this.losB, i / N));
    const curve = new THREE.CatmullRomCurve3(pts);
    const radial = 8;
    const geo = new THREE.TubeGeometry(curve, N, 0.22, radial, false);
    const count = geo.attributes.position.count;
    const col = new Float32Array(count * 3);
    const c = new THREE.Color();
    const sens = L.sensitivityDbm;
    const ringCol: THREE.Color[] = [];
    for (let i = 0; i <= N; i++) {
      const u = Math.max(0.02, i / N);
      const m = i === N ? L.marginDb : signalAt(p, sens, u * D, 0).marginDb;
      ringCol.push(marginColor(m, new THREE.Color()));
    }
    for (let v = 0; v < count; v++) {
      const ring = Math.min(N, Math.floor(v / (radial + 1)));
      c.copy(ringCol[ring]);
      col.set([c.r, c.g, c.b], v * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.dyn.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 })));
  }

  private buildFresnel() {
    const { p, L } = this.state!;
    const a = this.losA, b = this.losB;
    const len = a.distanceTo(b);
    const r1 = fresnelRadiusM(p.distKm / 2, p.distKm / 2, p.fMHz) * V;
    const obs = L.maxObstructionPct;
    const color = obs > 40 ? 0xff4d6a : obs > 0 ? 0xffb547 : 0x5aa9ff;
    const geo = new THREE.SphereGeometry(1, 48, 24);
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })));
    grp.add(new THREE.Mesh(geo.clone(), new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.12 })));
    grp.scale.set(len / 2, r1, r1);
    grp.position.copy(a).add(b).multiplyScalar(0.5);
    grp.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
    this.dyn.add(grp);
    const l = label(`1. Fresnelova zóna<br><span>${obs > 0 ? `zastíněno ${Math.round(obs)} %` : 'volná'}</span>`, obs > 40 ? 'bad' : obs > 0 ? 'warn' : 'info');
    l.position.copy(grp.position).add(new THREE.Vector3(0, r1 + 1.5, 0));
    this.dyn.add(l);
  }

  private buildObstacleLabel() {
    const { p } = this.state!;
    if (!p.obstacleOn) return;
    const x = p.obstaclePos * p.distKm;
    const top = groundM(p, x, 0) + (p.obstacleType === 'trees' ? p.obstacleH : 0);
    const l = label(`${p.obstacleType === 'hill' ? '⛰ Kopec' : '🌲 Vzrostlý les'} ${p.obstacleH} m`, 'warn');
    l.position.copy(this.W(x, top, -0.3 * p.distKm));
    this.dyn.add(l);
  }

  // ------------------------------------------------------------ zařízení v okolí
  private buildEmitters() {
    const { p, emitters, selectedId, L } = this.state!;
    const rxTop = this.losB.clone();
    for (const e of emitters) {
      if (e.id === 'tx') continue;
      const sel = e.id === selectedId;
      const gy = groundM(p, e.xKm, e.zKm);
      const pos = this.W(e.xKm, gy + 4, e.zKm);
      const color = new THREE.Color(e.color);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(sel ? 0.8 : 0.6, sel ? 3 : 2.4, 8), new THREE.MeshBasicMaterial({ color }));
      cone.position.copy(pos);
      this.dyn.add(cone);
      // neviditelná větší koule – snazší chycení myší
      const grab = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
      grab.position.copy(pos).setY(pos.y - 1);
      grab.userData.devId = e.id;
      this.dyn.add(grab);
      this.pickables.push(grab);
      const base = this.W(e.xKm, gy, e.zKm);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, pos.y - base.y, 6), new THREE.MeshBasicMaterial({ color: 0x6f8496 }));
      stick.position.set(pos.x, (pos.y + base.y) / 2, pos.z);
      this.dyn.add(stick);
      if (sel) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy(base).setY(base.y + 0.25);
        this.selRing = ring;
        this.dyn.add(ring);
      }
      // čára k přijímači – sytost podle přijaté síly
      const strength = Math.min(1, Math.max(0.08, (e.rxDbm + 130) / 60));
      const lg = new THREE.BufferGeometry().setFromPoints([pos, rxTop]);
      const line = new THREE.Line(lg, new THREE.LineDashedMaterial({ color, dashSize: 1.2, gapSize: 0.8, transparent: true, opacity: strength }));
      line.computeLineDistances();
      this.dyn.add(line);
      const d = L.devices.find((x) => x.dev.id === e.id);
      const inCh = d && d.inBandFrac > 0 ? `<br><span>⚠ v tvém kanálu ${fmtNum(d.inBandDbm, 0)} dBm</span>` : '';
      const l = label(`${sel ? '✥ ' : ''}${e.name}<br><span>u RX ${fmtNum(e.rxDbm, 0)} dBm</span>${inCh}`, sel ? 'em sel' : 'em');
      (l.element as HTMLElement).style.borderColor = e.color;
      l.position.copy(pos).add(new THREE.Vector3(0, 2.6, 0));
      this.dyn.add(l);
      if (e.kind === 'jammer') {
        for (let i = 0; i < 3; i++) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6 }));
          ring.rotation.x = Math.PI / 2;
          ring.position.copy(base).setY(base.y + 0.3);
          ring.userData.phase = i / 3;
          this.jamRings.push(ring);
          this.dyn.add(ring);
        }
      }
    }
  }

  // ------------------------------------------------------------ animace
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const t = this.clock.getElapsedTime();
    if (!this.prevT) this.prevT = t;
    this.controls.update();
    this.flushMove(); // nejvýš jedna změna polohy za snímek
    if (this.selRing) this.selRing.scale.setScalar(1 + 0.12 * Math.sin(t * 5));
    const st = this.state;
    if (st) {
      // pakety: jedna kulička = jedna zpráva, posílaná každých p.intervalS sekund (simulovaného času)
      const dt = Math.min(0.25, t - this.prevT);
      const interval = Math.max(0.5, st.p.intervalS);
      // zrychlení omezíme, aby kuličky nelétaly častěji než 2× za sekundu
      this.simT += dt * Math.min(this.timeScale, interval / 0.5);
      const fate = st.L.fate;
      if (this.simT >= this.nextSpawn) {
        this.lastSpawnSim = this.simT;
        this.nextSpawn = this.simT + interval;
        if (fate !== 'deferred') {
          const lost = fate === 'lost' || (fate === 'edge' && Math.random() > st.L.successProb);
          const color = new THREE.Color(lost ? 0xff4d6a : fate === 'ok' ? 0x39ff9f : 0xffb547);
          const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), new THREE.MeshBasicMaterial({ color, transparent: true }));
          this.scene.add(mesh);
          this.packets.push({ mesh, born: t, dieAt: lost ? 0.35 + Math.random() * 0.5 : 2, color });
        }
      }
      if (this.countdownEl) {
        const sending = this.simT - this.lastSpawnSim < Math.max(st.L.toa.toaS, 0.6 * this.timeScale);
        const left = Math.max(0, this.nextSpawn - this.simT);
        const txt = fate === 'deferred' && sending
          ? '⏸ kanál obsazený – čeká'
          : sending ? `📡 vysílá zprávu (${Math.round(st.L.toa.toaS * 1000)} ms)`
          : `další zpráva za ${left >= 10 ? Math.ceil(left) : left.toFixed(1).replace('.', ',')} s`;
        if (txt !== this.countdownText) { this.countdownText = txt; this.countdownEl.textContent = txt; }
      }
      const travel = 2.2;
      this.packets = this.packets.filter((pk) => {
        const u = (t - pk.born) / travel;
        const uu = Math.min(u, pk.dieAt, 1);
        pk.mesh.position.copy(this.losA).lerp(this.losB, uu);
        const mat = pk.mesh.material as THREE.MeshBasicMaterial;
        let alpha = 1;
        if (u > pk.dieAt) { alpha = Math.max(0, 1 - (u - pk.dieAt) * 3); pk.mesh.scale.setScalar(1 + (u - pk.dieAt) * 6); }
        else if (u > 1) alpha = Math.max(0, 1 - (u - 1) * 3);
        mat.opacity = alpha;
        if (alpha <= 0) {
          this.scene.remove(pk.mesh);
          pk.mesh.geometry.dispose();
          mat.dispose();
          return false;
        }
        return true;
      });
      for (const ring of this.jamRings) {
        const ph = (t * 0.6 + ring.userData.phase) % 1;
        ring.scale.setScalar(1 + ph * 9);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - ph);
      }
    }
    this.prevT = t;
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown, { capture: true });
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointercancel', this.onUp);
    this.controls.dispose();
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }
}
