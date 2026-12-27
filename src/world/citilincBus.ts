import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GeoWorld } from './geoWorld';

export interface CitilincStop {
  id: string;
  name: string;
  x: number;
  z: number;
  snapErrorM: number;
}

export interface CitilincRouteStop {
  stopId: string;
  name: string;
  distM: number;
  x: number;
  z: number;
}

export interface CitilincRoute {
  id: string;
  name: string;
  color: string;
  realLengthKm: number;
  stops: CitilincRouteStop[];
  points: [number, number][];
}

export interface CitilincDataset {
  source: string;
  stops: CitilincStop[];
  routes: CitilincRoute[];
}

export interface BusTelemetry {
  active: boolean;
  routeId: string;
  routeName: string;
  progressPct: number;
  distanceRealKm: number;
  totalRealKm: number;
  scaledKm: number;
  speedRealKmh: number;
  multiplier: number;
  nextStop: string;
  aslM: number;
  paused: boolean;
  reversed: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface ArcSample {
  cumM: number[];
  totalM: number;
  points: [number, number][];
}

function buildArcSample(points: [number, number][]): ArcSample {
  const cumM: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    cumM.push(total);
  }
  return { cumM, totalM: total, points };
}

/**
 * Renders real OSM Citilinc bus routes (C1, C2, C3), stop beacons,
 * and an animated/rideable Citilinc bus following real UTM 43N roads & DEM elevation.
 */
export class CitilincBusSystem {
  readonly group = new THREE.Group();
  readonly busGroup = new THREE.Group();
  dataset: CitilincDataset | null = null;

  private arcs = new Map<string, ArcSample>();
  private routeMeshes = new Map<string, THREE.Mesh>();
  private activeRouteId = 'C1';
  private distAlongM = 0;
  private reversed = false;
  private paused = false;
  private speedMult = 3; // Express default so transfers feel snappy
  private busActive = false;
  private worldScale = 0.2;
  private world: GeoWorld | null = null;

  private busX = 0;
  private busY = 0;
  private busZ = 0;
  private busYaw = 0;

  constructor() {
    this.group.name = 'citilinc_routes';
    this.busGroup.name = 'citilinc_bus';
    this.group.add(this.busGroup);
  }

  async load(): Promise<CitilincDataset> {
    const res = await fetch('./assets/world/overview/citilinc_routes.json');
    if (!res.ok) throw new Error(`Failed to load citilinc_routes.json (${res.status})`);
    const data = (await res.json()) as CitilincDataset;
    this.dataset = data;
    this.arcs.clear();
    for (const r of data.routes) {
      this.arcs.set(r.id, buildArcSample(r.points));
    }
    await this.buildBusMesh();
    return data;
  }

  private async buildBusMesh(): Promise<void> {
    this.busGroup.clear();
    const loader = new GLTFLoader();
    try {
      const gltf = await loader.loadAsync('./assets/models/city_bus_placeholder.glb');
      const obj = gltf.scene;
      obj.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          const m = c as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          // Give Citilinc teal-blue body tint if pale
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat && mat.color && mat.color.r > 0.65 && mat.color.g > 0.65 && mat.color.b > 0.65) {
            m.material = mat.clone();
            (m.material as THREE.MeshStandardMaterial).color.set(0x0d9488);
          }
        }
      });
      this.busGroup.add(obj);
    } catch {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 3.0, 9.5),
        new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.45, flatShading: true }),
      );
      body.position.y = 1.6;
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(2.68, 0.55, 9.6),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 }),
      );
      stripe.position.y = 1.3;
      this.busGroup.add(body, stripe);
    }

    // Floating teal locator chevron visible from high overview zoom
    const beacon = new THREE.Mesh(
      new THREE.ConeGeometry(2.8, 6.2, 6),
      new THREE.MeshStandardMaterial({ color: 0x14b8a6, emissive: 0x0f766e, emissiveIntensity: 0.7 }),
    );
    beacon.rotation.x = Math.PI;
    beacon.position.y = 11;
    beacon.name = 'bus_beacon';
    this.busGroup.add(beacon);
  }

  attachToWorld(world: GeoWorld): void {
    this.world = world;
    this.worldScale = world.worldScale;
    this.rebuildRoutesAndStops();
    this.placeBusOnRoute(0);
    // Scale bus cleanly to highway corridor proportions so it rides crisply without clipping
    const visualScale = Math.max(2.0, 6.2 * (this.worldScale / 0.2));
    this.busGroup.scale.setScalar(Math.min(9.5, visualScale));
  }

  private rebuildRoutesAndStops(): void {
    // Clear previous meshes except busGroup
    for (const child of [...this.group.children]) {
      if (child !== this.busGroup) {
        this.group.remove(child);
        if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
      }
    }
    this.routeMeshes.clear();
    if (!this.dataset || !this.world) return;

    const s = this.worldScale;
    for (const route of this.dataset.routes) {
      const verts: number[] = [];
      const hw = route.id === this.activeRouteId ? Math.max(28 * s, 12) : Math.max(22 * s, 9.5);
      for (let i = 0; i < route.points.length - 1; i++) {
        const ax = route.points[i][0] * s;
        const az = route.points[i][1] * s;
        const bx = route.points[i + 1][0] * s;
        const bz = route.points[i + 1][1] * s;
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 0.1) continue;
        const nx = (-dz / len) * hw;
        const nz = (dx / len) * hw;
        const yOff = route.id === this.activeRouteId ? 11.5 : 8.2;
        const ay = this.world.getHeightWorld(ax, az) + yOff;
        const by = this.world.getHeightWorld(bx, bz) + yOff;
        verts.push(
          ax + nx, ay, az + nz,
          bx + nx, by, bz + nz,
          ax - nx, ay, az - nz,
          ax - nx, ay, az - nz,
          bx + nx, by, bz + nz,
          bx - nx, by, bz - nz,
        );
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.computeVertexNormals();
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(route.color),
        transparent: true,
        opacity: route.id === this.activeRouteId ? 0.96 : 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(g, mat);
      this.routeMeshes.set(route.id, mesh);
      this.group.add(mesh);
    }

    // Stop shelter cylinders
    const stopR = Math.max(18 * s, 10);
    const stopGeo = new THREE.CylinderGeometry(stopR, stopR * 1.15, Math.max(24 * s, 14), 10);
    const stopMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x0d9488,
      emissiveIntensity: 0.45,
      flatShading: true,
    });
    const inst = new THREE.InstancedMesh(stopGeo, stopMat, this.dataset.stops.length);
    const dummy = new THREE.Object3D();
    this.dataset.stops.forEach((st, i) => {
      const wx = st.x * s;
      const wz = st.z * s;
      const wy = this.world!.getHeightWorld(wx, wz) + 12;
      dummy.position.set(wx, wy, wz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
  }

  selectRoute(routeId: string): void {
    if (!this.arcs.has(routeId)) return;
    this.activeRouteId = routeId;
    this.distAlongM = 0;
    this.reversed = false;
    this.paused = false;
    this.rebuildRoutesAndStops();
    this.placeBusOnRoute(0);
  }

  setActive(active: boolean): void {
    this.busActive = active;
    this.busGroup.visible = true;
  }

  togglePause(): boolean {
    this.paused = !this.paused;
    return this.paused;
  }

  toggleReverse(): boolean {
    this.reversed = !this.reversed;
    return this.reversed;
  }

  setSpeedMultiplier(mult: number): void {
    this.speedMult = mult;
  }

  getActiveRoute(): CitilincRoute | undefined {
    return this.dataset?.routes.find((r) => r.id === this.activeRouteId);
  }

  step(dt: number): void {
    const arc = this.arcs.get(this.activeRouteId);
    if (!arc || !this.world) return;

    if (!this.paused) {
      // Base cruising speed 54 km/h (15 m/s) in REAL metres multiplied by speedMult * fast corridor compression
      const realSpeedMps = 15.0 * this.speedMult * (this.busActive ? 1.0 : 0.85);
      const dir = this.reversed ? -1 : 1;
      this.distAlongM += dir * realSpeedMps * dt * 2.4;
      if (this.distAlongM >= arc.totalM) {
        this.distAlongM = arc.totalM;
        this.reversed = true;
      } else if (this.distAlongM <= 0) {
        this.distAlongM = 0;
        this.reversed = false;
      }
    }
    this.placeBusOnRoute(this.distAlongM);
  }

  private placeBusOnRoute(distM: number): void {
    const arc = this.arcs.get(this.activeRouteId);
    if (!arc || !this.world) return;
    const clamped = Math.max(0, Math.min(arc.totalM, distM));
    let idx = 0;
    while (idx < arc.cumM.length - 2 && arc.cumM[idx + 1] < clamped) idx++;
    const segStart = arc.cumM[idx];
    const segLen = Math.max(0.001, arc.cumM[idx + 1] - segStart);
    const t = Math.max(0, Math.min(1, (clamped - segStart) / segLen));

    const [ax, az] = arc.points[idx];
    const [bx, bz] = arc.points[idx + 1];
    const lx = ax + (bx - ax) * t;
    const lz = az + (bz - az) * t;

    const s = this.worldScale;
    this.busX = lx * s;
    this.busZ = lz * s;
    this.busY = this.world.getHeightWorld(this.busX, this.busZ) + 4.5;

    const dx = (bx - ax) * (this.reversed ? -1 : 1);
    const dz = (bz - az) * (this.reversed ? -1 : 1);
    this.busYaw = Math.atan2(dx, dz);

    this.busGroup.position.set(this.busX, this.busY, this.busZ);
    this.busGroup.rotation.y = this.busYaw;
  }

  getTelemetry(): BusTelemetry {
    const route = this.getActiveRoute();
    const arc = this.arcs.get(this.activeRouteId);
    const totalRealKm = route?.realLengthKm ?? 0;
    const pct = arc && arc.totalM > 0 ? (this.distAlongM / arc.totalM) * 100 : 0;

    let nextStop = '';
    if (route) {
      if (!this.reversed) {
        nextStop = route.stops.find((st) => st.distM > this.distAlongM + 40)?.name ?? route.stops[route.stops.length - 1].name;
      } else {
        const rev = [...route.stops].reverse();
        nextStop = rev.find((st) => st.distM < this.distAlongM - 40)?.name ?? route.stops[0].name;
      }
    }

    return {
      active: this.busActive,
      routeId: this.activeRouteId,
      routeName: route?.name ?? '',
      progressPct: pct,
      distanceRealKm: this.distAlongM / 1000,
      totalRealKm,
      scaledKm: totalRealKm * this.worldScale,
      speedRealKmh: this.paused ? 0 : Math.round(54 * this.speedMult),
      multiplier: this.speedMult,
      nextStop,
      aslM: this.world ? this.world.getElevationAslM(this.busX, this.busZ) : 567,
      paused: this.paused,
      reversed: this.reversed,
      x: this.busX,
      y: this.busY,
      z: this.busZ,
      yaw: this.busYaw,
    };
  }
}
