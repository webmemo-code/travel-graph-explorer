// Coupling ring (#88): a selected portrait or emblem no longer sends its focus
// lines from the middle of the face. A thin ring around it, always facing the
// camera, carries one coupling point per kind of target, and every line leaves
// from its kind's point: articles from the bottom (they lie on the skin), places
// left, topics top-left, the other author top, companies top-right, trips right.
import * as THREE from 'three';

export type CouplingKind = 'articles' | 'places' | 'topics' | 'people' | 'organizations' | 'trips';

/** Screen angle of each kind's point on the ring, counter-clockwise from the right. */
export const COUPLING_ANGLE: Record<CouplingKind, number> = {
  trips: 0,
  organizations: Math.PI / 4,
  people: Math.PI / 2,
  topics: (3 * Math.PI) / 4,
  places: Math.PI,
  articles: -Math.PI / 2,
};

/** The kind of target a focus line runs to, from its entity class (a post key is an article). */
export function couplingKind(cls: string | undefined): CouplingKind {
  return cls === 'places' || cls === 'topics' || cls === 'people' || cls === 'organizations' || cls === 'trips' ? cls : 'articles';
}

const right = new THREE.Vector3();
const up = new THREE.Vector3();

/** Where `kind`'s point sits on a camera-facing ring of `radius` around `center`. */
export function couplingPoint(center: THREE.Vector3, radius: number, kind: CouplingKind, camera: THREE.Camera, out = new THREE.Vector3()): THREE.Vector3 {
  right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const a = COUPLING_ANGLE[kind];
  return out.copy(center).addScaledVector(right, Math.cos(a) * radius).addScaledVector(up, Math.sin(a) * radius);
}

/** The ring and its points, drawn as one billboard; `place` moves it each frame. */
export function buildCouplingRing(color: THREE.ColorRepresentation): {
  group: THREE.Group;
  place(center: THREE.Vector3, radius: number, camera: THREE.Camera, used: Set<CouplingKind>): void;
} {
  const group = new THREE.Group();
  group.visible = false;
  const lineMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false });
  const ringPts: number[] = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    ringPts.push(Math.cos(a), Math.sin(a), 0);
  }
  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(ringPts, 3));
  const ring = new THREE.LineLoop(ringGeo, lineMat);
  ring.renderOrder = 20;
  group.add(ring);
  const dot = new THREE.CircleGeometry(0.06, 20);
  const points = (Object.keys(COUPLING_ANGLE) as CouplingKind[]).map((kind) => {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false });
    const m = new THREE.Mesh(dot, mat);
    m.position.set(Math.cos(COUPLING_ANGLE[kind]), Math.sin(COUPLING_ANGLE[kind]), 0);
    m.renderOrder = 21;
    group.add(m);
    return { kind, mat };
  });
  return {
    group,
    place(center, radius, camera, used) {
      group.visible = true;
      group.position.copy(center);
      group.quaternion.copy(camera.quaternion);
      group.scale.setScalar(radius);
      // A kind with lines shows a bright point; the others stay as faint marks on the ring.
      for (const p of points) p.mat.opacity = used.has(p.kind) ? 0.95 : 0.25;
    },
  };
}
