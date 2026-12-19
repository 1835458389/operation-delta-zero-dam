import * as THREE from 'three';
import {
  EquipmentSlots,
  ItemInstance,
  ModSlotType,
  OperatorId,
  PlayerProfile,
  RaidSummary,
} from '../core/types';
import { createTicketLoadout } from '../core/StorageService';
import { ALL_LOOT_TEMPLATES, ITEM_TEMPLATES } from '../data/itemsAndLoot';
import { CRAFT_RECIPES, FACILITIES, MISSIONS } from '../data/missionsAndFacilities';
import { OPERATOR_LIST, OPERATORS } from '../data/operators';
import { AMMO_DEFS, WEAPON_MODS, WEAPONS } from '../data/weaponsAndMods';
import {
  buildArticulatedCharacter,
  CharacterRig,
  triggerCharacterFlourish,
  updateCharacterRig,
} from '../engine/ArticulatedCharacterBuilder';
import { ProceduralTextureFactory } from '../engine/ProceduralTexturesAndAudio';
import { disposeObjectTree } from '../engine/SceneDisposal';
import { buildModularWeaponMesh, buildRelicInspectModel } from '../engine/WeaponViewmodelRig';
import {
  calculateItemValue,
  calculateLoadoutValue,
  createItemInstance,
  insertItemIntoGrid,
  sortGridItems,
} from '../systems/GridInventory';
import { computeWeaponStats } from '../systems/GunsmithAggregator';
import { renderItemSvg, renderModSvg, renderSkillSvg } from './ItemIconRenderer';

export type HubTabId = 'lobby' | 'stash' | 'gunsmith' | 'market' | 'facilities';

interface HubCallbacks {
  onProfileChanged: () => void;
  onDeployRaid: (mode: 'normal' | 'classified') => void;
  onEnterRange: () => void;
  onResetSave: () => void;
  onOpenSettings?: () => void;
  onOpenTutorial?: () => void;
}

export class OutOfRaidHub {
  private activeTab: HubTabId = 'lobby';
  private raidMode: 'normal' | 'classified' = 'normal';
  private marketFilter: 'all' | 'weapon' | 'armor' | 'ammo' | 'medical' | 'keycard' = 'all';
  private gunsmithTarget: 'primary1' | 'sidearm' = 'primary1';
  private gunsmithSlot: ModSlotType = 'optic';

  // Dedicated 3D Black Site Hangar Scene
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 80);
  private camLookTarget = new THREE.Vector3(0, 1.0, 0);
  private readonly _desiredCamPos = new THREE.Vector3();
  private readonly _desiredCamLook = new THREE.Vector3();
  private stageGroup = new THREE.Group();
  private lobbyRig: CharacterRig | null = null;
  private gunsmithPedestal!: THREE.Mesh;
  private stageOrbitYaw = 0;
  private stageAnimTime = 0;
  private userOrbitOffset = 0;
  private stageOrbitPitch = 0.06;
  private isDraggingStage = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private inspectedRelicType: 'heart_of_africa' | 'mandel_brick' | 'gold_tank' | 'quantum_core' | 'radar' | null = null;

  constructor(
    private root: HTMLElement,
    private modalRoot: HTMLElement,
    private profile: PlayerProfile,
    private texFactory: ProceduralTextureFactory,
    private callbacks: HubCallbacks
  ) {
    this.setup3DStage();
  }

  public setEnvironmentMap(envMap: THREE.Texture | null): void {
    this.scene.environment = envMap;
  }

  private setup3DStage(): void {
    this.scene.background = new THREE.Color(0x1b2633);
    this.scene.fog = new THREE.FogExp2(0x1b2633, 0.018);

    this.scene.add(new THREE.AmbientLight(0xd8e5f2, 1.15));
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x262d36, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff1dc, 1.85);
    key.position.set(2.8, 5.2, 4.5);
    this.scene.add(key);

    const tealRim = new THREE.DirectionalLight(0x10e8a8, 1.1);
    tealRim.position.set(-3.5, 2.2, -3.2);
    this.scene.add(tealRim);

    const topBackRim = new THREE.DirectionalLight(0x93c5fd, 2.35);
    topBackRim.position.set(-1.2, 4.2, -2.8);
    this.scene.add(topBackRim);

    const hallLight = new THREE.PointLight(0xdbeafe, 3.4, 24);
    hallLight.position.set(0, 5.4, -6.5);
    this.scene.add(hallLight);

    const gunFrontFill = new THREE.PointLight(0xffffff, 3.6, 10);
    gunFrontFill.position.set(0.6, 1.25, 2.5);
    this.scene.add(gunFrontFill);

    // Hangar Architectural Floor & Platform
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.texFactory.getTileFloorTexture(14, 14),
      color: 0x3b444f,
      roughness: 0.45,
      metalness: 0.35,
    });
    const hangarFloor = new THREE.Mesh(new THREE.BoxGeometry(28, 0.2, 28), floorMat);
    hangarFloor.position.y = -0.22;
    this.scene.add(hangarFloor);

    const stageDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(1.85, 2.05, 0.18, 40),
      new THREE.MeshStandardMaterial({ color: 0x1e252e, roughness: 0.35, metalness: 0.72 })
    );
    stageDeck.position.y = -0.09;
    this.scene.add(stageDeck);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.48, 1.54, 48),
      new THREE.MeshBasicMaterial({ color: 0x10e8a8, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.01;
    this.scene.add(ring);

    // Hangar Structural Pillars, Ceiling Arches & Vertical Light Bars
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x33404f, roughness: 0.55, metalness: 0.22 });
    const lightBarMat = new THREE.MeshBasicMaterial({ color: 0x10e8a8 });
    const amberBarMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

    for (const pz of [-4.5, -9.5, -14.5]) {
      for (const px of [-6.5, 6.5]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.65, 6.5, 0.75), pillarMat);
        col.position.set(px, 3.0, pz);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 4.4, 0.1), px < 0 ? lightBarMat : amberBarMat);
        strip.position.set(px + (px < 0 ? 0.34 : -0.34), 2.8, pz);
        this.scene.add(col, strip);
      }
      const arch = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.45, 0.55), pillarMat);
      arch.position.set(0, 6.2, pz);
      const ceilStrip = new THREE.Mesh(
        new THREE.BoxGeometry(8.6, 0.12, 0.22),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      );
      ceilStrip.position.set(0, 5.92, pz);
      this.scene.add(arch, ceilStrip);
    }

    // Back Hangar Wall, Supply Crates & Tactical APC Silhouette
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(26, 7.5, 0.6), pillarMat);
    backWall.position.set(0, 3.5, -17);
    this.scene.add(backWall);

    const crateMat = new THREE.MeshStandardMaterial({ color: 0x35473e, roughness: 0.65 });
    for (const [cx, cz] of [[-4.2, -5.8], [-3.1, -6.4], [4.5, -6.2]]) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.85, 0.9), crateMat);
      crate.position.set(cx, 0.32, cz);
      this.scene.add(crate);
    }

    // Gunsmith Workbench Pedestal (shown subtly below floating weapon in Gunsmith mode)
    this.gunsmithPedestal = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.12, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x2a333d, roughness: 0.3, metalness: 0.8 })
    );
    this.gunsmithPedestal.position.set(0, -0.22, 0);
    this.gunsmithPedestal.visible = false;
    this.scene.add(this.gunsmithPedestal);

    this.scene.add(this.stageGroup);
    this.camera.position.set(0, 1.34, 3.65);

    window.addEventListener('pointerdown', (e) => {
      if (this.root.classList.contains('hidden')) return;
      if ((e.target as HTMLElement).closest('button, input, .interactive, .tac-panel, .tac-panel-solid, .hub-topbar')) return;
      this.isDraggingStage = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.isDraggingStage) return;
      this.userOrbitOffset += (e.clientX - this.lastDragX) * 0.009;
      this.stageOrbitPitch = Math.max(-0.45, Math.min(0.55, this.stageOrbitPitch + (e.clientY - this.lastDragY) * 0.006));
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    });
    window.addEventListener('pointerup', () => {
      this.isDraggingStage = false;
    });
  }

  public setProfile(profile: PlayerProfile): void {
    this.profile = profile;
  }

  public show(tab?: HubTabId): void {
    if (tab) this.activeTab = tab;
    this.root.classList.remove('hidden');
    this.rebuild3DStage();
    this.render();
  }

  public hide(): void {
    this.root.classList.add('hidden');
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public update3D(dt: number): void {
    this.stageAnimTime += dt;
    if (this.activeTab === 'gunsmith' || this.inspectedRelicType) {
      this.stageOrbitYaw = this.userOrbitOffset + Math.sin(this.stageAnimTime * 0.45) * 0.26;
    } else {
      this.stageOrbitYaw = -0.26 + this.userOrbitOffset + Math.sin(this.stageAnimTime * 0.55) * 0.08;
    }
    this.stageGroup.rotation.y = this.stageOrbitYaw;
    this.stageGroup.rotation.x = this.activeTab === 'gunsmith' ? this.stageOrbitPitch : 0;

    if (this.lobbyRig && this.activeTab !== 'gunsmith' && !this.inspectedRelicType) {
      updateCharacterRig(this.lobbyRig, { movingSpeed: 0, isAiming: false, isCrouching: false, isDead: false, isShowcase: true }, dt);
    }

    // Smooth camera & focus transition between Hangar Hero and Gunsmith Workbench!
    if (this.activeTab === 'gunsmith') {
      this._desiredCamPos.set(0, 0.22, 1.38);
      this._desiredCamLook.set(0, 0.04, 0);
    } else if (this.inspectedRelicType) {
      this._desiredCamPos.set(0, 0.28, 1.15);
      this._desiredCamLook.set(0, 0.04, 0);
    } else {
      this._desiredCamPos.set(0, 1.32, 3.6);
      this._desiredCamLook.set(0, 0.98, 0);
    }

    const k = Math.min(1, dt * 6.8);
    this.camera.position.lerp(this._desiredCamPos, k);
    this.camLookTarget.lerp(this._desiredCamLook, k);
    this.camera.lookAt(this.camLookTarget);
  }

  public rebuild3DStage(): void {
    while (this.stageGroup.children.length > 0) {
      const child = this.stageGroup.children[0];
      this.stageGroup.remove(child);
      disposeObjectTree(child);
    }
    this.lobbyRig = null;
    this.gunsmithPedestal.visible = this.activeTab === 'gunsmith';

    if (this.inspectedRelicType) {
      const relic = buildRelicInspectModel(this.inspectedRelicType);
      relic.scale.setScalar(2.15);
      relic.position.y = 0.06;
      this.stageGroup.add(relic);
      return;
    }

    if (this.activeTab === 'gunsmith') {
      const wpnItem =
        this.gunsmithTarget === 'sidearm'
          ? this.profile.loadout.equipment.sidearm
          : this.profile.loadout.equipment.primary1;
      if (wpnItem) {
        const wDef = ITEM_TEMPLATES[wpnItem.tplId];
        const built = buildModularWeaponMesh(wDef?.weaponId || 'm4a1', wpnItem.weaponMods, this.texFactory, false);
        built.group.scale.setScalar(1.02);
        built.group.rotation.y = Math.PI / 2;
        built.group.position.set(0, 0.04, 0);
        this.stageGroup.add(built.group);
      }
      return;
    }

    // Sculpted Articulated Operator Showcase facing +Z toward Camera!
    const primary = this.profile.loadout.equipment.primary1;
    const primaryTpl = primary ? ITEM_TEMPLATES[primary.tplId] : null;
    const rig = buildArticulatedCharacter(
      { kind: 'operator', operatorId: this.profile.selectedOperatorId },
      {
        weaponId: primaryTpl?.weaponId || 'm4a1',
        weaponMods: primary?.weaponMods,
        texFactory: this.texFactory,
      }
    );
    rig.root.rotation.y = Math.PI; // Forward (-Z) rotated to face Camera (+Z)!
    triggerCharacterFlourish(rig);
    this.lobbyRig = rig;
    this.stageGroup.add(rig.root);
  }

  public showRaidSummaryModal(summary: RaidSummary): void {
    const title = summary.extracted ? 'ACTION COMPLETED // 撤离成功' : 'KIA // 行动迷失 (安全箱物资已保留)';
    const accent = summary.extracted ? 'var(--tac-accent)' : 'var(--tac-crimson)';
    const totalSaved = summary.extracted ? summary.extractedValue : summary.keptSafeBoxValue;

    const lootTags = summary.extractedItems
      .slice(0, 12)
      .map((it) => {
        const tpl = ITEM_TEMPLATES[it.tplId];
        return `<span class="role-tag" style="color:var(--tier-${tpl?.tier ?? 1}); border:1px solid var(--tier-${tpl?.tier ?? 1});">${tpl?.shortName ?? it.tplId}</span>`;
      })
      .join('');

    this.modalRoot.innerHTML = `
      <div style="position:fixed; inset:0; background:rgba(6,8,11,0.88); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; pointer-events:auto;">
        <div class="tac-panel" style="width:580px; padding:24px; border-top:3px solid ${accent};">
          <div class="tac-title" style="font-size:20px; color:${accent};">${title}</div>
          <div style="font-size:12px; color:var(--text-secondary); margin-top:4px;">${summary.reason}</div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin:18px 0;">
            <div class="tac-panel-solid" style="padding:12px;">
              <div style="font-size:11px; color:var(--text-muted);">本局成功带出总估值</div>
              <div class="mono-num" style="font-size:22px; font-weight:700; color:var(--tac-amber); margin-top:4px;">₮ ${totalSaved.toLocaleString()}</div>
            </div>
            <div class="tac-panel-solid" style="padding:12px;">
              <div style="font-size:11px; color:var(--text-muted);">战斗与淘汰统计</div>
              <div class="mono-num" style="font-size:14px; margin-top:6px;">击杀 ${summary.kills} · 敌方干员 ${summary.operatorKills} · 首领 ${summary.bossKills}</div>
            </div>
          </div>

          <div style="font-size:11px; color:var(--text-secondary); margin-bottom:6px;">带回特勤处物资清单：</div>
          <div style="display:flex; flex-wrap:wrap; gap:6px; min-height:32px; padding:10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-subtle); margin-bottom:18px;">
            ${lootTags || '<span style="color:var(--text-muted);">无带出物品</span>'}
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="mono-num" style="color:var(--tac-accent);">获得战功经验 +${summary.xpGained} XP · 耗时 ${Math.floor(summary.durationSec)}s</span>
            <button class="btn-tac btn-primary" id="btn-summary-ok">返回特勤整备基地</button>
          </div>
        </div>
      </div>
    `;
    this.modalRoot.querySelector('#btn-summary-ok')?.addEventListener('click', () => {
      this.modalRoot.innerHTML = '';
    });
  }

  public render(): void {
    const loadoutVal = calculateLoadoutValue(this.profile.loadout, false);
    const op = OPERATORS[this.profile.selectedOperatorId];

    const navTabs: { id: HubTabId; label: string }[] = [
      { id: 'lobby', label: '行动整备' },
      { id: 'stash', label: '仓库配装 & 收藏' },
      { id: 'gunsmith', label: '3D 深度改枪台' },
      { id: 'market', label: '交易行 & 任务' },
      { id: 'facilities', label: '特勤处基建' },
    ];

    let bodyHtml = '';
    if (this.activeTab === 'lobby') bodyHtml = this.renderLobby(op, loadoutVal);
    else if (this.activeTab === 'stash') bodyHtml = this.renderStash();
    else if (this.activeTab === 'gunsmith') bodyHtml = this.renderGunsmith();
    else if (this.activeTab === 'market') bodyHtml = this.renderMarketAndMissions();
    else bodyHtml = this.renderFacilities();

    this.root.innerHTML = `
      <div class="hub-shell">
        <header class="hub-topbar">
          <div class="brand-mark">
            <div class="brand-emblem"></div>
            <div>
              <div class="tac-title" style="font-size:15px; color:var(--text-primary);">DELTA // 零号战区 3.0</div>
              <div style="font-size:10px; color:var(--text-secondary);">GTI BLACK SITE · LV.${this.profile.level} ${this.profile.callsign}</div>
            </div>
          </div>

          <nav class="hub-nav">
            ${navTabs
              .map(
                (t) => `<button class="hub-nav-btn ${this.activeTab === t.id ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`
              )
              .join('')}
          </nav>

          <div class="hub-wallet">
            <div class="currency-pill">
              <span class="currency-symbol">₮</span>
              <span class="mono-num" style="font-size:14px; font-weight:700;">${this.profile.tekniqAlloy.toLocaleString()}</span>
            </div>
            <div class="currency-pill" title="免费制式装备券">
              <span style="color:var(--tac-amber); font-size:11px;">制式券</span>
              <span class="mono-num" style="font-weight:700;">${this.profile.freeGearTickets}</span>
            </div>
            <button class="btn-tac" id="btn-hub-guide" title="新手引导与按键指南" style="padding:5px 9px; font-size:11px;">指南</button>
            <button class="btn-tac" id="btn-hub-settings" title="画质 / 灵敏度 / 音效设置" style="padding:5px 9px; font-size:11px;">设置</button>
            <button class="btn-tac" id="btn-reset-save" title="重置存档" style="padding:5px 9px; font-size:11px;">重置</button>
          </div>
        </header>

        <main class="hub-body">
          ${bodyHtml}
        </main>
      </div>
    `;

    this.bindHubEvents();
  }

  private renderLobby(op: typeof OPERATORS['direwolf'], loadoutVal: number): string {
    const canClassified = loadoutVal >= 180000;
    const primary = this.profile.loadout.equipment.primary1;
    const pStats = primary ? computeWeaponStats(ITEM_TEMPLATES[primary.tplId]?.weaponId || 'm4a1', primary.weaponMods) : null;

    return `
      <div class="lobby-left">
        <div class="tac-panel" style="padding:10px 12px;">
          <div class="tac-title" style="font-size:12px; color:var(--tac-accent); margin-bottom:6px;">特战干员选择 (OPERATORS)</div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${OPERATOR_LIST.map(
              (o) => `
              <div class="operator-card ${o.id === op.id ? 'selected' : ''}" data-op="${o.id}" style="padding:7px 10px;">
                <div>
                  <div style="font-weight:700; font-size:13px;">${o.codename} <span style="font-size:11px; color:var(--text-secondary);">${o.englishName}</span></div>
                  <div style="font-size:10px; color:var(--text-muted);">${o.ultimateSkill.name} · ${o.tacticalGear.name} · ${o.classGadget.name}</div>
                </div>
                <span class="role-tag">${o.roleLabel.split('/')[0]}</span>
              </div>`
            ).join('')}
          </div>
        </div>

        <div class="tac-panel" style="padding:10px 12px; font-size:11px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
            <strong style="font-size:14px; color:var(--tac-accent);">${op.codename} · 三技能战术档案</strong>
            <span class="role-tag">${op.roleLabel}</span>
          </div>
          <div style="margin-bottom:6px; color:var(--text-secondary);">${op.description}</div>
          <div style="display:flex; gap:8px; align-items:center; padding:6px; background:rgba(0,0,0,0.28); border-left:2px solid var(--tac-accent); margin-bottom:5px;">
            ${renderSkillSvg(op.id, 'ult')}
            <div>
              <strong>[V] 终极技能 · ${op.ultimateSkill.name}</strong>
              <div style="font-size:10px; color:var(--text-secondary);">${op.ultimateSkill.description}</div>
            </div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; padding:6px; background:rgba(0,0,0,0.28); border-left:2px solid var(--tac-amber); margin-bottom:5px;">
            ${renderSkillSvg(op.id, 'tac')}
            <div>
              <strong>[G] 战术道具 · ${op.tacticalGear.name}</strong>
              <div style="font-size:10px; color:var(--text-secondary);">${op.tacticalGear.description}</div>
            </div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; padding:6px; background:rgba(0,0,0,0.28); border-left:2px solid #38bdf8; margin-bottom:5px;">
            ${renderSkillSvg(op.id, 'gadget')}
            <div>
              <strong>[X] 兵种装置 · ${op.classGadget.name}</strong>
              <div style="font-size:10px; color:var(--text-secondary);">${op.classGadget.description}</div>
            </div>
          </div>
          <div style="font-size:10px; color:var(--text-muted);">被动：${op.passiveTrait.name} — ${op.passiveTrait.description}</div>
        </div>
      </div>

      <div class="lobby-center-stage">
        <div style="font-size:11px; color:var(--text-muted); margin-bottom:8px;">拖拽机库空白处可 360° 旋转检视干员与配装</div>
      </div>

      <div class="lobby-right">
        <div class="tac-panel" style="padding:10px 12px;">
          <div class="tac-title" style="font-size:12px; color:var(--tac-accent); margin-bottom:6px;">战区与行动分级 (520M ZERO DAM)</div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            <div class="operator-card ${this.raidMode === 'normal' ? 'selected' : ''}" data-raid-mode="normal" style="padding:8px 10px;">
              <div>
                <div style="font-weight:700;">零号大坝 · 常规行动</div>
                <div style="font-size:11px; color:var(--text-secondary);">游客中心/大桥/行政双子楼/水泥厂/变电站全开放</div>
              </div>
              <span class="role-tag" style="color:var(--tac-accent);">1.0x 爆率</span>
            </div>
            <div class="operator-card ${this.raidMode === 'classified' ? 'selected' : ''}" data-raid-mode="classified" style="padding:8px 10px;">
              <div>
                <div style="font-weight:700; color:var(--tac-crimson);">零号大坝 · 机密行动</div>
                <div style="font-size:11px; color:var(--text-secondary);">需战备 ≥ ₮180,000 · 5级重甲干员劝架 · 极高大红爆率</div>
              </div>
              <span class="role-tag" style="color:var(--tac-crimson);">2.4x 爆率</span>
            </div>
          </div>
        </div>

        <div class="tac-panel" style="padding:10px 12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span class="tac-title" style="font-size:12px;">当前携带战备估值</span>
            <span class="mono-num" style="font-size:15px; font-weight:700; color:${canClassified ? 'var(--tac-accent)' : 'var(--tac-amber)'};">₮ ${loadoutVal.toLocaleString()}</span>
          </div>
          <div style="font-size:11px; color:var(--text-secondary); line-height:1.5;">
            <div>主武器：${pStats ? `${pStats.weaponDef.name} (${pStats.activeMods.optic?.shortName})` : '未携带'}</div>
            <div>头盔/护甲：${this.profile.loadout.equipment.helmet ? ITEM_TEMPLATES[this.profile.loadout.equipment.helmet.tplId].shortName : '无'} / ${this.profile.loadout.equipment.armor ? ITEM_TEMPLATES[this.profile.loadout.equipment.armor.tplId].shortName : '无'}</div>
            <div>安全箱：${this.profile.safeBoxWidth}×${this.profile.safeBoxHeight} (死亡保底带出)</div>
          </div>
          <div style="display:flex; gap:8px; margin-top:8px;">
            <button class="btn-tac" id="btn-ticket-std" style="flex:1; padding:5px 8px; font-size:11px;" ${this.profile.freeGearTickets <= 0 ? 'disabled' : ''}>领标准制式券</button>
            <button class="btn-tac btn-amber" id="btn-ticket-elite" style="flex:1; padding:5px 8px; font-size:11px;" ${this.profile.freeGearTickets <= 0 ? 'disabled' : ''}>领精锐4甲券</button>
          </div>
        </div>

        <div class="tac-panel deploy-cta-bar" style="flex-direction:column; align-items:stretch; padding:10px 12px; gap:8px;">
          <button class="btn-tac" id="btn-enter-range" style="padding:6px 12px;">进入 3D 战术靶场试枪</button>
          <button class="btn-tac btn-primary" id="btn-deploy-raid" style="height:42px; font-size:15px;"
            ${this.raidMode === 'classified' && !canClassified ? 'disabled' : ''}>
            ${this.raidMode === 'classified' && !canClassified ? '机密行动需战备 ≥ ₮180,000' : '部署入局 // DEPLOY ZERO DAM'}
          </button>
        </div>
      </div>
    `;
  }

  private renderStash(): string {
    const eq = this.profile.loadout.equipment;
    const eqList: { key: keyof EquipmentSlots; label: string }[] = [
      { key: 'helmet', label: '头盔' },
      { key: 'armor', label: '防弹甲' },
      { key: 'primary1', label: '主武器1' },
      { key: 'sidearm', label: '副武器' },
      { key: 'chestRig', label: '胸挂' },
      { key: 'backpack', label: '背包' },
    ];

    const relics = ['relic_heart_of_africa', 'relic_mandel_brick', 'relic_gold_tank', 'relic_quantum_core', 'relic_portable_radar'];

    return `
      <div class="two-col-hub">
        <div class="tac-panel scroll-y" style="padding:14px; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="tac-title" style="color:var(--tac-accent);">当前出击配装</span>
            <button class="btn-tac" id="btn-quick-repair" style="padding:4px 8px; font-size:11px;">一键修甲补弹</button>
          </div>
          ${eqList
            .map((e) => {
              const it = eq[e.key];
              const tpl = it ? ITEM_TEMPLATES[it.tplId] : null;
              return `
              <div class="tac-panel-solid" style="padding:8px 10px; display:flex; justify-content:space-between; align-items:center; gap:8px; border-left:3px solid ${tpl ? `var(--tier-${tpl.tier})` : 'var(--border-hairline)'};">
                <div style="display:flex; align-items:center; gap:8px;">
                  ${tpl ? `<div class="item-thumb-box">${renderItemSvg(tpl.id, tpl.tier)}</div>` : ''}
                  <div>
                    <div style="font-size:10px; color:var(--text-muted);">${e.label}</div>
                    <div style="font-weight:600;">${tpl ? tpl.name : '空'}</div>
                  </div>
                </div>
                ${it ? `<span class="mono-num" style="font-size:11px; color:var(--tac-amber);">₮${calculateItemValue(it).toLocaleString()}</span>` : ''}
              </div>`;
            })
            .join('')}

          <div class="tac-title" style="font-size:12px; margin-top:6px;">安全箱 (${this.profile.safeBoxWidth}×${this.profile.safeBoxHeight}) · 胸挂 · 背包携带物品</div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            ${[...this.profile.loadout.safeBoxItems, ...this.profile.loadout.rigItems, ...this.profile.loadout.backpackItems]
              .map((it) => {
                const tpl = ITEM_TEMPLATES[it.tplId];
                return `<button class="btn-tac" data-unload-uid="${it.uid}" title="点击退回仓库" style="padding:4px 8px; font-size:11px; border-left:3px solid var(--tier-${tpl?.tier ?? 1});">
                  ${tpl?.shortName ?? it.tplId}${it.stackCount > 1 ? ` ×${it.stackCount}` : ''} ↩
                </button>`;
              })
              .join('')}
          </div>
        </div>

        <div class="tac-panel scroll-y" style="padding:14px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <span class="tac-title" style="color:var(--tac-accent);">特勤网格仓库 (${this.profile.stashWidth}×${this.profile.stashHeight}) · 左键穿戴 / 右键出售</span>
            <button class="btn-tac" id="btn-sort-stash" style="padding:4px 10px; font-size:11px;">自动整理</button>
          </div>
          <div class="grid-board" style="--cell-size:42px; width:${this.profile.stashWidth * 42}px; height:${this.profile.stashHeight * 42}px;">
            ${this.profile.stashItems
              .map((it) => {
                const tpl = ITEM_TEMPLATES[it.tplId];
                if (!tpl) return '';
                const w = it.rotated ? tpl.height : tpl.width;
                const h = it.rotated ? tpl.width : tpl.height;
                const val = calculateItemValue(it);
                const countTag = it.stackCount > 1 ? `×${it.stackCount}` : '';
                return `
                  <div class="grid-item tier-${tpl.tier}" data-stash-uid="${it.uid}"
                       title="${tpl.name}&#10;左键: 穿戴或装入胸挂/背包&#10;右键: 按市场价出售 (₮${val.toLocaleString()})"
                       style="left:${it.x * 42}px; top:${it.y * 42}px; width:${w * 42 - 1}px; height:${h * 42 - 1}px;">
                    <div class="grid-item-art">${renderItemSvg(tpl.id, tpl.tier)}</div>
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:2px; position:relative; z-index:2;">
                      <div class="grid-item-name" style="font-size:10px;">${tpl.shortName}</div>
                      ${countTag ? `<span class="mono-num" style="font-size:9px; color:#cbd5e1; flex-shrink:0;">${countTag}</span>` : ''}
                    </div>
                    <div class="grid-item-meta" style="font-size:9px; justify-content:flex-end;">
                      <span>₮${val >= 10000 ? `${(val / 10000).toFixed(1)}w` : val}</span>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="tac-panel scroll-y" style="padding:14px; gap:10px;">
          <div class="tac-title" style="color:var(--tac-crimson);">绝密大红收藏馆 (RELIC HALL)</div>
          <div style="font-size:11px; color:var(--text-secondary);">成功带出的 6 级绯红秘宝将永久解锁于此处并支持 3D 旋转鉴赏。</div>
          ${relics
            .map((rid) => {
              const tpl = ITEM_TEMPLATES[rid];
              const unlocked = this.profile.discoveredRelics.includes(rid);
              return `
              <div class="tac-panel-solid" style="padding:10px; border-left:3px solid ${unlocked ? 'var(--tac-crimson)' : 'var(--border-hairline)'};">
                <div style="display:flex; gap:10px; align-items:center;">
                  <div class="item-thumb-box">${renderItemSvg(tpl.id, 6)}</div>
                  <div style="flex:1;">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                      <strong style="color:${unlocked ? '#fca5a5' : 'var(--text-muted)'}; font-size:12px;">${tpl.name}</strong>
                      <span class="role-tag">${unlocked ? '已收藏' : '未获取'}</span>
                    </div>
                    <div class="mono-num" style="font-size:11px; color:var(--tac-amber); margin:3px 0;">₮${tpl.baseValue.toLocaleString()} (${tpl.width}×${tpl.height})</div>
                  </div>
                </div>
                <button class="btn-tac" data-preview-relic="${tpl.inspectModelType}" style="padding:4px 8px; font-size:11px; width:100%; margin-top:6px;">3D 鉴赏该藏品</button>
              </div>`;
            })
            .join('')}
          ${this.inspectedRelicType ? `<button class="btn-tac btn-primary" id="btn-clear-relic-preview">恢复干员模型展示</button>` : ''}
        </div>
      </div>
    `;
  }

  private renderGunsmith(): string {
    const wpnItem =
      this.gunsmithTarget === 'sidearm'
        ? this.profile.loadout.equipment.sidearm
        : this.profile.loadout.equipment.primary1;

    if (!wpnItem) {
      return `<div class="tac-panel interactive" style="padding:24px;">当前槽位未装备武器，请先在仓库中装备武器。</div>`;
    }

    const tpl = ITEM_TEMPLATES[wpnItem.tplId];
    const wDef = WEAPONS[tpl.weaponId || 'm4a1'];
    const stats = computeWeaponStats(wDef.id, wpnItem.weaponMods, true);
    const compatibleIds = wDef.compatibleMods[this.gunsmithSlot] || [];
    const compatibleAmmo = Object.values(AMMO_DEFS).filter((a) => a.caliber === wDef.caliber);

    const slotNames: { id: ModSlotType; label: string }[] = [
      { id: 'optic', label: '光学瞄具' },
      { id: 'muzzle', label: '枪口消音' },
      { id: 'foregrip', label: '前握把' },
      { id: 'magazine', label: '弹匣容量' },
      { id: 'tactical', label: '战术镭指' },
    ];

    return `
      <div class="two-col-hub">
        <div class="tac-panel scroll-y" style="padding:14px; gap:10px;">
          <div class="tac-title" style="color:var(--tac-accent);">改装武器与槽位选择</div>
          <div style="display:flex; gap:8px;">
            <button class="btn-tac ${this.gunsmithTarget === 'primary1' ? 'btn-primary' : ''}" data-gs-target="primary1" style="flex:1;">主武器</button>
            <button class="btn-tac ${this.gunsmithTarget === 'sidearm' ? 'btn-primary' : ''}" data-gs-target="sidearm" style="flex:1;">副武器</button>
          </div>

          <div style="display:flex; align-items:center; gap:10px; padding:8px; background:rgba(0,0,0,0.28); border-radius:2px;">
            <div style="width:92px; height:46px; flex-shrink:0;">${renderItemSvg(wpnItem.tplId, tpl.tier)}</div>
            <div>
              <div style="font-size:13px; font-weight:700;">${wDef.name}</div>
              <div style="font-size:10px; color:var(--text-secondary);">${wDef.description}</div>
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap:6px; margin-top:2px;">
            ${slotNames
              .map((s) => {
                const curMod = stats.activeMods[s.id];
                const curModId = curMod?.id ?? `${s.id}_none`;
                return `
                <div class="operator-card ${this.gunsmithSlot === s.id ? 'selected' : ''}" data-gs-slot="${s.id}" style="gap:8px;">
                  <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
                    <div class="mod-thumb-box">${renderModSvg(curModId, s.id, curMod?.tier ?? 1)}</div>
                    <div style="min-width:0;">
                      <div style="font-size:10px; color:var(--text-muted);">${s.label}</div>
                      <div style="font-weight:600; font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${curMod ? curMod.name : '未安装'}</div>
                    </div>
                  </div>
                  <span class="role-tag">更换</span>
                </div>`;
              })
              .join('')}
          </div>

          <div class="tac-title" style="font-size:12px; margin-top:6px;">切换主枪口装填弹药 (${wDef.caliber})</div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${compatibleAmmo
              .map(
                (am) => `
              <div class="operator-card ${wpnItem.loadedAmmoTplId === am.tplId ? 'selected' : ''}" data-gs-ammo="${am.tplId}">
                <div style="display:flex; gap:8px; align-items:center;">
                  <div class="item-thumb-box" style="width:34px; height:34px;">${renderItemSvg(am.tplId, am.tier)}</div>
                  <div>
                    <div style="font-weight:600; font-size:12px; color:var(--tier-${am.tier});">${am.name}</div>
                    <div style="font-size:10px; color:var(--text-secondary);">穿甲 ${am.penetrationLevel}级 · 肉伤 ${am.fleshDamage}${am.pelletCount > 1 ? `×${am.pelletCount}` : ''}</div>
                  </div>
                </div>
                <span class="mono-num" style="font-size:11px; color:var(--tac-amber);">₮${am.pricePerRound}/发</span>
              </div>`
              )
              .join('')}
          </div>
        </div>

        <div style="display:flex; flex-direction:column; justify-content:flex-end; align-items:center; pointer-events:none; padding-bottom:14px;">
          <div class="tac-panel" style="padding:8px 16px; pointer-events:auto; display:flex; gap:12px; align-items:center;">
            <span style="font-size:12px; color:var(--text-secondary);">拖拽画面 360° 检视枪械与配件 · 总值 <strong class="mono-num" style="color:var(--tac-amber);">₮${stats.totalValue.toLocaleString()}</strong></span>
            <button class="btn-tac btn-primary" id="btn-gs-range">去 3D 靶场实弹测试</button>
          </div>
        </div>

        <div class="tac-panel scroll-y" style="padding:14px; gap:12px;">
          <div class="tac-title" style="color:var(--tac-accent);">可用配件库 (${slotNames.find((x) => x.id === this.gunsmithSlot)?.label})</div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${compatibleIds
              .map((mid) => {
                const mod = WEAPON_MODS[mid];
                const equipped = stats.activeMods[this.gunsmithSlot]?.id === mid;
                return `
                <div class="operator-card ${equipped ? 'selected' : ''}" data-install-mod="${mid}" style="gap:8px;">
                  <div style="display:flex; align-items:center; gap:9px; min-width:0; flex:1;">
                    <div class="mod-thumb-box" style="border-left:2px solid var(--tier-${mod.tier});">${renderModSvg(mod.id, mod.slot, mod.tier)}</div>
                    <div style="min-width:0;">
                      <div style="font-weight:700; font-size:12px; color:var(--tier-${mod.tier});">${mod.name}</div>
                      <div style="font-size:10.5px; color:var(--text-secondary);">${mod.description}</div>
                    </div>
                  </div>
                  <div style="text-align:right; flex-shrink:0;">
                    <div class="mono-num" style="font-size:11px; color:${mod.price === 0 ? 'var(--tac-accent)' : 'var(--tac-amber)'};">${equipped ? '已装备' : mod.price === 0 ? '免费' : `₮${mod.price.toLocaleString()}`}</div>
                  </div>
                </div>`;
              })
              .join('')}
          </div>

          <div style="border-top:1px solid var(--border-hairline); padding-top:12px;">
            <div class="tac-title" style="font-size:12px; margin-bottom:8px;">综合战术属性实时演算</div>
            ${this.renderStatBar('后坐力控制', stats.recoilScore, `垂直 ${stats.verticalRecoil} / 水平 ${stats.horizontalRecoil}`)}
            ${this.renderStatBar('操控与开镜速度', stats.handlingScore, `ADS ${stats.adsSpeedMs} ms`)}
            ${this.renderStatBar('腰射散布精度', stats.hipfireScore, `散布 ${stats.hipfireSpreadDeg}°`)}
            ${this.renderStatBar('枪声隐蔽系数', stats.stealthScore, `传声半径 ${stats.audioAlertRadius} m`)}
          </div>
        </div>
      </div>
    `;
  }

  private renderStatBar(label: string, score: number, detail: string): string {
    return `
      <div class="stat-bar-row">
        <div style="display:flex; justify-content:space-between; font-size:11px;">
          <span>${label}</span>
          <span class="mono-num" style="color:var(--tac-accent);">${detail}</span>
        </div>
        <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${score}%;"></div></div>
      </div>
    `;
  }

  private renderMarketAndMissions(): string {
    const filteredMarket = ALL_LOOT_TEMPLATES.filter((t) => {
      if (t.category === 'loot' || t.category === 'dogtag') return false;
      if (this.marketFilter === 'all') return true;
      if (this.marketFilter === 'armor') return t.category === 'helmet' || t.category === 'armor';
      if (this.marketFilter === 'medical') return t.category === 'medical' || t.category === 'repair';
      if (this.marketFilter === 'keycard') return t.category === 'keycard' || t.category === 'rig' || t.category === 'backpack';
      return t.category === this.marketFilter;
    });

    const discount = this.profile.facilities.medicalBay >= 2 ? 0.85 : 1.0;

    return `
      <div style="width:100%; height:100%; display:grid; grid-template-columns: 1.28fr 1fr; gap:16px; pointer-events:none;">
        <div class="tac-panel interactive scroll-y" style="padding:16px; display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="tac-title" style="font-size:15px; color:var(--tac-accent);">黑市军需交易行 (BLACK MARKET)</span>
            <div style="display:flex; gap:6px;">
              ${(['all', 'weapon', 'armor', 'ammo', 'medical', 'keycard'] as const)
                .map(
                  (f) => `<button class="btn-tac ${this.marketFilter === f ? 'btn-primary' : ''}" data-mkt-filter="${f}" style="padding:4px 8px; font-size:11px;">
                    ${f === 'all' ? '全部' : f === 'weapon' ? '武器' : f === 'armor' ? '头甲' : f === 'ammo' ? '穿甲弹' : f === 'medical' ? '医疗' : '钥匙/包'}
                  </button>`
                )
                .join('')}
            </div>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            ${filteredMarket
              .map((tpl) => {
                const qty = tpl.category === 'ammo' ? Math.min(30, tpl.maxStack) : 1;
                const price = Math.round(tpl.baseValue * qty * (tpl.category === 'medical' ? discount : 1));
                return `
                <div class="tac-panel-solid" style="padding:10px; display:flex; justify-content:space-between; align-items:center; gap:8px; border-left:3px solid var(--tier-${tpl.tier});">
                  <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                    <div class="item-thumb-box">${renderItemSvg(tpl.id, tpl.tier)}</div>
                    <div style="min-width:0;">
                      <div style="font-weight:700; font-size:12px; color:var(--tier-${tpl.tier});">${tpl.name} ${qty > 1 ? `×${qty}` : ''}</div>
                      <div style="font-size:10px; color:var(--text-secondary);">${tpl.description}</div>
                    </div>
                  </div>
                  <button class="btn-tac btn-amber" data-buy-tpl="${tpl.id}" data-buy-qty="${qty}" data-buy-cost="${price}" style="padding:5px 10px; font-size:11px; white-space:nowrap;">
                    ₮${price.toLocaleString()} 购买
                  </button>
                </div>`;
              })
              .join('')}
          </div>
        </div>

        <div class="tac-panel interactive scroll-y" style="padding:16px; display:flex; flex-direction:column; gap:10px;">
          <div class="tac-title" style="font-size:15px; color:var(--tac-amber);">联络官战术任务 (安全箱扩容线)</div>
          ${MISSIONS.map((m) => {
            const done = this.profile.completedMissions.includes(m.id);
            let cur = 0;
            if (m.objectiveType === 'turnInItem' && m.turnInTplId) {
              cur = this.profile.stashItems.filter((i) => i.tplId === m.turnInTplId).length;
            } else if (m.objectiveType !== 'turnInItem') {
              cur = this.profile.missionStats[m.objectiveType] || 0;
            }
            const ready = !done && cur >= m.targetCount;
            return `
              <div class="tac-panel-solid" style="padding:12px; border-left:3px solid ${done ? 'var(--tac-accent)' : ready ? 'var(--tac-amber)' : 'var(--border-hairline)'};">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong>${m.title}</strong>
                  <span class="role-tag">${done ? '已完成' : `${Math.min(cur, m.targetCount)} / ${m.targetCount}`}</span>
                </div>
                <div style="font-size:11px; color:var(--text-secondary); margin:5px 0;">${m.officer}：${m.description}</div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
                  <span class="mono-num" style="font-size:11px; color:var(--tac-amber);">
                    奖励 ₮${m.rewardTekniq.toLocaleString()}${m.rewardSafeBoxSize ? ` + ${m.rewardSafeBoxSize.width}×${m.rewardSafeBoxSize.height}安全箱` : ''}
                  </span>
                  ${
                    done
                      ? '<span style="color:var(--tac-accent); font-size:11px;">✓ 奖励已领取</span>'
                      : `<button class="btn-tac ${ready ? 'btn-primary' : ''}" data-claim-mission="${m.id}" ${ready ? '' : 'disabled'} style="padding:4px 10px; font-size:11px;">
                          ${ready ? '交付并领奖' : '进行中'}
                        </button>`
                  }
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  private renderFacilities(): string {
    return `
      <div style="width:100%; height:100%; display:grid; grid-template-columns: 1fr 1fr; gap:16px; pointer-events:none;">
        <div class="tac-panel interactive scroll-y" style="padding:16px; display:flex; flex-direction:column; gap:12px;">
          <div class="tac-title" style="font-size:15px; color:var(--tac-accent);">特勤处部门基建 (BLACK SITE FACILITIES)</div>
          ${FACILITIES.map((fac) => {
            const curLv = this.profile.facilities[fac.id];
            const nextDef = fac.levels.find((l) => l.level === curLv + 1);
            const hasMaterials = nextDef
              ? nextDef.requiredMaterials.every(
                  (req) => this.profile.stashItems.filter((i) => i.tplId === req.tplId).length >= req.count
                )
              : false;
            return `
              <div class="tac-panel-solid" style="padding:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <div>
                    <strong style="font-size:14px;">${fac.name}</strong>
                    <span class="role-tag" style="margin-left:8px; color:var(--tac-accent);">LV.${curLv} / ${fac.maxLevel}</span>
                  </div>
                  ${
                    nextDef
                      ? `<button class="btn-tac btn-primary" data-upgrade-fac="${fac.id}" ${
                          hasMaterials && this.profile.tekniqAlloy >= nextDef.costTekniq ? '' : 'disabled'
                        }>升级 LV.${nextDef.level} (₮${nextDef.costTekniq.toLocaleString()})</button>`
                      : '<span class="role-tag" style="color:var(--tac-amber);">已满级</span>'
                  }
                </div>
                <div style="font-size:11px; color:var(--text-secondary); margin-top:4px;">${fac.subtitle}</div>
                ${
                  nextDef
                    ? `<div style="margin-top:8px; font-size:11px; color:var(--text-muted);">
                         下级效果：${nextDef.effectText}<br/>
                         所需材料：${nextDef.requiredMaterials
                           .map((r) => {
                             const owned = this.profile.stashItems.filter((i) => i.tplId === r.tplId).length;
                             return `<span style="color:${owned >= r.count ? 'var(--tac-accent)' : 'var(--tac-crimson)'};">${ITEM_TEMPLATES[r.tplId]?.shortName} (${owned}/${r.count})</span>`;
                           })
                           .join(' · ')}
                       </div>`
                    : ''
                }
              </div>`;
          }).join('')}
        </div>

        <div class="tac-panel interactive scroll-y" style="padding:16px; display:flex; flex-direction:column; gap:12px;">
          <div class="tac-title" style="font-size:15px; color:var(--tac-amber);">武器工坊 · 顶级穿甲红弹手搓制造</div>
          <div style="font-size:11px; color:var(--text-secondary);">将局内带出的发射药与电子元件转化成 5/6 级顶级穿甲弹，大幅降低起装成本！</div>
          ${CRAFT_RECIPES.map((rec) => {
            const outTpl = ITEM_TEMPLATES[rec.outputTplId];
            const unlocked = this.profile.facilities.workshop >= rec.requiredWorkshopLevel;
            const hasMats = rec.materials.every(
              (m) => this.profile.stashItems.filter((i) => i.tplId === m.tplId).length >= m.count
            );
            return `
              <div class="tac-panel-solid" style="padding:12px; border-left:3px solid var(--tier-${outTpl.tier});">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <div style="display:flex; gap:10px; align-items:center;">
                    <div class="item-thumb-box">${renderItemSvg(outTpl.id, outTpl.tier)}</div>
                    <div>
                      <strong style="color:var(--tier-${outTpl.tier});">${outTpl.name} ×${rec.outputCount}</strong>
                      <div style="font-size:11px; color:var(--text-secondary); margin-top:2px;">${rec.description}</div>
                    </div>
                  </div>
                  <button class="btn-tac btn-amber" data-craft-id="${rec.id}" ${
                    unlocked && hasMats && this.profile.tekniqAlloy >= rec.costTekniq ? '' : 'disabled'
                  }>
                    ${unlocked ? `制造 (₮${rec.costTekniq.toLocaleString()})` : `需工坊LV.${rec.requiredWorkshopLevel}`}
                  </button>
                </div>
                <div style="font-size:11px; color:var(--text-muted); margin-top:6px;">
                  材料：${rec.materials
                    .map((m) => {
                      const owned = this.profile.stashItems.filter((i) => i.tplId === m.tplId).length;
                      return `<span style="color:${owned >= m.count ? 'var(--tac-accent)' : 'var(--tac-crimson)'};">${ITEM_TEMPLATES[m.tplId]?.shortName} (${owned}/${m.count})</span>`;
                    })
                    .join(' · ')}
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  private bindHubEvents(): void {
    this.root.querySelectorAll<HTMLElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab as HubTabId;
        this.inspectedRelicType = null;
        this.userOrbitOffset = 0;
        this.rebuild3DStage();
        this.render();
      });
    });

    this.root.querySelector('#btn-hub-guide')?.addEventListener('click', () => {
      this.callbacks.onOpenTutorial?.();
    });
    this.root.querySelector('#btn-hub-settings')?.addEventListener('click', () => {
      this.callbacks.onOpenSettings?.();
    });
    this.root.querySelector('#btn-reset-save')?.addEventListener('click', () => {
      this.callbacks.onResetSave();
    });

    this.root.querySelectorAll<HTMLElement>('[data-op]').forEach((card) => {
      card.addEventListener('click', () => {
        this.profile.selectedOperatorId = card.dataset.op as OperatorId;
        this.userOrbitOffset = 0;
        this.callbacks.onProfileChanged();
        this.rebuild3DStage();
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-raid-mode]').forEach((card) => {
      card.addEventListener('click', () => {
        this.raidMode = card.dataset.raidMode as 'normal' | 'classified';
        this.render();
      });
    });

    this.root.querySelector('#btn-ticket-std')?.addEventListener('click', () => this.applyGearTicket('standard'));
    this.root.querySelector('#btn-ticket-elite')?.addEventListener('click', () => this.applyGearTicket('elite'));
    this.root.querySelector('#btn-enter-range')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement | null)?.blur?.();
      this.callbacks.onEnterRange();
    });
    this.root.querySelector('#btn-deploy-raid')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement | null)?.blur?.();
      this.callbacks.onDeployRaid(this.raidMode);
    });

    this.root.querySelector('#btn-sort-stash')?.addEventListener('click', () => {
      this.profile.stashItems = sortGridItems(this.profile.stashWidth, this.profile.stashHeight, this.profile.stashItems);
      this.callbacks.onProfileChanged();
      this.render();
    });

    this.root.querySelector('#btn-quick-repair')?.addEventListener('click', () => {
      const eq = this.profile.loadout.equipment;
      let cost = 0;
      for (const arm of [eq.helmet, eq.armor]) {
        if (arm && arm.maxDurability && (arm.durability ?? 0) < arm.maxDurability) {
          const diff = arm.maxDurability - (arm.durability ?? 0);
          cost += Math.round(diff * 240);
          arm.durability = arm.maxDurability;
        }
      }
      if (eq.primary1) {
        const st = computeWeaponStats(ITEM_TEMPLATES[eq.primary1.tplId]?.weaponId || 'm4a1', eq.primary1.weaponMods);
        const need = st.magCapacity - (eq.primary1.loadedAmmoCount ?? 0);
        if (need > 0) {
          const ammoDef = AMMO_DEFS[eq.primary1.loadedAmmoTplId || st.weaponDef.defaultAmmoTplId];
          cost += need * (ammoDef?.pricePerRound ?? 300);
          eq.primary1.loadedAmmoCount = st.magCapacity;
        }
      }
      this.profile.tekniqAlloy = Math.max(0, this.profile.tekniqAlloy - cost);
      this.callbacks.onProfileChanged();
      this.render();
    });

    this.root.querySelectorAll<HTMLElement>('[data-unload-uid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.unloadUid!;
        for (const arr of [this.profile.loadout.safeBoxItems, this.profile.loadout.rigItems, this.profile.loadout.backpackItems]) {
          const idx = arr.findIndex((i) => i.uid === uid);
          if (idx >= 0) {
            const it = arr[idx];
            if (insertItemIntoGrid(this.profile.stashWidth, this.profile.stashHeight, this.profile.stashItems, { ...it })) {
              arr.splice(idx, 1);
              this.callbacks.onProfileChanged();
              this.render();
            }
            break;
          }
        }
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-stash-uid]').forEach((el) => {
      const uid = el.dataset.stashUid!;
      el.addEventListener('click', () => {
        const idx = this.profile.stashItems.findIndex((i) => i.uid === uid);
        if (idx < 0) return;
        const item = this.profile.stashItems[idx];
        const tpl = ITEM_TEMPLATES[item.tplId];
        if (!tpl) return;

        const eq = this.profile.loadout.equipment;
        const swapEquip = (slot: keyof EquipmentSlots) => {
          const prev = eq[slot];
          this.profile.stashItems.splice(idx, 1);
          if (prev) insertItemIntoGrid(this.profile.stashWidth, this.profile.stashHeight, this.profile.stashItems, { ...prev });
          eq[slot] = item;
        };

        if (tpl.category === 'helmet') swapEquip('helmet');
        else if (tpl.category === 'armor') swapEquip('armor');
        else if (tpl.category === 'rig') swapEquip('chestRig');
        else if (tpl.category === 'backpack') swapEquip('backpack');
        else if (tpl.category === 'weapon') {
          const w = WEAPONS[tpl.weaponId || 'm4a1'];
          swapEquip(w?.slotType === 'sidearm' ? 'sidearm' : 'primary1');
        } else if (tpl.category === 'ammo' || tpl.category === 'medical') {
          const rigTpl = eq.chestRig ? ITEM_TEMPLATES[eq.chestRig.tplId] : null;
          if (rigTpl && insertItemIntoGrid(rigTpl.gridWidth || 4, rigTpl.gridHeight || 3, this.profile.loadout.rigItems, { ...item })) {
            this.profile.stashItems.splice(idx, 1);
          }
        } else if (tpl.category === 'keycard') {
          if (insertItemIntoGrid(this.profile.safeBoxWidth, this.profile.safeBoxHeight, this.profile.loadout.safeBoxItems, { ...item })) {
            this.profile.stashItems.splice(idx, 1);
          }
        } else {
          const packTpl = eq.backpack ? ITEM_TEMPLATES[eq.backpack.tplId] : null;
          if (packTpl && insertItemIntoGrid(packTpl.gridWidth || 4, packTpl.gridHeight || 4, this.profile.loadout.backpackItems, { ...item })) {
            this.profile.stashItems.splice(idx, 1);
          }
        }

        this.callbacks.onProfileChanged();
        this.rebuild3DStage();
        this.render();
      });

      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const idx = this.profile.stashItems.findIndex((i) => i.uid === uid);
        if (idx < 0) return;
        const item = this.profile.stashItems[idx];
        const bonus = this.profile.facilities.commandCenter >= 3 ? 1.18 : this.profile.facilities.commandCenter >= 2 ? 1.08 : 1.0;
        const sellVal = Math.round(calculateItemValue(item) * bonus);
        this.profile.stashItems.splice(idx, 1);
        this.profile.tekniqAlloy += sellVal;
        this.callbacks.onProfileChanged();
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-preview-relic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.inspectedRelicType = btn.dataset.previewRelic as any;
        this.rebuild3DStage();
        this.render();
      });
    });
    this.root.querySelector('#btn-clear-relic-preview')?.addEventListener('click', () => {
      this.inspectedRelicType = null;
      this.rebuild3DStage();
      this.render();
    });

    this.root.querySelectorAll<HTMLElement>('[data-gs-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.gunsmithTarget = btn.dataset.gsTarget as 'primary1' | 'sidearm';
        this.rebuild3DStage();
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>('[data-gs-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.gunsmithSlot = btn.dataset.gsSlot as ModSlotType;
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>('[data-install-mod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const modId = btn.dataset.installMod!;
        const mod = WEAPON_MODS[modId];
        const wpn = this.gunsmithTarget === 'sidearm' ? this.profile.loadout.equipment.sidearm : this.profile.loadout.equipment.primary1;
        if (!wpn || !mod) return;
        if (this.profile.tekniqAlloy < mod.price) return;
        this.profile.tekniqAlloy -= mod.price;
        wpn.weaponMods = { ...(wpn.weaponMods || {}), [this.gunsmithSlot]: modId };
        const st = computeWeaponStats(ITEM_TEMPLATES[wpn.tplId]?.weaponId || 'm4a1', wpn.weaponMods);
        wpn.loadedAmmoCount = st.magCapacity;
        this.callbacks.onProfileChanged();
        this.rebuild3DStage();
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>('[data-gs-ammo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ammoId = btn.dataset.gsAmmo!;
        const wpn = this.gunsmithTarget === 'sidearm' ? this.profile.loadout.equipment.sidearm : this.profile.loadout.equipment.primary1;
        if (!wpn) return;
        const amDef = AMMO_DEFS[ammoId];
        const cost = amDef.pricePerRound * 30;
        if (this.profile.tekniqAlloy < cost) return;
        this.profile.tekniqAlloy -= cost;
        wpn.loadedAmmoTplId = ammoId;
        const rigTpl = this.profile.loadout.equipment.chestRig ? ITEM_TEMPLATES[this.profile.loadout.equipment.chestRig.tplId] : null;
        if (rigTpl) {
          insertItemIntoGrid(rigTpl.gridWidth || 4, rigTpl.gridHeight || 3, this.profile.loadout.rigItems, createItemInstance(ammoId, { stackCount: 30 }));
        }
        this.callbacks.onProfileChanged();
        this.render();
      });
    });
    this.root.querySelector('#btn-gs-range')?.addEventListener('click', () => this.callbacks.onEnterRange());

    this.root.querySelectorAll<HTMLElement>('[data-mkt-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.marketFilter = btn.dataset.mktFilter as any;
        this.render();
      });
    });
    this.root.querySelectorAll<HTMLElement>('[data-buy-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tplId = btn.dataset.buyTpl!;
        const qty = Number(btn.dataset.buyQty || 1);
        const cost = Number(btn.dataset.buyCost || 0);
        if (this.profile.tekniqAlloy < cost) return;
        const inst = createItemInstance(tplId, { stackCount: qty });
        if (insertItemIntoGrid(this.profile.stashWidth, this.profile.stashHeight, this.profile.stashItems, inst)) {
          this.profile.tekniqAlloy -= cost;
          this.callbacks.onProfileChanged();
          this.render();
        }
      });
    });
    this.root.querySelectorAll<HTMLElement>('[data-claim-mission]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mid = btn.dataset.claimMission!;
        const m = MISSIONS.find((x) => x.id === mid);
        if (!m || this.profile.completedMissions.includes(mid)) return;
        if (m.objectiveType === 'turnInItem' && m.turnInTplId) {
          const idx = this.profile.stashItems.findIndex((i) => i.tplId === m.turnInTplId);
          if (idx < 0) return;
          this.profile.stashItems.splice(idx, 1);
        }
        this.profile.completedMissions.push(mid);
        this.profile.tekniqAlloy += m.rewardTekniq;
        this.profile.xp += m.rewardXp;
        if (m.rewardSafeBoxSize) {
          this.profile.safeBoxWidth = Math.max(this.profile.safeBoxWidth, m.rewardSafeBoxSize.width);
          this.profile.safeBoxHeight = Math.max(this.profile.safeBoxHeight, m.rewardSafeBoxSize.height);
        }
        if (m.rewardItems) {
          for (const ri of m.rewardItems) {
            insertItemIntoGrid(this.profile.stashWidth, this.profile.stashHeight, this.profile.stashItems, createItemInstance(ri.tplId, { stackCount: ri.count }));
          }
        }
        this.callbacks.onProfileChanged();
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-upgrade-fac]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.upgradeFac as keyof PlayerProfile['facilities'];
        const fac = FACILITIES.find((f) => f.id === fid);
        if (!fac) return;
        const nextDef = fac.levels.find((l) => l.level === this.profile.facilities[fid] + 1);
        if (!nextDef || this.profile.tekniqAlloy < nextDef.costTekniq) return;

        for (const req of nextDef.requiredMaterials) {
          for (let c = 0; c < req.count; c++) {
            const idx = this.profile.stashItems.findIndex((i) => i.tplId === req.tplId);
            if (idx >= 0) this.profile.stashItems.splice(idx, 1);
          }
        }
        this.profile.tekniqAlloy -= nextDef.costTekniq;
        this.profile.facilities[fid] = nextDef.level;
        if (fid === 'stashExp') {
          this.profile.stashHeight = nextDef.level === 2 ? 14 : 18;
        }
        this.callbacks.onProfileChanged();
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLElement>('[data-craft-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.craftId!;
        const rec = CRAFT_RECIPES.find((r) => r.id === cid);
        if (!rec || this.profile.tekniqAlloy < rec.costTekniq) return;
        for (const req of rec.materials) {
          for (let c = 0; c < req.count; c++) {
            const idx = this.profile.stashItems.findIndex((i) => i.tplId === req.tplId);
            if (idx >= 0) this.profile.stashItems.splice(idx, 1);
          }
        }
        this.profile.tekniqAlloy -= rec.costTekniq;
        insertItemIntoGrid(
          this.profile.stashWidth,
          this.profile.stashHeight,
          this.profile.stashItems,
          createItemInstance(rec.outputTplId, { stackCount: rec.outputCount })
        );
        this.callbacks.onProfileChanged();
        this.render();
      });
    });
  }

  private applyGearTicket(tier: 'standard' | 'elite'): void {
    if (this.profile.freeGearTickets <= 0) return;
    this.profile.freeGearTickets -= 1;
    const prevEq = this.profile.loadout.equipment;
    for (const it of [prevEq.helmet, prevEq.armor, prevEq.primary1, prevEq.sidearm, prevEq.backpack]) {
      if (it) insertItemIntoGrid(this.profile.stashWidth, this.profile.stashHeight, this.profile.stashItems, { ...it });
    }
    const safeSaved = [...this.profile.loadout.safeBoxItems];
    this.profile.loadout = createTicketLoadout(tier);
    this.profile.loadout.safeBoxItems = safeSaved;
    this.callbacks.onProfileChanged();
    this.rebuild3DStage();
    this.render();
  }
}
