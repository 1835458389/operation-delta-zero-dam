import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  BodyPartId,
  ItemInstance,
  LootContainerState,
  PlayerProfile,
} from './core/types';
import { GameSettings, SettingsManager } from './core/SettingsManager';
import { StorageService } from './core/StorageService';
import { ITEM_TEMPLATES } from './data/itemsAndLoot';
import { OPERATORS } from './data/operators';
import { AMMO_DEFS } from './data/weaponsAndMods';
import { ProceduralTextureFactory, TacticalAudioEngine } from './engine/ProceduralTexturesAndAudio';
import { TacticalRenderPipeline } from './engine/RenderPipeline';
import { FirstPersonController } from './engine/FirstPersonController';
import { WeaponViewmodelRig } from './engine/WeaponViewmodelRig';
import { buildZeroDamWorld, ZeroDamWorldData } from './world/ZeroDamMapBuilder';
import { buildShootingRangeWorld, ShootingRangeWorldData } from './world/ShootingRangeBuilder';
import { TacticalAIManager } from './ai/TacticalAIManager';
import {
  applyBallisticImpact,
  applyMedicalItem,
  createInitialHealthState,
  getMobilityAndAimModifiers,
  HealthSystemState,
  tickHealthEffects,
} from './systems/BallisticsAndHealth';
import { computeWeaponStats, ComputedWeaponStats } from './systems/GunsmithAggregator';
import { OperatorSkillsController } from './systems/OperatorSkillsController';
import { ProjectileBallisticsManager } from './systems/ProjectileBallistics';
import { findNearestWorldInteractable } from './game/WorldInteractables';
import {
  classifyZeroDamSurface,
  resolveFireModeToggle,
  settleRaidOutcome,
} from './game/RaidSessionHelper';
import { InRaidHUD } from './ui/InRaidHUD';
import { LootAndInventoryOverlay } from './ui/LootAndInventoryOverlay';
import { OutOfRaidHub } from './ui/OutOfRaidHub';
import { SettingsAndTutorialModal } from './ui/SettingsAndTutorialModal';
import './styles/design-system.css';

type AppState = 'hub' | 'raid' | 'range';

class DeltaZeroDamGame {
  private renderer!: THREE.WebGLRenderer;
  private renderPipeline!: TacticalRenderPipeline;
  private worldScene = new THREE.Scene();
  private worldCamera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.1, 680);

  private texFactory = new ProceduralTextureFactory();
  private audio = new TacticalAudioEngine();
  private profile: PlayerProfile = StorageService.loadProfile();
  private settings: GameSettings = SettingsManager.load();

  private hub!: OutOfRaidHub;
  private hud!: InRaidHUD;
  private lootUI!: LootAndInventoryOverlay;
  private settingsModal!: SettingsAndTutorialModal;
  private viewmodel!: WeaponViewmodelRig;
  private skills!: OperatorSkillsController;
  private ballistics!: ProjectileBallisticsManager;

  private appState: AppState = 'hub';
  private rapier: typeof RAPIER = RAPIER;
  private rapierReady = false;
  private rapierPromise: Promise<typeof RAPIER> | null = null;
  private physicsWorld: RAPIER.World | null = null;
  private fpController: FirstPersonController | null = null;
  private damWorld: ZeroDamWorldData | null = null;
  private rangeWorld: ShootingRangeWorldData | null = null;
  private aiManager: TacticalAIManager | null = null;

  // In-Raid Gameplay State
  private raidMode: 'normal' | 'classified' = 'normal';
  private raidStartTime = 0;
  private raidTimeRemainingSec = 1500;
  private playerHealth: HealthSystemState = createInitialHealthState();
  private activeWeaponSlot: 'primary1' | 'primary2' | 'sidearm' = 'primary1';
  private fireMode: 'auto' | 'semi' = 'auto';
  private laserEnabled = true;
  private isFiring = false;
  private isAiming = false;
  private semiTriggerConsumed = false;
  private fireCooldown = 0;
  private reloadTimer = 0;
  private reloadDuration = 1.75;
  private stepDistAccum = 0;
  private ziplineRide: { start: THREE.Vector3; end: THREE.Vector3; elapsed: number; duration: number } | null = null;
  private containerOpenTimer: number | null = null;

  private timedAction: {
    label: string;
    totalSec: number;
    remainingSec: number;
    onComplete: () => void;
  } | null = null;

  private activeExtract: { id: string; name: string; remainingSec: number } | null = null;
  private mandelDecode: { active: boolean; remainingSec: number } | null = null;

  private raidKills = 0;
  private raidOperatorKills = 0;
  private raidBossKills = 0;
  private raidDamageDealt = 0;
  private raidMedsUsed = 0;

  // Input flags
  private keys = new Set<string>();
  private pointerLocked = false;
  private dragLooking = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  // Zero-alloc per-frame scratch math objects
  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _shotDir = new THREE.Vector3();
  private readonly _ziplinePos = new THREE.Vector3();
  private readonly _ziplineEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private lastFrameMs = performance.now();

  private setBootStatus(text: string): void {
    const el = document.getElementById('boot-status');
    if (el) el.textContent = text;
  }

  private dismissBootScreen(): void {
    const el = document.getElementById('boot-screen');
    if (!el) return;
    el.classList.add('boot-hidden');
    window.setTimeout(() => el.remove(), 400);
  }

  private async ensureRapier(): Promise<typeof RAPIER> {
    if (this.rapierReady) return this.rapier;
    if (!this.rapierPromise) {
      this.rapierPromise = RAPIER.init().then(() => {
        this.rapier = RAPIER;
        this.rapierReady = true;
        return RAPIER;
      });
    }
    return this.rapierPromise;
  }

  async init(): Promise<void> {
    this.setBootStatus('1/2 正在初始化 WebGL 渲染管线与 3D 机库...');
    const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    }
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.autoClear = false;

    this.viewmodel = new WeaponViewmodelRig(this.texFactory, this.worldScene);
    this.skills = new OperatorSkillsController(this.worldScene, this.audio);
    this.ballistics = new ProjectileBallisticsManager(this.worldScene, this.audio);

    this.hub = new OutOfRaidHub(
      document.getElementById('hub-root')!,
      document.getElementById('modal-root')!,
      this.profile,
      this.texFactory,
      {
        onProfileChanged: () => StorageService.saveProfile(this.profile),
        onDeployRaid: (mode) => this.startRaid(mode),
        onEnterRange: () => this.startShootingRange(),
        onOpenSettings: () => this.openSettingsModal(),
        onOpenTutorial: () => this.settingsModal.openTutorial(),
        onResetSave: () => {
          this.profile = StorageService.resetProfile();
          this.hub.setProfile(this.profile);
          this.hub.rebuild3DStage();
          this.hub.render();
        },
      }
    );

    this.setBootStatus('3/3 正在预烘焙 PMREM 环境反射贴图...');
    // Build PMREM studio & outdoor environment maps + EffectComposer post-processing
    this.renderPipeline = new TacticalRenderPipeline(this.renderer, this.hub.scene, this.hub.camera);
    this.hub.setEnvironmentMap(this.renderPipeline.studioEnvMap);
    this.viewmodel.setEnvironmentMap(this.renderPipeline.studioEnvMap);
    this.worldScene.environment = this.renderPipeline.isSoftwareGpu ? null : this.renderPipeline.outdoorEnvMap;

    this.settingsModal = new SettingsAndTutorialModal(
      document.getElementById('modal-root')!,
      () => this.settings,
      (next) => this.applySettings(next),
      () => {
        if (this.appState !== 'hub' && !this.lootUI.isOpen() && !this.hud.isMapOpen()) {
          this.requestCanvasLock();
        }
      },
      () => this.exitToHub()
    );

    this.hud = new InRaidHUD(
      document.getElementById('hud-root')!,
      document.getElementById('map-root')!,
      {
        onRangeCycleArmor: () => {
          if (!this.rangeWorld) return;
          const next = (this.rangeWorld.dummies[0].armorTier + 1) % 7;
          this.rangeWorld.setDummyArmorTier(next);
          this.hud.pushFeed(`靶标护甲已切换为：${next === 0 ? '无甲' : `${next}级防弹甲`}`, 'info');
        },
        onRangeResetDummies: () => {
          this.rangeWorld?.resetDummies();
          this.hud.pushFeed('所有测伤假人已重置满血与满甲耐久', 'info');
        },
        onExitRange: () => this.exitToHub(),
        onOpenLoot: () => {
          if (this.appState === 'raid') {
            if (document.pointerLockElement) document.exitPointerLock();
            this.isFiring = false;
            this.isAiming = false;
            this.lootUI.openOverlay(this.profile.loadout, this.profile.safeBoxWidth, this.profile.safeBoxHeight, null);
          }
        },
        onInteract: () => {
          if (this.appState === 'raid' && !this.lootUI.isOpen() && !this.settingsModal.isOpen()) {
            this.handleInteract();
          }
        },
        onOpenSettings: () => this.openSettingsModal(),
      }
    );

    this.lootUI = new LootAndInventoryOverlay(
      document.getElementById('loot-root')!,
      this.audio,
      {
        onUseMedical: (item, sourceArr) => this.useMedicalFromOverlay(item, sourceArr),
        onInspectRelic: (tplId) => {
          const tpl = ITEM_TEMPLATES[tplId];
          if (tpl?.inspectModelType) {
            this.viewmodel.triggerRelicInspect(tpl.inspectModelType);
            this.hud.pushFeed(`正在检视绝密藏品：${tpl.name}`, 'gold');
          }
        },
        onRelicRevealed: (name, value) => this.hud.showRelicBanner(name, value),
        onLoadAmmoFromRig: (ammoItem) => {
          const wpn = this.getActiveWeaponItem();
          if (!wpn) return;
          const wStats = computeWeaponStats(ITEM_TEMPLATES[wpn.tplId]?.weaponId || 'm4a1', wpn.weaponMods);
          const aDef = AMMO_DEFS[ammoItem.tplId];
          if (!aDef || aDef.caliber !== wStats.weaponDef.caliber) {
            this.hud.pushFeed('弹药口径与当前武器不匹配', 'alert');
            return;
          }
          wpn.loadedAmmoTplId = ammoItem.tplId;
          this.startReload();
        },
        onClose: () => this.requestCanvasLock(),
        onDropBackpackInWorld: () => {
          this.profile.loadout.equipment.backpack = null;
          this.profile.loadout.backpackItems = [];
          this.hud.pushFeed('已丢弃背包！现可通过【地下排洪涵洞】轻装撤离', 'gold');
        },
      }
    );

    this.applySettings(this.settings);
    this.bindInputEvents(canvas);
    this.hub.show('lobby');
    this.exposeDebugHandle();
    this.dismissBootScreen();
    requestAnimationFrame((t) => this.loop(t));
  }

  private applySettings(next: GameSettings): void {
    this.settings = next;
    this.audio.setVolumes(next.masterVolume, next.sfxVolume);
    this.renderPipeline.applyQuality(next.graphicsQuality);
    if (this.viewmodel.adsAlpha < 0.05) {
      this.worldCamera.fov = next.fov;
      this.worldCamera.updateProjectionMatrix();
    }
  }

  private openSettingsModal(): void {
    if (document.pointerLockElement) document.exitPointerLock();
    this.isFiring = false;
    this.isAiming = false;
    this.settingsModal.openSettings(this.appState !== 'hub');
  }

  private bindInputEvents(canvas: HTMLCanvasElement): void {
    window.addEventListener('resize', () => {
      const aspect = window.innerWidth / window.innerHeight;
      this.renderPipeline.setSize(window.innerWidth, window.innerHeight);
      this.worldCamera.aspect = aspect;
      this.worldCamera.updateProjectionMatrix();
      this.viewmodel.setAspect(aspect);
      this.hub.setAspect(aspect);
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === canvas;
    });

    canvas.addEventListener('mousedown', (e) => {
      if (e.target !== canvas) return;
      this.audio.unlock();
      if (this.appState === 'hub') return;
      if (this.lootUI.isOpen() || this.hud.isMapOpen() || this.settingsModal.isOpen()) return;

      if (!this.pointerLocked) {
        this.requestCanvasLock();
      }
      if (e.button === 0) {
        this.isFiring = true;
        this.semiTriggerConsumed = false;
        this.dragLooking = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      } else if (e.button === 2) {
        this.isAiming = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.isFiring = false;
        this.semiTriggerConsumed = false;
        this.dragLooking = false;
      } else if (e.button === 2) {
        this.isAiming = false;
      }
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.appState !== 'hub' && !this.lootUI.isOpen()) e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (this.appState === 'hub' || this.lootUI.isOpen() || this.hud.isMapOpen() || this.settingsModal.isOpen()) return;
      const ySign = this.settings.invertY ? -1 : 1;
      if (this.pointerLocked && this.fpController) {
        const adsSens = this.isAiming ? this.settings.adsSensitivityMult : 1.0;
        const sens = 0.0021 * this.settings.mouseSensitivity * adsSens;
        this.fpController.addLookDelta(e.movementX, e.movementY * ySign, sens);
        this.viewmodel.addMouseSway(e.movementX, e.movementY * ySign);
      } else if (this.dragLooking && this.fpController) {
        const dx = e.clientX - this.lastMouseX;
        const dy = e.clientY - this.lastMouseY;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.fpController.addLookDelta(dx, dy * ySign, 0.003 * this.settings.mouseSensitivity);
      }
    });

    window.addEventListener('keydown', (e) => {
      this.audio.unlock();
      this.keys.add(e.code);

      if (e.code === 'Escape' && !e.repeat) {
        if (this.settingsModal.isOpen()) {
          this.settingsModal.close();
          return;
        }
        if (this.appState === 'hub') return;
        if (this.lootUI.isOpen()) {
          this.lootUI.closeOverlay();
          return;
        }
        if (this.hud.isMapOpen()) {
          this.hud.setMapOpen(false);
          return;
        }
        this.openSettingsModal();
        return;
      }

      if (this.appState === 'hub' || this.settingsModal.isOpen()) return;

      if (e.code === 'Tab') {
        e.preventDefault();
        if (this.appState === 'raid') {
          if (this.lootUI.isOpen()) this.lootUI.closeOverlay();
          else {
            if (document.pointerLockElement) document.exitPointerLock();
            this.isFiring = false;
            this.isAiming = false;
            this.lootUI.openOverlay(this.profile.loadout, this.profile.safeBoxWidth, this.profile.safeBoxHeight, null);
          }
        }
        return;
      }

      if ((e.code === 'KeyM' || e.key === 'm' || e.key === 'M') && !e.repeat && this.appState === 'raid' && !this.lootUI.isOpen()) {
        e.preventDefault();
        const opened = this.hud.toggleMap();
        if (opened && document.pointerLockElement) document.exitPointerLock();
        return;
      }

      if (this.lootUI.isOpen() || this.hud.isMapOpen()) return;

      if (e.code === 'Digit1' && !e.repeat) this.switchWeaponSlot('primary1');
      else if (e.code === 'Digit2' && !e.repeat) this.switchWeaponSlot('primary2');
      else if (e.code === 'Digit3' && !e.repeat) this.switchWeaponSlot('sidearm');
      else if (e.code === 'Digit4' && !e.repeat) this.triggerQuickMed('tourniquet');
      else if (e.code === 'Digit5' && !e.repeat) this.triggerQuickMed('medkit');
      else if (e.code === 'Digit6' && !e.repeat) this.triggerQuickMed('surgical');
      else if (e.code === 'Digit7' && !e.repeat) this.triggerQuickMed('painkiller');
      else if (e.code === 'Digit8' && !e.repeat) this.triggerQuickMed('armor_repair');
      else if ((e.code === 'KeyR' || e.key === 'r' || e.key === 'R') && !e.repeat) this.startReload();
      else if ((e.code === 'KeyB' || e.key === 'b' || e.key === 'B') && !e.repeat) {
        e.preventDefault();
        this.toggleFireMode();
      } else if ((e.code === 'KeyT' || e.key === 't' || e.key === 'T') && !e.repeat) {
        this.laserEnabled = !this.laserEnabled;
        this.viewmodel.playMicroToggle('laser');
        this.hud.pushFeed(`战术绿激光：${this.laserEnabled ? '开启（腰射精度提升）' : '关闭'}`, 'info');
      } else if ((e.code === 'KeyV' || e.key === 'v' || e.key === 'V') && !e.repeat) this.triggerOperatorUltimate();
      else if ((e.code === 'KeyG' || e.key === 'g' || e.key === 'G') && !e.repeat) this.triggerOperatorTactical();
      else if ((e.code === 'KeyX' || e.key === 'x' || e.key === 'X') && !e.repeat) this.triggerOperatorGadget();
      else if ((e.code === 'KeyF' || e.key === 'f' || e.key === 'F') && !e.repeat) {
        e.preventDefault();
        this.handleInteract();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  private requestCanvasLock(): void {
    if (this.appState === 'hub' || this.lootUI.isOpen() || this.hud.isMapOpen() || this.settingsModal.isOpen()) return;
    const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
    canvas?.requestPointerLock?.();
  }

  private deploying = false;

  public async startRaid(mode: 'normal' | 'classified'): Promise<void> {
    if (this.deploying) return;
    this.deploying = true;
    try {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.settingsModal.close();
      await this.ensureRapier();
      this.cleanup3DWorld();
      this.appState = 'raid';
      this.raidMode = mode;
      this.raidStartTime = performance.now();
      this.raidTimeRemainingSec = 1500;
      this.raidKills = 0;
      this.raidOperatorKills = 0;
      this.raidBossKills = 0;
      this.raidDamageDealt = 0;
      this.raidMedsUsed = 0;
      this.activeExtract = null;
      this.mandelDecode = null;
      this.timedAction = null;
      this.ziplineRide = null;

      this.playerHealth = createInitialHealthState();
      if (this.profile.facilities.medicalBay >= 3) {
        this.playerHealth.painkillerRemainingSec = 60;
      }

      this.physicsWorld = new this.rapier.World({ x: 0, y: -19.5, z: 0 });
      this.damWorld = buildZeroDamWorld(this.rapier, this.physicsWorld, this.worldScene, this.texFactory, mode);
      this.fpController = new FirstPersonController(this.rapier, this.physicsWorld, this.damWorld.playerSpawn);
      this.aiManager = new TacticalAIManager(
        this.rapier,
        this.physicsWorld,
        this.worldScene,
        this.audio,
        this.texFactory,
        this.damWorld,
        mode
      );
      this.skills.resetForOperator(this.profile.selectedOperatorId);

      this.activeWeaponSlot = this.profile.loadout.equipment.primary1 ? 'primary1' : 'sidearm';
      this.equipActiveViewmodel();

      this.hub.hide();
      this.hud.show();
      this.hud.showInsertionOverlay(mode);
      this.hud.pushFeed(`已部署至零号大坝 520m 战区（${mode === 'classified' ? '机密行动' : '常规行动'}）· 按 [M] 查图，[Esc] 调灵敏度/画质`, 'gold');
      this.requestCanvasLock();
    } finally {
      this.deploying = false;
    }
  }

  public async startShootingRange(): Promise<void> {
    if (this.deploying) return;
    this.deploying = true;
    try {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      this.settingsModal.close();
      await this.ensureRapier();
      this.cleanup3DWorld();
      this.appState = 'range';
      this.playerHealth = createInitialHealthState();
      this.timedAction = null;

      this.physicsWorld = new this.rapier.World({ x: 0, y: -19.5, z: 0 });
      this.rangeWorld = buildShootingRangeWorld(this.rapier, this.physicsWorld, this.worldScene, this.texFactory);
      this.fpController = new FirstPersonController(this.rapier, this.physicsWorld, this.rangeWorld.playerSpawn);
      this.skills.resetForOperator(this.profile.selectedOperatorId);

      this.activeWeaponSlot = this.profile.loadout.equipment.primary1 ? 'primary1' : 'sidearm';
      this.equipActiveViewmodel();

      this.hub.hide();
      this.hud.show();
      this.hud.pushFeed('欢迎进入 3D 战术靶场：真实弹道实弹测试，按 [B] 切快慢机，[V/G/X] 试干员三技能', 'info');
    } finally {
      this.deploying = false;
    }
  }

  private exitToHub(): void {
    if (document.pointerLockElement) document.exitPointerLock();
    this.settingsModal.close();
    this.cleanup3DWorld();
    this.appState = 'hub';
    this.hud.hide();
    this.lootUI.closeOverlay(true);
    this.hub.show('lobby');
  }

  private cleanup3DWorld(): void {
    if (this.containerOpenTimer !== null) {
      window.clearTimeout(this.containerOpenTimer);
      this.containerOpenTimer = null;
    }
    this.ballistics.clearActive();
    this.skills.cleanup(this.physicsWorld);
    this.aiManager?.cleanup();
    this.damWorld?.cleanup();
    this.rangeWorld?.cleanup();
    this.fpController?.dispose();
    this.ziplineRide = null;
    this.physicsWorld = null;
    this.fpController = null;
    this.damWorld = null;
    this.rangeWorld = null;
    this.aiManager = null;
    this.isFiring = false;
    this.isAiming = false;
  }

  private getActiveWeaponItem(): ItemInstance | null {
    const eq = this.profile.loadout.equipment;
    return eq[this.activeWeaponSlot] || eq.primary1 || eq.sidearm;
  }

  private getActiveWeaponStats(): ComputedWeaponStats | null {
    const item = this.getActiveWeaponItem();
    if (!item) return null;
    const tpl = ITEM_TEMPLATES[item.tplId];
    if (!tpl?.weaponId) return null;
    return computeWeaponStats(tpl.weaponId, item.weaponMods, this.laserEnabled);
  }

  private equipActiveViewmodel(): void {
    const item = this.getActiveWeaponItem();
    if (!item) return;
    const tpl = ITEM_TEMPLATES[item.tplId];
    if (tpl?.weaponId) {
      this.viewmodel.equipWeapon(tpl.weaponId, item.weaponMods);
      const st = this.getActiveWeaponStats();
      if (st) this.fireMode = st.weaponDef.fireModes[0];
    }
  }

  private switchWeaponSlot(slot: 'primary1' | 'primary2' | 'sidearm'): void {
    if (!this.profile.loadout.equipment[slot]) return;
    this.activeWeaponSlot = slot;
    this.reloadTimer = 0;
    this.equipActiveViewmodel();
  }

  private toggleFireMode(): void {
    const st = this.getActiveWeaponStats();
    if (!st) return;
    const res = resolveFireModeToggle(this.fireMode, st.weaponDef.fireModes);
    this.fireMode = res.nextMode;
    if (res.changed) {
      this.viewmodel.playMicroToggle('firemode');
    }
    this.hud.pushFeed(res.message, 'info');
  }

  private startReload(): void {
    const wpn = this.getActiveWeaponItem();
    const st = this.getActiveWeaponStats();
    if (!wpn || !st || this.reloadTimer > 0) return;
    if ((wpn.loadedAmmoCount ?? 0) >= st.magCapacity) return;

    if (this.appState === 'raid') {
      if (this.getReserveAmmoCount(st.weaponDef.caliber) <= 0) {
        this.hud.pushFeed('胸挂中无匹配口径备用弹药！', 'alert');
        return;
      }
    }
    const mob = getMobilityAndAimModifiers(this.playerHealth);
    this.reloadDuration = 1.65 / mob.reloadSpeedMult;
    this.reloadTimer = this.reloadDuration;
    this.viewmodel.playActionAnimation('reload', this.reloadDuration);
    this.audio.playReload();
  }

  private finishReload(): void {
    const wpn = this.getActiveWeaponItem();
    const st = this.getActiveWeaponStats();
    if (!wpn || !st) return;
    const need = st.magCapacity - (wpn.loadedAmmoCount ?? 0);
    if (need <= 0) return;

    if (this.appState === 'range') {
      wpn.loadedAmmoCount = st.magCapacity;
      return;
    }

    let taken = 0;
    const rig = this.profile.loadout.rigItems;
    const matches = rig.filter((it) => ITEM_TEMPLATES[it.tplId]?.caliber === st.weaponDef.caliber);
    matches.sort((a, b) => (a.tplId === wpn.loadedAmmoTplId ? -1 : b.tplId === wpn.loadedAmmoTplId ? 1 : 0));

    for (const stack of matches) {
      if (taken >= need) break;
      const take = Math.min(need - taken, stack.stackCount);
      stack.stackCount -= take;
      taken += take;
      wpn.loadedAmmoTplId = stack.tplId;
    }
    this.profile.loadout.rigItems = rig.filter((it) => it.stackCount > 0);
    wpn.loadedAmmoCount = (wpn.loadedAmmoCount ?? 0) + taken;
  }

  private getReserveAmmoCount(caliber: string): number {
    if (this.appState === 'range') return 999;
    return this.profile.loadout.rigItems
      .filter((it) => ITEM_TEMPLATES[it.tplId]?.caliber === caliber)
      .reduce((acc, it) => acc + it.stackCount, 0);
  }

  private triggerQuickMed(medType: 'tourniquet' | 'medkit' | 'surgical' | 'painkiller' | 'armor_repair'): void {
    if (this.timedAction) return;
    const candidate =
      this.profile.loadout.rigItems.find((i) => ITEM_TEMPLATES[i.tplId]?.medType === medType) ||
      this.profile.loadout.backpackItems.find((i) => ITEM_TEMPLATES[i.tplId]?.medType === medType);

    if (!candidate) {
      this.hud.pushFeed('胸挂/背包中没有此类医疗或修甲装备！', 'alert');
      return;
    }
    const tpl = ITEM_TEMPLATES[candidate.tplId];
    const opDef = OPERATORS[this.profile.selectedOperatorId];
    const facSpeed = this.profile.facilities.medicalBay >= 3 ? 0.72 : this.profile.facilities.medicalBay >= 2 ? 0.88 : 1.0;
    const useSec = ((tpl.medUseTimeSec ?? 2.0) / opDef.passiveTrait.medUseSpeedMult) * facSpeed;

    const animKind =
      medType === 'painkiller' ? 'med_syringe' : medType === 'armor_repair' ? 'armor_plate' : 'med_bandage';
    this.viewmodel.playActionAnimation(animKind, useSec);

    this.timedAction = {
      label: `使用 ${tpl.shortName}...`,
      totalSec: useSec,
      remainingSec: useSec,
      onComplete: () => {
        const res = applyMedicalItem(
          this.playerHealth,
          candidate.tplId,
          this.profile.loadout.equipment.helmet,
          this.profile.loadout.equipment.armor
        );
        this.hud.pushFeed(res.message, res.applied ? 'info' : 'alert');
        if (res.applied) {
          this.raidMedsUsed += 1;
          candidate.stackCount -= 1;
          if (candidate.stackCount <= 0) {
            this.profile.loadout.rigItems = this.profile.loadout.rigItems.filter((x) => x.uid !== candidate.uid);
            this.profile.loadout.backpackItems = this.profile.loadout.backpackItems.filter((x) => x.uid !== candidate.uid);
          }
        }
      },
    };
  }

  private useMedicalFromOverlay(item: ItemInstance, sourceArr: ItemInstance[]): void {
    const res = applyMedicalItem(
      this.playerHealth,
      item.tplId,
      this.profile.loadout.equipment.helmet,
      this.profile.loadout.equipment.armor
    );
    this.hud.pushFeed(res.message, res.applied ? 'info' : 'alert');
    if (res.applied) {
      item.stackCount -= 1;
      if (item.stackCount <= 0) {
        const idx = sourceArr.findIndex((i) => i.uid === item.uid);
        if (idx >= 0) sourceArr.splice(idx, 1);
      }
    }
  }

  private triggerOperatorUltimate(): void {
    if (!this.fpController) return;
    this._fwd.set(0, 0, -1).applyQuaternion(this.worldCamera.quaternion).normalize();
    this.skills.triggerUltimate(
      this.profile.selectedOperatorId,
      this.fpController.getEyePosition(),
      this._fwd.clone(),
      this.playerHealth,
      (m, lv) => this.hud.pushFeed(m, lv),
      (kind, dur) => this.viewmodel.playActionAnimation(kind, dur)
    );
  }

  private triggerOperatorTactical(): void {
    if (!this.fpController) return;
    this._fwd.set(0, 0, -1).applyQuaternion(this.worldCamera.quaternion).normalize();
    this.skills.triggerTactical(
      this.profile.selectedOperatorId,
      this.fpController.getEyePosition(),
      this._fwd.clone(),
      (m, lv) => this.hud.pushFeed(m, lv),
      (kind, dur) => this.viewmodel.playActionAnimation(kind, dur)
    );
  }

  private triggerOperatorGadget(): void {
    if (!this.fpController) return;
    this._fwd.set(0, 0, -1).applyQuaternion(this.worldCamera.quaternion).normalize();
    this.skills.triggerClassGadget(
      this.profile.selectedOperatorId,
      this.fpController.getEyePosition(),
      this._fwd.clone(),
      this.rapier,
      this.physicsWorld,
      (m, lv) => this.hud.pushFeed(m, lv),
      (kind, dur) => this.viewmodel.playActionAnimation(kind, dur)
    );
  }

  private scanInteractable() {
    if (!this.fpController || !this.damWorld) return null;
    const activeWpn = this.getActiveWeaponItem();
    return findNearestWorldInteractable({
      playerEyePos: this.fpController.getEyePosition(),
      damWorld: this.damWorld,
      profile: this.profile,
      aiManager: this.aiManager,
      physicsWorld: this.physicsWorld,
      audio: this.audio,
      mandelDecodeActive: Boolean(this.mandelDecode),
      activeWeaponStats: this.getActiveWeaponStats(),
      activeWeaponAmmoTplId: activeWpn?.loadedAmmoTplId,
      playViewmodelAnim: (kind, dur) => this.viewmodel.playActionAnimation(kind, dur),
      pushFeed: (m, lv) => this.hud.pushFeed(m, lv),
      startTimedAction: (label, totalSec, onComplete) => {
        this.timedAction = { label, totalSec, remainingSec: totalSec, onComplete };
      },
      startZipline: (start, end) => {
        this.ziplineRide = { start: start.clone(), end: end.clone(), elapsed: 0, duration: 1.5 };
      },
      startMandelDecode: () => {
        this.mandelDecode = { active: true, remainingSec: 25 };
      },
      openContainerWithLeadIn: (targetContainer) => {
        if (document.pointerLockElement) document.exitPointerLock();
        this.isFiring = false;
        this.isAiming = false;
        if (this.containerOpenTimer !== null) window.clearTimeout(this.containerOpenTimer);
        this.containerOpenTimer = window.setTimeout(() => {
          this.containerOpenTimer = null;
          if (this.appState === 'raid') {
            this.lootUI.openOverlay(this.profile.loadout, this.profile.safeBoxWidth, this.profile.safeBoxHeight, targetContainer);
          }
        }, 140);
      },
    });
  }

  private handleInteract(): void {
    this.scanInteractable()?.action();
  }

  private tryFireWeapon(): void {
    if (this.reloadTimer > 0 || this.timedAction || this.ziplineRide) return;
    const wpn = this.getActiveWeaponItem();
    const st = this.getActiveWeaponStats();
    if (!wpn || !st || !this.fpController) return;

    if (this.fireMode === 'semi' && this.semiTriggerConsumed) return;
    if (this.fireCooldown > 0) return;

    if ((wpn.loadedAmmoCount ?? 0) <= 0) {
      this.audio.playDryFire();
      this.fireCooldown = 0.25;
      this.startReload();
      return;
    }

    this.semiTriggerConsumed = true;
    wpn.loadedAmmoCount = (wpn.loadedAmmoCount ?? 1) - 1;
    this.fireCooldown = 60 / st.weaponDef.rpm;

    this.audio.playGunshot(st.weaponDef.caliber, st.isSuppressed, 0, 0, false);
    this.viewmodel.triggerFireKick(st.verticalRecoil, st.horizontalRecoil);
    this.fpController.addLookDelta((Math.random() - 0.5) * st.horizontalRecoil * 10, -st.verticalRecoil * 10, 0.002);

    if (this.appState === 'raid' && this.aiManager) {
      this.aiManager.notifyAcousticEvent(this.fpController.getEyePosition(), st.audioAlertRadius);
    }

    const ammoTplId = wpn.loadedAmmoTplId || st.weaponDef.defaultAmmoTplId;
    const ammoDef = AMMO_DEFS[ammoTplId] || AMMO_DEFS.ammo_556_m855;
    const pellets = ammoDef.pelletCount || 1;
    const spreadRad = ((this.isAiming ? 0.14 : st.hipfireSpreadDeg) * Math.PI) / 180;

    this._fwd.set(0, 0, -1).applyQuaternion(this.worldCamera.quaternion).normalize();
    this._right.set(1, 0, 0).applyQuaternion(this.worldCamera.quaternion).normalize();
    this._up.set(0, 1, 0).applyQuaternion(this.worldCamera.quaternion).normalize();

    // Physical spinning brass shell ejection
    this.ballistics.ejectShellCasing(this.worldCamera.position, this._right, this._up, this._fwd);

    // Fire physical ballistic projectiles (with real muzzleVelocity & gravity drop!)
    const muzzleVel = ammoDef.muzzleVelocity || 680;
    for (let p = 0; p < pellets; p++) {
      this._shotDir.copy(this._fwd);
      this._shotDir.x += (Math.random() - 0.5) * spreadRad;
      this._shotDir.y += (Math.random() - 0.5) * spreadRad;
      this._shotDir.z += (Math.random() - 0.5) * spreadRad;
      this._shotDir.normalize();

      this.ballistics.spawnProjectile({
        origin: this.worldCamera.position,
        direction: this._shotDir,
        muzzleVelocity: muzzleVel,
        ammoTplId,
        damageMultiplier: st.weaponDef.damageMultiplier,
        bulletColor: st.weaponDef.bulletColor,
        maxRange: Math.max(220, st.weaponDef.baseEffectiveRange * 2.4),
      });
    }
  }

  private handleShotOutcomeFeedback(
    res: ReturnType<typeof applyBallisticImpact>,
    targetName: string,
    archetype: string
  ): void {
    if (res.killed) {
      this.raidKills += 1;
      if (archetype === 'rival_operator') this.raidOperatorKills += 1;
      if (archetype === 'boss_saeed') this.raidBossKills += 1;
      this.hud.showHitmarker('kill');
      this.audio.playHitFeedback('kill');
      this.hud.pushFeed(`已淘汰目标：${targetName}（可靠近其遗体箱舔包）`, 'gold');

      if (this.profile.selectedOperatorId === 'direwolf' && this.playerHealth.exoskeletonRemainingSec > 0) {
        this.playerHealth.exoskeletonRemainingSec += 5;
        this.playerHealth.parts.thorax.hp = Math.min(this.playerHealth.parts.thorax.maxHp, this.playerHealth.parts.thorax.hp + 20);
        this.playerHealth.parts.head.hp = Math.min(this.playerHealth.parts.head.maxHp, this.playerHealth.parts.head.hp + 15);
        this.hud.pushFeed('外骨骼击倒反馈：生命回复 +35 & 持续时间 +5秒！', 'info');
      }
    } else if (res.armorDestroyed) {
      this.hud.showHitmarker('flesh');
      this.audio.playHitFeedback('armor_break');
      this.hud.pushFeed(`碎甲！击碎了 ${targetName} 的防具`, 'gold');
    } else if (res.blockedByArmor) {
      this.hud.showHitmarker('armor_block');
      this.audio.playHitFeedback('armor_block');
    } else {
      this.hud.showHitmarker(res.part === 'head' ? 'headshot' : 'flesh');
      this.audio.playHitFeedback(res.part === 'head' ? 'headshot' : 'flesh');
    }
  }

  private completeRaid(extracted: boolean, reason: string): void {
    const summary = settleRaidOutcome({
      profile: this.profile,
      extracted,
      mode: this.raidMode,
      reason,
      durationSec: (performance.now() - this.raidStartTime) / 1000,
      kills: this.raidKills,
      operatorKills: this.raidOperatorKills,
      bossKills: this.raidBossKills,
      damageDealt: this.raidDamageDealt,
      medsUsed: this.raidMedsUsed,
    });
    StorageService.saveProfile(this.profile);
    this.exitToHub();
    this.hub.showRaidSummaryModal(summary);
  }

  private loop(nowMs: number): void {
    const dt = Math.min(0.05, (nowMs - this.lastFrameMs) / 1000);
    this.lastFrameMs = nowMs;

    if (!document.hidden) {
      if (this.appState === 'hub') {
        this.hub.update3D(dt);
        this.renderPipeline.renderScene(this.hub.scene, this.hub.camera, 0.2);
      } else {
        this.updateActivePlay(dt);
        this.renderPipeline.renderWorldWithViewmodel(
          this.worldScene,
          this.worldCamera,
          this.viewmodel.scene,
          this.viewmodel.camera,
          this.viewmodel.adsAlpha
        );
      }
    }

    requestAnimationFrame((t) => this.loop(t));
  }

  private updateActivePlay(dt: number): void {
    if (!this.fpController || !this.physicsWorld) return;

    const overlayBlocksControl = this.lootUI.isOpen() || this.hud.isMapOpen() || this.settingsModal.isOpen();
    this.physicsWorld.step();

    // Update physical projectiles, impact sparks, and brass shell casings
    const targetHitboxes =
      this.appState === 'raid' && this.aiManager
        ? this.aiManager.hitboxesAll
        : this.appState === 'range' && this.rangeWorld
          ? this.rangeWorld.dummies.flatMap((d) => d.hitboxes)
          : [];

    this.ballistics.update(dt, {
      physicsWorld: this.physicsWorld,
      rapier: this.rapier,
      ignoreCollider: this.fpController.getCollider(),
      destructibleMeshes: this.appState === 'raid' && this.damWorld ? this.damWorld.destructibleRaycastMeshes : [],
      targetHitboxes,
      onHitDestructible: (type, id) => {
        if (!this.damWorld) return;
        if (type === 'glass') {
          const pane = this.damWorld.breakableGlass.find((g) => g.id === id && !g.broken);
          if (pane) {
            pane.broken = true;
            pane.mesh.visible = false;
            this.physicsWorld?.removeCollider(pane.collider, true);
            this.audio.playHitFeedback('armor_break');
            this.hud.pushFeed('战术玻璃已击碎，可透过射击或翻越', 'info');
          }
        } else if (type === 'barrel') {
          const barrel = this.damWorld.explosiveBarrels.find((b) => b.id === id && !b.exploded);
          if (barrel) {
            barrel.exploded = true;
            barrel.mesh.visible = false;
            this.physicsWorld?.removeCollider(barrel.collider, true);
            this.audio.playSkillSound('grenade');
            this.skills.spawnExplosionVisual(barrel.position, 7.0, 0xf97316);
            if (this.aiManager) {
              const hits = this.aiManager.applyAoEDamage(
                barrel.position,
                8.5,
                145,
                (ka) => {
                  this.raidKills += 1;
                  this.hud.pushFeed(`燃油桶殉爆淘汰了 ${ka.name}！`, 'gold');
                },
                (corpse) => this.damWorld?.containers.push(corpse),
                this.profile.callsign
              );
              if (hits > 0) this.hud.showHitmarker('kill');
            }
          }
        }
      },
      onHitTarget: (ud, ammoTplId, damageMult, hitDir) => {
        if (this.appState === 'raid' && this.aiManager && typeof ud.agentId === 'string') {
          const markSec = OPERATORS[this.profile.selectedOperatorId].passiveTrait.damageMarkDurationSec;
          const res = this.aiManager.applyHitToAgent(
            ud.agentId,
            ud.part as BodyPartId,
            ammoTplId,
            damageMult,
            markSec,
            (corpse) => this.damWorld?.containers.push(corpse),
            this.profile.callsign,
            hitDir
          );
          if (res) {
            this.raidDamageDealt += res.result.fleshDamageApplied + res.result.overflowDamageApplied;
            this.handleShotOutcomeFeedback(res.result, res.agent.name, res.agent.archetype);
          }
        } else if (this.appState === 'range' && this.rangeWorld && typeof ud.dummyId === 'string') {
          const dummy = this.rangeWorld.dummies.find((d) => d.id === ud.dummyId);
          if (dummy) {
            const part = ud.part as BodyPartId;
            const res = applyBallisticImpact(dummy.health, part, ammoTplId, dummy.helmetItem, dummy.armorItem, {
              damageMult,
            });
            this.hud.showHitmarker(res.killed ? 'kill' : res.blockedByArmor ? 'armor_block' : part === 'head' ? 'headshot' : 'flesh');
            this.audio.playHitFeedback(res.armorDestroyed ? 'armor_break' : res.blockedByArmor ? 'armor_block' : res.killed ? 'kill' : part === 'head' ? 'headshot' : 'flesh');
            this.hud.pushFeed(
              `[${dummy.label}] 命中${part} · ${res.blockedByArmor ? '护甲格挡钝伤' : '穿透'} ${res.fleshDamageApplied} · 削甲 ${res.armorDamageApplied}${res.killed ? ' 【击倒】' : ''}`,
              res.blockedByArmor ? 'gold' : 'info'
            );
          }
        }
      },
    });

    if (!overlayBlocksControl) {
      const lookSpeed = 1.9;
      if (this.keys.has('ArrowLeft')) this.fpController.addLookDelta(-lookSpeed * dt * 500, 0, 0.002);
      if (this.keys.has('ArrowRight')) this.fpController.addLookDelta(lookSpeed * dt * 500, 0, 0.002);
      if (this.keys.has('ArrowUp')) this.fpController.addLookDelta(0, -lookSpeed * dt * 400, 0.002);
      if (this.keys.has('ArrowDown')) this.fpController.addLookDelta(0, lookSpeed * dt * 400, 0.002);
    }

    const mobMods = getMobilityAndAimModifiers(this.playerHealth);
    const fwd = overlayBlocksControl ? 0 : (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const right = overlayBlocksControl ? 0 : (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const lean = overlayBlocksControl ? 0 : (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);

    const opTrait = OPERATORS[this.profile.selectedOperatorId].passiveTrait;
    const moveRes = this.ziplineRide
      ? { speedRatio: 0.4, movedDist: 0, strafeRatio: 0, isCrouching: false, jumped: false, landedImpact: 0 }
      : this.fpController.update(
          dt,
          {
            forward: fwd,
            right,
            sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
            crouch: this.keys.has('KeyC') || this.keys.has('ControlLeft'),
            jump: this.keys.has('Space'),
            lean,
          },
          {
            canSprint: mobMods.canSprint && !this.isAiming,
            canSlide: Boolean(opTrait.canTacticalSlide),
            speedMult: mobMods.moveSpeedMult,
            exoActive: this.playerHealth.exoskeletonRemainingSec > 0,
            camera: this.worldCamera,
          }
        );

    const surface = classifyZeroDamSurface(this.fpController.position.x, this.fpController.position.y, this.fpController.position.z);
    if (moveRes.jumped) this.viewmodel.notifyJump();
    if (moveRes.landedImpact > 1.5) {
      this.viewmodel.notifyLand(moveRes.landedImpact);
      this.audio.playFootstep(false, surface);
    }

    if (this.ziplineRide) {
      this.ziplineRide.elapsed += dt;
      const t = Math.min(1, this.ziplineRide.elapsed / this.ziplineRide.duration);
      const easedT = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this._ziplinePos.copy(this.ziplineRide.start).lerp(this.ziplineRide.end, easedT);
      this.fpController.setPositionSmooth(this._ziplinePos.x, this._ziplinePos.y, this._ziplinePos.z);
      this.worldCamera.position.set(this._ziplinePos.x, this._ziplinePos.y + 1.56, this._ziplinePos.z);
      this._ziplineEuler.set(this.fpController.pitch, this.fpController.yaw, Math.sin(t * Math.PI) * 0.04, 'YXZ');
      this.worldCamera.quaternion.setFromEuler(this._ziplineEuler);
      if (t >= 1) this.ziplineRide = null;
    }

    if (moveRes.movedDist > 0.005 && this.fpController.grounded) {
      this.stepDistAccum += moveRes.movedDist;
      const stepFreq = this.fpController.isSprinting ? 1.55 : 2.1;
      if (this.stepDistAccum >= stepFreq) {
        this.stepDistAccum = 0;
        this.audio.playFootstep(this.fpController.isSprinting, surface);
      }
    }

    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) this.finishReload();
    }
    if (this.isFiring && !overlayBlocksControl) {
      this.tryFireWeapon();
    }

    if (this.timedAction) {
      this.timedAction.remainingSec -= dt;
      if (this.timedAction.remainingSec <= 0) {
        const doneFn = this.timedAction.onComplete;
        this.timedAction = null;
        doneFn();
      }
    }

    const st = this.getActiveWeaponStats();
    let rayDist = 48;
    if (this.laserEnabled && st?.hasLaser) {
      this._fwd.set(0, 0, -1).applyQuaternion(this.worldCamera.quaternion).normalize();
      const lHit = this.physicsWorld.castRay(new this.rapier.Ray(this.worldCamera.position, this._fwd), 48, true, undefined, undefined, this.fpController.getCollider());
      if (lHit) rayDist = lHit.timeOfImpact;
    }

    this.viewmodel.update(dt, {
      isAiming: this.isAiming && !overlayBlocksControl,
      adsSpeedMs: Math.round((st?.adsSpeedMs ?? 220) * (this.playerHealth.exoskeletonRemainingSec > 0 ? 0.72 : 1)),
      moveSpeedRatio: moveRes.speedRatio,
      isSprinting: this.fpController.isSprinting,
      isReloading: this.reloadTimer > 0,
      leanAmount: this.fpController.leanAmount,
      laserEnabled: this.laserEnabled,
      worldCamera: this.worldCamera,
      opticZoom: st?.opticZoom ?? 1.15,
      worldRayHitDist: rayDist,
      aimSwayMult: mobMods.aimSwayMult,
      isCrouching: moveRes.isCrouching,
      strafeRatio: moveRes.strafeRatio,
      baseFov: this.settings.fov,
    });

    this.skills.update(
      dt,
      this.profile.selectedOperatorId,
      this.playerHealth,
      this.fpController.position,
      this.aiManager,
      this.physicsWorld,
      (killedAgent) => {
        this.raidKills += 1;
        if (killedAgent.archetype === 'rival_operator') this.raidOperatorKills += 1;
        if (killedAgent.archetype === 'boss_saeed') this.raidBossKills += 1;
        this.hud.pushFeed(`技能淘汰了 ${killedAgent.name}！`, 'gold');
      },
      (corpse) => this.damWorld?.containers.push(corpse),
      (msg, lv) => this.hud.pushFeed(msg, lv)
    );

    if (this.appState === 'raid' && this.damWorld && this.aiManager) {
      this.damWorld.updateWorldAnimations(dt);
      for (const u of this.damWorld.uavTerminals) {
        if (u.cooldownSec > 0) u.cooldownSec = Math.max(0, u.cooldownSec - dt);
      }
      for (const c of this.damWorld.ammoCrates) {
        if (c.cooldownSec > 0) c.cooldownSec = Math.max(0, c.cooldownSec - dt);
      }

      tickHealthEffects(this.playerHealth, dt);
      if (!this.playerHealth.alive) {
        this.completeRaid(false, '生命体征归零（头部/胸腔致命伤），未放入安全箱的物资已遗失。');
        return;
      }

      this.raidTimeRemainingSec -= dt;
      if (this.raidTimeRemainingSec <= 0) {
        this.completeRaid(false, '零号大坝行动时间耗尽，未能及时撤离 (MIA)。');
        return;
      }

      this.aiManager.update(
        dt,
        this.fpController.getEyePosition(),
        this.fpController.getCollider(),
        this.playerHealth,
        this.profile.loadout.equipment.helmet,
        this.profile.loadout.equipment.armor,
        this.skills.smokeVolumes,
        (shotEv) => {
          this.hud.triggerDamageFlash();
          if (shotEv.hitResult.blockedByArmor) {
            this.audio.playHitFeedback('armor_block');
          }
          if (!this.playerHealth.alive) {
            this.completeRaid(false, `被 ${shotEv.attackerName} 击倒淘汰`);
          }
        },
        (msg, lv) => this.hud.pushFeed(msg, lv)
      );

      this.lootUI.update(dt);

      const pPos = this.fpController.position;
      let insideExt = null;
      for (const ex of this.damWorld.extractions) {
        if (!ex.active) continue;
        const dist = Math.hypot(ex.position.x - pPos.x, ex.position.z - pPos.z) + Math.abs(ex.position.y - pPos.y) * 0.5;
        if (dist <= ex.radius) {
          if (ex.type === 'no_backpack' && this.profile.loadout.equipment.backpack !== null) continue;
          if (ex.type === 'paid' && this.profile.tekniqAlloy < (ex.costTekniq ?? 50000)) continue;
          insideExt = ex;
          break;
        }
      }

      if (insideExt) {
        if (!this.activeExtract || this.activeExtract.id !== insideExt.id) {
          this.activeExtract = { id: insideExt.id, name: insideExt.name, remainingSec: 8.0 };
        } else {
          this.activeExtract.remainingSec -= dt;
          if (this.activeExtract.remainingSec <= 0) {
            if (insideExt.type === 'paid') {
              this.profile.tekniqAlloy = Math.max(0, this.profile.tekniqAlloy - (insideExt.costTekniq ?? 50000));
            }
            this.completeRaid(true, `通过【${insideExt.name}】成功撤离零号大坝！`);
            return;
          }
        }
      } else {
        this.activeExtract = null;
      }

      if (this.mandelDecode) {
        this.mandelDecode.remainingSec -= dt;
        if (this.mandelDecode.remainingSec <= 0) {
          this.mandelDecode = null;
          if (!this.profile.discoveredRelics.includes('relic_mandel_brick')) {
            this.profile.discoveredRelics.push('relic_mandel_brick');
          }
          this.profile.tekniqAlloy += 1200000;
          this.audio.playLootReveal(6);
          this.hud.showRelicBanner('曼德尔砖破译成功 (+₮1,200,000 直接入账)', 1200000);
        }
      }
    }

    const activeWpn = this.getActiveWeaponItem();
    const interactable = this.appState === 'raid' && !overlayBlocksControl ? this.scanInteractable() : null;

    this.hud.update(dt, {
      mode: this.appState === 'range' ? 'range' : 'raid',
      raidMode: this.raidMode,
      operatorId: this.profile.selectedOperatorId,
      yawRad: this.fpController.yaw,
      playerPos: { x: this.fpController.position.x, y: this.fpController.position.y, z: this.fpController.position.z },
      raidTimeRemainingSec: this.raidTimeRemainingSec,
      health: this.playerHealth,
      helmet: this.profile.loadout.equipment.helmet,
      armor: this.profile.loadout.equipment.armor,
      stamina: this.fpController.stamina,
      maxStamina: this.fpController.maxStamina,
      weaponStats: st,
      loadedAmmoCount: activeWpn?.loadedAmmoCount ?? 0,
      loadedAmmoTplId: activeWpn?.loadedAmmoTplId ?? '',
      reserveAmmoCount: st ? this.getReserveAmmoCount(st.weaponDef.caliber) : 0,
      fireMode: this.fireMode,
      laserEnabled: this.laserEnabled,
      adsAlpha: this.viewmodel.adsAlpha,
      hipfireSpreadDeg: st?.hipfireSpreadDeg ?? 3.0,
      ultCooldown: this.skills.ultCooldown,
      tacCooldown: this.skills.tacCooldown,
      tacCharges: this.skills.tacCharges,
      maxTacCharges: this.skills.maxTacCharges,
      gadgetCooldown: this.skills.gadgetCooldown,
      gadgetCharges: this.skills.gadgetCharges,
      maxGadgetCharges: this.skills.maxGadgetCharges,
      interactPrompt: interactable?.prompt ?? null,
      extractProgress: this.activeExtract,
      mandelDecodeProgress: this.mandelDecode,
      actionProgress:
        this.reloadTimer > 0
          ? { label: '更换弹匣中...', progress01: 1 - this.reloadTimer / this.reloadDuration }
          : this.timedAction
            ? { label: this.timedAction.label, progress01: 1 - this.timedAction.remainingSec / this.timedAction.totalSec }
            : null,
      extractions: this.damWorld?.extractions ?? [],
      pois: this.damWorld?.poiList ?? [],
      rangeDummyTier: this.rangeWorld?.dummies[0]?.armorTier,
      pointerLocked: this.pointerLocked,
      showFps: this.settings.showFps,
      graphicsLabel: this.settings.graphicsQuality.toUpperCase(),
    });
  }

  private exposeDebugHandle(): void {
    (window as unknown as Record<string, unknown>).__DELTA_GAME__ = {
      getState: () => ({
        appState: this.appState,
        tekniqAlloy: this.profile.tekniqAlloy,
        operatorId: this.profile.selectedOperatorId,
        fireMode: this.fireMode,
        laserEnabled: this.laserEnabled,
        playerPos: this.fpController ? { ...this.fpController.position } : null,
        containerCount: this.damWorld?.containers.length ?? 0,
        aliveAiCount: this.aiManager?.agents.filter((a) => a.health.alive).length ?? 0,
        activeProjectiles: this.ballistics.getActiveProjectileCount(),
        lootOpen: this.lootUI.isOpen(),
        mapOpen: this.hud.isMapOpen(),
        settingsOpen: this.settingsModal.isOpen(),
        graphicsQuality: this.settings.graphicsQuality,
      }),
      teleportForQA: (x: number, y: number, z: number) => {
        this.fpController?.teleport(x, y, z, 0);
      },
      openContainerForQA: (containerId: string) => {
        const c = this.damWorld?.containers.find((x) => x.id === containerId);
        if (c) {
          this.lootUI.openOverlay(this.profile.loadout, this.profile.safeBoxWidth, this.profile.safeBoxHeight, c);
        }
      },
      triggerExtractionForQA: () => {
        if (this.appState === 'raid') {
          this.completeRaid(true, '通过【行政楼B1秘密电梯】成功撤离零号大坝！');
        }
      },
    };
  }
}

const game = new DeltaZeroDamGame();
game.init().catch((err) => {
  console.error('Failed to boot Operation Delta:', err);
  const st = document.getElementById('boot-status');
  const box = document.getElementById('boot-error');
  if (st) st.textContent = '引擎初始化失败（请检查浏览器 WebGL 支持）';
  if (box) {
    box.style.display = 'block';
    box.textContent = err instanceof Error ? err.stack || err.message : String(err);
  }
});
