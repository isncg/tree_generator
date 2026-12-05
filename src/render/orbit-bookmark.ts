import type { PerspectiveCamera, Vector3 } from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export interface OrbitBookmark {
  position: Vector3;
  target: Vector3;
  near: number;
  far: number;
  maxPolarAngle: number;
}

export function clearOrbitMomentum(controls: OrbitControls): void {
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = damping;
}

/** OrbitControls applies the rest of a drag when damping is disabled. Save the
 * visible frame first, not the hypothetical final position of a coasting drag. */
export function bookmarkOrbit(camera: PerspectiveCamera, controls: OrbitControls): OrbitBookmark {
  const frame = { position: camera.position.clone(), target: controls.target.clone(), near: camera.near,
    far: camera.far, maxPolarAngle: controls.maxPolarAngle };
  clearOrbitMomentum(controls);
  return frame;
}

export function restoreOrbit(camera: PerspectiveCamera, controls: OrbitControls, frame: OrbitBookmark): void {
  clearOrbitMomentum(controls);
  controls.maxPolarAngle = frame.maxPolarAngle;
  controls.target.copy(frame.target);
  camera.position.copy(frame.position);
  camera.near = frame.near;
  camera.far = frame.far;
  camera.updateProjectionMatrix();
  controls.update();
}
