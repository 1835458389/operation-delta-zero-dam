import { ItemInstance, PlayerProfile, RaidSummary } from '../core/types';
import { ITEM_TEMPLATES } from '../data/itemsAndLoot';
import type { SurfaceAcousticType } from '../engine/ProceduralTexturesAndAudio';
import { calculateLoadoutValue, insertItemIntoGrid } from '../systems/GridInventory';

/**
 * Pure fire-mode selector supporting multi-mode and single-mode weapons cleanly.
 */
export function resolveFireModeToggle(
  current: 'auto' | 'semi',
  supportedModes: ('auto' | 'semi')[]
): { nextMode: 'auto' | 'semi'; changed: boolean; message: string } {
  if (supportedModes.length < 2) {
    const only = supportedModes[0] ?? 'semi';
    return {
      nextMode: only,
      changed: false,
      message: `当前武器仅支持${only === 'auto' ? '全自动' : '单发'}射击模式`,
    };
  }
  const idx = supportedModes.indexOf(current);
  const nextMode = supportedModes[(idx + 1 + supportedModes.length) % supportedModes.length];
  return {
    nextMode,
    changed: nextMode !== current,
    message: `快慢机切换为：${nextMode === 'auto' ? '全自动' : '半自动单发'}`,
  };
}

/**
 * Estimates ground surface material type from player coordinates on Zero Dam for spatial footstep audio.
 */
export function classifyZeroDamSurface(x: number, y: number, z: number): SurfaceAcousticType {
  // Elevated catwalks, radar tower, helipad, and interior steel ramps
  if (y > 4.2 && (x < -105 || x > 165)) return 'metal';
  if (Math.abs(x + 168) < 12 && Math.abs(z - 120) < 12) return 'metal';
  // Paved highways, Admin Complex, Visitor Center, Cement Plant pad, Substation pad, Bridge
  if (Math.abs(x) <= 13 || Math.abs(z - 82) <= 7) return 'concrete';
  if (z < -68 && Math.abs(x) < 62) return 'concrete';
  if (x < -94 && z > 30 && z < 148) return 'concrete';
  if (x > 92 && z > 30 && z < 148) return 'concrete';
  return 'dirt';
}

export interface RaidOutcomeInput {
  profile: PlayerProfile;
  extracted: boolean;
  mode: 'normal' | 'classified';
  reason: string;
  durationSec: number;
  kills: number;
  operatorKills: number;
  bossKills: number;
  damageDealt: number;
  medsUsed: number;
}

/**
 * Settles extraction or KIA state onto the PlayerProfile (auto-stashing loot on extraction,
 * preserving Safe Box on KIA, awarding XP & mission stats) and builds the RaidSummary.
 */
export function settleRaidOutcome(input: RaidOutcomeInput): RaidSummary {
  const { profile, extracted } = input;
  const eq = profile.loadout.equipment;
  const keptSafeBox = [...profile.loadout.safeBoxItems];
  let extractedValue = 0;
  let extractedItems: ItemInstance[] = [];

  if (extracted) {
    extractedValue = calculateLoadoutValue(profile.loadout, true);
    extractedItems = [
      ...profile.loadout.safeBoxItems,
      ...profile.loadout.backpackItems,
      ...profile.loadout.rigItems,
    ];
    let redCount = 0;
    for (const it of extractedItems) {
      const tpl = ITEM_TEMPLATES[it.tplId];
      if (tpl && tpl.tier >= 6) {
        redCount++;
        if (!profile.discoveredRelics.includes(tpl.id)) {
          profile.discoveredRelics.push(tpl.id);
        }
      }
    }
    profile.missionStats.extractions += 1;
    profile.missionStats.redItemsExtracted += redCount;

    const moveLootToStash = (arr: ItemInstance[]): ItemInstance[] => {
      const remaining: ItemInstance[] = [];
      for (const it of arr) {
        const tpl = ITEM_TEMPLATES[it.tplId];
        if (tpl && (tpl.category === 'loot' || tpl.category === 'dogtag' || tpl.category === 'weapon' || tpl.category === 'helmet' || tpl.category === 'armor')) {
          if (!insertItemIntoGrid(profile.stashWidth, profile.stashHeight, profile.stashItems, { ...it })) {
            remaining.push(it);
          }
        } else {
          remaining.push(it);
        }
      }
      return remaining;
    };
    profile.loadout.backpackItems = moveLootToStash(profile.loadout.backpackItems);
    profile.loadout.safeBoxItems = moveLootToStash(profile.loadout.safeBoxItems);
  } else {
    eq.helmet = null;
    eq.armor = null;
    eq.primary1 = null;
    eq.primary2 = null;
    eq.sidearm = null;
    eq.chestRig = null;
    eq.backpack = null;
    profile.loadout.rigItems = [];
    profile.loadout.backpackItems = [];
    profile.loadout.safeBoxItems = keptSafeBox;
    extractedItems = keptSafeBox;
  }

  const safeVal = keptSafeBox.reduce((s, it) => s + (ITEM_TEMPLATES[it.tplId]?.baseValue ?? 0) * it.stackCount, 0);
  const xpGained = (extracted ? 450 : 120) + input.kills * 95 + input.bossKills * 350;
  profile.xp += xpGained;
  profile.level = 1 + Math.floor(profile.xp / 900);
  profile.missionStats.raidsCompleted += 1;
  profile.missionStats.kills += input.kills;
  profile.missionStats.operatorKills += input.operatorKills;
  profile.missionStats.bossKills += input.bossKills;
  if (profile.facilities.commandCenter >= 2) {
    profile.freeGearTickets = Math.min(5, profile.freeGearTickets + 1);
  }

  return {
    extracted,
    mode: input.mode,
    reason: input.reason,
    durationSec: input.durationSec,
    extractedValue,
    keptSafeBoxValue: safeVal,
    kills: input.kills,
    operatorKills: input.operatorKills,
    bossKills: input.bossKills,
    extractedItems,
    xpGained,
    damageDealt: Math.round(input.damageDealt),
    medsUsed: input.medsUsed,
  };
}
