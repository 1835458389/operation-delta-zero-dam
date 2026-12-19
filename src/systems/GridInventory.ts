import { ItemInstance, LoadoutState } from '../core/types';
import { ITEM_TEMPLATES } from '../data/itemsAndLoot';
import { computeWeaponStats } from './GunsmithAggregator';

let uidSeq = 1;
export function generateItemUid(prefix = 'itm'): string {
  uidSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidSeq}_${Math.random().toString(36).slice(2, 6)}`;
}

export function getItemDims(item: ItemInstance): { w: number; h: number } {
  const tpl = ITEM_TEMPLATES[item.tplId];
  if (!tpl) return { w: 1, h: 1 };
  return item.rotated ? { w: tpl.height, h: tpl.width } : { w: tpl.width, h: tpl.height };
}

export function buildOccupancyMatrix(
  gridW: number,
  gridH: number,
  items: ItemInstance[],
  ignoreUid?: string
): boolean[][] {
  const mat: boolean[][] = Array.from({ length: gridH }, () => Array(gridW).fill(false));
  for (const item of items) {
    if (ignoreUid && item.uid === ignoreUid) continue;
    const { w, h } = getItemDims(item);
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const gx = item.x + dx;
        const gy = item.y + dy;
        if (gx >= 0 && gx < gridW && gy >= 0 && gy < gridH) {
          mat[gy][gx] = true;
        }
      }
    }
  }
  return mat;
}

export function canPlaceItem(
  gridW: number,
  gridH: number,
  items: ItemInstance[],
  item: ItemInstance,
  targetX: number,
  targetY: number,
  rotated: boolean,
  ignoreUid?: string
): boolean {
  const tpl = ITEM_TEMPLATES[item.tplId];
  if (!tpl) return false;
  const w = rotated ? tpl.height : tpl.width;
  const h = rotated ? tpl.width : tpl.height;
  if (targetX < 0 || targetY < 0 || targetX + w > gridW || targetY + h > gridH) {
    return false;
  }
  const mat = buildOccupancyMatrix(gridW, gridH, items, ignoreUid ?? item.uid);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (mat[targetY + dy][targetX + dx]) return false;
    }
  }
  return true;
}

export function findFirstFit(
  gridW: number,
  gridH: number,
  items: ItemInstance[],
  tplId: string,
  preferRotated = false
): { x: number; y: number; rotated: boolean } | null {
  const tpl = ITEM_TEMPLATES[tplId];
  if (!tpl) return null;
  const rotations = tpl.width === tpl.height ? [false] : preferRotated ? [true, false] : [false, true];
  const mat = buildOccupancyMatrix(gridW, gridH, items);

  for (const rot of rotations) {
    const w = rot ? tpl.height : tpl.width;
    const h = rot ? tpl.width : tpl.height;
    for (let y = 0; y <= gridH - h; y++) {
      for (let x = 0; x <= gridW - w; x++) {
        let ok = true;
        for (let dy = 0; dy < h && ok; dy++) {
          for (let dx = 0; dx < w; dx++) {
            if (mat[y + dy][x + dx]) {
              ok = false;
              break;
            }
          }
        }
        if (ok) return { x, y, rotated: rot };
      }
    }
  }
  return null;
}

export function insertItemIntoGrid(
  gridW: number,
  gridH: number,
  items: ItemInstance[],
  newItem: ItemInstance
): boolean {
  const tpl = ITEM_TEMPLATES[newItem.tplId];
  if (!tpl) return false;

  // Stackable merge first (e.g., ammo / tourniquet)
  if (tpl.maxStack > 1 && newItem.stackCount > 0) {
    for (const existing of items) {
      if (existing.tplId === newItem.tplId && existing.stackCount < tpl.maxStack) {
        const space = tpl.maxStack - existing.stackCount;
        const add = Math.min(space, newItem.stackCount);
        existing.stackCount += add;
        newItem.stackCount -= add;
        if (newItem.stackCount <= 0) return true;
      }
    }
  }

  const slot = findFirstFit(gridW, gridH, items, newItem.tplId, newItem.rotated);
  if (!slot) return false;
  newItem.x = slot.x;
  newItem.y = slot.y;
  newItem.rotated = slot.rotated;
  items.push(newItem);
  return true;
}

export function sortGridItems(gridW: number, gridH: number, items: ItemInstance[]): ItemInstance[] {
  const sorted = [...items].sort((a, b) => {
    const ta = ITEM_TEMPLATES[a.tplId];
    const tb = ITEM_TEMPLATES[b.tplId];
    if (!ta || !tb) return 0;
    const areaDiff = tb.width * tb.height - ta.width * ta.height;
    if (areaDiff !== 0) return areaDiff;
    return tb.tier - ta.tier;
  });

  // Merge stackables first
  const merged: ItemInstance[] = [];
  for (const it of sorted) {
    const tpl = ITEM_TEMPLATES[it.tplId];
    if (tpl && tpl.maxStack > 1) {
      let rem = it.stackCount;
      for (const ex of merged) {
        if (ex.tplId === it.tplId && ex.stackCount < tpl.maxStack) {
          const add = Math.min(tpl.maxStack - ex.stackCount, rem);
          ex.stackCount += add;
          rem -= add;
          if (rem <= 0) break;
        }
      }
      if (rem > 0) merged.push({ ...it, stackCount: rem });
    } else {
      merged.push({ ...it });
    }
  }

  const placed: ItemInstance[] = [];
  for (const it of merged) {
    const slot = findFirstFit(gridW, gridH, placed, it.tplId, false);
    if (slot) {
      it.x = slot.x;
      it.y = slot.y;
      it.rotated = slot.rotated;
      placed.push(it);
    } else {
      // fallback keep original list if packing failed
      return items;
    }
  }
  return placed;
}

export function calculateItemValue(item: ItemInstance): number {
  const tpl = ITEM_TEMPLATES[item.tplId];
  if (!tpl) return 0;
  if (tpl.category === 'weapon' && tpl.weaponId) {
    return computeWeaponStats(tpl.weaponId, item.weaponMods).totalValue;
  }
  if ((tpl.category === 'helmet' || tpl.category === 'armor') && item.maxDurability) {
    const durRatio = Math.max(0.2, (item.durability ?? item.maxDurability) / item.maxDurability);
    return Math.round(tpl.baseValue * durRatio);
  }
  if (tpl.category === 'dogtag' && item.dogtagInfo) {
    return Math.round(tpl.baseValue + item.dogtagInfo.level * 12000);
  }
  return tpl.baseValue * Math.max(1, item.stackCount);
}

export function calculateLoadoutValue(loadout: LoadoutState, includeSafeBox = true): number {
  let sum = 0;
  const eq = loadout.equipment;
  const eqList = [eq.helmet, eq.armor, eq.primary1, eq.primary2, eq.sidearm, eq.chestRig, eq.backpack];
  for (const it of eqList) {
    if (it) sum += calculateItemValue(it);
  }
  for (const it of loadout.rigItems) sum += calculateItemValue(it);
  for (const it of loadout.backpackItems) sum += calculateItemValue(it);
  if (includeSafeBox) {
    for (const it of loadout.safeBoxItems) sum += calculateItemValue(it);
  }
  return sum;
}

export function calculateLoadoutWeight(loadout: LoadoutState): number {
  let kg = 0;
  const addItem = (it: ItemInstance | null) => {
    if (!it) return;
    const tpl = ITEM_TEMPLATES[it.tplId];
    if (!tpl) return;
    if (tpl.category === 'weapon' && tpl.weaponId) {
      kg += computeWeaponStats(tpl.weaponId, it.weaponMods).totalWeightKg;
    } else {
      kg += tpl.weightKg * Math.max(1, it.stackCount);
    }
  };
  const eq = loadout.equipment;
  [eq.helmet, eq.armor, eq.primary1, eq.primary2, eq.sidearm, eq.chestRig, eq.backpack].forEach(addItem);
  loadout.rigItems.forEach(addItem);
  loadout.backpackItems.forEach(addItem);
  loadout.safeBoxItems.forEach(addItem);
  return Number(kg.toFixed(1));
}

export function createItemInstance(tplId: string, overrides?: Partial<ItemInstance>): ItemInstance {
  const tpl = ITEM_TEMPLATES[tplId];
  const item: ItemInstance = {
    uid: generateItemUid(tplId.slice(0, 4)),
    tplId,
    x: 0,
    y: 0,
    rotated: false,
    stackCount: tpl?.category === 'ammo' ? Math.min(30, tpl.maxStack) : 1,
    searched: true,
    ...overrides,
  };
  if (tpl?.maxDurability && item.durability === undefined) {
    item.durability = tpl.maxDurability;
    item.maxDurability = tpl.maxDurability;
  }
  if (tpl?.category === 'weapon' && tpl.weaponId) {
    const stats = computeWeaponStats(tpl.weaponId, item.weaponMods);
    if (!item.loadedAmmoTplId) item.loadedAmmoTplId = stats.weaponDef.defaultAmmoTplId;
    if (item.loadedAmmoCount === undefined) item.loadedAmmoCount = stats.magCapacity;
  }
  return item;
}
