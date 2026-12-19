import { describe, expect, it } from 'vitest';
import {
  applyBallisticImpact,
  applyMedicalItem,
  computePenetrationChance,
  createInitialHealthState,
  getMobilityAndAimModifiers,
  getTotalHp,
} from '../src/systems/BallisticsAndHealth';
import {
  calculateLoadoutValue,
  canPlaceItem,
  createItemInstance,
  findFirstFit,
  insertItemIntoGrid,
} from '../src/systems/GridInventory';
import { computeWeaponStats } from '../src/systems/GunsmithAggregator';
import { createDefaultLoadout } from '../src/core/StorageService';

describe('Ballistics & 7-Part Health Engine', () => {
  it('blocks Tier 2 ammo against intact Tier 5 armor (blunt trauma only)', () => {
    const health = createInitialHealthState();
    const armor = createItemInstance('armor_t5');
    const res = applyBallisticImpact(health, 'thorax', 'ammo_556_fmj', null, armor, {
      rngRoll: 0.5, // well above ~3% pen chance
      bleedRoll: 0.99,
    });
    expect(res.penetrated).toBe(false);
    expect(res.blockedByArmor).toBe(true);
    expect(health.parts.thorax.hp).toBeGreaterThan(75);
    expect(armor.durability!).toBeLessThan(armor.maxDurability!);
  });

  it('allows Tier 3 ammo to penetrate heavily degraded Tier 5 armor', () => {
    const armor = createItemInstance('armor_t5');
    armor.durability = 6; // 5% durability left!
    const penChance = computePenetrationChance(3, 5, armor.durability, armor.maxDurability!);
    expect(penChance).toBeGreaterThan(0.5);
  });

  it('kills an armored target via leg-meta overflow damage without damaging their Tier 6 vest', () => {
    const health = createInitialHealthState();
    const armor = createItemInstance('armor_t6');
    // Shoot left leg repeatedly with 9x19 RIP flesh rounds
    for (let i = 0; i < 14; i++) {
      if (!health.alive) break;
      applyBallisticImpact(health, 'leftLeg', 'ammo_9x19_rip', null, armor, {
        rngRoll: 0.5,
        bleedRoll: 0.99,
      });
    }
    expect(health.parts.leftLeg.blacked).toBe(true);
    expect(health.alive).toBe(false);
    expect(armor.durability).toBe(armor.maxDurability);
  });

  it('applies blacked leg sprint penalty and restores sprint under Painkiller or Surgical Kit', () => {
    const health = createInitialHealthState();
    health.parts.leftLeg.hp = 0;
    health.parts.leftLeg.blacked = true;
    expect(getMobilityAndAimModifiers(health).canSprint).toBe(false);

    // Painkiller lets operator sprint despite blacked leg
    applyMedicalItem(health, 'med_painkiller', null, null);
    expect(getMobilityAndAimModifiers(health).canSprint).toBe(true);

    // Surgical kit restores blacked leg
    health.painkillerRemainingSec = 0;
    const surg = applyMedicalItem(health, 'med_surgical', null, null);
    expect(surg.applied).toBe(true);
    expect(health.parts.leftLeg.blacked).toBe(false);
    expect(getMobilityAndAimModifiers(health).canSprint).toBe(true);
    expect(getTotalHp(health).current).toBeGreaterThan(380);
  });
});

import { ItemInstance } from '../src/core/types';

describe('Tetris Grid Inventory & Valuation', () => {
  it('supports item rotation, collision rejection, and auto-fit', () => {
    const items: ItemInstance[] = [];
    const tank = createItemInstance('relic_gold_tank'); // 3x2
    // Place in 2x3 SafeBox by rotating!
    expect(canPlaceItem(2, 3, items, tank, 0, 0, false)).toBe(false);
    expect(canPlaceItem(2, 3, items, tank, 0, 0, true)).toBe(true);

    const fit = findFirstFit(2, 3, items, 'relic_gold_tank');
    expect(fit).toEqual({ x: 0, y: 0, rotated: true });

    const ok = insertItemIntoGrid(2, 3, items, tank);
    expect(ok).toBe(true);
    expect(items.length).toBe(1);

    // Second large item won't fit
    const radar = createItemInstance('relic_portable_radar');
    expect(insertItemIntoGrid(2, 3, items, radar)).toBe(false);
  });

  it('computes loadout valuation accurately', () => {
    const loadout = createDefaultLoadout();
    const val = calculateLoadoutValue(loadout, true);
    expect(val).toBeGreaterThan(250000);
  });
});

describe('Gunsmith Stat Aggregation', () => {
  it('reduces audio radius with suppressor and tightens hipfire with laser', () => {
    const stockStats = computeWeaponStats('m4a1', {
      optic: 'optic_iron',
      muzzle: 'muzzle_none',
      foregrip: 'grip_none',
      magazine: 'mag_std',
      tactical: 'tac_none',
    });
    const kittedStats = computeWeaponStats('m4a1', {
      optic: 'optic_acog4x',
      muzzle: 'muzzle_suppressor',
      foregrip: 'grip_rk2',
      magazine: 'mag_drum60',
      tactical: 'tac_laser_green',
    }, true);

    expect(kittedStats.audioAlertRadius).toBeLessThan(35);
    expect(stockStats.audioAlertRadius).toBeGreaterThan(100);
    expect(kittedStats.verticalRecoil).toBeLessThan(stockStats.verticalRecoil);
    expect(kittedStats.hipfireSpreadDeg).toBeLessThan(stockStats.hipfireSpreadDeg);
    expect(kittedStats.magCapacity).toBe(60);
    expect(kittedStats.opticZoom).toBeGreaterThan(3);
  });
});

import * as THREE from 'three';
import {
  buildArticulatedCharacter,
  triggerCharacterFlourish,
  updateCharacterRig,
} from '../src/engine/ArticulatedCharacterBuilder';
import { buildModularWeaponMesh } from '../src/engine/WeaponViewmodelRig';
import { OPERATOR_LIST } from '../src/data/operators';
import { renderItemSvg, renderSkillSvg } from '../src/ui/ItemIconRenderer';

describe('2.0 Artwork & 3-Skill Operator Kit Integrity', () => {
  it('generates valid SVG artwork for key weapons, armor, medicals, and relics', () => {
    const sampleIds = [
      'wpn_m4a1',
      'wpn_awm',
      'helm_t6',
      'armor_t5',
      'med_painkiller',
      'relic_heart_of_africa',
      'relic_mandel_brick',
      'relic_gold_tank',
      'key_admin_vault',
    ];
    for (const id of sampleIds) {
      const svg = renderItemSvg(id);
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');
    }
  });

  it('defines 3 active skills and skill icons for every operator', () => {
    expect(OPERATOR_LIST.length).toBe(4);
    for (const op of OPERATOR_LIST) {
      expect(op.ultimateSkill.name.length).toBeGreaterThan(1);
      expect(op.tacticalGear.name.length).toBeGreaterThan(1);
      expect(op.classGadget.name.length).toBeGreaterThan(1);
      expect(renderSkillSvg(op.id, 'ult')).toContain('<svg');
      expect(renderSkillSvg(op.id, 'tac')).toContain('<svg');
      expect(renderSkillSvg(op.id, 'gadget')).toContain('<svg');
    }
  });
});

describe('2.1 Biomechanical Character Rig & Viewmodel Fluidity', () => {
  it('builds multi-joint pivots and preserves all 7 anatomical hitbox body parts', () => {
    const rig = buildArticulatedCharacter({ kind: 'operator', operatorId: 'shepherd' }, { agentId: 'qa_1' });
    expect(rig.waistPivot).toBeDefined();
    expect(rig.torsoPivot).toBeDefined();
    expect(rig.leftKneePivot).toBeDefined();
    expect(rig.rightKneePivot).toBeDefined();
    expect(rig.leftAnklePivot).toBeDefined();
    expect(rig.rightAnklePivot).toBeDefined();
    expect(rig.leftElbowPivot).toBeDefined();
    expect(rig.rightElbowPivot).toBeDefined();

    const parts = new Set(rig.hitboxes.map((h) => h.userData.part));
    expect(parts.size).toBe(7);
    for (const req of ['head', 'thorax', 'stomach', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']) {
      expect(parts.has(req)).toBe(true);
    }
  });

  it('blends crouching knee/hip/ankle angles smoothly and animates showcase flourish', () => {
    const rig = buildArticulatedCharacter({ kind: 'operator', operatorId: 'luna' });
    triggerCharacterFlourish(rig);
    expect(rig.flourishTimer).toBeGreaterThan(0.9);

    for (let i = 0; i < 12; i++) {
      updateCharacterRig(rig, { movingSpeed: 0, isAiming: true, isCrouching: true, isDead: false, isShowcase: true }, 0.033);
    }
    expect(rig.leftKneePivot.rotation.x).toBeLessThan(-0.8);
    expect(rig.leftLegPivot.rotation.x).toBeGreaterThan(0.4);
    expect(rig.leftAnklePivot.rotation.x).toBeGreaterThan(0.2);
    expect(rig.aimBlend).toBeGreaterThan(0.8);
    expect(rig.flourishTimer).toBeLessThan(0.95);
  });

  it('constructs articulated left/right viewmodel arms, charging handle, and magazine', () => {
    const fakeTexFactory = {
      getReticleTexture: () => new THREE.Texture(),
    } as never;
    const built = buildModularWeaponMesh('m4a1', undefined, fakeTexFactory, true);
    expect(built.leftArmGroup).not.toBeNull();
    expect(built.rightArmGroup).not.toBeNull();
    expect(built.chargingHandleMesh).not.toBeNull();
    expect(built.magazineMesh).not.toBeNull();
  });
});
