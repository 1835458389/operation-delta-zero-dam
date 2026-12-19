import * as THREE from 'three';

/**
 * Recursively disposes geometries and materials in an Object3D subtree,
 * optionally skipping shared textures cached by ProceduralTextureFactory.
 */
export function disposeObjectTree(
  root: THREE.Object3D,
  options?: { disposeTextures?: boolean }
): { geometriesDisposed: number; materialsDisposed: number } {
  let geometriesDisposed = 0;
  let materialsDisposed = 0;
  const disposeTextures = options?.disposeTextures ?? false;
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
      geometriesDisposed++;
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || seenMats.has(m)) continue;
        seenMats.add(m);
        if (disposeTextures) {
          const std = m as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.bumpMap?.dispose();
          std.normalMap?.dispose();
          std.roughnessMap?.dispose();
          std.emissiveMap?.dispose();
        }
        m.dispose();
        materialsDisposed++;
      }
    }
  });

  return { geometriesDisposed, materialsDisposed };
}
