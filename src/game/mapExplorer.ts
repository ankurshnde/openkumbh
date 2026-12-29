import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  DEFAULT_WORLD_SCALE,
  worldToUtm43N,
  worldToWgs84,
} from '../world/projection';
import type {
  AlignmentReport,
  BuildingInspectionInfo,
  LayerVisibility,
  PilgrimageLocation,
  ViewMode,
  WorldDatasetId,
} from '../world/foundationTypes';
import { GeoWorld, type WorldLabel } from '../world/geoWorld';
import { CitilincBusSystem, type BusCameraMode, type BusTelemetry, type BusVehicleState } from '../world/citilincBus';

export interface ExplorerTelemetry {
  fps: number;
  drawCalls: number;
  triangles: number;
  activeChunks: number;
  totalChunks: number;
  datasetId: WorldDatasetId;
  worldScale: number;
  viewMode: ViewMode;
  bus: BusTelemetry | null;
  cursor: {
    easting: number;
    northing: number;
    lon: number;
    lat: number;
    aslM: number;
  } | null;
  playerAslM: number;
}

export interface JumpTarget {
  id: string;
  label: string;
  localX: number;
  localZ: number;
  zoomDist: number;
}

export const CITY_JUMP_TARGETS: JumpTarget[] = [
  { id: 'city_space', label: 'Space View (Nashik ↔ Trimbakeshwar)', localX: -11000, localZ: 3500, zoomDist: 26000 },
  { id: 'city_nashik_road', label: 'Nashik Road Station (Corridor Start)', localX: 5037, localZ: 6581, zoomDist: 900 },
  { id: 'city_trimbak_temple', label: 'Trimbakeshwar Jyotirlinga Temple', localX: -27564, localZ: 8082, zoomDist: 380 },
  { id: 'city_kushavarta', label: 'Kushavarta Tirth (Trimbakeshwar)', localX: -27742, localZ: 8005, zoomDist: 350 },
  { id: 'city_brahmagiri', label: 'Brahmagiri Hills & Gangadwar', localX: -29052, localZ: 8524, zoomDist: 2400 },
  { id: 'city_ramkund', label: 'Ramkund / Godavari Ghats', localX: -85, localZ: 8, zoomDist: 550 },
  { id: 'city_panchavati', label: 'Panchavati / Kalaram Mandir', localX: 180, localZ: 28, zoomDist: 550 },
  { id: 'city_tapovan', label: 'Tapovan Sadhugram', localX: 2186, localZ: -103, zoomDist: 900 },
  { id: 'city_dwarka', label: 'Dwarka Circle Interchange', localX: 374, localZ: 1495, zoomDist: 850 },
  { id: 'city_shalimar', label: 'Shalimar / Old Nashik', localX: -704, localZ: 733, zoomDist: 850 },
];

export const DISTRICT_JUMP_TARGETS: JumpTarget[] = [
  { id: 'ramkund', label: 'Ramkund (Origin)', localX: -85, localZ: 8, zoomDist: 280 },
  { id: 'panchavati', label: 'Panchavati Bazaar', localX: 60, localZ: -49, zoomDist: 280 },
  { id: 'kapaleshwar', label: 'Kapaleshwar Mandir', localX: -35, localZ: -120, zoomDist: 260 },
  { id: 'kalaram', label: 'Kalaram Mandir', localX: 180, localZ: 28, zoomDist: 280 },
  { id: 'ahilya_bridge', label: 'Ahilyabai Holkar Bridge (L1)', localX: -302, localZ: -68, zoomDist: 240 },
  { id: 'gadge_bridge', label: 'Gadge Maharaj Bridge (L1)', localX: -18, localZ: 320, zoomDist: 240 },
  { id: 'sita_gufa', label: 'Sita Gufa', localX: 279, localZ: -56, zoomDist: 260 },
];

export const OVERVIEW_JUMP_TARGETS: JumpTarget[] = [
  { id: 'ov_full', label: 'Full Corridor (Nashik ↔ Trimbak)', localX: -10500, localZ: 4500, zoomDist: 44000 },
  { id: 'ov_panchavati', label: 'Panchavati / Ramkund', localX: 0, localZ: 0, zoomDist: 9000 },
  { id: 'ov_dwarka', label: 'Dwarka Circle', localX: 374, localZ: 1495, zoomDist: 8500 },
  { id: 'ov_tapovan', label: 'Tapovan', localX: 2178, localZ: -115, zoomDist: 8500 },
  { id: 'ov_nashik_road', label: 'Nashik Road Station', localX: 5037, localZ: 6581, zoomDist: 9500 },
  { id: 'ov_anjaneri', label: 'Anjaneri Hill', localX: -23310, localZ: 9255, zoomDist: 13000 },
  { id: 'ov_trimbak', label: 'Trimbakeshwar Town', localX: -27619, localZ: 7728, zoomDist: 11000 },
  { id: 'ov_gangadwar', label: 'Ganga Dwar (Brahmagiri)', localX: -29052, localZ: 8524, zoomDist: 11000 },
];

/**
 * Pure Geospatial 3D Map Explorer supporting:
 * - Top-Down Inspection Mode (pan / tilt / rotate / zoom / UTM 43N cursor readout)
 * - Third-Person Walking Mode (Rapier collisions against extruded OSM footprints)
 * - Live dataset switching (Panchavati/Ramkund 1:1 <-> Nashik–Trimbak 1:5 overview)
 * - Configurable WORLD_SCALE (e.g. 0.1 = 1:10, 0.2 = 1:5, 0.5 = 1:2, 1.0 = 1:1)
 */
export class MapExplorer {
  readonly canvas: HTMLCanvasElement;
  readonly labelLayer: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  world: GeoWorld | null = null;
  readonly bus = new CitilincBusSystem();
  alignmentReport: AlignmentReport | null = null;
  datasetId: WorldDatasetId = 'nashik_city';
  worldScale = 1.0;
  viewMode: ViewMode = 'topdown';
  layers: LayerVisibility = {
    terrain: true,
    roads: true,
    bridgesTunnels: true,
    buildings: true,
    water: true,
    greenSpaces: true,
    railways: true,
    landmarks: true,
    grid: true,
    proposed2027: false,
    citilinc: true,
    coverage: false,
    pilgrimageCorridor: true,
  };

  // Top-down / orbit camera state
  private target = new THREE.Vector3(0, 0, 0);
  private camYaw = 0.0;
  private camPitch = 1.28; // near top-down inspection angle
  private camDist = 780;

  // Walker state (third-person mode)
  private walkerGroup = new THREE.Group();
  private walkerX = -65;
  private walkerZ = 15;
  private walkerYaw = Math.PI * 0.5;
  private walkCamYaw = -Math.PI * 0.5;
  private walkCamPitch = 0.34;
  private walkCamDist = 20;

  // Physics (district walking collision)
  private rapier: typeof RAPIER | null = null;
  private physicsWorld: RAPIER.World | null = null;
  private walkerBody: RAPIER.RigidBody | null = null;
  private walkerCol: RAPIER.Collider | null = null;
  private charCtrl: RAPIER.KinematicCharacterController | null = null;

  // Input state
  private keys = new Set<string>();
  touchMove = { x: 0, y: 0 };
  private pointerMode: 'none' | 'pan' | 'rotate' = 'none';
  private lastPtrX = 0;
  private lastPtrY = 0;
  private cursorNdc = new THREE.Vector2(0, 0);
  private hasCursor = false;
  private raycaster = new THREE.Raycaster();
  private lastCursorReadout: ExplorerTelemetry['cursor'] = null;

  // Projected 3D->2D HTML labels
  private labelEls: Array<{ meta: WorldLabel; el: HTMLElement; pil?: PilgrimageLocation }> = [];
  activeLabelCategories = new Set<string>([
    'temple', 'ghat', 'akhada', 'sadhugram', 'transport', 'river', 'hill', 'hospital', 'police', 'parking', 'facility',
  ]);
  corridorFlyActive = false;
  private corridorFlyProgress = 0;
  busCameraMode: BusCameraMode = 'seat';

  private rafId = 0;
  private lastTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private telTimer = 0;

  onTelemetry?: (t: ExplorerTelemetry) => void;
  onWorldLoaded?: (datasetId: WorldDatasetId, worldScale: number, world: GeoWorld) => void;
  onBuildingSelected?: (info: BuildingInspectionInfo | null) => void;
  onLocationSelected?: (loc: PilgrimageLocation) => void;
  onBusSelected?: (bus: BusVehicleState) => void;
  private downPtrX = 0;
  private downPtrY = 0;

  constructor(canvas: HTMLCanvasElement, labelLayer: HTMLElement) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 22000);

    this.setupLighting();
    this.setupWalkerMesh();
    this.bindEvents();
    this.handleResize();
  }

  private setupLighting(): void {
    this.scene.background = new THREE.Color(0xcde2f0);
    this.scene.fog = new THREE.FogExp2(0xdfe7eb, 0.00022);

    const hemi = new THREE.HemisphereLight(0xfff7e6, 0x8b7e6a, 0.96);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe7c2, 1.35);
    sun.position.set(420, 680, 320);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const d = 380;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 100;
    sun.shadow.camera.far = 1800;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0x9bd2e8, 0.35);
    fill.position.set(-400, 220, -350);
    this.scene.add(fill);
  }

  private setupWalkerMesh(): void {
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.4, 0.95, 4, 8),
      new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.72 }),
    );
    body.position.y = 0.9;
    body.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.8 }),
    );
    head.position.y = 1.72;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.82, 24),
      new THREE.MeshBasicMaterial({ color: 0xd97706, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.28;
    this.walkerGroup.add(body, head, ring);
    this.walkerGroup.visible = false;
    this.scene.add(this.walkerGroup);
  }

  async init(): Promise<void> {
    await RAPIER.init();
    this.rapier = RAPIER;

    const repRes = await fetch('./assets/world/alignment_report.json');
    if (repRes.ok) {
      this.alignmentReport = (await repRes.json()) as AlignmentReport;
    }

    await this.bus.load();
    this.scene.add(this.bus.group);
    await this.loadDataset('nashik_city', DEFAULT_WORLD_SCALE.nashik_city);

    (window as unknown as Record<string, unknown>).__openKumbhMap = {
      getState: () => ({
        datasetId: this.datasetId,
        worldScale: this.worldScale,
        viewMode: this.viewMode,
        layers: { ...this.layers },
        fps: Math.round(this.currentFps),
        activeChunks: this.world?.activeChunkCount ?? 0,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        targetUtm43N: worldToUtm43N(this.target.x, this.target.z, this.worldScale),
        walkerUtm43N: worldToUtm43N(this.walkerX, this.walkerZ, this.worldScale),
      }),
    };
  }

  async loadDataset(datasetId: WorldDatasetId, scaleOverride?: number): Promise<void> {
    const newScale = scaleOverride ?? DEFAULT_WORLD_SCALE[datasetId];
    if (this.world) {
      this.scene.remove(this.world.root);
      this.world.dispose();
      this.world = null;
    }
    this.clearLabels();

    this.datasetId = datasetId;
    this.worldScale = newScale;
    this.world = await GeoWorld.load(datasetId, newScale);
    this.scene.add(this.world.root);
    this.world.applyLayerVisibility(this.layers);

    // Adjust fog & camera clipping cleanly for scale
    if (datasetId === 'nashik_trimbakeshwar_overview') {
      this.scene.fog = new THREE.FogExp2(0xdce6ed, 0.000045 / Math.max(0.15, newScale / 0.2));
      this.camera.near = 2;
      this.camera.far = Math.max(16000, 65000 * newScale);
      this.camera.updateProjectionMatrix();
      this.target.set(-10500 * newScale, 0, 4500 * newScale);
      this.camYaw = 0;
      this.camPitch = 1.05;
      this.camDist = 36000 * newScale;
      this.walkerX = 0;
      this.walkerZ = 0;
      this.walkCamDist = 110 * Math.max(0.4, newScale / 0.2);
      this.walkerGroup.scale.setScalar(Math.max(4, 18 * newScale / 0.2));
      this.bus.attachToWorld(this.world);
      this.bus.group.visible = this.layers.citilinc;
      this.buildPhysics(false);
    } else if (datasetId === 'nashik_city') {
      this.scene.fog = new THREE.FogExp2(0xdce6ed, 0.000018 / Math.max(0.3, newScale));
      this.camera.near = 2;
      this.camera.far = Math.max(45000, 75000 * newScale);
      this.camera.updateProjectionMatrix();
      this.target.set(-11000 * newScale, 0, 3500 * newScale);
      this.camYaw = 0;
      this.camPitch = 1.12;
      this.camDist = 26000 * newScale;
      this.walkerX = -65 * newScale;
      this.walkerZ = 15 * newScale;
      this.walkCamDist = 20 * Math.max(0.5, newScale);
      this.walkerGroup.scale.setScalar(Math.max(0.6, newScale));
      this.bus.attachToWorld(this.world);
      this.bus.group.visible = this.layers.citilinc;
      this.buildPhysics(false);
    } else {
      this.scene.fog = new THREE.FogExp2(0xe3e7ea, 0.00038 / Math.max(0.3, newScale));
      this.camera.near = 0.4;
      this.camera.far = 4500;
      this.camera.updateProjectionMatrix();
      this.target.set(-60 * newScale, 0, 10 * newScale);
      this.camYaw = 0;
      this.camPitch = 1.24;
      this.camDist = 820 * newScale;
      this.walkerX = -65 * newScale;
      this.walkerZ = 15 * newScale;
      this.walkCamDist = 18 * Math.max(0.5, newScale);
      this.walkerGroup.scale.setScalar(Math.max(0.6, newScale));
      this.bus.group.visible = false;
      if (this.viewMode === 'bus') this.viewMode = 'topdown';
      this.buildPhysics(true);
    }

    this.rebuildLabels();
    this.walkerGroup.visible = this.viewMode === 'walk';
    this.onWorldLoaded?.(datasetId, newScale, this.world);
  }

  private buildPhysics(withBuildings: boolean): void {
    if (!this.rapier || !this.world) return;
    this.physicsWorld = new this.rapier.World({ x: 0, y: -9.81, z: 0 });
    if (withBuildings) {
      for (const b of this.world.buildingAabbs) {
        const hx = Math.max(0.5, (b.maxX - b.minX) * 0.46);
        const hz = Math.max(0.5, (b.maxZ - b.minZ) * 0.46);
        const hy = Math.max(2.0, b.maxY * 0.5);
        this.physicsWorld.createCollider(
          this.rapier.ColliderDesc.cuboid(hx, hy, hz).setTranslation(
            (b.minX + b.maxX) * 0.5,
            hy,
            (b.minZ + b.maxZ) * 0.5,
          ),
        );
      }
    }
    const y = this.world.getHeightWorld(this.walkerX, this.walkerZ) + 1.0;
    this.walkerBody = this.physicsWorld.createRigidBody(
      this.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(this.walkerX, y, this.walkerZ),
    );
    this.walkerCol = this.physicsWorld.createCollider(
      this.rapier.ColliderDesc.capsule(0.45, 0.45),
      this.walkerBody,
    );
    this.charCtrl = this.physicsWorld.createCharacterController(0.08);
  }

  setViewMode(mode: ViewMode): void {
    if (mode === 'bus' && this.datasetId === 'district_panchavati') {
      void this.loadDataset('nashik_city', DEFAULT_WORLD_SCALE.nashik_city).then(() => {
        this.viewMode = 'bus';
        this.bus.setActive(true);
        this.bus.group.visible = true;
      });
      return;
    }
    this.viewMode = mode;
    this.bus.setActive(mode === 'bus');
    this.walkerGroup.visible = mode === 'walk';
    if (mode === 'bus') {
      this.camera.near = 0.15;
      this.camera.updateProjectionMatrix();
    } else {
      this.camera.near = this.datasetId === 'district_panchavati' ? 0.4 : 2;
      this.camera.updateProjectionMatrix();
    }
    if (mode === 'walk') {
      // Snap walker near current inspection target if inside bounds
      if (this.world) {
        const b = this.world.manifest.bounds;
        this.walkerX = Math.max(b.minX * this.worldScale * 0.9, Math.min(b.maxX * this.worldScale * 0.9, this.target.x));
        this.walkerZ = Math.max(b.minZ * this.worldScale * 0.9, Math.min(b.maxZ * this.worldScale * 0.9, this.target.z));
        if (this.walkerBody) {
          this.walkerBody.setTranslation(
            { x: this.walkerX, y: this.world.getHeightWorld(this.walkerX, this.walkerZ) + 1.0, z: this.walkerZ },
            true,
          );
        }
      }
    } else if (mode === 'topdown') {
      this.target.set(this.walkerX, 0, this.walkerZ);
    }
  }

  setLayers(next: LayerVisibility): void {
    this.layers = { ...next };
    this.world?.applyLayerVisibility(this.layers);
    this.bus.group.visible = this.datasetId !== 'district_panchavati' && this.layers.citilinc;
  }

  boardBus(busId?: string): void {
    if (busId) this.bus.selectBus(busId);
    const b = this.bus.getSelectedBus();
    if (!b) return;
    this.bus.boardedBusId = b.busId;
    this.corridorFlyActive = false;
    this.setViewMode('bus');
    this.onBusSelected?.(b);
  }

  exitBus(): void {
    const b = this.bus.getSelectedBus();
    this.bus.boardedBusId = null;
    if (b) {
      this.target.set(b.x, 0, b.z);
      this.camDist = 180 * this.worldScale;
    }
    this.setViewMode('topdown');
  }

  setBusCameraMode(mode: BusCameraMode): void {
    this.busCameraMode = mode;
    if (this.viewMode !== 'bus') this.boardBus();
  }

  resetCamera(): void {
    const s = this.worldScale;
    if (this.datasetId === 'nashik_trimbakeshwar_overview') {
      this.target.set(-10500 * s, 0, 4500 * s);
      this.camDist = 36000 * s;
      this.camPitch = 1.05;
    } else if (this.datasetId === 'nashik_city') {
      this.target.set(-11000 * s, 0, 3500 * s);
      this.camDist = 26000 * s;
      this.camPitch = 1.12;
    } else {
      this.target.set(-60 * s, 0, 10 * s);
      this.camDist = 820 * s;
      this.camPitch = 1.24;
    }
    this.camYaw = 0;
  }

  jumpTo(t: JumpTarget): void {
    this.target.set(t.localX * this.worldScale, 0, t.localZ * this.worldScale);
    this.camDist = t.zoomDist * this.worldScale;
    this.walkerX = this.target.x;
    this.walkerZ = this.target.z;
    if (this.world && this.walkerBody) {
      this.walkerBody.setTranslation(
        { x: this.walkerX, y: this.world.getHeightWorld(this.walkerX, this.walkerZ) + 1.0, z: this.walkerZ },
        true,
      );
    }
  }

  private clearLabels(): void {
    this.labelLayer.innerHTML = '';
    this.labelEls = [];
  }

  flyToLocation(loc: PilgrimageLocation): void {
    this.corridorFlyActive = false;
    this.viewMode = 'topdown';
    const s = this.worldScale;
    this.target.set(loc.localX * s, 0, loc.localZ * s);
    this.camDist = (loc.id === 'trimbakeshwar_jyotirlinga' ? 280 : loc.minZoomLevel === 1 ? 650 : 480) * s;
    this.camPitch = 0.92;
    this.onLocationSelected?.(loc);
  }

  toggleCorridorFly(): boolean {
    this.corridorFlyActive = !this.corridorFlyActive;
    if (this.corridorFlyActive) {
      this.viewMode = 'topdown';
      this.corridorFlyProgress = 0;
      this.camDist = 1400 * this.worldScale;
      this.camPitch = 0.85;
    }
    return this.corridorFlyActive;
  }

  setLabelCategories(cats: Set<string>): void {
    this.activeLabelCategories = cats;
  }

  private rebuildLabels(): void {
    this.clearLabels();
    if (!this.world) return;
    const s = this.worldScale;

    if (this.world.pilgrimageLocations.length > 0) {
      for (const pil of this.world.pilgrimageLocations) {
        const el = document.createElement('div');
        el.className = `map-label clickable cat-${pil.category}${pil.status === 'proposed' ? ' proposed' : ''}`;
        el.textContent = pil.name;
        el.title = `${pil.name} (${pil.category})`;
        el.style.pointerEvents = 'auto';
        el.style.cursor = 'pointer';
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.flyToLocation(pil);
        });
        this.labelLayer.appendChild(el);
        const wx = pil.localX * s;
        const wz = pil.localZ * s;
        const wy = this.world.getHeightWorld(wx, wz) + (pil.minZoomLevel === 1 ? 24 : 14) * s;
        this.labelEls.push({
          meta: { name: pil.name, category: pil.category, pos: new THREE.Vector3(wx, wy, wz), isProposed: pil.status === 'proposed' },
          el,
          pil,
        });
      }
      return;
    }

    for (const meta of this.world.labels) {
      const el = document.createElement('div');
      el.className = meta.isProposed
        ? 'map-label proposed'
        : meta.isCrossing
          ? 'map-label crossing'
          : meta.category === 'bridge'
            ? 'map-label bridge'
            : 'map-label';
      el.textContent = meta.name;
      this.labelLayer.appendChild(el);
      this.labelEls.push({ meta, el });
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => this.handleResize());

    window.addEventListener('keydown', (e) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT' || tgt.tagName === 'TEXTAREA')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.pointerMode = 'none';
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      this.downPtrX = e.clientX;
      this.downPtrY = e.clientY;
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;
      if (this.viewMode === 'walk' || e.button === 2 || e.shiftKey) {
        this.pointerMode = 'rotate';
      } else {
        this.pointerMode = 'pan';
      }
    });
    window.addEventListener('pointermove', (e) => {
      this.cursorNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.cursorNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
      this.hasCursor = true;

      if (this.pointerMode === 'none') return;
      const dx = e.clientX - this.lastPtrX;
      const dy = e.clientY - this.lastPtrY;
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;

      if (this.viewMode === 'walk') {
        this.walkCamYaw -= dx * 0.0055;
        this.walkCamPitch = Math.max(0.14, Math.min(0.95, this.walkCamPitch + dy * 0.0045));
      } else if (this.pointerMode === 'rotate') {
        this.camYaw -= dx * 0.006;
        this.camPitch = Math.max(0.28, Math.min(1.52, this.camPitch + dy * 0.005));
      } else {
        // Pan proportional to camera distance along rotated camera ground axes
        const panSpeed = this.camDist * 0.0014;
        const cos = Math.cos(this.camYaw);
        const sin = Math.sin(this.camYaw);
        this.target.x -= (dx * cos + dy * sin) * panSpeed;
        this.target.z -= (-dx * sin + dy * cos) * panSpeed;
      }
    });
    window.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - this.downPtrX, e.clientY - this.downPtrY);
      const wasPanOrClick = this.pointerMode !== 'none' && moved < 5 && e.button === 0 && e.target === this.canvas;
      this.pointerMode = 'none';
      if (wasPanOrClick && this.world) {
        this.raycaster.setFromCamera(this.cursorNdc, this.camera);
        const hits = this.raycaster.intersectObjects(
          [...this.world.buildingsGroup.children, ...this.world.terrainGroup.children],
          false,
        );
        if (hits.length > 0) {
          const p = hits[0].point;
          const busHit = this.layers.citilinc ? this.bus.pickBusAt(p.x, p.z) : null;
          if (busHit) {
            this.bus.selectBus(busHit.busId);
            this.onBusSelected?.(busHit);
            return;
          }
          const info = this.world.pickBuildingAt(p.x, p.z);
          this.onBuildingSelected?.(info);
        }
      }
    });
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        const factor = e.deltaY > 0 ? 1.12 : 0.89;
        if (this.viewMode === 'walk') {
          this.walkCamDist = Math.max(6, Math.min(350, this.walkCamDist * factor));
        } else {
          const minD = this.datasetId === 'nashik_trimbakeshwar_overview' ? 400 * this.worldScale : 60 * this.worldScale;
          const maxD =
            this.datasetId === 'nashik_trimbakeshwar_overview'
              ? 62000 * this.worldScale
              : this.datasetId === 'nashik_city'
                ? 48000 * this.worldScale
                : 2600 * this.worldScale;
          this.camDist = Math.max(minD, Math.min(maxD, this.camDist * factor));
        }
      },
      { passive: true },
    );
  }

  private handleResize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start(): void {
    this.lastTime = performance.now();
    const loop = (now: number) => {
      this.rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.step(dt);
      this.renderer.render(this.scene, this.camera);
      this.updateLabels();
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.rafId);
  }

  private step(dt: number): void {
    if (!this.world) return;

    // Movement input
    let ix = this.touchMove.x;
    let iy = this.touchMove.y;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iy += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iy -= 1;
    if (this.keys.has('KeyQ')) this.camYaw += dt * 1.4;
    if (this.keys.has('KeyE')) this.camYaw -= dt * 1.4;

    // Advance Citilinc buses along real OSM routes
    if (this.datasetId !== 'district_panchavati') {
      this.bus.step(dt);
    }

    // Stream city tiles around camera target / walker / boarded bus
    if (this.datasetId === 'nashik_city') {
      if (this.corridorFlyActive && this.world.pilgrimageRoutePoints.length >= 2) {
        const pts = this.world.pilgrimageRoutePoints;
        this.corridorFlyProgress = Math.min(1, this.corridorFlyProgress + dt * 0.022);
        const fIdx = this.corridorFlyProgress * (pts.length - 1);
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(pts.length - 1, i0 + 1);
        const t = fIdx - i0;
        const lx = pts[i0][0] * (1 - t) + pts[i1][0] * t;
        const lz = pts[i0][1] * (1 - t) + pts[i1][1] * t;
        this.target.set(lx * this.worldScale, 0, lz * this.worldScale);
        if (this.corridorFlyProgress >= 1) this.corridorFlyActive = false;
      }
      const bTel = this.viewMode === 'bus' ? this.bus.getTelemetry() : null;
      const fx = bTel ? bTel.x : this.viewMode === 'walk' ? this.walkerX : this.target.x;
      const fz = bTel ? bTel.z : this.viewMode === 'walk' ? this.walkerZ : this.target.z;
      void this.world.updateStreaming(fx, fz);
    }

    if (this.viewMode === 'bus' && this.datasetId !== 'district_panchavati') {
      const pose = this.bus.getCameraPose(this.busCameraMode);
      if (pose) {
        this.camera.position.copy(pose.position);
        this.camera.lookAt(pose.lookAt);
      }
    } else if (this.viewMode === 'topdown') {
      if (ix !== 0 || iy !== 0) {
        const sp = this.camDist * 0.72 * dt;
        const sin = Math.sin(this.camYaw);
        const cos = Math.cos(this.camYaw);
        this.target.x += (ix * cos - iy * sin) * sp;
        this.target.z += (-ix * sin - iy * cos) * sp;
      }
      const gy = this.world.getHeightWorld(this.target.x, this.target.z);
      const cx = this.target.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
      const cy = gy + Math.sin(this.camPitch) * this.camDist;
      const cz = this.target.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(this.target.x, gy, this.target.z);
    } else {
      const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const baseSpeed = this.datasetId === 'nashik_trimbakeshwar_overview' ? 420 * this.worldScale : 10.5 * Math.max(0.5, this.worldScale);
      const speed = sprint ? baseSpeed * 2.2 : baseSpeed;
      if (ix !== 0 || iy !== 0) {
        const mag = Math.hypot(ix, iy);
        ix /= Math.max(1, mag);
        iy /= Math.max(1, mag);
        const fx = -Math.sin(this.walkCamYaw);
        const fz = -Math.cos(this.walkCamYaw);
        const rx = Math.cos(this.walkCamYaw);
        const rz = -Math.sin(this.walkCamYaw);
        const dx = (fx * iy + rx * ix) * speed * dt;
        const dz = (fz * iy + rz * ix) * speed * dt;

        if (this.charCtrl && this.walkerCol && this.datasetId === 'district_panchavati') {
          this.charCtrl.computeColliderMovement(this.walkerCol, { x: dx, y: 0, z: dz });
          const mv = this.charCtrl.computedMovement();
          this.walkerX += mv.x;
          this.walkerZ += mv.z;
        } else {
          this.walkerX += dx;
          this.walkerZ += dz;
        }
        this.walkerYaw = Math.atan2(dx, dz);
      }
      const gy = this.world.getHeightWorld(this.walkerX, this.walkerZ);
      if (this.walkerBody && this.physicsWorld) {
        this.walkerBody.setNextKinematicTranslation({ x: this.walkerX, y: gy + 1.0, z: this.walkerZ });
        this.physicsWorld.step();
      }
      this.walkerGroup.position.set(this.walkerX, gy, this.walkerZ);
      this.walkerGroup.rotation.y = this.walkerYaw;

      const ox = Math.sin(this.walkCamYaw) * Math.cos(this.walkCamPitch) * this.walkCamDist;
      const oy = Math.sin(this.walkCamPitch) * this.walkCamDist + (this.datasetId === 'nashik_trimbakeshwar_overview' ? 18 : 2.5);
      const oz = Math.cos(this.walkCamYaw) * Math.cos(this.walkCamPitch) * this.walkCamDist;
      this.camera.position.set(this.walkerX + ox, gy + oy, this.walkerZ + oz);
      this.camera.lookAt(this.walkerX, gy + 1.5, this.walkerZ);
    }

    // FPS & telemetry
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    this.telTimer += dt;
    if (this.telTimer >= 0.14) {
      this.telTimer = 0;
      this.updateCursorTelemetry();
      this.onTelemetry?.({
        fps: Math.round(this.currentFps),
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        activeChunks: this.world.activeChunkCount,
        totalChunks: this.world.totalChunkCount,
        datasetId: this.datasetId,
        worldScale: this.worldScale,
        viewMode: this.viewMode,
        bus: this.datasetId !== 'district_panchavati' ? this.bus.getTelemetry() : null,
        cursor: this.lastCursorReadout,
        playerAslM: this.world.getElevationAslM(this.walkerX, this.walkerZ),
      });
    }
  }

  private updateCursorTelemetry(): void {
    if (!this.world || !this.hasCursor) return;
    this.raycaster.setFromCamera(this.cursorNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.world.terrainGroup.children, false);
    if (hits.length > 0) {
      const p = hits[0].point;
      const utm = worldToUtm43N(p.x, p.z, this.worldScale);
      const ll = worldToWgs84(p.x, p.z, this.worldScale);
      this.lastCursorReadout = {
        easting: utm.easting,
        northing: utm.northing,
        lon: ll.lon,
        lat: ll.lat,
        aslM: this.world.getElevationAslM(p.x, p.z),
      };
    }
  }

  private updateLabels(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const proj = new THREE.Vector3();

    // Sort by display priority so canonical hubs & bridges win over dense minor labels
    const priorityOf = (m: WorldLabel): number => {
      if (m.isProposed) return 100;
      if (m.category === 'bridge') return 90;
      if (/^(ramkund|panchavati|dwarka|nashik road|trimbak|anjaneri|ganga dwar|tapovan|kalaram)/i.test(m.name)) {
        return 80;
      }
      if (m.isCrossing) return 50;
      return 30;
    };

    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const seenNames = new Set<string>();
    const candidates: Array<{ el: HTMLElement; meta: WorldLabel; x: number; y: number; prio: number }> = [];

    const zoomLevel = this.camDist > 7500 ? 1 : this.camDist > 1800 ? 2 : 3;

    for (const { meta, el, pil } of this.labelEls) {
      const visibleLayer = meta.isProposed
        ? this.layers.proposed2027
        : meta.isCrossing
          ? this.layers.bridgesTunnels
          : this.layers.landmarks;
      if (!visibleLayer) {
        el.style.display = 'none';
        continue;
      }
      if (pil) {
        if (pil.minZoomLevel > zoomLevel || !this.activeLabelCategories.has(pil.category)) {
          el.style.display = 'none';
          continue;
        }
      }
      proj.copy(meta.pos).project(this.camera);
      if (proj.z < -1 || proj.z > 1) {
        el.style.display = 'none';
        continue;
      }
      const x = (proj.x * 0.5 + 0.5) * w;
      const y = (-proj.y * 0.5 + 0.5) * h;
      if (x < -80 || x > w + 80 || y < -30 || y > h + 30) {
        el.style.display = 'none';
        continue;
      }
      candidates.push({ el, meta, x, y, prio: priorityOf(meta) });
    }

    candidates.sort((a, b) => b.prio - a.prio);

    for (const c of candidates) {
      const normName = c.meta.name.toLowerCase().trim();
      // Deduplicate identical landmark names when zoomed out (e.g. duplicate Nashik Road stops)
      if (!c.meta.isProposed && seenNames.has(normName)) {
        c.el.style.display = 'none';
        continue;
      }

      const estW = Math.min(220, Math.max(66, c.meta.name.length * 6.4 + 14));
      const estH = 22;
      const box = {
        x1: c.x - estW * 0.5 - 4,
        y1: c.y - estH - 4,
        x2: c.x + estW * 0.5 + 4,
        y2: c.y + 4,
      };
      const overlaps = placed.some(
        (p) => box.x1 < p.x2 && box.x2 > p.x1 && box.y1 < p.y2 && box.y2 > p.y1,
      );
      if (overlaps) {
        c.el.style.display = 'none';
        continue;
      }
      seenNames.add(normName);
      placed.push(box);
      c.el.style.display = 'block';
      c.el.style.transform = `translate(-50%, -100%) translate(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px)`;
    }
  }
}
