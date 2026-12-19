import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { OperatorId } from '../core/types';
import { OPERATORS } from '../data/operators';
import { TacticalAudioEngine } from '../engine/ProceduralTexturesAndAudio';
import { HealthSystemState } from '../systems/BallisticsAndHealth';
import { AIAgent, SmokeVolume, TacticalAIManager } from '../ai/TacticalAIManager';
import { ViewmodelActionKind } from '../engine/WeaponViewmodelRig';
import { disposeObjectTree } from '../engine/SceneDisposal';

export interface ActiveTrap {
  mesh: THREE.Group;
  position: THREE.Vector3;
  armTimer: number;
  deployAlpha: number;
}

export class OperatorSkillsController {
  public ultCooldown = 0;
  public tacCooldown = 0;
  public tacCharges = 2;
  public maxTacCharges = 2;
  public gadgetCooldown = 0;
  public gadgetCharges = 1;
  public maxGadgetCharges = 1;

  public smokeVolumes: SmokeVolume[] = [];

  private activeProjectiles: {
    kind: 'grenade' | 'frag_grenade' | 'sonar_arrow' | 'shock_arrow';
    mesh: THREE.Mesh;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    timer: number;
    stopped: boolean;
    pulseCount: number;
  }[] = [];

  private shockFields: { mesh: THREE.Group; center: THREE.Vector3; radius: number; remainingSec: number; tickTimer: number }[] = [];
  private smokeMeshes: { group: THREE.Group; volume: SmokeVolume }[] = [];
  private sonicTraps: ActiveTrap[] = [];
  private sonicDrones: { mesh: THREE.Group; rotors: THREE.Object3D[]; pos: THREE.Vector3; vel: THREE.Vector3; remainingSec: number; pulseTimer: number }[] = [];
  private medBeacons: { mesh: THREE.Group; center: THREE.Vector3; remainingSec: number; tickTimer: number; deployAlpha: number }[] = [];
  private reconSensors: { mesh: THREE.Group; center: THREE.Vector3; remainingSec: number; pulseTimer: number; deployAlpha: number }[] = [];
  private deployableWalls: { mesh: THREE.Group; collider: RAPIER_NS.Collider; remainingSec: number; deployAlpha: number }[] = [];
  private activeExplosions: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; age: number; maxAge: number }[] = [];
  private stingerHealTimer = 0;

  constructor(private scene: THREE.Scene, private audio: TacticalAudioEngine) {}

  resetForOperator(opId: OperatorId): void {
    const def = OPERATORS[opId];
    this.ultCooldown = 0;
    this.tacCooldown = 0;
    this.maxTacCharges = def.tacticalGear.charges;
    this.tacCharges = def.tacticalGear.charges;
    this.gadgetCooldown = 0;
    this.maxGadgetCharges = def.classGadget.charges;
    this.gadgetCharges = def.classGadget.charges;
  }

  triggerUltimate(
    opId: OperatorId,
    eyePos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    health: HealthSystemState,
    onFeed: (msg: string, level: 'info' | 'alert' | 'gold') => void,
    onPlayAnim?: (kind: ViewmodelActionKind, dur: number) => void
  ): boolean {
    if (this.ultCooldown > 0) return false;
    const def = OPERATORS[opId];
    this.ultCooldown = def.ultimateSkill.cooldownSec;

    if (opId === 'direwolf') {
      health.exoskeletonRemainingSec = def.ultimateSkill.durationSec;
      this.audio.playSkillSound('exo');
      onPlayAnim?.('skill_deploy', 0.55);
      onFeed(`【动力外骨骼超载】启动：移速/滑铲强化 (${def.ultimateSkill.durationSec}s)`, 'gold');
    } else if (opId === 'stinger') {
      this.stingerHealTimer = def.ultimateSkill.durationSec;
      health.painkillerRemainingSec = Math.max(health.painkillerRemainingSec, 30);
      this.audio.playSkillSound('heal');
      onPlayAnim?.('med_syringe', 0.9);
      onFeed('【激素治疗手枪】持续恢复全肢体生命并附加30秒镇痛！', 'info');
    } else if (opId === 'luna') {
      this.spawnProjectile('sonar_arrow', eyePos, forwardDir, 36);
      this.audio.playSkillSound('sonar');
      onPlayAnim?.('skill_bow', 0.75);
      onFeed('【声呐侦察战弓】已射出，展开全息穹顶隔墙扫描敌情！', 'info');
    } else if (opId === 'shepherd') {
      const drone = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.26, 1),
        new THREE.MeshStandardMaterial({ color: 0x262b34, emissive: 0x78350f, metalness: 0.7 })
      );
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
      core.position.z = -0.18;
      const rotors: THREE.Object3D[] = [];
      for (const [rx, rz] of [[-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28], [0.28, 0.28]]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.04), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
        arm.position.set(rx * 0.5, 0.04, rz * 0.5);
        arm.rotation.y = Math.atan2(rz, rx);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.015, 0.045), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
        blade.position.set(rx, 0.07, rz);
        drone.add(arm, blade);
        rotors.push(blade);
      }
      drone.add(body, core);
      const startPos = eyePos.clone().addScaledVector(forwardDir, 1.5);
      drone.position.copy(startPos);
      this.scene.add(drone);
      this.sonicDrones.push({
        mesh: drone,
        rotors,
        pos: startPos,
        vel: forwardDir.clone().setY(0).normalize().multiplyScalar(4.4),
        remainingSec: def.ultimateSkill.durationSec,
        pulseTimer: 0.2,
      });
      this.audio.playSkillSound('sonic_trap');
      onPlayAnim?.('skill_throw', 0.52);
      onFeed('【声波震慑无人机】升空推进压制沿途敌军！', 'gold');
    }
    return true;
  }

  triggerTactical(
    opId: OperatorId,
    eyePos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    onFeed: (msg: string, level: 'info' | 'alert' | 'gold') => void,
    onPlayAnim?: (kind: ViewmodelActionKind, dur: number) => void
  ): boolean {
    if (this.tacCharges <= 0) return false;
    const def = OPERATORS[opId];
    this.tacCharges -= 1;
    if (this.tacCooldown <= 0) {
      this.tacCooldown = def.tacticalGear.cooldownSec;
    }

    if (opId === 'direwolf') {
      for (let i = -1; i <= 1; i++) {
        const dir = forwardDir.clone().add(new THREE.Vector3(i * 0.08, 0.08, 0)).normalize();
        this.spawnProjectile('grenade', eyePos, dir, 23, 1.1 + (i + 1) * 0.14);
      }
      this.audio.playSkillSound('grenade');
      onPlayAnim?.('skill_launcher', 0.75);
      onFeed('【三联装腕部手炮】发射延时高爆榴弹！', 'info');
    } else if (opId === 'stinger') {
      const deployPos = eyePos.clone().addScaledVector(forwardDir, 6.8);
      deployPos.y = Math.max(0.2, deployPos.y - 1.0);
      this.spawnSmokeScreen(deployPos, 5.8, 18);
      this.audio.playSkillSound('smoke');
      onPlayAnim?.('skill_throw', 0.5);
      onFeed('【蜂巢烟雾无人机】展开5.8米战术烟幕（真实阻断AI视线）', 'info');
    } else if (opId === 'luna') {
      this.spawnProjectile('shock_arrow', eyePos, forwardDir, 33);
      this.audio.playSkillSound('shock');
      onPlayAnim?.('skill_bow', 0.7);
      onFeed('【高压电弧箭矢】已射出，落点将形成电弧减速力场', 'info');
    } else if (opId === 'shepherd') {
      const trapPos = eyePos.clone().addScaledVector(forwardDir.clone().setY(0).normalize(), 2.2);
      trapPos.y = Math.max(0.08, eyePos.y - 1.48);
      const trap = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.3, 0.09, 12),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.7 })
      );
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      led.position.y = 0.07;
      trap.add(base, led);
      trap.position.copy(trapPos);
      trap.scale.setScalar(0.1);
      this.scene.add(trap);
      this.sonicTraps.push({ mesh: trap, position: trapPos, armTimer: 0.7, deployAlpha: 0 });
      this.audio.playSkillSound('sonic_trap');
      onPlayAnim?.('skill_throw', 0.48);
      onFeed('【声波感应阔剑雷】已部署，敌方靠近即刻引爆', 'info');
    }
    return true;
  }

  triggerClassGadget(
    opId: OperatorId,
    eyePos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    rapier: typeof RAPIER_NS | null,
    physicsWorld: RAPIER_NS.World | null,
    onFeed: (msg: string, level: 'info' | 'alert' | 'gold') => void,
    onPlayAnim?: (kind: ViewmodelActionKind, dur: number) => void
  ): boolean {
    if (this.gadgetCharges <= 0) return false;
    const def = OPERATORS[opId];
    this.gadgetCharges -= 1;
    if (this.gadgetCooldown <= 0) {
      this.gadgetCooldown = def.classGadget.cooldownSec;
    }

    if (opId === 'direwolf') {
      this.spawnProjectile('frag_grenade', eyePos, forwardDir.clone().add(new THREE.Vector3(0, 0.14, 0)).normalize(), 20, 1.45);
      this.audio.playSkillSound('grenade');
      onPlayAnim?.('skill_throw', 0.5);
      onFeed('【破片震爆手雷】已投出！', 'info');
    } else if (opId === 'stinger') {
      const podPos = eyePos.clone().addScaledVector(forwardDir.clone().setY(0).normalize(), 1.8);
      podPos.y = Math.max(0.05, eyePos.y - 1.5);
      const grp = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.34, 0.32, 12),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 })
      );
      base.position.y = 0.16;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.2, 6.2, 32),
        new THREE.MeshBasicMaterial({ color: 0x10e8a8, side: THREE.DoubleSide, transparent: true, opacity: 0.25 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.06;
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), new THREE.MeshBasicMaterial({ color: 0x10e8a8 }));
      beacon.position.y = 0.4;
      grp.add(base, ring, beacon);
      grp.position.copy(podPos);
      grp.scale.setScalar(0.08);
      this.scene.add(grp);
      this.medBeacons.push({ mesh: grp, center: podPos, remainingSec: 14, tickTimer: 0.5, deployAlpha: 0 });
      this.audio.playSkillSound('heal');
      onPlayAnim?.('skill_throw', 0.48);
      onFeed('【纳米战地医疗信标】已展开，6.5m内持续回血止血！', 'info');
    } else if (opId === 'luna') {
      const sPos = eyePos.clone().addScaledVector(forwardDir.clone().setY(0).normalize(), 1.8);
      sPos.y = Math.max(0.05, eyePos.y - 1.5);
      const grp = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
      pole.position.y = 0.3;
      const eyeMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      eyeMesh.position.y = 0.68;
      grp.add(pole, eyeMesh);
      grp.position.copy(sPos);
      grp.scale.setScalar(0.08);
      this.scene.add(grp);
      this.reconSensors.push({ mesh: grp, center: sPos, remainingSec: 16, pulseTimer: 0.2, deployAlpha: 0 });
      this.audio.playSkillSound('sonar');
      onPlayAnim?.('skill_throw', 0.48);
      onFeed('【激光索敌感应器】已部署，自动侦测18米内敌军！', 'info');
    } else if (opId === 'shepherd' && rapier && physicsWorld) {
      const fwdHoriz = forwardDir.clone().setY(0).normalize();
      const wallPos = eyePos.clone().addScaledVector(fwdHoriz, 2.3);
      wallPos.y = Math.max(0.0, eyePos.y - 1.52);
      const yaw = Math.atan2(-fwdHoriz.x, -fwdHoriz.z);

      const wallGrp = new THREE.Group();
      wallGrp.position.copy(wallPos);
      wallGrp.rotation.y = yaw;
      wallGrp.scale.set(0.35, 0.05, 1);

      const lowerShield = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 0.92, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x2a313b, roughness: 0.45, metalness: 0.72 })
      );
      lowerShield.position.y = 0.46;
      lowerShield.castShadow = true;
      lowerShield.receiveShadow = true;

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(2.44, 0.06, 0.25),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b })
      );
      trim.position.y = 0.94;

      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.38, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, roughness: 0.1 })
      );
      glass.position.y = 1.15;
      wallGrp.add(lowerShield, trim, glass);
      this.scene.add(wallGrp);

      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
      const colDesc = rapier.ColliderDesc.cuboid(1.2, 0.68, 0.14)
        .setTranslation(wallPos.x, wallPos.y + 0.68, wallPos.z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
      const collider = physicsWorld.createCollider(colDesc);
      this.deployableWalls.push({ mesh: wallGrp, collider, remainingSec: 25, deployAlpha: 0 });
      this.audio.playSkillSound('sonic_trap');
      onPlayAnim?.('skill_deploy', 0.62);
      onFeed('【防弹战术掩体屏障】展开！真实阻挡敌方弹道 (25秒)', 'gold');
    }
    return true;
  }

  private spawnProjectile(
    kind: 'grenade' | 'frag_grenade' | 'sonar_arrow' | 'shock_arrow',
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    speed: number,
    fuse = 1.3
  ): void {
    const color =
      kind === 'grenade' || kind === 'frag_grenade'
        ? 0xef4444
        : kind === 'sonar_arrow'
          ? 0x38bdf8
          : 0xf59e0b;
    const geo =
      kind === 'grenade' || kind === 'frag_grenade'
        ? new THREE.SphereGeometry(0.11, 8, 8)
        : new THREE.CylinderGeometry(0.02, 0.02, 0.58, 6);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color }));
    const pos = origin.clone().addScaledVector(dir, 0.7);
    mesh.position.copy(pos);
    this.scene.add(mesh);

    this.activeProjectiles.push({
      kind,
      mesh,
      pos,
      vel: dir.clone().multiplyScalar(speed).add(new THREE.Vector3(0, 3.2, 0)),
      timer: fuse,
      stopped: false,
      pulseCount: 3,
    });
  }

  public spawnSmokeScreen(center: THREE.Vector3, radius: number, durationSec: number): void {
    const vol: SmokeVolume = { center: center.clone(), radius, remainingSec: durationSec };
    this.smokeVolumes.push(vol);

    const grp = new THREE.Group();
    grp.position.copy(center);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xdbe3ea,
      transparent: true,
      opacity: 0.66,
      roughness: 1.0,
      depthWrite: false,
    });
    for (let i = 0; i < 7; i++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(radius * (0.58 + (i % 3) * 0.14), 1), mat);
      const angle = (i / 7) * Math.PI * 2;
      puff.position.set(Math.cos(angle) * 1.5, (i % 2) * 1.3 + 0.6, Math.sin(angle) * 1.5);
      grp.add(puff);
    }
    this.scene.add(grp);
    this.smokeMeshes.push({ group: grp, volume: vol });
  }

  update(
    dt: number,
    opId: OperatorId,
    health: HealthSystemState,
    playerPos: THREE.Vector3,
    aiManager: TacticalAIManager | null,
    physicsWorld: RAPIER_NS.World | null,
    onKill: (agent: AIAgent) => void,
    onSpawnCorpse: (c: any) => void,
    onFeed: (msg: string, level: 'info' | 'alert' | 'gold') => void
  ): void {
    if (this.ultCooldown > 0) this.ultCooldown = Math.max(0, this.ultCooldown - dt);
    if (this.tacCharges < this.maxTacCharges) {
      this.tacCooldown -= dt;
      if (this.tacCooldown <= 0) {
        this.tacCharges += 1;
        this.tacCooldown = this.tacCharges < this.maxTacCharges ? OPERATORS[opId].tacticalGear.cooldownSec : 0;
      }
    }
    if (this.gadgetCharges < this.maxGadgetCharges) {
      this.gadgetCooldown -= dt;
      if (this.gadgetCooldown <= 0) {
        this.gadgetCharges += 1;
        this.gadgetCooldown = this.gadgetCharges < this.maxGadgetCharges ? OPERATORS[opId].classGadget.cooldownSec : 0;
      }
    }

    // Stinger Hormone HoT
    if (this.stingerHealTimer > 0 && health.alive) {
      this.stingerHealTimer -= dt;
      const healPerSec = 15 * dt;
      for (const p of Object.values(health.parts)) {
        if (!p.blacked && p.hp < p.maxHp) {
          p.hp = Math.min(p.maxHp, p.hp + healPerSec / 4);
        }
      }
    }

    const unfold = (a: number) => 1 + 1.5 * Math.pow(a - 1, 3) + 0.5 * Math.pow(a - 1, 2);

    // Medical Beacons (Stinger X)
    for (let i = this.medBeacons.length - 1; i >= 0; i--) {
      const mb = this.medBeacons[i];
      mb.remainingSec -= dt;
      if (mb.deployAlpha < 1) {
        mb.deployAlpha = Math.min(1, mb.deployAlpha + dt / 0.28);
        mb.mesh.scale.setScalar(Math.max(0.08, unfold(mb.deployAlpha)));
      }
      mb.mesh.rotation.y += dt * 1.5;
      mb.tickTimer -= dt;
      if (mb.tickTimer <= 0 && health.alive) {
        mb.tickTimer = 0.5;
        if (playerPos.distanceTo(mb.center) <= 6.8) {
          for (const p of Object.values(health.parts)) {
            p.bleeding = false;
            if (!p.blacked && p.hp < p.maxHp) {
              p.hp = Math.min(p.maxHp, p.hp + 3.5);
            }
          }
        }
      }
      if (mb.remainingSec <= 0) {
        this.scene.remove(mb.mesh);
        this.medBeacons.splice(i, 1);
      }
    }

    // Luna Laser Recon Sensors (Luna X)
    for (let i = this.reconSensors.length - 1; i >= 0; i--) {
      const rs = this.reconSensors[i];
      rs.remainingSec -= dt;
      if (rs.deployAlpha < 1) {
        rs.deployAlpha = Math.min(1, rs.deployAlpha + dt / 0.28);
        rs.mesh.scale.setScalar(Math.max(0.08, unfold(rs.deployAlpha)));
      }
      rs.mesh.rotation.y += dt * 3;
      rs.pulseTimer -= dt;
      if (rs.pulseTimer <= 0 && aiManager) {
        rs.pulseTimer = 1.6;
        for (const a of aiManager.agents) {
          if (a.health.alive && a.position.distanceTo(rs.center) <= 22) {
            a.reconMarkedTimer = 3.5;
          }
        }
      }
      if (rs.remainingSec <= 0) {
        this.scene.remove(rs.mesh);
        this.reconSensors.splice(i, 1);
      }
    }

    // Deployable Ballistic Walls (Shepherd X) — Hydraulic vertical & lateral unfold
    for (let i = this.deployableWalls.length - 1; i >= 0; i--) {
      const dw = this.deployableWalls[i];
      dw.remainingSec -= dt;
      if (dw.deployAlpha < 1) {
        dw.deployAlpha = Math.min(1, dw.deployAlpha + dt / 0.32);
        const e = unfold(dw.deployAlpha);
        dw.mesh.scale.set(0.35 + 0.65 * Math.min(1.06, e), Math.max(0.05, e), 1);
      }
      if (dw.remainingSec <= 0) {
        this.scene.remove(dw.mesh);
        physicsWorld?.removeCollider(dw.collider, true);
        this.deployableWalls.splice(i, 1);
      }
    }

    // Smoke volumes
    for (let i = this.smokeMeshes.length - 1; i >= 0; i--) {
      const sm = this.smokeMeshes[i];
      sm.volume.remainingSec -= dt;
      sm.group.rotation.y += dt * 0.22;
      if (sm.volume.remainingSec <= 0) {
        this.scene.remove(sm.group);
        this.smokeMeshes.splice(i, 1);
      }
    }
    this.smokeVolumes = this.smokeVolumes.filter((v) => v.remainingSec > 0);

    // Projectiles
    for (let i = this.activeProjectiles.length - 1; i >= 0; i--) {
      const pr = this.activeProjectiles[i];
      if (!pr.stopped) {
        pr.vel.y -= 15.5 * dt;
        pr.pos.addScaledVector(pr.vel, dt);
        if (pr.pos.y <= 0.2) {
          pr.pos.y = 0.2;
          pr.stopped = true;
          pr.vel.set(0, 0, 0);
          if (pr.kind === 'shock_arrow') {
            this.spawnShockField(pr.pos.clone(), 6.5, 6.5);
            this.scene.remove(pr.mesh);
            this.activeProjectiles.splice(i, 1);
            continue;
          } else if (pr.kind === 'sonar_arrow') {
            pr.timer = 0.1;
          }
        }
        pr.mesh.position.copy(pr.pos);
      }

      if (pr.kind === 'grenade' || pr.kind === 'frag_grenade') {
        pr.timer -= dt;
        if (pr.timer <= 0) {
          this.audio.playSkillSound('grenade');
          this.spawnExplosionVisual(pr.pos, 5.2, 0xef4444);
          if (aiManager) {
            aiManager.applyAoEDamage(pr.pos, 6.4, pr.kind === 'frag_grenade' ? 115 : 130, onKill, onSpawnCorpse);
          }
          this.scene.remove(pr.mesh);
          this.activeProjectiles.splice(i, 1);
        }
      } else if (pr.kind === 'sonar_arrow' && pr.stopped) {
        pr.timer -= dt;
        if (pr.timer <= 0) {
          pr.pulseCount -= 1;
          pr.timer = 2.1;
          this.audio.playSkillSound('sonar');
          this.spawnExplosionVisual(pr.pos, 26, 0x38bdf8);
          let detected = 0;
          if (aiManager) {
            for (const a of aiManager.agents) {
              if (a.health.alive && a.position.distanceTo(pr.pos) <= 44) {
                a.reconMarkedTimer = 6.5;
                detected++;
              }
            }
          }
          if (detected > 0) onFeed(`【露娜声呐】发现 ${detected} 名敌方单位位置轮廓！`, 'gold');
          if (pr.pulseCount <= 0) {
            this.scene.remove(pr.mesh);
            this.activeProjectiles.splice(i, 1);
          }
        }
      }
    }

    // Shock fields
    for (let i = this.shockFields.length - 1; i >= 0; i--) {
      const sf = this.shockFields[i];
      sf.remainingSec -= dt;
      sf.mesh.rotation.y += dt * 2.5;
      sf.tickTimer -= dt;
      if (sf.tickTimer <= 0) {
        sf.tickTimer = 0.65;
        if (aiManager) {
          for (const a of aiManager.agents) {
            if (a.health.alive && a.position.distanceTo(sf.center) <= sf.radius) {
              a.shockedTimer = 1.3;
              aiManager.applyAoEDamage(a.position, 1.5, 18, onKill, onSpawnCorpse);
            }
          }
        }
      }
      if (sf.remainingSec <= 0) {
        this.scene.remove(sf.mesh);
        this.shockFields.splice(i, 1);
      }
    }

    // Sonic Drones
    for (let i = this.sonicDrones.length - 1; i >= 0; i--) {
      const dr = this.sonicDrones[i];
      dr.remainingSec -= dt;
      dr.pos.addScaledVector(dr.vel, dt);
      dr.mesh.position.copy(dr.pos);
      for (const r of dr.rotors) r.rotation.y += dt * 26;
      dr.pulseTimer -= dt;
      if (dr.pulseTimer <= 0) {
        dr.pulseTimer = 1.1;
        this.spawnExplosionVisual(dr.pos, 12, 0xf59e0b);
        if (aiManager) {
          for (const a of aiManager.agents) {
            if (a.health.alive && a.position.distanceTo(dr.pos) <= 15) {
              a.suppressedTimer = 2.6;
            }
          }
        }
      }
      if (dr.remainingSec <= 0) {
        this.scene.remove(dr.mesh);
        this.sonicDrones.splice(i, 1);
      }
    }

    // Sonic Traps
    for (let i = this.sonicTraps.length - 1; i >= 0; i--) {
      const tr = this.sonicTraps[i];
      if (tr.deployAlpha < 1) {
        tr.deployAlpha = Math.min(1, tr.deployAlpha + dt / 0.24);
        tr.mesh.scale.setScalar(Math.max(0.1, unfold(tr.deployAlpha)));
      }
      if (tr.armTimer > 0) {
        tr.armTimer -= dt;
        continue;
      }
      if (aiManager) {
        const triggered = aiManager.agents.find((a) => a.health.alive && a.position.distanceTo(tr.position) <= 3.8);
        if (triggered) {
          this.audio.playSkillSound('grenade');
          this.spawnExplosionVisual(tr.position, 4.8, 0xf59e0b);
          aiManager.applyAoEDamage(tr.position, 5.5, 120, onKill, onSpawnCorpse);
          onFeed(`【声波感应阔剑触发】重创了 ${triggered.name}！`, 'gold');
          this.scene.remove(tr.mesh);
          disposeObjectTree(tr.mesh);
          this.sonicTraps.splice(i, 1);
        }
      }
    }

    // Frame-managed expanding blast shockwaves (zero setTimeout leaks!)
    for (let i = this.activeExplosions.length - 1; i >= 0; i--) {
      const ex = this.activeExplosions[i];
      ex.age += dt;
      const p = Math.min(1, ex.age / ex.maxAge);
      ex.mesh.scale.setScalar(0.35 + p * 1.45);
      ex.mat.opacity = 0.85 * (1 - p);
      if (p >= 1) {
        this.scene.remove(ex.mesh);
        disposeObjectTree(ex.mesh);
        this.activeExplosions.splice(i, 1);
      }
    }
  }

  private spawnShockField(center: THREE.Vector3, radius: number, durationSec: number): void {
    const grp = new THREE.Group();
    grp.position.set(center.x, center.y + 0.08, center.z);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.5, radius, 28),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
    );
    ring.rotation.x = -Math.PI / 2;
    grp.add(ring);
    for (let k = 0; k < 4; k++) {
      const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 0.08), new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
      bolt.position.set(Math.cos(k * 1.57) * 2.2, 0.7, Math.sin(k * 1.57) * 2.2);
      bolt.rotation.z = 0.25;
      grp.add(bolt);
    }
    this.scene.add(grp);
    this.shockFields.push({ mesh: grp, center, radius, remainingSec: durationSec, tickTimer: 0.1 });
  }

  public spawnExplosionVisual(center: THREE.Vector3, radius: number, colorHex: number): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, wireframe: true, transparent: true, opacity: 0.85 });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.42, 14, 14), mat);
    sphere.position.copy(center);
    sphere.scale.setScalar(0.35);
    this.scene.add(sphere);
    this.activeExplosions.push({ mesh: sphere, mat, age: 0, maxAge: 0.4 });
  }

  cleanup(physicsWorld?: RAPIER_NS.World | null): void {
    const rm = (obj: THREE.Object3D) => {
      this.scene.remove(obj);
      disposeObjectTree(obj);
    };
    for (const p of this.activeProjectiles) rm(p.mesh);
    for (const sf of this.shockFields) rm(sf.mesh);
    for (const sm of this.smokeMeshes) rm(sm.group);
    for (const tr of this.sonicTraps) rm(tr.mesh);
    for (const dr of this.sonicDrones) rm(dr.mesh);
    for (const mb of this.medBeacons) rm(mb.mesh);
    for (const rs of this.reconSensors) rm(rs.mesh);
    for (const ex of this.activeExplosions) rm(ex.mesh);
    for (const dw of this.deployableWalls) {
      rm(dw.mesh);
      physicsWorld?.removeCollider(dw.collider, true);
    }
    this.activeProjectiles = [];
    this.shockFields = [];
    this.smokeMeshes = [];
    this.smokeVolumes = [];
    this.sonicTraps = [];
    this.sonicDrones = [];
    this.medBeacons = [];
    this.reconSensors = [];
    this.deployableWalls = [];
    this.activeExplosions = [];
  }
}
