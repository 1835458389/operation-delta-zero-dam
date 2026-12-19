import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { BodyPartId, ItemInstance, LootContainerState } from '../core/types';
import { ProceduralTextureFactory, TacticalAudioEngine } from '../engine/ProceduralTexturesAndAudio';
import {
  buildArticulatedCharacter,
  CharacterRig,
  triggerCharacterDeathImpulse,
  triggerCharacterFireKick,
  updateCharacterRig,
} from '../engine/ArticulatedCharacterBuilder';
import { disposeObjectTree } from '../engine/SceneDisposal';
import {
  applyBallisticImpact,
  createInitialHealthState,
  getTotalHp,
  HealthSystemState,
  HitImpactResult,
} from '../systems/BallisticsAndHealth';
import { createItemInstance, insertItemIntoGrid } from '../systems/GridInventory';
import { AMMO_DEFS, WEAPONS } from '../data/weaponsAndMods';
import { ZeroDamWorldData } from '../world/ZeroDamMapBuilder';
import { NavGridPathfinder, NavPoint2D } from './NavGridPathfinder';

export type AIArchetype = 'guard' | 'boss_guard' | 'boss_saeed' | 'rival_operator';
export type AITacticRole = 'hold' | 'cover' | 'flank_left' | 'flank_right';

export interface SmokeVolume {
  center: THREE.Vector3;
  radius: number;
  remainingSec: number;
}

export interface AIAgent {
  id: string;
  name: string;
  squadId: string;
  archetype: AIArchetype;
  level: number;
  health: HealthSystemState;
  helmetItem: ItemInstance | null;
  armorItem: ItemInstance | null;
  weaponItem: ItemInstance;
  ammoTplId: string;
  lootBag: ItemInstance[];
  position: THREE.Vector3;
  yaw: number;
  state: 'patrol' | 'loot' | 'investigate' | 'combat' | 'heal' | 'extract';
  tacticRole: AITacticRole;
  targetPos: THREE.Vector3;
  navPath: NavPoint2D[];
  navPathIndex: number;
  repathTimer: number;
  stuckTimer: number;
  lastProgressPos: THREE.Vector3;
  peekTimer: number;
  isPeeking: boolean;
  lastY: number;
  investigateTimer: number;
  fireCooldown: number;
  burstRemaining: number;
  grenadeCooldown: number;
  healUsedCount: number;
  reconMarkedTimer: number;
  suppressedTimer: number;
  shockedTimer: number;
  body: RAPIER_NS.RigidBody;
  collider: RAPIER_NS.Collider;
  controller: RAPIER_NS.KinematicCharacterController;
  group: THREE.Group;
  rig: CharacterRig;
  hitboxes: THREE.Mesh[];
  reconHighlightMesh: THREE.LineSegments;
}

export interface EnemyShotEvent {
  attackerName: string;
  ammoTplId: string;
  targetPart: BodyPartId;
  hitResult: HitImpactResult;
  attackerPos: THREE.Vector3;
}

interface PooledEnemyTracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  active: boolean;
}

const RIVAL_CALLSIGNS = [
  ['[ALPHA-1] 夜枭', '[ALPHA-2] 幽影'],
  ['[BRAVO-1] 铁砧', '[BRAVO-2] 猎鹰'],
  ['[CHARLIE-1] 孤狼', '[CHARLIE-2] 白鲨'],
];

export class TacticalAIManager {
  public agents: AIAgent[] = [];
  public hitboxesAll: THREE.Mesh[] = [];
  public readonly navGrid: NavGridPathfinder;
  private spawnCounter = 0;

  // Pooled enemy tracers (zero per-shot allocations!)
  private tracerPool: PooledEnemyTracer[] = [];
  private sharedTracerGeo: THREE.BoxGeometry;
  private enemyGrenades: { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; fuse: number }[] = [];

  // Reusable scratch vectors
  private readonly _eye = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _toCenter = new THREE.Vector3();
  private readonly _closest = new THREE.Vector3();
  private readonly _toTarget = new THREE.Vector3();
  private readonly _desiredMove = new THREE.Vector3();
  private readonly _coverProbe = new THREE.Vector3();
  private readonly _flankRight = new THREE.Vector3();

  constructor(
    private rapier: typeof RAPIER_NS,
    private world: RAPIER_NS.World,
    private scene: THREE.Scene,
    private audio: TacticalAudioEngine,
    private texFactory: ProceduralTextureFactory,
    private mapData: ZeroDamWorldData,
    private mode: 'normal' | 'classified'
  ) {
    this.navGrid = new NavGridPathfinder({
      minX: -260,
      maxX: 260,
      minZ: -260,
      maxZ: 260,
      cellSize: 4,
      obstacles: mapData.staticObstacleBoxes,
      carvePassages: mapData.doors.map((d) => ({ x: d.position.x, z: d.position.z, radius: 3.0 })),
      applyZeroDamCanal: true,
    });

    this.sharedTracerGeo = new THREE.BoxGeometry(0.036, 0.036, 1.05);
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffb703 });
      const mesh = new THREE.Mesh(this.sharedTracerGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracerPool.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, active: false });
    }

    this.populateAgents();
  }

  private populateAgents(): void {
    const isCls = this.mode === 'classified';

    const guardSpots = [
      { pos: { x: -140, y: 0.5, z: 88 }, name: '阿萨拉卫队·水泥厂哨兵' },
      { pos: { x: -122, y: 5.8, z: 72 }, name: '阿萨拉卫队·高台机枪手' },
      { pos: { x: -8, y: 0.6, z: 8 }, name: '阿萨拉卫队·大桥检查站兵' },
      { pos: { x: 8, y: 0.6, z: -8 }, name: '阿萨拉卫队·桥北防线兵' },
      { pos: { x: 140, y: 0.5, z: 70 }, name: '阿萨拉卫队·变电站巡逻兵' },
      { pos: { x: 180, y: 9.5, z: 74 }, name: '阿萨拉精准射手·雷达高塔' },
      { pos: { x: 26, y: 0.4, z: -64 }, name: '阿萨拉卫队·行政东楼岗哨' },
      { pos: { x: -26, y: 0.4, z: -64 }, name: '阿萨拉卫队·行政西楼岗哨' },
    ];
    guardSpots.forEach((g, idx) => {
      this.spawnAgent({
        name: g.name,
        squadId: `guard_sq_${Math.floor(idx / 2)}`,
        archetype: 'guard',
        pos: g.pos,
        helmetId: isCls ? 'helm_t3' : idx % 2 === 0 ? 'helm_t2' : 'helm_t1',
        armorId: isCls ? 'armor_t3' : 'armor_t2',
        weaponId: idx === 5 ? 'wpn_svd' : idx % 3 === 0 ? 'wpn_akm' : 'wpn_m4a1',
        ammoId: idx === 5 ? 'ammo_762x54r_snB' : isCls ? 'ammo_556_m855' : 'ammo_556_fmj',
        level: isCls ? 12 : 6,
      });
    });

    // Boss Saeed + 2 Royal Guards inside Admin Complex
    this.spawnAgent({
      name: '【首领】赛伊德 (Saeed)',
      squadId: 'saeed_boss_squad',
      archetype: 'boss_saeed',
      pos: this.mapData.saeedSpawn,
      helmetId: 'helm_t5',
      armorId: 'armor_t5',
      weaponId: 'wpn_asval',
      ammoId: isCls ? 'ammo_9x39_bp' : 'ammo_9x39_sp6',
      level: 38,
      extraLoot: ['loot_saeed_knife', Math.random() < 0.5 ? 'key_admin_vault' : 'key_admin_ceo', 'loot_gold_bar'],
    });
    this.spawnAgent({
      name: '赛伊德亲卫·重装步兵A',
      squadId: 'saeed_boss_squad',
      archetype: 'boss_guard',
      pos: { x: -30, y: 0.5, z: -102 },
      helmetId: 'helm_t4',
      armorId: 'armor_t4',
      weaponId: 'wpn_akm',
      ammoId: 'ammo_762x39_ps',
      level: 24,
    });
    this.spawnAgent({
      name: '赛伊德亲卫·重装突击B',
      squadId: 'saeed_boss_squad',
      archetype: 'boss_guard',
      pos: { x: 0, y: 5.3, z: -110 },
      helmetId: 'helm_t4',
      armorId: 'armor_t4',
      weaponId: 'wpn_vector',
      ammoId: 'ammo_9x19_ap63',
      level: 24,
    });

    // Rival Operator Squads (2 coordinated squads of 2)
    const squadCount = 2;
    for (let s = 0; s < squadCount; s++) {
      const spawnBase = this.mapData.operatorSpawnPoints[s % this.mapData.operatorSpawnPoints.length];
      const names = RIVAL_CALLSIGNS[s % RIVAL_CALLSIGNS.length];
      for (let m = 0; m < 2; m++) {
        const wpnPool = ['wpn_m4a1', 'wpn_scarh', 'wpn_vector', 'wpn_asval'];
        const wpn = wpnPool[(s * 2 + m) % wpnPool.length];
        const ammoMap: Record<string, string> = {
          wpn_m4a1: isCls ? 'ammo_556_m995' : 'ammo_556_m855a1',
          wpn_scarh: isCls ? 'ammo_762x51_m61' : 'ammo_762x51_m80',
          wpn_vector: 'ammo_9x19_ap63',
          wpn_asval: 'ammo_9x39_sp6',
        };
        this.spawnAgent({
          name: names[m],
          squadId: `rival_sq_${s}`,
          archetype: 'rival_operator',
          pos: { x: spawnBase.x + m * 3.5, y: spawnBase.y, z: spawnBase.z + m * 2 },
          helmetId: isCls ? 'helm_t5' : 'helm_t4',
          armorId: isCls ? 'armor_t5' : 'armor_t4',
          weaponId: wpn,
          ammoId: ammoMap[wpn],
          level: isCls ? 32 : 18,
        });
      }
    }
  }

  private spawnAgent(cfg: {
    name: string;
    squadId: string;
    archetype: AIArchetype;
    pos: { x: number; y: number; z: number };
    helmetId: string;
    armorId: string;
    weaponId: string;
    ammoId: string;
    level: number;
    extraLoot?: string[];
  }): void {
    this.spawnCounter += 1;
    const id = `ai_${this.spawnCounter}`;

    const bodyDesc = this.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(cfg.pos.x, cfg.pos.y + 0.9, cfg.pos.z);
    const body = this.world.createRigidBody(bodyDesc);
    const collider = this.world.createCollider(this.rapier.ColliderDesc.capsule(0.5, 0.34), body);
    const controller = this.world.createCharacterController(0.04);
    controller.enableAutostep(0.45, 0.2, true);
    controller.enableSnapToGround(0.35);

    const isBoss = cfg.archetype === 'boss_saeed';
    const isRival = cfg.archetype === 'rival_operator';
    const wpnMods = isRival || isBoss
      ? { optic: 'optic_holo', muzzle: 'muzzle_suppressor', foregrip: 'grip_vertical', magazine: 'mag_ext45', tactical: 'tac_laser_green' }
      : undefined;

    const rig = buildArticulatedCharacter(
      { kind: cfg.archetype },
      {
        agentId: id,
        weaponId: cfg.weaponId.replace('wpn_', ''),
        weaponMods: wpnMods,
        texFactory: this.texFactory,
      }
    );
    const group = rig.root;
    group.position.set(cfg.pos.x, cfg.pos.y, cfg.pos.z);
    for (const hb of rig.hitboxes) {
      this.hitboxesAll.push(hb);
    }
    this.scene.add(group);

    const wpnItem = createItemInstance(cfg.weaponId, {
      weaponMods: wpnMods,
      loadedAmmoTplId: cfg.ammoId,
    });

    const lootBag: ItemInstance[] = [];
    lootBag.push(createItemInstance(cfg.ammoId, { stackCount: 30 }));
    lootBag.push(createItemInstance('med_ifak'));
    if (isRival || isBoss) {
      lootBag.push(
        createItemInstance('loot_dogtag', {
          dogtagInfo: {
            operatorName: cfg.name,
            level: cfg.level,
            killerName: '',
          },
        })
      );
    }
    if (cfg.extraLoot) {
      for (const extraId of cfg.extraLoot) {
        lootBag.push(createItemInstance(extraId));
      }
    }

    this.agents.push({
      id,
      name: cfg.name,
      squadId: cfg.squadId,
      archetype: cfg.archetype,
      level: cfg.level,
      health: createInitialHealthState(),
      helmetItem: createItemInstance(cfg.helmetId),
      armorItem: createItemInstance(cfg.armorId),
      weaponItem: wpnItem,
      ammoTplId: cfg.ammoId,
      lootBag,
      position: new THREE.Vector3(cfg.pos.x, cfg.pos.y, cfg.pos.z),
      yaw: Math.random() * Math.PI * 2,
      state: isRival ? 'loot' : 'patrol',
      tacticRole: this.spawnCounter % 2 === 0 ? 'cover' : 'flank_right',
      targetPos: new THREE.Vector3(cfg.pos.x, cfg.pos.y, cfg.pos.z),
      navPath: [],
      navPathIndex: 0,
      repathTimer: 0.4 + Math.random() * 0.8,
      stuckTimer: 0,
      lastProgressPos: new THREE.Vector3(cfg.pos.x, cfg.pos.y, cfg.pos.z),
      peekTimer: 1.5 + Math.random() * 1.2,
      isPeeking: true,
      lastY: cfg.pos.y,
      investigateTimer: 0,
      fireCooldown: 0.6 + Math.random() * 0.6,
      burstRemaining: 0,
      grenadeCooldown: 10,
      healUsedCount: 0,
      reconMarkedTimer: 0,
      suppressedTimer: 0,
      shockedTimer: 0,
      body,
      collider,
      controller,
      group,
      rig,
      hitboxes: rig.hitboxes,
      reconHighlightMesh: rig.reconHighlightMesh,
    });
  }

  private setAgentNavGoal(agent: AIAgent, x: number, y: number, z: number): void {
    agent.targetPos.set(x, y, z);
    agent.navPath = this.navGrid.findPath({ x: agent.position.x, z: agent.position.z }, { x, z });
    agent.navPathIndex = 0;
    agent.repathTimer = 1.6 + Math.random() * 0.8;
  }

  /**
   * Scores map coverPoints by distance to agent and whether they break LOS from threatPos.
   */
  private selectBestTacticalCover(
    agent: AIAgent,
    threatPos: THREE.Vector3,
    smokeVolumes: SmokeVolume[],
    playerCollider: RAPIER_NS.Collider
  ): { x: number; y: number; z: number } | null {
    let bestPt: { x: number; y: number; z: number } | null = null;
    let bestScore = -Infinity;

    for (const cp of this.mapData.coverPoints) {
      const distSelf = Math.hypot(cp.x - agent.position.x, cp.z - agent.position.z);
      if (distSelf > 48) continue;
      const distThreat = Math.hypot(cp.x - threatPos.x, cp.z - threatPos.z);
      if (distThreat < 8) continue;

      this._coverProbe.set(cp.x, cp.y + 1.15, cp.z);
      const exposed = this.hasLineOfSight(this._coverProbe, threatPos, smokeVolumes, agent.collider, playerCollider);
      // Strongly prefer cover spots that break direct LOS and keep optimal engagement distance (18..36m)
      const idealDistPenalty = Math.abs(distThreat - 24) * 0.6;
      const score = (exposed ? -18 : 26) - distSelf * 0.75 - idealDistPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestPt = cp;
      }
    }
    return bestPt;
  }

  private alertSquadmates(
    source: AIAgent,
    threatPos: THREE.Vector3,
    smokeVolumes: SmokeVolume[],
    playerCollider: RAPIER_NS.Collider
  ): void {
    let flankToggle = 0;
    for (const mate of this.agents) {
      if (!mate.health.alive || mate.id === source.id || mate.squadId !== source.squadId) continue;
      if (mate.position.distanceTo(source.position) > 80) continue;

      mate.investigateTimer = Math.max(mate.investigateTimer, 11);
      if (mate.state !== 'heal') {
        mate.state = 'combat';
      }
      // Split squad roles: one pins from cover while partner flanks on perpendicular axis
      if (flankToggle % 2 === 0 && (mate.archetype === 'rival_operator' || mate.archetype === 'boss_guard')) {
        mate.tacticRole = Math.random() < 0.5 ? 'flank_left' : 'flank_right';
        const side = mate.tacticRole === 'flank_left' ? -1 : 1;
        this._flankRight
          .set(threatPos.x - mate.position.x, 0, threatPos.z - mate.position.z)
          .normalize();
        const fx = threatPos.x + -this._flankRight.z * side * 14 - this._flankRight.x * 10;
        const fz = threatPos.z + this._flankRight.x * side * 14 - this._flankRight.z * 10;
        this.setAgentNavGoal(mate, THREE.MathUtils.clamp(fx, -245, 245), threatPos.y, THREE.MathUtils.clamp(fz, -245, 245));
      } else {
        mate.tacticRole = 'cover';
        const cover = this.selectBestTacticalCover(mate, threatPos, smokeVolumes, playerCollider);
        if (cover) this.setAgentNavGoal(mate, cover.x, cover.y, cover.z);
        else this.setAgentNavGoal(mate, threatPos.x, threatPos.y, threatPos.z);
      }
      flankToggle++;
    }
  }

  public notifyAcousticEvent(origin: { x: number; y: number; z: number }, radiusMeters: number, prioritySquadsOnly = false): void {
    for (const agent of this.agents) {
      if (!agent.health.alive) continue;
      if (prioritySquadsOnly && agent.archetype === 'guard') continue;
      const d = Math.hypot(agent.position.x - origin.x, agent.position.z - origin.z);
      if (d <= radiusMeters && agent.state !== 'combat' && agent.state !== 'heal') {
        agent.state = 'investigate';
        this.setAgentNavGoal(
          agent,
          origin.x + (Math.random() - 0.5) * 6,
          origin.y,
          origin.z + (Math.random() - 0.5) * 6
        );
        agent.investigateTimer = 14;
      }
    }
  }

  public applyHitToAgent(
    agentId: string,
    part: BodyPartId,
    ammoTplId: string,
    damageMult = 1.0,
    markDurationSec = 0,
    onSpawnCorpseContainer?: (container: LootContainerState) => void,
    killerName = 'GTI-DELTA-01',
    hitDir?: { x: number; y: number; z: number }
  ): { agent: AIAgent; result: HitImpactResult } | null {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent || !agent.health.alive) return null;

    const result = applyBallisticImpact(agent.health, part, ammoTplId, agent.helmetItem, agent.armorItem, {
      damageMult,
    });

    if (markDurationSec > 0) {
      agent.reconMarkedTimer = Math.max(agent.reconMarkedTimer, markDurationSec);
    }
    agent.rig.flinchTimer = 0.18;

    if (agent.health.alive && agent.state !== 'heal') {
      agent.state = 'combat';
      agent.investigateTimer = 11;
      // Under fire -> seek tactical cover immediately if not already flanking!
      if (agent.tacticRole === 'hold') {
        agent.tacticRole = 'cover';
      }
    }

    if (!agent.health.alive) {
      triggerCharacterDeathImpulse(agent.rig, hitDir);
      this.handleAgentDeath(agent, killerName, onSpawnCorpseContainer);
    }

    return { agent, result };
  }

  public applyAoEDamage(
    center: THREE.Vector3,
    radius: number,
    maxDamage: number,
    onKill?: (agent: AIAgent) => void,
    onSpawnCorpse?: (container: LootContainerState) => void,
    killerName = 'GTI-DELTA-01'
  ): number {
    let hits = 0;
    for (const agent of this.agents) {
      if (!agent.health.alive) continue;
      const dist = agent.position.distanceTo(center);
      if (dist <= radius) {
        hits++;
        const scale = Math.max(0.25, 1 - dist / radius);
        const res = applyBallisticImpact(agent.health, 'thorax', 'ammo_556_m855a1', agent.helmetItem, agent.armorItem, {
          damageMult: (maxDamage / 44) * scale,
        });
        agent.rig.flinchTimer = 0.18;
        agent.state = 'combat';
        if (res.killed) {
          const blastDir = {
            x: agent.position.x - center.x,
            y: 0.4,
            z: agent.position.z - center.z,
          };
          triggerCharacterDeathImpulse(agent.rig, blastDir);
          this.handleAgentDeath(agent, killerName, onSpawnCorpse);
          onKill?.(agent);
        }
      }
    }
    return hits;
  }

  private handleAgentDeath(
    agent: AIAgent,
    killerName: string,
    onSpawnCorpseContainer?: (container: LootContainerState) => void
  ): void {
    this.hitboxesAll = this.hitboxesAll.filter((m) => m.userData.agentId !== agent.id);
    agent.reconHighlightMesh.visible = false;

    this.world.removeCharacterController(agent.controller);
    this.world.removeCollider(agent.collider, true);
    this.world.removeRigidBody(agent.body);

    const containerW = 5;
    const containerH = 6;
    const packed: ItemInstance[] = [];
    const addLoot = (it: ItemInstance | null) => {
      if (!it) return;
      it.searched = false;
      if (it.dogtagInfo) it.dogtagInfo.killerName = killerName;
      insertItemIntoGrid(containerW, containerH, packed, it);
    };

    addLoot(agent.weaponItem);
    if (agent.helmetItem && (agent.helmetItem.durability ?? 0) > 2) addLoot(agent.helmetItem);
    if (agent.armorItem && (agent.armorItem.durability ?? 0) > 2) addLoot(agent.armorItem);
    for (const it of agent.lootBag) addLoot(it);

    if (onSpawnCorpseContainer) {
      onSpawnCorpseContainer({
        id: `corpse_${agent.id}`,
        name: `${agent.name} 的战利品箱`,
        type: 'corpse',
        position: { x: agent.position.x, y: agent.position.y + 0.3, z: agent.position.z },
        width: containerW,
        height: containerH,
        items: packed,
        openedOnce: false,
      });
    }
  }

  private hasLineOfSight(
    fromPos: THREE.Vector3,
    toPos: THREE.Vector3,
    smokeVolumes: SmokeVolume[],
    ignoreCollider: RAPIER_NS.Collider,
    playerCollider: RAPIER_NS.Collider
  ): boolean {
    this._dir.copy(toPos).sub(fromPos);
    const dist = this._dir.length();
    if (dist < 0.5) return true;
    this._dir.multiplyScalar(1 / dist);

    for (const smoke of smokeVolumes) {
      if (smoke.remainingSec <= 0) continue;
      this._toCenter.copy(smoke.center).sub(fromPos);
      const proj = this._toCenter.dot(this._dir);
      if (proj > 0 && proj < dist) {
        this._closest.copy(fromPos).addScaledVector(this._dir, proj);
        if (this._closest.distanceTo(smoke.center) <= smoke.radius) {
          return false;
        }
      }
    }

    const ray = new this.rapier.Ray(fromPos, this._dir);
    const hit = this.world.castRay(ray, dist - 0.3, true, undefined, undefined, ignoreCollider);
    if (!hit) return true;
    if (hit.collider === playerCollider) return true;
    return hit.timeOfImpact >= dist - 0.65;
  }

  private spawnPooledTracer(origin: THREE.Vector3, target: THREE.Vector3, colorHex: number): void {
    const slot = this.tracerPool.find((t) => !t.active);
    if (!slot) return;
    this._dir.copy(target).sub(origin).normalize();
    slot.active = true;
    slot.life = 0.32;
    slot.mat.color.setHex(colorHex);
    slot.mesh.position.copy(origin).addScaledVector(this._dir, 0.8);
    slot.mesh.lookAt(target);
    slot.mesh.visible = true;
    slot.vel.copy(this._dir).multiplyScalar(92);
  }

  update(
    dt: number,
    playerEyePos: THREE.Vector3,
    playerCollider: RAPIER_NS.Collider,
    playerHealth: HealthSystemState,
    playerHelmet: ItemInstance | null,
    playerArmor: ItemInstance | null,
    smokeVolumes: SmokeVolume[],
    onPlayerHit: (ev: EnemyShotEvent) => void,
    onFeedAlert: (msg: string, level: 'info' | 'alert' | 'gold') => void
  ): void {
    // Update pooled tracers
    for (const tr of this.tracerPool) {
      if (!tr.active) continue;
      tr.mesh.position.addScaledVector(tr.vel, dt);
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.active = false;
        tr.mesh.visible = false;
      }
    }

    // Update Boss grenades
    for (let i = this.enemyGrenades.length - 1; i >= 0; i--) {
      const gr = this.enemyGrenades[i];
      gr.vel.y -= 16 * dt;
      gr.pos.addScaledVector(gr.vel, dt);
      if (gr.pos.y < 0.2) {
        gr.pos.y = 0.2;
        gr.vel.multiplyScalar(0.4);
      }
      gr.mesh.position.copy(gr.pos);
      gr.fuse -= dt;
      if (gr.fuse <= 0) {
        this.audio.playSkillSound('grenade');
        const distToPlayer = gr.pos.distanceTo(playerEyePos);
        if (distToPlayer < 6.5 && playerHealth.alive) {
          const mult = Math.max(0.3, 1.5 - distToPlayer / 6.5);
          const hit = applyBallisticImpact(playerHealth, 'thorax', 'ammo_556_m855', playerHelmet, playerArmor, {
            damageMult: mult,
          });
          onPlayerHit({
            attackerName: '赛伊德的破片手雷',
            ammoTplId: 'ammo_556_m855',
            targetPart: 'thorax',
            hitResult: hit,
            attackerPos: gr.pos.clone(),
          });
        }
        this.scene.remove(gr.mesh);
        disposeObjectTree(gr.mesh);
        this.enemyGrenades.splice(i, 1);
      }
    }

    for (const agent of this.agents) {
      if (!agent.health.alive) {
        updateCharacterRig(agent.rig, { movingSpeed: 0, isAiming: false, isCrouching: false, isDead: true }, dt);
        continue;
      }

      if (agent.reconMarkedTimer > 0) {
        agent.reconMarkedTimer = Math.max(0, agent.reconMarkedTimer - dt);
        agent.reconHighlightMesh.visible = true;
      } else {
        agent.reconHighlightMesh.visible = false;
      }
      if (agent.suppressedTimer > 0) agent.suppressedTimer = Math.max(0, agent.suppressedTimer - dt);
      if (agent.shockedTimer > 0) agent.shockedTimer = Math.max(0, agent.shockedTimer - dt);

      this._eye.set(agent.position.x, agent.position.y + 1.52, agent.position.z);
      const distToPlayer = this._eye.distanceTo(playerEyePos);
      const sightRange = agent.archetype === 'boss_saeed' || agent.archetype === 'rival_operator' ? 70 : 46;
      const canSeePlayer =
        playerHealth.alive &&
        distToPlayer < sightRange &&
        this.hasLineOfSight(this._eye, playerEyePos, smokeVolumes, agent.collider, playerCollider);

      const hpStat = getTotalHp(agent.health);
      const hpRatio = hpStat.current / Math.max(1, hpStat.max);

      // Heal behind nearest concealed cover when damaged
      if ((agent.archetype === 'rival_operator' || agent.archetype === 'boss_saeed') && hpRatio < 0.45 && agent.healUsedCount < 1 && agent.state !== 'heal') {
        agent.state = 'heal';
        agent.investigateTimer = 4.4;
        agent.healUsedCount += 1;
        const cover = this.selectBestTacticalCover(agent, playerEyePos, smokeVolumes, playerCollider)
          || this.mapData.coverPoints[Math.floor(Math.random() * this.mapData.coverPoints.length)];
        this.setAgentNavGoal(agent, cover.x, cover.y, cover.z);
      }

      if (agent.state === 'heal') {
        agent.investigateTimer -= dt;
        if (agent.investigateTimer <= 0) {
          for (const p of Object.values(agent.health.parts)) {
            if (!p.blacked) p.hp = Math.min(p.maxHp, p.hp + 25);
          }
          agent.state = canSeePlayer ? 'combat' : 'patrol';
        }
      } else if (canSeePlayer) {
        const freshlySpotted = agent.state !== 'combat';
        if (freshlySpotted) {
          agent.state = 'combat';
          this.alertSquadmates(agent, playerEyePos, smokeVolumes, playerCollider);
          if (agent.archetype === 'boss_saeed') {
            onFeedAlert('【高危警告】行政楼首领“赛伊德”已锁定你的位置并呼叫亲卫包抄！', 'alert');
          } else if (agent.archetype === 'rival_operator') {
            onFeedAlert(`【交火预警】敌对干员 ${agent.name} 发现目标，正在寻找掩体与侧翼包抄！`, 'alert');
          }
        }
        agent.investigateTimer = 10;

        // Tactical cover-to-cover / flanking target updates
        agent.repathTimer -= dt;
        if (freshlySpotted || agent.repathTimer <= 0) {
          if (agent.tacticRole === 'cover') {
            const cover = this.selectBestTacticalCover(agent, playerEyePos, smokeVolumes, playerCollider);
            if (cover) this.setAgentNavGoal(agent, cover.x, cover.y, cover.z);
            else this.setAgentNavGoal(agent, playerEyePos.x, playerEyePos.y, playerEyePos.z);
          } else if (agent.tacticRole === 'flank_left' || agent.tacticRole === 'flank_right') {
            const side = agent.tacticRole === 'flank_left' ? -1 : 1;
            this._flankRight.set(playerEyePos.x - agent.position.x, 0, playerEyePos.z - agent.position.z).normalize();
            const fx = THREE.MathUtils.clamp(playerEyePos.x - this._flankRight.z * side * 14 - this._flankRight.x * 11, -245, 245);
            const fz = THREE.MathUtils.clamp(playerEyePos.z + this._flankRight.x * side * 14 - this._flankRight.z * 11, -245, 245);
            this.setAgentNavGoal(agent, fx, playerEyePos.y, fz);
          } else {
            this.setAgentNavGoal(agent, playerEyePos.x, playerEyePos.y, playerEyePos.z);
          }
        }
      } else if (agent.state === 'combat') {
        agent.investigateTimer -= dt;
        if (agent.investigateTimer <= 0) {
          agent.state = agent.archetype === 'rival_operator' ? 'loot' : 'patrol';
          agent.navPath = [];
        }
      }

      // Rival Operator Container Looting AI (using A* NavGrid!)
      if (agent.state === 'loot' && agent.archetype === 'rival_operator') {
        if (Math.hypot(agent.position.x - agent.targetPos.x, agent.position.z - agent.targetPos.z) < 3.0) {
          const targetContainer = this.mapData.containers.find(
            (c) => !c.lockedDoorId && c.items.length > 0 && Math.hypot(agent.position.x - c.position.x, agent.position.z - c.position.z) < 5.0
          );
          if (targetContainer && agent.lootBag.length < 6) {
            const stolen = targetContainer.items.pop();
            if (stolen) agent.lootBag.push(stolen);
          }
          const openContainers = this.mapData.containers.filter((c) => !c.lockedDoorId && c.items.length > 0);
          if (openContainers.length > 0) {
            const nextC = openContainers[Math.floor(Math.random() * openContainers.length)];
            this.setAgentNavGoal(agent, nextC.position.x, nextC.position.y, nextC.position.z);
          } else {
            const ext = this.mapData.extractions[0];
            this.setAgentNavGoal(agent, ext.position.x, ext.position.y, ext.position.z);
          }
        }
      } else if (agent.state === 'patrol') {
        if (Math.hypot(agent.position.x - agent.targetPos.x, agent.position.z - agent.targetPos.z) < 2.6) {
          const wp = this.mapData.patrolWaypoints[Math.floor(Math.random() * this.mapData.patrolWaypoints.length)];
          this.setAgentNavGoal(agent, wp.x, wp.y, wp.z);
        }
      } else if (agent.state === 'investigate') {
        agent.investigateTimer -= dt;
        if (agent.investigateTimer <= 0 || Math.hypot(agent.position.x - agent.targetPos.x, agent.position.z - agent.targetPos.z) < 2.8) {
          agent.state = agent.archetype === 'rival_operator' ? 'loot' : 'patrol';
        }
      }

      // Peek-and-duck cycle when holding cover
      if (agent.state === 'combat' && agent.tacticRole === 'cover') {
        agent.peekTimer -= dt;
        if (agent.peekTimer <= 0) {
          agent.isPeeking = !agent.isPeeking;
          agent.peekTimer = agent.isPeeking ? 2.1 + Math.random() * 1.1 : 1.1 + Math.random() * 0.7;
        }
      } else {
        agent.isPeeking = true;
      }

      // Advance along A* NavPath waypoints
      let wpX = agent.targetPos.x;
      let wpZ = agent.targetPos.z;
      while (agent.navPathIndex < agent.navPath.length) {
        const pt = agent.navPath[agent.navPathIndex];
        if (Math.hypot(pt.x - agent.position.x, pt.z - agent.position.z) < 1.8) {
          agent.navPathIndex++;
        } else {
          wpX = pt.x;
          wpZ = pt.z;
          break;
        }
      }

      // Stuck detection -> trigger A* repath
      agent.stuckTimer += dt;
      if (agent.stuckTimer > 1.8) {
        const movedSince = Math.hypot(agent.position.x - agent.lastProgressPos.x, agent.position.z - agent.lastProgressPos.z);
        const goalDist = Math.hypot(agent.targetPos.x - agent.position.x, agent.targetPos.z - agent.position.z);
        if (movedSince < 0.35 && goalDist > 3.0) {
          this.setAgentNavGoal(agent, agent.targetPos.x, agent.targetPos.y, agent.targetPos.z);
        }
        agent.lastProgressPos.copy(agent.position);
        agent.stuckTimer = 0;
      }

      // Movement & Smooth Angular Turning
      const speedDebuff = (agent.suppressedTimer > 0 ? 0.58 : 1.0) * (agent.shockedTimer > 0 ? 0.58 : 1.0);
      let moveSpeed = agent.state === 'combat' ? 3.2 : agent.archetype === 'rival_operator' ? 4.2 : 2.4;
      if (agent.state === 'combat' && agent.tacticRole === 'cover' && Math.hypot(agent.targetPos.x - agent.position.x, agent.targetPos.z - agent.position.z) < 2.2) {
        moveSpeed = 0.0;
      } else if (agent.state === 'combat' && distToPlayer < 13 && agent.tacticRole === 'hold') {
        moveSpeed = 0.6;
      }
      moveSpeed *= speedDebuff;

      this._toTarget.set(wpX - agent.position.x, 0, wpZ - agent.position.z);
      const horizDist = this._toTarget.length();
      this._desiredMove.set(0, -9.8 * dt, 0);
      if (horizDist > 0.6 && moveSpeed > 0.05) {
        this._toTarget.multiplyScalar(1 / horizDist);
        this._desiredMove.x = this._toTarget.x * moveSpeed * dt;
        this._desiredMove.z = this._toTarget.z * moveSpeed * dt;
      }

      agent.controller.computeColliderMovement(agent.collider, this._desiredMove);
      const corr = agent.controller.computedMovement();
      const curT = agent.body.translation();
      const nx = curT.x + corr.x;
      const ny = curT.y + corr.y;
      const nz = curT.z + corr.z;
      agent.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
      agent.position.set(nx, ny - 0.9, nz);
      agent.group.position.copy(agent.position);

      let desiredYaw = agent.yaw;
      if (canSeePlayer && agent.state === 'combat') {
        desiredYaw = Math.atan2(-(playerEyePos.x - agent.position.x), -(playerEyePos.z - agent.position.z));
      } else if (horizDist > 0.6) {
        desiredYaw = Math.atan2(-this._toTarget.x, -this._toTarget.z);
      }
      const deltaYaw = Math.atan2(Math.sin(desiredYaw - agent.yaw), Math.cos(desiredYaw - agent.yaw));
      const yawStep = deltaYaw * Math.min(1, dt * (agent.state === 'combat' ? 8.8 : 5.5));
      agent.yaw += yawStep;
      agent.group.rotation.y = agent.yaw;

      const actualHorizSpeed = Math.hypot(corr.x, corr.z) / Math.max(0.001, dt);
      const dy = agent.position.y - agent.lastY;
      agent.lastY = agent.position.y;
      const horizStep = Math.hypot(corr.x, corr.z);
      const groundSlopePitch = horizStep > 0.005 ? Math.atan2(dy, horizStep) : 0;

      const aiActionPose: 'none' | 'heal' | 'loot' =
        agent.state === 'heal'
          ? 'heal'
          : agent.state === 'loot' && horizDist < 2.8
            ? 'loot'
            : 'none';

      const holdingCoverDuck = agent.state === 'combat' && agent.tacticRole === 'cover' && !agent.isPeeking;
      updateCharacterRig(
        agent.rig,
        {
          movingSpeed: actualHorizSpeed,
          isAiming: agent.state === 'combat' && canSeePlayer && agent.isPeeking,
          isCrouching:
            agent.state === 'heal' ||
            holdingCoverDuck ||
            (agent.state === 'combat' && distToPlayer < 15 && agent.archetype !== 'boss_saeed'),
          isDead: false,
          turnVelocity: yawStep / Math.max(0.001, dt),
          actionPose: aiActionPose,
          groundSlopePitch,
        },
        dt
      );

      // Combat Firing (respecting cover peek cycles) & Boss Grenades
      if (agent.state === 'combat' && canSeePlayer && agent.isPeeking) {
        if (agent.archetype === 'boss_saeed') {
          agent.grenadeCooldown -= dt;
          if (agent.grenadeCooldown <= 0 && distToPlayer > 9 && distToPlayer < 32) {
            agent.grenadeCooldown = 14;
            const gMesh = new THREE.Mesh(
              new THREE.SphereGeometry(0.14, 8, 8),
              new THREE.MeshBasicMaterial({ color: 0xef4444 })
            );
            const gPos = this._eye.clone();
            const throwDir = playerEyePos.clone().sub(gPos).normalize();
            const gVel = throwDir.multiplyScalar(15).add(new THREE.Vector3(0, 6.2, 0));
            gMesh.position.copy(gPos);
            this.scene.add(gMesh);
            this.enemyGrenades.push({ mesh: gMesh, pos: gPos, vel: gVel, fuse: 1.8 });
          }
        }

        agent.fireCooldown -= dt * (agent.suppressedTimer > 0 ? 0.55 : 1.0);
        if (agent.fireCooldown <= 0) {
          if (agent.burstRemaining <= 0) {
            agent.burstRemaining = agent.archetype === 'boss_saeed' ? 5 : agent.archetype === 'rival_operator' ? 4 : 3;
          }
          agent.burstRemaining -= 1;
          agent.fireCooldown = agent.burstRemaining > 0 ? 0.14 : 0.9 + Math.random() * 0.7;

          this.fireEnemyShot(agent, this._eye, playerEyePos, distToPlayer, playerHealth, playerHelmet, playerArmor, onPlayerHit);
        }
      }
    }
  }

  private fireEnemyShot(
    agent: AIAgent,
    eye: THREE.Vector3,
    playerEyePos: THREE.Vector3,
    dist: number,
    playerHealth: HealthSystemState,
    playerHelmet: ItemInstance | null,
    playerArmor: ItemInstance | null,
    onPlayerHit: (ev: EnemyShotEvent) => void
  ): void {
    const wDef = WEAPONS[agent.weaponItem.tplId.replace('wpn_', '')] || WEAPONS.m4a1;
    const isSuppressed = Boolean(wDef.integralSuppressed || agent.weaponItem.weaponMods?.muzzle?.includes('suppressor'));
    const pan = Math.max(-1, Math.min(1, (agent.position.x - playerEyePos.x) / 30));
    this.audio.playGunshot(wDef.caliber, isSuppressed, dist, pan, false);
    triggerCharacterFireKick(agent.rig);

    this.spawnPooledTracer(eye, playerEyePos, wDef.bulletColor);

    const baseAcc =
      agent.archetype === 'boss_saeed' ? 0.58 : agent.archetype === 'rival_operator' ? 0.48 : 0.28;
    const distFactor = Math.max(0.18, 1 - dist / 85);
    const suppressedAcc = agent.suppressedTimer > 0 ? 0.48 : 1.0;
    const hitProb = baseAcc * distFactor * suppressedAcc;

    if (Math.random() <= hitProb && playerHealth.alive) {
      const parts: BodyPartId[] = ['thorax', 'thorax', 'stomach', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'head'];
      const chosenPart = parts[Math.floor(Math.random() * parts.length)];
      const hitResult = applyBallisticImpact(playerHealth, chosenPart, agent.ammoTplId, playerHelmet, playerArmor);
      onPlayerHit({
        attackerName: agent.name,
        ammoTplId: agent.ammoTplId,
        targetPart: chosenPart,
        hitResult,
        attackerPos: agent.position.clone(),
      });
    }
  }

  public getAmmoDamageInfo(tplId: string) {
    return AMMO_DEFS[tplId];
  }

  public cleanup(): void {
    for (const a of this.agents) {
      this.scene.remove(a.group);
      disposeObjectTree(a.group);
      if (a.health.alive) {
        try {
          this.world.removeCharacterController(a.controller);
          this.world.removeCollider(a.collider, true);
          this.world.removeRigidBody(a.body);
        } catch {
          // ignore
        }
      }
    }
    for (const t of this.tracerPool) {
      this.scene.remove(t.mesh);
      t.mat.dispose();
    }
    this.sharedTracerGeo.dispose();
    this.tracerPool = [];

    for (const g of this.enemyGrenades) {
      this.scene.remove(g.mesh);
      disposeObjectTree(g.mesh);
    }
    this.enemyGrenades = [];
    this.agents = [];
    this.hitboxesAll = [];
  }
}
