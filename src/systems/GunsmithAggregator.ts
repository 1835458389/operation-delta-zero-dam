import { ModSlotType, WeaponModSlotMap } from '../core/types';
import { WEAPON_MODS, WEAPONS, WeaponDef, WeaponModDef } from '../data/weaponsAndMods';

export interface ComputedWeaponStats {
  weaponDef: WeaponDef;
  verticalRecoil: number;
  horizontalRecoil: number;
  adsSpeedMs: number;
  hipfireSpreadDeg: number;
  audioAlertRadius: number;
  magCapacity: number;
  opticZoom: number;
  opticStyle: 'iron' | 'reddot' | 'holo' | 'acog4x' | 'sniper6x';
  isSuppressed: boolean;
  hasLaser: boolean;
  totalValue: number;
  totalWeightKg: number;
  recoilScore: number; // 0..100 for UI bar
  handlingScore: number; // 0..100 for UI bar
  stealthScore: number; // 0..100 for UI bar
  hipfireScore: number; // 0..100 for UI bar
  activeMods: Record<ModSlotType, WeaponModDef | null>;
}

const DEFAULT_MODS_BY_SLOT: Record<ModSlotType, string> = {
  optic: 'optic_iron',
  muzzle: 'muzzle_none',
  foregrip: 'grip_none',
  magazine: 'mag_std',
  tactical: 'tac_none',
};

export function normalizeWeaponMods(weaponId: string, mods?: WeaponModSlotMap): Record<ModSlotType, string> {
  const def = WEAPONS[weaponId];
  const result: Record<ModSlotType, string> = { ...DEFAULT_MODS_BY_SLOT };
  if (!def || !mods) return result;
  (['optic', 'muzzle', 'foregrip', 'magazine', 'tactical'] as ModSlotType[]).forEach((slot) => {
    const candidate = mods[slot];
    if (candidate && def.compatibleMods[slot].includes(candidate)) {
      result[slot] = candidate;
    } else if (def.compatibleMods[slot].length > 0 && !def.compatibleMods[slot].includes(result[slot])) {
      result[slot] = def.compatibleMods[slot][0];
    }
  });
  return result;
}

export function computeWeaponStats(
  weaponId: string,
  mods?: WeaponModSlotMap,
  laserActive = true
): ComputedWeaponStats {
  const def = WEAPONS[weaponId] || WEAPONS.m4a1;
  const resolved = normalizeWeaponMods(def.id, mods);

  let vertMult = 1;
  let horizMult = 1;
  let adsMult = 1;
  let hipMult = 1;
  let audioRadius = def.integralSuppressed ? 22 : 115;
  let magCap = def.baseMagCapacity;
  let opticZoom = 1.12;
  let opticStyle: 'iron' | 'reddot' | 'holo' | 'acog4x' | 'sniper6x' = 'iron';
  let isSuppressed = Boolean(def.integralSuppressed);
  let hasLaser = false;
  let modValue = 0;
  let modWeight = 0;

  const activeMods: Record<ModSlotType, WeaponModDef | null> = {
    optic: null,
    muzzle: null,
    foregrip: null,
    magazine: null,
    tactical: null,
  };

  (['optic', 'muzzle', 'foregrip', 'magazine', 'tactical'] as ModSlotType[]).forEach((slot) => {
    const modDef = WEAPON_MODS[resolved[slot]];
    if (!modDef) return;
    activeMods[slot] = modDef;
    vertMult *= modDef.recoilVertMult;
    horizMult *= modDef.recoilHorizMult;
    adsMult *= modDef.adsSpeedMult;
    modValue += modDef.price;
    modWeight += modDef.weightKg;

    if (modDef.isLaser) {
      hasLaser = true;
      if (laserActive) {
        hipMult *= modDef.hipfireSpreadMult;
      }
    } else {
      hipMult *= modDef.hipfireSpreadMult;
    }

    if (modDef.audioRadiusOverride !== undefined && !def.integralSuppressed) {
      audioRadius = Math.min(audioRadius, modDef.audioRadiusOverride);
    }
    if (modDef.isSuppressor) isSuppressed = true;
    if (modDef.magCapacityOverride !== undefined) {
      if (def.id === 'asval' && modDef.id === 'mag_ext45') magCap = 35;
      else if (def.id === 'scarh' && modDef.id === 'mag_ext45') magCap = 30;
      else if (def.id === 'svd' && modDef.id === 'mag_ext45') magCap = 20;
      else if (def.id === 's12k' && modDef.id === 'mag_ext45') magCap = 12;
      else if (def.id === 'g18' && modDef.id === 'mag_ext45') magCap = 33;
      else magCap = modDef.magCapacityOverride;
    }
    if (modDef.opticZoom !== undefined) opticZoom = modDef.opticZoom;
    if (modDef.opticStyle) opticStyle = modDef.opticStyle;
  });

  const verticalRecoil = Number((def.baseVerticalRecoil * vertMult).toFixed(3));
  const horizontalRecoil = Number((def.baseHorizontalRecoil * horizMult).toFixed(3));
  const adsSpeedMs = Math.round(def.baseAdsSpeedMs / Math.max(0.55, adsMult));
  const hipfireSpreadDeg = Number((def.baseHipfireSpreadDeg * hipMult).toFixed(2));

  const recoilScore = Math.max(10, Math.min(99, Math.round(105 - (verticalRecoil * 22 + horizontalRecoil * 14))));
  const handlingScore = Math.max(10, Math.min(99, Math.round(125 - adsSpeedMs * 0.28)));
  const stealthScore = isSuppressed ? Math.min(99, Math.round(118 - audioAlertToPenalty(audioRadius))) : 22;
  const hipfireScore = Math.max(10, Math.min(99, Math.round(105 - hipfireSpreadDeg * 14)));

  return {
    weaponDef: def,
    verticalRecoil,
    horizontalRecoil,
    adsSpeedMs,
    hipfireSpreadDeg,
    audioAlertRadius: audioRadius,
    magCapacity: magCap,
    opticZoom,
    opticStyle,
    isSuppressed,
    hasLaser,
    totalValue: def.baseValue + modValue,
    totalWeightKg: Number((3.1 + modWeight).toFixed(2)),
    recoilScore,
    handlingScore,
    stealthScore,
    hipfireScore,
    activeMods,
  };
}

function audioAlertToPenalty(radius: number): number {
  return radius * 0.85;
}
