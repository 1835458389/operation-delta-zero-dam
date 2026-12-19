import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { BodyPartId, ItemInstance } from '../core/types';
import { ProceduralTextureFactory } from '../engine/ProceduralTexturesAndAudio';
import { disposeObjectTree } from '../engine/SceneDisposal';
import { createInitialHealthState, HealthSystemState } from '../systems/BallisticsAndHealth';
import { createItemInstance } from '../systems/GridInventory';

export interface RangeDummyTarget {
  id: string;
  label: string;
  distanceMeters: number;
  position: { x: number; y: number; z: number };
  armorTier: number;
  health: HealthSystemState;
  helmetItem: ItemInstance | null;
  armorItem: ItemInstance | null;
  hitboxes: THREE.Mesh[];
  group: THREE.Group;
}

export interface ShootingRangeWorldData {
  dummies: RangeDummyTarget[];
  staticVisualMeshes: THREE.Object3D[];
  playerSpawn: { x: number; y: number; z: number };
  setDummyArmorTier: (tier: number) => void;
  resetDummies: () => void;
  cleanup: () => void;
}

export function buildShootingRangeWorld(
  rapier: typeof RAPIER_NS,
  world: RAPIER_NS.World,
  scene: THREE.Scene,
  texFactory: ProceduralTextureFactory
): ShootingRangeWorldData {
  const createdObjects: THREE.Object3D[] = [];
  const createdColliders: RAPIER_NS.Collider[] = [];
  const staticVisualMeshes: THREE.Object3D[] = [];

  const addBox = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    scene.add(mesh);
    createdObjects.push(mesh);
    staticVisualMeshes.push(mesh);
    createdColliders.push(world.createCollider(rapier.ColliderDesc.cuboid(w * 0.5, h * 0.5, d * 0.5).setTranslation(x, y, z)));
    return mesh;
  };

  scene.background = new THREE.Color(0x1b2128);
  scene.fog = new THREE.FogExp2(0x1b2128, 0.008);

  const hemi = new THREE.HemisphereLight(0xdcebf7, 0x2a2e33, 0.9);
  scene.add(hemi);
  createdObjects.push(hemi);

  const dir = new THREE.DirectionalLight(0xfff5e4, 1.3);
  dir.position.set(12, 22, 16);
  dir.castShadow = true;
  scene.add(dir);
  createdObjects.push(dir);

  const concrete = new THREE.MeshStandardMaterial({ map: texFactory.getConcreteTexture(6, 12), roughness: 0.85 });
  const floorMat = new THREE.MeshStandardMaterial({ map: texFactory.getTileFloorTexture(10, 20), roughness: 0.65 });
  const steelMat = new THREE.MeshStandardMaterial({ map: texFactory.getSteelPlateTexture(4, 2), roughness: 0.45, metalness: 0.7 });

  // Range Floor & Walls
  addBox(0, -0.5, -24, 34, 1, 72, floorMat);
  addBox(-16, 4, -24, 1, 9, 72, concrete);
  addBox(16, 4, -24, 1, 9, 72, concrete);
  addBox(0, 4, -59, 34, 9, 1, concrete);
  addBox(0, 4, 12, 34, 9, 1, concrete);

  // Shooting Stall Counter
  addBox(0, 0.55, 1.5, 16, 1.1, 0.9, steelMat);
  // Distance Lanes
  for (const dz of [-14, -29, -48]) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(28, 0.03, 0.25),
      new THREE.MeshBasicMaterial({ color: 0x0dd39e })
    );
    strip.position.set(0, 0.02, dz);
    scene.add(strip);
    createdObjects.push(strip);
  }

  let activeTier = 4;
  const dummies: RangeDummyTarget[] = [];

  const createDummy = (id: string, label: string, x: number, z: number, dist: number): RangeDummyTarget => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 0.14, 12), steelMat);
    stand.position.y = 0.07;
    group.add(stand);

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.7 });
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x16242a, roughness: 0.45, metalness: 0.6 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x0dd39e, roughness: 0.3 });

    const hitboxes: THREE.Mesh[] = [];
    const addPart = (part: BodyPartId, w: number, h: number, d: number, px: number, py: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(px, py, 0);
      m.userData = { dummyId: id, part };
      group.add(m);
      hitboxes.push(m);
    };

    addPart('head', 0.26, 0.28, 0.26, 0, 1.62, headMat);
    addPart('thorax', 0.46, 0.44, 0.28, 0, 1.24, armorMat);
    addPart('stomach', 0.42, 0.26, 0.26, 0, 0.88, armorMat);
    addPart('leftArm', 0.16, 0.56, 0.16, -0.34, 1.15, bodyMat);
    addPart('rightArm', 0.16, 0.56, 0.16, 0.34, 1.15, bodyMat);
    addPart('leftLeg', 0.18, 0.74, 0.18, -0.13, 0.38, bodyMat);
    addPart('rightLeg', 0.18, 0.74, 0.18, 0.13, 0.38, bodyMat);

    scene.add(group);
    createdObjects.push(group);

    return {
      id,
      label,
      distanceMeters: dist,
      position: { x, y: 0, z },
      armorTier: activeTier,
      health: createInitialHealthState(),
      helmetItem: createItemInstance(`helm_t${activeTier}`),
      armorItem: createItemInstance(`armor_t${activeTier}`),
      hitboxes,
      group,
    };
  };

  dummies.push(createDummy('dummy_15', '15m 近距靶', -4.5, -14, 15));
  dummies.push(createDummy('dummy_30', '30m 中距靶', 0, -29, 30));
  dummies.push(createDummy('dummy_50', '50m 远距靶', 5.0, -48, 50));

  const setDummyArmorTier = (tier: number) => {
    activeTier = Math.max(0, Math.min(6, tier));
    for (const d of dummies) {
      d.armorTier = activeTier;
      d.health = createInitialHealthState();
      d.helmetItem = activeTier > 0 ? createItemInstance(`helm_t${activeTier}`) : null;
      d.armorItem = activeTier > 0 ? createItemInstance(`armor_t${activeTier}`) : null;
    }
  };

  const resetDummies = () => setDummyArmorTier(activeTier);

  return {
    dummies,
    staticVisualMeshes,
    playerSpawn: { x: 0, y: 0.4, z: 5.5 },
    setDummyArmorTier,
    resetDummies,
    cleanup: () => {
      for (const obj of createdObjects) {
        scene.remove(obj);
        disposeObjectTree(obj);
      }
      for (const col of createdColliders) world.removeCollider(col, true);
    },
  };
}
