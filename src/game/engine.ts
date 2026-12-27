import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PLAYER_SPAWN } from '../sim/seedData';
import { NpcSystem } from '../sim/npcSystem';
import type { SimulationStore } from '../sim/simulation';
import type { DistrictManifest, InteractableInfo } from '../types';
import { AmbientAudio } from '../world/audio';
import { ChunkManager } from '../world/chunkManager';
import { PropsAndLandmarks } from '../world/propsAndLandmarks';
import { TerrainSystem } from '../world/terrain';
import { InputController } from './input';

export interface HudFrameState {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  fps: number;
  activeChunks: number;
  totalChunks: number;
  drawCalls: number;
  triangles: number;
  nearest: InteractableInfo | null;
}

export class GameEngine {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly input: InputController;
  readonly audio = new AmbientAudio();
  readonly store: SimulationStore;
  readonly npcSystem: NpcSystem;

  private rapier!: typeof RAPIER;
  private physicsWorld!: RAPIER.World;
  private playerBody!: RAPIER.RigidBody;
  private playerCollider!: RAPIER.Collider;
  private characterController!: RAPIER.KinematicCharacterController;

  private terrain!: TerrainSystem;
  private chunks!: ChunkManager;
  private props!: PropsAndLandmarks;

  private playerGroup = new THREE.Group();
  private playerModel: THREE.Object3D = new THREE.Group();
  private playerBaseY = 0;
  private playerYaw = PLAYER_SPAWN.yaw;
  private playerX = PLAYER_SPAWN.x;
  private playerZ = PLAYER_SPAWN.z;

  private camYaw = PLAYER_SPAWN.yaw;
  private camPitch = 0.34;
  private camDist = 7.8;

  // Waypoint visuals
  private waypointBeacon = new THREE.Group();
  private guideArrow = new THREE.Mesh();

  private rafId = 0;
  private lastTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private streamTimer = 0;
  private saveTimer = 0;
  private hudTimer = 0;

  onHudUpdate?: (state: HudFrameState) => void;
  onInteractVendor?: (vendorId: string) => void;
  onInteractHelper?: (helperId: string) => void;

  private nearestInteractable: InteractableInfo | null = null;

  constructor(canvas: HTMLCanvasElement, store: SimulationStore) {
    this.canvas = canvas;
    this.store = store;
    this.npcSystem = new NpcSystem(store);
    this.input = new InputController(canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'default',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.3, 620);

    this.setupAtmosphere();
    this.setupWaypointVisuals();
    this.bindResize();
  }

  private setupAtmosphere(): void {
    // Warm Nashik golden-morning sky
    this.scene.background = new THREE.Color(0xcde4f2);
    this.scene.fog = new THREE.FogExp2(0xe4dfd1, 0.0032);

    const hemi = new THREE.HemisphereLight(0xfff4df, 0x9c8260, 0.92);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffdfb0, 1.45);
    sun.position.set(85, 115, 62);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 310;
    const d = 110;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0x9bd2e8, 0.35);
    fill.position.set(-70, 35, -60);
    this.scene.add(fill);
  }

  private setupWaypointVisuals(): void {
    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.85, 18, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    col.position.y = 9;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 2.3, 24),
      new THREE.MeshBasicMaterial({ color: 0xd97706, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.25;
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85, 0),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.65 }),
    );
    diamond.position.y = 7.2;
    this.waypointBeacon.add(col, ring, diamond);
    this.waypointBeacon.visible = false;
    this.scene.add(this.waypointBeacon);

    // Floating directional chevron above player head
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.8);
    arrowShape.lineTo(-0.48, -0.45);
    arrowShape.lineTo(0, -0.15);
    arrowShape.lineTo(0.48, -0.45);
    arrowShape.closePath();
    const ag = new THREE.ExtrudeGeometry(arrowShape, { depth: 0.14, bevelEnabled: false });
    ag.rotateX(-Math.PI / 2);
    this.guideArrow = new THREE.Mesh(
      ag,
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.5,
      }),
    );
    this.guideArrow.position.y = 2.65;
    this.guideArrow.visible = false;
    this.playerGroup.add(this.guideArrow);
  }

  private bindResize(): void {
    const resize = () => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener('resize', resize);
  }

  async init(manifest: DistrictManifest, savedPos: { x: number; z: number; yaw: number } | null): Promise<void> {
    await RAPIER.init();
    this.rapier = RAPIER;
    this.physicsWorld = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    this.terrain = await TerrainSystem.load(manifest.heightmap.metaFile, manifest.heightmap.binFile);
    this.scene.add(this.terrain.mesh);

    this.chunks = new ChunkManager(manifest, this.terrain, RAPIER, this.physicsWorld);
    this.scene.add(this.chunks.rootGroup);
    await this.chunks.preloadCore();

    this.props = new PropsAndLandmarks(this.store, this.terrain);
    this.scene.add(this.props.root);
    await this.props.populate();

    await this.setupPlayer(savedPos ?? PLAYER_SPAWN);

    // Subscribe to simulation state changes so world badges & scenario layers stay live-synced
    this.store.subscribe(() => {
      this.props.refreshVendorBadges();
      this.props.updateScenarioVisibility();
    });

    this.input.onFirstGesture = () => {
      void this.audio.unlock();
    };
    this.input.onInteract = () => {
      this.triggerInteract();
    };

    // Expose read-only diagnostic handle for local testing (no cheats/bypass)
    (window as unknown as Record<string, unknown>).__openKumbh = {
      getState: () => ({
        player: { x: Number(this.playerX.toFixed(2)), z: Number(this.playerZ.toFixed(2)), yaw: Number(this.playerYaw.toFixed(2)) },
        wallet: this.store.wallet,
        scenario: this.store.scenario,
        thaliStock: this.store.getOffer(this.store.thaliOfferId)?.quantity ?? null,
        orders: this.store.orders,
        inventory: this.store.inventory,
        waypoint: this.store.waypoint,
        activeChunks: this.chunks.activeChunkCount,
        fps: Math.round(this.currentFps),
        nearest: this.nearestInteractable,
      }),
    };
  }

  private async setupPlayer(spawn: { x: number; z: number; yaw: number }): Promise<void> {
    this.playerX = spawn.x;
    this.playerZ = spawn.z;
    this.playerYaw = spawn.yaw;
    this.camYaw = spawn.yaw + Math.PI;

    const loader = new GLTFLoader();
    try {
      const gltf = await loader.loadAsync('./assets/models/male_casual.glb');
      const obj = gltf.scene;
      obj.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          const m = c as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          // Give untextured gray player mesh a warm Nashik saffron-kurta look
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat && !mat.map && mat.color) {
            const name = (mat.name || m.name || '').toLowerCase();
            if (name.includes('shirt') || name.includes('torso') || name.includes('top') || name.includes('body')) {
              m.material = mat.clone();
              (m.material as THREE.MeshStandardMaterial).color.set(0xea580c);
            } else if (name.includes('skin') || name.includes('head') || name.includes('face') || name.includes('hand')) {
              m.material = mat.clone();
              (m.material as THREE.MeshStandardMaterial).color.set(0x8d5524);
            } else if (name.includes('pant') || name.includes('leg') || name.includes('short')) {
              m.material = mat.clone();
              (m.material as THREE.MeshStandardMaterial).color.set(0x334155);
            } else if (mat.color.r > 0.7 && mat.color.g > 0.7 && mat.color.b > 0.7) {
              m.material = mat.clone();
              (m.material as THREE.MeshStandardMaterial).color.set(0xd97706);
            }
          }
        }
      });
      this.playerModel = obj;
    } catch {
      const fallback = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.32, 0.95, 4, 8),
        new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.7 }),
      );
      fallback.position.y = 0.85;
      fallback.castShadow = true;
      this.playerModel = fallback;
    }

    // Ground-plane saffron selection ring + normalized human height (~1.78m)
    const scarf = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.62, 24),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      }),
    );
    scarf.rotation.x = -Math.PI / 2;
    scarf.position.y = 0.2;
    const box = new THREE.Box3().setFromObject(this.playerModel);
    const sizeY = Math.max(0.1, box.max.y - box.min.y);
    const targetH = 1.78;
    const scale = targetH / sizeY;
    this.playerModel.scale.setScalar(scale);
    this.playerBaseY = -box.min.y * scale;
    this.playerModel.position.y = this.playerBaseY;
    this.playerGroup.add(this.playerModel, scarf);
    this.playerGroup.position.set(this.playerX, this.terrain.getHeight(this.playerX, this.playerZ), this.playerZ);
    this.playerGroup.rotation.y = this.playerYaw;
    this.scene.add(this.playerGroup);

    // Rapier kinematic capsule collider for solid building collisions
    const bodyDesc = this.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
      this.playerX,
      this.terrain.getHeight(this.playerX, this.playerZ) + 1.0,
      this.playerZ,
    );
    this.playerBody = this.physicsWorld.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.capsule(0.45, 0.42);
    this.playerCollider = this.physicsWorld.createCollider(colDesc, this.playerBody);
    this.characterController = this.physicsWorld.createCharacterController(0.08);
    this.characterController.setMaxSlopeClimbAngle(Math.PI * 0.35);
    this.characterController.setMinSlopeSlideAngle(Math.PI * 0.3);
  }

  resetPlayer(pos: { x: number; z: number; yaw: number }): void {
    this.playerX = pos.x;
    this.playerZ = pos.z;
    this.playerYaw = pos.yaw;
    this.camYaw = pos.yaw + Math.PI;
    const y = this.terrain.getHeight(pos.x, pos.z);
    this.playerBody.setTranslation({ x: pos.x, y: y + 1.0, z: pos.z }, true);
    this.playerGroup.position.set(pos.x, y, pos.z);
    this.chunks.updateStreaming(pos.x, pos.z);
  }

  getPlayerPose(): { x: number; z: number; yaw: number } {
    return { x: this.playerX, z: this.playerZ, yaw: this.playerYaw };
  }

  triggerInteract(): void {
    const target = this.nearestInteractable;
    if (!target) return;
    if (target.kind === 'vendor') {
      const pending = this.store.getPendingOrdersForVendor(target.id);
      if (pending.length > 0) {
        const res = this.store.collectOrder(pending[0].orderId);
        if (res.ok) this.audio.playBell();
        return;
      }
      this.onInteractVendor?.(target.id);
    } else if (target.kind === 'helper') {
      const h = this.store.helpers.find((x) => x.id === target.id);
      if (h) this.store.notifyToast(`${h.displayName}: ${h.tip}`, 'info');
      this.onInteractHelper?.(target.id);
    } else if (target.kind === 'facility') {
      const f = this.store.facilities.find((x) => x.id === target.id);
      if (f) this.store.notifyToast(`${f.displayName} (${f.status}): ${f.note}`, 'info');
    } else if (target.kind === 'landmark') {
      this.store.markLandmarkVisited(target.id, target.label);
      this.audio.playBell();
    }
  }

  start(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.step(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    cancelAnimationFrame(this.rafId);
  }

  private step(dt: number): void {
    this.store.elapsedSec += dt;

    // 1. Camera look input
    const look = this.input.consumeLook();
    if (look.dx !== 0 || look.dy !== 0) {
      this.camYaw -= look.dx * 0.0055;
      this.camPitch = Math.max(0.14, Math.min(0.95, this.camPitch + look.dy * 0.0045));
    }
    if (look.zoom !== 0) {
      this.camDist = Math.max(5.5, Math.min(24, this.camDist + look.zoom * 1.2));
    }

    // 2. Player movement relative to camera yaw with Rapier collision resolution
    const move = this.input.getMove();
    const speed = move.sprint ? 11.0 : 6.4;
    let moving = false;

    if (move.x !== 0 || move.y !== 0) {
      moving = true;
      const forwardX = -Math.sin(this.camYaw);
      const forwardZ = -Math.cos(this.camYaw);
      const rightX = Math.cos(this.camYaw);
      const rightZ = -Math.sin(this.camYaw);

      const dirX = forwardX * move.y + rightX * move.x;
      const dirZ = forwardZ * move.y + rightZ * move.x;
      const desiredX = dirX * speed * dt;
      const desiredZ = dirZ * speed * dt;

      this.characterController.computeColliderMovement(this.playerCollider, {
        x: desiredX,
        y: 0,
        z: desiredZ,
      });
      const corrected = this.characterController.computedMovement();
      const nextX = Math.max(-220, Math.min(220, this.playerX + corrected.x));
      // Keep player out of deep Godavari river channel (west of ghat edge)
      const clampedX = Math.max(-86, nextX);
      const nextZ = Math.max(-180, Math.min(180, this.playerZ + corrected.z));

      this.playerX = clampedX;
      this.playerZ = nextZ;

      const targetYaw = Math.atan2(dirX, dirZ);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * Math.min(1, dt * 12);
    }

    const groundY = this.terrain.getHeight(this.playerX, this.playerZ);
    this.playerBody.setNextKinematicTranslation({ x: this.playerX, y: groundY + 1.0, z: this.playerZ });
    this.physicsWorld.step();

    this.playerGroup.position.set(this.playerX, groundY, this.playerZ);
    this.playerGroup.rotation.y = this.playerYaw;
    if (moving) {
      const w = this.store.elapsedSec * (move.sprint ? 12 : 8.5);
      this.playerModel.position.y = this.playerBaseY + Math.abs(Math.sin(w)) * 0.1;
      this.playerModel.rotation.z = Math.sin(w) * 0.04;
    } else {
      this.playerModel.position.y = this.playerBaseY;
      this.playerModel.rotation.z = 0;
    }

    // 3. Smooth third-person follow camera
    const camOffsetX = Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const camOffsetY = Math.sin(this.camPitch) * this.camDist + 1.8;
    const camOffsetZ = Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const desiredCam = new THREE.Vector3(
      this.playerX + camOffsetX,
      Math.max(groundY + 1.4, groundY + camOffsetY),
      this.playerZ + camOffsetZ,
    );
    this.camera.position.lerp(desiredCam, Math.min(1, dt * 10));
    this.camera.lookAt(this.playerX, groundY + 1.25, this.playerZ);

    // 4. Waypoint beacon & guide arrow
    const wp = this.store.waypoint;
    if (wp) {
      const wy = this.terrain.getHeight(wp.x, wp.z);
      this.waypointBeacon.visible = true;
      this.waypointBeacon.position.set(wp.x, wy, wp.z);
      this.waypointBeacon.children[2].rotation.y = this.store.elapsedSec * 2.2;
      this.waypointBeacon.children[2].position.y = 7.2 + Math.sin(this.store.elapsedSec * 3) * 0.4;

      const dx = wp.x - this.playerX;
      const dz = wp.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      this.guideArrow.visible = dist > 5.0;
      // Local rotation on playerGroup to point straight to waypoint
      const worldAngle = Math.atan2(dx, dz);
      this.guideArrow.rotation.y = worldAngle - this.playerYaw + Math.PI;
    } else {
      this.waypointBeacon.visible = false;
      this.guideArrow.visible = false;
    }

    // 5. Pilgrim NPC FSM & gentle water shimmer
    this.npcSystem.update(dt, this.playerX, this.playerZ);
    const poses = new Map<string, { x: number; z: number; yaw: number; moving: boolean }>();
    for (const p of this.store.pilgrims) {
      const pose = this.npcSystem.getPose(p.id);
      if (pose) poses.set(p.id, pose);
    }
    this.props.updateDynamic(this.store.elapsedSec, poses);

    // 6. Landmark auto-discovery & nearest interactable
    for (const lm of this.store.landmarks) {
      if (!this.store.visitedLandmarks.has(lm.id) && Math.hypot(lm.x - this.playerX, lm.z - this.playerZ) < 12) {
        this.store.markLandmarkVisited(lm.id, lm.label);
        this.audio.playBell();
      }
    }
    this.nearestInteractable = this.computeNearestInteractable();

    // 7. Periodic chunk streaming & autosave
    this.streamTimer += dt;
    if (this.streamTimer >= 0.5) {
      this.streamTimer = 0;
      this.chunks.updateStreaming(this.playerX, this.playerZ);
    }
    this.saveTimer += dt;
    if (this.saveTimer >= 5.0) {
      this.saveTimer = 0;
      this.store.save(this.getPlayerPose());
    }

    // 8. FPS counter & throttled HUD update
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.onHudUpdate?.({
        playerX: this.playerX,
        playerZ: this.playerZ,
        playerYaw: this.playerYaw,
        fps: Math.round(this.currentFps),
        activeChunks: this.chunks.activeChunkCount,
        totalChunks: this.chunks.manifest.chunks.length,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        nearest: this.nearestInteractable,
      });
    }
  }

  private computeNearestInteractable(): InteractableInfo | null {
    let best: { d: number; info: InteractableInfo } | null = null;
    const consider = (d: number, maxD: number, info: InteractableInfo) => {
      if (d <= maxD && (!best || d < best.d)) best = { d, info };
    };

    for (const v of this.store.vendors) {
      const d = Math.hypot(v.x - this.playerX, v.z - this.playerZ);
      const pending = this.store.getPendingOrdersForVendor(v.id);
      if (pending.length > 0) {
        consider(d, 7.5, {
          id: v.id,
          kind: 'vendor',
          label: v.displayName,
          prompt: `Collect ${pending[0].itemLabel} (${pending[0].orderId})`,
          subtext: `Press E or tap Interact • Ready for pickup`,
          x: v.x,
          z: v.z,
        });
      } else {
        const thali = v.id === this.store.thaliVendorId ? this.store.getOffer(this.store.thaliOfferId) : null;
        const sub = thali
          ? thali.quantity === 0
            ? 'Vegetarian Thali: SOLD OUT'
            : `Vegetarian Thali: ${thali.quantity} left (₹${thali.price} virtual)`
          : `${v.hours} • Press E to open Bazaar`;
        consider(d, 6.8, {
          id: v.id,
          kind: 'vendor',
          label: v.displayName,
          prompt: `Browse ${v.displayName.replace(' (Fictional)', '')}`,
          subtext: sub,
          x: v.x,
          z: v.z,
        });
      }
    }

    for (const h of this.store.helpers) {
      const d = Math.hypot(h.x - this.playerX, h.z - this.playerZ);
      consider(d, 6.0, {
        id: h.id,
        kind: 'helper',
        label: h.displayName,
        prompt: `Ask ${h.displayName}`,
        subtext: 'Simulated Seva volunteer • Press E',
        x: h.x,
        z: h.z,
      });
    }

    for (const f of this.store.facilities) {
      const d = Math.hypot(f.x - this.playerX, f.z - this.playerZ);
      consider(d, 5.5, {
        id: f.id,
        kind: 'facility',
        label: f.displayName,
        prompt: `Inspect ${f.displayName.replace(' (Fictional)', '')}`,
        subtext: `Simulated status: ${f.status}`,
        x: f.x,
        z: f.z,
      });
    }

    return best ? (best as { d: number; info: InteractableInfo }).info : null;
  }
}
