import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ChunkData, ChunkIndexEntry, DistrictManifest } from '../types';
import type { TerrainSystem } from './terrain';

// Original warm Nashik plaster & heritage palette for low-poly buildings
const WALL_PALETTE = [
  0xeedec7, // sandstone cream
  0xe7c8a4, // warm ochre
  0xdfbaa0, // muted terracotta
  0xe8d8c8, // limewash ivory
  0xd9c2a8, // old wada beige
  0xf0dec0, // soft marigold wash
  0xd4c7ba, // riverfront stone
];

const ROOF_PALETTE = [
  0xa04a32, // Mangalore tile red
  0x8a563b, // weathered clay
  0x6b6058, // basalt slate
  0xb87444, // warm terrace ochre
];

const ROAD_WIDTH: Record<string, number> = {
  primary: 9.5,
  secondary: 7.5,
  tertiary: 6.2,
  trunk: 10.5,
  residential: 4.8,
  unclassified: 4.5,
  service: 3.6,
  pedestrian: 5.0,
  footway: 2.8,
  path: 2.4,
  steps: 3.0,
};

interface LoadedChunk {
  entry: ChunkIndexEntry;
  group: THREE.Group;
  colliders: RAPIER.Collider[];
  visible: boolean;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Spatial chunk manager streaming OSM roads, buildings, waterways & landcover
 * around the player with frustum culling, distance visibility, and Rapier colliders.
 */
export class ChunkManager {
  readonly manifest: DistrictManifest;
  readonly rootGroup = new THREE.Group();
  private readonly terrain: TerrainSystem;
  private readonly rapier: typeof RAPIER;
  private readonly physicsWorld: RAPIER.World;
  private readonly loaded = new Map<string, LoadedChunk>();
  private readonly loading = new Set<string>();
  private readonly sharedWallMats: THREE.MeshStandardMaterial[];
  private readonly sharedRoofMats: THREE.MeshStandardMaterial[];
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly footwayMat: THREE.MeshStandardMaterial;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly parkMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly templeMat: THREE.MeshStandardMaterial;

  activeChunkCount = 0;
  waterMeshes: THREE.Mesh[] = [];

  constructor(
    manifest: DistrictManifest,
    terrain: TerrainSystem,
    rapier: typeof RAPIER,
    physicsWorld: RAPIER.World,
  ) {
    this.manifest = manifest;
    this.terrain = terrain;
    this.rapier = rapier;
    this.physicsWorld = physicsWorld;
    this.rootGroup.name = 'osm_chunks';

    this.sharedWallMats = WALL_PALETTE.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, metalness: 0.02, flatShading: true }),
    );
    this.sharedRoofMats = ROOF_PALETTE.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82, metalness: 0.05, flatShading: true }),
    );
    this.roadMat = new THREE.MeshStandardMaterial({
      color: 0x5c5854,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.footwayMat = new THREE.MeshStandardMaterial({
      color: 0xcab089,
      roughness: 0.9,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x1d7a8a,
      emissive: 0x0b2f38,
      emissiveIntensity: 0.35,
      roughness: 0.18,
      metalness: 0.28,
      transparent: true,
      opacity: 0.9,
    });
    this.parkMat = new THREE.MeshStandardMaterial({
      color: 0x6f9452,
      roughness: 0.95,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0x547840,
      roughness: 0.96,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.templeMat = new THREE.MeshStandardMaterial({
      color: 0xc87d4b,
      roughness: 0.84,
      metalness: 0.04,
      flatShading: true,
    });
  }

  /** Preload central 2x2 Panchavati/Ramkund chunks for instant playable start. */
  async preloadCore(): Promise<void> {
    const core = this.manifest.chunks.filter((c) => c.cx >= 1 && c.cx <= 2 && c.cz >= 1 && c.cz <= 2);
    await Promise.all(core.map((e) => this.loadChunk(e)));
    this.updateStreaming(0, 0);
  }

  /**
   * Stream in nearby chunks (radius ~320m) and hide distant chunks (>380m)
   * to keep draw calls and triangle counts tight on mobile hardware.
   */
  updateStreaming(playerX: number, playerZ: number): void {
    const loadRadius = 330;
    const hideRadius = 400;
    let visible = 0;

    for (const entry of this.manifest.chunks) {
      const cx = (entry.bounds.minX + entry.bounds.maxX) * 0.5;
      const cz = (entry.bounds.minZ + entry.bounds.maxZ) * 0.5;
      const dist = Math.hypot(cx - playerX, cz - playerZ);

      const loaded = this.loaded.get(entry.id);
      if (!loaded) {
        if (dist <= loadRadius && !this.loading.has(entry.id)) {
          void this.loadChunk(entry);
        }
        continue;
      }

      if (dist <= loadRadius) {
        loaded.group.visible = true;
        loaded.visible = true;
        visible++;
      } else if (dist > hideRadius) {
        loaded.group.visible = false;
        loaded.visible = false;
      } else if (loaded.visible) {
        visible++;
      }
    }

    this.activeChunkCount = visible;
  }

  private async loadChunk(entry: ChunkIndexEntry): Promise<void> {
    this.loading.add(entry.id);
    try {
      const res = await fetch(`./${entry.file}`);
      if (!res.ok) return;
      const data = (await res.json()) as ChunkData;
      const built = this.buildChunkGeometry(entry, data);
      this.loaded.set(entry.id, built);
      this.rootGroup.add(built.group);
    } finally {
      this.loading.delete(entry.id);
    }
  }

  private buildChunkGeometry(entry: ChunkIndexEntry, data: ChunkData): LoadedChunk {
    const group = new THREE.Group();
    group.name = entry.id;
    const colliders: RAPIER.Collider[] = [];

    // 1. Landcover polygons (water, Ram Kund, parks, woods)
    for (const lc of data.landcover) {
      if (lc.ring.length < 3) continue;
      const isWater = lc.kind === 'water' || lc.kind === 'reservoir';
      const shape = new THREE.Shape();
      shape.moveTo(lc.ring[0][0], -lc.ring[0][1]);
      for (let i = 1; i < lc.ring.length; i++) {
        shape.lineTo(lc.ring[i][0], -lc.ring[i][1]);
      }
      shape.closePath();
      const geom = new THREE.ShapeGeometry(shape);
      geom.rotateX(-Math.PI / 2);

      // Compute average ground height along ring
      let sumY = 0;
      for (const [rx, rz] of lc.ring) sumY += this.terrain.getHeight(rx, rz);
      const baseY = sumY / lc.ring.length;

      const mesh = new THREE.Mesh(
        geom,
        isWater ? this.waterMat : lc.kind === 'wood' ? this.woodMat : this.parkMat,
      );
      mesh.position.y = isWater ? Math.min(baseY - 0.15, -0.25) : baseY + 0.08;
      mesh.receiveShadow = true;
      if (isWater) {
        mesh.name = lc.name ? `water_${lc.name}` : 'godavari_water';
        this.waterMeshes.push(mesh);
      }
      group.add(mesh);
    }

    // 2. Waterways (linear ribbons where no polygon covers Waghadi/Godavari)
    for (const w of data.waterways) {
      if (w.points.length < 2) continue;
      const ribbon = this.buildRibbon(w.points, w.name?.toLowerCase().includes('godavari') ? 16 : 6, -0.22, true);
      if (ribbon) {
        const mesh = new THREE.Mesh(ribbon, this.waterMat);
        mesh.receiveShadow = true;
        this.waterMeshes.push(mesh);
        group.add(mesh);
      }
    }

    // 3. Roads (projected onto terrain surface)
    const roadPositions: number[] = [];
    const pathPositions: number[] = [];
    for (const r of data.roads) {
      if (r.points.length < 2) continue;
      const width = ROAD_WIDTH[r.highway] ?? 4.5;
      const isFoot = r.highway === 'footway' || r.highway === 'path' || r.highway === 'pedestrian' || r.highway === 'steps';
      const target = isFoot ? pathPositions : roadPositions;
      this.appendRibbonTriangles(r.points, width, 0.14, target);
    }
    if (roadPositions.length > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.roadMat);
      m.receiveShadow = true;
      group.add(m);
    }
    if (pathPositions.length > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pathPositions, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.footwayMat);
      m.receiveShadow = true;
      group.add(m);
    }

    // 4. Buildings (extruded footprints from real OSM data with warm Nashik palette)
    for (const b of data.buildings) {
      if (b.ring.length < 3) continue;
      const seed = hashStr(b.id ?? `${b.ring[0][0]}_${b.ring[0][1]}`);
      const h = b.height ?? 4.6 + (seed % 4) * 2.1;

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let minY = Infinity;
      for (const [bx, bz] of b.ring) {
        if (bx < minX) minX = bx;
        if (bx > maxX) maxX = bx;
        if (bz < minZ) minZ = bz;
        if (bz > maxZ) maxZ = bz;
        const y = this.terrain.getHeight(bx, bz);
        if (y < minY) minY = y;
      }

      const shape = new THREE.Shape();
      shape.moveTo(b.ring[0][0], -b.ring[0][1]);
      for (let i = 1; i < b.ring.length; i++) {
        shape.lineTo(b.ring[i][0], -b.ring[i][1]);
      }
      shape.closePath();

      const extrude = new THREE.ExtrudeGeometry(shape, {
        depth: h,
        bevelEnabled: false,
      });
      extrude.rotateX(-Math.PI / 2);

      const wallMat = this.sharedWallMats[seed % this.sharedWallMats.length];
      const roofMat = this.sharedRoofMats[seed % this.sharedRoofMats.length];
      const mesh = new THREE.Mesh(extrude, [roofMat, wallMat]);
      mesh.position.y = minY - 0.5;
      mesh.castShadow = h > 5.5 && Math.hypot((minX + maxX) * 0.5, (minZ + maxZ) * 0.5) < 220;
      mesh.receiveShadow = true;
      group.add(mesh);

      // Simplified box collider in Rapier for walkable collision (only inner district to keep physics cheap)
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      if (Math.hypot(cx, cz) < 250) {
        const hx = Math.max(0.8, (maxX - minX) * 0.45);
        const hz = Math.max(0.8, (maxZ - minZ) * 0.45);
        const colDesc = this.rapier.ColliderDesc.cuboid(hx, h * 0.5 + 1.0, hz).setTranslation(
          cx,
          minY + h * 0.5,
          cz,
        );
        const col = this.physicsWorld.createCollider(colDesc);
        colliders.push(col);
      }
    }

    // 5. Highlight mapped temple compounds subtly (subtle plinth + sandstone tint)
    for (const fa of data.facilityAreas) {
      if (fa.category !== 'place_of_worship' || fa.ring.length < 3) continue;
      if (fa.name && (fa.name.includes('Kalaram') || fa.name.includes('Kapaleshwar') || fa.name.includes('Sundar'))) {
        const shape = new THREE.Shape();
        shape.moveTo(fa.ring[0][0], -fa.ring[0][1]);
        for (let i = 1; i < fa.ring.length; i++) shape.lineTo(fa.ring[i][0], -fa.ring[i][1]);
        shape.closePath();
        const geom = new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: false });
        geom.rotateX(-Math.PI / 2);
        const plinth = new THREE.Mesh(geom, this.templeMat);
        plinth.position.y = this.terrain.getHeight(fa.cx, fa.cz) - 0.1;
        plinth.receiveShadow = true;
        group.add(plinth);
      }
    }

    return { entry, group, colliders, visible: true };
  }

  private buildRibbon(
    points: [number, number][],
    width: number,
    yOffset: number,
    flatWater: boolean,
  ): THREE.BufferGeometry | null {
    const out: number[] = [];
    this.appendRibbonTriangles(points, width, yOffset, out, flatWater);
    if (out.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    g.computeVertexNormals();
    return g;
  }

  private appendRibbonTriangles(
    points: [number, number][],
    width: number,
    yOffset: number,
    out: number[],
    flatWater = false,
  ): void {
    const hw = width * 0.5;
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, az] = points[i];
      const [bx, bz] = points[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const nx = (-dz / len) * hw;
      const nz = (dx / len) * hw;

      const ay = flatWater ? yOffset : this.terrain.getHeight(ax, az) + yOffset;
      const by = flatWater ? yOffset : this.terrain.getHeight(bx, bz) + yOffset;

      const p1x = ax + nx, p1z = az + nz;
      const p2x = ax - nx, p2z = az - nz;
      const p3x = bx + nx, p3z = bz + nz;
      const p4x = bx - nx, p4z = bz - nz;

      out.push(
        p1x, ay, p1z, p3x, by, p3z, p2x, ay, p2z,
        p2x, ay, p2z, p3x, by, p3z, p4x, by, p4z,
      );
    }
  }

  dispose(): void {
    for (const c of this.loaded.values()) {
      for (const col of c.colliders) {
        this.physicsWorld.removeCollider(col, false);
      }
    }
    this.loaded.clear();
  }
}
