import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { NavGridPathfinder } from '../src/ai/NavGridPathfinder';
import {
  ProjectileBallisticsManager,
  stepBallisticVelocityAndPos,
} from '../src/systems/ProjectileBallistics';
import { TacticalAudioEngine } from '../src/engine/ProceduralTexturesAndAudio';
import {
  buildArticulatedCharacter,
  triggerCharacterDeathImpulse,
  updateCharacterRig,
} from '../src/engine/ArticulatedCharacterBuilder';
import { disposeObjectTree } from '../src/engine/SceneDisposal';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/core/SettingsManager';
import {
  classifyZeroDamSurface,
  resolveFireModeToggle,
  settleRaidOutcome,
} from '../src/game/RaidSessionHelper';
import { createDefaultProfile } from '../src/core/StorageService';
import { WEAPON_MODS } from '../src/data/weaponsAndMods';
import { renderModSvg } from '../src/ui/ItemIconRenderer';

describe('A* NavGrid Pathfinder & Obstacle Avoidance', () => {
  it('routes cleanly around solid building walls instead of walking straight through them', () => {
    const nav = new NavGridPathfinder({
      minX: -60,
      maxX: 60,
      minZ: -60,
      maxZ: 60,
      cellSize: 4,
      obstacles: [{ minX: -20, maxX: 20, minZ: -2, maxZ: 2 }],
    });

    const path = nav.findPath({ x: 0, z: 24 }, { x: 0, z: -24 });
    expect(path.length).toBeGreaterThanOrEqual(2);
    // Every intermediate waypoint must avoid the wall strip around z=0, |x|<=20
    for (const pt of path) {
      const insideWall = Math.abs(pt.z) < 2 && Math.abs(pt.x) < 20;
      expect(insideWall).toBe(false);
    }
    // Final waypoint reaches destination
    const last = path[path.length - 1];
    expect(last.x).toBe(0);
    expect(last.z).toBe(-24);
  });

  it('routes across the Central Bridge when crossing the Zero Dam river canal', () => {
    const nav = new NavGridPathfinder({
      minX: -260,
      maxX: 260,
      minZ: -260,
      maxZ: 260,
      cellSize: 4,
      applyZeroDamCanal: true,
    });

    const path = nav.findPath({ x: 40, z: 48 }, { x: 40, z: -48 });
    expect(path.length).toBeGreaterThanOrEqual(2);
    // Path must cross z=0 either near the bridge (|x|<=14) or east ramp (|x-96|<=8)
    const crossesSafely = path.some((pt) => Math.abs(pt.x) <= 16 || Math.abs(pt.x - 96) <= 10);
    expect(crossesSafely).toBe(true);
  });

  it('carves doorway passages through walls so AI can enter buildings', () => {
    const nav = new NavGridPathfinder({
      minX: -40,
      maxX: 40,
      minZ: -40,
      maxZ: 40,
      cellSize: 2,
      obstacles: [{ minX: -38, maxX: 38, minZ: -1, maxZ: 1 }],
      carvePassages: [{ x: 0, z: 0, radius: 2.5 }],
    });

    expect(nav.isWorldBlocked(0, 0)).toBe(false);
    expect(nav.isWorldBlocked(18, 0)).toBe(true);
  });
});

describe('Physical Projectile Ballistics & Object Pools', () => {
  it('applies gravity drop and forward travel time accurately over flight', () => {
    const pos = { x: 0, y: 2.0, z: 0 };
    const vel = { x: 0, y: 0, z: -400 };
    for (let i = 0; i < 50; i++) {
      stepBallisticVelocityAndPos(pos, vel, 0.01); // 0.5s total flight
    }
    // Should travel ~180..200m forward and drop ~1.2m under 9.81 m/s^2 gravity
    expect(pos.z).toBeLessThan(-170);
    expect(pos.z).toBeGreaterThan(-205);
    expect(pos.y).toBeLessThan(1.0);
    expect(vel.y).toBeLessThan(-4.5);
  });

  it('pools tracer bolts cleanly and supports clearActive & dispose without leaking scene children', () => {
    const scene = new THREE.Scene();
    const audio = new TacticalAudioEngine();
    const mgr = new ProjectileBallisticsManager(scene, audio);

    const initialChildren = scene.children.length;
    expect(initialChildren).toBeGreaterThan(100); // 64 tracers + 48 sparks + 32 shells pre-allocated

    const ok = mgr.spawnProjectile({
      origin: new THREE.Vector3(0, 1.5, 0),
      direction: new THREE.Vector3(0, 0, -1),
      muzzleVelocity: 780,
      ammoTplId: 'ammo_556_m855',
      damageMultiplier: 1,
      bulletColor: 0xffd166,
    });
    expect(ok).toBe(true);
    expect(mgr.getActiveProjectileCount()).toBe(1);
    expect(scene.children.length).toBe(initialChildren); // Zero new meshes allocated!

    mgr.clearActive();
    expect(mgr.getActiveProjectileCount()).toBe(0);

    mgr.dispose();
    expect(scene.children.length).toBe(0);
  });
});

describe('Fire-Mode Toggle, Settings, Mod SVGs, Ragdoll & Disposal', () => {
  it('toggles auto <-> semi reliably for select-fire rifles and reports single-mode weapons cleanly', () => {
    const step1 = resolveFireModeToggle('auto', ['auto', 'semi']);
    expect(step1.nextMode).toBe('semi');
    expect(step1.changed).toBe(true);

    const step2 = resolveFireModeToggle(step1.nextMode, ['auto', 'semi']);
    expect(step2.nextMode).toBe('auto');
    expect(step2.changed).toBe(true);

    const sniper = resolveFireModeToggle('semi', ['semi']);
    expect(sniper.nextMode).toBe('semi');
    expect(sniper.changed).toBe(false);
    expect(sniper.message).toContain('单发');
  });

  it('sanitizes and clamps out-of-range settings safely', () => {
    const clean = sanitizeSettings({
      mouseSensitivity: 99,
      adsSensitivityMult: -2,
      fov: 150,
      graphicsQuality: 'ultra' as never,
      masterVolume: 5,
    });
    expect(clean.mouseSensitivity).toBe(3.0);
    expect(clean.adsSensitivityMult).toBe(0.2);
    expect(clean.fov).toBe(100);
    expect(clean.graphicsQuality).toBe(DEFAULT_SETTINGS.graphicsQuality);
    expect(clean.masterVolume).toBe(1);
  });

  it('generates valid SVG icons for every single Gunsmith weapon attachment', () => {
    const mods = Object.values(WEAPON_MODS);
    expect(mods.length).toBeGreaterThan(12);
    for (const m of mods) {
      const svg = renderModSvg(m.id, m.slot, m.tier);
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');
    }
  });

  it('applies directional ragdoll death impulse, slope grounding, and recursive GPU disposal', () => {
    const rig = buildArticulatedCharacter({ kind: 'operator', operatorId: 'direwolf' });
    updateCharacterRig(
      rig,
      { movingSpeed: 2.5, isAiming: false, isCrouching: false, isDead: false, groundSlopePitch: 0.3 },
      0.033
    );
    expect(rig.leftAnklePivot.rotation.x).not.toBe(0);

    triggerCharacterDeathImpulse(rig, { x: 0.4, y: 0, z: 1.0 });
    expect(rig.deathPitchDir).toBeLessThan(0);
    for (let i = 0; i < 20; i++) {
      updateCharacterRig(rig, { movingSpeed: 0, isAiming: false, isCrouching: false, isDead: true }, 0.033);
    }
    expect(rig.root.rotation.x).toBeLessThan(-0.9);

    const counts = disposeObjectTree(rig.root);
    expect(counts.geometriesDisposed).toBeGreaterThan(20);
    expect(counts.materialsDisposed).toBeGreaterThan(3);
  });

  it('classifies Zero Dam ground surfaces and settles raid extraction/KIA outcomes cleanly', () => {
    expect(classifyZeroDamSurface(0, 0, 120)).toBe('concrete');
    expect(classifyZeroDamSurface(-168, 0.4, 120)).toBe('metal');
    expect(classifyZeroDamSurface(-60, 0, 160)).toBe('dirt');

    const profile = createDefaultProfile();
    const summary = settleRaidOutcome({
      profile,
      extracted: false,
      mode: 'normal',
      reason: 'KIA test',
      durationSec: 120,
      kills: 2,
      operatorKills: 1,
      bossKills: 0,
      damageDealt: 420,
      medsUsed: 1,
    });
    expect(summary.extracted).toBe(false);
    expect(profile.loadout.equipment.primary1).toBeNull();
    expect(profile.missionStats.kills).toBe(2);
  });
});
