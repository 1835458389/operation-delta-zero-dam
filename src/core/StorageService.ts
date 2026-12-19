import { ItemInstance, LoadoutState, PlayerProfile } from '../core/types';
import { ITEM_TEMPLATES } from '../data/itemsAndLoot';
import { createItemInstance, insertItemIntoGrid } from '../systems/GridInventory';

const STORAGE_KEY = 'operation_delta_zero_dam_profile_v1';

export function createDefaultLoadout(): LoadoutState {
  const rigItems: ItemInstance[] = [];
  const rig = createItemInstance('rig_tactical');
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('ammo_556_m855', { stackCount: 60 }));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('ammo_556_m855', { stackCount: 60 }));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('ammo_9x19_ap63', { stackCount: 40 }));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('med_tourniquet', { stackCount: 2 }));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('med_ifak'));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('med_surgical'));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('med_painkiller', { stackCount: 2 }));

  const backpackItems: ItemInstance[] = [];
  insertItemIntoGrid(5, 4, backpackItems, createItemInstance('rep_armor_kit'));

  return {
    equipment: {
      helmet: createItemInstance('helm_t3'),
      armor: createItemInstance('armor_t3'),
      primary1: createItemInstance('wpn_m4a1', {
        weaponMods: {
          optic: 'optic_reddot',
          muzzle: 'muzzle_brake',
          foregrip: 'grip_vertical',
          magazine: 'mag_std',
          tactical: 'tac_laser_green',
        },
        loadedAmmoTplId: 'ammo_556_m855',
        loadedAmmoCount: 30,
      }),
      primary2: null,
      sidearm: createItemInstance('wpn_g18', {
        loadedAmmoTplId: 'ammo_9x19_ap63',
        loadedAmmoCount: 24,
      }),
      chestRig: rig,
      backpack: createItemInstance('pack_tactical'),
    },
    rigItems,
    backpackItems,
    safeBoxItems: [],
  };
}

export function createTicketLoadout(tier: 'standard' | 'elite' = 'standard'): LoadoutState {
  const rigItems: ItemInstance[] = [];
  const isElite = tier === 'elite';
  const wpnId = isElite ? 'wpn_scarh' : 'wpn_akm';
  const ammoId = isElite ? 'ammo_762x51_m80' : 'ammo_762x39_ps';
  insertItemIntoGrid(4, 3, rigItems, createItemInstance(ammoId, { stackCount: 60 }));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance(ammoId, { stackCount: 40 }));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('med_tourniquet', { stackCount: 2 }));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('med_ifak'));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('med_surgical'));
  insertItemIntoGrid(4, 3, rigItems, createItemInstance('med_painkiller', { stackCount: 1 }));

  return {
    equipment: {
      helmet: createItemInstance(isElite ? 'helm_t4' : 'helm_t2'),
      armor: createItemInstance(isElite ? 'armor_t4' : 'armor_t2'),
      primary1: createItemInstance(wpnId, {
        weaponMods: isElite
          ? { optic: 'optic_holo', muzzle: 'muzzle_suppressor', foregrip: 'grip_angled', magazine: 'mag_ext45', tactical: 'tac_laser_green' }
          : { optic: 'optic_iron', muzzle: 'muzzle_none', foregrip: 'grip_none', magazine: 'mag_std', tactical: 'tac_none' },
        loadedAmmoTplId: ammoId,
      }),
      primary2: null,
      sidearm: createItemInstance('wpn_g18'),
      chestRig: createItemInstance('rig_tactical'),
      backpack: createItemInstance(isElite ? 'pack_tactical' : 'pack_day'),
    },
    rigItems,
    backpackItems: [],
    safeBoxItems: [],
  };
}

export function createDefaultProfile(): PlayerProfile {
  const stashW = 10;
  const stashH = 11;
  const stashItems: ItemInstance[] = [];
  const seedIds = [
    'wpn_vector',
    'wpn_asval',
    'helm_t4',
    'armor_t4',
    'key_admin_vault',
    'med_army_box',
    'med_surgical',
    'rep_armor_kit',
    'loot_gunpowder_green',
    'loot_toolset',
    'loot_saline',
    'loot_screws',
  ];
  for (const id of seedIds) {
    insertItemIntoGrid(stashW, stashH, stashItems, createItemInstance(id));
  }
  insertItemIntoGrid(stashW, stashH, stashItems, createItemInstance('ammo_556_m855a1', { stackCount: 60 }));
  insertItemIntoGrid(stashW, stashH, stashItems, createItemInstance('ammo_9x19_rip', { stackCount: 60 }));
  insertItemIntoGrid(stashW, stashH, stashItems, createItemInstance('ammo_9x39_sp6', { stackCount: 60 }));

  return {
    version: 1,
    callsign: 'GTI-DELTA-01',
    tekniqAlloy: 680000,
    level: 4,
    xp: 1200,
    selectedOperatorId: 'direwolf',
    freeGearTickets: 3,
    safeBoxWidth: 2,
    safeBoxHeight: 2,
    stashWidth: stashW,
    stashHeight: stashH,
    stashItems,
    loadout: createDefaultLoadout(),
    facilities: {
      medicalBay: 1,
      workshop: 1,
      stashExp: 1,
      commandCenter: 1,
    },
    completedMissions: [],
    missionStats: {
      raidsCompleted: 0,
      extractions: 0,
      kills: 0,
      bossKills: 0,
      operatorKills: 0,
      redItemsExtracted: 0,
    },
    discoveredRelics: [],
  };
}

export class StorageService {
  static loadProfile(): PlayerProfile {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const fresh = createDefaultProfile();
        this.saveProfile(fresh);
        return fresh;
      }
      const parsed = JSON.parse(raw) as PlayerProfile;
      if (!parsed || typeof parsed.tekniqAlloy !== 'number' || !parsed.loadout) {
        return createDefaultProfile();
      }
      // Clean unknown templates if schema changed
      parsed.stashItems = (parsed.stashItems || []).filter((it) => Boolean(ITEM_TEMPLATES[it.tplId]));
      return parsed;
    } catch {
      return createDefaultProfile();
    }
  }

  static saveProfile(profile: PlayerProfile): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // ignore quota error in private mode
    }
  }

  static resetProfile(): PlayerProfile {
    const fresh = createDefaultProfile();
    this.saveProfile(fresh);
    return fresh;
  }
}
