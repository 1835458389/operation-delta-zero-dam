import { EquipmentSlots, ItemInstance, LoadoutState, LootContainerState } from '../core/types';
import { ITEM_TEMPLATES } from '../data/itemsAndLoot';
import { renderItemSvg } from './ItemIconRenderer';
import { TacticalAudioEngine } from '../engine/ProceduralTexturesAndAudio';
import {
  calculateItemValue,
  calculateLoadoutValue,
  calculateLoadoutWeight,
  canPlaceItem,
  insertItemIntoGrid,
} from '../systems/GridInventory';

interface GridTransferCallbacks {
  onUseMedical: (item: ItemInstance, sourceArray: ItemInstance[]) => void;
  onInspectRelic: (tplId: string) => void;
  onRelicRevealed: (name: string, value: number) => void;
  onLoadAmmoFromRig: (ammoItem: ItemInstance) => void;
  onClose: () => void;
  onDropBackpackInWorld?: () => void;
}

export class LootAndInventoryOverlay {
  private open = false;
  private activeContainer: LootContainerState | null = null;
  private loadout!: LoadoutState;
  private safeBoxW = 2;
  private safeBoxH = 2;

  // Progressive scanning state
  private scanTimer = 0;
  private currentScanningUid: string | null = null;
  private scanRequiredSec = 0.5;

  // Drag state
  private dragged: {
    item: ItemInstance;
    fromSource: 'rig' | 'backpack' | 'safeBox' | 'container';
    fromArray: ItemInstance[];
    rotated: boolean;
  } | null = null;

  constructor(
    private root: HTMLElement,
    private audio: TacticalAudioEngine,
    private callbacks: GridTransferCallbacks
  ) {
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      if (e.code === 'KeyR' && this.dragged) {
        this.dragged.rotated = !this.dragged.rotated;
        this.render();
      }
    });
  }

  public isOpen(): boolean {
    return this.open;
  }

  public openOverlay(
    loadout: LoadoutState,
    safeBoxW: number,
    safeBoxH: number,
    container: LootContainerState | null
  ): void {
    this.loadout = loadout;
    this.safeBoxW = safeBoxW;
    this.safeBoxH = safeBoxH;
    this.activeContainer = container;
    this.open = true;
    this.currentScanningUid = null;
    this.scanTimer = 0;
    this.root.classList.remove('hidden');
    if (container && !container.openedOnce) {
      container.openedOnce = true;
      this.audio.playLootScanTick(3);
    }
    this.render();
  }

  public closeOverlay(silent = false): void {
    const wasOpen = this.open;
    this.open = false;
    this.dragged = null;
    this.activeContainer = null;
    this.root.classList.add('hidden');
    if (wasOpen && !silent) {
      this.callbacks.onClose();
    }
  }

  public update(dt: number): void {
    if (!this.open || !this.activeContainer) return;

    const nextUnsearched = this.activeContainer.items.find((it) => !it.searched);
    if (!nextUnsearched) {
      this.currentScanningUid = null;
      return;
    }

    if (this.currentScanningUid !== nextUnsearched.uid) {
      this.currentScanningUid = nextUnsearched.uid;
      this.scanTimer = 0;
      const tpl = ITEM_TEMPLATES[nextUnsearched.tplId];
      const tier = tpl?.tier ?? 1;
      this.scanRequiredSec = tier >= 6 ? 1.85 : tier === 5 ? 1.25 : tier === 4 ? 0.8 : 0.35;
      this.audio.playLootScanTick(tier);
      this.render();
    }

    this.scanTimer += dt;
    if (this.scanTimer >= this.scanRequiredSec) {
      nextUnsearched.searched = true;
      const tpl = ITEM_TEMPLATES[nextUnsearched.tplId];
      const tier = tpl?.tier ?? 1;
      this.audio.playLootReveal(tier);
      if (tier >= 6 && tpl) {
        this.callbacks.onRelicRevealed(tpl.name, calculateItemValue(nextUnsearched));
      }
      this.currentScanningUid = null;
      this.render();
    }
  }

  private getContainerDims(source: 'rig' | 'backpack' | 'safeBox' | 'container'): { w: number; h: number } {
    if (source === 'rig') {
      const tpl = this.loadout.equipment.chestRig ? ITEM_TEMPLATES[this.loadout.equipment.chestRig.tplId] : null;
      return { w: tpl?.gridWidth ?? 0, h: tpl?.gridHeight ?? 0 };
    }
    if (source === 'backpack') {
      const tpl = this.loadout.equipment.backpack ? ITEM_TEMPLATES[this.loadout.equipment.backpack.tplId] : null;
      return { w: tpl?.gridWidth ?? 0, h: tpl?.gridHeight ?? 0 };
    }
    if (source === 'safeBox') {
      return { w: this.safeBoxW, h: this.safeBoxH };
    }
    return { w: this.activeContainer?.width ?? 0, h: this.activeContainer?.height ?? 0 };
  }

  private fastTransfer(item: ItemInstance, fromSource: 'rig' | 'backpack' | 'safeBox' | 'container', fromArray: ItemInstance[]): void {
    if (!item.searched) return;
    const tpl = ITEM_TEMPLATES[item.tplId];
    if (!tpl) return;

    const tryInsert = (destSource: 'rig' | 'backpack' | 'safeBox', destArr: ItemInstance[]): boolean => {
      const { w, h } = this.getContainerDims(destSource);
      if (w <= 0 || h <= 0) return false;
      const clone: ItemInstance = { ...item };
      if (insertItemIntoGrid(w, h, destArr, clone)) {
        const idx = fromArray.findIndex((i) => i.uid === item.uid);
        if (idx >= 0) fromArray.splice(idx, 1);
        this.audio.playLootScanTick(tpl.tier);
        return true;
      }
      return false;
    };

    if (fromSource === 'container') {
      // High-tier treasures & keycards prioritize Safe Box automatically!
      if ((tpl.tier >= 5 || tpl.category === 'keycard' || tpl.category === 'dogtag') && tryInsert('safeBox', this.loadout.safeBoxItems)) {
        this.render();
        return;
      }
      if ((tpl.category === 'ammo' || tpl.category === 'medical') && tryInsert('rig', this.loadout.rigItems)) {
        this.render();
        return;
      }
      if (tryInsert('backpack', this.loadout.backpackItems)) {
        this.render();
        return;
      }
      if (tryInsert('rig', this.loadout.rigItems)) {
        this.render();
        return;
      }
      if (tryInsert('safeBox', this.loadout.safeBoxItems)) {
        this.render();
        return;
      }
    } else if (fromSource === 'backpack' || fromSource === 'rig') {
      if (tryInsert('safeBox', this.loadout.safeBoxItems)) {
        this.render();
        return;
      }
      if (fromSource === 'backpack' && tryInsert('rig', this.loadout.rigItems)) {
        this.render();
        return;
      }
      if (fromSource === 'rig' && tryInsert('backpack', this.loadout.backpackItems)) {
        this.render();
        return;
      }
    } else if (fromSource === 'safeBox') {
      if (tryInsert('backpack', this.loadout.backpackItems) || tryInsert('rig', this.loadout.rigItems)) {
        this.render();
      }
    }
  }

  public render(): void {
    const estValue = calculateLoadoutValue(this.loadout, true);
    const weightKg = calculateLoadoutWeight(this.loadout);

    const renderEquipCard = (slotKey: keyof EquipmentSlots, label: string) => {
      const it = this.loadout.equipment[slotKey];
      const tpl = it ? ITEM_TEMPLATES[it.tplId] : null;
      const durInfo = it && it.maxDurability ? `${Math.round(it.durability ?? 0)}/${it.maxDurability}` : '';
      const dropBtn =
        slotKey === 'backpack' && it
          ? `<button class="btn-tac btn-danger" id="btn-drop-pack" style="padding:2px 6px; font-size:10px;">丢弃背包(走涵洞)</button>`
          : '';
      return `
        <div class="tac-panel-solid" style="padding:8px 10px; display:flex; justify-content:space-between; align-items:center; gap:8px; border-left:3px solid ${tpl ? `var(--tier-${tpl.tier})` : 'var(--border-hairline)'};">
          <div style="display:flex; align-items:center; gap:8px;">
            ${tpl ? `<div class="item-thumb-box">${renderItemSvg(tpl.id, tpl.tier)}</div>` : ''}
            <div>
              <div style="font-size:10px; color:var(--text-muted);">${label}</div>
              <div style="font-size:12px; font-weight:600;">${tpl ? tpl.name : '空槽位'}</div>
              ${durInfo ? `<div class="mono-num" style="font-size:10px; color:var(--tac-accent);">耐久 ${durInfo}</div>` : ''}
            </div>
          </div>
          ${dropBtn}
        </div>
      `;
    };

    const renderGrid = (
      source: 'rig' | 'backpack' | 'safeBox' | 'container',
      title: string,
      items: ItemInstance[],
      gridW: number,
      gridH: number,
      accentBorder = false
    ) => {
      if (gridW <= 0 || gridH <= 0) {
        return `<div class="tac-panel-solid" style="padding:12px; color:var(--text-muted);">${title}：未装备</div>`;
      }
      const cellPx = 44;
      const itemsHtml = items
        .map((it) => {
          const tpl = ITEM_TEMPLATES[it.tplId];
          if (!tpl) return '';
          const w = it.rotated ? tpl.height : tpl.width;
          const h = it.rotated ? tpl.width : tpl.height;
          const isScanning = this.currentScanningUid === it.uid;
          const fogHtml = !it.searched
            ? `<div class="grid-item-fog ${isScanning ? `decoding-tier-${tpl.tier}` : ''}">
                 ${isScanning ? `<div class="scan-spinner"></div><span style="font-size:10px; color:#e2e8f0;">${tpl.tier >= 6 ? '识别绝密信号...' : tpl.tier === 5 ? '高价值解码...' : '搜索中'}</span>` : '<span style="font-size:10px; color:var(--text-muted);">未知物品</span>'}
               </div>`
            : '';

          const val = calculateItemValue(it);
          const countTag = it.stackCount > 1 ? `×${it.stackCount}` : it.durability !== undefined ? `${Math.round(it.durability)}` : '';
          return `
            <div class="grid-item tier-${tpl.tier}"
                 data-uid="${it.uid}" data-source="${source}"
                 draggable="${it.searched ? 'true' : 'false'}"
                 title="${tpl.name}&#10;${tpl.description}&#10;估值: ₮${val.toLocaleString()}&#10;[Ctrl+点击] 快捷移动 · [左键点击] 使用/3D检视"
                 style="left:${it.x * cellPx}px; top:${it.y * cellPx}px; width:${w * cellPx - 1}px; height:${h * cellPx - 1}px;">
              <div class="grid-item-art">${renderItemSvg(tpl.id, tpl.tier)}</div>
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:2px; position:relative; z-index:2;">
                <div class="grid-item-name" style="font-size:10px;">${tpl.shortName}</div>
                ${countTag ? `<span class="mono-num" style="font-size:9px; color:#cbd5e1; flex-shrink:0;">${countTag}</span>` : ''}
              </div>
              <div class="grid-item-meta" style="justify-content:flex-end;">
                <span style="color:var(--tier-${tpl.tier}); font-size:9px;">₮${val >= 10000 ? `${(val / 10000).toFixed(1)}w` : val}</span>
              </div>
              ${fogHtml}
            </div>
          `;
        })
        .join('');

      return `
        <div class="tac-panel-solid" style="padding:10px 12px; ${accentBorder ? 'border-color:rgba(245,158,11,0.48);' : ''}">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span class="tac-title" style="font-size:12px; color:${accentBorder ? 'var(--tac-amber)' : 'var(--text-primary)'};">${title} (${gridW}×${gridH})</span>
            ${accentBorder ? '<span style="font-size:10px; color:var(--tac-amber);">死亡绝不掉落</span>' : ''}
          </div>
          <div class="grid-board"
               data-drop-source="${source}"
               data-grid-w="${gridW}"
               data-grid-h="${gridH}"
               style="--cell-size:${cellPx}px; width:${gridW * cellPx}px; height:${gridH * cellPx}px;">
            ${itemsHtml}
          </div>
        </div>
      `;
    };

    const rigDims = this.getContainerDims('rig');
    const packDims = this.getContainerDims('backpack');

    this.root.innerHTML = `
      <div style="width:100%; height:100%; display:flex; flex-direction:column; padding:18px 24px; gap:14px;">
        <div class="tac-panel" style="padding:10px 18px; display:flex; justify-content:space-between; align-items:center;">
          <div style="display:flex; gap:24px; align-items:center;">
            <span class="tac-title" style="font-size:16px; color:var(--tac-accent);">战备与战利品检索</span>
            <span>预估带出收益：<strong class="mono-num" style="font-size:16px; color:var(--tac-amber);">₮ ${estValue.toLocaleString()}</strong></span>
            <span>负重：<strong class="mono-num">${weightKg} / 45.0 kg</strong></span>
          </div>
          <div style="display:flex; gap:12px; align-items:center;">
            <span style="font-size:11px; color:var(--text-secondary);">[Ctrl+左键] 秒塞背包/安全箱 · 拖拽按 [R] 旋转 · [右键] 使用/3D检视</span>
            <button class="btn-tac btn-primary" id="btn-loot-close">返回战斗 [Tab]</button>
          </div>
        </div>

        <div style="flex:1; display:grid; grid-template-columns: 280px 1fr ${this.activeContainer ? '380px' : '240px'}; gap:16px; overflow:hidden;">
          <div class="scroll-y" style="display:flex; flex-direction:column; gap:8px;">
            ${renderEquipCard('helmet', '战术头盔')}
            ${renderEquipCard('armor', '防弹插板甲')}
            ${renderEquipCard('primary1', '主武器 1')}
            ${renderEquipCard('sidearm', '随身副武器')}
            ${renderEquipCard('chestRig', '战术胸挂')}
            ${renderEquipCard('backpack', '战地背包')}
          </div>

          <div class="scroll-y" style="display:flex; flex-direction:column; gap:12px; align-items:flex-start;">
            ${renderGrid('safeBox', '绝密安全箱', this.loadout.safeBoxItems, this.safeBoxW, this.safeBoxH, true)}
            ${renderGrid('rig', '战术胸挂网格', this.loadout.rigItems, rigDims.w, rigDims.h)}
            ${renderGrid('backpack', '战地背包网格', this.loadout.backpackItems, packDims.w, packDims.h)}
          </div>

          <div class="scroll-y" style="display:flex; flex-direction:column; gap:12px;">
            ${
              this.activeContainer
                ? renderGrid('container', this.activeContainer.name, this.activeContainer.items, this.activeContainer.width, this.activeContainer.height)
                : `<div class="tac-panel-solid" style="padding:16px; color:var(--text-secondary); font-size:12px; line-height:1.7;">
                    <div class="tac-title" style="margin-bottom:6px; color:var(--tac-accent);">快捷操作说明</div>
                    <div>• 将高价值红金藏品放入<strong>安全箱</strong>，即使行动失败也能100%带出！</div>
                    <div>• 只有放在<strong>胸挂</strong>里的子弹和医疗品支持快捷键快速装填/治疗。</div>
                    <div>• 右键点击 6 级红色藏品可触发第一人称 3D 手持检视。</div>
                   </div>`
            }
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.root.querySelector('#btn-loot-close')?.addEventListener('click', () => this.closeOverlay());
    this.root.querySelector('#btn-drop-pack')?.addEventListener('click', () => {
      this.callbacks.onDropBackpackInWorld?.();
      this.render();
    });

    const getArray = (src: 'rig' | 'backpack' | 'safeBox' | 'container'): ItemInstance[] => {
      if (src === 'rig') return this.loadout.rigItems;
      if (src === 'backpack') return this.loadout.backpackItems;
      if (src === 'safeBox') return this.loadout.safeBoxItems;
      return this.activeContainer?.items ?? [];
    };

    this.root.querySelectorAll<HTMLElement>('.grid-item').forEach((el) => {
      const uid = el.dataset.uid!;
      const src = el.dataset.source as 'rig' | 'backpack' | 'safeBox' | 'container';
      const arr = getArray(src);
      const item = arr.find((i) => i.uid === uid);
      if (!item) return;

      el.addEventListener('click', (e) => {
        if (!item.searched) return;
        const tpl = ITEM_TEMPLATES[item.tplId];
        if (!tpl) return;
        if (e.ctrlKey || e.metaKey || src === 'container') {
          this.fastTransfer(item, src, arr);
        } else if (tpl.inspectModelType) {
          this.closeOverlay();
          this.callbacks.onInspectRelic(item.tplId);
        } else if (tpl.category === 'medical' || tpl.category === 'repair') {
          this.callbacks.onUseMedical(item, arr);
          this.render();
        }
      });

      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!item.searched) return;
        const tpl = ITEM_TEMPLATES[item.tplId];
        if (!tpl) return;
        if (tpl.inspectModelType) {
          this.closeOverlay();
          this.callbacks.onInspectRelic(item.tplId);
        } else if (tpl.category === 'medical' || tpl.category === 'repair') {
          this.callbacks.onUseMedical(item, arr);
          this.render();
        } else if (tpl.category === 'ammo') {
          this.callbacks.onLoadAmmoFromRig(item);
          this.render();
        } else {
          this.fastTransfer(item, src, arr);
        }
      });

      el.addEventListener('dragstart', (e) => {
        if (!item.searched) {
          e.preventDefault();
          return;
        }
        this.dragged = {
          item,
          fromSource: src,
          fromArray: arr,
          rotated: item.rotated,
        };
        e.dataTransfer?.setData('text/plain', uid);
      });
    });

    this.root.querySelectorAll<HTMLElement>('.grid-board').forEach((board) => {
      const destSrc = board.dataset.dropSource as 'rig' | 'backpack' | 'safeBox' | 'container';
      const gw = Number(board.dataset.gridW);
      const gh = Number(board.dataset.gridH);
      const destArr = getArray(destSrc);

      board.addEventListener('dragover', (e) => e.preventDefault());
      board.addEventListener('drop', (e) => {
        e.preventDefault();
        if (!this.dragged) return;
        const rect = board.getBoundingClientRect();
        const gx = Math.max(0, Math.floor((e.clientX - rect.left) / 44));
        const gy = Math.max(0, Math.floor((e.clientY - rect.top) / 44));
        const { item, fromArray, rotated } = this.dragged;

        if (canPlaceItem(gw, gh, destArr, item, gx, gy, rotated, item.uid)) {
          const idx = fromArray.findIndex((i) => i.uid === item.uid);
          if (idx >= 0) fromArray.splice(idx, 1);
          item.x = gx;
          item.y = gy;
          item.rotated = rotated;
          destArr.push(item);
          this.audio.playLootScanTick(ITEM_TEMPLATES[item.tplId]?.tier ?? 1);
        }
        this.dragged = null;
        this.render();
      });
    });
  }
}
