import * as THREE from 'three';
import type { GeoWorld } from './geoWorld';

export type BusDataStatus = 'LIVE' | 'DELAYED' | 'SIMULATION' | 'OFFLINE';
export type BusCameraMode = 'seat' | 'windshield' | 'side' | 'rear' | 'follow' | 'aerial';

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

export interface BusVehicleState {
  busId: string;
  fleetNo: string;
  routeId: string;
  routeName: string;
  status: BusDataStatus;
  distAlongM: number;
  reversed: boolean;
  dwellRemainingS: number;
  speedKmh: number;
  nextStop: string;
  etaMin: number;
  progressPct: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  lastUpdatedIso: string;
  mesh: THREE.Group;
}

export interface BusTelemetry {
  active: boolean;
  busId: string;
  fleetNo: string;
  status: BusDataStatus;
  routeId: string;
  routeName: string;
  progressPct: number;
  distanceRealKm: number;
  totalRealKm: number;
  scaledKm: number;
  speedRealKmh: number;
  multiplier: number;
  nextStop: string;
  etaMin: number;
  aslM: number;
  paused: boolean;
  reversed: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Provider-independent GPS adapter contract for future authorised CityLink ITMS / GTFS-RT feeds. */
export interface BusFeedAdapter {
  readonly providerName: string;
  fetchLivePositions(): Promise<Array<{
    busId: string;
    routeId: string;
    lat: number;
    lon: number;
    speedKmh: number;
    bearingDeg: number;
    timestampIso: string;
    status: BusDataStatus;
  }>>;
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

function makeLedSignTexture(routeId: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`CITYLINK ${routeId}`, 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Detailed 3D CityLink Bus (10.8m x 2.55m x 3.15m) with full interior
 * (seats, aisle, handrails, driver cabin, transparent windows) so first-person
 * passenger cameras look directly out into the live 3D Nashik-Trimbakeshwar city.
 */
function createCityLinkBusMesh(routeId: string, isPrimary: boolean): THREE.Group {
  const g = new THREE.Group();
  const tealMat = new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.42, metalness: 0.12 });
  const amberMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.48 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.7 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.7, roughness: 0.3 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.22,
    roughness: 0.1,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Chassis & interior aisle floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.28, 10.8), darkMat);
  floor.position.y = 0.62;
  g.add(floor);

  // Lower body skirt (front, back, left, right)
  const skirtL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 10.8), tealMat);
  skirtL.position.set(-1.21, 1.15, 0);
  const skirtR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 10.8), tealMat);
  skirtR.position.set(1.21, 1.15, 0);
  const frontLower = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.95, 0.2), tealMat);
  frontLower.position.set(0, 1.18, 5.3);
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.35, 0.18), tealMat);
  backWall.position.set(0, 1.9, -5.31);
  g.add(skirtL, skirtR, frontLower, backWall);

  // Amber CityLink livery stripe
  const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 10.82), amberMat);
  stripeL.position.set(-1.22, 1.18, 0);
  const stripeR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 10.82), amberMat);
  stripeR.position.set(1.22, 1.18, 0);
  g.add(stripeL, stripeR);

  // Roof + AC unit + interior ceiling light strip
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.18, 10.8), whiteMat);
  roof.position.set(0, 3.12, 0);
  const acUnit = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.32, 3.4), whiteMat);
  acUnit.position.set(0, 3.36, -0.5);
  const lightStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.04, 8.6),
    new THREE.MeshBasicMaterial({ color: 0xfef3c7 }),
  );
  lightStrip.position.set(0, 3.01, -0.2);
  g.add(roof, acUnit, lightStrip);

  // Window pillars + transparent side windows & front windshield
  for (let zi = -4.8; zi <= 4.8; zi += 1.6) {
    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 0.14), darkMat);
    pL.position.set(-1.21, 2.32, zi);
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 0.14), darkMat);
    pR.position.set(1.21, 2.32, zi);
    g.add(pL, pR);
  }
  const winL = new THREE.Mesh(new THREE.PlaneGeometry(10.2, 1.38), glassMat);
  winL.rotation.y = Math.PI / 2;
  winL.position.set(-1.21, 2.32, 0);
  const winR = new THREE.Mesh(new THREE.PlaneGeometry(10.2, 1.38), glassMat);
  winR.rotation.y = Math.PI / 2;
  winR.position.set(1.21, 2.32, 0);
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 1.38), glassMat);
  windshield.position.set(0, 2.32, 5.38);
  g.add(winL, winR, windshield);

  // Front LED Route Display + Headlights + Side Mirrors
  const ledSign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 0.34),
    new THREE.MeshBasicMaterial({ map: makeLedSignTexture(routeId) }),
  );
  ledSign.position.set(0, 2.92, 5.42);
  const hlMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), hlMat);
  hlL.position.set(-0.92, 0.96, 5.42);
  const hlR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), hlMat);
  hlR.position.set(0.92, 0.96, 5.42);
  const mirL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.18), darkMat);
  mirL.position.set(-1.42, 2.15, 5.2);
  const mirR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.18), darkMat);
  mirR.position.set(1.42, 2.15, 5.2);
  g.add(ledSign, hlL, hlR, mirL, mirR);

  // 6 Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.28, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [
    [-1.18, 3.3], [1.18, 3.3],
    [-1.18, -2.6], [1.18, -2.6],
    [-1.18, -3.7], [1.18, -3.7],
  ]) {
    const w = new THREE.Mesh(wheelGeo, darkMat);
    w.position.set(wx, 0.46, wz);
    g.add(w);
  }

  // Interior: Driver cabin + 2x2 Passenger Seats + Handrails
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.72, 0.65), darkMat);
  dash.position.set(-0.55, 1.15, 4.75);
  const steer = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 6, 14), darkMat);
  steer.rotation.x = Math.PI * 0.32;
  steer.position.set(-0.55, 1.56, 4.45);
  const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.55), seatMat);
  driverSeat.position.set(-0.55, 1.25, 3.85);
  g.add(dash, steer, driverSeat);

  for (let row = 0; row < 6; row++) {
    const sz = 2.6 - row * 1.22;
    for (const sx of [-0.78, 0.78]) {
      const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.52), seatMat);
      seatBase.position.set(sx, 1.02, sz);
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.65, 0.14), seatMat);
      seatBack.position.set(sx, 1.4, sz - 0.22);
      g.add(seatBase, seatBack);
    }
  }
  const railL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 8.2, 6), railMat);
  railL.rotation.x = Math.PI / 2;
  railL.position.set(-0.45, 2.75, -0.3);
  const railR = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 8.2, 6), railMat);
  railR.rotation.x = Math.PI / 2;
  railR.position.set(0.45, 2.75, -0.3);
  g.add(railL, railR);

  // Overhead locator beacon (stronger on primary selected bus)
  const beacon = new THREE.Mesh(
    new THREE.ConeGeometry(isPrimary ? 1.8 : 1.2, isPrimary ? 3.8 : 2.6, 6),
    new THREE.MeshStandardMaterial({
      color: isPrimary ? 0xf59e0b : 0x14b8a6,
      emissive: isPrimary ? 0xd97706 : 0x0f766e,
      emissiveIntensity: 0.75,
    }),
  );
  beacon.rotation.x = Math.PI;
  beacon.position.y = 7.2;
  beacon.name = 'bus_beacon';
  g.add(beacon);

  return g;
}

/**
 * Multi-bus CityLink Fleet & Virtual Passenger Experience.
 * Supports both Nashik City 3D (1:1) and Nashik-Trimbakeshwar Overview (1:5).
 * Clearly labels simulated vehicles as SIMULATION and supports a BusFeedAdapter for live GPS.
 */
export class CitilincBusSystem {
  readonly group = new THREE.Group();
  dataset: CitilincDataset | null = null;
  vehicles: BusVehicleState[] = [];
  selectedBusId = 'CL-101';
  boardedBusId: string | null = null;
  feedAdapter: BusFeedAdapter | null = null;

  private arcs = new Map<string, ArcSample>();
  private routeMeshes = new Map<string, THREE.Mesh>();
  private activeRouteId = 'C1';
  private paused = false;
  private speedMult = 1;
  private busActive = true;
  private worldScale = 1.0;
  private world: GeoWorld | null = null;

  constructor() {
    this.group.name = 'citilinc_routes';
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
    this.spawnFleet();
    return data;
  }

  private spawnFleet(): void {
    for (const v of this.vehicles) {
      this.group.remove(v.mesh);
    }
    this.vehicles = [];
    if (!this.dataset) return;

    const specs: Array<{ id: string; fleet: string; routeId: string; frac: number; rev: boolean }> = [
      { id: 'CL-101', fleet: 'MH-15-CL-101', routeId: 'C1', frac: 0.05, rev: false },
      { id: 'CL-102', fleet: 'MH-15-CL-102', routeId: 'C1', frac: 0.58, rev: true },
      { id: 'CL-103', fleet: 'MH-15-CL-103', routeId: 'C2', frac: 0.12, rev: false },
      { id: 'CL-104', fleet: 'MH-15-CL-104', routeId: 'C2', frac: 0.72, rev: true },
      { id: 'CL-105', fleet: 'MH-15-CL-105', routeId: 'C3', frac: 0.20, rev: false },
      { id: 'CL-106', fleet: 'MH-15-CL-106', routeId: 'C3', frac: 0.80, rev: true },
    ];

    const nowIso = new Date().toISOString();
    for (const sp of specs) {
      const route = this.dataset.routes.find((r) => r.id === sp.routeId);
      const arc = this.arcs.get(sp.routeId);
      if (!route || !arc) continue;
      const mesh = createCityLinkBusMesh(sp.routeId, sp.id === this.selectedBusId);
      mesh.userData.busId = sp.id;
      this.group.add(mesh);

      this.vehicles.push({
        busId: sp.id,
        fleetNo: sp.fleet,
        routeId: sp.routeId,
        routeName: route.name,
        status: 'SIMULATION',
        distAlongM: arc.totalM * sp.frac,
        reversed: sp.rev,
        dwellRemainingS: 0,
        speedKmh: 38,
        nextStop: route.stops[0]?.name ?? '—',
        etaMin: 3,
        progressPct: sp.frac * 100,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        lastUpdatedIso: nowIso,
        mesh,
      });
    }
  }

  attachToWorld(world: GeoWorld): void {
    this.world = world;
    this.worldScale = world.worldScale;
    this.rebuildRoutesAndStops();
    const isCity1to1 = world.datasetId === 'nashik_city';
    const busVisualScale = isCity1to1 ? 1.0 : Math.max(2.0, 6.2 * (this.worldScale / 0.2));
    for (const v of this.vehicles) {
      v.mesh.scale.setScalar(busVisualScale);
      this.placeVehicle(v);
    }
  }

  private rebuildRoutesAndStops(): void {
    const vehicleMeshes = new Set(this.vehicles.map((v) => v.mesh));
    for (const child of [...this.group.children]) {
      if (!vehicleMeshes.has(child as THREE.Group)) {
        this.group.remove(child);
        if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
      }
    }
    this.routeMeshes.clear();
    if (!this.dataset || !this.world) return;

    const s = this.worldScale;
    const isCity = this.world.datasetId === 'nashik_city';
    for (const route of this.dataset.routes) {
      const verts: number[] = [];
      const hw = isCity ? (route.id === this.activeRouteId ? 4.5 : 3.2) : route.id === this.activeRouteId ? Math.max(28 * s, 12) : Math.max(22 * s, 9.5);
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
        const yOff = isCity ? (route.id === this.activeRouteId ? 1.2 : 0.8) : route.id === this.activeRouteId ? 11.5 : 8.2;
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
        opacity: route.id === this.activeRouteId ? 0.9 : 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(g, mat);
      this.routeMeshes.set(route.id, mesh);
      this.group.add(mesh);
    }

    // Stop shelters
    const stopR = isCity ? 3.5 : Math.max(18 * s, 10);
    const stopH = isCity ? 6.0 : Math.max(24 * s, 14);
    const stopGeo = new THREE.CylinderGeometry(stopR, stopR * 1.15, stopH, 10);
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
      const wy = this.world!.getHeightWorld(wx, wz) + stopH * 0.5;
      dummy.position.set(wx, wy, wz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
  }

  selectBus(busId: string): BusVehicleState | null {
    const found = this.vehicles.find((v) => v.busId === busId);
    if (!found) return null;
    this.selectedBusId = found.busId;
    this.activeRouteId = found.routeId;
    this.rebuildRoutesAndStops();
    return found;
  }

  selectRoute(routeId: string): void {
    if (!this.arcs.has(routeId)) return;
    this.activeRouteId = routeId;
    const match = this.vehicles.find((v) => v.routeId === routeId);
    if (match) this.selectedBusId = match.busId;
    this.rebuildRoutesAndStops();
  }

  setSpeedMultiplier(mult: number): void {
    this.speedMult = mult;
  }

  togglePause(): boolean {
    this.paused = !this.paused;
    return this.paused;
  }

  toggleReverse(): boolean {
    const v = this.getSelectedBus();
    if (v) {
      v.reversed = !v.reversed;
      return v.reversed;
    }
    return false;
  }

  setActive(active: boolean): void {
    this.busActive = active;
  }

  getSelectedBus(): BusVehicleState | null {
    return this.vehicles.find((v) => v.busId === this.selectedBusId) ?? this.vehicles[0] ?? null;
  }

  pickBusAt(worldX: number, worldZ: number): BusVehicleState | null {
    const maxDist = this.world?.datasetId === 'nashik_city' ? 28 : 140;
    let best: BusVehicleState | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - worldX, v.z - worldZ);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  findRoutesForDestination(query: string): Array<{ route: CitilincRoute; bus: BusVehicleState | null }> {
    if (!this.dataset) return [];
    const q = query.trim().toLowerCase();
    return this.dataset.routes
      .filter((r) => r.name.toLowerCase().includes(q) || r.stops.some((st) => st.name.toLowerCase().includes(q)))
      .map((route) => ({
        route,
        bus: this.vehicles.find((v) => v.routeId === route.id) ?? null,
      }));
  }

  step(dt: number): void {
    if (!this.world || !this.dataset || this.paused) return;
    const baseSpeedMps = 11.5; // ~41 km/h realistic urban CityLink speed
    const nowIso = new Date().toISOString();

    for (const v of this.vehicles) {
      const arc = this.arcs.get(v.routeId);
      const route = this.dataset.routes.find((r) => r.id === v.routeId);
      if (!arc || !route || arc.totalM <= 0) continue;

      if (v.dwellRemainingS > 0) {
        v.dwellRemainingS = Math.max(0, v.dwellRemainingS - dt);
        v.speedKmh = 0;
        continue;
      }

      const prevDist = v.distAlongM;
      const dir = v.reversed ? -1 : 1;
      v.distAlongM += dir * baseSpeedMps * this.speedMult * dt;
      if (v.distAlongM >= arc.totalM) {
        v.distAlongM = arc.totalM;
        v.reversed = true;
        v.dwellRemainingS = 3.5;
      } else if (v.distAlongM <= 0) {
        v.distAlongM = 0;
        v.reversed = false;
        v.dwellRemainingS = 3.5;
      }

      // Check stop dwell crossing
      for (const st of route.stops) {
        if ((prevDist < st.distM && v.distAlongM >= st.distM) || (prevDist > st.distM && v.distAlongM <= st.distM)) {
          v.dwellRemainingS = 2.8;
          break;
        }
      }

      v.speedKmh = Math.round((baseSpeedMps * 3.6 * this.speedMult) * 10) / 10;
      v.lastUpdatedIso = nowIso;
      this.placeVehicle(v);
    }
  }

  private placeVehicle(v: BusVehicleState): void {
    const arc = this.arcs.get(v.routeId);
    const route = this.dataset?.routes.find((r) => r.id === v.routeId);
    if (!arc || !this.world || !route) return;
    const d = Math.max(0, Math.min(arc.totalM, v.distAlongM));

    let seg = 0;
    while (seg < arc.cumM.length - 2 && arc.cumM[seg + 1] < d) seg++;
    const segStart = arc.cumM[seg];
    const segEnd = arc.cumM[seg + 1];
    const t = segEnd > segStart ? (d - segStart) / (segEnd - segStart) : 0;

    const p0 = arc.points[seg];
    const p1 = arc.points[Math.min(seg + 1, arc.points.length - 1)];
    const lx = p0[0] + (p1[0] - p0[0]) * t;
    const lz = p0[1] + (p1[1] - p0[1]) * t;

    const s = this.worldScale;
    v.x = lx * s;
    v.z = lz * s;
    v.y = this.world.getHeightWorld(v.x, v.z) + (this.world.datasetId === 'nashik_city' ? 0.25 : 2.0);

    const dx = (p1[0] - p0[0]) * (v.reversed ? -1 : 1);
    const dz = (p1[1] - p0[1]) * (v.reversed ? -1 : 1);
    if (Math.hypot(dx, dz) > 0.01) {
      v.yaw = Math.atan2(dx, dz);
    }

    v.mesh.position.set(v.x, v.y, v.z);
    v.mesh.rotation.y = v.yaw;
    v.progressPct = arc.totalM > 0 ? (v.distAlongM / arc.totalM) * 100 : 0;

    const ordered = v.reversed ? [...route.stops].reverse() : route.stops;
    const next = ordered.find((st) => (v.reversed ? st.distM <= v.distAlongM : st.distM >= v.distAlongM)) ?? ordered[ordered.length - 1];
    v.nextStop = next?.name ?? 'Terminal';
    const remM = Math.abs((next?.distM ?? v.distAlongM) - v.distAlongM);
    v.etaMin = Math.max(1, Math.round(remM / (11.5 * 60)));
  }

  getCameraPose(mode: BusCameraMode): { position: THREE.Vector3; lookAt: THREE.Vector3 } | null {
    const v = this.vehicles.find((x) => x.busId === (this.boardedBusId ?? this.selectedBusId)) ?? this.getSelectedBus();
    if (!v) return null;

    const sc = v.mesh.scale.x;
    const fwd = new THREE.Vector3(Math.sin(v.yaw), 0, Math.cos(v.yaw));
    const right = new THREE.Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw));
    const base = new THREE.Vector3(v.x, v.y, v.z);

    if (mode === 'seat') {
      const pos = base.clone().addScaledVector(fwd, 1.1 * sc).addScaledVector(right, 0.72 * sc).add(new THREE.Vector3(0, 1.95 * sc, 0));
      const look = pos.clone().addScaledVector(fwd, 18 * sc).addScaledVector(right, 6 * sc).add(new THREE.Vector3(0, -0.4 * sc, 0));
      return { position: pos, lookAt: look };
    }
    if (mode === 'windshield') {
      const pos = base.clone().addScaledVector(fwd, 3.6 * sc).add(new THREE.Vector3(0, 2.05 * sc, 0));
      const look = pos.clone().addScaledVector(fwd, 45 * sc).add(new THREE.Vector3(0, -1.2 * sc, 0));
      return { position: pos, lookAt: look };
    }
    if (mode === 'side') {
      const pos = base.clone().addScaledVector(fwd, 0.4 * sc).addScaledVector(right, 0.65 * sc).add(new THREE.Vector3(0, 1.95 * sc, 0));
      const look = pos.clone().addScaledVector(right, 28 * sc).addScaledVector(fwd, 4 * sc);
      return { position: pos, lookAt: look };
    }
    if (mode === 'rear') {
      const pos = base.clone().addScaledVector(fwd, -3.4 * sc).add(new THREE.Vector3(0, 2.1 * sc, 0));
      const look = pos.clone().addScaledVector(fwd, 14 * sc).add(new THREE.Vector3(0, -0.3 * sc, 0));
      return { position: pos, lookAt: look };
    }
    if (mode === 'aerial') {
      const dist = this.world?.datasetId === 'nashik_city' ? 220 : 520 * this.worldScale;
      const pos = base.clone().add(new THREE.Vector3(0, dist, dist * 0.45));
      return { position: pos, lookAt: base };
    }
    // exterior follow
    const chase = this.world?.datasetId === 'nashik_city' ? 24 : Math.max(120, 420 * this.worldScale);
    const pos = base.clone().addScaledVector(fwd, -chase).add(new THREE.Vector3(0, chase * 0.42, 0));
    const look = base.clone().addScaledVector(fwd, 8 * sc).add(new THREE.Vector3(0, 2.2 * sc, 0));
    return { position: pos, lookAt: look };
  }

  getTelemetry(): BusTelemetry {
    const v = this.getSelectedBus();
    const arc = v ? this.arcs.get(v.routeId) : undefined;
    const totalKm = (arc?.totalM ?? 0) / 1000;
    const distKm = (v?.distAlongM ?? 0) / 1000;
    return {
      active: this.busActive,
      busId: v?.busId ?? 'CL-101',
      fleetNo: v?.fleetNo ?? 'MH-15-CL-101',
      status: v?.status ?? 'SIMULATION',
      routeId: v?.routeId ?? this.activeRouteId,
      routeName: v?.routeName ?? '',
      progressPct: v?.progressPct ?? 0,
      distanceRealKm: distKm,
      totalRealKm: totalKm,
      scaledKm: distKm * this.worldScale,
      speedRealKmh: this.paused ? 0 : (v?.speedKmh ?? 0),
      multiplier: this.speedMult,
      nextStop: v?.nextStop ?? '—',
      etaMin: v?.etaMin ?? 1,
      aslM: v && this.world ? this.world.getElevationAslM(v.x, v.z) : 568,
      paused: this.paused,
      reversed: v?.reversed ?? false,
      x: v?.x ?? 0,
      y: v?.y ?? 0,
      z: v?.z ?? 0,
      yaw: v?.yaw ?? 0,
    };
  }
}
