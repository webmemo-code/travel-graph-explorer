import * as THREE from 'three';

/**
 * Empty `group`, disposing the geometry and materials of everything in it. Group.clear() only
 * detaches, so geometries replaced on each selection stayed registered with the renderer (#163).
 * Only for groups that own what they hold: shared geometry or materials must not go through here.
 */
export function clearAndDispose(group: THREE.Object3D): void {
  group.traverse((o) => {
    if (o === group) return;
    const { geometry, material } = o as THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    geometry?.dispose();
    for (const m of Array.isArray(material) ? material : material ? [material] : []) m.dispose();
  });
  group.clear();
}
