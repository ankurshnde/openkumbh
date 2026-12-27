import * as THREE from 'three';
import type {
  FoundationChunkData,
  FoundationManifest,
  LayerVisibility,
  ProposedProjectOverlay,
  WorldDatasetId,
} from './foundationTypes';

const WALL_PALETTE = [
  0xede0cb, 0xe4c7a3, 0xdab496, 0xe8d9c8, 0xd8c3aa, 0xeddcb8, 0xd2c4b4,
];
const ROOF_PALETTE = [0xa14a32, 0x8a583e, 0x675e56, 0xb87645];

/** Usable real road widths in metres (preserved at 1:1 in playable districts). */
const ROAD_WIDTH_M: Record<string, number> = {
  motorway: 14.0,
  motorway_link: 7.5,
  trunk: 12.0,
  trunk_link: 7.0,
  primary: 10.5,
  primary_link: 6.5,
  secondary: 8.5,
  secondary_link: 6.0,
  tertiary: 6.6,
  tertiary_link: 5.2,
  residential: 5.0,
  living_street: 4.5,
  unclassified: 4.6,
  service: 3.6,
  pedestrian: 4.8,
  footway: 2.8,
  path: 2.4,
  steps: 3.0,
  track: 3.2,
};

/**
 * Strictly separated Proposed 2027 reference markers (no fabricated official alignments).
 * Derived from Drive Data/02 reference register; kept on its own toggleable layer.
 */
export const PROPOSED_2027_OVERLAYS: ProposedProjectOverlay[] = [
  {
    id: 'prop_old_ghats',
    title: 'Old Ghats Repair (Ref.)',
    agency: 'NTKMA / NMC',
    status: 'Administrative approval — geometry unverified',
    note: 'Reference marker only along Ramkund/Godavari bank. No final CAD alignment asserted.',
    localX: -120,
    localZ: -15,
    scope: 'district',
  },
  {
    id: 'prop_sadhugram',
    title: 'Sadhugram / Tapovan Corridor (Ref.)',
    agency: 'NMC / NTKMA',
    status: 'Revised administrative approval — not mapped',
    note: 'Eastward corridor direction toward Tapovan temporary zone. Layout pending public release.',
    localX: 2180,
    localZ: -115,
    scope: 'both',
  },
  {
    id: 'prop_dwarka',
    title: 'Dwarka Interchange (Ref.)',
    agency: 'MSIDCL',
    status: '~80% reported 26 Nov 2026; targets unverified',
    note: '563m corridor, 100m underpass. Dwarka Phase II U-turns are planned after Kumbh.',
    localX: 374,
    localZ: 1495,
    scope: 'both',
  },
  {
    id: 'prop_ring_road',
    title: 'Nashik Ring Road (Ref.)',
    agency: 'MSIDCL / NTKMA',
    status: 'Administrative approval — alignment pending',
    note: 'Outer Nashik corridor reference marker only; no invented route drawn.',
    localX: 4600,
    localZ: -2100,
    scope: 'overview',
  },
  {
    id: 'prop_trimbak_ghats',
    title: 'Trimbakeshwar Darshan Path / New Ghats (Ref.)',
    agency: 'NTKMA',
    status: 'Administrative approval — geometry unverified',
    note: 'Reference marker near Trimbakeshwar precinct; no operational layout exposed.',
    localX: -27619,
    localZ: 7728,
    scope: 'overview',
  },
];

export interface WorldLabel {
  name: string;
  category: string;
  pos: THREE.Vector3;
  isProposed?: boolean;
  isCrossing?: boolean;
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
 * Dual-scale geospatial 3D world builder using:
 * - Chunked terrain heightmaps (Copernicus GLO-30 DEM)
 * - Procedural building extrusion (1:1 district) & instanced blocks (1:5 overview)
 * - Road ribbons with preserved bridge/tunnel layer elevations + instanced piers
 * - Waterways, lakes/reservoirs, railways, UTM 43N grid
 * - Separate toggleable Proposed 2027 reference layer
 */
export class GeoWorld {
  readonly datasetId: WorldDatasetId;
  readonly manifest: FoundationManifest;
  readonly worldScale: number;
  readonly root = new THREE.Group();

  readonly terrainGroup = new THREE.Group();
  readonly roadsGroup = new THREE.Group();
  readonly bridgesTunnelsGroup = new THREE.Group();
  readonly buildingsGroup = new THREE.Group();
  readonly waterGroup = new THREE.Group();
  readonly railwaysGroup = new THREE.Group();
  readonly landmarksGroup = new THREE.Group();
  readonly gridGroup = new THREE.Group();
  readonly proposedGroup = new THREE.Group();
  readonly buildingAabbs: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; maxY: number }> = [];

  labels: WorldLabel[] = [];
  activeChunkCount = 0;
  readonly totalChunkCount: number;

  private readonly demData: Float32Array;
  private readonly hm: FoundationManifest['heightmap'];
  private readonly wallMats: THREE.MeshStandardMaterial[];
  private readonly roofMats: THREE.MeshStandardMaterial[];
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly footwayMat: THREE.MeshStandardMaterial;
  private readonly arterialMat: THREE.MeshStandardMaterial;
  private readonly bridgeDeckMat: THREE.MeshStandardMaterial;
  private readonly bridgeParapetMat: THREE.MeshStandardMaterial;
  private readonly tunnelMat: THREE.MeshStandardMaterial;
  private readonly pierMat: THREE.MeshStandardMaterial;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly parkMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly railMat: THREE.MeshStandardMaterial;
  private readonly isOverview: boolean;

  constructor(datasetId: WorldDatasetId, manifest: FoundationManifest, demData: Float32Array, worldScale: number) {
    this.datasetId = datasetId;
    this.manifest = manifest;
    this.demData = demData;
    this.hm = manifest.heightmap;
    this.worldScale = worldScale;
    this.isOverview = datasetId === 'nashik_trimbakeshwar_overview';
    this.totalChunkCount = manifest.chunks.length;

    this.root.name = `geo_world_${datasetId}`;
    this.root.add(
      this.terrainGroup,
      this.waterGroup,
      this.roadsGroup,
      this.bridgesTunnelsGroup,
      this.railwaysGroup,
      this.buildingsGroup,
      this.landmarksGroup,
      this.gridGroup,
      this.proposedGroup,
    );

    this.wallMats = WALL_PALETTE.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, flatShading: true }),
    );
    this.roofMats = ROOF_PALETTE.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82, flatShading: true }),
    );
    this.roadMat = new THREE.MeshStandardMaterial({
      color: 0x4b4a48,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.arterialMat = new THREE.MeshStandardMaterial({
      color: 0x3b3a38,
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.footwayMat = new THREE.MeshStandardMaterial({
      color: 0xcab18b,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.bridgeDeckMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.bridgeParapetMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.8 });
    this.tunnelMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0369a1,
      emissiveIntensity: 0.25,
      roughness: 0.75,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.pierMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.88 });
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x1e8396,
      emissive: 0x0c343d,
      emissiveIntensity: 0.3,
      roughness: 0.22,
      metalness: 0.22,
      transparent: true,
      opacity: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.parkMat = new THREE.MeshStandardMaterial({
      color: 0x6f9452,
      roughness: 0.94,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      color: 0x4d733c,
      roughness: 0.96,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.railMat = new THREE.MeshStandardMaterial({
      color: 0x7c2d12,
      roughness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }

  static async load(datasetId: WorldDatasetId, worldScale?: number): Promise<GeoWorld> {
    const folder = datasetId === 'nashik_trimbakeshwar_overview' ? 'overview' : 'district_panchavati';
    const base = `./assets/world/${folder}`;
    const manRes = await fetch(`${base}/manifest.json`);
    if (!manRes.ok) throw new Error(`Failed to load ${datasetId} manifest (${manRes.status})`);
    const manifest = (await manRes.json()) as FoundationManifest;
    const demRes = await fetch(`./${manifest.heightmap.file}`);
    if (!demRes.ok) throw new Error(`Failed to load heightmap (${demRes.status})`);
    const demData = new Float32Array(await demRes.arrayBuffer());
    const scale = worldScale ?? manifest.defaultWorldScale;
    const world = new GeoWorld(datasetId, manifest, demData, scale);
    await world.buildAll();
    return world;
  }

  /** Ground elevation in raw unscaled metres relative to Ramkund (before vertical exaggeration). */
  getRawElevationRelM(localX: number, localZ: number): number {
    const { minX, maxX, minZ, maxZ, width, height } = this.hm;
    const u = ((localX - minX) / (maxX - minX)) * (width - 1);
    const v = ((localZ - minZ) / (maxZ - minZ)) * (height - 1);
    const c0 = Math.max(0, Math.min(width - 1, Math.floor(u)));
    const r0 = Math.max(0, Math.min(height - 1, Math.floor(v)));
    const c1 = Math.min(width - 1, c0 + 1);
    const r1 = Math.min(height - 1, r0 + 1);
    const fx = Math.max(0, Math.min(1, u - c0));
    const fz = Math.max(0, Math.min(1, v - r0));
    const v00 = this.demData[r0 * width + c0];
    const v10 = this.demData[r0 * width + c1];
    const v01 = this.demData[r1 * width + c0];
    const v11 = this.demData[r1 * width + c1];
    return (v00 * (1 - fx) + v10 * fx) * (1 - fz) + (v01 * (1 - fx) + v11 * fx) * fz;
  }

  /** World-space Y height given Three.js world (x, z). */
  getHeightWorld(worldX: number, worldZ: number): number {
    const lx = worldX / this.worldScale;
    const lz = worldZ / this.worldScale;
    return this.getRawElevationRelM(lx, lz) * this.hm.verticalExaggeration * this.worldScale;
  }

  /** Absolute elevation ASL (metres) from Copernicus GLO-30 DEM. */
  getElevationAslM(worldX: number, worldZ: number): number {
    const lx = worldX / this.worldScale;
    const lz = worldZ / this.worldScale;
    return this.hm.baseElevationM + this.getRawElevationRelM(lx, lz);
  }

  private async buildAll(): Promise<void> {
    this.buildTerrainChunks();
    this.buildUtmGrid();
    this.buildProposed2027Layer();

    const chunkDatas = await Promise.all(
      this.manifest.chunks.map(async (entry) => {
        const res = await fetch(`./${entry.file}`);
        if (!res.ok) return null;
        return (await res.json()) as FoundationChunkData;
      }),
    );

    const pierPositions: THREE.Vector3[] = [];
    const pinPositions: THREE.Vector3[] = [];
    const overviewBlockMatrices: THREE.Matrix4[] = [];
    const overviewBlockColors: THREE.Color[] = [];
    const tempDummy = new THREE.Object3D();

    for (const chunk of chunkDatas) {
      if (!chunk) continue;
      this.activeChunkCount++;
      this.buildChunkWater(chunk);
      this.buildChunkRoads(chunk, pierPositions);
      this.buildChunkRailways(chunk);
      if (this.isOverview) {
        this.collectOverviewBuildings(chunk, overviewBlockMatrices, overviewBlockColors, tempDummy);
      } else {
        this.buildDistrictBuildings(chunk);
      }
      this.collectLandmarks(chunk, pinPositions);
    }

    // Instanced bridge piers (single draw call!)
    if (pierPositions.length > 0) {
      const r = this.isOverview ? 2.2 : 0.65 * this.worldScale;
      const h = this.isOverview ? 16 : 6.0 * this.worldScale;
      const geo = new THREE.CylinderGeometry(r * 0.8, r, h, 8);
      const inst = new THREE.InstancedMesh(geo, this.pierMat, pierPositions.length);
      pierPositions.forEach((p, i) => {
        tempDummy.position.set(p.x, p.y - h * 0.5, p.z);
        tempDummy.rotation.set(0, 0, 0);
        tempDummy.scale.set(1, 1, 1);
        tempDummy.updateMatrix();
        inst.setMatrixAt(i, tempDummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.name = 'instanced_bridge_piers';
      this.bridgesTunnelsGroup.add(inst);
    }

    // Instanced overview urban blocks (2,274 blocks in 1 draw call!)
    if (overviewBlockMatrices.length > 0) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.86, flatShading: true });
      const inst = new THREE.InstancedMesh(geo, mat, overviewBlockMatrices.length);
      overviewBlockMatrices.forEach((m, i) => {
        inst.setMatrixAt(i, m);
        inst.setColorAt(i, overviewBlockColors[i]);
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.name = 'instanced_overview_buildings';
      this.buildingsGroup.add(inst);
    }

    // Instanced landmark pins (slender floating beacons raised cleanly above walking height)
    if (pinPositions.length > 0) {
      const pr = this.isOverview ? 16 : 0.9 * this.worldScale;
      const geo = new THREE.OctahedronGeometry(pr, 0);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        emissive: 0x92400e,
        emissiveIntensity: 0.45,
        flatShading: true,
      });
      const inst = new THREE.InstancedMesh(geo, mat, pinPositions.length);
      pinPositions.forEach((p, i) => {
        tempDummy.position.set(p.x, p.y, p.z);
        tempDummy.rotation.set(0, 0, 0);
        tempDummy.scale.set(1, 1.35, 1);
        tempDummy.updateMatrix();
        inst.setMatrixAt(i, tempDummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.landmarksGroup.add(inst);
    }

    // Highlight verified grade-separated crossings in district mode
    if (!this.isOverview && this.manifest.gradeSeparatedCrossings) {
      const gSize = 2.0 * this.worldScale;
      const geo = new THREE.TorusGeometry(gSize, 0.25 * this.worldScale, 6, 16);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const list = this.manifest.gradeSeparatedCrossings;
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((c, i) => {
        const wx = c.x * this.worldScale;
        const wz = c.z * this.worldScale;
        const wy = this.getHeightWorld(wx, wz) + c.upperLayer * 4.2 * this.worldScale + 0.5;
        tempDummy.position.set(wx, wy, wz);
        tempDummy.rotation.set(0, 0, 0);
        tempDummy.scale.set(1, 1, 1);
        tempDummy.updateMatrix();
        inst.setMatrixAt(i, tempDummy.matrix);
        if (i < 2) {
          this.labels.push({
            name: `Grade-sep: ${c.upperRoad} (L${c.upperLayer}/L${c.lowerLayer})`,
            category: 'crossing',
            pos: new THREE.Vector3(wx, wy + 18 * this.worldScale, wz),
            isCrossing: true,
          });
        }
      });
      inst.instanceMatrix.needsUpdate = true;
      this.bridgesTunnelsGroup.add(inst);
    }

    // District instanced riverside trees (keeps streets crisp without cluttering footprints)
    if (!this.isOverview) {
      this.buildDistrictTrees();
    }
  }

  private buildTerrainChunks(): void {
    const { gridCols, gridRows, bounds } = this.manifest;
    const cw = (bounds.maxX - bounds.minX) / gridCols;
    const cz = (bounds.maxZ - bounds.minZ) / gridRows;
    const segX = this.isOverview ? 36 : 26;
    const segZ = this.isOverview ? 32 : 26;

    const colValley = new THREE.Color(0xdcc79f);  // warm Deccan valley floor
    const colTown = new THREE.Color(0xc8ae84);    // Nashik plain
    const colHill = new THREE.Color(0x889d60);    // Sahyadri olive foothills
    const colPeak = new THREE.Color(0x6d6962);    // Brahmagiri / Anjaneri basalt rock
    const tmpCol = new THREE.Color();

    for (let rz = 0; rz < gridRows; rz++) {
      for (let cx = 0; cx < gridCols; cx++) {
        const minX = bounds.minX + cx * cw;
        const maxX = minX + cw;
        const minZ = bounds.minZ + rz * cz;
        const maxZ = minZ + cz;

        const wWorld = cw * this.worldScale;
        const dWorld = cz * this.worldScale;
        const geom = new THREE.PlaneGeometry(wWorld, dWorld, segX, segZ);
        geom.rotateX(-Math.PI / 2);

        const pos = geom.attributes.position as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        const centerX = (minX + maxX) * 0.5 * this.worldScale;
        const centerZ = (minZ + maxZ) * 0.5 * this.worldScale;

        for (let i = 0; i < pos.count; i++) {
          const wx = centerX + pos.getX(i);
          const wz = centerZ + pos.getZ(i);
          const rawRel = this.getRawElevationRelM(wx / this.worldScale, wz / this.worldScale);
          const wy = rawRel * this.hm.verticalExaggeration * this.worldScale;
          pos.setY(i, wy);

          if (this.isOverview) {
            const asl = this.hm.baseElevationM + rawRel;
            if (asl < 595) tmpCol.copy(colValley);
            else if (asl < 680) tmpCol.copy(colValley).lerp(colTown, (asl - 595) / 85);
            else if (asl < 860) tmpCol.copy(colTown).lerp(colHill, (asl - 680) / 180);
            else tmpCol.copy(colHill).lerp(colPeak, Math.min(1, (asl - 860) / 280));
          } else {
            tmpCol.copy(colValley).lerp(colHill, Math.max(0, Math.min(1, (rawRel - 6) / 18)));
          }
          colors[i * 3] = tmpCol.r;
          colors[i * 3 + 1] = tmpCol.g;
          colors[i * 3 + 2] = tmpCol.b;
        }

        geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geom.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.94,
          metalness: 0.02,
          flatShading: true,
        });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(centerX, 0, centerZ);
        mesh.receiveShadow = true;
        mesh.name = `terrain_chunk_${cx}_${rz}`;
        this.terrainGroup.add(mesh);
      }
    }
  }

  private buildChunkWater(chunk: FoundationChunkData): void {
    const s = this.worldScale;
    const minWaterY = this.isOverview ? 0.5 : -0.15;

    for (const lc of chunk.landcover) {
      if (lc.ring.length < 3) continue;
      const isWater = lc.kind === 'water' || lc.kind === 'reservoir';
      const shape = new THREE.Shape();
      shape.moveTo(lc.ring[0][0] * s, -lc.ring[0][1] * s);
      for (let i = 1; i < lc.ring.length; i++) {
        shape.lineTo(lc.ring[i][0] * s, -lc.ring[i][1] * s);
      }
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);

      let sumY = 0;
      for (const [rx, rz] of lc.ring) sumY += this.getHeightWorld(rx * s, rz * s);
      const avgY = sumY / lc.ring.length;

      const mesh = new THREE.Mesh(
        geo,
        isWater ? this.waterMat : lc.kind === 'wood' || lc.kind === 'forest' ? this.woodMat : this.parkMat,
      );
      mesh.position.y = isWater ? avgY + (this.isOverview ? 1.8 : 0.08) + minWaterY * 0.0 : avgY + (this.isOverview ? 1.0 : 0.09);
      mesh.receiveShadow = true;
      if (isWater) this.waterGroup.add(mesh);
      else this.terrainGroup.add(mesh);
    }

    for (const w of chunk.waterways) {
      if (w.points.length < 2) continue;
      const isRiver = w.waterway === 'river';
      const width = this.isOverview ? (isRiver ? 110 * s : 45 * s) : (isRiver ? 14 * s : 5.5 * s);
      const ribbon = this.buildRibbon(w.points, width, this.isOverview ? 2.2 : 0.14, 0, false);
      if (ribbon) {
        const mesh = new THREE.Mesh(ribbon, this.waterMat);
        mesh.receiveShadow = true;
        this.waterGroup.add(mesh);
      }
    }
  }

  private buildChunkRoads(chunk: FoundationChunkData, pierPositions: THREE.Vector3[]): void {
    const s = this.worldScale;
    const surfRoadPos: number[] = [];
    const arterialPos: number[] = [];
    const footPos: number[] = [];
    const bridgePos: number[] = [];
    const bridgeEdgePos: number[] = [];
    const tunnelPos: number[] = [];

    for (const r of chunk.roads) {
      if (r.points.length < 2) continue;
      const baseW = ROAD_WIDTH_M[r.highway] ?? 4.8;
      // Preserve usable widths at 1:1; boost slightly in 1:5 overview so arterial connectivity stays clear
      const width = this.isOverview ? Math.max(baseW * 3.8 * s, 9.0) : baseW * s;
      const isFoot = r.highway === 'footway' || r.highway === 'path' || r.highway === 'pedestrian' || r.highway === 'steps';
      const isArterial = r.highway === 'motorway' || r.highway === 'trunk' || r.highway === 'primary';

      if (r.bridge || r.layer > 0) {
        const elevOffset = Math.max(1, r.layer) * (this.isOverview ? 9.5 : 4.2 * s);
        this.appendRibbonTriangles(r.points, width, 0.35, elevOffset, bridgePos, true);
        // Side parapets (visual edge rails distinguishing elevated decks from surface crossings!)
        const edgeH = this.isOverview ? 3.5 : 1.0 * s;
        this.appendParapetWalls(r.points, width, elevOffset, edgeH, bridgeEdgePos);

        // Place support piers along bridge deck
        for (let i = 0; i < r.points.length; i++) {
          const [lx, lz] = r.points[i];
          const wx = lx * s;
          const wz = lz * s;
          const wy = this.getHeightWorld(wx, wz) + elevOffset;
          if (i === 0 || i === r.points.length - 1 || (!this.isOverview && i % 2 === 0)) {
            pierPositions.push(new THREE.Vector3(wx, wy, wz));
          }
        }
      } else if (r.tunnel || r.layer < 0) {
        const depthOffset = Math.min(-1, r.layer) * (this.isOverview ? 4.0 : 2.8 * s);
        // Render tunnel as distinct depressed cyan corridor ribbon so it never looks like a flat surface junction
        this.appendRibbonTriangles(r.points, width * 1.05, 0.0, Math.abs(depthOffset) * 0.1 + (this.isOverview ? 3.8 : 0.22), tunnelPos, true);
      } else {
        const target = isFoot ? footPos : isArterial ? arterialPos : surfRoadPos;
        this.appendRibbonTriangles(r.points, width, this.isOverview ? 2.6 : 0.22, 0, target, false);
      }
    }

    const emit = (verts: number[], mat: THREE.Material, parent: THREE.Group, name: string) => {
      if (verts.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.name = name;
      parent.add(m);
    };

    emit(surfRoadPos, this.roadMat, this.roadsGroup, `${chunk.id}_roads`);
    emit(arterialPos, this.arterialMat, this.roadsGroup, `${chunk.id}_arterials`);
    emit(footPos, this.footwayMat, this.roadsGroup, `${chunk.id}_footways`);
    emit(bridgePos, this.bridgeDeckMat, this.bridgesTunnelsGroup, `${chunk.id}_bridges`);
    emit(bridgeEdgePos, this.bridgeParapetMat, this.bridgesTunnelsGroup, `${chunk.id}_parapets`);
    emit(tunnelPos, this.tunnelMat, this.bridgesTunnelsGroup, `${chunk.id}_tunnels`);
  }

  private buildChunkRailways(chunk: FoundationChunkData): void {
    if (chunk.railways.length === 0) return;
    const s = this.worldScale;
    const verts: number[] = [];
    for (const r of chunk.railways) {
      if (r.points.length < 2) continue;
      this.appendRibbonTriangles(r.points, this.isOverview ? 12 : 4.2 * s, this.isOverview ? 3.2 : 0.28, 0, verts, false);
    }
    if (verts.length > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.computeVertexNormals();
      this.railwaysGroup.add(new THREE.Mesh(g, this.railMat));
    }
  }

  private buildDistrictBuildings(chunk: FoundationChunkData): void {
    const s = this.worldScale;
    const roofBuckets: number[][] = this.roofMats.map(() => []);
    const wallBuckets: number[][] = this.wallMats.map(() => []);

    for (const b of chunk.buildings) {
      if (b.ring.length < 3) continue;
      const seed = hashStr(b.id ?? `${b.ring[0][0]}_${b.ring[0][1]}`);
      const h = (b.height ?? 4.8 + (seed % 4) * 2.2) * s;

      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity;
      for (const [bx, bz] of b.ring) {
        const wx = bx * s;
        const wz = bz * s;
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
        const wy = this.getHeightWorld(wx, wz);
        if (wy < minY) minY = wy;
      }

      const shape = new THREE.Shape();
      shape.moveTo(b.ring[0][0] * s, -b.ring[0][1] * s);
      for (let i = 1; i < b.ring.length; i++) {
        shape.lineTo(b.ring[i][0] * s, -b.ring[i][1] * s);
      }
      shape.closePath();

      const extrude = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      extrude.rotateX(-Math.PI / 2);
      extrude.translate(0, minY - 0.5 * s, 0);

      const posAttr = extrude.getAttribute('position') as THREE.BufferAttribute;
      const rBucket = roofBuckets[seed % this.roofMats.length];
      const wBucket = wallBuckets[seed % this.wallMats.length];
      // Group 0 = top/bottom caps (roof), Group 1 = side walls
      for (const grp of extrude.groups) {
        const target = grp.materialIndex === 0 ? rBucket : wBucket;
        for (let vi = grp.start; vi < grp.start + grp.count; vi++) {
          target.push(posAttr.getX(vi), posAttr.getY(vi), posAttr.getZ(vi));
        }
      }
      extrude.dispose();

      this.buildingAabbs.push({ minX, maxX, minZ, maxZ, maxY: minY + h });
    }

    // Emit merged per-material chunk meshes (cuts draw calls ~10x!)
    roofBuckets.forEach((verts, idx) => {
      if (verts.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.roofMats[idx]);
      m.receiveShadow = true;
      this.buildingsGroup.add(m);
    });
    wallBuckets.forEach((verts, idx) => {
      if (verts.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.wallMats[idx]);
      m.castShadow = true;
      m.receiveShadow = true;
      this.buildingsGroup.add(m);
    });
  }

  private collectOverviewBuildings(
    chunk: FoundationChunkData,
    matrices: THREE.Matrix4[],
    colors: THREE.Color[],
    dummy: THREE.Object3D,
  ): void {
    const s = this.worldScale;
    const samples = chunk.buildingSamples ?? [];
    const colA = new THREE.Color(0xead9be);
    const colB = new THREE.Color(0xd7ae8b);
    for (let i = 0; i < samples.length; i++) {
      const [lx, lz, w, h, d] = samples[i];
      const wx = lx * s;
      const wz = lz * s;
      const wy = this.getHeightWorld(wx, wz);
      const hh = h * Math.max(0.5, s * 3.0);
      dummy.position.set(wx, wy + hh * 0.5, wz);
      dummy.rotation.set(0, ((i * 37) % 100) * 0.01, 0);
      dummy.scale.set(w * s * 1.4, hh, d * s * 1.4);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
      colors.push(i % 2 === 0 ? colA : colB);
    }
  }

  private collectLandmarks(chunk: FoundationChunkData, pinPositions: THREE.Vector3[]): void {
    const s = this.worldScale;
    const hOff = this.isOverview ? 58 : 11.5 * s;
    for (const lm of chunk.landmarks) {
      const wx = lm.x * s;
      const wz = lm.z * s;
      const wy = this.getHeightWorld(wx, wz) + hOff;
      pinPositions.push(new THREE.Vector3(wx, wy, wz));
      if (this.isOverview || /ramkund|kalaram|kapaleshwar|sita gufa|panchavati|sundar|bazaar/i.test(lm.name)) {
        this.labels.push({
          name: lm.name,
          category: lm.category,
          pos: new THREE.Vector3(wx, wy + (this.isOverview ? 26 : 3.5 * s), wz),
        });
      }
    }
    // Add canonical bridge labels in Panchavati 1:1 view
    if (!this.isOverview) {
      for (const b of [
        { name: 'Ahilyabai Holkar Bridge (L1)', x: -338, z: -108 },
        { name: 'Gadge Maharaj Bridge (L1)', x: -18, z: 320 },
      ]) {
        if (
          b.x >= chunk.bounds.minX &&
          b.x < chunk.bounds.maxX &&
          b.z >= chunk.bounds.minZ &&
          b.z < chunk.bounds.maxZ
        ) {
          const wx = b.x * s;
          const wz = b.z * s;
          const wy = this.getHeightWorld(wx, wz) + 12 * s;
          this.labels.push({ name: b.name, category: 'bridge', pos: new THREE.Vector3(wx, wy, wz) });
        }
      }
    }
  }

  private buildDistrictTrees(): void {
    const s = this.worldScale;
    const spots: [number, number][] = [];
    for (let i = 0; i < 42; i++) {
      const ang = i * 2.39996;
      const r = 110 + (i % 7) * 58;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      const wx = lx * s;
      const wz = lz * s;
      const insideBld = this.buildingAabbs.some(
        (b) => wx > b.minX - 4 && wx < b.maxX + 4 && wz > b.minZ - 4 && wz < b.maxZ + 4,
      );
      if (!insideBld) spots.push([wx, wz]);
    }
    if (spots.length === 0) return;

    const trunkGeo = new THREE.CylinderGeometry(0.28 * s, 0.38 * s, 3.0 * s, 6);
    const canopyGeo = new THREE.DodecahedronGeometry(2.3 * s, 0);
    const trunkInst = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.9 }),
      spots.length,
    );
    const canopyInst = new THREE.InstancedMesh(
      canopyGeo,
      new THREE.MeshStandardMaterial({ color: 0x4f7d3a, roughness: 0.9, flatShading: true }),
      spots.length,
    );
    const dummy = new THREE.Object3D();
    spots.forEach(([wx, wz], i) => {
      const wy = this.getHeightWorld(wx, wz);
      dummy.position.set(wx, wy + 1.5 * s, wz);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(wx, wy + 4.1 * s, wz);
      dummy.scale.setScalar(0.85 + (i % 3) * 0.2);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(i, dummy.matrix);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    this.terrainGroup.add(trunkInst, canopyInst);
  }

  private buildUtmGrid(): void {
    const s = this.worldScale;
    const { minX, maxX, minZ, maxZ } = this.manifest.bounds;
    const stepM = this.isOverview ? 2000 : 100;
    const yBase = this.isOverview ? 4.0 : 0.45;
    const pts: number[] = [];

    const x0 = Math.ceil(minX / stepM) * stepM;
    for (let lx = x0; lx <= maxX; lx += stepM) {
      pts.push(lx * s, yBase, minZ * s, lx * s, yBase, maxZ * s);
    }
    const z0 = Math.ceil(minZ / stepM) * stepM;
    for (let lz = z0; lz <= maxZ; lz += stepM) {
      pts.push(minX * s, yBase, lz * s, maxX * s, yBase, lz * s);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.22 }),
    );
    this.gridGroup.add(lines);

    // Highlight exact UTM 43N Origin (0,0) = Panchavati/Ramkund
    const axR = this.isOverview ? 180 : 14 * s;
    const originRing = new THREE.Mesh(
      new THREE.RingGeometry(axR * 0.65, axR, 28),
      new THREE.MeshBasicMaterial({ color: 0xdc2626, side: THREE.DoubleSide }),
    );
    originRing.rotation.x = -Math.PI / 2;
    originRing.position.set(0, this.getHeightWorld(0, 0) + (this.isOverview ? 12 : 0.6), 0);
    this.gridGroup.add(originRing);
  }

  private buildProposed2027Layer(): void {
    const s = this.worldScale;
    const scopeKey = this.isOverview ? 'overview' : 'district';
    const items = PROPOSED_2027_OVERLAYS.filter((p) => p.scope === 'both' || p.scope === scopeKey);
    const beamR = this.isOverview ? 48 : 2.6 * s;
    const beamH = this.isOverview ? 320 : 42 * s;

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0369a1,
      emissiveIntensity: 0.6,
      flatShading: true,
    });

    for (const p of items) {
      const wx = p.localX * s;
      const wz = p.localZ * s;
      // Keep out-of-bounds district markers clamped to edge arrow for reference clarity
      const cx = Math.max(this.manifest.bounds.minX * s, Math.min(this.manifest.bounds.maxX * s, wx));
      const cz = Math.max(this.manifest.bounds.minZ * s, Math.min(this.manifest.bounds.maxZ * s, wz));
      const wy = this.getHeightWorld(cx, cz);

      const beam = new THREE.Mesh(new THREE.CylinderGeometry(beamR * 0.55, beamR, beamH, 10, 1, true), beamMat);
      beam.position.set(cx, wy + beamH * 0.5, cz);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(beamR * 1.15, 0), capMat);
      gem.position.set(cx, wy + beamH + beamR * 0.8, cz);
      this.proposedGroup.add(beam, gem);

      this.labels.push({
        name: `[2027 Ref] ${p.title}`,
        category: p.status,
        pos: new THREE.Vector3(cx, wy + beamH + beamR * 2.2, cz),
        isProposed: true,
      });
    }
  }

  applyLayerVisibility(v: LayerVisibility): void {
    this.terrainGroup.visible = v.terrain;
    this.roadsGroup.visible = v.roads;
    this.bridgesTunnelsGroup.visible = v.bridgesTunnels;
    this.buildingsGroup.visible = v.buildings;
    this.waterGroup.visible = v.water;
    this.railwaysGroup.visible = v.railways;
    this.landmarksGroup.visible = v.landmarks;
    this.gridGroup.visible = v.grid;
    this.proposedGroup.visible = v.proposed2027;
  }

  private buildRibbon(
    points: [number, number][],
    width: number,
    yBase: number,
    elevOffset: number,
    levelDeck: boolean,
  ): THREE.BufferGeometry | null {
    const out: number[] = [];
    this.appendRibbonTriangles(points, width, yBase, elevOffset, out, levelDeck);
    if (out.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    g.computeVertexNormals();
    return g;
  }

  private appendRibbonTriangles(
    points: [number, number][],
    width: number,
    yBase: number,
    elevOffset: number,
    out: number[],
    levelDeck: boolean,
  ): void {
    const s = this.worldScale;
    const hw = width * 0.5;
    let avgBridgeY = 0;
    if (levelDeck) {
      let maxY = -Infinity;
      for (const [lx, lz] of points) {
        const y = this.getHeightWorld(lx * s, lz * s);
        if (y > maxY) maxY = y;
      }
      avgBridgeY = maxY + elevOffset;
    }

    for (let i = 0; i < points.length - 1; i++) {
      const ax = points[i][0] * s;
      const az = points[i][1] * s;
      const bx = points[i + 1][0] * s;
      const bz = points[i + 1][1] * s;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const nx = (-dz / len) * hw;
      const nz = (dx / len) * hw;

      const ay = levelDeck ? avgBridgeY : this.getHeightWorld(ax, az) + yBase;
      const by = levelDeck ? avgBridgeY : this.getHeightWorld(bx, bz) + yBase;

      out.push(
        ax + nx, ay, az + nz,
        bx + nx, by, bz + nz,
        ax - nx, ay, az - nz,
        ax - nx, ay, az - nz,
        bx + nx, by, bz + nz,
        bx - nx, by, bz - nz,
      );
    }
  }

  private appendParapetWalls(
    points: [number, number][],
    width: number,
    elevOffset: number,
    wallH: number,
    out: number[],
  ): void {
    const s = this.worldScale;
    const hw = width * 0.5;
    let maxY = -Infinity;
    for (const [lx, lz] of points) {
      const y = this.getHeightWorld(lx * s, lz * s);
      if (y > maxY) maxY = y;
    }
    const deckY = maxY + elevOffset;

    for (let i = 0; i < points.length - 1; i++) {
      const ax = points[i][0] * s;
      const az = points[i][1] * s;
      const bx = points[i + 1][0] * s;
      const bz = points[i + 1][1] * s;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const nx = (-dz / len) * hw;
      const nz = (dx / len) * hw;

      for (const sign of [-1, 1]) {
        const px1 = ax + nx * sign, pz1 = az + nz * sign;
        const px2 = bx + nx * sign, pz2 = bz + nz * sign;
        out.push(
          px1, deckY, pz1,
          px2, deckY, pz2,
          px1, deckY + wallH, pz1,
          px1, deckY + wallH, pz1,
          px2, deckY, pz2,
          px2, deckY + wallH, pz2,
        );
      }
    }
  }

  dispose(): void {
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
  }
}
