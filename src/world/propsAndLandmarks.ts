import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { SimulationStore } from '../sim/simulation';
import type { TerrainSystem } from './terrain';

export interface VendorVisual {
  id: string;
  group: THREE.Group;
  badgeSprite: THREE.Sprite;
  badgeCanvas: HTMLCanvasElement;
  badgeTex: THREE.CanvasTexture;
  stallMesh: THREE.Group;
  beaconRing: THREE.Mesh;
}

export interface PilgrimVisual {
  id: string;
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  baseY: number;
  phase: number;
}

function normalizeAvatarHeight(obj: THREE.Object3D, targetH = 1.74): void {
  const box = new THREE.Box3().setFromObject(obj);
  const sizeY = Math.max(0.1, box.max.y - box.min.y);
  const scale = targetH / sizeY;
  obj.scale.setScalar(scale);
  obj.position.y = -box.min.y * scale;
}

function makeTextBadge(
  title: string,
  subtitle: string,
  bgColor = '#fff7ed',
  accentColor = '#d97706',
): { sprite: THREE.Sprite; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  drawBadge(ctx, canvas.width, canvas.height, title, subtitle, bgColor, accentColor);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(5.4, 1.35, 1);
  sprite.renderOrder = 20;
  return { sprite, canvas, tex };
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string,
  subtitle: string,
  bgColor: string,
  accentColor: string,
): void {
  ctx.clearRect(0, 0, w, h);
  // Rounded pill card
  const r = 20;
  ctx.fillStyle = bgColor;
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(8, 8, w - 16, h - 16, r);
  ctx.fill();
  ctx.stroke();

  // Accent bar
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.roundRect(14, 14, 14, h - 28, 7);
  ctx.fill();

  ctx.fillStyle = '#1f2937';
  ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.slice(0, 28), 44, 48);

  ctx.fillStyle = accentColor;
  ctx.font = 'bold 25px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle.slice(0, 34), 44, 88);
}

/**
 * Loads CC0 GLBs and Open Kumbh original procedural blockouts, builds Ramkund ghat,
 * temple silhouettes, festival tents, planned 2027 illustrative markers, vendors,
 * helpers, pilgrims, and instanced ambient foliage.
 */
export class PropsAndLandmarks {
  readonly root = new THREE.Group();
  readonly festivalGroup = new THREE.Group();
  readonly plannedGroup = new THREE.Group();
  readonly vendorVisuals = new Map<string, VendorVisual>();
  readonly pilgrimVisuals = new Map<string, PilgrimVisual>();
  readonly helperVisuals = new Map<string, THREE.Group>();
  readonly loader = new GLTFLoader();

  private modelCache = new Map<string, THREE.Group>();
  private readonly store: SimulationStore;
  private readonly terrain: TerrainSystem;

  constructor(store: SimulationStore, terrain: TerrainSystem) {
    this.store = store;
    this.terrain = terrain;
    this.root.name = 'district_props';
    this.festivalGroup.name = 'scenario_festival_props';
    this.plannedGroup.name = 'scenario_planned_2027_markers';
    this.root.add(this.festivalGroup, this.plannedGroup);
  }

  private async loadModel(name: string): Promise<THREE.Group | null> {
    if (this.modelCache.has(name)) {
      return this.modelCache.get(name)!.clone(true);
    }
    try {
      const gltf = await this.loader.loadAsync(`./assets/models/${name}`);
      const obj = gltf.scene;
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      this.modelCache.set(name, obj);
      return obj.clone(true);
    } catch (err) {
      console.warn(`Optional GLB fallback for ${name}:`, err);
      return null;
    }
  }

  async populate(): Promise<void> {
    await Promise.all([
      this.buildRamkundAndTemples(),
      this.buildVendors(),
      this.buildFacilitiesAndHelpers(),
      this.buildPilgrims(),
      this.buildStreetVehiclesAndDecor(),
      this.buildFestivalLayer(),
      this.buildPlanned2027Layer(),
    ]);
    this.updateScenarioVisibility();
    this.refreshVendorBadges();
  }

  private async buildRamkundAndTemples(): Promise<void> {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcab290, roughness: 0.9, flatShading: true });
    const ghatStepMat = new THREE.MeshStandardMaterial({ color: 0xb99d77, roughness: 0.88, flatShading: true });
    const plazaMat = new THREE.MeshStandardMaterial({
      color: 0xe3cca6,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    // Paved sandstone Panchavati / Ramkund promenade linking ghat to Bazaar
    const plazaGeo = new THREE.BoxGeometry(118, 0.25, 36);
    const plaza = new THREE.Mesh(plazaGeo, plazaMat);
    plaza.position.set(-14, this.terrain.getHeight(-14, 14) + 0.02, 14);
    plaza.receiveShadow = true;
    this.root.add(plaza);

    // Ghat steps along Godavari riverfront (using original ghat_steps_module.glb + sandstone apron)
    const ghatBase = await this.loadModel('ghat_steps_module.glb');
    for (let i = 0; i < 6; i++) {
      const gz = -22 + i * 11;
      const gx = -82 + i * 1.4;
      const gy = this.terrain.getHeight(gx, gz);
      if (ghatBase) {
        const g = ghatBase.clone(true);
        g.position.set(gx, gy - 0.55, gz);
        g.rotation.y = Math.PI * 0.48;
        g.scale.set(1.6, 1.35, 1.6);
        this.root.add(g);
      } else {
        const step = new THREE.Mesh(new THREE.BoxGeometry(8, 0.6, 10), ghatStepMat);
        step.position.set(gx, gy - 0.2, gz);
        this.root.add(step);
      }
    }

    // Ramkund ceremonial stone arch / deepstambh pillars (original stylized Nashik motif)
    const pillarGeo = new THREE.CylinderGeometry(0.45, 0.65, 6.2, 6);
    const capGeo = new THREE.ConeGeometry(0.85, 1.6, 6);
    const saffronMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.72, flatShading: true });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.35, metalness: 0.65 });

    for (const [px, pz] of [[-70, -4], [-70, 12]]) {
      const py = this.terrain.getHeight(px, pz);
      const p = new THREE.Mesh(pillarGeo, stoneMat);
      p.position.set(px, py + 3.1, pz);
      p.castShadow = true;
      const cap = new THREE.Mesh(capGeo, saffronMat);
      cap.position.set(px, py + 6.9, pz);
      const kalash = new THREE.Mesh(new THREE.SphereGeometry(0.28, 6, 6), brassMat);
      kalash.position.set(px, py + 7.9, pz);
      this.root.add(p, cap, kalash);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 17.6), stoneMat);
    lintel.position.set(-70, this.terrain.getHeight(-70, 4) + 5.7, 4);
    lintel.castShadow = true;
    this.root.add(lintel);

    const ramBadge = makeTextBadge('Ramkund Ghat', 'Godavari Riverfront (OSM)', '#ecfeff', '#0e7490');
    ramBadge.sprite.position.set(-76, this.terrain.getHeight(-76, 4) + 9.2, 4);
    this.root.add(ramBadge.sprite);

    // Stylized temple massing silhouettes (generic, respectful, clearly non-reconstructive)
    const templeModel = await this.loadModel('generic_temple_massing.glb');
    const temples = [
      { x: -16, z: -64, scale: 1.75, rot: 0.1, label: 'Kapaleshwar Precinct', sub: 'Stylized massing' },
      { x: 132, z: 24, scale: 2.0, rot: -0.25, label: 'Kalaram Approach', sub: 'Stylized massing' },
    ];
    for (const t of temples) {
      const ty = this.terrain.getHeight(t.x, t.z);
      if (templeModel) {
        const tm = templeModel.clone(true);
        tm.position.set(t.x, ty - 0.1, t.z);
        tm.rotation.y = t.rot;
        tm.scale.setScalar(t.scale);
        this.root.add(tm);
      }
      const tb = makeTextBadge(t.label, t.sub, '#fff7ed', '#9a3412');
      tb.sprite.position.set(t.x, ty + 14.5, t.z);
      this.root.add(tb.sprite);
    }

    // Marigold toran banners across the Panchavati Bazaar entry
    const poleGeo = new THREE.CylinderGeometry(0.14, 0.18, 5.2, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.8 });
    for (const [bx, bz] of [[22, 2], [22, 18]]) {
      const by = this.terrain.getHeight(bx, bz);
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(bx, by + 2.6, bz);
      pole.castShadow = true;
      this.root.add(pole);
    }
    const marigoldColors = [0xf59e0b, 0xea580c, 0xfbbf24];
    for (let i = 0; i <= 10; i++) {
      const z = 2 + (16 * i) / 10;
      const sag = Math.sin((i / 10) * Math.PI) * 0.9;
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        new THREE.MeshStandardMaterial({ color: marigoldColors[i % marigoldColors.length], roughness: 0.7 }),
      );
      m.position.set(22, this.terrain.getHeight(22, z) + 5.0 - sag, z);
      this.root.add(m);
    }
  }

  private async buildVendors(): Promise<void> {
    const stallTemplate = await this.loadModel('market_stall_placeholder.glb');
    const fruitTemplate = await this.loadModel('display_fruit.glb');
    const basketTemplate = await this.loadModel('shopping_basket.glb');
    const vendorAvatars = [
      await this.loadModel('male_shirt.glb'),
      await this.loadModel('female_casual.glb'),
      await this.loadModel('male_long_sleeve.glb'),
      await this.loadModel('female_alternative.glb'),
    ];

    for (let i = 0; i < this.store.vendors.length; i++) {
      const v = this.store.vendors[i];
      const y = this.terrain.getHeight(v.x, v.z);
      const group = new THREE.Group();
      group.position.set(v.x, y, v.z);
      group.rotation.y = v.rotY;

      const stallMesh = new THREE.Group();
      if (stallTemplate) {
        const s = stallTemplate.clone(true);
        s.scale.setScalar(1.25);
        // Tint awning meshes gently so each shop feels distinct
        s.traverse((child) => {
          if ((child as THREE.Mesh).isMesh && /roof|awning|canopy|cloth/i.test(child.name)) {
            const mesh = child as THREE.Mesh;
            mesh.material = new THREE.MeshStandardMaterial({
              color: v.awningColor,
              roughness: 0.78,
              flatShading: true,
            });
          }
        });
        stallMesh.add(s);
      } else {
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(3.2, 1.0, 1.6),
          new THREE.MeshStandardMaterial({ color: 0x92400e }),
        );
        base.position.y = 0.5;
        stallMesh.add(base);
      }

      // Add a stylized colored awning overhang so every stall pops against sandstone
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, 0.16, 2.5),
        new THREE.MeshStandardMaterial({ color: v.awningColor, roughness: 0.75, flatShading: true }),
      );
      awning.position.set(0, 2.65, 0.15);
      awning.rotation.x = 0.16;
      awning.castShadow = true;
      stallMesh.add(awning);

      // Market props
      if (fruitTemplate) {
        const fp = fruitTemplate.clone(true);
        fp.position.set(-1.35, 0, 1.0);
        fp.scale.setScalar(0.9);
        stallMesh.add(fp);
      }
      if (basketTemplate) {
        const bk = basketTemplate.clone(true);
        bk.position.set(1.25, 0, 1.0);
        bk.scale.setScalar(1.1);
        stallMesh.add(bk);
      }

      // Vendor NPC avatar behind counter
      const av = vendorAvatars[i % vendorAvatars.length]?.clone(true);
      if (av) {
        normalizeAvatarHeight(av, 1.72);
        av.position.x = 0;
        av.position.z = -1.0;
        stallMesh.add(av);
      }

      group.add(stallMesh);

      // Soft pulsing beacon ring on ground
      const ringGeo = new THREE.RingGeometry(2.1, 2.45, 24);
      ringGeo.rotateX(-Math.PI / 2);
      const beaconRing = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: v.awningColor, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      beaconRing.position.y = 0.16;
      group.add(beaconRing);

      // Floating dynamic status badge (live synced with Kumbh Bazaar!)
      const badge = makeTextBadge(v.displayName.replace(' (Fictional)', ''), 'Loading...', '#fff7ed', '#d97706');
      badge.sprite.position.set(0, 4.35, 0);
      group.add(badge.sprite);

      this.root.add(group);
      this.vendorVisuals.set(v.id, {
        id: v.id,
        group,
        badgeSprite: badge.sprite,
        badgeCanvas: badge.canvas,
        badgeTex: badge.tex,
        stallMesh,
        beaconRing,
      });
    }
  }

  refreshVendorBadges(): void {
    for (const v of this.store.vendors) {
      const vis = this.vendorVisuals.get(v.id);
      if (!vis) continue;
      const pending = this.store.getPendingOrdersForVendor(v.id);
      const offers = this.store.getOffersForVendor(v.id);

      let subtitle = `${v.open ? 'Open' : 'Closed'} • [E] Browse`;
      let bg = '#fff7ed';
      let accent = '#d97706';

      if (v.id === this.store.thaliVendorId) {
        const thali = this.store.getOffer(this.store.thaliOfferId);
        if (pending.length > 0) {
          subtitle = `★ READY TO COLLECT (${pending.length}) • Press E`;
          bg = '#ecfdf5';
          accent = '#059669';
        } else if (thali && thali.quantity === 0) {
          subtitle = 'Thali: SOLD OUT (0 left)';
          bg = '#fef2f2';
          accent = '#b91c1c';
        } else if (thali) {
          subtitle = `Thali: ${thali.quantity} left (₹${thali.price} virtual)`;
          bg = '#fffbeb';
          accent = '#d97706';
        }
      } else if (pending.length > 0) {
        subtitle = `★ ORDER READY (${pending.length}) • Press E`;
        bg = '#ecfdf5';
        accent = '#059669';
      } else {
        const totalStock = offers.reduce((acc, o) => acc + o.quantity, 0);
        subtitle = totalStock > 0 ? `${offers.length} items • ${totalStock} in stock` : 'SOLD OUT';
      }

      const ctx = vis.badgeCanvas.getContext('2d')!;
      drawBadge(
        ctx,
        vis.badgeCanvas.width,
        vis.badgeCanvas.height,
        v.displayName.replace(' (Fictional)', ''),
        subtitle,
        bg,
        accent,
      );
      vis.badgeTex.needsUpdate = true;
      (vis.beaconRing.material as THREE.MeshBasicMaterial).color.set(accent);
    }
  }

  private async buildFacilitiesAndHelpers(): Promise<void> {
    const benchTemplate = await this.loadModel('bench.glb');
    const helperAv = await this.loadModel('male_casual.glb');
    const helperAv2 = await this.loadModel('female_dress.glb');

    const kioskColors: Record<string, number> = {
      water: 0x0284c7,
      rest_area: 0x65a30d,
      toilet: 0x475569,
      information: 0xd97706,
      accessibility: 0x7c3aed,
    };

    for (const f of this.store.facilities) {
      const y = this.terrain.getHeight(f.x, f.z);
      const color = kioskColors[f.type] ?? 0x0f766e;

      if (f.type === 'rest_area' && benchTemplate) {
        for (const ox of [-2.0, 2.0]) {
          const b = benchTemplate.clone(true);
          b.position.set(f.x + ox, y, f.z);
          b.scale.setScalar(1.5);
          this.root.add(b);
        }
      } else {
        const kiosk = new THREE.Group();
        kiosk.position.set(f.x, y, f.z);
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(2.2, 2.2, 2.2),
          new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85, flatShading: true }),
        );
        body.position.y = 1.1;
        body.castShadow = true;
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(2.8, 0.35, 2.8),
          new THREE.MeshStandardMaterial({ color, roughness: 0.65, flatShading: true }),
        );
        cap.position.y = 2.38;
        kiosk.add(body, cap);
        this.root.add(kiosk);
      }

      const b = makeTextBadge(f.displayName.replace(' (Fictional)', ''), `Simulated: ${f.status}`, '#f0f9ff', '#0369a1');
      b.sprite.position.set(f.x, y + 3.6, f.z);
      b.sprite.scale.set(4.3, 1.05, 1);
      this.root.add(b.sprite);
    }

    for (let i = 0; i < this.store.helpers.length; i++) {
      const h = this.store.helpers[i];
      const y = this.terrain.getHeight(h.x, h.z);
      const g = new THREE.Group();
      g.position.set(h.x, y, h.z);
      g.rotation.y = h.rotY;
      const av = (i === 0 ? helperAv : helperAv2)?.clone(true);
      if (av) {
        normalizeAvatarHeight(av, 1.75);
        g.add(av);
      }
      // Subtle seva armband/vest ring
      const vest = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.3, 0.25, 10),
        new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.6 }),
      );
      vest.position.y = 1.05;
      g.add(vest);
      const b = makeTextBadge(h.displayName, 'Helper NPC • Press E', '#fff7ed', '#c2410c');
      b.sprite.position.set(0, 2.6, 0);
      b.sprite.scale.set(3.8, 0.95, 1);
      g.add(b.sprite);
      this.root.add(g);
      this.helperVisuals.set(h.id, g);
    }
  }

  private async buildPilgrims(): Promise<void> {
    for (let i = 0; i < this.store.pilgrims.length; i++) {
      const p = this.store.pilgrims[i];
      const model = await this.loadModel(p.model);
      const root = new THREE.Group();
      const y = this.terrain.getHeight(p.x, p.z);
      root.position.set(p.x, y, p.z);

      let modelRoot: THREE.Object3D;
      if (model) {
        normalizeAvatarHeight(model, 1.72);
        modelRoot = model;
        root.add(modelRoot);
      } else {
        const cap = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.32, 0.95, 4, 8),
          new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xea580c : 0x0f766e, roughness: 0.8 }),
        );
        cap.position.y = 0.8;
        cap.castShadow = true;
        modelRoot = cap;
        root.add(cap);
      }

      this.root.add(root);
      this.pilgrimVisuals.set(p.id, { id: p.id, root, modelRoot, baseY: modelRoot.position.y, phase: i * 1.17 });
    }
  }

  private async buildStreetVehiclesAndDecor(): Promise<void> {
    const autoModel = await this.loadModel('autorickshaw_placeholder.glb');
    const busModel = await this.loadModel('city_bus_placeholder.glb');
    const sedanModel = await this.loadModel('sedan.glb');
    const treeModel = await this.loadModel('broadleaf_tree_placeholder.glb');
    const oakModel = await this.loadModel('tree_oak.glb');
    const bushModel = await this.loadModel('plant_bush.glb');
    const rockModel = await this.loadModel('rock_small_a.glb');

    const placements: Array<{ model: THREE.Group | null; x: number; z: number; rot: number; scale: number }> = [
      { model: autoModel, x: -2, z: 32, rot: Math.PI * 0.15, scale: 1.05 },
      { model: autoModel, x: 42, z: 24, rot: -Math.PI * 0.55, scale: 1.05 },
      { model: busModel, x: 26, z: 54, rot: Math.PI * 0.05, scale: 1.0 },
      { model: sedanModel, x: -24, z: 54, rot: Math.PI * 0.48, scale: 1.1 },
    ];
    for (const pl of placements) {
      if (!pl.model) continue;
      const obj = pl.model.clone(true);
      obj.position.set(pl.x, this.terrain.getHeight(pl.x, pl.z), pl.z);
      obj.rotation.y = pl.rot;
      obj.scale.setScalar(pl.scale);
      this.root.add(obj);
    }

    // Perimeter trees & riverfront bushes (kept strictly off central walking paths)
    const treeSpots: [number, number, number][] = [
      [-60, 26, 1.3], [-52, -16, 1.15], [-38, 60, 1.25], [-8, 52, 1.1],
      [18, 42, 1.2], [54, 30, 1.3], [58, -8, 1.15], [46, -28, 1.25],
      [-28, -28, 1.1], [8, -26, 1.35], [-74, 34, 1.2], [72, 12, 1.3],
    ];
    for (let i = 0; i < treeSpots.length; i++) {
      const [tx, tz, ts] = treeSpots[i];
      const src = i % 2 === 0 ? treeModel : oakModel;
      if (!src) continue;
      const t = src.clone(true);
      t.position.set(tx, this.terrain.getHeight(tx, tz) - 0.1, tz);
      t.rotation.y = (i * 1.3) % (Math.PI * 2);
      t.scale.setScalar(ts);
      this.root.add(t);
    }

    // Instanced riverfront bushes/rocks if available (low draw call count!)
    const bushSpots: [number, number][] = [
      [-64, 22], [-66, 18], [-62, -6], [-48, 30], [-20, 40], [16, 46], [42, 34], [28, -12],
    ];
    for (let i = 0; i < bushSpots.length; i++) {
      const [bx, bz] = bushSpots[i];
      const src = i % 3 === 0 ? rockModel : bushModel;
      if (!src) continue;
      const obj = src.clone(true);
      obj.position.set(bx, this.terrain.getHeight(bx, bz), bz);
      obj.scale.setScalar(i % 3 === 0 ? 1.4 : 1.1);
      this.root.add(obj);
    }
  }

  private async buildFestivalLayer(): Promise<void> {
    const tentModel = await this.loadModel('temporary_tent_placeholder.glb');
    const barrierModel = await this.loadModel('construction_barrier.glb');

    // Fictional temporary Kumbh tents on open apron (only shown in festival_simulation mode)
    const tents: [number, number, number, number][] = [
      [-58, 32, 0.25, 0xf97316],
      [-52, 40, 0.18, 0xfb923c],
      [-66, 38, 0.35, 0xf59e0b],
      [48, 18, -0.35, 0xea580c],
    ];
    for (const [tx, tz, rot, color] of tents) {
      const y = this.terrain.getHeight(tx, tz);
      if (tentModel) {
        const t = tentModel.clone(true);
        t.position.set(tx, y, tz);
        t.rotation.y = rot;
        t.scale.setScalar(1.35);
        t.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) {
            (c as THREE.Mesh).material = new THREE.MeshStandardMaterial({
              color,
              roughness: 0.85,
              flatShading: true,
            });
          }
        });
        this.festivalGroup.add(t);
      }
    }

    // Gentle crowd queue guide barriers near Ramkund approach
    if (barrierModel) {
      for (let i = 0; i < 3; i++) {
        const bx = -58;
        const bz = -6 + i * 4.5;
        const b = barrierModel.clone(true);
        b.position.set(bx, this.terrain.getHeight(bx, bz), bz);
        b.rotation.y = Math.PI * 0.5;
        b.scale.setScalar(1.1);
        this.festivalGroup.add(b);
      }
    }
  }

  private async buildPlanned2027Layer(): Promise<void> {
    const colGeo = new THREE.CylinderGeometry(0.28, 0.28, 12, 8);
    const colMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.42,
    });
    const capGeo = new THREE.OctahedronGeometry(1.1, 0);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0369a1,
      emissiveIntensity: 0.6,
      flatShading: true,
    });

    for (const m of this.store.plannedMarkers) {
      const y = this.terrain.getHeight(m.x, m.z);
      const beam = new THREE.Mesh(colGeo, colMat);
      beam.position.set(m.x, y + 6, m.z);
      const gem = new THREE.Mesh(capGeo, capMat);
      gem.position.set(m.x, y + 12.8, m.z);
      const badge = makeTextBadge(m.title, m.statusLabel, '#e0f2fe', '#0284c7');
      badge.sprite.position.set(m.x, y + 15.2, m.z);
      badge.sprite.scale.set(6.4, 1.55, 1);
      this.plannedGroup.add(beam, gem, badge.sprite);
    }
  }

  updateScenarioVisibility(): void {
    const s = this.store.scenario;
    this.festivalGroup.visible = s === 'festival_simulation';
    this.plannedGroup.visible = s === 'planned_2027';
  }

  updateDynamic(elapsedSec: number, poses: Map<string, { x: number; z: number; yaw: number; moving: boolean }>): void {
    // Animate pulsing vendor rings
    for (const vis of this.vendorVisuals.values()) {
      const s = 1 + Math.sin(elapsedSec * 3.0) * 0.055;
      vis.beaconRing.scale.set(s, s, 1);
    }

    // Update pilgrim NPC poses with lightweight procedural walk bob/sway
    for (const [id, vis] of this.pilgrimVisuals) {
      const pose = poses.get(id);
      if (!pose) continue;
      const y = this.terrain.getHeight(pose.x, pose.z);
      vis.root.position.set(pose.x, y, pose.z);
      vis.root.rotation.y = pose.yaw;
      if (pose.moving) {
        const w = elapsedSec * 7.5 + vis.phase;
        vis.modelRoot.position.y = vis.baseY + Math.abs(Math.sin(w)) * 0.09;
        vis.modelRoot.rotation.z = Math.sin(w) * 0.04;
      } else {
        vis.modelRoot.position.y = vis.baseY;
        vis.modelRoot.rotation.z = 0;
      }
    }
  }
}
