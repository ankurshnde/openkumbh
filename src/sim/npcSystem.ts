import { PILGRIM_PATROL_POINTS } from './seedData';
import type { SimulationStore } from './simulation';

export interface NpcRuntimePose {
  id: string;
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  speed: number;
}

/**
 * Lightweight finite-state machine for Pilgrim NPCs.
 * No LLMs, no heavy per-frame pathfinding — deterministic patrol & visit states.
 */
export class NpcSystem {
  private poses = new Map<string, NpcRuntimePose>();
  private readonly store: SimulationStore;

  constructor(store: SimulationStore) {
    this.store = store;
    for (const p of store.pilgrims) {
      this.poses.set(p.id, {
        id: p.id,
        x: p.x,
        z: p.z,
        yaw: 0,
        moving: true,
        speed: 1.35 + ((p.id.charCodeAt(p.id.length - 1) % 5) * 0.14),
      });
    }
  }

  getPose(id: string): NpcRuntimePose | undefined {
    return this.poses.get(id);
  }

  update(dt: number, playerX: number, playerZ: number): void {
    const activeRadiusSq = 180 * 180; // Only step nearby pilgrims

    for (const p of this.store.pilgrims) {
      const pose = this.poses.get(p.id);
      if (!pose) continue;

      const dpx = p.x - playerX;
      const dpz = p.z - playerZ;
      if (dpx * dpx + dpz * dpz > activeRadiusSq) {
        pose.moving = false;
        continue;
      }

      if (p.state === 'visiting' || p.state === 'resting' || p.state === 'browsing') {
        p.waitTimer -= dt;
        pose.moving = false;
        if (p.waitTimer <= 0) {
          p.state = 'walking';
          p.targetIndex = (p.targetIndex + 1 + (p.needs.length % 2)) % PILGRIM_PATROL_POINTS.length;
        }
        continue;
      }

      const target = PILGRIM_PATROL_POINTS[p.targetIndex];
      const dx = target.x - p.x;
      const dz = target.z - p.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 1.8) {
        p.state = target.name.includes('Bazaar')
          ? 'browsing'
          : target.name.includes('Ramkund') || target.name.includes('Temple')
            ? 'visiting'
            : 'resting';
        p.waitTimer = 2.8 + (p.targetIndex % 3) * 1.4;
        pose.moving = false;
        continue;
      }

      const step = Math.min(dist, pose.speed * dt);
      p.x += (dx / dist) * step;
      p.z += (dz / dist) * step;
      pose.x = p.x;
      pose.z = p.z;
      pose.yaw = Math.atan2(dx, dz);
      pose.moving = true;
    }
  }
}
