import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { LootContainerState, PlayerProfile } from '../core/types';
import { ITEM_TEMPLATES } from '../data/itemsAndLoot';
import { TacticalAIManager } from '../ai/TacticalAIManager';
import { TacticalAudioEngine } from '../engine/ProceduralTexturesAndAudio';
import { ViewmodelActionKind } from '../engine/WeaponViewmodelRig';
import { insertItemIntoGrid } from '../systems/GridInventory';
import { ComputedWeaponStats } from '../systems/GunsmithAggregator';
import { ZeroDamWorldData } from '../world/ZeroDamMapBuilder';

export interface InteractableCandidate {
  prompt: string;
  action: () => void;
}

export interface WorldInteractContext {
  playerEyePos: THREE.Vector3;
  damWorld: ZeroDamWorldData;
  profile: PlayerProfile;
  aiManager: TacticalAIManager | null;
  physicsWorld: RAPIER_NS.World | null;
  audio: TacticalAudioEngine;
  mandelDecodeActive: boolean;
  activeWeaponStats: ComputedWeaponStats | null;
  activeWeaponAmmoTplId: string | undefined;
  playViewmodelAnim: (kind: ViewmodelActionKind, dur: number) => void;
  pushFeed: (msg: string, level?: 'info' | 'alert' | 'gold') => void;
  startTimedAction: (label: string, totalSec: number, onComplete: () => void) => void;
  startZipline: (start: THREE.Vector3, end: THREE.Vector3) => void;
  startMandelDecode: () => void;
  openContainerWithLeadIn: (container: LootContainerState) => void;
}

/**
 * Scans nearby world interactables (doors, power lever, UAV terminals, ammo crates,
 * ziplines, MandelBrick decoder, and loot containers) without allocating per frame.
 */
export function findNearestWorldInteractable(ctx: WorldInteractContext): InteractableCandidate | null {
  const { playerEyePos: pos, damWorld, profile } = ctx;

  // 1. Hinged & Sliding Keycard Doors
  for (const door of damWorld.doors) {
    if (door.isOpen) continue;
    const dx = door.position.x - pos.x;
    const dz = door.position.z - pos.z;
    const dy = Math.abs(door.position.y - pos.y);
    if (dx * dx + dz * dz > 18 || dy > 2.6) continue;
    const d = Math.hypot(dx, dz) + dy;
    if (d < 4.2) {
      const unlockDoor = () => {
        door.isOpen = true;
        ctx.physicsWorld?.removeCollider(door.collider, true);
      };
      if (!door.requiredKeycardTplId) {
        return {
          prompt: `推开 ${door.name}`,
          action: () => {
            ctx.playViewmodelAnim('interact_door', 0.52);
            unlockDoor();
          },
        };
      }
      const hasKey =
        profile.loadout.safeBoxItems.some((i) => i.tplId === door.requiredKeycardTplId) ||
        profile.loadout.rigItems.some((i) => i.tplId === door.requiredKeycardTplId) ||
        profile.loadout.backpackItems.some((i) => i.tplId === door.requiredKeycardTplId);
      return {
        prompt: hasKey ? `刷卡开启 ${door.name}` : `无门卡 — 强行切割破门 ${door.name} (8.5秒高噪)`,
        action: () => {
          if (hasKey) {
            ctx.playViewmodelAnim('interact_keycard', 0.68);
            unlockDoor();
            ctx.pushFeed(`已刷卡开启 ${door.name}！`, 'gold');
          } else {
            ctx.aiManager?.notifyAcousticEvent(door.position, 110);
            ctx.playViewmodelAnim('interact_terminal', 1.2);
            ctx.startTimedAction(`强行切割破门 ${door.name}...`, 8.5, () => {
              unlockDoor();
              ctx.pushFeed(`${door.name} 已破开！`, 'gold');
            });
          }
        },
      };
    }
  }

  // 2. Power Lever (+ Parachute Supply Airdrop)
  if (!damWorld.powerLeverActivated) {
    const lp = damWorld.powerLeverPos;
    const dx = lp.x - pos.x;
    const dz = lp.z - pos.z;
    if (dx * dx + dz * dz < 14.5 && Math.abs(lp.y - pos.y) < 2.5) {
      return {
        prompt: '拉下行政楼动力总闸 (开启B1电梯 + 召唤桥梁紧急空投)',
        action: () => {
          ctx.playViewmodelAnim('interact_lever', 0.68);
          damWorld.powerLeverActivated = true;
          damWorld.triggerAirdrop();
          const elev = damWorld.extractions.find((e) => e.id === 'extract_admin_elevator');
          if (elev) elev.active = true;
          ctx.audio.playAlarmSiren();
          ctx.aiManager?.notifyAcousticEvent(lp, 180, false);
          ctx.pushFeed('【全图警报】总闸开启！B1秘密电梯激活，一架空投补给箱正降落于中央大桥！', 'alert');
        },
      };
    }
  }

  // 3. Recon UAV Terminals
  for (const uav of damWorld.uavTerminals) {
    if (uav.cooldownSec > 0) continue;
    if (uav.position.distanceToSquared(pos) < 13.0) {
      return {
        prompt: `接入 ${uav.name} (2秒破译 · 侦察全区95m敌军)`,
        action: () => {
          ctx.playViewmodelAnim('interact_terminal', 1.2);
          ctx.startTimedAction(`入侵 ${uav.name}...`, 1.8, () => {
            uav.cooldownSec = 35;
            ctx.audio.playSkillSound('sonar');
            let found = 0;
            if (ctx.aiManager) {
              for (const a of ctx.aiManager.agents) {
                if (a.health.alive && a.position.distanceTo(uav.position) <= 95) {
                  a.reconMarkedTimer = 16;
                  found++;
                }
              }
            }
            ctx.pushFeed(`【UAV情报回传】已锁定附近95米内 ${found} 名敌对目标轮廓 (持续16秒)！`, 'gold');
          });
        },
      };
    }
  }

  // 4. Tactical Ammo Supply Crates
  for (const crate of damWorld.ammoCrates) {
    if (crate.cooldownSec > 0) continue;
    if (crate.position.distanceToSquared(pos) < 13.0) {
      return {
        prompt: `开启 ${crate.name} (补充45发主武器备弹)`,
        action: () => {
          ctx.playViewmodelAnim('interact_loot', 0.52);
          crate.cooldownSec = 45;
          const ammoId = ctx.activeWeaponAmmoTplId || ctx.activeWeaponStats?.weaponDef.defaultAmmoTplId || 'ammo_556_m855';
          const rigTpl = profile.loadout.equipment.chestRig ? ITEM_TEMPLATES[profile.loadout.equipment.chestRig.tplId] : null;
          if (rigTpl) {
            insertItemIntoGrid(rigTpl.gridWidth || 4, rigTpl.gridHeight || 3, profile.loadout.rigItems, {
              uid: `sup_${Date.now()}`,
              tplId: ammoId,
              x: 0,
              y: 0,
              rotated: false,
              stackCount: 45,
              searched: true,
            });
          }
          ctx.audio.playReload();
          ctx.pushFeed(`已从 ${crate.name} 补充 45 发备弹入胸挂！`, 'info');
        },
      };
    }
  }

  // 5. Ziplines / Ascenders
  for (const zl of damWorld.ziplines) {
    if (zl.start.distanceToSquared(pos) < 14.5) {
      return {
        prompt: `搭乘战术滑索：${zl.label}`,
        action: () => {
          ctx.playViewmodelAnim('interact_zipline', 1.45);
          ctx.startZipline(zl.start, zl.end);
          ctx.pushFeed(`正在滑索机动：${zl.label}`, 'info');
        },
      };
    }
  }

  // 6. MandelBrick Decoder
  if (!ctx.mandelDecodeActive) {
    const mp = damWorld.mandelDecoderPos;
    const dx = mp.x - pos.x;
    const dz = mp.z - pos.z;
    if (dx * dx + dz * dz < 16.0) {
      const hasMandel =
        profile.loadout.backpackItems.some((i) => i.tplId === 'relic_mandel_brick') ||
        profile.loadout.safeBoxItems.some((i) => i.tplId === 'relic_mandel_brick');
      if (hasMandel) {
        return {
          prompt: '将曼德尔砖插入破译台 (坚守25秒直接锁入安全收藏)',
          action: () => {
            ctx.playViewmodelAnim('interact_terminal', 1.0);
            ctx.startMandelDecode();
            ctx.audio.playAlarmSiren();
            ctx.aiManager?.notifyAcousticEvent(mp, 210, false);
            ctx.pushFeed('【全图广播】曼德尔砖破译已启动！坚守变电站25秒！', 'alert');
          },
        };
      }
    }
  }

  // 7. Loot Containers (nearest within 3.6m)
  let bestC: LootContainerState | null = null;
  let bestD = 3.6;
  for (const c of damWorld.containers) {
    const dx = c.position.x - pos.x;
    const dz = c.position.z - pos.z;
    if (dx * dx + dz * dz > 14.0) continue;
    if (c.lockedDoorId) {
      const door = damWorld.doors.find((dr) => dr.id === c.lockedDoorId);
      if (door && !door.isOpen) continue;
    }
    const d = Math.hypot(dx, dz) + Math.abs(c.position.y - pos.y) * 0.7;
    if (d < bestD) {
      bestD = d;
      bestC = c;
    }
  }
  if (bestC) {
    const targetContainer = bestC;
    return {
      prompt: `搜索 ${targetContainer.name}`,
      action: () => {
        targetContainer.openedOnce = true;
        ctx.playViewmodelAnim('interact_loot', 0.45);
        ctx.openContainerWithLeadIn(targetContainer);
      },
    };
  }

  return null;
}
