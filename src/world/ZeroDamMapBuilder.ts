import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { ExtractionPointDef, ItemInstance, LootContainerState } from '../core/types';
import { ProceduralTextureFactory } from '../engine/ProceduralTexturesAndAudio';
import { disposeObjectTree } from '../engine/SceneDisposal';
import { createItemInstance, insertItemIntoGrid } from '../systems/GridInventory';

export interface NavObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface TacticalDoorState {
  id: string;
  name: string;
  requiredKeycardTplId: string | null; // null = regular hinged door
  kind: 'hinged' | 'sliding_keycard';
  position: { x: number; y: number; z: number };
  pivot: THREE.Group;
  collider: RAPIER_NS.Collider;
  isOpen: boolean;
  openAlpha: number;
  basePos: THREE.Vector3;
}

export interface AnimatedContainerEntry {
  container: LootContainerState;
  lidPivot?: THREE.Group;
  openAlpha: number;
}

export interface ZiplineRoute {
  id: string;
  label: string;
  start: THREE.Vector3;
  end: THREE.Vector3;
}

export interface UAVTerminal {
  id: string;
  name: string;
  position: THREE.Vector3;
  cooldownSec: number;
}

export interface AmmoSupplyCrate {
  id: string;
  name: string;
  position: THREE.Vector3;
  cooldownSec: number;
}

export interface ExplosiveBarrel {
  id: string;
  mesh: THREE.Mesh;
  collider: RAPIER_NS.Collider;
  position: THREE.Vector3;
  exploded: boolean;
}

export interface BreakableGlassPane {
  id: string;
  mesh: THREE.Mesh;
  collider: RAPIER_NS.Collider;
  broken: boolean;
}

export interface ZeroDamWorldData {
  containers: LootContainerState[];
  animatedContainers: AnimatedContainerEntry[];
  extractions: ExtractionPointDef[];
  doors: TacticalDoorState[];
  ziplines: ZiplineRoute[];
  uavTerminals: UAVTerminal[];
  ammoCrates: AmmoSupplyCrate[];
  explosiveBarrels: ExplosiveBarrel[];
  breakableGlass: BreakableGlassPane[];
  destructibleRaycastMeshes: THREE.Mesh[];
  staticObstacleBoxes: NavObstacleBox[];
  powerLeverPos: { x: number; y: number; z: number };
  powerLeverArmPivot: THREE.Group;
  powerLeverActivated: boolean;
  triggerAirdrop: () => void;
  mandelDecoderPos: { x: number; y: number; z: number };
  mandelBrickSpawnedOnMap: boolean;
  poiList: { id: string; name: string; x: number; z: number; danger: string }[];
  patrolWaypoints: { x: number; y: number; z: number }[];
  coverPoints: { x: number; y: number; z: number }[];
  operatorSpawnPoints: { x: number; y: number; z: number }[];
  playerSpawn: { x: number; y: number; z: number };
  saeedSpawn: { x: number; y: number; z: number };
  staticVisualMeshes: THREE.Object3D[];
  updateWorldAnimations: (dt: number) => void;
  cleanup: () => void;
}

export function buildZeroDamWorld(
  rapier: typeof RAPIER_NS,
  world: RAPIER_NS.World,
  scene: THREE.Scene,
  texFactory: ProceduralTextureFactory,
  mode: 'normal' | 'classified'
): ZeroDamWorldData {
  const createdObjects: THREE.Object3D[] = [];
  const createdColliders: RAPIER_NS.Collider[] = [];
  const staticVisualMeshes: THREE.Object3D[] = [];
  const destructibleRaycastMeshes: THREE.Mesh[] = [];
  const staticObstacleBoxes: NavObstacleBox[] = [];

  const recordNavObstacle = (x: number, y: number, z: number, w: number, h: number, d: number, rotY = 0) => {
    // Only block 2D navgrid for solid obstacles intersecting ground-level walking height (0.35m..2.6m)
    const minY = y - h * 0.5;
    const maxY = y + h * 0.5;
    if (maxY < 0.4 || minY > 2.5) return;
    // Skip giant ground slabs / road pads (height <= 1.2 & spanning > 40m)
    if (h <= 1.2 && (w > 40 || d > 40)) return;
    const cos = Math.abs(Math.cos(rotY));
    const sin = Math.abs(Math.sin(rotY));
    const hw = (w * cos + d * sin) * 0.5;
    const hd = (w * sin + d * cos) * 0.5;
    staticObstacleBoxes.push({
      minX: x - hw,
      maxX: x + hw,
      minZ: z - hd,
      maxZ: z + hd,
    });
  };

  const addBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    options?: { noShadow?: boolean; noCollider?: boolean; rotX?: number; rotY?: number; rotZ?: number }
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    if (options?.rotX) mesh.rotation.x = options.rotX;
    if (options?.rotY) mesh.rotation.y = options.rotY;
    if (options?.rotZ) mesh.rotation.z = options.rotZ;
    if (!options?.noShadow) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    } else {
      mesh.receiveShadow = true;
    }
    scene.add(mesh);
    createdObjects.push(mesh);
    staticVisualMeshes.push(mesh);

    if (!options?.noCollider) {
      const colDesc = rapier.ColliderDesc.cuboid(w * 0.5, h * 0.5, d * 0.5).setTranslation(x, y, z);
      if (options?.rotX || options?.rotY || options?.rotZ) {
        const q = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(options.rotX ?? 0, options.rotY ?? 0, options.rotZ ?? 0)
        );
        colDesc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
      }
      createdColliders.push(world.createCollider(colDesc));
      if (!options?.rotX && !options?.rotZ) {
        recordNavObstacle(x, y, z, w, h, d, options?.rotY ?? 0);
      }
    }
    return mesh;
  };

  // PBR Materials with procedural bump maps (Alpine Golden-Hour Tactical Palette)
  const terrainPbr = texFactory.getTerrainPbr(58, 58);
  const concretePbr = texFactory.getConcretePbr(4, 4);
  const concreteDarkPbr = texFactory.getConcretePbr(5, 3);
  const steelPbr = texFactory.getSteelPlatePbr(4, 4);
  const asphaltPbr = texFactory.getAsphaltPbr(2, 24);
  const woodPbr = texFactory.getWoodPbr();
  const cTealPbr = texFactory.getContainerPbr('#1e6456');
  const cRustPbr = texFactory.getContainerPbr('#874433');
  const cAmberPbr = texFactory.getContainerPbr('#997028');

  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainPbr.map,
    bumpMap: terrainPbr.bumpMap,
    bumpScale: 0.12,
    color: 0xa29b85,
    roughness: 0.92,
    metalness: 0.03,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: concretePbr.map,
    bumpMap: concretePbr.bumpMap,
    bumpScale: 0.08,
    color: 0xc2c9d0,
    roughness: 0.82,
    metalness: 0.06,
  });
  const concreteDarkMat = new THREE.MeshStandardMaterial({
    map: concreteDarkPbr.map,
    bumpMap: concreteDarkPbr.bumpMap,
    bumpScale: 0.09,
    color: 0x828c96,
    roughness: 0.84,
    metalness: 0.08,
  });
  const tileMat = new THREE.MeshStandardMaterial({
    map: texFactory.getTileFloorTexture(12, 12),
    color: 0xaab4be,
    roughness: 0.48,
    metalness: 0.14,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    map: steelPbr.map,
    bumpMap: steelPbr.bumpMap,
    bumpScale: 0.05,
    color: 0x6f7b87,
    roughness: 0.38,
    metalness: 0.65,
  });
  const yellowRailMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.42, metalness: 0.32 });
  const containerTeal = new THREE.MeshStandardMaterial({
    map: cTealPbr.map,
    bumpMap: cTealPbr.bumpMap,
    bumpScale: 0.08,
    roughness: 0.56,
    metalness: 0.38,
  });
  const containerRust = new THREE.MeshStandardMaterial({
    map: cRustPbr.map,
    bumpMap: cRustPbr.bumpMap,
    bumpScale: 0.08,
    roughness: 0.64,
    metalness: 0.32,
  });
  const containerAmber = new THREE.MeshStandardMaterial({
    map: cAmberPbr.map,
    bumpMap: cAmberPbr.bumpMap,
    bumpScale: 0.08,
    roughness: 0.6,
    metalness: 0.32,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodPbr.map,
    bumpMap: woodPbr.bumpMap,
    bumpScale: 0.05,
    color: 0x7c5434,
    roughness: 0.82,
  });
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x35643e, roughness: 0.86 });
  const foliageDarkMat = new THREE.MeshStandardMaterial({ color: 0x264b2e, roughness: 0.88 });
  const sandbagMat = new THREE.MeshStandardMaterial({ color: 0x998b6c, bumpMap: terrainPbr.bumpMap, bumpScale: 0.08, roughness: 0.94 });

  // Sky Gradient Dome & Balanced Alpine Golden-Hour Lighting (Zero crushed black shadows!)
  scene.background = new THREE.Color(0xa6c4da);
  scene.fog = new THREE.FogExp2(0xafc7d8, 0.00135);

  const skyGeo = new THREE.SphereGeometry(460, 24, 16);
  const skyPos = skyGeo.attributes.position;
  const skyColors = new Float32Array(skyPos.count * 3);
  const topCol = new THREE.Color(0x275786);
  const midCol = new THREE.Color(0x82aacb);
  const horCol = new THREE.Color(0xdfe9f0);
  for (let i = 0; i < skyPos.count; i++) {
    const h = Math.max(0, Math.min(1, skyPos.getY(i) / 400));
    const c = h < 0.35 ? horCol.clone().lerp(midCol, h / 0.35) : midCol.clone().lerp(topCol, (h - 0.35) / 0.65);
    skyColors[i * 3] = c.r;
    skyColors[i * 3 + 1] = c.g;
    skyColors[i * 3 + 2] = c.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
  const skyDome = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })
  );
  scene.add(skyDome);
  createdObjects.push(skyDome);

  // Subtle Distant Alpine Mountain Ridges encircling the 520m valley (1 InstancedMesh draw call!)
  const mtnMat = new THREE.MeshStandardMaterial({ color: 0x5c6d7a, roughness: 0.96, metalness: 0.02 });
  const mtnInst = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), mtnMat, 20);
  const mDummy = new THREE.Object3D();
  for (let i = 0; i < 20; i++) {
    const ang = (i / 20) * Math.PI * 2;
    const rad = 320 + (i % 3) * 28;
    const peakH = 52 + ((i * 29) % 44);
    const peakR = 54 + ((i * 17) % 34);
    mDummy.position.set(Math.cos(ang) * rad, peakH * 0.42 - 4, Math.sin(ang) * rad);
    mDummy.rotation.set(0, i * 0.7, 0);
    mDummy.scale.set(peakR, peakH, peakR);
    mDummy.updateMatrix();
    mtnInst.setMatrixAt(i, mDummy.matrix);
  }
  scene.add(mtnInst);
  createdObjects.push(mtnInst);

  const hemi = new THREE.HemisphereLight(0xf3f9ff, 0x766d5c, 1.35);
  scene.add(hemi);
  createdObjects.push(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d9, 2.25);
  sun.position.set(115, 148, 98);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.camera.left = -220;
  sun.shadow.camera.right = 220;
  sun.shadow.camera.top = 220;
  sun.shadow.camera.bottom = -220;
  sun.shadow.camera.near = 15;
  sun.shadow.camera.far = 420;
  scene.add(sun);
  createdObjects.push(sun);

  const bounceFill = new THREE.DirectionalLight(0x9ec5e6, 0.62);
  bounceFill.position.set(-90, 65, -80);
  scene.add(bounceFill);
  createdObjects.push(bounceFill);

  const b1Light = new THREE.PointLight(0x10e8a8, 3.2, 36);
  b1Light.position.set(0, -1.6, -114);
  scene.add(b1Light);
  createdObjects.push(b1Light);

  // ============================================================================
  // 1. 520m x 520m TOPOGRAPHY, RIVER CANAL & PAVED ROAD NETWORK
  // ============================================================================
  addBox(0, -0.5, 142, 520, 1, 236, terrainMat, { noShadow: true });
  addBox(-143, -0.5, -139, 234, 1, 242, terrainMat, { noShadow: true });
  addBox(143, -0.5, -139, 234, 1, 242, terrainMat, { noShadow: true });
  addBox(0, -0.5, -55, 52, 1, 74, terrainMat, { noShadow: true });
  addBox(0, -0.5, -199, 52, 1, 122, terrainMat, { noShadow: true });
  addBox(0, -3.5, 3, 520, 1, 42, concreteDarkMat, { noShadow: true });
  const waterMesh = addBox(0, -2.15, 3, 520, 0.2, 40, new THREE.MeshStandardMaterial({
    color: 0x1a778b,
    roughness: 0.14,
    metalness: 0.72,
    transparent: true,
    opacity: 0.88,
  }), { noShadow: true, noCollider: true });
  void waterMesh;

  const bankSlope = Math.atan2(3.0, 12);
  addBox(-96, -1.6, 26, 7, 0.5, 13, concreteMat, { rotX: -bankSlope });
  addBox(96, -1.6, -20, 7, 0.5, 13, concreteMat, { rotX: bankSlope });

  // Paved Asphalt Highway Network + Instanced Yellow Center Dashes (1 draw call!)
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltPbr.map,
    bumpMap: asphaltPbr.bumpMap,
    bumpScale: 0.04,
    color: 0x626b75,
    roughness: 0.82,
    metalness: 0.08,
  });
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  addBox(0, 0.02, 126, 14, 0.04, 204, roadMat, { noShadow: true, noCollider: true });
  addBox(0, 0.02, -45, 14, 0.04, 54, roadMat, { noShadow: true, noCollider: true });
  addBox(0, 0.018, 82, 340, 0.04, 12, roadMat, { noShadow: true, noCollider: true });

  const dashTransforms: [number, number, number, number][] = [];
  for (let rz = -64; rz <= 216; rz += 9) {
    if (rz > -22 && rz < 26) continue;
    dashTransforms.push([0, 0.05, rz, 0]);
  }
  for (let rx = -160; rx <= 160; rx += 10) {
    if (Math.abs(rx) < 10) continue;
    dashTransforms.push([rx, 0.045, 82, Math.PI / 2]);
  }
  const dashInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.02, 4.3), dashMat, dashTransforms.length);
  dashTransforms.forEach(([dx, dy, dz, rotY], idx) => {
    mDummy.position.set(dx, dy, dz);
    mDummy.rotation.set(0, rotY, 0);
    mDummy.scale.set(1, 1, 1);
    mDummy.updateMatrix();
    dashInst.setMatrixAt(idx, mDummy.matrix);
  });
  scene.add(dashInst);
  createdObjects.push(dashInst);

  // Outer Map Boundary Cliffs/Walls (520x520)
  addBox(-260, 8, 0, 2, 18, 520, concreteDarkMat);
  addBox(260, 8, 0, 2, 18, 520, concreteDarkMat);
  addBox(0, 8, 258, 520, 18, 2, concreteDarkMat);

  // ============================================================================
  // Helper: Doors, Glass Windows, Explosive Barrels, Pines, Vehicles
  // ============================================================================
  const doors: TacticalDoorState[] = [];
  const breakableGlass: BreakableGlassPane[] = [];
  const explosiveBarrels: ExplosiveBarrel[] = [];
  const ziplines: ZiplineRoute[] = [];
  const uavTerminals: UAVTerminal[] = [];
  const ammoCrates: AmmoSupplyCrate[] = [];

  const addDoor = (
    id: string,
    name: string,
    kind: 'hinged' | 'sliding_keycard',
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY = 0,
    requiredKeycardTplId: string | null = null
  ) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    pivot.rotation.y = rotY;
    const doorColor =
      requiredKeycardTplId === 'key_admin_vault'
        ? 0x991b1b
        : requiredKeycardTplId === 'key_admin_ceo'
          ? 0xb45309
          : requiredKeycardTplId
            ? 0x0f766e
            : 0x3b4450;
    const doorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 0.24),
      new THREE.MeshStandardMaterial({ color: doorColor, roughness: 0.42, metalness: 0.55 })
    );
    doorMesh.position.set(kind === 'hinged' ? w * 0.5 : 0, h * 0.5, 0);
    doorMesh.castShadow = true;
    pivot.add(doorMesh);

    if (requiredKeycardTplId) {
      const keypad = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.3), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
      keypad.position.set(w * 0.35, h * 0.5, 0);
      pivot.add(keypad);
    } else {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.32), yellowRailMat);
      handle.position.set(w * 0.85, h * 0.45, 0);
      pivot.add(handle);
    }

    scene.add(pivot);
    createdObjects.push(pivot);

    const centerOffset = kind === 'hinged' ? new THREE.Vector3(w * 0.5, h * 0.5, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY) : new THREE.Vector3(0, h * 0.5, 0);
    const colDesc = rapier.ColliderDesc.cuboid(w * 0.5, h * 0.5, 0.14)
      .setTranslation(x + centerOffset.x, y + centerOffset.y, z + centerOffset.z);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
    colDesc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    const collider = world.createCollider(colDesc);
    createdColliders.push(collider);

    doors.push({
      id,
      name,
      requiredKeycardTplId,
      kind,
      position: { x: x + centerOffset.x, y: y + 1.2, z: z + centerOffset.z },
      pivot,
      collider,
      isOpen: false,
      openAlpha: 0,
      basePos: new THREE.Vector3(x, y, z),
    });
  };

  let glassSeq = 0;
  const addBreakableGlass = (x: number, y: number, z: number, w: number, h: number, rotY = 0) => {
    glassSeq++;
    const id = `glass_${glassSeq}`;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.38,
      roughness: 0.08,
      metalness: 0.25,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.userData = { destructibleType: 'glass', destructibleId: id };
    scene.add(mesh);
    createdObjects.push(mesh);
    destructibleRaycastMeshes.push(mesh);

    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
    const col = world.createCollider(
      rapier.ColliderDesc.cuboid(w * 0.5, h * 0.5, 0.06).setTranslation(x, y, z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
    );
    createdColliders.push(col);
    breakableGlass.push({ id, mesh, collider: col, broken: false });
  };

  let barrelSeq = 0;
  const addExplosiveBarrel = (x: number, y: number, z: number) => {
    barrelSeq++;
    const id = `barrel_${barrelSeq}`;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 1.25, 12),
      new THREE.MeshStandardMaterial({ color: 0xc22727, roughness: 0.45, metalness: 0.45 })
    );
    mesh.position.set(x, y + 0.625, z);
    mesh.castShadow = true;
    mesh.userData = { destructibleType: 'barrel', destructibleId: id };
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.16, 12), yellowRailMat);
    mesh.add(band);
    scene.add(mesh);
    createdObjects.push(mesh);
    destructibleRaycastMeshes.push(mesh);

    const col = world.createCollider(rapier.ColliderDesc.cylinder(0.625, 0.45).setTranslation(x, y + 0.625, z));
    createdColliders.push(col);
    explosiveBarrels.push({ id, mesh, collider: col, position: new THREE.Vector3(x, y + 0.6, z), exploded: false });
  };

  const addZipline = (id: string, label: string, sx: number, sy: number, sz: number, ex: number, ey: number, ez: number) => {
    const start = new THREE.Vector3(sx, sy, sz);
    const end = new THREE.Vector3(ex, ey, ez);
    // Posts & glowing cable
    addBox(sx, sy + 1.0, sz, 0.25, 2.0, 0.25, yellowRailMat, { noCollider: true });
    addBox(ex, ey + 1.0, ez, 0.25, 2.0, 0.25, yellowRailMat, { noCollider: true });
    const cableGeo = new THREE.BufferGeometry().setFromPoints([
      start.clone().add(new THREE.Vector3(0, 1.8, 0)),
      end.clone().add(new THREE.Vector3(0, 1.8, 0)),
    ]);
    const cable = new THREE.Line(cableGeo, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
    scene.add(cable);
    createdObjects.push(cable);
    ziplines.push({ id, label, start, end });
  };

  const addTacticalVehicle = (x: number, y: number, z: number, rotY: number, colorHex: number) => {
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    const bodyMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      map: steelPbr.map,
      roughness: 0.48,
      metalness: 0.45,
    });
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.15, 5.2), bodyMat);
    chassis.position.y = 0.95;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.85, 2.7), bodyMat);
    cab.position.set(0, 1.9, -0.2);
    cab.castShadow = true;
    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 0.56, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.12, metalness: 0.85, transparent: true, opacity: 0.6 })
    );
    windshield.position.set(0, 1.95, -1.56);
    grp.add(chassis, cab, windshield);
    for (const [wx, wz] of [[-1.25, -1.6], [1.25, -1.6], [-1.25, 1.6], [1.25, 1.6]]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 14), new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.85 }));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.55, wz);
      grp.add(wheel);
    }
    scene.add(grp);
    createdObjects.push(grp);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
    createdColliders.push(
      world.createCollider(rapier.ColliderDesc.cuboid(1.3, 1.2, 2.6).setTranslation(x, y + 1.2, z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }))
    );
    recordNavObstacle(x, y + 1.2, z, 2.6, 2.4, 5.2, rotY);
  };

  // ============================================================================
  // 2. MONUMENTAL ZERO DAM MEGASTRUCTURE & GANTRY CRANE (z = -245..-182)
  // ============================================================================
  addBox(0, 24, -225, 480, 48, 22, concreteDarkMat);
  const floodgateGlow = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  for (let gx = -180; gx <= 180; gx += 45) {
    addBox(gx, 22, -211, 8, 44, 6, concreteMat);
    addBox(gx, 41, -207.8, 3.2, 0.9, 0.4, floodgateGlow, { noCollider: true, noShadow: true });
  }
  addBox(0, 36, -246, 460, 1, 24, new THREE.MeshStandardMaterial({ color: 0x155e75, roughness: 0.15 }), { noCollider: true });
  addBox(-32, 54, -216, 4, 14, 12, yellowRailMat, { noCollider: true });
  addBox(32, 54, -216, 4, 14, 12, yellowRailMat, { noCollider: true });
  addBox(0, 61, -216, 76, 4.5, 6, yellowRailMat, { noCollider: true });

  // ============================================================================
  // 3. SOUTH VISITOR CENTER PAVILION (Insertion Compound, z = 152..188)
  // ============================================================================
  addBox(-17.5, -0.1, 169, 17, 0.2, 26, tileMat, { noShadow: true });
  addBox(-17.5, 4.7, 169, 18.5, 0.45, 27.5, concreteMat);
  addBox(-26, 2.35, 169, 0.6, 4.7, 26, concreteMat);
  addBox(-17.5, 2.35, 182, 17, 4.7, 0.6, concreteMat);
  addBox(-17.5, 2.35, 156, 17, 4.7, 0.6, concreteMat);
  addBox(-9, 2.35, 177, 0.6, 4.7, 10, concreteMat);
  addBox(-9, 1.0, 164, 0.6, 2.0, 10, concreteMat);
  addBox(-9, 4.1, 164, 0.6, 1.2, 10, concreteMat);
  addBreakableGlass(-9, 2.7, 164, 9.6, 1.4, Math.PI / 2);
  addDoor('door_visitor_w', '游客中心西馆大门', 'hinged', -9, 0, 169, 2.6, 3.2, Math.PI / 2);

  addBox(17.5, -0.1, 169, 17, 0.2, 26, tileMat, { noShadow: true });
  addBox(17.5, 4.7, 169, 18.5, 0.45, 27.5, concreteMat);
  addBox(26, 2.35, 169, 0.6, 4.7, 26, concreteMat);
  addBox(17.5, 2.35, 182, 17, 4.7, 0.6, concreteMat);
  addBox(17.5, 2.35, 156, 17, 4.7, 0.6, concreteMat);
  addBox(9, 2.35, 177, 0.6, 4.7, 10, concreteMat);
  addBox(9, 1.0, 164, 0.6, 2.0, 10, concreteMat);
  addBox(9, 4.1, 164, 0.6, 1.2, 10, concreteMat);
  addBreakableGlass(9, 2.7, 164, 9.6, 1.4, Math.PI / 2);
  addDoor('door_visitor_e', '游客中心东馆大门', 'hinged', 9, 0, 171.6, 2.6, 3.2, -Math.PI / 2);

  // Raised High-Clearance Highway Sign Gantry (y=8.8m so spawn skyline stays crisp & unobstructed!)
  addBox(-9.5, 4.4, 153, 0.65, 8.8, 0.65, concreteMat);
  addBox(9.5, 4.4, 153, 0.65, 8.8, 0.65, concreteMat);
  addBox(0, 8.6, 153, 20.5, 0.72, 1.1, concreteMat, { noCollider: true });
  const canopyGlow = new THREE.MeshBasicMaterial({ color: 0x0dd39e });
  addBox(0, 8.6, 153.62, 14, 0.28, 0.14, canopyGlow, { noCollider: true, noShadow: true });
  addBox(0, 8.6, 152.38, 14, 0.28, 0.14, canopyGlow, { noCollider: true, noShadow: true });

  // Visitor Center Interior Furniture, UAV Terminal #1 & Ammo Crate #1
  addBox(-18, 0.55, 168, 3.2, 1.1, 1.4, steelMat); // UAV Desk
  addBox(-18, 1.45, 168, 0.8, 0.65, 0.2, new THREE.MeshBasicMaterial({ color: 0x38bdf8 }), { noCollider: true });
  uavTerminals.push({ id: 'uav_visitor', name: '游客中心无人机侦察终端', position: new THREE.Vector3(-18, 1.2, 168), cooldownSec: 0 });

  addBox(16, 0.45, 166, 1.8, 0.9, 1.0, foliageMat);
  ammoCrates.push({ id: 'ammo_visitor', name: '前哨战术弹药补给箱', position: new THREE.Vector3(16, 0.5, 166), cooldownSec: 0 });

  addTacticalVehicle(-14, 0, 146, 0.4, 0x3f4739);
  addTacticalVehicle(14, 0, 144, -0.35, 0x2c343d);
  addExplosiveBarrel(-6.2, 0, 152);

  // ============================================================================
  // 4. CENTRAL MULTI-ARCH RIVER BRIDGE & MILITARY CHECKPOINT (z = -18..24)
  // ============================================================================
  addBox(0, -0.2, 3, 24, 0.8, 46, concreteDarkMat);
  // Bridge Arch Piers in Water
  for (const bz of [-12, 3, 18]) {
    addBox(-10, -1.6, bz, 3.2, 3.6, 3.8, concreteMat);
    addBox(10, -1.6, bz, 3.2, 3.6, 3.8, concreteMat);
  }
  // Bridge Concrete Guardrails & Checkpoint Cover
  for (let bz = -15; bz <= 19; bz += 8.5) {
    addBox(-11.4, 0.85, bz, 0.7, 1.3, 7.6, concreteMat);
    addBox(11.4, 0.85, bz, 0.7, 1.3, 7.6, concreteMat);
  }
  addTacticalVehicle(-4.5, 0.2, 5, 0.22, 0x454a3b);
  addTacticalVehicle(5.2, 0.2, -6, -0.18, 0x2c343d);
  addBox(0, 0.95, 15, 5.2, 1.4, 1.1, sandbagMat);
  addExplosiveBarrel(-3.0, 0.2, -11);
  addExplosiveBarrel(4.0, 0.2, 12);
  addZipline('zip_bridge', '河谷高架滑索 -> 大桥东侧', 28, -2.5, 12, 13, 0.3, 10);

  // ============================================================================
  // 5. CORE COMPLEX: EAST/WEST ADMIN TWIN BUILDINGS + 2F SKYBRIDGE + B1 VAULT
  // ============================================================================
  // B1 Underground Floor & Ramp (x:-26..26, z:-138..-92, y = -4.5)
  addBox(0, -5.0, -115, 52, 1, 46, tileMat, { noShadow: true });
  addBox(-26, -2.3, -115, 1.2, 5.6, 46, concreteDarkMat);
  addBox(26, -2.3, -115, 1.2, 5.6, 46, concreteDarkMat);
  addBox(0, -2.3, -138, 52, 5.6, 1.2, concreteDarkMat);
  addBox(-15, -2.3, -92, 22, 5.6, 1.2, concreteDarkMat);
  addBox(15, -2.3, -92, 22, 5.6, 1.2, concreteDarkMat);
  // Central B1 Entry Ramp from Courtyard (y=0, z=-88 -> y=-4.5, z=-106)
  addBox(0, -2.35, -97, 8, 0.6, 19.5, concreteMat, { rotX: Math.atan2(4.5, 18.8) });

  // B1 Electronic Vault Chamber (x:-22..-6, z:-135..-116)
  addBox(-22, -2.3, -125.5, 0.8, 4.6, 19, steelMat);
  addBox(-6, -2.3, -125.5, 0.8, 4.6, 19, steelMat);
  addBox(-18.5, -2.3, -116, 7, 4.6, 0.8, steelMat);
  addBox(-9.5, -2.3, -116, 7, 4.6, 0.8, steelMat);
  addDoor('door_b1_vault', '行政楼B1电子金库门', 'sliding_keycard', -13.5, -4.5, -116, 3.6, 3.8, 0, 'key_admin_vault');

  // West Wing (x: -58..-18, z: -146..-72)
  addBox(-38, -0.25, -109, 40, 0.5, 74, tileMat, { noShadow: true });
  addBox(-38, 4.9, -114, 40, 0.5, 58, tileMat); // 2F Slab (open front ramp bay z:-85..-72)
  addBox(-38, 9.8, -109, 40, 0.5, 74, concreteDarkMat); // Roof
  addBox(-58, 4.9, -109, 0.8, 9.8, 74, concreteMat); // West outer wall
  addBox(-38, 4.9, -146, 40, 9.8, 0.8, concreteMat); // Back wall
  // South Entrance Front Wall with doorways & windows
  addBox(-48, 4.9, -72, 20, 9.8, 0.8, concreteMat);
  addBox(-24, 4.9, -72, 12, 9.8, 0.8, concreteMat);
  addDoor('door_admin_w_front', '行政西楼正门', 'hinged', -38, 0, -72, 3.4, 3.6, 0);
  // Courtyard-facing inner walls with windows
  addBox(-18, 2.4, -132, 0.7, 4.8, 28, concreteMat);
  addBox(-18, 2.4, -92, 0.7, 4.8, 28, concreteMat);
  addBreakableGlass(-18, 2.5, -112, 10, 2.6, Math.PI / 2);
  addBox(-18, 7.4, -132, 0.7, 4.8, 28, concreteMat);
  addBox(-18, 7.4, -88, 0.7, 4.8, 32, concreteMat);
  // West Interior 1F->2F Ramp
  addBox(-50, 2.45, -80, 6.5, 0.5, 16, steelMat, { rotX: Math.atan2(4.9, 15.2) });

  // 2F CEO Suite inside West Wing (x:-54..-30, z:-144..-124, y=5.15)
  addBox(-30, 7.4, -134, 0.7, 4.6, 20, concreteMat);
  addBox(-46, 7.4, -124, 16, 4.6, 0.7, concreteMat);
  addBox(-32, 7.4, -124, 4, 4.6, 0.7, concreteMat);
  addDoor('door_ceo_office', '行政楼2F总裁办公室门', 'sliding_keycard', -36, 5.15, -124, 3.8, 3.6, 0, 'key_admin_ceo');

  // East Wing (x: 18..58, z: -146..-72)
  addBox(38, -0.25, -109, 40, 0.5, 74, tileMat, { noShadow: true });
  addBox(38, 4.9, -114, 40, 0.5, 58, tileMat);
  addBox(38, 9.8, -109, 40, 0.5, 74, concreteDarkMat);
  addBox(58, 4.9, -109, 0.8, 9.8, 74, concreteMat);
  addBox(38, 4.9, -146, 40, 9.8, 0.8, concreteMat);
  addBox(48, 4.9, -72, 20, 9.8, 0.8, concreteMat);
  addBox(24, 4.9, -72, 12, 9.8, 0.8, concreteMat);
  addDoor('door_admin_e_front', '行政东楼正门', 'hinged', 32, 0, -72, 3.4, 3.6, 0);
  addBox(18, 2.4, -132, 0.7, 4.8, 28, concreteMat);
  addBox(18, 2.4, -92, 0.7, 4.8, 28, concreteMat);
  addBreakableGlass(18, 2.5, -112, 10, 2.6, Math.PI / 2);
  addBox(18, 7.4, -132, 0.7, 4.8, 28, concreteMat);
  addBox(18, 7.4, -88, 0.7, 4.8, 32, concreteMat);
  // East Interior 1F->2F Ramp
  addBox(50, 2.45, -80, 6.5, 0.5, 16, steelMat, { rotX: Math.atan2(4.9, 15.2) });

  // 2F Enclosed Glass Skybridge connecting West & East Wings! (x:-18..18, y=4.9, z:-116..-104)
  addBox(0, 4.9, -110, 36, 0.45, 11, tileMat);
  addBox(0, 8.6, -110, 36, 0.4, 11, concreteDarkMat);
  addBreakableGlass(0, 6.75, -104.6, 35, 3.3, 0);
  addBreakableGlass(0, 6.75, -115.4, 35, 3.3, 0);

  // Illuminated Admin Facade Signage & Courtyard Cover
  const adminSign = new THREE.MeshBasicMaterial({ color: 0x10e8a8 });
  addBox(-38, 8.4, -71.4, 24, 0.9, 0.25, adminSign, { noCollider: true, noShadow: true });
  addBox(38, 8.4, -71.4, 24, 0.9, 0.25, adminSign, { noCollider: true, noShadow: true });
  addBox(0, 1.1, -76, 8, 2.2, 1.6, sandbagMat);
  addExplosiveBarrel(22, 0, -80);
  addExplosiveBarrel(-22, 0, -80);

  // Admin Ziplines & Master Power Knife-Switch (Animated Lever)
  addZipline('zip_admin_roof', '行政楼东侧外墙滑索 -> 2F连廊顶层', 62, 0.3, -108, 56, 10.1, -108);
  uavTerminals.push({ id: 'uav_admin', name: '行政楼西翼情报终端', position: new THREE.Vector3(-42, 1.2, -100), cooldownSec: 0 });
  addBox(-42, 0.6, -100, 2.8, 1.2, 1.2, steelMat);
  ammoCrates.push({ id: 'ammo_admin', name: '行政楼2F东翼军械补给箱', position: new THREE.Vector3(38, 5.2, -96), cooldownSec: 0 });

  const powerLeverPos = { x: 46, y: 1.3, z: -96 };
  addBox(47.2, 1.1, -96, 1.0, 2.2, 1.4, steelMat);
  const powerLeverArmPivot = new THREE.Group();
  powerLeverArmPivot.position.set(46.5, 1.4, -96);
  const leverStick = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.75, 0.14), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  leverStick.position.y = 0.35;
  powerLeverArmPivot.add(leverStick);
  powerLeverArmPivot.rotation.z = -0.5;
  scene.add(powerLeverArmPivot);
  createdObjects.push(powerLeverArmPivot);

  // ============================================================================
  // 6. SOUTHWEST: CEMENT PLANT COMPLEX & HELIPAD (x: -195..-95, z: 32..145)
  // ============================================================================
  addBox(-145, 0.05, 88, 105, 0.2, 110, concreteDarkMat, { noShadow: true });
  // 4 Giant Silos + Elevated Conveyor Catwalk
  for (const [sx, sz] of [[-175, 50], [-155, 50], [-175, 72], [-155, 72]]) {
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 6.5, 22, 18), concreteMat);
    silo.position.set(sx, 11, sz);
    silo.castShadow = true;
    silo.receiveShadow = true;
    scene.add(silo);
    createdObjects.push(silo);
    createdColliders.push(world.createCollider(rapier.ColliderDesc.cylinder(11, 6.5).setTranslation(sx, 11, sz)));
    recordNavObstacle(sx, 2, sz, 13, 4, 13, 0);
  }
  addBox(-122, 5.4, 72, 18, 0.5, 42, steelMat); // Catwalk
  addBox(-122, 2.7, 98, 5.5, 0.5, 12, steelMat, { rotX: -Math.atan2(5.4, 11) });
  // Warehouse Hall + Locked Armory Room
  addBox(-122, 0.1, 120, 28, 0.2, 24, tileMat, { noShadow: true });
  addBox(-122, 5.2, 120, 28, 0.4, 24, concreteDarkMat);
  addBox(-136, 2.6, 120, 0.7, 5.2, 24, concreteMat);
  addBox(-108, 2.6, 120, 0.7, 5.2, 24, concreteMat);
  addBox(-122, 2.6, 132, 28, 5.2, 0.7, concreteMat);
  addBox(-129, 2.6, 108, 14, 5.2, 0.7, concreteMat);
  addBox(-112, 2.6, 108, 8, 5.2, 0.7, concreteMat);
  addDoor('door_cement_armory', '水泥厂军械库安全门', 'sliding_keycard', -119, 0, 108, 4.0, 3.8, 0, 'key_admin_vault');
  addExplosiveBarrel(-132, 0, 90);
  addExplosiveBarrel(-115, 5.6, 66);
  addZipline('zip_cement', '水泥厂高架滑索', -102, 0.3, 62, -114, 5.6, 62);
  ammoCrates.push({ id: 'ammo_cement', name: '水泥厂前线弹药箱', position: new THREE.Vector3(-124, 5.7, 74), cooldownSec: 0 });

  // Helipad + Sculpted 3D Tactical Helicopter! (x:-168, z:120)
  addBox(-168, 0.2, 120, 22, 0.3, 22, steelMat, { noShadow: true });
  const heliGrp = new THREE.Group();
  heliGrp.position.set(-168, 0.4, 120);
  const hHull = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.1, 7.2), new THREE.MeshStandardMaterial({ color: 0x3b4439, roughness: 0.45, metalness: 0.5 }));
  hHull.position.y = 1.4;
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 5.2), new THREE.MeshStandardMaterial({ color: 0x2a3129 }));
  hTail.position.set(0, 1.7, 5.4);
  const hGlass = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.8), new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 }));
  hGlass.position.set(0, 1.65, -3.1);
  const rotorHub = new THREE.Group();
  rotorHub.position.set(0, 2.75, 0);
  const blade1 = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.08, 0.35), steelMat);
  const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.08, 11.5), steelMat);
  rotorHub.add(blade1, blade2);
  heliGrp.add(hHull, hTail, hGlass, rotorHub);
  scene.add(heliGrp);
  createdObjects.push(heliGrp);

  // ============================================================================
  // 7. SOUTHEAST: SUBSTATION, ROTATING RADAR TOWER & MANDELBRICK (x: 95..205, z: 32..145)
  // ============================================================================
  addBox(148, 0.05, 88, 108, 0.2, 108, concreteMat, { noShadow: true });
  for (const tx of [112, 132, 152, 172]) {
    addBox(tx, 1.8, 55, 4.2, 3.6, 5.0, steelMat);
    addBox(tx, 1.8, 112, 4.2, 3.6, 5.0, steelMat);
  }
  // Substation Control House + Breakable Glass (hollow interior!)
  addBox(122, 0.12, 84, 18, 0.2, 14, tileMat, { noShadow: true });
  addBox(122, 4.9, 84, 18, 0.45, 14, concreteDarkMat);
  addBox(113, 2.4, 84, 0.6, 4.8, 14, concreteMat);
  addBox(131, 2.4, 84, 0.6, 4.8, 14, concreteMat);
  addBox(122, 2.4, 77, 18, 4.8, 0.6, concreteMat);
  addBox(116, 2.4, 91, 6, 4.8, 0.6, concreteMat);
  addBox(128, 2.4, 91, 6, 4.8, 0.6, concreteMat);
  addDoor('door_sub_ctrl', '变电站控制室门', 'hinged', 119, 0, 91, 3.4, 3.6, 0);
  addBreakableGlass(122, 2.6, 77.3, 6, 1.8, 0);
  uavTerminals.push({ id: 'uav_sub', name: '变电站无人机侦察终端', position: new THREE.Vector3(122, 1.2, 83), cooldownSec: 0 });

  // Tall Radar Tower with Rotating Phased-Array Dish! (x: 180, z: 74)
  addBox(180, 9.0, 74, 10, 0.5, 10, steelMat);
  addBox(180, 4.5, 86, 4.2, 0.5, 16, steelMat, { rotX: -Math.atan2(9.0, 14.5) });
  const radarDishPivot = new THREE.Group();
  radarDishPivot.position.set(180, 12.2, 74);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 1.2, 0.8, 14), steelMat);
  dish.rotation.x = Math.PI / 3;
  const dishFeed = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), new THREE.MeshBasicMaterial({ color: 0x0dd39e }));
  dishFeed.position.set(0, 1.4, -1.6);
  radarDishPivot.add(dish, dishFeed);
  scene.add(radarDishPivot);
  createdObjects.push(radarDishPivot);
  addZipline('zip_radar', '变电站高塔快速索降滑索', 170, 0.3, 74, 176, 9.3, 74);
  ammoCrates.push({ id: 'ammo_sub', name: '变电站特种弹药箱', position: new THREE.Vector3(154, 0.5, 84), cooldownSec: 0 });
  addExplosiveBarrel(140, 0, 64);
  addExplosiveBarrel(166, 0, 104);

  // MandelBrick Decoding Console
  const mandelDecoderPos = { x: 148, y: 1.0, z: 86 };
  addBox(148, 1.1, 86, 2.2, 2.2, 1.6, steelMat);
  const mandelBeacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.55, 0),
    new THREE.MeshBasicMaterial({ color: 0x0dd39e, wireframe: true })
  );
  mandelBeacon.position.set(148, 3.0, 86);
  scene.add(mandelBeacon);
  createdObjects.push(mandelBeacon);

  // ============================================================================
  // 8. INSTANCED ALPINE PINE FOREST (68 Trees) & GRANITE BOULDERS (36 Rocks)
  // ============================================================================
  const treeCoords: [number, number, number][] = [
    [-42, 185, 1.2], [-65, 165, 1.3], [-48, 130, 1.1], [-75, 105, 1.4], [-38, 62, 1.2],
    [42, 185, 1.3], [62, 162, 1.2], [52, 128, 1.4], [78, 102, 1.1], [38, 62, 1.2],
    [-125, 165, 1.5], [-165, 175, 1.3], [-210, 110, 1.6], [-215, 45, 1.4], [-195, -25, 1.2],
    [125, 165, 1.4], [170, 172, 1.3], [218, 105, 1.5], [220, 42, 1.3], [198, -22, 1.2],
    [-145, -62, 1.3], [-120, -95, 1.5], [-92, -135, 1.2], [-155, -145, 1.6],
    [145, -62, 1.4], [120, -95, 1.3], [92, -135, 1.5], [155, -145, 1.2],
    [-82, 42, 1.1], [82, 42, 1.1], [-45, -42, 1.2], [45, -42, 1.2],
    // Extended perimeter pines for rich alpine basin silhouette
    [-34, 152, 1.05], [34, 152, 1.15], [-55, 145, 1.3], [58, 146, 1.25],
    [-88, 140, 1.45], [88, 142, 1.35], [-66, 92, 1.2], [68, 92, 1.15],
    [-54, 42, 1.3], [56, 44, 1.2], [-115, 185, 1.4], [115, 188, 1.5],
    [-188, 160, 1.6], [192, 165, 1.5], [-225, 145, 1.7], [228, 140, 1.6],
    [-228, -5, 1.5], [228, -8, 1.45], [-215, -75, 1.6], [218, -72, 1.55],
    [-180, -125, 1.45], [182, -122, 1.4], [-115, -165, 1.35], [115, -168, 1.45],
    [-72, -168, 1.2], [74, -166, 1.25], [-95, -55, 1.3], [95, -55, 1.3],
    [-64, -26, 1.15], [64, -26, 1.2], [-32, 118, 1.05], [32, 112, 1.1],
    [-30, 88, 1.0], [32, 88, 1.05], [-76, 178, 1.35], [76, 176, 1.3],
  ];

  const tCount = treeCoords.length;
  const trunkInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.34, 2.8, 7), woodMat, tCount);
  const bough1Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(2.3, 3.8, 8), foliageMat, tCount);
  const bough2Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(1.75, 3.4, 8), foliageDarkMat, tCount);
  const bough3Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(1.15, 2.8, 8), foliageMat, tCount);
  for (const im of [trunkInst, bough1Inst, bough2Inst, bough3Inst]) {
    im.castShadow = true;
    im.receiveShadow = true;
  }

  const dummy = new THREE.Object3D();
  treeCoords.forEach(([tx, tz, sc], idx) => {
    const rotY = (idx * 1.618) % (Math.PI * 2);
    dummy.position.set(tx, 1.4 * sc, tz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(tx, 3.5 * sc, tz);
    dummy.updateMatrix();
    bough1Inst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(tx, 5.2 * sc, tz);
    dummy.rotation.y = rotY + 0.5;
    dummy.updateMatrix();
    bough2Inst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(tx, 6.8 * sc, tz);
    dummy.rotation.y = rotY + 1.0;
    dummy.updateMatrix();
    bough3Inst.setMatrixAt(idx, dummy.matrix);

    createdColliders.push(world.createCollider(rapier.ColliderDesc.cylinder(1.5 * sc, 0.36 * sc).setTranslation(tx, 1.5 * sc, tz)));
  });
  scene.add(trunkInst, bough1Inst, bough2Inst, bough3Inst);
  createdObjects.push(trunkInst, bough1Inst, bough2Inst, bough3Inst);

  // Instanced Valley Granite Boulders (adds natural ground cover & organic scale!)
  const rockMat = new THREE.MeshStandardMaterial({
    map: concreteDarkPbr.map,
    bumpMap: concreteDarkPbr.bumpMap,
    bumpScale: 0.14,
    color: 0x73797f,
    roughness: 0.92,
  });
  const rockCoords: [number, number, number][] = [
    [-26, 134, 1.3], [26, 126, 1.5], [-34, 96, 1.7], [34, 96, 1.4], [-22, 68, 1.2], [22, 66, 1.4],
    [-46, 28, 1.8], [46, 28, 1.6], [-72, -26, 1.9], [72, -28, 1.7], [-58, -56, 1.5], [58, -56, 1.6],
    [-86, -86, 2.0], [86, -86, 1.9], [-98, 118, 1.5], [98, 116, 1.4], [-78, 152, 1.6], [78, 150, 1.5],
    [-142, 148, 1.8], [142, 150, 1.7], [-185, 22, 2.1], [185, 22, 2.0], [-148, -32, 1.8], [148, -32, 1.7],
    [-112, -130, 1.9], [112, -130, 1.8], [-44, 188, 1.5], [44, 188, 1.4], [-18, 198, 1.3], [18, 196, 1.2],
    [-38, -28, 1.4], [38, -28, 1.3], [-16, 36, 1.1], [18, 36, 1.2], [-66, 62, 1.5], [66, 60, 1.5],
  ];
  const rockInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.15, 0), rockMat, rockCoords.length);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  rockCoords.forEach(([rx, rz, sc], idx) => {
    dummy.position.set(rx, sc * 0.55, rz);
    dummy.rotation.set(idx * 0.6, idx * 1.1, idx * 0.4);
    dummy.scale.set(sc * 1.2, sc * 0.72, sc * 1.0);
    dummy.updateMatrix();
    rockInst.setMatrixAt(idx, dummy.matrix);
    createdColliders.push(world.createCollider(rapier.ColliderDesc.ball(sc * 0.85).setTranslation(rx, sc * 0.55, rz)));
    recordNavObstacle(rx, 1, rz, sc * 2.0, 2, sc * 2.0, 0);
  });
  scene.add(rockInst);
  createdObjects.push(rockInst);

  // Valley Highway Cover Containers & Sandbags
  addBox(-12, 1.5, 115, 2.8, 3.0, 7.2, containerTeal, { rotY: 0.14 });
  addBox(12, 1.5, 102, 2.8, 3.0, 7.2, containerRust, { rotY: -0.12 });
  addBox(-11, 1.5, 52, 2.8, 3.0, 7.2, containerAmber, { rotY: -0.2 });
  addBox(13, 1.5, 48, 2.8, 3.0, 7.2, containerTeal, { rotY: 0.18 });
  addBox(-24, 0.85, -48, 5.2, 1.7, 1.4, sandbagMat);
  addBox(24, 0.85, -48, 5.2, 1.7, 1.4, sandbagMat);

  // ============================================================================
  // 9. EXTRACTION POINTS
  // ============================================================================
  const extractions: ExtractionPointDef[] = [
    {
      id: 'extract_west_highway',
      name: '西区公路检查站 (常驻撤离)',
      conditionLabel: '常驻开启 · 保持停留8秒',
      type: 'always',
      position: { x: -198, y: 0, z: -48 },
      radius: 6.5,
      active: true,
    },
    {
      id: 'extract_east_gate',
      name: '东区大坝检查口 (常驻撤离)',
      conditionLabel: '常驻开启 · 保持停留8秒',
      type: 'always',
      position: { x: 198, y: 0, z: -48 },
      radius: 6.5,
      active: true,
    },
    {
      id: 'extract_admin_elevator',
      name: '行政楼B1秘密电梯',
      conditionLabel: '需先在行政东楼1F拉下动力总闸',
      type: 'power_lever',
      position: { x: 16, y: -4.5, z: -128 },
      radius: 5.0,
      active: false,
    },
    {
      id: 'extract_no_backpack',
      name: '南区排洪涵洞 (丢包撤离)',
      conditionLabel: '须卸下背包仅带胸挂与安全箱撤离',
      type: 'no_backpack',
      position: { x: 24, y: 0, z: 205 },
      radius: 5.5,
      active: true,
    },
    {
      id: 'extract_helipad',
      name: '水泥厂停机坪 (付费撤离)',
      conditionLabel: '消耗 ₮50,000 呼叫武装直升机撤离',
      type: 'paid',
      costTekniq: 50000,
      position: { x: -168, y: 0.3, z: 120 },
      radius: 7.5,
      active: true,
    },
  ];

  for (const ext of extractions) {
    const col = ext.type === 'always' ? 0x0dd39e : ext.type === 'power_lever' ? 0xf59e0b : 0x38bdf8;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(ext.radius - 0.35, ext.radius, 32),
      new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(ext.position.x, ext.position.y + 0.14, ext.position.z);
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.75, 22, 10),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.24 })
    );
    pillar.position.set(ext.position.x, ext.position.y + 11, ext.position.z);
    scene.add(ring, pillar);
    createdObjects.push(ring, pillar);
  }

  // ============================================================================
  // 10. ANIMATED 3D MODELED LOOT CONTAINERS (50+ across all compounds!)
  // ============================================================================
  const containers: LootContainerState[] = [];
  const animatedContainers: AnimatedContainerEntry[] = [];
  const lootMult = mode === 'classified' ? 2.4 : 1.0;

  const generateContainerItems = (
    type: LootContainerState['type'],
    w: number,
    h: number,
    zoneTier: 'vault' | 'high' | 'mid' | 'med' | 'weapon'
  ): ItemInstance[] => {
    const items: ItemInstance[] = [];
    const roll = Math.random();
    const tryAdd = (tplId: string, stack = 1) => {
      insertItemIntoGrid(w, h, items, createItemInstance(tplId, { stackCount: stack, searched: false }));
    };

    if (zoneTier === 'vault') {
      const redPool = ['relic_heart_of_africa', 'relic_quantum_core', 'relic_gold_tank', 'relic_portable_radar'];
      if (roll < 0.62 * lootMult) tryAdd(redPool[Math.floor(Math.random() * redPool.length)]);
      else tryAdd('loot_gold_bar');
      if (Math.random() < 0.75) tryAdd('loot_rolex');
      if (Math.random() < 0.6) tryAdd('loot_gold_coin');
      if (Math.random() < 0.5) tryAdd('loot_ssd');
    } else if (type === 'safe' || type === 'electronic_safe') {
      if (Math.random() < 0.18 * lootMult) tryAdd('relic_heart_of_africa');
      else if (Math.random() < 0.4 * lootMult) tryAdd('loot_gold_bar');
      if (Math.random() < 0.6) tryAdd('loot_rolex');
      if (Math.random() < 0.7) tryAdd('loot_gold_coin');
    } else if (type === 'server') {
      if (Math.random() < 0.2 * lootMult) tryAdd('relic_quantum_core');
      if (Math.random() < 0.45 * lootMult) tryAdd('loot_gpu');
      tryAdd('loot_ssd');
      tryAdd('loot_cpu');
    } else if (type === 'weapon_case') {
      const wpns = ['wpn_akm', 'wpn_vector', 'wpn_scarh', 'wpn_asval', 'wpn_svd'];
      tryAdd(wpns[Math.floor(Math.random() * wpns.length)]);
      const ammos = ['ammo_556_m855a1', 'ammo_762x39_bp', 'ammo_9x39_sp6'];
      tryAdd(ammos[Math.floor(Math.random() * ammos.length)], 40);
      if (Math.random() < 0.35) tryAdd('helm_t4');
    } else if (type === 'med_case') {
      tryAdd('med_ifak');
      if (Math.random() < 0.7) tryAdd('med_surgical');
      tryAdd('med_tourniquet', 2);
      if (Math.random() < 0.55) tryAdd('med_painkiller', 2);
      if (Math.random() < 0.45) tryAdd('loot_blood_monitor');
    } else {
      const midPool = [
        'loot_gunpowder_green',
        'loot_toolset',
        'loot_radio',
        'loot_camera',
        'loot_wire',
        'loot_battery_aa',
        'loot_screws',
        'loot_tape',
        'rep_armor_kit',
      ];
      for (let i = 0; i < 3; i++) tryAdd(midPool[Math.floor(Math.random() * midPool.length)]);
      if (Math.random() < 0.28 * lootMult) tryAdd('loot_drone_fc');
    }
    return items;
  };

  const spawnContainer = (
    id: string,
    name: string,
    type: LootContainerState['type'],
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    zoneTier: 'vault' | 'high' | 'mid' | 'med' | 'weapon',
    lockedDoorId?: string,
    guaranteedRelicId?: string
  ) => {
    const colorMap: Record<LootContainerState['type'], number> = {
      safe: 0xd97706,
      electronic_safe: 0xb91c1c,
      server: 0x0f766e,
      weapon_case: 0x3b4d3e,
      med_case: 0xd1d5db,
      toolbox: 0x991b1b,
      duffel: 0x4b5563,
      corpse: 0x262626,
    };
    const bodyW = type === 'weapon_case' ? 1.55 : type === 'server' ? 0.95 : 0.9;
    const bodyH = type === 'weapon_case' ? 0.5 : type === 'server' ? 1.85 : 0.85;
    const bodyD = type === 'weapon_case' ? 0.68 : 0.75;

    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    const mat = new THREE.MeshStandardMaterial({ color: colorMap[type], roughness: 0.42, metalness: 0.58 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.8 });

    const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), mat);
    baseMesh.position.y = bodyH * 0.5;
    baseMesh.castShadow = true;
    grp.add(baseMesh);

    // Lid Pivot for animated 75° opening!
    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, bodyH, -bodyD * 0.5);
    const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(bodyW + 0.04, 0.1, bodyD + 0.04), trimMat);
    lidMesh.position.set(0, 0.05, bodyD * 0.5);
    lidPivot.add(lidMesh);

    if (type === 'safe' || type === 'electronic_safe') {
      const keypad = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.06), new THREE.MeshBasicMaterial({ color: type === 'electronic_safe' ? 0xef4444 : 0xf59e0b }));
      keypad.position.set(0.2, bodyH * 0.55, bodyD * 0.52);
      grp.add(keypad);
    }
    grp.add(lidPivot);
    scene.add(grp);
    createdObjects.push(grp);
    createdColliders.push(world.createCollider(rapier.ColliderDesc.cuboid(bodyW * 0.5, bodyH * 0.5, bodyD * 0.5).setTranslation(x, y + bodyH * 0.5, z)));

    const items = generateContainerItems(type, w, h, zoneTier);
    if (guaranteedRelicId) {
      const gInst = createItemInstance(guaranteedRelicId, { searched: false });
      items.unshift(gInst);
      const packed: ItemInstance[] = [];
      for (const it of items) insertItemIntoGrid(w, h, packed, it);
      items.length = 0;
      items.push(...packed);
    }

    const contObj: LootContainerState = {
      id,
      name,
      type,
      position: { x, y: y + bodyH * 0.5, z },
      width: w,
      height: h,
      items,
      openedOnce: false,
      lockedDoorId,
    };
    containers.push(contObj);
    animatedContainers.push({ container: contObj, lidPivot, openAlpha: 0 });
  };

  // Visitor Center & South Insertion Containers
  spawnContainer('cnt_south_supply', '游客中心·前线空投侦察补给箱', 'safe', 5.2, 0, 164, 4, 4, 'high', undefined, 'loot_rolex');
  spawnContainer('cnt_visitor_med', '游客中心·医疗急救柜', 'med_case', -15, 0, 174, 4, 3, 'med');
  spawnContainer('cnt_visitor_wpn', '游客中心·安保武器箱', 'weapon_case', 16, 0, 175, 6, 4, 'weapon');

  // Bridge Checkpoint Containers
  spawnContainer('cnt_bridge_wpn', '大桥军事检查站武器箱', 'weapon_case', -6, 0.2, 8, 6, 4, 'weapon');
  spawnContainer('cnt_bridge_med', '大桥伤员救护箱', 'med_case', 6, 0.2, -10, 4, 3, 'med');

  // Admin B1 Vault + West/East Wings + 2F Skybridge + CEO Suite
  spawnContainer('cnt_b1_vault_1', 'B1电子金库·绝密保险柜A', 'electronic_safe', -17, -4.5, -130, 5, 5, 'vault', 'door_b1_vault', 'relic_heart_of_africa');
  spawnContainer('cnt_b1_vault_2', 'B1电子金库·绝密保险柜B', 'electronic_safe', -10, -4.5, -130, 5, 5, 'vault', 'door_b1_vault');
  spawnContainer('cnt_b1_armory', 'B1金库·航空武器箱', 'weapon_case', -15, -4.5, -122, 6, 4, 'weapon', 'door_b1_vault');

  spawnContainer('cnt_ceo_safe', '总裁室·电子大保险柜', 'electronic_safe', -42, 5.15, -138, 5, 5, 'vault', 'door_ceo_office', 'relic_gold_tank');
  spawnContainer('cnt_ceo_server', '总裁室·机密工作站', 'server', -34, 5.15, -138, 4, 4, 'high', 'door_ceo_office');
  spawnContainer('cnt_2f_skybridge_case', '2F空中玻璃连廊武器箱', 'weapon_case', 0, 5.15, -110, 6, 4, 'weapon');
  spawnContainer('cnt_2f_e_med', '行政东楼2F医务室', 'med_case', 36, 5.15, -120, 4, 3, 'med');
  spawnContainer('cnt_1f_w_server1', '行政西楼机密服务器A', 'server', -48, 0, -120, 4, 4, 'high');
  spawnContainer('cnt_1f_w_server2', '行政西楼机密服务器B', 'server', -48, 0, -110, 4, 4, 'high');
  spawnContainer('cnt_1f_e_safe', '行政东楼1F保险柜', 'safe', 38, 0, -128, 4, 4, 'high');
  spawnContainer('cnt_1f_e_duffel', '行政东楼1F大厅旅行袋', 'duffel', 30, 0, -86, 4, 4, 'mid');

  // Cement Plant Containers
  spawnContainer('cnt_cement_armory_safe', '水泥厂军械库·电子保险柜', 'electronic_safe', -126, 0, 125, 5, 5, 'vault', 'door_cement_armory', 'relic_portable_radar');
  spawnContainer('cnt_cement_armory_wpn', '水泥厂军械库·航空箱', 'weapon_case', -116, 0, 125, 6, 4, 'weapon', 'door_cement_armory');
  spawnContainer('cnt_cement_catwalk_safe', '水泥厂高台控制保险箱', 'safe', -122, 5.65, 68, 4, 4, 'high');
  spawnContainer('cnt_cement_tool', '水泥厂工业工具柜', 'toolbox', -144, 0, 88, 4, 4, 'mid');

  // Substation & MandelBrick Containers
  spawnContainer('cnt_sub_mandel', '变电站·曼德尔砖量子箱', 'electronic_safe', 148, 0, 80, 4, 4, 'high', undefined, 'relic_mandel_brick');
  spawnContainer('cnt_sub_ctrl_server', '变电站控制室机密服务器', 'server', 120, 0, 81, 4, 4, 'high');
  spawnContainer('cnt_sub_med', '变电站战地急救箱', 'med_case', 138, 0, 102, 4, 3, 'med');
  spawnContainer('cnt_tower_wpn', '雷达高塔狙击武器箱', 'weapon_case', 180, 9.25, 74, 6, 4, 'weapon');

  // Parachute Supply Airdrop (spawned when Admin Power Lever is pulled!)
  let airdropGroup: THREE.Group | null = null;
  let airdropDescending = false;
  const triggerAirdrop = () => {
    if (airdropGroup) return;
    airdropGroup = new THREE.Group();
    airdropGroup.position.set(0, 68, 12);
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 1.8), new THREE.MeshStandardMaterial({ color: 0x0f766e, metalness: 0.5 }));
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    beacon.position.y = 0.9;
    const chute = new THREE.Mesh(new THREE.ConeGeometry(3.5, 2.2, 12), new THREE.MeshStandardMaterial({ color: 0xeab308, side: THREE.DoubleSide }));
    chute.position.y = 5.5;
    airdropGroup.add(crate, beacon, chute);
    scene.add(airdropGroup);
    createdObjects.push(airdropGroup);
    airdropDescending = true;
  };

  let powerLeverActivated = false;

  const updateWorldAnimations = (dt: number) => {
    // Rotating Substation Radar Dish & Helicopter Blades
    radarDishPivot.rotation.y += dt * 0.85;
    rotorHub.rotation.y += dt * 4.5;
    mandelBeacon.rotation.y += dt * 1.4;

    // Master Power Knife-Switch Animation
    if (powerLeverActivated && powerLeverArmPivot.rotation.z < 0.85) {
      powerLeverArmPivot.rotation.z = Math.min(0.85, powerLeverArmPivot.rotation.z + dt * 4.2);
    }

    // Airdrop Parachute Descent onto Bridge Plaza
    if (airdropGroup && airdropDescending) {
      airdropGroup.position.y -= dt * 14;
      if (airdropGroup.position.y <= 0.9) {
        airdropGroup.position.y = 0.9;
        airdropDescending = false;
        spawnContainer('cnt_airdrop', 'GTI 紧急空投绝密补给箱', 'electronic_safe', 0, 0.2, 12, 5, 5, 'vault', undefined, 'relic_quantum_core');
      }
    }

    // Hinged & Sliding Doors Smooth Spring Animation
    for (const d of doors) {
      const target = d.isOpen ? 1 : 0;
      if (Math.abs(d.openAlpha - target) > 0.002) {
        d.openAlpha += (target - d.openAlpha) * (1 - Math.exp(-dt * 10.5));
        const b = d.openAlpha;
        const eased = d.isOpen ? 1 + 0.18 * Math.pow(b - 1, 3) + 0.08 * Math.pow(b - 1, 2) : b;
        if (d.kind === 'hinged') {
          const baseY = d.pivot.userData.baseRotY ?? 0;
          d.pivot.rotation.y = baseY + eased * (Math.PI * 0.48);
        } else {
          d.pivot.position.y = d.basePos.y + eased * 3.8;
        }
      }
    }

    // Animated Container Lids (75 degrees brisk latch pop + overshoot cushion)
    for (const ac of animatedContainers) {
      if (ac.container.openedOnce && ac.openAlpha < 1 && ac.lidPivot) {
        ac.openAlpha = Math.min(1, ac.openAlpha + dt / 0.36);
        const a = ac.openAlpha;
        const eased = 1 + 1.4 * Math.pow(a - 1, 3) + 0.4 * Math.pow(a - 1, 2);
        ac.lidPivot.rotation.x = -eased * 1.28;
      }
    }
  };

  for (const d of doors) {
    d.pivot.userData.baseRotY = d.pivot.rotation.y;
  }

  return {
    containers,
    animatedContainers,
    extractions,
    doors,
    ziplines,
    uavTerminals,
    ammoCrates,
    explosiveBarrels,
    breakableGlass,
    destructibleRaycastMeshes,
    staticObstacleBoxes,
    powerLeverPos,
    powerLeverArmPivot,
    get powerLeverActivated() {
      return powerLeverActivated;
    },
    set powerLeverActivated(val: boolean) {
      powerLeverActivated = val;
    },
    triggerAirdrop,
    mandelDecoderPos,
    mandelBrickSpawnedOnMap: true,
    poiList: [
      { id: 'poi_admin', name: '行政双子楼 & 2F连廊 & B1金库', x: 0, z: -112, danger: '极高危 · Boss赛伊德' },
      { id: 'poi_bridge', name: '中央多拱大桥检查站', x: 0, z: 3, danger: '中危 · 交火咽喉' },
      { id: 'poi_cement', name: '西南水泥厂 & 停机坪', x: -145, z: 88, danger: '中危 · 工业物资' },
      { id: 'poi_substation', name: '东南变电站 & 雷达站', x: 148, z: 86, danger: '高危 · 曼德尔砖台' },
      { id: 'poi_visitor', name: '南区游客接待中心', x: 0, z: 169, danger: '低危 · 出生区' },
    ],
    patrolWaypoints: [
      { x: -140, y: 0.4, z: 85 },
      { x: -120, y: 0.4, z: 45 },
      { x: -14, y: 0.4, z: 4 },
      { x: 14, y: 0.4, z: -4 },
      { x: 138, y: 0.4, z: 65 },
      { x: 152, y: 0.4, z: 105 },
      { x: 26, y: 0.4, z: -60 },
      { x: -26, y: 0.4, z: -60 },
      { x: 34, y: 0.4, z: -108 },
      { x: -34, y: 0.4, z: -108 },
    ],
    coverPoints: [
      { x: -15.5, y: 0.4, z: 115 },
      { x: 15.5, y: 0.4, z: 102 },
      { x: -14.5, y: 0.4, z: 52 },
      { x: 16.5, y: 0.4, z: 48 },
      { x: -4.5, y: 0.4, z: 12 },
      { x: 5.5, y: 0.4, z: -12 },
      { x: -24, y: 0.4, z: -45 },
      { x: 24, y: 0.4, z: -45 },
      { x: 0, y: 0.4, z: -73 },
      { x: -144, y: 0.4, z: 88 },
      { x: -136, y: 0.4, z: 68 },
      { x: 140, y: 0.4, z: 64 },
      { x: 162, y: 0.4, z: 102 },
      { x: 34, y: 0.4, z: -88 },
      { x: -34, y: 0.4, z: -88 },
      { x: 34, y: 0.4, z: -124 },
      { x: -34, y: 0.4, z: -124 },
    ],
    operatorSpawnPoints: [
      { x: -165, y: 0.4, z: -72 },
      { x: 165, y: 0.4, z: -72 },
      { x: -175, y: 0.4, z: 32 },
      { x: 175, y: 0.4, z: 32 },
    ],
    playerSpawn: { x: 0, y: 0.5, z: 174 },
    saeedSpawn: { x: 30, y: 0.4, z: -118 },
    staticVisualMeshes,
    updateWorldAnimations,
    cleanup: () => {
      for (const obj of createdObjects) {
        scene.remove(obj);
        disposeObjectTree(obj);
      }
      for (const col of createdColliders) {
        try {
          world.removeCollider(col, true);
        } catch {
          // ignore
        }
      }
    },
  };
}
