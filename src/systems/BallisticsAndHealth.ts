import { BodyPartId, ItemInstance } from '../core/types';
import { ITEM_TEMPLATES } from '../data/itemsAndLoot';
import { AMMO_DEFS } from '../data/weaponsAndMods';

export interface BodyPartState {
  id: BodyPartId;
  label: string;
  hp: number;
  maxHp: number;
  isVital: boolean;
  blacked: boolean;
  bleeding: boolean;
  fractured: boolean;
}

export interface HealthSystemState {
  parts: Record<BodyPartId, BodyPartState>;
  painkillerRemainingSec: number;
  exoskeletonRemainingSec: number;
  alive: boolean;
}

export interface HitImpactResult {
  part: BodyPartId;
  penetrated: boolean;
  blockedByArmor: boolean;
  armorDestroyed: boolean;
  fleshDamageApplied: number;
  overflowDamageApplied: number;
  armorDamageApplied: number;
  causedBleed: boolean;
  causedFracture: boolean;
  partBlacked: boolean;
  killed: boolean;
  penChance: number;
}

const OVERFLOW_MULTIPLIER: Record<BodyPartId, number> = {
  head: 1.0,
  thorax: 1.0,
  stomach: 1.05,
  leftArm: 0.6,
  rightArm: 0.6,
  leftLeg: 0.72,
  rightLeg: 0.72,
};

export function createInitialHealthState(): HealthSystemState {
  return {
    alive: true,
    painkillerRemainingSec: 0,
    exoskeletonRemainingSec: 0,
    parts: {
      head: { id: 'head', label: '头部', hp: 35, maxHp: 35, isVital: true, blacked: false, bleeding: false, fractured: false },
      thorax: { id: 'thorax', label: '胸腔', hp: 85, maxHp: 85, isVital: true, blacked: false, bleeding: false, fractured: false },
      stomach: { id: 'stomach', label: '腹部', hp: 70, maxHp: 70, isVital: false, blacked: false, bleeding: false, fractured: false },
      leftArm: { id: 'leftArm', label: '左臂', hp: 60, maxHp: 60, isVital: false, blacked: false, bleeding: false, fractured: false },
      rightArm: { id: 'rightArm', label: '右臂', hp: 60, maxHp: 60, isVital: false, blacked: false, bleeding: false, fractured: false },
      leftLeg: { id: 'leftLeg', label: '左腿', hp: 65, maxHp: 65, isVital: false, blacked: false, bleeding: false, fractured: false },
      rightLeg: { id: 'rightLeg', label: '右腿', hp: 65, maxHp: 65, isVital: false, blacked: false, bleeding: false, fractured: false },
    },
  };
}

export function getTotalHp(state: HealthSystemState): { current: number; max: number } {
  let current = 0;
  let max = 0;
  for (const p of Object.values(state.parts)) {
    current += Math.max(0, p.hp);
    max += p.maxHp;
  }
  return { current: Math.round(current), max };
}

export function getMobilityAndAimModifiers(state: HealthSystemState): {
  canSprint: boolean;
  moveSpeedMult: number;
  aimSwayMult: number;
  reloadSpeedMult: number;
  hasBleed: boolean;
  hasBlackedLeg: boolean;
  hasBlackedArm: boolean;
  hasPainkiller: boolean;
} {
  const hasPainkiller = state.painkillerRemainingSec > 0 || state.exoskeletonRemainingSec > 0;
  const hasBlackedLeg = state.parts.leftLeg.blacked || state.parts.rightLeg.blacked || state.parts.leftLeg.fractured || state.parts.rightLeg.fractured;
  const hasBlackedArm = state.parts.leftArm.blacked || state.parts.rightArm.blacked || state.parts.leftArm.fractured || state.parts.rightArm.fractured;
  const hasBleed = Object.values(state.parts).some((p) => p.bleeding);

  let moveSpeedMult = 1.0;
  if (hasBlackedLeg && !hasPainkiller) {
    moveSpeedMult = 0.56;
  }
  if (state.exoskeletonRemainingSec > 0) {
    moveSpeedMult *= 1.35;
  }

  return {
    canSprint: !hasBlackedLeg || hasPainkiller,
    moveSpeedMult,
    aimSwayMult: hasBlackedArm && !hasPainkiller ? 2.15 : 1.0,
    reloadSpeedMult: hasBlackedArm && !hasPainkiller ? 0.72 : 1.0,
    hasBleed,
    hasBlackedLeg,
    hasBlackedArm,
    hasPainkiller,
  };
}

export function computePenetrationChance(
  ammoPenLevel: number,
  armorClass: number,
  durability: number,
  maxDurability: number
): number {
  if (armorClass <= 0 || durability <= 0) return 1.0;
  const durRatio = Math.max(0, Math.min(1, durability / Math.max(1, maxDurability)));
  const effArmor = armorClass * (0.55 + 0.45 * durRatio);
  const delta = ammoPenLevel - effArmor;
  return Math.max(0.03, Math.min(0.98, 0.5 + 0.32 * delta));
}

export function applyBallisticImpact(
  health: HealthSystemState,
  partId: BodyPartId,
  ammoTplId: string,
  helmetItem: ItemInstance | null,
  armorItem: ItemInstance | null,
  options?: {
    damageMult?: number;
    armorWearMult?: number;
    rngRoll?: number; // deterministic hook for tests (0..1)
    bleedRoll?: number;
  }
): HitImpactResult {
  const ammo = AMMO_DEFS[ammoTplId] || AMMO_DEFS.ammo_556_m855;
  const dmgMult = options?.damageMult ?? 1.0;
  const wearMult = options?.armorWearMult ?? 1.0;
  const rng = options?.rngRoll ?? Math.random();
  const bleedRoll = options?.bleedRoll ?? Math.random();

  // Check covering armor
  let coveringArmor: ItemInstance | null = null;
  if (partId === 'head' && helmetItem && (helmetItem.durability ?? 0) > 0) {
    coveringArmor = helmetItem;
  } else if (armorItem && (armorItem.durability ?? 0) > 0) {
    const tpl = ITEM_TEMPLATES[armorItem.tplId];
    if (tpl?.protectedParts?.includes(partId)) {
      coveringArmor = armorItem;
    }
  }

  let penetrated = true;
  let blockedByArmor = false;
  let armorDestroyed = false;
  let penChance = 1.0;
  let armorDamageApplied = 0;
  let rawFleshDamage = ammo.fleshDamage * dmgMult;

  if (coveringArmor) {
    const armorTpl = ITEM_TEMPLATES[coveringArmor.tplId];
    const armorClass = armorTpl?.armorClass ?? 1;
    const maxDur = coveringArmor.maxDurability ?? armorTpl?.maxDurability ?? 50;
    const curDur = coveringArmor.durability ?? maxDur;

    penChance = computePenetrationChance(ammo.penetrationLevel, armorClass, curDur, maxDur);
    penetrated = rng <= penChance;

    if (penetrated) {
      // Penetrating shot loses slight energy based on armor class
      const mitigation = Math.max(0.75, 1 - Math.max(0, armorClass - ammo.penetrationLevel + 1) * 0.06);
      rawFleshDamage *= mitigation;
      armorDamageApplied = ammo.armorDamage * 0.72 * wearMult;
    } else {
      blockedByArmor = true;
      rawFleshDamage *= 0.12; // Blunt trauma only!
      armorDamageApplied = ammo.armorDamage * (0.95 + ammo.penetrationLevel * 0.06) * wearMult;
    }

    const nextDur = Math.max(0, curDur - armorDamageApplied);
    coveringArmor.durability = Number(nextDur.toFixed(1));
    if (nextDur <= 0 && curDur > 0) {
      armorDestroyed = true;
    }
  }

  const targetPart = health.parts[partId];
  let fleshApplied = 0;
  let overflowApplied = 0;
  let partBlacked = false;

  if (!targetPart.blacked) {
    const beforeHp = targetPart.hp;
    const directDealt = Math.min(beforeHp, rawFleshDamage);
    targetPart.hp = Math.max(0, Number((beforeHp - directDealt).toFixed(2)));
    fleshApplied = directDealt;

    const leftover = rawFleshDamage - directDealt;
    if (targetPart.hp <= 0) {
      if (targetPart.isVital) {
        health.alive = false;
      } else {
        targetPart.blacked = true;
        partBlacked = true;
        if (leftover > 0.1) {
          overflowApplied = distributeOverflowDamage(health, leftover * OVERFLOW_MULTIPLIER[partId]);
        }
      }
    }
  } else {
    // Part is already blacked -> all damage distributes across surviving parts!
    overflowApplied = distributeOverflowDamage(health, rawFleshDamage * OVERFLOW_MULTIPLIER[partId]);
  }

  // Bleeding & Fracture chance
  let causedBleed = false;
  let causedFracture = false;
  if (health.alive && !blockedByArmor) {
    const bleedThreshold = penetrated ? 0.24 : 0.05;
    if (bleedRoll < bleedThreshold && !targetPart.isVital) {
      targetPart.bleeding = true;
      causedBleed = true;
    }
    if ((partId === 'leftLeg' || partId === 'rightLeg' || partId === 'leftArm' || partId === 'rightArm') && bleedRoll < 0.16 && rawFleshDamage > 28) {
      targetPart.fractured = true;
      causedFracture = true;
    }
  }

  if (health.parts.head.hp <= 0 || health.parts.thorax.hp <= 0) {
    health.alive = false;
  }

  return {
    part: partId,
    penetrated,
    blockedByArmor,
    armorDestroyed,
    fleshDamageApplied: Number(fleshApplied.toFixed(1)),
    overflowDamageApplied: Number(overflowApplied.toFixed(1)),
    armorDamageApplied: Number(armorDamageApplied.toFixed(1)),
    causedBleed,
    causedFracture,
    partBlacked,
    killed: !health.alive,
    penChance: Number(penChance.toFixed(2)),
  };
}

function distributeOverflowDamage(health: HealthSystemState, amount: number): number {
  const living = Object.values(health.parts).filter((p) => !p.blacked && p.hp > 0);
  if (living.length === 0) {
    health.alive = false;
    return 0;
  }
  const perPart = amount / living.length;
  let totalDealt = 0;
  for (const part of living) {
    const dealt = Math.min(part.hp, perPart);
    part.hp = Math.max(0, Number((part.hp - dealt).toFixed(2)));
    totalDealt += dealt;
    if (part.hp <= 0) {
      if (part.isVital) {
        health.alive = false;
      } else {
        part.blacked = true;
      }
    }
  }
  return totalDealt;
}

export function tickHealthEffects(health: HealthSystemState, dtSec: number): void {
  if (!health.alive) return;
  if (health.painkillerRemainingSec > 0) {
    health.painkillerRemainingSec = Math.max(0, health.painkillerRemainingSec - dtSec);
  }
  if (health.exoskeletonRemainingSec > 0) {
    health.exoskeletonRemainingSec = Math.max(0, health.exoskeletonRemainingSec - dtSec);
  }

  const bleedCount = Object.values(health.parts).filter((p) => p.bleeding).length;
  if (bleedCount > 0) {
    const bleedDmg = bleedCount * 1.15 * dtSec;
    const living = Object.values(health.parts).filter((p) => !p.blacked && p.hp > 0);
    if (living.length > 0) {
      const share = bleedDmg / living.length;
      for (const p of living) {
        p.hp = Math.max(0, p.hp - share);
        if (p.hp <= 0 && p.isVital) {
          health.alive = false;
        } else if (p.hp <= 0) {
          p.blacked = true;
          p.bleeding = false;
        }
      }
    }
  }
}

export function applyMedicalItem(
  health: HealthSystemState,
  medTplId: string,
  helmetItem: ItemInstance | null,
  armorItem: ItemInstance | null
): { applied: boolean; message: string } {
  const tpl = ITEM_TEMPLATES[medTplId];
  if (!tpl || !tpl.medType) return { applied: false, message: '无效医疗物品' };

  switch (tpl.medType) {
    case 'tourniquet': {
      let cured = 0;
      for (const p of Object.values(health.parts)) {
        if (p.bleeding) {
          p.bleeding = false;
          cured++;
        }
      }
      return cured > 0
        ? { applied: true, message: `已使用${tpl.shortName}止住 ${cured} 处出血` }
        : { applied: false, message: '当前无流血伤口' };
    }
    case 'painkiller': {
      health.painkillerRemainingSec = Math.max(health.painkillerRemainingSec, tpl.painkillerDurationSec ?? 120);
      return { applied: true, message: `镇痛生效 (${Math.round(health.painkillerRemainingSec)}秒)：无视肢体损毁减速` };
    }
    case 'surgical': {
      const damagedLimb = (['leftLeg', 'rightLeg', 'leftArm', 'rightArm', 'stomach'] as BodyPartId[])
        .map((id) => health.parts[id])
        .find((p) => p.blacked || p.fractured);
      if (!damagedLimb) return { applied: false, message: '当前无黑肢或骨折部位' };
      damagedLimb.blacked = false;
      damagedLimb.fractured = false;
      damagedLimb.bleeding = false;
      damagedLimb.maxHp = Math.max(28, Math.round(damagedLimb.maxHp * 0.78));
      damagedLimb.hp = Math.max(18, Math.round(damagedLimb.maxHp * 0.65));
      return { applied: true, message: `外科手术完成：${damagedLimb.label}已恢复功能` };
    }
    case 'medkit': {
      let pool = tpl.medHealAmount ?? 100;
      let healedAny = false;
      if (medTplId === 'med_army_box') {
        for (const p of Object.values(health.parts)) {
          if (p.bleeding) {
            p.bleeding = false;
            healedAny = true;
          }
        }
      }
      // Prioritize vital parts first (thorax/head), then others
      const priority: BodyPartId[] = ['thorax', 'head', 'stomach', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];
      for (const id of priority) {
        if (pool <= 0) break;
        const p = health.parts[id];
        if (p.blacked || p.hp >= p.maxHp) continue;
        const need = p.maxHp - p.hp;
        const give = Math.min(need, pool);
        p.hp = Number((p.hp + give).toFixed(1));
        pool -= give;
        healedAny = true;
      }
      return healedAny
        ? { applied: true, message: `使用${tpl.shortName}完成创伤包扎` }
        : { applied: false, message: '所有可治疗部位均为满血状态' };
    }
    case 'armor_repair': {
      const amt = tpl.repairAmount ?? 45;
      let repaired = false;
      if (armorItem && (armorItem.durability ?? 0) < (armorItem.maxDurability ?? 100)) {
        const maxD = Math.max(20, (armorItem.maxDurability ?? 80) * 0.96);
        armorItem.maxDurability = Number(maxD.toFixed(1));
        armorItem.durability = Number(Math.min(maxD, (armorItem.durability ?? 0) + amt).toFixed(1));
        repaired = true;
      }
      if (helmetItem && (helmetItem.durability ?? 0) < (helmetItem.maxDurability ?? 100)) {
        const maxD = Math.max(15, (helmetItem.maxDurability ?? 50) * 0.96);
        helmetItem.maxDurability = Number(maxD.toFixed(1));
        helmetItem.durability = Number(Math.min(maxD, (helmetItem.durability ?? 0) + amt * 0.7).toFixed(1));
        repaired = true;
      }
      return repaired
        ? { applied: true, message: '头甲耐久战地修补完成' }
        : { applied: false, message: '当前头甲完好无需修理' };
    }
  }
}
