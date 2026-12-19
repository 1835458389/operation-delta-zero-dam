import * as THREE from 'three';
import { BodyPartId, OperatorId, WeaponModSlotMap } from '../core/types';
import { ProceduralTextureFactory } from './ProceduralTexturesAndAudio';
import { buildModularWeaponMesh } from './WeaponViewmodelRig';

export type CharacterVisualPreset =
  | { kind: 'operator'; operatorId: OperatorId }
  | { kind: 'guard' }
  | { kind: 'boss_guard' }
  | { kind: 'boss_saeed' }
  | { kind: 'rival_operator' };

export interface CharacterAnimInput {
  movingSpeed: number; // m/s
  isAiming: boolean;
  isCrouching: boolean;
  isDead: boolean;
  turnVelocity?: number; // rad/s angular turn speed for head-lead & torso bank
  actionPose?: 'none' | 'heal' | 'loot' | 'throw';
  isShowcase?: boolean;
  groundSlopePitch?: number; // rad pitch for slope/stair foot grounding
}

export interface CharacterRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  waistPivot: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  leftAnklePivot: THREE.Group;
  rightLegPivot: THREE.Group;
  rightKneePivot: THREE.Group;
  rightAnklePivot: THREE.Group;
  weaponSocket: THREE.Group;
  hitboxes: THREE.Mesh[];
  reconHighlightMesh: THREE.LineSegments;
  droneGroup?: THREE.Group;
  droneRotors: THREE.Object3D[];
  walkPhase: number;
  flinchTimer: number;
  deathAlpha: number;
  // Momentum-driven ragdoll death impulse state
  deathPitchDir: number;
  deathRollDir: number;
  deathTwistDir: number;
  deathVelY: number;
  deathFallOffset: number;
  // Biomechanical damping & secondary motion state
  idleTime: number;
  moveBlend: number;
  aimBlend: number;
  crouchBlend: number;
  actionPoseBlend: number;
  fireKickTimer: number;
  flourishTimer: number;
  gazeTargetYaw: number;
  gazeTargetPitch: number;
  gazeYaw: number;
  gazePitch: number;
  nextGazeChange: number;
}

export function triggerCharacterFireKick(rig: CharacterRig): void {
  rig.fireKickTimer = 0.14;
}

export function triggerCharacterFlourish(rig: CharacterRig): void {
  rig.flourishTimer = 0.95;
}

/**
 * Sets momentum-driven ragdoll fall direction based on incoming shot direction in local character space.
 */
export function triggerCharacterDeathImpulse(
  rig: CharacterRig,
  worldHitDir?: { x: number; y: number; z: number }
): void {
  if (!worldHitDir) {
    rig.deathPitchDir = -1.28;
    rig.deathRollDir = (Math.random() - 0.5) * 0.45;
    rig.deathTwistDir = (Math.random() - 0.5) * 0.5;
    rig.deathVelY = 1.6;
    return;
  }
  const yaw = rig.root.rotation.y;
  const c = Math.cos(-yaw);
  const s = Math.sin(-yaw);
  const localX = worldHitDir.x * c - worldHitDir.z * s;
  const localZ = worldHitDir.x * s + worldHitDir.z * c;
  // Forward is -Z, so bullet traveling +Z knocks character backward (-X pitch)
  rig.deathPitchDir = localZ >= 0 ? -1.36 : 1.32;
  rig.deathRollDir = THREE.MathUtils.clamp(-localX * 0.9, -0.7, 0.7);
  rig.deathTwistDir = THREE.MathUtils.clamp(localX * 0.7, -0.65, 0.65);
  rig.deathVelY = 1.85;
}

function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-dt * rate));
}

function hexString(n: number): string {
  return `#${n.toString(16).padStart(6, '0')}`;
}

export function buildArticulatedCharacter(
  preset: CharacterVisualPreset,
  options?: {
    agentId?: string;
    weaponId?: string;
    weaponMods?: WeaponModSlotMap;
    texFactory?: ProceduralTextureFactory;
    detailLevel?: 'hero' | 'field';
  }
): CharacterRig {
  const isHero = (options?.detailLevel ?? (preset.kind === 'operator' ? 'hero' : 'field')) === 'hero';
  const root = new THREE.Group();

  let suitColor = 0x2f3742;
  let vestColor = 0x222933;
  let helmColor = 0x29313d;
  let accentColor = 0x0dd39e;
  const padColor = 0x1b2027;

  if (preset.kind === 'operator') {
    if (preset.operatorId === 'direwolf') {
      suitColor = 0x31363f;
      vestColor = 0x22262e;
      helmColor = 0x262c35;
      accentColor = 0xef4444;
    } else if (preset.operatorId === 'stinger') {
      suitColor = 0x29413c;
      vestColor = 0x1f2f2c;
      helmColor = 0x2b453f;
      accentColor = 0x10e8a8;
    } else if (preset.operatorId === 'luna') {
      suitColor = 0x283447;
      vestColor = 0x1f2836;
      helmColor = 0x2a374c;
      accentColor = 0x38bdf8;
    } else {
      suitColor = 0x423d31;
      vestColor = 0x2c2921;
      helmColor = 0x38342a;
      accentColor = 0xf59e0b;
    }
  } else if (preset.kind === 'boss_saeed') {
    suitColor = 0x271d20;
    vestColor = 0x8a2222;
    helmColor = 0x991b1b;
    accentColor = 0xfbbf24;
  } else if (preset.kind === 'boss_guard') {
    suitColor = 0x362b2b;
    vestColor = 0x4e2020;
    helmColor = 0x342828;
    accentColor = 0xef4444;
  } else if (preset.kind === 'rival_operator') {
    suitColor = 0x273340;
    vestColor = 0x1c252f;
    helmColor = 0x222c37;
    accentColor = 0x38bdf8;
  } else {
    suitColor = 0x64624c;
    vestColor = 0x454937;
    helmColor = 0x4f5440;
    accentColor = 0xf59e0b;
  }

  const tf = options?.texFactory;
  const fabricPbr = typeof tf?.getTacticalFabricPbr === 'function' ? tf.getTacticalFabricPbr(hexString(suitColor), hexString(vestColor)) : null;
  const kevlarPbr = typeof tf?.getCarbonKevlarPbr === 'function' ? tf.getCarbonKevlarPbr() : null;

  const suitMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: fabricPbr?.map ?? null,
    bumpMap: isHero ? fabricPbr?.bumpMap ?? null : null,
    bumpScale: 0.008,
    roughness: 0.82,
    metalness: 0.06,
  });
  if (!fabricPbr) suitMat.color.setHex(suitColor);

  const vestMat = new THREE.MeshStandardMaterial({
    color: vestColor,
    bumpMap: isHero ? kevlarPbr?.bumpMap ?? null : null,
    bumpScale: 0.007,
    roughness: 0.56,
    metalness: 0.28,
  });
  const helmMat = new THREE.MeshStandardMaterial({
    color: helmColor,
    map: kevlarPbr?.map ?? null,
    bumpMap: isHero ? kevlarPbr?.bumpMap ?? null : null,
    bumpScale: 0.006,
    roughness: 0.36,
    metalness: 0.5,
  });
  const padMat = new THREE.MeshStandardMaterial({
    color: padColor,
    roughness: 0.52,
    metalness: 0.35,
  });
  const metalHardwareMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    roughness: 0.28,
    metalness: 0.86,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.65,
    roughness: 0.22,
    metalness: 0.45,
  });
  const visorLensMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.35,
    roughness: 0.12,
    metalness: 0.88,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc2987e, roughness: 0.78 });
  const pouchMat = new THREE.MeshStandardMaterial({
    color: 0x333b46,
    bumpMap: isHero ? fabricPbr?.bumpMap ?? null : null,
    bumpScale: 0.005,
    roughness: 0.76,
  });

  // Pelvis Pivot (y = 0.88 standing)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.88, 0);
  root.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.11, isHero ? 14 : 8), padMat);
  belt.scale.set(1.12, 1, 0.78);
  belt.castShadow = isHero;
  pelvis.add(belt);

  if (isHero) {
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.055, 0.03), metalHardwareMat);
    buckle.position.set(0, 0, -0.148);
    const dumpPouch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.065), pouchMat);
    dumpPouch.position.set(-0.15, -0.04, 0.1);
    pelvis.add(buckle, dumpPouch);
  }

  // Multi-joint Legs: Hip -> Knee -> Ankle -> Tactical Combat Boot
  const buildLeg = (side: -1 | 1): { legPivot: THREE.Group; kneePivot: THREE.Group; anklePivot: THREE.Group } => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.115, -0.02, 0);
    pelvis.add(legPivot);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.25, isHero ? 8 : 4, isHero ? 12 : 8), suitMat);
    thigh.position.set(0, -0.205, 0);
    thigh.castShadow = true;
    legPivot.add(thigh);

    if (isHero) {
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 12), padMat);
      strap.position.set(0, -0.2, 0);
      const holster = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.15, 0.11), padMat);
      holster.position.set(side * 0.07, -0.2, 0);
      const magSub = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.08, 0.05), pouchMat);
      magSub.position.set(side * 0.095, -0.2, -0.01);
      legPivot.add(strap, holster, magSub);
    }

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.41, 0);
    legPivot.add(kneePivot);

    const kneeShell = new THREE.Mesh(new THREE.SphereGeometry(0.064, isHero ? 10 : 6, isHero ? 8 : 6), padMat);
    kneeShell.scale.set(0.95, 1.08, 0.65);
    kneeShell.position.set(0, 0, -0.052);
    kneePivot.add(kneeShell);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.24, isHero ? 8 : 4, isHero ? 12 : 8), suitMat);
    shin.position.set(0, -0.2, 0.01);
    shin.castShadow = isHero;
    kneePivot.add(shin);

    const anklePivot = new THREE.Group();
    anklePivot.position.set(0, -0.395, 0);
    kneePivot.add(anklePivot);

    const bootUpper = new THREE.Mesh(new THREE.BoxGeometry(0.106, 0.095, 0.22), padMat);
    bootUpper.position.set(0, -0.006, -0.048);
    anklePivot.add(bootUpper);

    if (isHero) {
      const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.114, 0.028, 0.255), metalHardwareMat);
      bootSole.position.set(0, -0.044, -0.062);
      const bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.054, 10, 8), padMat);
      bootToe.scale.set(0.96, 0.68, 1.1);
      bootToe.position.set(0, -0.022, -0.14);
      anklePivot.add(bootSole, bootToe);
    }

    return { legPivot, kneePivot, anklePivot };
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Two-Segment Spine: Waist -> Upper Torso
  const waistPivot = new THREE.Group();
  waistPivot.position.set(0, 0.05, 0);
  pelvis.add(waistPivot);

  const abdomen = new THREE.Mesh(new THREE.CylinderGeometry(0.178, 0.165, 0.21, isHero ? 14 : 8), suitMat);
  abdomen.scale.set(1.12, 1, 0.78);
  abdomen.position.y = 0.09;
  waistPivot.add(abdomen);

  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.16, 0);
  waistPivot.add(torsoPivot);

  const chestCore = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.178, 0.34, isHero ? 14 : 8), vestMat);
  chestCore.scale.set(1.18, 1, 0.74);
  chestCore.position.y = 0.19;
  chestCore.castShadow = true;
  torsoPivot.add(chestCore);

  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.28, 0.052), vestMat);
  frontPlate.position.set(0, 0.21, -0.145);
  const chestBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.022, 0.014), accentMat);
  chestBeacon.position.set(0, 0.298, -0.186);
  torsoPivot.add(frontPlate, chestBeacon);

  if (isHero) {
    const adminPanel = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.075, 0.026), padMat);
    adminPanel.position.set(0, 0.295, -0.172);
    torsoPivot.add(adminPanel);
    for (const px of [-0.084, 0, 0.084]) {
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.115, 0.048), pouchMat);
      pouch.position.set(px, 0.125, -0.178);
      const magTop = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.034, 0.026), metalHardwareMat);
      magTop.position.set(px, 0.192, -0.178);
      torsoPivot.add(pouch, magTop);
    }
    for (const sx of [-0.115, 0.115]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.04, 0.26), padMat);
      strap.position.set(sx, 0.36, 0.0);
      torsoPivot.add(strap);
    }
    const radio = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.125, 0.042), padMat);
    radio.position.set(-0.18, 0.21, -0.095);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.28, 6), metalHardwareMat);
    antenna.position.set(-0.18, 0.41, -0.095);
    const packSub = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.05), vestMat);
    packSub.position.set(0, 0.11, 0.245);
    torsoPivot.add(radio, antenna, packSub);
  }

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.33, 0.13), pouchMat);
  pack.position.set(0, 0.19, 0.17);
  torsoPivot.add(pack);

  // Sculpted Head, Helmet & Tactical Goggles
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.41, 0);
  torsoPivot.add(headPivot);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.076, 0.095, 8), skinMat);
  neck.position.y = 0.025;
  headPivot.add(neck);

  const headSkull = new THREE.Mesh(new THREE.SphereGeometry(0.114, isHero ? 16 : 10, isHero ? 14 : 8), skinMat);
  headSkull.scale.set(0.93, 1.07, 1.0);
  headSkull.position.y = 0.145;
  headSkull.castShadow = true;
  headPivot.add(headSkull);

  if (isHero) {
    const neckGaiter = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.082, 0.06, 12), padMat);
    neckGaiter.position.y = 0.015;
    const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3 });
    const irisMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.2 });
    for (const ex of [-0.036, 0.036]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), eyeWhiteMat);
      eye.position.set(ex, 0.156, -0.098);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.007, 6, 6), irisMat);
      pupil.position.set(ex, 0.156, -0.109);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.009, 0.016), padMat);
      brow.position.set(ex, 0.172, -0.104);
      headPivot.add(eye, pupil, brow);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.032, 6), skinMat);
    nose.rotation.x = -Math.PI * 0.4;
    nose.position.set(0, 0.142, -0.112);
    const respVent = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.024, 10), metalHardwareMat);
    respVent.rotation.x = Math.PI / 2;
    respVent.position.set(0, 0.112, -0.112);
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.044, 0.024), metalHardwareMat);
    shroud.position.set(0, 0.228, -0.128);
    const boomMic = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 6), metalHardwareMat);
    boomMic.rotation.set(0.2, 0, 1.1);
    boomMic.position.set(-0.085, 0.118, -0.075);
    headPivot.add(neckGaiter, nose, respVent, shroud, boomMic);
    for (const es of [-1, 1]) {
      const arcRail = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.028, 0.125), padMat);
      arcRail.position.set(es * 0.136, 0.195, -0.005);
      const earCup = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.042, 0.036, 12), padMat);
      earCup.rotation.z = Math.PI / 2;
      earCup.position.set(es * 0.132, 0.142, 0.012);
      headPivot.add(arcRail, earCup);
    }
  }

  const mask = new THREE.Mesh(
    new THREE.SphereGeometry(0.119, isHero ? 14 : 8, isHero ? 10 : 6, 0, Math.PI * 2, Math.PI * 0.54, Math.PI * 0.46),
    padMat
  );
  mask.position.y = 0.14;
  headPivot.add(mask);

  const helmetDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.138, isHero ? 18 : 10, isHero ? 14 : 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    helmMat
  );
  helmetDome.scale.set(1.02, 0.96, 1.08);
  helmetDome.position.set(0, 0.176, 0.006);
  helmetDome.castShadow = true;
  headPivot.add(helmetDome);

  const visorLens = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.044, 0.028), visorLensMat);
  visorLens.position.set(0, 0.162, -0.12);
  headPivot.add(visorLens);
  if (isHero) {
    const goggleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.172, 0.056, 0.034), padMat);
    goggleFrame.position.set(0, 0.162, -0.114);
    headPivot.add(goggleFrame);
  }

  // Multi-joint Arms: Shoulder -> Elbow -> Forearm -> Sculpted Gloved Hand (L1=0.25, L2=0.26)
  const buildArm = (side: -1 | 1): { armPivot: THREE.Group; elbowPivot: THREE.Group } => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.22, 0.31, 0);
    torsoPivot.add(armPivot);

    const shoulderPad = new THREE.Mesh(new THREE.SphereGeometry(0.072, isHero ? 12 : 6, isHero ? 10 : 6), vestMat);
    shoulderPad.scale.set(1.04, 0.94, 1.05);
    armPivot.add(shoulderPad);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.18, isHero ? 8 : 4, isHero ? 12 : 8), suitMat);
    upperArm.position.set(0, -0.125, 0);
    armPivot.add(upperArm);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -0.25, 0);
    armPivot.add(elbowPivot);

    if (isHero) {
      const elbowPad = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), padMat);
      elbowPad.position.set(0, 0, 0.02);
      elbowPivot.add(elbowPad);
    }

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.185, isHero ? 8 : 4, isHero ? 12 : 8), suitMat);
    forearm.position.set(0, -0.13, 0);
    elbowPivot.add(forearm);

    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.074, 0.072), padMat);
    glove.position.set(0, -0.25, -0.008);
    elbowPivot.add(glove);

    if (isHero) {
      const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.044, 0.038), padMat);
      fingers.position.set(0, -0.282, -0.03);
      fingers.rotation.x = 0.45;
      elbowPivot.add(fingers);
    }

    return { armPivot, elbowPivot };
  };
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Operator / Boss Signature Tactical Sculptures
  let droneGroup: THREE.Group | undefined;
  const droneRotors: THREE.Object3D[] = [];

  if (preset.kind === 'operator') {
    if (preset.operatorId === 'direwolf') {
      for (const nx of [-0.066, -0.026, 0.026, 0.066]) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.072, 10), metalHardwareMat);
        tube.rotation.x = Math.PI / 2;
        tube.position.set(nx, 0.228, -0.165);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.012, 8), accentMat);
        lens.rotation.y = Math.PI;
        lens.position.set(nx, 0.228, -0.202);
        headPivot.add(tube, lens);
      }
      for (const side of [-1, 1]) {
        const leg = side < 0 ? leftLeg.legPivot : rightLeg.legPivot;
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.34, 0.036), metalHardwareMat);
        strut.position.set(side * 0.09, -0.22, 0);
        const trim = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.14, 0.014), accentMat);
        trim.position.set(side * 0.092, -0.22, -0.015);
        leg.add(strut, trim);
      }
      const wristPod = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.056, 0.125), metalHardwareMat);
      wristPod.position.set(-0.042, -0.14, -0.02);
      leftArm.elbowPivot.add(wristPod);
    } else if (preset.operatorId === 'stinger') {
      for (const vx of [-0.05, 0, 0.05]) {
        const vial = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.095, 10), accentMat);
        vial.position.set(vx, 0.24, -0.186);
        torsoPivot.add(vial);
      }
      const uavFrame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.055), vestMat);
      uavFrame.position.set(0, 0.21, 0.25);
      const uavCore = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.065, 14), accentMat);
      uavCore.rotation.x = Math.PI / 2;
      uavCore.position.set(0, 0.21, 0.26);
      torsoPivot.add(uavFrame, uavCore);
    } else if (preset.operatorId === 'luna') {
      const bowGroup = new THREE.Group();
      bowGroup.position.set(0.02, 0.21, 0.25);
      bowGroup.rotation.z = -0.45;
      const bowCurve = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.016, 10, 24, Math.PI * 0.9), metalHardwareMat);
      bowCurve.rotation.z = -Math.PI * 0.45;
      const bowString = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.62, 6), accentMat);
      bowString.position.x = -0.08;
      bowGroup.add(bowCurve, bowString);
      torsoPivot.add(bowGroup);
      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.034, 0.42, 12), pouchMat);
      quiver.position.set(-0.1, 0.23, 0.22);
      quiver.rotation.z = 0.28;
      torsoPivot.add(quiver);
    } else if (preset.operatorId === 'shepherd') {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.038, 10, 18), vestMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.365, 0.005);
      torsoPivot.add(collar);
      for (const sx of [-1, 1]) {
        const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.098, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), vestMat);
        pauldron.scale.set(0.85, 1.05, 1.12);
        pauldron.position.set(sx * 0.245, 0.315, 0);
        pauldron.rotation.z = -sx * 0.42;
        const idStripe = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.075, 0.095), accentMat);
        idStripe.position.set(sx * 0.295, 0.3, 0);
        torsoPivot.add(pauldron, idStripe);
      }

      droneGroup = new THREE.Group();
      droneGroup.position.set(0.55, 1.78, -0.05);
      const dBody = new THREE.Mesh(new THREE.OctahedronGeometry(0.105, 1), metalHardwareMat);
      const dEye = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), accentMat);
      dEye.position.z = -0.085;
      droneGroup.add(dBody, dEye);
      for (const [rx, rz] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.014, 0.02), vestMat);
        arm.position.set(rx * 0.5, 0.02, rz * 0.5);
        arm.rotation.y = Math.atan2(rz, rx);
        const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.007, 0.02), accentMat);
        rotor.position.set(rx, 0.04, rz);
        droneGroup.add(arm, rotor);
        droneRotors.push(rotor);
      }
      root.add(droneGroup);
    }
  } else if (preset.kind === 'boss_saeed') {
    const cape = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.9, 0.032),
      new THREE.MeshStandardMaterial({ color: 0x6b1218, roughness: 0.88 })
    );
    cape.position.set(0, -0.08, 0.22);
    cape.rotation.x = 0.12;
    torsoPivot.add(cape);
    const crownMask = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.05), accentMat);
    crownMask.position.set(0, 0.145, -0.12);
    headPivot.add(crownMask);
  } else if (preset.kind === 'rival_operator') {
    const nvgBar = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.032, 0.055), metalHardwareMat);
    nvgBar.position.set(0, 0.228, -0.155);
    headPivot.add(nvgBar);
  }

  const weaponSocket = new THREE.Group();
  weaponSocket.position.set(0.04, 0.15, -0.27);
  torsoPivot.add(weaponSocket);

  if (options?.weaponId && options.texFactory) {
    const built = buildModularWeaponMesh(options.weaponId, options.weaponMods, options.texFactory, false, isHero ? 'high' : 'low');
    built.group.scale.setScalar(1.04);
    weaponSocket.add(built.group);
  } else {
    const fallbackGun = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.65), padMat);
    weaponSocket.add(fallbackGun);
  }

  // Joint-Accurate Invisible Anatomical Raycast Hitboxes (All 7 BodyPartIds preserved!)
  const hitboxes: THREE.Mesh[] = [];
  const hbMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const addHb = (parent: THREE.Object3D, part: BodyPartId, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hbMat);
    m.position.set(x, y, z);
    m.userData = { agentId: options?.agentId ?? '', part };
    parent.add(m);
    hitboxes.push(m);
  };

  addHb(headPivot, 'head', 0.30, 0.32, 0.30, 0, 0.15, 0);
  addHb(torsoPivot, 'thorax', 0.48, 0.38, 0.32, 0, 0.21, 0);
  addHb(waistPivot, 'stomach', 0.42, 0.24, 0.30, 0, 0.08, 0);
  addHb(leftArm.armPivot, 'leftArm', 0.17, 0.28, 0.18, 0, -0.12, 0);
  addHb(leftArm.elbowPivot, 'leftArm', 0.16, 0.30, 0.18, 0, -0.14, 0);
  addHb(rightArm.armPivot, 'rightArm', 0.17, 0.28, 0.18, 0, -0.12, 0);
  addHb(rightArm.elbowPivot, 'rightArm', 0.16, 0.30, 0.18, 0, -0.14, 0);
  addHb(leftLeg.legPivot, 'leftLeg', 0.20, 0.42, 0.22, 0, -0.21, 0);
  addHb(leftLeg.kneePivot, 'leftLeg', 0.18, 0.42, 0.22, 0, -0.21, 0);
  addHb(rightLeg.legPivot, 'rightLeg', 0.20, 0.42, 0.22, 0, -0.21, 0);
  addHb(rightLeg.kneePivot, 'rightLeg', 0.18, 0.42, 0.22, 0, -0.21, 0);

  const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(0.75, 1.85, 0.75));
  const reconHighlightMesh = new THREE.LineSegments(
    boxGeo,
    new THREE.LineBasicMaterial({ color: 0xef4444, depthTest: false, transparent: true, opacity: 0.94 })
  );
  reconHighlightMesh.position.set(0, 0.94, 0);
  reconHighlightMesh.renderOrder = 999;
  reconHighlightMesh.visible = false;
  root.add(reconHighlightMesh);

  return {
    root,
    pelvis,
    waistPivot,
    torsoPivot,
    headPivot,
    leftArmPivot: leftArm.armPivot,
    leftElbowPivot: leftArm.elbowPivot,
    rightArmPivot: rightArm.armPivot,
    rightElbowPivot: rightArm.elbowPivot,
    leftLegPivot: leftLeg.legPivot,
    leftKneePivot: leftLeg.kneePivot,
    leftAnklePivot: leftLeg.anklePivot,
    rightLegPivot: rightLeg.legPivot,
    rightKneePivot: rightLeg.kneePivot,
    rightAnklePivot: rightLeg.anklePivot,
    weaponSocket,
    hitboxes,
    reconHighlightMesh,
    droneGroup,
    droneRotors,
    walkPhase: Math.random() * Math.PI * 2,
    flinchTimer: 0,
    deathAlpha: 0,
    deathPitchDir: -1.25,
    deathRollDir: 0.2,
    deathTwistDir: 0.15,
    deathVelY: 0,
    deathFallOffset: 0,
    idleTime: Math.random() * 6,
    moveBlend: 0,
    aimBlend: 0,
    crouchBlend: 0,
    actionPoseBlend: 0,
    fireKickTimer: 0,
    flourishTimer: 0,
    gazeTargetYaw: 0,
    gazeTargetPitch: 0,
    gazeYaw: 0,
    gazePitch: 0,
    nextGazeChange: 1.4 + Math.random() * 1.5,
  };
}

// Pre-allocated scratch math objects for zero-GC IK solving
const _ikToTarget = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikBendDir = new THREE.Vector3();
const _ikElbowPos = new THREE.Vector3();
const _ikClampedTarget = new THREE.Vector3();
const _ikU1 = new THREE.Vector3();
const _ikU2 = new THREE.Vector3();
const _ikYAxis = new THREE.Vector3();
const _ikW = new THREE.Vector3();
const _ikZAxis = new THREE.Vector3();
const _ikXAxis = new THREE.Vector3();
const _ikBasis = new THREE.Matrix4();

const _rTarget = new THREE.Vector3();
const _lForegrip = new THREE.Vector3();
const _lBolt = new THREE.Vector3();
const _lTarget = new THREE.Vector3();
const _gestureTarget = new THREE.Vector3();
const _throwTarget = new THREE.Vector3(0.24, 0.52, -0.18);
const _poleRight = new THREE.Vector3(0.55, -0.75, 0.28);
const _poleLeft = new THREE.Vector3(-0.55, -0.75, 0.28);

function solveTwoBoneArmIK(
  armPivot: THREE.Group,
  elbowPivot: THREE.Group,
  targetInTorso: THREE.Vector3,
  poleDirInTorso: THREE.Vector3,
  l1 = 0.25,
  l2 = 0.26
): void {
  const shoulder = armPivot.position;
  _ikToTarget.copy(targetInTorso).sub(shoulder);
  const rawDist = _ikToTarget.length();
  const maxReach = l1 + l2 - 0.004;
  const d = THREE.MathUtils.clamp(rawDist, 0.12, maxReach);
  if (rawDist > 0.0001) {
    _ikDir.copy(_ikToTarget).multiplyScalar(1 / rawDist);
  } else {
    _ikDir.set(0, -1, 0);
  }

  const cosAlpha = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  _ikBendDir.copy(poleDirInTorso).addScaledVector(_ikDir, -poleDirInTorso.dot(_ikDir));
  if (_ikBendDir.lengthSq() < 1e-5) _ikBendDir.set(0, -1, 0.25).addScaledVector(_ikDir, -_ikDir.y);
  _ikBendDir.normalize();

  _ikElbowPos.copy(shoulder).addScaledVector(_ikDir, l1 * cosAlpha).addScaledVector(_ikBendDir, l1 * sinAlpha);
  _ikClampedTarget.copy(shoulder).addScaledVector(_ikDir, d);

  _ikU1.copy(_ikElbowPos).sub(shoulder).normalize();
  _ikU2.copy(_ikClampedTarget).sub(_ikElbowPos).normalize();
  const dot12 = THREE.MathUtils.clamp(_ikU1.dot(_ikU2), -0.999, 0.999);
  const elbowAngle = Math.acos(dot12);

  _ikYAxis.copy(_ikU1).negate();
  _ikW.copy(_ikU1).multiplyScalar(dot12).sub(_ikU2);
  if (_ikW.lengthSq() > 1e-6) {
    _ikZAxis.copy(_ikW).normalize();
  } else {
    _ikZAxis.copy(_ikBendDir);
  }
  _ikXAxis.crossVectors(_ikYAxis, _ikZAxis).normalize();
  _ikZAxis.crossVectors(_ikXAxis, _ikYAxis).normalize();

  _ikBasis.makeBasis(_ikXAxis, _ikYAxis, _ikZAxis);
  armPivot.quaternion.setFromRotationMatrix(_ikBasis);
  elbowPivot.rotation.set(elbowAngle, 0, 0);
}

const DEAD_LEFT_ARM_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.36, 0.22, -0.35));
const DEAD_RIGHT_ARM_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.42, -0.18, 0.32));

export function updateCharacterRig(rig: CharacterRig, anim: CharacterAnimInput, dt: number): void {
  const safeDt = Math.min(0.08, Math.max(0.0001, dt));
  rig.idleTime += safeDt;

  if (rig.droneGroup) {
    const hoverVy = Math.cos(rig.idleTime * 2.3) * 0.08;
    rig.droneGroup.position.x = 0.54 + Math.sin(rig.idleTime * 1.15) * 0.055;
    rig.droneGroup.position.y = 1.76 + Math.sin(rig.idleTime * 2.3) * 0.065;
    rig.droneGroup.position.z = -0.05 + Math.cos(rig.idleTime * 1.6) * 0.04;
    rig.droneGroup.rotation.z = -Math.cos(rig.idleTime * 1.15) * 0.09;
    rig.droneGroup.rotation.x = hoverVy * 0.85;
    for (const r of rig.droneRotors) {
      r.rotation.y += safeDt * 26;
    }
  }

  // Momentum-driven multi-joint ragdoll-style collapse
  if (anim.isDead) {
    rig.deathAlpha = Math.min(1, rig.deathAlpha + safeDt * 2.8);
    rig.reconHighlightMesh.visible = false;
    // Brief physical bounce / gravity collapse settle
    rig.deathVelY -= 14.5 * safeDt;
    rig.deathFallOffset = Math.max(0, rig.deathFallOffset + rig.deathVelY * safeDt);
    if (rig.deathFallOffset === 0 && rig.deathVelY < -0.8) {
      rig.deathVelY = -rig.deathVelY * 0.22;
    }

    const fwdFall = rig.deathPitchDir > 0 ? 1 : -1;
    rig.leftKneePivot.rotation.x = damp(rig.leftKneePivot.rotation.x, fwdFall > 0 ? -1.15 : -1.55, 9, safeDt);
    rig.rightKneePivot.rotation.x = damp(rig.rightKneePivot.rotation.x, fwdFall > 0 ? -0.95 : -1.25, 9, safeDt);
    rig.leftLegPivot.rotation.x = damp(rig.leftLegPivot.rotation.x, fwdFall > 0 ? 0.35 : 0.78, 8, safeDt);
    rig.rightLegPivot.rotation.x = damp(rig.rightLegPivot.rotation.x, fwdFall > 0 ? 0.2 : 0.45, 8, safeDt);
    rig.leftAnklePivot.rotation.x = damp(rig.leftAnklePivot.rotation.x, 0.55, 8, safeDt);
    rig.rightAnklePivot.rotation.x = damp(rig.rightAnklePivot.rotation.x, 0.42, 8, safeDt);
    rig.waistPivot.rotation.x = damp(rig.waistPivot.rotation.x, fwdFall > 0 ? -0.35 : 0.52, 8, safeDt);
    rig.torsoPivot.rotation.y = damp(rig.torsoPivot.rotation.y, rig.deathTwistDir, 8, safeDt);
    rig.torsoPivot.rotation.z = damp(rig.torsoPivot.rotation.z, rig.deathRollDir * 0.55, 8, safeDt);
    rig.headPivot.rotation.x = damp(rig.headPivot.rotation.x, fwdFall > 0 ? -0.45 : 0.48, 8, safeDt);
    const armSlerpAlpha = 1 - Math.exp(-safeDt * 8.5);
    rig.leftArmPivot.quaternion.slerp(DEAD_LEFT_ARM_Q, armSlerpAlpha);
    rig.rightArmPivot.quaternion.slerp(DEAD_RIGHT_ARM_Q, armSlerpAlpha);
    rig.leftElbowPivot.rotation.x = damp(rig.leftElbowPivot.rotation.x, 0.48, 8, safeDt);
    rig.rightElbowPivot.rotation.x = damp(rig.rightElbowPivot.rotation.x, 0.56, 8, safeDt);
    rig.root.rotation.x = damp(rig.root.rotation.x, rig.deathPitchDir, 7.5, safeDt);
    rig.root.rotation.z = damp(rig.root.rotation.z, rig.deathRollDir, 7.5, safeDt);
    rig.pelvis.position.y = damp(rig.pelvis.position.y, 0.2 + rig.deathFallOffset * 0.14, 9, safeDt);
    return;
  }

  if (rig.flinchTimer > 0) rig.flinchTimer = Math.max(0, rig.flinchTimer - safeDt);
  if (rig.fireKickTimer > 0) rig.fireKickTimer = Math.max(0, rig.fireKickTimer - safeDt);
  if (rig.flourishTimer > 0) rig.flourishTimer = Math.max(0, rig.flourishTimer - safeDt);

  const flinchKick = rig.flinchTimer > 0 ? Math.sin((rig.flinchTimer / 0.18) * Math.PI) * 0.26 : 0;
  const fireKick = rig.fireKickTimer > 0 ? Math.sin((rig.fireKickTimer / 0.14) * Math.PI) : 0;
  const flourishCurve = rig.flourishTimer > 0 ? Math.sin(((0.95 - rig.flourishTimer) / 0.95) * Math.PI) : 0;

  const targetMove = anim.movingSpeed > 0.2 ? Math.min(1.35, anim.movingSpeed / 3.6) : 0;
  rig.moveBlend = damp(rig.moveBlend, targetMove, 10, safeDt);
  rig.aimBlend = damp(rig.aimBlend, anim.isAiming ? 1 : 0, 12, safeDt);
  rig.crouchBlend = damp(rig.crouchBlend, anim.isCrouching ? 1 : 0, 11, safeDt);
  const wantAction = anim.actionPose && anim.actionPose !== 'none' ? 1 : 0;
  rig.actionPoseBlend = damp(rig.actionPoseBlend, wantAction, 10, safeDt);

  const moveWeight = Math.min(1, rig.moveBlend);
  const idleWeight = 1 - moveWeight;

  if (targetMove > 0.05) {
    rig.walkPhase += safeDt * (2.2 + anim.movingSpeed * 2.05);
  } else {
    rig.walkPhase += safeDt * 1.4;
  }

  if (rig.idleTime >= rig.nextGazeChange) {
    const centerBias = Math.random() < 0.42;
    rig.gazeTargetYaw = centerBias ? 0 : (Math.random() - 0.5) * 0.34;
    rig.gazeTargetPitch = centerBias ? 0 : (Math.random() - 0.5) * 0.14;
    rig.nextGazeChange = rig.idleTime + 2.1 + Math.random() * 2.4;
  }
  rig.gazeYaw = damp(rig.gazeYaw, rig.gazeTargetYaw * (1 - rig.aimBlend), 4.5, safeDt);
  rig.gazePitch = damp(rig.gazePitch, rig.gazeTargetPitch * (1 - rig.aimBlend), 4.5, safeDt);

  const breathRate = anim.isShowcase ? 1.85 : 2.1;
  const breath = Math.sin(rig.idleTime * breathRate);
  const shift = Math.sin(rig.idleTime * 0.65) * idleWeight * (1 - rig.crouchBlend) * (anim.isShowcase ? 1.0 : 0.72);

  // Leg Biomechanics + Slope Foot Grounding
  const slopePitch = THREE.MathUtils.clamp(anim.groundSlopePitch ?? 0, -0.42, 0.42);
  const strideAmp = 0.54 * Math.min(1.15, rig.moveBlend) * (1 - rig.crouchBlend * 0.36);
  const sL = Math.sin(rig.walkPhase);
  const sR = -sL;

  const walkKneeL = (-Math.max(0, Math.sin(rig.walkPhase + 0.65)) * 0.86 - 0.08 - Math.max(0, slopePitch) * 0.45) * Math.min(1.15, moveWeight);
  const walkKneeR = (-Math.max(0, Math.sin(rig.walkPhase + Math.PI + 0.65)) * 0.86 - 0.08 - Math.max(0, slopePitch) * 0.45) * Math.min(1.15, moveWeight);

  const crouchHip = 0.82 * rig.crouchBlend;
  const crouchKnee = -1.42 * rig.crouchBlend;
  const crouchAnkle = 0.60 * rig.crouchBlend;

  const idleKneeL = -0.14 * Math.max(0, shift);
  const idleKneeR = -0.14 * Math.max(0, -shift);
  const idleHipL = -idleKneeL * 0.5;
  const idleHipR = -idleKneeR * 0.5;

  const hipL = sL * strideAmp + crouchHip + idleHipL + slopePitch * 0.25;
  const hipR = sR * strideAmp + crouchHip + idleHipR + slopePitch * 0.25;
  const kneeL = walkKneeL + crouchKnee + idleKneeL;
  const kneeR = walkKneeR + crouchKnee + idleKneeR;

  const strideAnkleL = Math.cos(rig.walkPhase) * 0.22 * moveWeight;
  const strideAnkleR = -Math.cos(rig.walkPhase) * 0.22 * moveWeight;
  const ankleL = crouchAnkle + strideAnkleL - idleKneeL * 0.5 - slopePitch * 0.65;
  const ankleR = crouchAnkle + strideAnkleR - idleKneeR * 0.5 - slopePitch * 0.65;

  rig.leftLegPivot.rotation.set(hipL, 0, shift * 0.025);
  rig.rightLegPivot.rotation.set(hipR, 0, shift * 0.025);
  rig.leftKneePivot.rotation.x = kneeL;
  rig.rightKneePivot.rotation.x = kneeR;
  rig.leftAnklePivot.rotation.x = ankleL;
  rig.rightAnklePivot.rotation.x = ankleR;

  const strideBobY = -Math.abs(Math.cos(rig.walkPhase)) * 0.036 * moveWeight;
  const slopePelvisDrop = -Math.abs(slopePitch) * 0.14;
  const targetPelvisY = 0.88 - 0.20 * rig.crouchBlend + strideBobY + slopePelvisDrop + breath * 0.005 * idleWeight;
  rig.pelvis.position.y = damp(rig.pelvis.position.y, targetPelvisY, 13, safeDt);
  rig.pelvis.position.x = damp(rig.pelvis.position.x, shift * 0.024, 6, safeDt);
  rig.pelvis.rotation.set(0, sL * 0.11 * moveWeight, -shift * 0.045);

  const turnVel = Math.max(-3.5, Math.min(3.5, anim.turnVelocity ?? 0));
  rig.waistPivot.rotation.set(
    0.05 * moveWeight + 0.10 * rig.crouchBlend + slopePitch * 0.18 - flinchKick * 0.35,
    -sL * 0.06 * moveWeight,
    shift * 0.03
  );
  rig.torsoPivot.rotation.set(
    0.04 * moveWeight + 0.08 * rig.crouchBlend + 0.04 * rig.aimBlend - breath * 0.02 * idleWeight - flinchKick * 0.65 + fireKick * 0.08,
    -sL * 0.07 * moveWeight + rig.aimBlend * 0.12 - flourishCurve * 0.08,
    shift * 0.018
  );
  rig.root.rotation.z = damp(rig.root.rotation.z, -turnVel * 0.024 * moveWeight, 10, safeDt);

  const headLeadYaw = turnVel * 0.08;
  rig.headPivot.rotation.set(
    rig.gazePitch + breath * 0.016 * idleWeight + flinchKick * 0.8 + flourishCurve * 0.14 - fireKick * 0.05,
    rig.gazeYaw + headLeadYaw - rig.aimBlend * 0.06,
    -0.08 * rig.aimBlend + shift * 0.015
  );

  // Two-handed Rifle Grip + Zero-Alloc Analytic 2-Bone Arm IK
  const strideBob = Math.sin(rig.walkPhase * 2) * 0.014 * moveWeight;
  const breathLift = breath * 0.006 * idleWeight;

  const patPosX = 0.035 + flourishCurve * 0.015;
  const patPosY = 0.155 + breathLift + strideBob + flourishCurve * 0.075;
  const patPosZ = -0.185 - flourishCurve * 0.02;

  const adsPosX = 0.075;
  const adsPosY = 0.26;
  const adsPosZ = -0.21 + fireKick * 0.032;

  rig.weaponSocket.position.set(
    THREE.MathUtils.lerp(patPosX, adsPosX, rig.aimBlend),
    THREE.MathUtils.lerp(patPosY, adsPosY, rig.aimBlend),
    THREE.MathUtils.lerp(patPosZ, adsPosZ, rig.aimBlend)
  );
  rig.weaponSocket.rotation.set(
    THREE.MathUtils.lerp(-0.14 + flourishCurve * 0.14, 0.02 + fireKick * 0.07, rig.aimBlend),
    THREE.MathUtils.lerp(0.34 - flourishCurve * 0.12, 0.05, rig.aimBlend),
    THREE.MathUtils.lerp(0.1 + flourishCurve * 0.34, -0.04, rig.aimBlend)
  );

  _rTarget.set(0.006, -0.062, 0.088).applyQuaternion(rig.weaponSocket.quaternion).add(rig.weaponSocket.position);
  _lForegrip.set(-0.006, -0.026, -0.18).applyQuaternion(rig.weaponSocket.quaternion).add(rig.weaponSocket.position);
  _lBolt.set(-0.03, 0.035, -0.02).applyQuaternion(rig.weaponSocket.quaternion).add(rig.weaponSocket.position);

  _lTarget.copy(_lForegrip);
  if (flourishCurve > 0.01) {
    _lTarget.lerp(_lBolt, Math.min(1, Math.pow(flourishCurve, 1.3) * 0.85));
  }
  if (anim.actionPose === 'heal' || anim.actionPose === 'loot') {
    _gestureTarget.set(-0.04, 0.14 + Math.sin(rig.idleTime * 7.2) * 0.045, -0.22 + Math.cos(rig.idleTime * 7.2) * 0.03);
    _lTarget.lerp(_gestureTarget, rig.actionPoseBlend);
  }
  if (anim.actionPose === 'throw') {
    _rTarget.lerp(_throwTarget, rig.actionPoseBlend);
  }

  solveTwoBoneArmIK(rig.rightArmPivot, rig.rightElbowPivot, _rTarget, _poleRight);
  solveTwoBoneArmIK(rig.leftArmPivot, rig.leftElbowPivot, _lTarget, _poleLeft);
}
