import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  atmosphereFragment,
  cloudFragment,
  atmosphereVertex,
  auroraCurtainFragment,
  auroraCurtainVertex,
  auroraShellFragment,
  auroraVolumeFragment,
  auroraVolumeVertex,
  cityFragment,
  cityVertex,
  fieldFragment,
  fieldVertex,
  auroraShellVertex,
  earthFragment,
  earthVertex,
  starFragment,
  starVertex,
} from './shaders';
import { DEFAULT_TUNING, type Tuning } from './tuning';

export type Quality = 'high' | 'low';

type TexRes = '8k' | '4k' | '2k';
type PointSet = '60k' | '120k' | '250k' | '500k';

/** Pick NASA texture resolution and city-light density for this device (preprocessed offline). */
function pickProfile(renderer: THREE.WebGLRenderer): { tex: TexRes; points: PointSet } {
  const maxTex = renderer.capabilities.maxTextureSize;
  const cores = navigator.hardwareConcurrency ?? 4;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const small = Math.min(window.screen.width, window.screen.height) < 700;
  if (coarse || small) return { tex: maxTex >= 4096 ? '4k' : '2k', points: '60k' };
  if (maxTex < 8192 || cores <= 4) return { tex: '4k', points: '120k' };
  if (cores >= 12) return { tex: '8k', points: '500k' };
  return { tex: '8k', points: '250k' };
}

/** Earth-fixed unit vector for a geographic lat/lon (matches SphereGeometry's UV layout). */
export function latLonToVec(latDeg: number, lonDeg: number): THREE.Vector3 {
  const lat = THREE.MathUtils.degToRad(latDeg);
  const phi = THREE.MathUtils.degToRad(lonDeg + 180);
  return new THREE.Vector3(-Math.cos(lat) * Math.cos(phi), Math.sin(lat), Math.cos(lat) * Math.sin(phi));
}

/** Approximate subsolar point for a UTC instant (declination + hour angle; no equation of time). */
export function subsolarPoint(ms: number): { lat: number; lon: number } {
  const d = new Date(ms);
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const doy = (ms - start) / 86_400_000;
  const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10));
  const hours = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  let lon = -15 * (hours - 12);
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat: decl, lon };
}

/** Approximate geomagnetic (dipole) north pole, not the geographic pole. */
export const GEOMAGNETIC_NORTH = { lat: 80.8, lon: -72.6 };

// Opening view: camera above 40.6°N, 40.8°W (mid-Atlantic), looking at the Earth from 4.4 radii.
const HOME_CAMERA = latLonToVec(40.61, -40.84).multiplyScalar(4.4);

export interface GlobeOptions {
  quality: Quality;
  reducedMotion: boolean;
  tuning?: Partial<Tuning>;
  /** Fires once, after all textures have loaded and the first full frame has rendered. */
  onReady?: () => void;
  onFrame?: (info: { poleScreen: { x: number; y: number; visible: boolean } }) => void;
}

export class GlobeScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private timer = new THREE.Timer();
  private raf = 0;
  private resizeObs: ResizeObserver;
  private disposables: { dispose: () => void }[] = [];
  private earthMat: THREE.ShaderMaterial;
  private atmoMat: THREE.ShaderMaterial;
  private auroraMats: THREE.ShaderMaterial[] = [];
  private curtains: THREE.Mesh[] = [];
  private flatAurora: THREE.Mesh[] = [];
  private auroraVolume: THREE.Mesh | null = null;
  private starMat: THREE.ShaderMaterial;
  private santa: THREE.Group;
  private kpTarget = 2;
  private kpNow = 2;
  private quality: Quality;
  private reducedMotion: boolean;
  private intro = 0;
  private resetAnim: { from: THREE.Vector3; t: number } | null = null;
  private onFrame?: GlobeOptions['onFrame'];
  private time = 0;
  private uKp = { value: 2 };
  private uCloudOffset = { value: 0 };
  private uTime = { value: 0 };
  private uPixelRatio = { value: 1 };
  private uIntro = { value: 0 };
  private uSurface = { value: 0 };
  private uReveal = { value: 0 };
  private uCitySize = { value: DEFAULT_TUNING.cityParticleSize };
  private uCityGain = { value: DEFAULT_TUNING.cityParticles };
  private uCityLift = { value: DEFAULT_TUNING.cityParticleHeight };
  private uCityMinPx = { value: DEFAULT_TUNING.cityParticleMinPx };
  private uCityContrast = { value: DEFAULT_TUNING.cityContrast };
  private uCityWarmth = { value: DEFAULT_TUNING.cityWarmth };
  private uCityDusk = { value: DEFAULT_TUNING.cityDusk };
  private uCityDay = { value: DEFAULT_TUNING.cityDaylight };
  private uFieldGain = { value: DEFAULT_TUNING.fieldGain };
  private uFieldSize = { value: DEFAULT_TUNING.fieldSize };
  private uFieldWidth = { value: DEFAULT_TUNING.fieldWidth };
  private uFieldSpeed = { value: DEFAULT_TUNING.fieldSpeed };
  private uResolution = { value: new THREE.Vector2(1, 1) };
  private uCityFlicker = { value: DEFAULT_TUNING.cityFlicker };
  private uCityFlickerSpeed = { value: DEFAULT_TUNING.cityFlickerSpeed };
  private uNightLand = { value: DEFAULT_TUNING.nightLand };
  /** Share of city points kept by the FPS governor (multiplied with the tuned density). */
  private perfDensity = 1;
  /** Intro: city-light assembly (0..1), then the photoreal surface emerges (0..1). */
  private assembly = 0;
  private surface = 0;
  private cityPoints: THREE.Points | null = null;
  readonly profile: { tex: TexRes; points: PointSet };
  private perf = { frames: 0, time: 0, pixelRatioCap: 2 };
  private sunDir = new THREE.Vector3(1, 0, 0);
  private tuning: Tuning = { ...DEFAULT_TUNING };
  private u = {
    auroraGain: { value: DEFAULT_TUNING.auroraGain },
    auroraRed: { value: DEFAULT_TUNING.auroraRed },
    auroraPink: { value: DEFAULT_TUNING.auroraPink },
    auroraInner: { value: DEFAULT_TUNING.auroraInner },
    auroraOuter: { value: DEFAULT_TUNING.auroraOuter },
    groundGlow: { value: DEFAULT_TUNING.groundGlow },
    atmosphereIntensity: { value: DEFAULT_TUNING.atmosphereIntensity },
    cloudOpacity: { value: DEFAULT_TUNING.cloudOpacity },
    cloudShadow: { value: DEFAULT_TUNING.cloudShadow },
    cityLights: { value: DEFAULT_TUNING.cityLights },
    terrainRelief: { value: DEFAULT_TUNING.terrainRelief },
    oceanGlint: { value: DEFAULT_TUNING.oceanGlint },
  };
  private texturesLoaded = false;
  /** Everything except the starfield; hidden until textures are loaded and shaders compiled. */
  private planet = new THREE.Group();
  private revealing = false;
  private disposed = false;
  private compiled = false;
  private introRequested = false;
  /** Screen insets (px) covered by UI; the globe is centred in the remaining area. */
  private insets = { left: 0, right: 0 };
  private readyFired = false;
  private onReady?: () => void;

  private container: HTMLElement;

  constructor(container: HTMLElement, opts: GlobeOptions) {
    this.container = container;
    this.quality = opts.quality;
    this.reducedMotion = opts.reducedMotion;
    this.onFrame = opts.onFrame;
    this.onReady = opts.onReady;

    this.renderer = new THREE.WebGLRenderer({
      antialias: opts.quality === 'high',
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(new THREE.Color(0.0015, 0.005, 0.011), 1);
    this.scene.background = new THREE.Color(0.0015, 0.005, 0.011);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
    this.camera.position.copy(this.reducedMotion ? HOME_CAMERA : HOME_CAMERA.clone().multiplyScalar(2.1));
    this.intro = this.reducedMotion ? 1 : 0;
    if (this.reducedMotion) {
      this.assembly = 1;
      this.surface = 1;
    }

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.28;
    this.controls.maxDistance = 10;
    this.controls.rotateSpeed = 0.5;
    this.controls.zoomSpeed = 0.7;
    this.controls.autoRotate = !this.reducedMotion;

    const manager = new THREE.LoadingManager(() => {
      this.texturesLoaded = true;
    });
    // Failed textures still count as finished so the loading indicator never hangs.
    const loader = new THREE.TextureLoader(manager);
    const tex = (url: string, srgb: boolean) => {
      const t = loader.load(url);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.disposables.push(t);
      return t;
    };
    const base = import.meta.env.BASE_URL;
    // NASA Blue Marble (day) and Black Marble 2016 (night lights), preprocessed by scripts/preprocess_nasa.py.
    this.profile = pickProfile(this.renderer);
    const day = tex(`${base}textures/nasa/day_${this.profile.tex}.jpg`, true);
    const night = tex(`${base}textures/nasa/night_${this.profile.tex}.jpg`, true);
    const water = tex(`${base}textures/earth-water.png`, false);

    const sun = this.sunDir;
    const segs = opts.quality === 'high' ? 192 : 64;
    const topo = tex(`${base}textures/earth-topology.png`, false);
    const clouds = tex(`${base}textures/clouds.png`, false);
    clouds.wrapS = THREE.RepeatWrapping; // clouds drift east, so sample past u = 1 without a seam

    // Aurora: geomagnetic axis basis (approximation, not the geographic pole).
    const pole = latLonToVec(GEOMAGNETIC_NORTH.lat, GEOMAGNETIC_NORTH.lon).normalize();
    const ref = new THREE.Vector3(0, 1, 0).cross(pole).normalize();
    if (ref.lengthSq() < 1e-6) ref.set(1, 0, 0);
    const auroraUniforms = () => ({
      uKp: this.uKp,
      uTime: this.uTime,
      uPole: { value: pole },
      uRef: { value: ref },
      uSunDir: { value: sun },
    });

    this.earthMat = new THREE.ShaderMaterial({
      vertexShader: earthVertex,
      fragmentShader: earthFragment,
      uniforms: {
        ...auroraUniforms(),
        dayMap: { value: day },
        nightMap: { value: night },
        waterMap: { value: water },
        topoMap: { value: topo },
        cloudMap: { value: clouds },
        uCloudOffset: this.uCloudOffset,
        uBump: this.u.terrainRelief,
        uCityBoost: this.u.cityLights,
        uCloudShadow: this.u.cloudShadow,
        uGlint: this.u.oceanGlint,
        uGroundGlow: this.u.groundGlow,
        uReveal: this.uReveal,
        uCityWarmth: this.uCityWarmth,
        uCityDusk: this.uCityDusk,
        uCityDay: this.uCityDay,
        uNightLand: this.uNightLand,
      },
    });
    this.track(this.earthMat);
    const earthGeo = this.track(new THREE.SphereGeometry(1, segs, segs / 2));
    const earth = new THREE.Mesh(earthGeo, this.earthMat);
    earth.renderOrder = 0;
    this.planet.add(earth);

    // Cloud layer, drifting slowly; it also casts shadows in the Earth shader.
    const cloudMat = this.track(
      new THREE.ShaderMaterial({
        vertexShader: earthVertex,
        fragmentShader: cloudFragment,
        uniforms: {
          cloudMap: { value: clouds },
          uCloudOffset: this.uCloudOffset,
          uCloudOpacity: this.u.cloudOpacity,
          uSunDir: { value: sun },
        },
        transparent: true,
        depthWrite: false,
      }),
    );
    const cloudMesh = new THREE.Mesh(this.track(new THREE.SphereGeometry(1.006, segs, segs / 2)), cloudMat);
    cloudMesh.renderOrder = 1;
    this.planet.add(cloudMesh);

    const shellMat = new THREE.ShaderMaterial({
      vertexShader: auroraShellVertex,
      fragmentShader: auroraShellFragment,
      uniforms: auroraUniforms(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.track(shellMat);
    this.auroraMats.push(shellMat);
    const shell = new THREE.Mesh(this.track(new THREE.SphereGeometry(1.009, segs, segs / 2)), shellMat);
    shell.renderOrder = 2;
    this.planet.add(shell);
    this.flatAurora.push(shell);

    // Low quality: flat oval plus one thin curtain per hemisphere (cheap).
    const curtainGeo = this.track(new THREE.PlaneGeometry(1, 1, 360, 1));
    // PlaneGeometry UVs: x 0..1 along the ribbon, y 0..1 up the curtain.
    const layers = [1];
    for (const hemi of [1]) { // northern hemisphere only
      for (const layer of layers) {
        const m = new THREE.ShaderMaterial({
          vertexShader: auroraCurtainVertex,
          fragmentShader: auroraCurtainFragment,
          uniforms: { ...auroraUniforms(), uHemi: { value: hemi }, uLayer: { value: layer } },
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        this.track(m);
        this.auroraMats.push(m);
        const mesh = new THREE.Mesh(curtainGeo, m);
        mesh.frustumCulled = false;
        mesh.renderOrder = 3;
        this.curtains.push(mesh);
        this.flatAurora.push(mesh);
        this.planet.add(mesh);
      }
    }

    // High quality: ray-marched aurora volume that rises into space (≈75–480 km, exaggerated).
    // The bounding sphere covers the largest tunable top radius; the shader marches only up to uOuter.
    const AURORA_BOUND = 1.16;
    const volumeMat = this.track(
      new THREE.ShaderMaterial({
        vertexShader: auroraVolumeVertex,
        fragmentShader: auroraVolumeFragment,
        uniforms: {
          ...auroraUniforms(),
          uInner: this.u.auroraInner,
          uOuter: this.u.auroraOuter,
          uGain: this.u.auroraGain,
          uRed: this.u.auroraRed,
          uPink: this.u.auroraPink,
        },
        side: THREE.BackSide,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.auroraMats.push(volumeMat);
    this.auroraVolume = new THREE.Mesh(this.track(new THREE.SphereGeometry(AURORA_BOUND, 96, 48)), volumeMat);
    this.auroraVolume.renderOrder = 3;
    this.planet.add(this.auroraVolume);
    this.applyAuroraQuality();

    // Magnetic field-line loops around the geomagnetic axis (both hemispheres share each loop).
    {
      const LONS = 7;
      const SHELLS = [1.5, 1.95, 2.5];
      const SEGS = 120;
      const lines = LONS * SHELLS.length;
      const vPerLine = (SEGS + 1) * 2;
      const aLine = new Float32Array(lines * vPerLine * 3);
      const aT = new Float32Array(lines * vPerLine * 2);
      const index: number[] = [];
      let li = 0;
      for (let i = 0; i < LONS; i++) {
        for (const shell of SHELLS) {
          const seed = Math.abs(Math.sin((li + 1) * 12.9898) * 43758.5453) % 1;
          const phi = ((i + 0.5 * seed) / LONS) * Math.PI * 2;
          const L = shell * (0.92 + 0.16 * seed);
          for (let k = 0; k <= SEGS; k++) {
            for (let sIdx = 0; sIdx < 2; sIdx++) {
              const v = li * vPerLine + k * 2 + sIdx;
              aLine.set([phi, L, seed], v * 3);
              aT.set([k / SEGS, sIdx === 0 ? -1 : 1], v * 2);
            }
            if (k < SEGS) {
              const v0 = li * vPerLine + k * 2;
              index.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
            }
          }
          li++;
        }
      }
      const geo = this.track(new THREE.BufferGeometry());
      geo.setAttribute('aLine', new THREE.BufferAttribute(aLine, 3));
      geo.setAttribute('aT', new THREE.BufferAttribute(aT, 2));
      // Positions are computed on the GPU; this attribute only gives three.js a vertex count.
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lines * vPerLine * 3), 3));
      geo.setIndex(index);
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);
      const fieldMat = this.track(
        new THREE.ShaderMaterial({
          vertexShader: fieldVertex,
          fragmentShader: fieldFragment,
          uniforms: {
            uPole: { value: pole },
            uRef: { value: ref },
            uSunDir: { value: sun },
            uKp: this.uKp,
            uTime: this.uTime,
            uSurface: this.uSurface,
            uGain: this.uFieldGain,
            uSize: this.uFieldSize,
            uWidth: this.uFieldWidth,
            uSpeed: this.uFieldSpeed,
            uPixelRatio: this.uPixelRatio,
            uResolution: this.uResolution,
          },
          transparent: true,
          depthWrite: false,
          depthTest: true, // the Earth hides the loops behind it
          side: THREE.DoubleSide, // ribbon winding flips with the view direction
          blending: THREE.AdditiveBlending,
        }),
      );
      const field = new THREE.Mesh(geo, fieldMat);
      field.frustumCulled = false;
      field.renderOrder = 3.5;
      this.planet.add(field);
    }

    // Ray-marched scattering atmosphere (Rayleigh + Mie), drawn last over everything it covers.
    const ATMO_TOP = 1.04;
    this.atmoMat = new THREE.ShaderMaterial({
      vertexShader: atmosphereVertex,
      fragmentShader: atmosphereFragment,
      uniforms: { uSunDir: { value: sun }, uTop: { value: ATMO_TOP }, uSunI: this.u.atmosphereIntensity },
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.track(this.atmoMat);
    const atmo = new THREE.Mesh(this.track(new THREE.SphereGeometry(ATMO_TOP + 0.002, 96, 48)), this.atmoMat);
    atmo.renderOrder = 4;
    this.planet.add(atmo);

    this.planet.visible = false;
    this.scene.add(this.planet);

    // Stars.
    const starCount = opts.quality === 'high' ? 5000 : 1800;
    const pos = new Float32Array(starCount * 3);
    const size = new Float32Array(starCount);
    const seed = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(80 + Math.random() * 20);
      pos.set([v.x, v.y, v.z], i * 3);
      size[i] = Math.random() < 0.04 ? 3.2 : 0.8 + Math.random() * 1.6;
      seed[i] = Math.random();
    }
    const starGeo = this.track(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    starGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.starMat = new THREE.ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms: { uTime: this.uTime, uPixelRatio: this.uPixelRatio },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.track(this.starMat);
    this.scene.add(new THREE.Points(starGeo, this.starMat));

    // City-light particles from the Black Marble grayscale (weighted point cloud, loaded as binary).
    manager.itemStart('city-lights');
    fetch(`${base}textures/nasa/lights_${this.profile.points}.bin`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => {
        if (!this.disposed) this.buildCityPoints(buf, sun);
      })
      .catch(() => undefined)
      .finally(() => manager.itemEnd('city-lights'));

    // Santa's HQ at the geographic North Pole: a small gold beacon.
    this.santa = new THREE.Group();
    const gold = new THREE.Color(1.0, 0.78, 0.38);
    const beacon = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(0.012, 16, 8)),
      this.track(new THREE.MeshBasicMaterial({ color: gold.clone().multiplyScalar(2.2) })),
    );
    const ring = new THREE.Mesh(
      this.track(new THREE.RingGeometry(0.022, 0.028, 48)),
      this.track(
        new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      ),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.name = 'ring';
    this.santa.add(beacon, ring);
    this.santa.position.set(0, 1.002, 0);
    this.planet.add(this.santa);

    this.setupPost();
    this.setTuning(opts.tuning ?? {});
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
    this.setSunTime(Date.now());
    this.loop();
  }

  private track<T extends { dispose: () => void }>(o: T): T {
    this.disposables.push(o);
    return o;
  }

  private setupPost() {
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (this.quality !== 'high') return;
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const t = this.tuning;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), t.bloomStrength, t.bloomRadius, t.bloomThreshold);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const pr = this.quality === 'high' ? Math.min(window.devicePixelRatio, this.perf.pixelRatioCap) : 1;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(w, h);
    this.bloom?.setSize(w * pr, h * pr);
    this.uPixelRatio.value = pr;
    this.uResolution.value.set(w * pr, h * pr);
    this.camera.aspect = w / h;
    // Keep the globe comfortably framed on portrait screens.
    this.camera.fov = w / h < 0.8 ? 50 : 36;
    // Shift the projection so the globe is centred between the UI insets (stars still fill the canvas).
    const cx = this.insets.left + (w - this.insets.left - this.insets.right) / 2;
    const shift = w / 2 - cx;
    if (Math.abs(shift) > 0.5) this.camera.setViewOffset(w, h, shift, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** Reveal the planet and run the intro. Safe to call before loading finishes; it waits. */
  startIntro() {
    this.introRequested = true;
    if (this.compiled) this.planet.visible = true;
  }

  setInsets(left: number, right: number) {
    const l = Math.max(0, left);
    const r = Math.max(0, right);
    if (l === this.insets.left && r === this.insets.right) return;
    this.insets = { left: l, right: r };
    this.resize();
  }

  setKp(kp: number | null) {
    this.kpTarget = kp == null || !Number.isFinite(kp) ? 0 : Math.min(9, Math.max(0, kp));
    if (this.reducedMotion) this.kpNow = this.kpTarget;
  }

  /** Sun direction for the observation instant (terminator follows the data's time). */
  setSunTime(ms: number) {
    const s = subsolarPoint(Number.isFinite(ms) ? ms : Date.now());
    const dir = latLonToVec(s.lat, s.lon).normalize();
    this.sunDir.copy(dir);
  }

  /** Apply look parameters live (used by the /design tuning page and at construction). */
  setTuning(partial: Partial<Tuning>) {
    const t: Tuning = { ...this.tuning, ...partial };
    this.tuning = t;
    this.u.auroraGain.value = t.auroraGain;
    this.u.auroraRed.value = t.auroraRed;
    this.u.auroraPink.value = t.auroraPink;
    this.u.auroraInner.value = t.auroraInner;
    this.u.auroraOuter.value = Math.max(t.auroraOuter, t.auroraInner + 0.005);
    this.u.groundGlow.value = t.groundGlow;
    this.u.atmosphereIntensity.value = t.atmosphereIntensity;
    this.u.cloudOpacity.value = t.cloudOpacity;
    this.u.cloudShadow.value = t.cloudShadow;
    this.u.cityLights.value = t.cityLights;
    this.u.terrainRelief.value = t.terrainRelief;
    this.u.oceanGlint.value = t.oceanGlint;
    this.uCitySize.value = t.cityParticleSize;
    this.uCityGain.value = t.cityParticles;
    this.uCityLift.value = t.cityParticleHeight;
    this.uCityMinPx.value = t.cityParticleMinPx;
    this.uCityContrast.value = t.cityContrast;
    this.uCityWarmth.value = t.cityWarmth;
    this.uCityDusk.value = t.cityDusk;
    this.uCityDay.value = t.cityDaylight;
    this.uCityFlicker.value = t.cityFlicker;
    this.uFieldGain.value = t.fieldGain;
    this.uFieldSize.value = t.fieldSize;
    this.uFieldWidth.value = t.fieldWidth;
    this.uFieldSpeed.value = t.fieldSpeed;
    this.uCityFlickerSpeed.value = t.cityFlickerSpeed;
    this.uNightLand.value = t.nightLand;
    this.applyCityDensity();
    this.renderer.toneMappingExposure = t.exposure;
    this.controls.autoRotateSpeed = t.autoRotateSpeed;
    if (this.bloom) {
      this.bloom.strength = t.bloomStrength;
      this.bloom.radius = t.bloomRadius;
      this.bloom.threshold = t.bloomThreshold;
    }
  }

  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on;
  }

  setReducedMotion(on: boolean) {
    this.reducedMotion = on;
    if (on) {
      this.intro = 1;
      this.assembly = 1;
      this.surface = 1;
      this.kpNow = this.kpTarget;
    }
  }

  setQuality(q: Quality) {
    if (q === this.quality) return;
    this.quality = q;
    this.applyAuroraQuality();
    this.setupPost();
    this.resize();
  }

  private buildCityPoints(buf: ArrayBuffer, sun: THREE.Vector3) {
    const count = Math.floor(buf.byteLength / 6);
    if (count === 0) return;
    // Interleaved records: uint16 lon, uint16 lat, uint8 intensity, uint8 seed (6 bytes, little-endian).
    const u16 = new Uint16Array(buf, 0, (count * 6) / 2);
    const u8 = new Uint8Array(buf, 0, count * 6);
    const ib16 = new THREE.InterleavedBuffer(u16, 3);
    const ib8 = new THREE.InterleavedBuffer(u8, 6);
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute('aLL', new THREE.InterleavedBufferAttribute(ib16, 2, 0, true));
    geo.setAttribute('aData', new THREE.InterleavedBufferAttribute(ib8, 2, 4, true));
    // Positions live in the shader; a fixed bounding sphere keeps three.js from computing one.
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3.2);
    const mat = this.track(
      new THREE.ShaderMaterial({
        vertexShader: cityVertex,
        fragmentShader: cityFragment,
        uniforms: {
          uSunDir: { value: sun },
          uPixelRatio: this.uPixelRatio,
          uIntro: this.uIntro,
          uSurface: this.uSurface,
          uSize: this.uCitySize,
          uGain: this.uCityGain,
          uLift: this.uCityLift,
          uWarmth: this.uCityWarmth,
          uDusk: this.uCityDusk,
          uDay: this.uCityDay,
          uMinPx: this.uCityMinPx,
          uContrast: this.uCityContrast,
          uTime: this.uTime,
          uFlicker: this.uCityFlicker,
          uFlickerSpeed: this.uCityFlickerSpeed,
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
      }),
    );
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = 0.5; // after the opaque Earth (depth occlusion), before clouds dim it
    pts.frustumCulled = false;
    this.cityPoints = pts;
    this.applyCityDensity();
    this.planet.add(pts);
  }

  /** Drive intro fades: Earth surface, clouds, atmosphere and aurora follow the surface reveal. */
  private applyReveal() {
    const e = this.surface * this.surface * (3 - 2 * this.surface);
    this.uIntro.value = this.assembly;
    this.uSurface.value = e;
    this.uReveal.value = e;
    const t = this.tuning;
    this.u.cloudOpacity.value = t.cloudOpacity * e;
    this.u.atmosphereIntensity.value = t.atmosphereIntensity * e;
    this.u.auroraGain.value = t.auroraGain * e;
  }

  /** Keep ~60 FPS: lower the pixel ratio, then thin the city lights (prefixes are valid subsets). */
  private adaptPerformance(dt: number) {
    if (this.surface < 1 || document.hidden) return;
    this.perf.frames += 1;
    this.perf.time += dt;
    if (this.perf.time < 2.5) return;
    const fps = this.perf.frames / this.perf.time;
    this.perf.frames = 0;
    this.perf.time = 0;
    if (fps >= 50) return;
    if (this.perf.pixelRatioCap > 1) {
      this.perf.pixelRatioCap = Math.max(1, this.perf.pixelRatioCap - 0.5);
      this.resize();
      return;
    }
    const total = this.cityPoints?.geometry.getAttribute('aLL').count ?? 0;
    const next = this.perfDensity * 0.6;
    if (total * this.tuning.cityParticleDensity * next >= 40_000) {
      this.perfDensity = next;
      this.applyCityDensity();
    }
  }

  private applyCityDensity() {
    const geo = this.cityPoints?.geometry;
    if (!geo) return;
    const total = geo.getAttribute('aLL').count;
    geo.setDrawRange(0, Math.max(1, Math.floor(total * this.tuning.cityParticleDensity * this.perfDensity)));
  }

  /** Compile the planet's shaders while it is still hidden, then show it and start the fly-in. */
  private reveal() {
    this.revealing = true;
    this.planet.visible = true; // compile only traverses visible objects
    const done = () => {
      if (this.disposed) return;
      this.compiled = true;
      // Stay hidden (stars only) until the page asks for the intro to start.
      this.planet.visible = this.introRequested;
      if (!this.readyFired) {
        this.readyFired = true;
        this.onReady?.();
      }
    };
    this.renderer.compileAsync(this.scene, this.camera).then(done, done);
    this.planet.visible = false;
  }

  private applyAuroraQuality() {
    const volumetric = this.quality === 'high';
    if (this.auroraVolume) this.auroraVolume.visible = volumetric;
    for (const m of this.flatAurora) m.visible = !volumetric;
  }

  resetCamera() {
    this.intro = 1;
    if (this.reducedMotion) {
      this.camera.position.copy(HOME_CAMERA);
      this.controls.update();
      return;
    }
    this.resetAnim = { from: this.camera.position.clone(), t: 0 };
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const motion = this.reducedMotion ? 0.15 : 1;
    this.time += dt * motion;

    // Smooth Kp transitions.
    this.kpNow += (this.kpTarget - this.kpNow) * Math.min(1, dt * 2.2);
    this.uKp.value = this.kpNow;
    this.uTime.value = this.time;
    this.uCloudOffset.value = (this.uCloudOffset.value + dt * motion * this.tuning.cloudSpeed) % 1;

    const ring = this.santa.getObjectByName('ring');
    if (ring) ring.scale.setScalar(1 + 0.25 * Math.sin(this.time * 2.0));

    // Intro: city lights stream in and assemble the planet, then the photoreal surface emerges.
    if (this.planet.visible) {
      if (this.assembly < 1) this.assembly = Math.min(1, this.assembly + dt / 3.4);
      if (this.assembly > 0.62 && this.surface < 1) this.surface = Math.min(1, this.surface + dt / 1.9);
    }
    this.applyReveal();
    this.adaptPerformance(dt);

    // Cinematic intro dolly toward the opening view.
    if (this.intro < 1 && this.planet.visible) {
      this.intro = Math.min(1, this.intro + dt / 4.6);
      const e = 1 - Math.pow(1 - this.intro, 3);
      const far = HOME_CAMERA.clone().multiplyScalar(2.1);
      this.camera.position.lerpVectors(far, HOME_CAMERA, e);
    }
    if (this.resetAnim) {
      this.resetAnim.t = Math.min(1, this.resetAnim.t + dt / 1.2);
      const e = 1 - Math.pow(1 - this.resetAnim.t, 3);
      const from = this.resetAnim.from;
      const r = THREE.MathUtils.lerp(from.length(), HOME_CAMERA.length(), e);
      const dir = from.clone().normalize().lerp(HOME_CAMERA.clone().normalize(), e).normalize();
      this.camera.position.copy(dir.multiplyScalar(r));
      if (this.resetAnim.t >= 1) this.resetAnim = null;
    }
    this.controls.update(dt);

    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    if (this.texturesLoaded && !this.revealing) this.reveal();

    if (this.onFrame) {
      const p = this.santa.position.clone();
      const toCam = this.camera.position.clone().sub(p).normalize();
      const visible = this.planet.visible && toCam.dot(p.clone().normalize()) > 0.05;
      p.project(this.camera);
      this.onFrame({
        poleScreen: {
          x: (p.x * 0.5 + 0.5) * this.container.clientWidth,
          y: (-p.y * 0.5 + 0.5) * this.container.clientHeight,
          visible,
        },
      });
    }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.timer.dispose();
    this.composer?.dispose();
    for (const d of this.disposables) d.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}
