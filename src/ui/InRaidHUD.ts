import { BodyPartId, ExtractionPointDef, ItemInstance, OperatorId } from '../core/types';
import { ITEM_TEMPLATES } from '../data/itemsAndLoot';
import { OPERATORS } from '../data/operators';
import { AMMO_DEFS } from '../data/weaponsAndMods';
import { getMobilityAndAimModifiers, getTotalHp, HealthSystemState } from '../systems/BallisticsAndHealth';
import { ComputedWeaponStats } from '../systems/GunsmithAggregator';
import { renderSkillSvg } from './ItemIconRenderer';

export interface HUDUpdateSnapshot {
  mode: 'raid' | 'range';
  raidMode?: 'normal' | 'classified';
  operatorId: OperatorId;
  yawRad: number;
  playerPos: { x: number; y: number; z: number };
  raidTimeRemainingSec: number;
  health: HealthSystemState;
  helmet: ItemInstance | null;
  armor: ItemInstance | null;
  stamina: number;
  maxStamina: number;
  weaponStats: ComputedWeaponStats | null;
  loadedAmmoCount: number;
  loadedAmmoTplId: string;
  reserveAmmoCount: number;
  fireMode: 'auto' | 'semi';
  laserEnabled: boolean;
  adsAlpha: number;
  hipfireSpreadDeg: number;
  ultCooldown: number;
  tacCooldown: number;
  tacCharges: number;
  maxTacCharges: number;
  gadgetCooldown: number;
  gadgetCharges: number;
  maxGadgetCharges: number;
  interactPrompt: string | null;
  extractProgress: { name: string; remainingSec: number } | null;
  mandelDecodeProgress: { remainingSec: number } | null;
  actionProgress: { label: string; progress01: number } | null;
  extractions: ExtractionPointDef[];
  pois: { id: string; name: string; x: number; z: number; danger: string }[];
  rangeDummyTier?: number;
  pointerLocked: boolean;
  showFps?: boolean;
  graphicsLabel?: string;
}

export class InRaidHUD {
  private root: HTMLElement;
  private mapRoot: HTMLElement;
  private compassEl!: HTMLElement;
  private timerEl!: HTMLElement;
  private extractBannerEl!: HTMLElement;
  private bodyStatusEl!: HTMLElement;
  private weaponPanelEl!: HTMLElement;
  private crosshairEl!: HTMLElement;
  private hitmarkerEl!: HTMLElement;
  private promptEl!: HTMLElement;
  private actionBarEl!: HTMLElement;
  private feedEl!: HTMLElement;
  private damageVignetteEl!: HTMLElement;
  private lockBannerEl!: HTMLElement;
  private rangeControlsEl!: HTMLElement;
  private fpsBadgeEl!: HTMLElement;

  private hitmarkerTimer = 0;
  private vignetteTimer = 0;
  private relicBannerTimer = 0;
  private relicBannerEl: HTMLElement | null = null;
  private insertionOverlayEl: HTMLElement | null = null;
  private insertionTimerId: number | null = null;
  private mapOpen = false;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsDisplay = 60;

  private onRangeCycleArmor?: () => void;
  private onRangeResetDummies?: () => void;
  private onExitRange?: () => void;
  private onOpenLoot?: () => void;
  private onInteract?: () => void;
  private onOpenSettings?: () => void;

  constructor(
    rootEl: HTMLElement,
    mapEl: HTMLElement,
    callbacks?: {
      onRangeCycleArmor?: () => void;
      onRangeResetDummies?: () => void;
      onExitRange?: () => void;
      onOpenLoot?: () => void;
      onInteract?: () => void;
      onOpenSettings?: () => void;
    }
  ) {
    this.root = rootEl;
    this.mapRoot = mapEl;
    this.onRangeCycleArmor = callbacks?.onRangeCycleArmor;
    this.onRangeResetDummies = callbacks?.onRangeResetDummies;
    this.onExitRange = callbacks?.onExitRange;
    this.onOpenLoot = callbacks?.onOpenLoot;
    this.onInteract = callbacks?.onInteract;
    this.onOpenSettings = callbacks?.onOpenSettings;
    this.buildDOM();
  }

  private buildDOM(): void {
    this.root.innerHTML = `
      <div class="damage-vignette" id="hud-vignette"></div>
      <div class="hud-fps-badge tac-panel hidden" id="hud-fps-badge">60 FPS</div>
      <div class="hud-feed" id="hud-feed"></div>
      <div class="hud-compass tac-panel" id="hud-compass" style="pointer-events:auto;">
        <div class="compass-strip" id="compass-strip-slot"></div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:var(--text-secondary);">
          <span>最近撤离: <strong id="compass-nearest-ext" style="color:var(--tac-accent);">等待开启</strong></span>
          <span style="display:flex; gap:6px;">
            <button class="btn-tac" id="btn-hud-map" style="padding:2px 8px; font-size:10px;">[M] 战术地图</button>
            <button class="btn-tac" id="btn-hud-loot" style="padding:2px 8px; font-size:10px;">[Tab] 背包</button>
            <button class="btn-tac" id="btn-hud-settings" style="padding:2px 8px; font-size:10px;">[Esc] 设置</button>
          </span>
        </div>
      </div>
      <div class="hud-timer-box tac-panel" id="hud-timer"></div>
      <div class="hud-extract-banner hidden" id="hud-extract-banner"></div>
      <div class="hud-body-status tac-panel" id="hud-body"></div>
      <div class="hud-weapon-panel tac-panel" id="hud-weapon"></div>
      <div class="hud-crosshair" id="hud-crosshair">
        <svg width="46" height="46" viewBox="0 0 46 46">
          <line id="ch-top" x1="23" y1="6" x2="23" y2="15" stroke="#e2e8f0" stroke-width="1.6"/>
          <line id="ch-bot" x1="23" y1="31" x2="23" y2="40" stroke="#e2e8f0" stroke-width="1.6"/>
          <line id="ch-left" x1="6" y1="23" x2="15" y2="23" stroke="#e2e8f0" stroke-width="1.6"/>
          <line id="ch-right" x1="31" y1="23" x2="40" y2="23" stroke="#e2e8f0" stroke-width="1.6"/>
          <circle cx="23" cy="23" r="1.4" fill="#10e8a8"/>
        </svg>
      </div>
      <div class="hud-crosshair hidden" id="hud-hitmarker"></div>
      <div class="hud-prompt hidden" id="hud-prompt" style="pointer-events:auto; cursor:pointer;"></div>
      <div class="hud-prompt hidden" id="hud-action-bar" style="top: 66%; min-width: 240px; flex-direction: column; gap: 4px;"></div>
      <div id="hud-lock-hint" class="tac-panel hidden" style="position:absolute; top: 82px; left: 50%; transform: translateX(-50%); padding: 6px 14px; font-size: 12px; color: var(--tac-amber); pointer-events:auto; cursor:pointer;">
        点击空处锁定视角 · [V/G/X] 三技能 · [B] 快慢机 · [F] 交互/搜刮 · [M] 地图 · [Esc] 设置
      </div>
      <div id="hud-range-bar" class="tac-panel hidden" style="position:absolute; top: 18px; left: 18px; padding: 10px 14px; display:flex; gap:8px; align-items:center; pointer-events:auto;">
        <span class="tac-title" style="color:var(--tac-accent);">3D 战术靶场</span>
        <button class="btn-tac" id="btn-range-armor">切换假人护甲</button>
        <button class="btn-tac" id="btn-range-reset">重置靶标</button>
        <button class="btn-tac" id="btn-range-settings">设置</button>
        <button class="btn-tac btn-danger" id="btn-range-exit">返回整备大厅</button>
      </div>
    `;

    this.mapRoot.innerHTML = `
      <div style="width:100%; height:100%; display:flex; align-items:center; justify-content:center; padding:24px;">
        <div class="tac-panel" style="padding:20px; display:flex; gap:24px; max-width:960px;">
          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
              <span class="tac-title" style="font-size:16px; color:var(--tac-accent);">ZERO DAM 520M // 零号大坝战略态势图</span>
              <button class="btn-tac" id="btn-map-close" style="padding:4px 10px; font-size:11px;">关闭地图 [M / Esc]</button>
            </div>
            <div id="map-svg-slot"></div>
          </div>
          <div style="width:280px; display:flex; flex-direction:column; gap:10px;">
            <div class="tac-title" style="font-size:14px; border-bottom:1px solid var(--border-hairline); padding-bottom:6px;">撤离点实时状态</div>
            <div id="map-ext-list" style="display:flex; flex-direction:column; gap:8px;"></div>
            <div style="margin-top:auto; font-size:11px; color:var(--text-muted); line-height:1.6;">
              提示：行政东楼1F设有<strong>动力总闸</strong>，拉下后开启B1秘密电梯并召唤<strong>桥梁紧急空投</strong>，同时吸引附近敌对特战干员小队前来劝架！
            </div>
          </div>
        </div>
      </div>
    `;

    this.compassEl = this.root.querySelector('#hud-compass')!;
    this.timerEl = this.root.querySelector('#hud-timer')!;
    this.extractBannerEl = this.root.querySelector('#hud-extract-banner')!;
    this.bodyStatusEl = this.root.querySelector('#hud-body')!;
    this.weaponPanelEl = this.root.querySelector('#hud-weapon')!;
    this.crosshairEl = this.root.querySelector('#hud-crosshair')!;
    this.hitmarkerEl = this.root.querySelector('#hud-hitmarker')!;
    this.promptEl = this.root.querySelector('#hud-prompt')!;
    this.actionBarEl = this.root.querySelector('#hud-action-bar')!;
    this.feedEl = this.root.querySelector('#hud-feed')!;
    this.damageVignetteEl = this.root.querySelector('#hud-vignette')!;
    this.lockBannerEl = this.root.querySelector('#hud-lock-hint')!;
    this.rangeControlsEl = this.root.querySelector('#hud-range-bar')!;
    this.fpsBadgeEl = this.root.querySelector('#hud-fps-badge')!;

    // Stop pointerdown/mousedown bubbling on all interactive HUD overlays so clicks NEVER fire gun!
    for (const el of [this.compassEl, this.promptEl, this.rangeControlsEl, this.lockBannerEl, this.mapRoot]) {
      el.addEventListener('mousedown', (e) => e.stopPropagation());
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
    }

    const blurSelf = (e: Event) => {
      e.stopPropagation();
      (e.currentTarget as HTMLElement | null)?.blur?.();
    };

    this.root.querySelector('#btn-range-armor')?.addEventListener('click', (e) => {
      blurSelf(e);
      this.onRangeCycleArmor?.();
    });
    this.root.querySelector('#btn-range-reset')?.addEventListener('click', (e) => {
      blurSelf(e);
      this.onRangeResetDummies?.();
    });
    this.root.querySelector('#btn-range-settings')?.addEventListener('click', (e) => {
      blurSelf(e);
      this.onOpenSettings?.();
    });
    this.root.querySelector('#btn-range-exit')?.addEventListener('click', (e) => {
      blurSelf(e);
      this.onExitRange?.();
    });
    this.promptEl.addEventListener('click', (e) => {
      blurSelf(e);
      this.onInteract?.();
    });
    this.root.querySelector('#btn-hud-map')?.addEventListener('click', (e) => {
      blurSelf(e);
      this.toggleMap();
    });
    this.root.querySelector('#btn-hud-loot')?.addEventListener('click', (e) => {
      blurSelf(e);
      this.onOpenLoot?.();
    });
    this.root.querySelector('#btn-hud-settings')?.addEventListener('click', (e) => {
      blurSelf(e);
      this.onOpenSettings?.();
    });
    this.mapRoot.querySelector('#btn-map-close')?.addEventListener('click', (e) => {
      blurSelf(e);
      this.setMapOpen(false);
    });
  }

  public show(): void {
    this.root.classList.remove('hidden');
  }

  public hide(): void {
    this.root.classList.add('hidden');
    this.setMapOpen(false);
    this.dismissInsertionOverlay();
  }

  public isMapOpen(): boolean {
    return this.mapOpen;
  }

  public toggleMap(): boolean {
    this.setMapOpen(!this.mapOpen);
    return this.mapOpen;
  }

  public setMapOpen(open: boolean): void {
    this.mapOpen = open;
    if (open) {
      if (document.pointerLockElement) document.exitPointerLock();
      this.mapRoot.classList.remove('hidden');
    } else {
      this.mapRoot.classList.add('hidden');
    }
  }

  public dismissInsertionOverlay(): void {
    if (this.insertionTimerId !== null) {
      window.clearTimeout(this.insertionTimerId);
      this.insertionTimerId = null;
    }
    if (this.insertionOverlayEl) {
      this.insertionOverlayEl.remove();
      this.insertionOverlayEl = null;
    }
  }

  public showInsertionOverlay(mode: 'normal' | 'classified'): void {
    this.dismissInsertionOverlay();
    const ov = document.createElement('div');
    ov.id = 'insertion-overlay';
    ov.className = 'insertion-overlay';
    ov.innerHTML = `
      <div class="mono-num" style="font-size:12px; letter-spacing:0.28em; color:var(--tac-accent);">G.T.I. UH-60 HELICOPTER INSERTION // ALT 18M -> TOUCHDOWN</div>
      <div class="tac-title" style="font-size:34px; color:#fff;">零号大坝 · ${mode === 'classified' ? '<span style="color:var(--tac-crimson);">机密行动</span>' : '常规行动'}</div>
      <div style="font-size:12px; color:var(--text-secondary);">着陆坐标：南区游客接待中心 (0, 174) · 搜刮高危区并前往撤离点</div>
      <div class="mono-num" style="font-size:10px; color:var(--text-muted); margin-top:6px;">[点击画面可立即跳过过场]</div>
    `;
    ov.addEventListener('click', () => this.dismissInsertionOverlay());
    document.body.appendChild(ov);
    this.insertionOverlayEl = ov;
    this.insertionTimerId = window.setTimeout(() => this.dismissInsertionOverlay(), 2250);
  }

  public pushFeed(message: string, level: 'info' | 'alert' | 'gold' = 'info'): void {
    const el = document.createElement('div');
    el.className = `feed-toast ${level === 'alert' ? 'alert' : level === 'gold' ? 'gold' : ''}`;
    el.textContent = message;
    this.feedEl.prepend(el);
    while (this.feedEl.children.length > 5) {
      this.feedEl.lastElementChild?.remove();
    }
    setTimeout(() => el.remove(), 5200);
  }

  public showHitmarker(kind: 'flesh' | 'armor_block' | 'headshot' | 'kill'): void {
    this.hitmarkerTimer = 0.22;
    this.hitmarkerEl.classList.remove('hidden');
    if (kind === 'armor_block') {
      this.hitmarkerEl.innerHTML = `
        <svg width="34" height="34" viewBox="0 0 24 24">
          <path d="M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3z" fill="rgba(245,158,11,0.35)" stroke="#f59e0b" stroke-width="2"/>
        </svg>
      `;
    } else {
      const col = kind === 'headshot' || kind === 'kill' ? '#ef4444' : '#ffffff';
      this.hitmarkerEl.innerHTML = `
        <svg width="28" height="28" viewBox="0 0 28 28">
          <line x1="4" y1="4" x2="10" y2="10" stroke="${col}" stroke-width="2.2"/>
          <line x1="24" y1="4" x2="18" y2="10" stroke="${col}" stroke-width="2.2"/>
          <line x1="4" y1="24" x2="10" y2="18" stroke="${col}" stroke-width="2.2"/>
          <line x1="24" y1="24" x2="18" y2="18" stroke="${col}" stroke-width="2.2"/>
        </svg>
      `;
    }
  }

  public triggerDamageFlash(): void {
    this.vignetteTimer = 0.35;
  }

  public showRelicBanner(name: string, value: number): void {
    if (this.relicBannerEl) this.relicBannerEl.remove();
    const banner = document.createElement('div');
    banner.className = 'relic-reveal-banner';
    banner.innerHTML = `
      <div style="font-size:11px; letter-spacing:0.22em; color:#fca5a5; margin-bottom:4px;">CLASSIFIED TIER-6 CRIMSON RELIC</div>
      <div class="tac-title" style="font-size:22px; color:#fff;">出大红！${name}</div>
      <div class="mono-num" style="font-size:15px; color:#fcd34d; margin-top:4px;">预估价值 ₮ ${value.toLocaleString()} · 建议立即锁入安全箱</div>
    `;
    document.body.appendChild(banner);
    this.relicBannerEl = banner;
    this.relicBannerTimer = 4.2;
  }

  public update(dt: number, snap: HUDUpdateSnapshot): void {
    // Accurate wall-clock FPS counter
    if (snap.showFps) {
      this.fpsBadgeEl.classList.remove('hidden');
      const nowPerf = performance.now();
      if (this.fpsAccum === 0) this.fpsAccum = nowPerf;
      this.fpsFrames += 1;
      const elapsedMs = nowPerf - this.fpsAccum;
      if (elapsedMs >= 400) {
        this.fpsDisplay = Math.round((this.fpsFrames * 1000) / elapsedMs);
        this.fpsAccum = nowPerf;
        this.fpsFrames = 0;
        this.fpsBadgeEl.textContent = `${this.fpsDisplay} FPS · ${snap.graphicsLabel ?? 'HIGH'}`;
      }
    } else {
      this.fpsBadgeEl.classList.add('hidden');
    }

    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.hitmarkerEl.classList.add('hidden');
    }
    if (this.vignetteTimer > 0) {
      this.vignetteTimer = Math.max(0, this.vignetteTimer - dt);
      const alpha = (this.vignetteTimer / 0.35) * 0.65;
      this.damageVignetteEl.style.boxShadow = `inset 0 0 110px rgba(239, 68, 68, ${alpha.toFixed(2)})`;
    }
    if (this.relicBannerTimer > 0) {
      this.relicBannerTimer -= dt;
      if (this.relicBannerTimer <= 0 && this.relicBannerEl) {
        this.relicBannerEl.remove();
        this.relicBannerEl = null;
      }
    }

    if (snap.mode === 'range') {
      this.rangeControlsEl.classList.remove('hidden');
      this.compassEl.classList.add('hidden');
      this.timerEl.innerHTML = `
        <div class="tac-title" style="font-size:12px; color:var(--tac-accent);">特勤处 3D 实弹靶场</div>
        <div class="mono-num" style="font-size:12px; color:var(--text-secondary);">假人护甲等级: ${snap.rangeDummyTier ? `${snap.rangeDummyTier}级` : '无甲'}</div>
      `;
    } else {
      this.rangeControlsEl.classList.add('hidden');
      this.compassEl.classList.remove('hidden');
      const mins = Math.floor(snap.raidTimeRemainingSec / 60);
      const secs = Math.floor(snap.raidTimeRemainingSec % 60);
      this.timerEl.innerHTML = `
        <div style="font-size:10px; color:var(--text-secondary); letter-spacing:0.1em;">零号大坝 · ${snap.raidMode === 'classified' ? '<span style="color:var(--tac-crimson);">机密行动</span>' : '常规行动'}</div>
        <div class="mono-num" style="font-size:20px; font-weight:700; color:${snap.raidTimeRemainingSec < 180 ? 'var(--tac-crimson)' : 'var(--text-primary)'};">
          ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}
        </div>
      `;
    }

    if (!snap.pointerLocked && !this.mapOpen) this.lockBannerEl.classList.remove('hidden');
    else this.lockBannerEl.classList.add('hidden');

    if (snap.mode === 'raid') {
      const deg = ((Math.round((-snap.yawRad * 180) / Math.PI) % 360) + 360) % 360;
      const cardinals = [
        { deg: 0, label: 'N 北' },
        { deg: 90, label: 'E 东' },
        { deg: 180, label: 'S 南' },
        { deg: 270, label: 'W 西' },
      ];
      let nearestExt = '';
      let minD = 9999;
      for (const ex of snap.extractions) {
        if (!ex.active) continue;
        const d = Math.hypot(ex.position.x - snap.playerPos.x, ex.position.z - snap.playerPos.z);
        if (d < minD) {
          minD = d;
          nearestExt = `${ex.name.split(' ')[0]} ${Math.round(d)}m`;
        }
      }
      const marksHtml = cardinals
        .map((c) => {
          const diff = ((c.deg - deg + 540) % 360) - 180;
          if (Math.abs(diff) > 75) return '';
          const pct = 50 + (diff / 75) * 48;
          return `<span style="position:absolute; left:${pct}%; transform:translateX(-50%); color:var(--tac-accent); font-weight:700;">${c.label}</span>`;
        })
        .join('');
      const stripSlot = this.compassEl.querySelector('#compass-strip-slot');
      if (stripSlot) {
        stripSlot.innerHTML = `${marksHtml}<span style="position:absolute; left:50%; transform:translateX(-50%); top:9px; color:#fff;">▼ ${String(deg).padStart(3, '0')}°</span>`;
      }
      const extLabel = this.compassEl.querySelector('#compass-nearest-ext');
      if (extLabel) extLabel.textContent = nearestExt || '等待开启';
    }

    if (snap.extractProgress) {
      this.extractBannerEl.classList.remove('hidden');
      this.extractBannerEl.textContent = `正在撤离 [${snap.extractProgress.name}] · ${snap.extractProgress.remainingSec.toFixed(1)}s`;
    } else if (snap.mandelDecodeProgress) {
      this.extractBannerEl.classList.remove('hidden');
      this.extractBannerEl.textContent = `曼德尔砖破译中（全图广播警示）· ${snap.mandelDecodeProgress.remainingSec.toFixed(1)}s`;
    } else {
      this.extractBannerEl.classList.add('hidden');
    }

    const totalHp = getTotalHp(snap.health);
    const mods = getMobilityAndAimModifiers(snap.health);
    const partColor = (id: BodyPartId) => {
      const p = snap.health.parts[id];
      if (p.blacked || p.hp <= 0) return '#333842';
      const r = p.hp / p.maxHp;
      if (r > 0.72) return '#10e8a8';
      if (r > 0.36) return '#f59e0b';
      return '#ef4444';
    };

    const helmTpl = snap.helmet ? ITEM_TEMPLATES[snap.helmet.tplId] : null;
    const armTpl = snap.armor ? ITEM_TEMPLATES[snap.armor.tplId] : null;
    const helmPct = snap.helmet && snap.helmet.maxDurability ? Math.round(((snap.helmet.durability ?? 0) / snap.helmet.maxDurability) * 100) : 0;
    const armPct = snap.armor && snap.armor.maxDurability ? Math.round(((snap.armor.durability ?? 0) / snap.armor.maxDurability) * 100) : 0;

    this.bodyStatusEl.innerHTML = `
      <svg width="56" height="86" viewBox="0 0 60 92" style="flex-shrink:0;">
        <circle cx="30" cy="11" r="8" fill="${partColor('head')}" stroke="#0b0e12" stroke-width="1.5"/>
        <rect x="20" y="21" width="20" height="22" rx="2" fill="${partColor('thorax')}" stroke="#0b0e12" stroke-width="1.5"/>
        <rect x="21" y="44" width="18" height="14" rx="2" fill="${partColor('stomach')}" stroke="#0b0e12" stroke-width="1.5"/>
        <rect x="10" y="22" width="8" height="28" rx="2" fill="${partColor('leftArm')}" stroke="#0b0e12" stroke-width="1.5"/>
        <rect x="42" y="22" width="8" height="28" rx="2" fill="${partColor('rightArm')}" stroke="#0b0e12" stroke-width="1.5"/>
        <rect x="20" y="59" width="8" height="30" rx="2" fill="${partColor('leftLeg')}" stroke="#0b0e12" stroke-width="1.5"/>
        <rect x="32" y="59" width="8" height="30" rx="2" fill="${partColor('rightLeg')}" stroke="#0b0e12" stroke-width="1.5"/>
      </svg>
      <div style="flex:1; display:flex; flex-direction:column; gap:5px;">
        <div style="display:flex; justify-content:space-between; align-items:baseline;">
          <span class="mono-num" style="font-size:18px; font-weight:700; color:${totalHp.current < 160 ? 'var(--tac-crimson)' : 'var(--text-primary)'};">${totalHp.current}</span>
          <span class="mono-num" style="font-size:11px; color:var(--text-secondary);">/ ${totalHp.max} HP</span>
        </div>
        <div style="display:flex; gap:4px; flex-wrap:wrap; min-height:16px;">
          ${mods.hasBleed ? '<span class="role-tag" style="background:rgba(239,68,68,0.3); color:#fca5a5;">流血</span>' : ''}
          ${mods.hasBlackedLeg ? '<span class="role-tag" style="background:rgba(239,68,68,0.28); color:#fecaca;">黑腿</span>' : ''}
          ${mods.hasBlackedArm ? '<span class="role-tag" style="background:rgba(245,158,11,0.28); color:#fde68a;">黑手</span>' : ''}
          ${mods.hasPainkiller ? '<span class="role-tag" style="background:rgba(16,232,168,0.24); color:#6ee7b7;">镇痛</span>' : ''}
          ${snap.health.exoskeletonRemainingSec > 0 ? `<span class="role-tag" style="background:rgba(239,68,68,0.3); color:#fda4af;">外骨骼 ${snap.health.exoskeletonRemainingSec.toFixed(0)}s</span>` : ''}
        </div>
        <div style="font-size:11px; color:var(--text-secondary);">
          <div style="display:flex; justify-content:space-between;"><span>头盔 ${helmTpl ? `${helmTpl.armorClass}级` : '无'}</span><span class="mono-num">${snap.helmet ? `${Math.round(snap.helmet.durability ?? 0)}/${snap.helmet.maxDurability}` : '-'}</span></div>
          <div class="stat-bar-track" style="height:4px; margin:2px 0 4px;"><div class="stat-bar-fill" style="width:${helmPct}%; background:#38bdf8;"></div></div>
          <div style="display:flex; justify-content:space-between;"><span>护甲 ${armTpl ? `${armTpl.armorClass}级` : '无'}</span><span class="mono-num">${snap.armor ? `${Math.round(snap.armor.durability ?? 0)}/${snap.armor.maxDurability}` : '-'}</span></div>
          <div class="stat-bar-track" style="height:4px; margin:2px 0 4px;"><div class="stat-bar-fill" style="width:${armPct}%; background:#10e8a8;"></div></div>
          <div style="display:flex; justify-content:space-between;"><span>体力</span><span class="mono-num">${Math.round(snap.stamina)}%</span></div>
          <div class="stat-bar-track" style="height:4px;"><div class="stat-bar-fill" style="width:${(snap.stamina / snap.maxStamina) * 100}%; background:#e2e8f0;"></div></div>
        </div>
      </div>
    `;

    const op = OPERATORS[snap.operatorId];
    const ammoDef = AMMO_DEFS[snap.loadedAmmoTplId];
    const wpnName = snap.weaponStats ? snap.weaponStats.weaponDef.name : '未装备武器';
    const magCap = snap.weaponStats?.magCapacity ?? 0;

    this.weaponPanelEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <div>
          <div class="tac-title" style="font-size:13px;">${wpnName}</div>
          <div style="font-size:11px; color:var(--text-secondary);">
            ${ammoDef ? `${ammoDef.shortName} · <span style="color:var(--tac-amber);">穿甲${ammoDef.penetrationLevel}级</span>` : ''}
          </div>
        </div>
        <div style="text-align:right;">
          <span class="mono-num" style="font-size:24px; font-weight:700; color:${snap.loadedAmmoCount === 0 ? 'var(--tac-crimson)' : 'var(--text-primary)'};">${snap.loadedAmmoCount}</span>
          <span class="mono-num" style="font-size:12px; color:var(--text-muted);">/${magCap} (${snap.reserveAmmoCount})</span>
        </div>
      </div>
      <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--text-secondary); border-top:1px solid var(--border-subtle); padding-top:5px;">
        <span>[B] <strong style="color:var(--tac-accent);">${snap.fireMode === 'auto' ? '全自动' : '单发'}</strong></span>
        <span>[T] 镭指 <strong style="color:${snap.laserEnabled ? '#22c55e' : 'var(--text-muted)'};">${snap.laserEnabled ? 'ON' : 'OFF'}</strong></span>
        <span>[1/2/3] 切枪 · [R] 换弹</span>
      </div>
      <div class="hud-skill-grid">
        <div class="hud-skill-card" title="[V] ${op.ultimateSkill.name}">
          ${renderSkillSvg(snap.operatorId, 'ult')}
          <div style="min-width:0; flex:1;">
            <div style="font-size:10px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span class="keycap" style="height:14px; min-width:14px; font-size:9px; padding:0 3px;">V</span> ${op.ultimateSkill.name}</div>
            <div class="mono-num" style="font-size:10px; color:${snap.ultCooldown <= 0 ? 'var(--tac-accent)' : 'var(--tac-amber)'};">${snap.ultCooldown <= 0 ? '就绪' : `${Math.ceil(snap.ultCooldown)}s`}</div>
          </div>
        </div>
        <div class="hud-skill-card" title="[G] ${op.tacticalGear.name}">
          ${renderSkillSvg(snap.operatorId, 'tac')}
          <div style="min-width:0; flex:1;">
            <div style="font-size:10px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span class="keycap" style="height:14px; min-width:14px; font-size:9px; padding:0 3px;">G</span> ${op.tacticalGear.name}</div>
            <div class="mono-num" style="font-size:10px; color:${snap.tacCharges > 0 ? 'var(--tac-accent)' : 'var(--text-muted)'};">${snap.tacCharges}/${snap.maxTacCharges}</div>
          </div>
        </div>
        <div class="hud-skill-card" title="[X] ${op.classGadget.name}">
          ${renderSkillSvg(snap.operatorId, 'gadget')}
          <div style="min-width:0; flex:1;">
            <div style="font-size:10px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span class="keycap" style="height:14px; min-width:14px; font-size:9px; padding:0 3px;">X</span> ${op.classGadget.name}</div>
            <div class="mono-num" style="font-size:10px; color:${snap.gadgetCharges > 0 ? 'var(--tac-accent)' : 'var(--text-muted)'};">${snap.gadgetCharges}/${snap.maxGadgetCharges}</div>
          </div>
        </div>
      </div>
      <div style="display:flex; justify-content:space-between; font-size:10px; color:var(--text-secondary);">
        <span>[4] 止血</span><span>[5] 急救</span><span>[6] 手术</span><span>[7] 止痛</span><span>[8] 修甲</span>
      </div>
    `;

    if (snap.adsAlpha > 0.65) {
      this.crosshairEl.style.opacity = '0';
    } else {
      this.crosshairEl.style.opacity = String(1 - snap.adsAlpha);
      const spreadPx = Math.min(18, Math.max(3, snap.hipfireSpreadDeg * 2.4));
      this.crosshairEl.querySelector('#ch-top')?.setAttribute('y1', String(19 - spreadPx - 6));
      this.crosshairEl.querySelector('#ch-top')?.setAttribute('y2', String(19 - spreadPx));
      this.crosshairEl.querySelector('#ch-bot')?.setAttribute('y1', String(27 + spreadPx));
      this.crosshairEl.querySelector('#ch-bot')?.setAttribute('y2', String(27 + spreadPx + 6));
      this.crosshairEl.querySelector('#ch-left')?.setAttribute('x1', String(19 - spreadPx - 6));
      this.crosshairEl.querySelector('#ch-left')?.setAttribute('x2', String(19 - spreadPx));
      this.crosshairEl.querySelector('#ch-right')?.setAttribute('x1', String(27 + spreadPx));
      this.crosshairEl.querySelector('#ch-right')?.setAttribute('x2', String(27 + spreadPx + 6));
    }

    if (snap.interactPrompt) {
      this.promptEl.classList.remove('hidden');
      this.promptEl.innerHTML = `<span class="keycap">F</span> <span>${snap.interactPrompt}</span>`;
    } else {
      this.promptEl.classList.add('hidden');
    }

    if (snap.actionProgress) {
      this.actionBarEl.classList.remove('hidden');
      this.actionBarEl.innerHTML = `
        <div style="display:flex; justify-content:space-between; width:100%; font-size:12px;">
          <span>${snap.actionProgress.label}</span>
          <span class="mono-num">${Math.round(snap.actionProgress.progress01 * 100)}%</span>
        </div>
        <div class="stat-bar-track" style="width:100%; height:5px;"><div class="stat-bar-fill" style="width:${snap.actionProgress.progress01 * 100}%;"></div></div>
      `;
    } else {
      this.actionBarEl.classList.add('hidden');
    }

    if (this.mapOpen) {
      this.renderTacticalMap(snap);
    }
  }

  private renderTacticalMap(snap: HUDUpdateSnapshot): void {
    const toSvg = (wx: number, wz: number) => ({
      sx: ((wx + 260) / 520) * 560,
      sy: ((wz + 260) / 520) * 560,
    });
    const p = toSvg(snap.playerPos.x, snap.playerPos.z);
    const arrowAngleDeg = Math.round((-snap.yawRad * 180) / Math.PI);

    const extDots = snap.extractions
      .map((ex) => {
        const pt = toSvg(ex.position.x, ex.position.z);
        const col = ex.active ? '#10e8a8' : '#f59e0b';
        const alignRight = pt.sx > 360;
        const textX = alignRight ? pt.sx - 12 : pt.sx + 12;
        const anchor = alignRight ? 'end' : 'start';
        return `
          <g>
            <circle cx="${pt.sx}" cy="${pt.sy}" r="8" fill="${col}" fill-opacity="0.25" stroke="${col}" stroke-width="2"/>
            <text x="${textX}" y="${pt.sy + 4}" text-anchor="${anchor}" fill="${col}" font-size="11" font-weight="700">${ex.name.split(' ')[0]} ${ex.active ? '[已开启]' : '[需拉闸]'}</text>
          </g>
        `;
      })
      .join('');

    const poiTags = snap.pois
      .map((poi) => {
        const pt = toSvg(poi.x, poi.z);
        return `
          <g>
            <text x="${pt.sx}" y="${pt.sy}" text-anchor="middle" fill="#e2e8f0" font-size="11" font-weight="700">${poi.name}</text>
            <text x="${pt.sx}" y="${pt.sy + 13}" text-anchor="middle" fill="#94a3b8" font-size="9">${poi.danger}</text>
          </g>
        `;
      })
      .join('');

    const svgSlot = this.mapRoot.querySelector('#map-svg-slot');
    if (svgSlot) {
      svgSlot.innerHTML = `
        <svg width="560" height="560" viewBox="0 0 560 560" style="background:#0d131a; border:1px solid var(--border-hairline);">
          <!-- Dam Wall -->
          <rect x="0" y="26" width="560" height="22" fill="#29323d" />
          <text x="280" y="41" text-anchor="middle" fill="#94a3b8" font-size="10">零号大坝主体屏障 & 坝顶龙门吊 (NORTH DAM WALL)</text>
          <!-- River Canal -->
          <rect x="0" y="${toSvg(0, -18).sy}" width="560" height="${toSvg(0, 24).sy - toSvg(0, -18).sy}" fill="rgba(22,105,122,0.38)" />
          <!-- Paved Highway -->
          <rect x="${toSvg(-7, 0).sx}" y="110" width="15" height="390" fill="rgba(148,163,184,0.22)" />
          <!-- Admin Twin Complex + Skybridge -->
          <rect x="${toSvg(-58, -146).sx}" y="${toSvg(-58, -146).sy}" width="44" height="80" fill="rgba(239,68,68,0.18)" stroke="#ef4444" stroke-width="1.4"/>
          <rect x="${toSvg(18, -146).sx}" y="${toSvg(18, -146).sy}" width="44" height="80" fill="rgba(239,68,68,0.18)" stroke="#ef4444" stroke-width="1.4"/>
          <rect x="${toSvg(-18, -116).sx}" y="${toSvg(-18, -116).sy}" width="38" height="14" fill="rgba(56,189,248,0.28)" stroke="#38bdf8"/>
          <!-- Cement Plant -->
          <rect x="${toSvg(-195, 32).sx}" y="${toSvg(-195, 32).sy}" width="108" height="118" fill="rgba(245,158,11,0.13)" stroke="#d97706"/>
          <!-- Substation -->
          <rect x="${toSvg(95, 32).sx}" y="${toSvg(95, 32).sy}" width="118" height="118" fill="rgba(20,184,166,0.13)" stroke="#14b8a6"/>
          <!-- Visitor Center -->
          <rect x="${toSvg(-26, 156).sx}" y="${toSvg(-26, 156).sy}" width="56" height="28" fill="rgba(16,232,168,0.15)" stroke="#10e8a8"/>
          ${poiTags}
          ${extDots}
          <g transform="translate(${p.sx}, ${p.sy}) rotate(${arrowAngleDeg})">
            <polygon points="0,-11 7,7 0,3 -7,7" fill="#10e8a8" stroke="#ffffff" stroke-width="1.5"/>
          </g>
        </svg>
      `;
    }

    const extList = this.mapRoot.querySelector('#map-ext-list');
    if (extList) {
      extList.innerHTML = snap.extractions
        .map(
          (ex) => `
        <div style="padding:8px 10px; background:rgba(0,0,0,0.3); border-left:3px solid ${ex.active ? 'var(--tac-accent)' : 'var(--tac-amber)'};">
          <div style="font-weight:700; font-size:12px;">${ex.name}</div>
          <div style="font-size:11px; color:var(--text-secondary); margin-top:2px;">${ex.conditionLabel}</div>
          <div class="mono-num" style="font-size:11px; color:${ex.active ? 'var(--tac-accent)' : 'var(--tac-amber)'}; margin-top:3px;">
            ${ex.active ? '● 状态：已就绪可撤离' : '○ 状态：尚未满足开启条件'}
          </div>
        </div>`
        )
        .join('');
    }
  }
}
