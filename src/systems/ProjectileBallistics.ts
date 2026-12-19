import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { BodyPartId } from '../core/types';
import { TacticalAudioEngine } from '../engine/ProceduralTexturesAndAudio';
import { disposeObjectTree } from '../engine/SceneDisposal';

export const BALLISTIC_GRAVITY = 9.81;

/**
 * Pure ballistic integrator step (semi-implicit Euler with gravity drop & mild air drag).
 * Exported directly for deterministic unit testing of bullet drop & travel time.
 */
export function stepBallisticVelocityAndPos(
  pos: { x: number; y: number; z: number },
  vel: { x: number; y: number; z: number },
  dt: number,
  gravity = BALLISTIC_GRAVITY,
  dragCoeff = 0.00035
): void {
  const speed = Math.hypot(vel.x, vel.y, vel.z);
  const dragScale = Math.max(0.85, 1 - dragCoeff * speed * dt);
  vel.x *= dragScale;
  vel.y = vel.y * dragScale - gravity * dt;
  vel.z *= dragScale;

  pos.x += vel.x * dt;
  pos.y += vel.y * dt;
  pos.z += vel.z * dt;
}

export interface FiredProjectileSpec {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  muzzleVelocity: number; // m/s
  ammoTplId: string;
  damageMultiplier: number;
  bulletColor: number;
  maxRange?: number;
}

export interface ProjectileHitCallbacks {
  physicsWorld: RAPIER_NS.World | null;
  rapier: typeof RAPIER_NS;
  ignoreCollider: RAPIER_NS.Collider | null;
  destructibleMeshes: THREE.Mesh[];
  targetHitboxes: THREE.Mesh[];
  onHitDestructible?: (type: 'glass' | 'barrel', id: string, hitPoint: THREE.Vector3) => void;
  onHitTarget?: (
    userData: Record<string, unknown>,
    ammoTplId: string,
    damageMultiplier: number,
    hitDir: { x: number; y: number; z: number },
    hitPoint: THREE.Vector3
  ) => void;
}

interface PooledProjectile {
  active: boolean;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  ammoTplId: string;
  damageMultiplier: number;
  traveled: number;
  maxRange: number;
  life: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

interface PooledImpactSpark {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface PooledShellCasing {
  active: boolean;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
}

/**
 * Physical Ballistic Projectile Engine + Zero-GC Object Pools for Tracers,
 * Impact Sparks, and Ejected Brass Shell Casings.
 */
export class ProjectileBallisticsManager {
  private projectiles: PooledProjectile[] = [];
  private sparks: PooledImpactSpark[] = [];
  private shells: PooledShellCasing[] = [];

  private sharedBulletGeo: THREE.CylinderGeometry;
  private sharedSparkGeo: THREE.OctahedronGeometry;
  private sharedShellGeo: THREE.CylinderGeometry;
  private sharedShellMat: THREE.MeshStandardMaterial;

  private raycaster = new THREE.Raycaster();
  private readonly _segDir = new THREE.Vector3();
  private readonly _hitPoint = new THREE.Vector3();
  private readonly _lookTarget = new THREE.Vector3();

  public poolSpawnCount = 0;

  constructor(private scene: THREE.Scene, private audio: TacticalAudioEngine) {
    // 1. Pooled Tracer Bolts (64 slots)
    this.sharedBulletGeo = new THREE.CylinderGeometry(0.012, 0.018, 1.35, 6);
    this.sharedBulletGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.92 });
      const mesh = new THREE.Mesh(this.sharedBulletGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.projectiles.push({
        active: false,
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        ammoTplId: '',
        damageMultiplier: 1,
        traveled: 0,
        maxRange: 320,
        life: 0,
        mesh,
        mat,
      });
    }

    // 2. Pooled Impact Sparks / Dust Bursts (48 slots)
    this.sharedSparkGeo = new THREE.OctahedronGeometry(0.055, 0);
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.9 });
      const mesh = new THREE.Mesh(this.sharedSparkGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparks.push({
        active: false,
        mesh,
        mat,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.25,
      });
    }

    // 3. Pooled Brass Shell Casings (32 slots)
    this.sharedShellGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.032, 6);
    this.sharedShellMat = new THREE.MeshStandardMaterial({ color: 0xd9a738, roughness: 0.28, metalness: 0.9 });
    for (let i = 0; i < 32; i++) {
      const mesh = new THREE.Mesh(this.sharedShellGeo, this.sharedShellMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shells.push({
        active: false,
        mesh,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.95,
      });
    }
  }

  public spawnProjectile(spec: FiredProjectileSpec): boolean {
    const slot = this.projectiles.find((p) => !p.active);
    if (!slot) return false;

    const velMag = Math.max(120, Math.min(950, spec.muzzleVelocity));
    slot.active = true;
    slot.pos.copy(spec.origin);
    slot.prevPos.copy(spec.origin);
    slot.vel.copy(spec.direction).normalize().multiplyScalar(velMag);
    slot.ammoTplId = spec.ammoTplId;
    slot.damageMultiplier = spec.damageMultiplier;
    slot.traveled = 0;
    slot.maxRange = spec.maxRange ?? 340;
    slot.life = 2.6;
    slot.mat.color.setHex(spec.bulletColor);
    slot.mesh.position.copy(spec.origin).addScaledVector(spec.direction, 0.7);
    this._lookTarget.copy(spec.origin).addScaledVector(spec.direction, 5);
    slot.mesh.lookAt(this._lookTarget);
    slot.mesh.visible = true;
    this.poolSpawnCount++;
    return true;
  }

  public ejectShellCasing(originWorld: THREE.Vector3, rightDir: THREE.Vector3, upDir: THREE.Vector3, forwardDir: THREE.Vector3): void {
    const slot = this.shells.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.85;
    slot.pos.copy(originWorld).addScaledVector(rightDir, 0.22).addScaledVector(upDir, -0.06).addScaledVector(forwardDir, 0.34);
    slot.vel
      .copy(rightDir)
      .multiplyScalar(2.4 + Math.random() * 1.1)
      .addScaledVector(upDir, 1.5 + Math.random() * 0.7)
      .addScaledVector(forwardDir, -0.5 + Math.random() * 0.6);
    slot.rotVel.set(14 + Math.random() * 10, 12 + Math.random() * 10, 18 + Math.random() * 12);
    slot.mesh.position.copy(slot.pos);
    slot.mesh.visible = true;
  }

  public spawnImpactBurst(point: THREE.Vector3, colorHex = 0xfbbf24, count = 4): void {
    let spawned = 0;
    for (const sp of this.sparks) {
      if (sp.active) continue;
      sp.active = true;
      sp.age = 0;
      sp.maxAge = 0.18 + Math.random() * 0.14;
      sp.mat.color.setHex(colorHex);
      sp.mat.opacity = 0.92;
      sp.mesh.position.copy(point);
      sp.mesh.scale.setScalar(0.8 + Math.random() * 0.6);
      sp.vel.set((Math.random() - 0.5) * 6, 1.2 + Math.random() * 4.5, (Math.random() - 0.5) * 6);
      sp.mesh.visible = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  public update(dt: number, ctx: ProjectileHitCallbacks): void {
    const safeDt = Math.min(0.05, Math.max(0.0001, dt));

    // 1. Step active physical ballistic projectiles with swept segment collision
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.prevPos.copy(p.pos);
      stepBallisticVelocityAndPos(p.pos, p.vel, safeDt);

      this._segDir.copy(p.pos).sub(p.prevPos);
      const segLen = this._segDir.length();
      p.traveled += segLen;
      p.life -= safeDt;

      if (segLen < 0.0001) {
        if (p.life <= 0) {
          p.active = false;
          p.mesh.visible = false;
        }
        continue;
      }

      this._segDir.multiplyScalar(1 / segLen);

      // Swept static world wall/ground check via Rapier
      let wallDist = segLen;
      let hitWall = false;
      if (ctx.physicsWorld) {
        const rRay = new ctx.rapier.Ray(p.prevPos, this._segDir);
        const rHit = ctx.physicsWorld.castRay(rRay, segLen, true, undefined, undefined, ctx.ignoreCollider ?? undefined);
        if (rHit && rHit.timeOfImpact <= segLen) {
          wallDist = rHit.timeOfImpact;
          hitWall = true;
        }
      }

      this.raycaster.set(p.prevPos, this._segDir);
      this.raycaster.near = 0;
      this.raycaster.far = wallDist + 0.18;

      // Destructibles check (Glass panes & Explosive fuel barrels)
      if (ctx.destructibleMeshes.length > 0 && ctx.onHitDestructible) {
        const dHits = this.raycaster.intersectObjects(ctx.destructibleMeshes, false);
        if (dHits.length > 0 && dHits[0].distance <= wallDist + 0.12) {
          const dh = dHits[0];
          const ud = dh.object.userData as { destructibleType?: 'glass' | 'barrel'; destructibleId?: string };
          if (ud.destructibleType && ud.destructibleId) {
            ctx.onHitDestructible(ud.destructibleType, ud.destructibleId, dh.point);
            this.spawnImpactBurst(dh.point, ud.destructibleType === 'glass' ? 0x7dd3fc : 0xf97316, 5);
            if (ud.destructibleType === 'barrel') {
              p.active = false;
              p.mesh.visible = false;
              continue;
            }
          }
        }
      }

      // Target hitboxes check (AI agents or Shooting Range dummies)
      if (ctx.targetHitboxes.length > 0 && ctx.onHitTarget) {
        const tHits = this.raycaster.intersectObjects(ctx.targetHitboxes, false);
        if (tHits.length > 0 && tHits[0].distance <= wallDist + 0.05) {
          const h = tHits[0];
          const hitDir = { x: this._segDir.x, y: this._segDir.y, z: this._segDir.z };
          ctx.onHitTarget(h.object.userData as Record<string, unknown>, p.ammoTplId, p.damageMultiplier, hitDir, h.point);
          const part = h.object.userData.part as BodyPartId | undefined;
          this.spawnImpactBurst(h.point, part === 'head' ? 0xef4444 : 0xf59e0b, 4);
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
      }

      if (hitWall) {
        this._hitPoint.copy(p.prevPos).addScaledVector(this._segDir, wallDist);
        this.spawnImpactBurst(this._hitPoint, 0xd1d5db, 3);
        this.audio.playImpactSound('concrete', p.traveled);
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      // Still flying -> update visual tracer position & velocity orientation
      p.mesh.position.copy(p.pos);
      this._lookTarget.copy(p.pos).add(p.vel);
      p.mesh.lookAt(this._lookTarget);

      if (p.life <= 0 || p.traveled >= p.maxRange || p.pos.y < -25) {
        p.active = false;
        p.mesh.visible = false;
      }
    }

    // 2. Step pooled impact sparks
    for (const sp of this.sparks) {
      if (!sp.active) continue;
      sp.age += safeDt;
      sp.vel.y -= 14 * safeDt;
      sp.mesh.position.addScaledVector(sp.vel, safeDt);
      const t = sp.age / sp.maxAge;
      sp.mat.opacity = Math.max(0, 1 - t);
      sp.mesh.scale.setScalar(Math.max(0.05, 1 - t * 0.75));
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        sp.mesh.visible = false;
      }
    }

    // 3. Step pooled brass shell casings
    for (const sh of this.shells) {
      if (!sh.active) continue;
      sh.age += safeDt;
      sh.vel.y -= 14.5 * safeDt;
      sh.pos.addScaledVector(sh.vel, safeDt);
      sh.mesh.position.copy(sh.pos);
      sh.mesh.rotation.x += sh.rotVel.x * safeDt;
      sh.mesh.rotation.y += sh.rotVel.y * safeDt;
      sh.mesh.rotation.z += sh.rotVel.z * safeDt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        sh.mesh.visible = false;
      }
    }
  }

  public getActiveProjectileCount(): number {
    let n = 0;
    for (const p of this.projectiles) if (p.active) n++;
    return n;
  }

  public clearActive(): void {
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const sp of this.sparks) {
      sp.active = false;
      sp.mesh.visible = false;
    }
    for (const sh of this.shells) {
      sh.active = false;
      sh.mesh.visible = false;
    }
  }

  public dispose(): void {
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
      p.mat.dispose();
    }
    for (const sp of this.sparks) {
      this.scene.remove(sp.mesh);
      sp.mat.dispose();
    }
    for (const sh of this.shells) {
      this.scene.remove(sh.mesh);
    }
    this.sharedBulletGeo.dispose();
    this.sharedSparkGeo.dispose();
    this.sharedShellGeo.dispose();
    this.sharedShellMat.dispose();
    this.projectiles = [];
    this.sparks = [];
    this.shells = [];
    disposeObjectTree(new THREE.Object3D()); // keep module link clean
  }
}
