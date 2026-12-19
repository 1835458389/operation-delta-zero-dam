export type OperatorId = 'direwolf' | 'stinger' | 'luna' | 'shepherd';
export type OperatorRole = 'assault' | 'support' | 'recon' | 'engineer';

export type RarityTier = 1 | 2 | 3 | 4 | 5 | 6;

export type BodyPartId =
  | 'head'
  | 'thorax'
  | 'stomach'
  | 'leftArm'
  | 'rightArm'
  | 'leftLeg'
  | 'rightLeg';

export type CaliberId =
  | '5.56x45'
  | '7.62x39'
  | '9x39'
  | '7.62x51'
  | '9x19'
  | '7.62x54R'
  | '.338'
  | '12G';

export type ModSlotType = 'optic' | 'muzzle' | 'foregrip' | 'magazine' | 'tactical';

export type ItemCategory =
  | 'weapon'
  | 'mod'
  | 'ammo'
  | 'helmet'
  | 'armor'
  | 'rig'
  | 'backpack'
  | 'medical'
  | 'repair'
  | 'loot'
  | 'keycard'
  | 'dogtag';

export type MedActionType =
  | 'tourniquet'
  | 'medkit'
  | 'surgical'
  | 'painkiller'
  | 'armor_repair';

export interface WeaponModSlotMap {
  optic?: string;
  muzzle?: string;
  foregrip?: string;
  magazine?: string;
  tactical?: string;
}

export interface ItemTemplate {
  id: string;
  name: string;
  shortName: string;
  category: ItemCategory;
  tier: RarityTier;
  width: number;
  height: number;
  weightKg: number;
  baseValue: number; // Tekniq Alloy (哈夫币)
  maxStack: number;
  description: string;

  // Category specific fields
  weaponId?: string;
  modId?: string;
  caliber?: CaliberId;
  penetrationLevel?: number; // 1..6
  fleshDamage?: number;
  armorDamage?: number;
  pelletCount?: number;
  muzzleVelocity?: number;

  armorClass?: number; // 1..6
  maxDurability?: number;
  protectedParts?: BodyPartId[];
  movePenalty?: number;
  ergoPenalty?: number;

  gridWidth?: number;
  gridHeight?: number;

  medType?: MedActionType;
  medHealAmount?: number;
  medUseTimeSec?: number;
  painkillerDurationSec?: number;
  repairAmount?: number;

  keycardDoorId?: string;
  inspectModelType?: 'heart_of_africa' | 'mandel_brick' | 'gold_tank' | 'quantum_core' | 'radar';
}

export interface ItemInstance {
  uid: string;
  tplId: string;
  x: number;
  y: number;
  rotated: boolean;
  stackCount: number;
  durability?: number;
  maxDurability?: number;
  weaponMods?: WeaponModSlotMap;
  loadedAmmoTplId?: string;
  loadedAmmoCount?: number;
  dogtagInfo?: {
    operatorName: string;
    level: number;
    killerName: string;
  };
  // Runtime container search reveal progress
  searched?: boolean;
}

export interface EquipmentSlots {
  helmet: ItemInstance | null;
  armor: ItemInstance | null;
  primary1: ItemInstance | null;
  primary2: ItemInstance | null;
  sidearm: ItemInstance | null;
  chestRig: ItemInstance | null;
  backpack: ItemInstance | null;
}

export interface LoadoutState {
  equipment: EquipmentSlots;
  rigItems: ItemInstance[];
  backpackItems: ItemInstance[];
  safeBoxItems: ItemInstance[];
}

export interface FacilityLevels {
  medicalBay: number; // 1..3
  workshop: number;   // 1..3
  stashExp: number;   // 1..3
  commandCenter: number; // 1..3
}

export interface PlayerProfile {
  version: number;
  callsign: string;
  tekniqAlloy: number;
  level: number;
  xp: number;
  selectedOperatorId: OperatorId;
  freeGearTickets: number;
  safeBoxWidth: number;
  safeBoxHeight: number;
  stashWidth: number;
  stashHeight: number;
  stashItems: ItemInstance[];
  loadout: LoadoutState;
  facilities: FacilityLevels;
  completedMissions: string[];
  missionStats: {
    raidsCompleted: number;
    extractions: number;
    kills: number;
    bossKills: number;
    operatorKills: number;
    redItemsExtracted: number;
  };
  discoveredRelics: string[];
}

export interface LootContainerState {
  id: string;
  name: string;
  type: 'safe' | 'electronic_safe' | 'server' | 'weapon_case' | 'med_case' | 'toolbox' | 'duffel' | 'corpse';
  position: { x: number; y: number; z: number };
  width: number;
  height: number;
  items: ItemInstance[];
  openedOnce: boolean;
  lockedDoorId?: string;
  labelPos?: { x: number; y: number; z: number };
}

export interface ExtractionPointDef {
  id: string;
  name: string;
  conditionLabel: string;
  type: 'always' | 'power_lever' | 'no_backpack' | 'paid';
  costTekniq?: number;
  position: { x: number; y: number; z: number };
  radius: number;
  active: boolean;
}

export interface RaidSummary {
  extracted: boolean;
  mode: 'normal' | 'classified';
  reason: string;
  durationSec: number;
  extractedValue: number;
  keptSafeBoxValue: number;
  kills: number;
  operatorKills: number;
  bossKills: number;
  extractedItems: ItemInstance[];
  xpGained: number;
  damageDealt: number;
  medsUsed: number;
}
