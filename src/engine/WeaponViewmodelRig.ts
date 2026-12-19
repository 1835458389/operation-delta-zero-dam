import * as THREE from 'three';
import { WeaponModSlotMap } from '../core/types';
import { computeWeaponStats, normalizeWeaponMods } from '../systems/GunsmithAggregator';
import { ProceduralTextureFactory } from './ProceduralTexturesAndAudio';
import { disposeObjectTree } from './SceneDisposal';

export interface BuiltWeaponResult {
  group: THREE.Group;
  muzzlePoint: THREE.Object3D;
  ejectionPortPoint: THREE.Object3D;
  laserOrigin: THREE.Object3D;
  magazineMesh: THREE.Object3D | null;
  chargingHandleMesh: THREE.Mesh | null;
  leftArmGroup: THREE.Group | null;
  rightArmGroup: THREE.Group | null;
  leftArmRestPos: THREE.Vector3;
  leftArmRestRot: THREE.Euler;
  aimAnchorLocal: THREE.Vector3;
  hasLaser: boolean;
  opticStyle: 'iron' | 'reddot' | 'holo' | 'acog4x' | 'sniper6x';
}

export type ViewmodelActionKind =
  | 'reload'
  | 'med_syringe'
  | 'med_bandage'
  | 'armor_plate'
  | 'skill_bow'
  | 'skill_launcher'
  | 'skill_throw'
  | 'skill_deploy'
  | 'interact_keycard'
  | 'interact_door'
  | 'interact_lever'
  | 'interact_terminal'
  | 'interact_zipline'
  | 'interact_loot'
  | 'interact_hand';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function damp(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-dt * rate));
}

function safeGunmetalPbr(texFactory: ProceduralTextureFactory, hex: string): { map?: THREE.Texture; bumpMap?: THREE.Texture } {
  if (typeof texFactory?.getGunmetalPbr === 'function') {
    return texFactory.getGunmetalPbr(hex);
  }
  return {};
}

function safeFabricPbr(texFactory: ProceduralTextureFactory, base: string, accent: string): { map?: THREE.Texture; bumpMap?: THREE.Texture } {
  if (typeof texFactory?.getTacticalFabricPbr === 'function') {
    return texFactory.getTacticalFabricPbr(base, accent);
  }
  return {};
}

function safeWoodPbr(texFactory: ProceduralTextureFactory): { map?: THREE.Texture; bumpMap?: THREE.Texture } {
  if (typeof texFactory?.getWoodPbr === 'function') {
    return texFactory.getWoodPbr();
  }
  return {};
}

export function buildModularWeaponMesh(
  weaponId: string,
  mods: WeaponModSlotMap | undefined,
  texFactory: ProceduralTextureFactory,
  includeArms = false,
  detailLevel: 'high' | 'low' = 'high'
): BuiltWeaponResult {
  const isHi = detailLevel === 'high';
  const stats = computeWeaponStats(weaponId, mods);
  const resolved = normalizeWeaponMods(weaponId, mods);
  const def = stats.weaponDef;

  const root = new THREE.Group();

  const recHex = def.bodyStyle === 'scar' ? '#bfa77e' : def.bodyStyle === 'awm' ? '#4a5f4c' : '#3a424d';
  const recPbr = safeGunmetalPbr(texFactory, recHex);
  const darkPbr = safeGunmetalPbr(texFactory, '#2b313a');
  const woodPbr = safeWoodPbr(texFactory);

  const receiverMat = new THREE.MeshStandardMaterial({
    color: def.bodyStyle === 'scar' ? 0xd2be99 : def.bodyStyle === 'awm' ? 0x566f58 : 0x4b5563,
    map: recPbr.map ?? null,
    bumpMap: isHi ? recPbr.bumpMap ?? null : null,
    bumpScale: 0.004,
    roughness: 0.36,
    metalness: 0.72,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x323944,
    map: darkPbr.map ?? null,
    bumpMap: isHi ? darkPbr.bumpMap ?? null : null,
    bumpScale: 0.004,
    roughness: 0.3,
    metalness: 0.84,
  });
  const gunSteelMat = new THREE.MeshStandardMaterial({
    color: 0x525b68,
    map: darkPbr.map ?? null,
    roughness: 0.24,
    metalness: 0.9,
  });
  const polymerMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    bumpMap: isHi ? darkPbr.bumpMap ?? null : null,
    bumpScale: 0.003,
    roughness: 0.68,
    metalness: 0.16,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x8a5b39,
    map: woodPbr.map ?? null,
    bumpMap: isHi ? woodPbr.bumpMap ?? null : null,
    bumpScale: 0.006,
    roughness: 0.56,
    metalness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0x10e8a8,
    emissive: 0x098f68,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.4,
  });
  const glassTintMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.25,
    roughness: 0.08,
    metalness: 0.85,
    transparent: true,
    opacity: 0.42,
  });

  const isPistol = def.slotType === 'sidearm';
  const isSniper = def.category === 'sniper' || def.category === 'dmr';
  const isSmg = def.category === 'smg';

  // Sculpted Upper & Lower Receiver
  const recLen = isPistol ? 0.22 : isSniper ? 0.36 : isSmg ? 0.24 : 0.31;
  const recH = isPistol ? 0.04 : 0.064;
  const recW = isPistol ? 0.031 : 0.042;

  const upperRec = new THREE.Mesh(new THREE.BoxGeometry(recW, isHi ? recH * 0.62 : recH, recLen), receiverMat);
  upperRec.position.set(0, isHi ? 0.026 : 0.015, 0);
  root.add(upperRec);

  if (isHi) {
    const lowerRec = new THREE.Mesh(new THREE.BoxGeometry(recW * 0.92, recH * 0.52, recLen * 0.86), darkMetalMat);
    lowerRec.position.set(0, -0.008, 0.012);
    root.add(lowerRec);

    if (!isPistol) {
      const magwell = new THREE.Mesh(new THREE.BoxGeometry(recW * 1.06, 0.032, 0.072), darkMetalMat);
      magwell.position.set(0, -0.028, -0.052);
      const ejPort = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.018, 0.062), gunSteelMat);
      ejPort.position.set(recW * 0.505, 0.026, -0.015);
      const deflector = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.018, 0.016), receiverMat);
      deflector.position.set(recW * 0.52, 0.026, 0.025);
      deflector.rotation.y = 0.45;
      root.add(magwell, ejPort, deflector);
    }
  }

  const ejectionPortPoint = new THREE.Object3D();
  ejectionPortPoint.position.set(recW * 0.56, 0.028, -0.015);
  root.add(ejectionPortPoint);

  // Reciprocating Left-Side Charging Handle
  const chargingHandleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.011, 0.022), gunSteelMat);
  chargingHandleMesh.position.set(isPistol ? -0.017 : -0.03, isPistol ? 0.03 : 0.033, isPistol ? 0.03 : -0.042);
  root.add(chargingHandleMesh);

  // Sculpted Top Picatinny Rail (batched into 1 InstancedMesh in high detail!)
  if (!isPistol) {
    const railLen = recLen + 0.16;
    const railBase = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.009, railLen), darkMetalMat);
    railBase.position.set(0, 0.05, -0.068);
    root.add(railBase);
    if (isHi) {
      const toothCount = Math.floor(railLen / 0.022);
      const teethInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.027, 0.005, 0.009), gunSteelMat, toothCount);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < toothCount; i++) {
        m4.makeTranslation(0, 0.0555, -0.068 - railLen * 0.47 + i * 0.022);
        teethInst.setMatrixAt(i, m4);
      }
      root.add(teethInst);
    }
  }

  // Handguard & Barrel Assembly
  const barrelLen = isPistol ? 0.14 : isSniper ? 0.54 : isSmg ? 0.18 : 0.35;
  const hgLen = isPistol ? 0 : isSniper ? 0.28 : isSmg ? 0.14 : 0.23;
  if (hgLen > 0) {
    const hgMat = def.bodyStyle === 'ak' || def.bodyStyle === 'svd' ? woodMat : receiverMat;
    const hgZ = -recLen * 0.5 - hgLen * 0.5;
    const hgCore = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.048, hgLen), hgMat);
    hgCore.position.set(0, 0.017, hgZ);
    root.add(hgCore);

    if (isHi) {
      const lowerRail = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.008, hgLen * 0.92), darkMetalMat);
      lowerRail.position.set(0, -0.009, hgZ);
      const ventsInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.042, 0.009, 0.024), polymerMat, 4);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < 4; i++) {
        m4.makeTranslation(0, 0.022, hgZ + hgLen * 0.34 - i * (hgLen * 0.22));
        ventsInst.setMatrixAt(i, m4);
      }
      const gasBlock = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.032, 0.024), gunSteelMat);
      gasBlock.position.set(0, 0.026, -recLen * 0.5 - hgLen - 0.015);
      root.add(lowerRail, ventsInst, gasBlock);
    }
  }

  // Heavy Rifled Barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.0115, barrelLen, isHi ? 14 : 8), gunSteelMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.021, -recLen * 0.5 - barrelLen * 0.5);
  root.add(barrel);

  let muzzleZ = -recLen * 0.5 - barrelLen;
  if (def.integralSuppressed) {
    const intSup = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.022, 0.29, isHi ? 16 : 8), darkMetalMat);
    intSup.rotation.x = Math.PI / 2;
    intSup.position.set(0, 0.021, -recLen * 0.5 - 0.19);
    root.add(intSup);
    if (isHi) {
      for (const rz of [-0.1, -0.18, -0.26]) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0025, 6, 16), gunSteelMat);
        collar.position.set(0, 0.021, -recLen * 0.5 + rz);
        root.add(collar);
      }
    }
    muzzleZ = -recLen * 0.5 - 0.34;
  }

  // Pistol Grip
  const gripZ = isPistol ? 0.055 : 0.095;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.105, 0.042), polymerMat);
  grip.position.set(0, -0.062, gripZ);
  grip.rotation.x = 0.28;
  root.add(grip);

  if (isHi) {
    const gripSpine = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.088, 0.014), darkMetalMat);
    gripSpine.position.set(0, -0.062, gripZ + 0.018);
    gripSpine.rotation.x = 0.28;
    const trigGuard = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.005, 0.048), darkMetalMat);
    trigGuard.position.set(0, -0.036, gripZ - 0.045);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.02, 0.006), gunSteelMat);
    trigger.position.set(0, -0.022, gripZ - 0.04);
    trigger.rotation.x = 0.3;
    root.add(gripSpine, trigGuard, trigger);
  }

  // Sculpted Tactical Stock
  if (!isPistol) {
    const stockLen = isSmg ? 0.19 : 0.24;
    const stockMat = def.bodyStyle === 'ak' ? woodMat : polymerMat;
    if (isHi) {
      const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, stockLen * 0.72, 12), gunSteelMat);
      bufferTube.rotation.x = Math.PI / 2;
      bufferTube.position.set(0, 0.022, recLen * 0.5 + stockLen * 0.34);
      const stockCheek = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.044, stockLen * 0.65), stockMat);
      stockCheek.position.set(0, 0.018, recLen * 0.5 + stockLen * 0.58);
      const stockStrut = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.065, stockLen * 0.45), stockMat);
      stockStrut.position.set(0, -0.018, recLen * 0.5 + stockLen * 0.65);
      stockStrut.rotation.x = -0.35;
      const buttPad = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.105, 0.018), darkMetalMat);
      buttPad.position.set(0, -0.006, recLen * 0.5 + stockLen * 0.92);
      root.add(bufferTube, stockCheek, stockStrut, buttPad);
    } else {
      const stockSimple = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.074, stockLen), stockMat);
      stockSimple.position.set(0, -0.004, recLen * 0.5 + stockLen * 0.45);
      root.add(stockSimple);
    }
  }

  // 1. MAGAZINE MOD (with sculpted ribs / curvature)
  const magModId = resolved.magazine;
  const magZ = isPistol ? 0.055 : -0.052;
  let magazineMesh: THREE.Object3D | null = null;
  if (magModId === 'mag_drum60') {
    const drumGrp = new THREE.Group();
    drumGrp.position.set(0, -0.075, magZ);
    const drumTower = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.05, 0.048), darkMetalMat);
    drumTower.position.y = 0.04;
    const drumBody = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.048, 20), polymerMat);
    drumBody.rotation.x = Math.PI / 2;
    const drumHub = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.054, 14), gunSteelMat);
    drumHub.rotation.x = Math.PI / 2;
    drumGrp.add(drumTower, drumBody, drumHub);
    root.add(drumGrp);
    magazineMesh = drumGrp;
  } else if (magModId === 'mag_ext45') {
    const magGrp = new THREE.Group();
    magGrp.position.set(0, -0.102, magZ - 0.012);
    magGrp.rotation.x = def.bodyStyle === 'ak' ? -0.22 : -0.1;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.027, 0.175, 0.052), polymerMat);
    const floorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.016, 0.058), darkMetalMat);
    floorPlate.position.y = -0.088;
    const rib1 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.054), gunSteelMat);
    rib1.position.y = -0.03;
    const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.054), gunSteelMat);
    rib2.position.y = 0.02;
    magGrp.add(body, floorPlate, rib1, rib2);
    root.add(magGrp);
    magazineMesh = magGrp;
  } else {
    const magGrp = new THREE.Group();
    const mH = isSniper ? 0.072 : 0.125;
    magGrp.position.set(0, -0.072, magZ);
    magGrp.rotation.x = def.bodyStyle === 'ak' ? -0.2 : -0.06;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.025, mH, 0.048), darkMetalMat);
    const floorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.029, 0.012, 0.054), gunSteelMat);
    floorPlate.position.y = -mH * 0.5;
    magGrp.add(body, floorPlate);
    root.add(magGrp);
    magazineMesh = magGrp;
  }

  // 2. MUZZLE MOD
  const muzzleModId = resolved.muzzle;
  if (!def.integralSuppressed && muzzleModId !== 'muzzle_none') {
    if (muzzleModId === 'muzzle_suppressor' || muzzleModId === 'muzzle_heavy_suppressor') {
      const supMat =
        muzzleModId === 'muzzle_heavy_suppressor'
          ? new THREE.MeshStandardMaterial({ color: 0x9b8c70, map: recPbr.map ?? null, roughness: 0.34, metalness: 0.72 })
          : darkMetalMat;
      const sup = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.02, 0.185, 16), supMat);
      sup.rotation.x = Math.PI / 2;
      sup.position.set(0, 0.021, muzzleZ - 0.088);
      root.add(sup);
      for (const rz of [-0.04, -0.09, -0.14]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0022, 6, 16), gunSteelMat);
        ring.position.set(0, 0.021, muzzleZ + rz);
        root.add(ring);
      }
      muzzleZ -= 0.185;
    } else if (muzzleModId === 'muzzle_brake') {
      const brake = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.026, 0.062), gunSteelMat);
      brake.position.set(0, 0.021, muzzleZ - 0.03);
      const port1 = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.012, 0.012), polymerMat);
      port1.position.set(0, 0.021, muzzleZ - 0.02);
      const port2 = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.012, 0.012), polymerMat);
      port2.position.set(0, 0.021, muzzleZ - 0.042);
      root.add(brake, port1, port2);
      muzzleZ -= 0.062;
    }
  } else if (!def.integralSuppressed && !isPistol) {
    // Standard birdcage flash hider
    const flashHider = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.012, 0.045, 12), gunSteelMat);
    flashHider.rotation.x = Math.PI / 2;
    flashHider.position.set(0, 0.021, muzzleZ - 0.02);
    root.add(flashHider);
    muzzleZ -= 0.042;
  }

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.021, muzzleZ - 0.02);
  root.add(muzzlePoint);

  // 3. FOREGRIP MOD
  const gripModId = resolved.foregrip;
  if (!isPistol && gripModId !== 'grip_none') {
    const fgZ = -recLen * 0.5 - 0.095;
    const fgMount = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.012, 0.056), darkMetalMat);
    fgMount.position.set(0, -0.016, fgZ);
    root.add(fgMount);
    if (gripModId === 'grip_angled') {
      const ag = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.028, 0.088), polymerMat);
      ag.position.set(0, -0.028, fgZ);
      ag.rotation.x = 0.25;
      root.add(ag);
    } else {
      const vgLen = gripModId === 'grip_rk2' ? 0.105 : 0.082;
      const vgMat = gripModId === 'grip_rk2' ? gunSteelMat : polymerMat;
      const vg = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, vgLen, 12), vgMat);
      vg.position.set(0, -0.022 - vgLen * 0.5, fgZ);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 12), darkMetalMat);
      cap.position.set(0, -0.022 - vgLen, fgZ);
      root.add(vg, cap);
    }
  }

  // 4. TACTICAL LASER MOD (PEQ-15)
  const laserOrigin = new THREE.Object3D();
  const hasLaser = resolved.tactical === 'tac_laser_green';
  if (hasLaser) {
    const peq = new THREE.Mesh(
      new THREE.BoxGeometry(0.036, 0.022, 0.076),
      new THREE.MeshStandardMaterial({ color: 0x625a48, map: recPbr.map ?? null, roughness: 0.48, metalness: 0.35 })
    );
    peq.position.set(0.033, 0.024, -recLen * 0.5 - 0.068);
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 10), darkMetalMat);
    dial.position.set(0.033, 0.038, -recLen * 0.5 - 0.055);
    const emitterDot = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 8), new THREE.MeshBasicMaterial({ color: 0x10ff88 }));
    emitterDot.position.set(0.037, 0.025, -recLen * 0.5 - 0.108);
    root.add(peq, dial, emitterDot);
    laserOrigin.position.copy(emitterDot.position);
  } else {
    laserOrigin.position.set(0.03, 0.02, muzzleZ);
  }
  root.add(laserOrigin);

  // 5. OPTIC MOD & OPTICAL AIM ANCHOR
  const opticId = resolved.optic;
  let opticStyle: 'iron' | 'reddot' | 'holo' | 'acog4x' | 'sniper6x' = 'iron';
  let aimAnchorLocal = new THREE.Vector3(0, isPistol ? 0.048 : 0.082, -0.04);

  if (opticId === 'optic_reddot') {
    opticStyle = 'reddot';
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.017, 0.058), darkMetalMat);
    base.position.set(0, 0.065, -0.03);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0045, 10, 18, Math.PI), gunSteelMat);
    arch.position.set(0, 0.077, -0.03);
    const tint = new THREE.Mesh(new THREE.CircleGeometry(0.018, 16), glassTintMat);
    tint.position.set(0, 0.084, -0.032);
    const lens = new THREE.Mesh(
      new THREE.PlaneGeometry(0.032, 0.032),
      new THREE.MeshBasicMaterial({ map: texFactory.getReticleTexture('reddot'), transparent: true, depthWrite: false, side: THREE.DoubleSide })
    );
    lens.position.set(0, 0.087, -0.03);
    root.add(base, arch, tint, lens);
    aimAnchorLocal = new THREE.Vector3(0, 0.087, -0.03);
  } else if (opticId === 'optic_holo') {
    opticStyle = 'holo';
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.04, 0.074), gunSteelMat);
    leftWall.position.set(-0.019, 0.084, -0.035);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.04, 0.074), gunSteelMat);
    rightWall.position.set(0.019, 0.084, -0.035);
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.007, 0.074), gunSteelMat);
    topBar.position.set(0, 0.104, -0.035);
    const bottomDeck = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.015, 0.088), darkMetalMat);
    bottomDeck.position.set(0, 0.064, -0.042);
    const batteryBox = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.044, 10), polymerMat);
    batteryBox.rotation.z = Math.PI / 2;
    batteryBox.position.set(0, 0.075, -0.074);
    const tint = new THREE.Mesh(new THREE.PlaneGeometry(0.031, 0.028), glassTintMat);
    tint.position.set(0, 0.085, -0.037);
    const lens = new THREE.Mesh(
      new THREE.PlaneGeometry(0.03, 0.03),
      new THREE.MeshBasicMaterial({ map: texFactory.getReticleTexture('holo'), transparent: true, depthWrite: false, side: THREE.DoubleSide })
    );
    lens.position.set(0, 0.085, -0.035);
    root.add(leftWall, rightWall, topBar, bottomDeck, batteryBox, tint, lens);
    aimAnchorLocal = new THREE.Vector3(0, 0.085, -0.035);
  } else if (opticId === 'optic_acog4x') {
    opticStyle = 'acog4x';
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.018, 0.084), darkMetalMat);
    mount.position.set(0, 0.068, -0.02);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.019, 0.145, 18), gunSteelMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.095, -0.025);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.021, 0.04, 18), gunSteelMat);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(0, 0.095, -0.095);
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.014, 10), darkMetalMat);
    turret.position.set(0, 0.116, -0.02);
    const fiber = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.075, 8), accentMat);
    fiber.rotation.x = Math.PI / 2;
    fiber.position.set(0, 0.118, -0.055);
    const frontGlass = new THREE.Mesh(new THREE.CircleGeometry(0.022, 16), glassTintMat);
    frontGlass.rotation.y = Math.PI;
    frontGlass.position.set(0, 0.095, -0.116);
    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.018, 20),
      new THREE.MeshBasicMaterial({ map: texFactory.getReticleTexture('acog4x'), transparent: true, depthWrite: false, side: THREE.DoubleSide })
    );
    lens.position.set(0, 0.095, 0.048);
    root.add(mount, tube, bell, turret, fiber, frontGlass, lens);
    aimAnchorLocal = new THREE.Vector3(0, 0.095, 0.025);
  } else if (opticId === 'optic_sniper6x') {
    opticStyle = 'sniper6x';
    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.018, 0.13), darkMetalMat);
    mount.position.set(0, 0.068, -0.035);
    for (const rz of [-0.08, 0.01]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.0055, 8, 18), gunSteelMat);
      ring.position.set(0, 0.102, rz);
      root.add(ring);
    }
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.25, 20), darkMetalMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.102, -0.04);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.022, 0.085, 20), gunSteelMat);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(0, 0.102, -0.15);
    const topTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.022, 12), gunSteelMat);
    topTurret.position.set(0, 0.128, -0.04);
    const sideTurret = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 12), gunSteelMat);
    sideTurret.rotation.z = Math.PI / 2;
    sideTurret.position.set(0.028, 0.102, -0.04);
    const frontGlass = new THREE.Mesh(new THREE.CircleGeometry(0.027, 18), glassTintMat);
    frontGlass.rotation.y = Math.PI;
    frontGlass.position.set(0, 0.102, -0.193);
    const lens = new THREE.Mesh(
      new THREE.CircleGeometry(0.02, 20),
      new THREE.MeshBasicMaterial({ map: texFactory.getReticleTexture('sniper6x'), transparent: true, depthWrite: false, side: THREE.DoubleSide })
    );
    lens.position.set(0, 0.102, 0.086);
    root.add(mount, tube, bell, topTurret, sideTurret, frontGlass, lens);
    aimAnchorLocal = new THREE.Vector3(0, 0.102, 0.04);
  } else {
    const rearLeft = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.018, 0.015), gunSteelMat);
    rearLeft.position.set(-0.008, isPistol ? 0.045 : 0.074, 0.08);
    const rearRight = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.018, 0.015), gunSteelMat);
    rearRight.position.set(0.008, isPistol ? 0.045 : 0.074, 0.08);
    const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.022, 0.008), accentMat);
    frontPost.position.set(0, isPistol ? 0.045 : 0.075, -recLen * 0.5 - (isPistol ? 0.04 : 0.16));
    root.add(rearLeft, rearRight, frontPost);
    aimAnchorLocal = new THREE.Vector3(0, isPistol ? 0.047 : 0.076, 0.04);
  }

  // Sleek Sculpted Articulated First-Person Arms & Tactical Carbon-Knuckle Gloves
  let leftArmGroup: THREE.Group | null = null;
  let rightArmGroup: THREE.Group | null = null;
  const handZ = isPistol ? 0.05 : -recLen * 0.5 - 0.085;
  const leftArmRestPos = new THREE.Vector3(-0.008, -0.032, handZ);
  const leftArmRestRot = new THREE.Euler(0, 0, 0);

  if (includeArms) {
    const sleevePbr = safeFabricPbr(texFactory, '#353e4a', '#232a34');
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x3b4452,
      map: sleevePbr.map ?? null,
      bumpMap: sleevePbr.bumpMap ?? null,
      bumpScale: 0.005,
      roughness: 0.82,
      metalness: 0.06,
    });
    const cuffMat = new THREE.MeshStandardMaterial({ color: 0x20262f, roughness: 0.5, metalness: 0.45 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.62, metalness: 0.18 });
    const knuckleMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.35, metalness: 0.65 });

    // Right Arm (Trigger Hand tucked cleanly around pistol grip)
    rightArmGroup = new THREE.Group();
    const rightForearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.27, 8, 12), sleeveMat);
    rightForearm.position.set(0.078, -0.145, 0.245);
    rightForearm.rotation.set(1.25, 0.18, 0);
    const rightCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.033, 0.035, 12), cuffMat);
    rightCuff.position.set(0.032, -0.098, 0.145);
    rightCuff.rotation.set(1.25, 0.18, 0);
    const rightPalm = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.052, 0.064), gloveMat);
    rightPalm.position.set(0.008, -0.066, gripZ);
    const rKnuckle = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.015, 0.022), knuckleMat);
    rKnuckle.position.set(0.012, -0.042, gripZ - 0.012);
    const rThumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.028, 4, 8), gloveMat);
    rThumb.rotation.x = Math.PI / 2;
    rThumb.position.set(-0.016, -0.042, gripZ - 0.012);
    rightArmGroup.add(rightForearm, rightCuff, rightPalm, rKnuckle, rThumb);
    root.add(rightArmGroup);

    // Left Arm (Sleek Support Hand with Articulated Fingers & Low-Profile Tactical Watch)
    leftArmGroup = new THREE.Group();
    leftArmGroup.position.copy(leftArmRestPos);
    leftArmGroup.rotation.copy(leftArmRestRot);

    const leftPalm = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.034, 0.066), gloveMat);
    const lThumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.03, 4, 8), gloveMat);
    lThumb.rotation.set(1.3, 0, -0.45);
    lThumb.position.set(0.02, 0.02, -0.006);
    for (let f = 0; f < 3; f++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0068, 0.026, 4, 8), gloveMat);
      finger.position.set(-0.022, 0.008, -0.022 + f * 0.018);
      finger.rotation.z = 0.25;
      leftArmGroup.add(finger);
    }
    const lKnuckle = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.052), knuckleMat);
    lKnuckle.position.set(-0.023, -0.004, -0.004);
    const wristStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.03, 0.034, 12), cuffMat);
    wristStrap.rotation.set(1.28, -0.42, 0);
    wristStrap.position.set(-0.038, -0.028, 0.058);
    const watchBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.009, 12), knuckleMat);
    watchBezel.position.set(-0.036, -0.012, 0.056);
    const watchFace = new THREE.Mesh(new THREE.CircleGeometry(0.012, 12), accentMat);
    watchFace.rotation.x = -Math.PI / 2;
    watchFace.position.set(-0.036, -0.007, 0.056);
    const leftForearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.34, 8, 12), sleeveMat);
    leftForearm.position.set(-0.112, -0.095, isPistol ? 0.14 : 0.185);
    leftForearm.rotation.set(1.28, -0.46, 0);

    leftArmGroup.add(leftPalm, lThumb, lKnuckle, wristStrap, watchBezel, watchFace, leftForearm);
    root.add(leftArmGroup);
  }

  return {
    group: root,
    muzzlePoint,
    ejectionPortPoint,
    laserOrigin,
    magazineMesh,
    chargingHandleMesh,
    leftArmGroup,
    rightArmGroup,
    leftArmRestPos,
    leftArmRestRot,
    aimAnchorLocal,
    hasLaser,
    opticStyle,
  };
}

export function buildRelicInspectModel(
  inspectType: 'heart_of_africa' | 'mandel_brick' | 'gold_tank' | 'quantum_core' | 'radar'
): THREE.Group {
  const group = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffc13b, roughness: 0.2, metalness: 0.94 });
  const crimsonCrystal = new THREE.MeshStandardMaterial({
    color: 0xff1e38,
    emissive: 0x7f0d1b,
    emissiveIntensity: 0.8,
    roughness: 0.08,
    metalness: 0.35,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({ color: 0x353d48, roughness: 0.28, metalness: 0.88 });

  if (inspectType === 'heart_of_africa') {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 1), crimsonCrystal);
    const cradle = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.009, 10, 28), goldMat);
    cradle.rotation.x = Math.PI / 2;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.03, 12), titaniumMat);
    collar.position.y = -0.06;
    group.add(gem, cradle, collar);
  } else if (inspectType === 'mandel_brick') {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), titaniumMat);
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.072, 0),
      new THREE.MeshStandardMaterial({ color: 0x0dd39e, emissive: 0x0a6c52, roughness: 0.15, metalness: 0.6 })
    );
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.126, 0.02, 0.126), goldMat);
    group.add(frame, core, trim);
  } else if (inspectType === 'gold_tank') {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.11), goldMat);
    const turret = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.08), goldMat);
    turret.position.set(0.01, 0.045, 0);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.15, 10), goldMat);
    barrel.rotation.z = Math.PI / 2;
    barrel.position.set(0.11, 0.046, 0);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.018, 0.14), titaniumMat);
    base.position.y = -0.034;
    group.add(hull, turret, barrel, base);
  } else {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.09, 0.12), titaniumMat);
    const disk = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.02, 18), crimsonCrystal);
    disk.position.set(0, 0.052, 0);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.006, 8, 20), goldMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.052;
    group.add(chassis, disk, rim);
  }

  return group;
}

function isOneHandedAction(kind: ViewmodelActionKind): boolean {
  return (
    kind === 'med_syringe' ||
    kind === 'skill_throw' ||
    kind === 'interact_keycard' ||
    kind === 'interact_door' ||
    kind === 'interact_lever' ||
    kind === 'interact_terminal' ||
    kind === 'interact_zipline' ||
    kind === 'interact_loot' ||
    kind === 'interact_hand'
  );
}

function buildActionPropModel(kind: ViewmodelActionKind): THREE.Group {
  const grp = new THREE.Group();
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2c343f, roughness: 0.35, metalness: 0.8 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x22272f, roughness: 0.65 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x36404d, roughness: 0.8 });

  if (kind === 'med_syringe') {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.11, 10), darkMetal);
    const fluid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.06, 10),
      new THREE.MeshBasicMaterial({ color: 0x10e8a8 })
    );
    fluid.position.y = 0.01;
    const plunger = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 8), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    plunger.position.y = -0.055;
    plunger.name = 'animSubPart';
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.035, 6), new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
    tip.position.y = 0.068;
    grp.add(barrel, fluid, plunger, tip);
  } else if (kind === 'interact_keycard') {
    const card = new THREE.Mesh(
      new THREE.BoxGeometry(0.068, 0.005, 0.095),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.6 })
    );
    const chip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.007, 0.018), new THREE.MeshBasicMaterial({ color: 0x10e8a8 }));
    chip.position.set(0, 0.002, -0.022);
    grp.add(card, chip);
  } else if (kind === 'interact_terminal') {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.08), darkMetal);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.058), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = 0.007;
    grp.add(pad, screen);
  } else if (kind === 'interact_zipline') {
    const clamp = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.01, 8, 14), darkMetal);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 8), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    handle.rotation.z = Math.PI / 2;
    handle.position.y = -0.04;
    grp.add(clamp, handle);
  } else if (kind === 'skill_throw') {
    const frag = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), new THREE.MeshStandardMaterial({ color: 0x3f4e3a, roughness: 0.6 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.005, 6, 14), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    ring.rotation.x = Math.PI / 2;
    grp.add(frag, ring);
  } else if (!isOneHandedAction(kind)) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.28, 6, 8), sleeveMat);
    arm.position.set(-0.08, -0.14, 0.14);
    arm.rotation.set(1.15, -0.25, 0);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.075), gloveMat);
    hand.position.set(0, -0.02, 0);
    grp.add(arm, hand);

    if (kind === 'med_bandage') {
      const pouch = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.08, 0.05),
        new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.65 })
      );
      const cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.015, 0.055), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.05, 0.055), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      grp.add(pouch, cross1, cross2);
    } else if (kind === 'armor_plate') {
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.2, 0.028),
        new THREE.MeshStandardMaterial({ color: 0x262c35, roughness: 0.45, metalness: 0.7 })
      );
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.015, 0.032), new THREE.MeshBasicMaterial({ color: 0x0dd39e }));
      grp.add(plate, stripe);
    } else if (kind === 'skill_bow') {
      const limb = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.014, 8, 24, Math.PI * 0.9), darkMetal);
      limb.rotation.z = -Math.PI * 0.45;
      const arrow = new THREE.Mesh(
        new THREE.CylinderGeometry(0.006, 0.006, 0.44, 6),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
      );
      arrow.rotation.x = Math.PI / 2;
      arrow.position.set(0.04, 0.02, -0.05);
      arrow.name = 'animSubPart';
      grp.add(limb, arrow);
    } else if (kind === 'skill_launcher') {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.16), darkMetal);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.02, 0.03), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      glow.position.set(0, 0.04, -0.06);
      grp.add(pod, glow);
    } else if (kind === 'skill_deploy') {
      const rArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.28, 6, 8), sleeveMat);
      rArm.position.set(0.16, -0.14, 0.14);
      rArm.rotation.set(1.15, 0.25, 0);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.06), darkMetal);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.015, 0.065), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
      grp.add(rArm, bar, trim);
    }
  }
  return grp;
}

export class WeaponViewmodelRig {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.03, 10);

  private weaponPivot = new THREE.Group();
  private recoilPivot = new THREE.Group();
  private currentWeaponGroup: THREE.Group | null = null;
  private builtInfo: BuiltWeaponResult | null = null;
  private magBasePos = new THREE.Vector3();
  private magBaseRot = new THREE.Euler();
  private chargeBasePos = new THREE.Vector3();
  private muzzleLight: THREE.PointLight;
  private muzzleFlashMesh: THREE.Mesh;

  private laserLine: THREE.Line;
  private laserDot: THREE.Mesh;

  private inspectGroup: THREE.Group | null = null;
  private inspectTimer = 0;

  private actionState: {
    kind: ViewmodelActionKind;
    elapsed: number;
    duration: number;
    oneHanded: boolean;
    propGroup: THREE.Group | null;
  } | null = null;

  public adsAlpha = 0;
  private sprintAlpha = 0;
  private crouchAlpha = 0;
  private moveBobWeight = 0;
  private strafeTilt = 0;
  private equipAlpha = 1;
  private landSpringPos = 0;
  private landSpringVel = 0;
  private microToggleTimer = 0;
  private microToggleKind: 'firemode' | 'laser' = 'firemode';

  private recoilZ = 0;
  private recoilPitch = 0;
  private recoilRoll = 0;
  private swayX = 0;
  private swayY = 0;
  private rotSwayX = 0;
  private rotSwayY = 0;
  private bobPhase = 0;
  private muzzleFlashTimer = 0;

  // Scratch vectors to avoid per-frame allocations
  private readonly _hipPos = new THREE.Vector3();
  private readonly _adsPos = new THREE.Vector3();
  private readonly _handOffMag = new THREE.Vector3();
  private readonly _handOnBolt = new THREE.Vector3();
  private readonly _armTarget = new THREE.Vector3();
  private readonly _laserOriginW = new THREE.Vector3();
  private readonly _laserFwd = new THREE.Vector3();
  private readonly _laserEndW = new THREE.Vector3();

  constructor(private texFactory: ProceduralTextureFactory, private worldScene: THREE.Scene) {
    this.scene.add(new THREE.AmbientLight(0xdce6f2, 1.05));
    const key = new THREE.DirectionalLight(0xfff4e0, 1.75);
    key.position.set(1.2, 2.0, 1.5);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.95);
    rim.position.set(-1.5, 0.8, -1.0);
    this.scene.add(rim);

    this.weaponPivot.add(this.recoilPivot);
    this.scene.add(this.weaponPivot);

    this.muzzleLight = new THREE.PointLight(0xffb74d, 0, 5);
    this.scene.add(this.muzzleLight);

    const flashGeo = new THREE.OctahedronGeometry(0.042, 0);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9 });
    this.muzzleFlashMesh = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlashMesh.visible = false;
    this.recoilPivot.add(this.muzzleFlashMesh);

    const laserGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -5)]);
    const laserMat = new THREE.LineBasicMaterial({ color: 0x10ff88, transparent: true, opacity: 0.55 });
    this.laserLine = new THREE.Line(laserGeo, laserMat);
    this.laserLine.visible = false;
    this.worldScene.add(this.laserLine);

    this.laserDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x33ff99 })
    );
    this.laserDot.visible = false;
    this.worldScene.add(this.laserDot);
  }

  public setEnvironmentMap(envMap: THREE.Texture | null): void {
    this.scene.environment = envMap;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  equipWeapon(weaponId: string, mods?: WeaponModSlotMap): void {
    this.clearActionProp();
    if (this.currentWeaponGroup) {
      this.recoilPivot.remove(this.currentWeaponGroup);
      disposeObjectTree(this.currentWeaponGroup);
    }
    this.builtInfo = buildModularWeaponMesh(weaponId, mods, this.texFactory, true);
    this.currentWeaponGroup = this.builtInfo.group;
    if (this.builtInfo.magazineMesh) {
      this.magBasePos.copy(this.builtInfo.magazineMesh.position);
      this.magBaseRot.copy(this.builtInfo.magazineMesh.rotation);
    }
    if (this.builtInfo.chargingHandleMesh) {
      this.chargeBasePos.copy(this.builtInfo.chargingHandleMesh.position);
    }
    this.recoilPivot.add(this.currentWeaponGroup);
    this.muzzleFlashMesh.position.copy(this.builtInfo.muzzlePoint.position);
    this.equipAlpha = 0;
  }

  private clearActionProp(): void {
    if (this.actionState?.propGroup) {
      this.actionState.propGroup.parent?.remove(this.actionState.propGroup);
      disposeObjectTree(this.actionState.propGroup);
    }
    this.actionState = null;
  }

  playActionAnimation(kind: ViewmodelActionKind, durationSec = 1.2): void {
    this.clearActionProp();
    const oneHanded = kind !== 'reload' && isOneHandedAction(kind);
    let propGroup: THREE.Group | null = null;
    if (kind !== 'reload') {
      propGroup = buildActionPropModel(kind);
      if (oneHanded && this.builtInfo?.leftArmGroup) {
        propGroup.position.set(0.008, 0.015, -0.048);
        this.builtInfo.leftArmGroup.add(propGroup);
      } else {
        propGroup.position.set(0, -0.18, -0.32);
        this.scene.add(propGroup);
      }
    }
    this.actionState = { kind, elapsed: 0, duration: durationSec, oneHanded, propGroup };
  }

  playMicroToggle(kind: 'firemode' | 'laser'): void {
    this.microToggleKind = kind;
    this.microToggleTimer = 0.24;
  }

  notifyJump(): void {
    this.landSpringVel += 0.35;
  }

  notifyLand(impactSpeed: number): void {
    const mag = Math.min(0.9, Math.max(0.15, impactSpeed * 0.085));
    this.landSpringVel -= mag;
  }

  triggerFireKick(vertRecoil: number, horizRecoil: number): void {
    this.recoilZ = Math.min(0.088, this.recoilZ + 0.04 + vertRecoil * 0.01);
    this.recoilPitch = Math.min(0.13, this.recoilPitch + 0.024 * vertRecoil);
    this.recoilRoll += (Math.random() - 0.5) * 0.032 * horizRecoil;
    this.muzzleFlashTimer = 0.045;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI;
    this.muzzleLight.intensity = 4.6;
  }

  triggerRelicInspect(inspectType: 'heart_of_africa' | 'mandel_brick' | 'gold_tank' | 'quantum_core' | 'radar'): void {
    if (this.inspectGroup) {
      this.scene.remove(this.inspectGroup);
      disposeObjectTree(this.inspectGroup);
    }
    this.inspectGroup = buildRelicInspectModel(inspectType);
    this.inspectGroup.position.set(0, -0.06, -0.34);
    this.scene.add(this.inspectGroup);
    this.inspectTimer = 3.6;
  }

  addMouseSway(dx: number, dy: number): void {
    this.swayX = Math.max(-0.042, Math.min(0.042, this.swayX - dx * 0.00017));
    this.swayY = Math.max(-0.042, Math.min(0.042, this.swayY + dy * 0.00017));
    this.rotSwayY = Math.max(-0.068, Math.min(0.068, this.rotSwayY - dx * 0.0003));
    this.rotSwayX = Math.max(-0.058, Math.min(0.058, this.rotSwayX - dy * 0.00026));
  }

  update(
    dt: number,
    options: {
      isAiming: boolean;
      adsSpeedMs: number;
      moveSpeedRatio: number;
      isSprinting: boolean;
      isReloading: boolean;
      leanAmount: number;
      laserEnabled: boolean;
      worldCamera: THREE.PerspectiveCamera;
      opticZoom: number;
      worldRayHitDist?: number;
      aimSwayMult: number;
      isCrouching?: boolean;
      strafeRatio?: number;
      baseFov?: number;
    }
  ): void {
    const safeDt = Math.min(0.08, Math.max(0.0001, dt));
    const busyTwoHanded = (this.actionState !== null && !this.actionState.oneHanded) || this.inspectTimer > 0;
    const busyAnyAction = this.actionState !== null || this.inspectTimer > 0;

    // 1. Damped Locomotion & Handling States
    const adsRate = 1000 / Math.max(80, options.adsSpeedMs);
    const targetAds = options.isAiming && !options.isSprinting && !options.isReloading && !busyAnyAction ? 1 : 0;
    this.adsAlpha = damp(this.adsAlpha, targetAds, adsRate * 2.1, safeDt);
    this.sprintAlpha = damp(this.sprintAlpha, options.isSprinting && !busyAnyAction ? 1 : 0, 11, safeDt);
    this.crouchAlpha = damp(this.crouchAlpha, options.isCrouching ? 1 : 0, 12, safeDt);
    this.moveBobWeight = damp(this.moveBobWeight, options.moveSpeedRatio > 0.08 ? Math.min(1.2, options.moveSpeedRatio) : 0, 10, safeDt);
    this.strafeTilt = damp(this.strafeTilt, -(options.strafeRatio ?? 0) * 0.045 * (1 - this.adsAlpha * 0.7), 10, safeDt);

    if (this.equipAlpha < 1) {
      this.equipAlpha = Math.min(1, this.equipAlpha + safeDt / 0.36);
    }
    const equipDrop = (1 - easeOutBack(this.equipAlpha)) * -0.18;
    const equipRoll = (1 - smoothstep(0, 1, this.equipAlpha)) * 0.32;

    const springForce = -190 * this.landSpringPos - 22 * this.landSpringVel;
    this.landSpringVel += springForce * safeDt;
    this.landSpringPos = Math.max(-0.075, Math.min(0.04, this.landSpringPos + this.landSpringVel * safeDt));

    const baseFov = options.baseFov ?? 74;
    const zoomFov = baseFov / Math.max(1, options.opticZoom);
    const targetFov = baseFov + (zoomFov - baseFov) * this.adsAlpha;
    if (Math.abs(options.worldCamera.fov - targetFov) > 0.05) {
      options.worldCamera.fov = damp(options.worldCamera.fov, targetFov, 14, safeDt);
      options.worldCamera.updateProjectionMatrix();
    }

    this.recoilZ *= Math.exp(-safeDt * 18);
    this.recoilPitch *= Math.exp(-safeDt * 14);
    this.recoilRoll *= Math.exp(-safeDt * 14);
    this.swayX *= Math.exp(-safeDt * 10);
    this.swayY *= Math.exp(-safeDt * 10);
    this.rotSwayX *= Math.exp(-safeDt * 11);
    this.rotSwayY *= Math.exp(-safeDt * 11);

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= safeDt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashMesh.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    // 2. Smooth Lissajous Figure-8 Bob + Breathing + Sprint Stride
    this.bobPhase += safeDt * (options.isSprinting ? 12.2 : options.moveSpeedRatio > 0.08 ? 8.2 : 1.7);
    const bobScale = (1 - this.adsAlpha * 0.8) * options.aimSwayMult;
    const idleBreathY = Math.sin(this.bobPhase) * 0.0018 * (1 - Math.min(1, this.moveBobWeight)) * bobScale;
    const walkBobAmp = THREE.MathUtils.lerp(0.008, 0.019, this.sprintAlpha) * this.moveBobWeight * bobScale;
    const bobX = Math.cos(this.bobPhase) * walkBobAmp;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * -walkBobAmp * 1.1 + idleBreathY;
    const strideRoll = Math.sin(this.bobPhase) * THREE.MathUtils.lerp(0.014, 0.045, this.sprintAlpha) * this.moveBobWeight * bobScale;

    const crouchY = -0.012 * this.crouchAlpha * (1 - this.adsAlpha);
    const crouchRoll = -0.095 * this.crouchAlpha * (1 - this.adsAlpha);

    // Sleek lower-right hipfire posture keeping center sight picture unobstructed
    this._hipPos.set(
      0.175 + 0.055 * this.sprintAlpha - 0.01 * this.crouchAlpha,
      -0.185 - 0.052 * this.sprintAlpha + crouchY,
      -0.36 - 0.018 * this.sprintAlpha
    );
    const anchor = this.builtInfo?.aimAnchorLocal;
    const targetOpticalZ = this.builtInfo?.opticStyle === 'sniper6x' || this.builtInfo?.opticStyle === 'acog4x' ? -0.21 : -0.25;
    this._adsPos.set(
      -(anchor?.x ?? 0),
      -(anchor?.y ?? 0.082),
      targetOpticalZ - (anchor?.z ?? -0.04)
    );
    this._hipPos.lerp(this._adsPos, this.adsAlpha);

    // 3. Reset Left Arm, Magazine, Charging Handle before Active Action Choreography
    let actionDropY = 0;
    let actionDropX = 0;
    let actionRoll = 0;
    let actionPitch = 0;
    let actionYaw = 0;

    if (this.builtInfo?.magazineMesh) {
      this.builtInfo.magazineMesh.position.copy(this.magBasePos);
      this.builtInfo.magazineMesh.rotation.copy(this.magBaseRot);
    }
    if (this.builtInfo?.chargingHandleMesh) {
      this.builtInfo.chargingHandleMesh.position.copy(this.chargeBasePos);
    }
    if (this.builtInfo?.leftArmGroup) {
      this.builtInfo.leftArmGroup.position.copy(this.builtInfo.leftArmRestPos);
      this.builtInfo.leftArmGroup.rotation.copy(this.builtInfo.leftArmRestRot);
    }

    // Micro firemode / laser thumb flick
    if (this.microToggleTimer > 0 && this.builtInfo?.leftArmGroup) {
      this.microToggleTimer = Math.max(0, this.microToggleTimer - safeDt);
      const mp = Math.sin(((0.24 - this.microToggleTimer) / 0.24) * Math.PI);
      actionRoll += mp * (this.microToggleKind === 'laser' ? -0.14 : 0.14);
      actionPitch += mp * 0.04;
      this.builtInfo.leftArmGroup.position.y += mp * 0.025;
      this.builtInfo.leftArmGroup.position.z += mp * (this.microToggleKind === 'laser' ? -0.015 : 0.045);
    }

    if (this.actionState) {
      this.actionState.elapsed += safeDt;
      const p = Math.min(1, this.actionState.elapsed / Math.max(0.1, this.actionState.duration));
      const kind = this.actionState.kind;

      if (kind === 'reload') {
        const cantIn = smoothstep(0.0, 0.14, p) * (1 - smoothstep(0.84, 1.0, p));
        const seatBump = Math.exp(-Math.pow((p - 0.58) * 26, 2));
        const boltRack = smoothstep(0.64, 0.74, p) * (1 - smoothstep(0.76, 0.84, p));

        actionDropY = -0.055 * cantIn + 0.018 * seatBump;
        actionRoll = 0.36 * cantIn + 0.09 * seatBump - 0.28 * boltRack;
        actionPitch = -0.16 * cantIn + 0.05 * seatBump + 0.06 * boltRack;
        actionYaw = -0.12 * cantIn;

        if (this.builtInfo?.magazineMesh) {
          const dropPhase = smoothstep(0.12, 0.32, p) * (1 - smoothstep(0.42, 0.60, p));
          this.builtInfo.magazineMesh.position.y = this.magBasePos.y - dropPhase * 0.19;
          this.builtInfo.magazineMesh.position.z = this.magBasePos.z + dropPhase * 0.03;
          this.builtInfo.magazineMesh.rotation.x = this.magBaseRot.x + dropPhase * 0.22;
        }
        if (this.builtInfo?.chargingHandleMesh) {
          this.builtInfo.chargingHandleMesh.position.z = this.chargeBasePos.z + boltRack * 0.058;
        }
        if (this.builtInfo?.leftArmGroup) {
          const toMag = smoothstep(0.04, 0.18, p) * (1 - smoothstep(0.56, 0.68, p));
          const dipVest = smoothstep(0.24, 0.36, p) * (1 - smoothstep(0.44, 0.58, p));
          const toBolt = smoothstep(0.62, 0.70, p) * (1 - smoothstep(0.82, 0.94, p));
          this._handOffMag.set(-0.015, this.magBasePos.y - 0.06 - dipVest * 0.14, this.magBasePos.z + 0.02);
          this._handOnBolt.set(this.chargeBasePos.x - 0.02, this.chargeBasePos.y + 0.01, this.chargeBasePos.z + 0.02 + boltRack * 0.058);

          this._armTarget.copy(this.builtInfo.leftArmRestPos);
          if (toMag > 0.001) this._armTarget.lerp(this._handOffMag, toMag);
          if (toBolt > 0.001) this._armTarget.lerp(this._handOnBolt, toBolt);
          this.builtInfo.leftArmGroup.position.copy(this._armTarget);
          this.builtInfo.leftArmGroup.rotation.set(0.12 * toBolt, 0.22 * toMag, -0.2 * toMag);
        }
      } else if (this.actionState.oneHanded && this.builtInfo?.leftArmGroup) {
        const enterExit = smoothstep(0.0, 0.22, p) * (1 - smoothstep(0.75, 1.0, p));
        actionDropY = -0.11 * enterExit;
        actionDropX = 0.055 * enterExit;
        actionRoll = -0.26 * enterExit;
        actionPitch = -0.1 * enterExit;

        const arm = this.builtInfo.leftArmGroup;
        const reach = Math.sin(p * Math.PI);
        if (kind === 'interact_door') {
          const push = smoothstep(0.16, 0.36, p) * (1 - smoothstep(0.55, 0.9, p));
          arm.position.set(-0.14, 0.11 + push * 0.05, -0.06 - push * 0.18);
          arm.rotation.set(-0.55 * push, 0.25, -0.35 * push);
        } else if (kind === 'interact_keycard') {
          const scanHold = smoothstep(0.15, 0.32, p) * (1 - smoothstep(0.68, 0.92, p));
          arm.position.set(-0.12, 0.12 + scanHold * 0.06, -0.06 - scanHold * 0.14);
          arm.rotation.set(-0.22 * scanHold, 0.15, 0.28 * Math.sin(p * Math.PI * 2));
        } else if (kind === 'interact_lever') {
          const pull = smoothstep(0.32, 0.68, p);
          arm.position.set(-0.14, 0.22 - pull * 0.18, -0.16);
          arm.rotation.set(-0.2 + pull * 0.55, 0.1, 0);
          actionPitch -= Math.sin(pull * Math.PI) * 0.07;
        } else if (kind === 'interact_terminal') {
          const tap = Math.sin(p * Math.PI * 8) * 0.018 * enterExit;
          arm.position.set(-0.13, 0.09 + tap, -0.12);
          arm.rotation.set(-0.25, 0.25, -0.1);
        } else if (kind === 'interact_loot') {
          const snap = smoothstep(0.2, 0.45, p) * (1 - smoothstep(0.65, 0.95, p));
          arm.position.set(-0.13, 0.06 + snap * 0.09, -0.09 - snap * 0.12);
          arm.rotation.set(0.32 * snap, 0.15, 0);
        } else if (kind === 'interact_zipline') {
          arm.position.set(-0.14, 0.24 + Math.sin(p * 18) * 0.008 * enterExit, -0.05);
          arm.rotation.set(-0.45, 0.1, 0);
        } else if (kind === 'med_syringe') {
          const inject = smoothstep(0.32, 0.72, p);
          arm.position.set(-0.08, 0.04 + reach * 0.08, -0.02 + Math.sin(p * Math.PI * 2) * 0.02);
          arm.rotation.set(-0.45 + reach * 0.5, 0.2, -0.45);
          const plunger = this.actionState.propGroup?.getObjectByName('animSubPart');
          if (plunger) plunger.position.y = -0.055 + inject * 0.032;
        } else if (kind === 'skill_throw') {
          const windup = smoothstep(0.0, 0.35, p);
          const release = smoothstep(0.35, 0.65, p);
          arm.position.set(-0.16, 0.14 + windup * 0.08 - release * 0.06, 0.05 - release * 0.24);
          arm.rotation.set(0.35 * windup - 0.85 * release, 0, -0.25);
        } else {
          arm.position.set(-0.13, 0.08 + reach * 0.08, -0.08 - reach * 0.12);
          arm.rotation.set(-0.3 * reach, 0.15, 0);
        }
      } else if (this.actionState.propGroup) {
        actionDropY = -0.34 * smoothstep(0.0, 0.22, p) * (1 - smoothstep(0.82, 1.0, p));
        const prop = this.actionState.propGroup;
        const arc = Math.sin(p * Math.PI);
        if (kind === 'med_bandage') {
          prop.position.set(Math.sin(p * Math.PI * 4) * 0.055, -0.1 + arc * 0.07, -0.28);
          prop.rotation.set(0.22, Math.cos(p * Math.PI * 4) * 0.26, 0);
        } else if (kind === 'armor_plate') {
          const slide = smoothstep(0.25, 0.72, p);
          prop.position.set(0, -0.24 + slide * 0.18, -0.26 - Math.sin(p * Math.PI) * 0.03);
          prop.rotation.set(-0.25 + slide * 0.35, 0, 0);
        } else if (kind === 'skill_bow') {
          const draw = smoothstep(0.1, 0.62, p) * (1 - smoothstep(0.68, 0.78, p));
          prop.position.set(-0.08 + draw * 0.03, -0.03, -0.32);
          prop.rotation.set(0, 0.15, 0.24);
          const arrow = prop.getObjectByName('animSubPart');
          if (arrow) arrow.position.z = -0.05 + draw * 0.14;
        } else if (kind === 'skill_launcher') {
          prop.position.set(-0.1, -0.06, -0.3 + Math.sin(p * Math.PI * 6) * 0.035);
          prop.rotation.set(0.12, 0.1, 0);
        } else if (kind === 'skill_deploy') {
          const slam = smoothstep(0.25, 0.68, p);
          prop.position.set(0, -0.06 - slam * 0.14, -0.3 - slam * 0.08);
          prop.rotation.set(slam * 0.35, 0, 0);
        }
      }

      if (p >= 1) {
        this.clearActionProp();
      }
    }

    if (this.inspectTimer > 0 && this.inspectGroup) {
      this.inspectTimer -= safeDt;
      actionDropY = -0.32;
      this.inspectGroup.rotation.y += safeDt * 1.45;
      this.inspectGroup.rotation.x = Math.sin(this.inspectTimer * 2.2) * 0.25;
      if (this.inspectTimer <= 0) {
        this.scene.remove(this.inspectGroup);
        disposeObjectTree(this.inspectGroup);
        this.inspectGroup = null;
      }
    }

    this.weaponPivot.position.set(
      this._hipPos.x + bobX + this.swayX * (1 - this.adsAlpha * 0.7) + actionDropX,
      this._hipPos.y + bobY + this.swayY * (1 - this.adsAlpha * 0.7) + actionDropY + equipDrop + this.landSpringPos,
      this._hipPos.z + this.recoilZ
    );

    const sprintRotY = 0.44 * this.sprintAlpha * (1 - this.adsAlpha);
    const sprintRotX = -0.16 * this.sprintAlpha * (1 - this.adsAlpha);
    const sprintRotZ = -0.14 * this.sprintAlpha * (1 - this.adsAlpha);
    this.weaponPivot.rotation.set(
      sprintRotX + actionPitch + this.rotSwayX * (1 - this.adsAlpha * 0.7),
      sprintRotY + actionYaw + this.rotSwayY * (1 - this.adsAlpha * 0.7),
      options.leanAmount * -0.14 + sprintRotZ + crouchRoll + this.strafeTilt + strideRoll + actionRoll + equipRoll
    );

    this.recoilPivot.position.set(0, 0, this.recoilZ * 0.65);
    this.recoilPivot.rotation.set(this.recoilPitch, 0, this.recoilRoll);

    const showLaser = Boolean(
      this.builtInfo?.hasLaser &&
        options.laserEnabled &&
        this.sprintAlpha < 0.35 &&
        !options.isReloading &&
        !busyTwoHanded
    );
    if (showLaser && this.builtInfo) {
      this._laserOriginW.set(0.06, -0.05, -0.35).applyMatrix4(options.worldCamera.matrixWorld);
      this._laserFwd.set(0, 0, -1).applyQuaternion(options.worldCamera.quaternion).normalize();
      const dist = Math.min(48, options.worldRayHitDist ?? 48);
      this._laserEndW.copy(options.worldCamera.position).addScaledVector(this._laserFwd, dist);

      const posAttr = this.laserLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(0, this._laserOriginW.x, this._laserOriginW.y, this._laserOriginW.z);
      posAttr.setXYZ(1, this._laserEndW.x, this._laserEndW.y, this._laserEndW.z);
      posAttr.needsUpdate = true;
      this.laserLine.visible = true;

      this.laserDot.position.copy(this._laserEndW).addScaledVector(this._laserFwd, -0.04);
      this.laserDot.visible = dist < 47;
    } else {
      this.laserLine.visible = false;
      this.laserDot.visible = false;
    }
  }

  dispose(): void {
    this.clearActionProp();
    if (this.currentWeaponGroup) {
      disposeObjectTree(this.currentWeaponGroup);
      this.currentWeaponGroup = null;
    }
    this.worldScene.remove(this.laserLine);
    this.worldScene.remove(this.laserDot);
    disposeObjectTree(this.laserLine);
    disposeObjectTree(this.laserDot);
  }
}
