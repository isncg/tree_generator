import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bookmarkOrbit, restoreOrbit } from '../src/render/orbit-bookmark';

describe('return from a twig to the displayed full-tree view', () => {
  it.each([true, false])('restores click-time pose, target and clipping with damping %s', damping => {
    const camera = new PerspectiveCamera(38, 1.5, .12, 670);
    camera.position.set(16, 12, 30);
    const controls = new OrbitControls(camera);
    controls.target.set(-1, 7, 2);
    controls.maxPolarAngle = Math.PI * .49;
    controls.enableDamping = damping;
    controls.dampingFactor = .08;
    controls.update();
    controls.rotateLeft(.65); controls.rotateUp(.10);
    const pos = camera.position.clone(), target = controls.target.clone();
    const frame = bookmarkOrbit(camera, controls);
    if (damping) expect(pos.distanceTo(camera.position)).toBeGreaterThan(.2); // this drag really was coasting
    expect(controls.enableDamping).toBe(damping);
    controls.maxPolarAngle = Math.PI;
    controls.target.set(4, 5, 7); camera.position.set(4.08, 5.02, 7.01);
    camera.near = .0004; camera.far = .15;
    controls.update(); controls.rotateLeft(-.5);
    restoreOrbit(camera, controls, frame);
    for (let i = 0; i < 8; i++) controls.update();
    expect(camera.position.distanceTo(pos)).toBeLessThan(1e-10);
    expect(controls.target.distanceTo(target)).toBeLessThan(1e-10);
    expect([camera.near, camera.far, controls.maxPolarAngle, controls.enableDamping]).toEqual([.12, 670, Math.PI*.49, damping]);
  });
});
