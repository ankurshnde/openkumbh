import * as THREE from 'three';
import type { HeightmapMeta } from '../types';

export class TerrainSystem {
  readonly meta: HeightmapMeta;
  private readonly data: Float32Array;
  private readonly stepM: number;
  mesh: THREE.Mesh;

  constructor(meta: HeightmapMeta, data: Float32Array) {
    this.meta = meta;
    this.data = data;
    this.stepM = (meta.halfExtentM * 2) / (meta.width - 1);
    this.mesh = this.buildMesh();
  }

  static async load(metaFile: string, binFile: string): Promise<TerrainSystem> {
    const [metaRes, binRes] = await Promise.all([
      fetch(`./${metaFile}`),
      fetch(`./${binFile}`),
    ]);
    if (!metaRes.ok) throw new Error(`Heightmap meta load failed: ${metaRes.status}`);
    if (!binRes.ok) throw new Error(`Heightmap bin load failed: ${binRes.status}`);
    const meta = (await metaRes.json()) as HeightmapMeta;
    const buf = await binRes.arrayBuffer();
    const data = new Float32Array(buf);
    if (data.length !== meta.width * meta.height) {
      throw new Error(`Heightmap size mismatch: expected ${meta.width * meta.height}, got ${data.length}`);
    }
    return new TerrainSystem(meta, data);
  }

  /**
   * Bilinear terrain elevation query in local metres.
   * Gently flattens the core walkable Ramkund/Panchavati plaza apron around (0, 15)
   * so stalls, ghats, and player walking feel cohesive and crisp.
   */
  getHeight(x: number, z: number): number {
    const half = this.meta.halfExtentM;
    const u = (x + half) / this.stepM;
    const v = (z + half) / this.stepM;
    const w = this.meta.width;
    const h = this.meta.height;

    const c0 = Math.max(0, Math.min(w - 1, Math.floor(u)));
    const r0 = Math.max(0, Math.min(h - 1, Math.floor(v)));
    const c1 = Math.min(w - 1, c0 + 1);
    const r1 = Math.min(h - 1, r0 + 1);
    const fx = Math.max(0, Math.min(1, u - c0));
    const fz = Math.max(0, Math.min(1, v - r0));

    const v00 = this.data[r0 * w + c0];
    const v10 = this.data[r0 * w + c1];
    const v01 = this.data[r1 * w + c0];
    const v11 = this.data[r1 * w + c1];
    const top = v00 * (1 - fx) + v10 * fx;
    const bot = v01 * (1 - fx) + v11 * fx;
    const rawY = top * (1 - fz) + bot * fz;

    // Gentle flattening across the main playable ghat-to-bazaar apron
    const dx = (x + 12) / 96;
    const dz = (z - 14) / 70;
    const ell = Math.sqrt(dx * dx + dz * dz);
    if (ell < 1.0) {
      const t = 1 - ell * ell;
      const plazaY = 0.25;
      return rawY * (1 - t * 0.85) + plazaY * (t * 0.85);
    }

    return rawY;
  }

  private buildMesh(): THREE.Mesh {
    const size = this.meta.halfExtentM * 2;
    const segs = this.meta.width - 1;
    const geom = new THREE.PlaneGeometry(size, size, segs, segs);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    const sandPlz = new THREE.Color(0xdcc49c);   // warm Deccan sandstone apron
    const dryEarth = new THREE.Color(0xc2a57a);  // warm Nashik earth
    const greenSlope = new THREE.Color(0x889e64); // Sahyadri hillside olive
    const bankTint = new THREE.Color(0xb6a182);  // riverfront stone bank

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.getHeight(x, z);
      pos.setY(i, y);

      const distPlaza = Math.hypot(x + 12, z - 14);
      if (distPlaza < 95) {
        col.copy(sandPlz).lerp(bankTint, Math.min(1, Math.max(0, (-x - 30) / 55)));
      } else if (y > 2.8) {
        col.copy(dryEarth).lerp(greenSlope, Math.min(1, (y - 2.8) / 5.5));
      } else {
        col.copy(dryEarth).lerp(sandPlz, Math.max(0, 1 - distPlaza / 240));
      }

      // Subtle deterministic micro-variation for low-poly warmth
      const n = Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.035;
      col.offsetHSL(0, 0, n);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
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
    mesh.receiveShadow = true;
    mesh.name = 'nashik_terrain';
    return mesh;
  }
}
