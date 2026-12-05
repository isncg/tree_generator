import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import './style.css';
import { generate } from './core/growth';
import { getSpecies, SPECIES_IDS } from './species';
import { buildTreeGeometry } from './render/geometry';
import type { Season, SpeciesId, TreeModel } from './core/types';

const canvas = document.querySelector('#scene') as HTMLCanvasElement;
const speciesSelect = document.querySelector('#species') as HTMLSelectElement;
const seedInput = document.querySelector('#seed') as HTMLInputElement;
const randomButton = document.querySelector('#random') as HTMLButtonElement;
const ageInput = document.querySelector('#age') as HTMLInputElement;
const ageLabel = document.querySelector('#ageLabel') as HTMLElement;
const seasonsEl = document.querySelector('#seasons') as HTMLElement;
const leavesInput = document.querySelector('#leaves') as HTMLInputElement;
const statsEl = document.querySelector('#stats') as HTMLElement;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#d9ded2');
scene.fog = new THREE.Fog('#d9ded2', 90, 260);

const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, 5, 0);
(window as unknown as { __camera: THREE.PerspectiveCamera; __controls: OrbitControls }).__camera = camera;
(window as unknown as { __camera: THREE.PerspectiveCamera; __controls: OrbitControls }).__controls = controls;

scene.add(new THREE.HemisphereLight(0xf6f1dd, 0x5d6553, 1.45));
const sun = new THREE.DirectionalLight(0xfff2d2, 2.1);
sun.position.set(18, 30, 12);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xbcd0e6, 0.45);
fill.position.set(-16, 10, -14);
scene.add(fill);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(48, 48),
  new THREE.MeshStandardMaterial({ color: '#b9c0aa', roughness: 1, metalness: 0 }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.02;
scene.add(ground);

const material = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.94,
  metalness: 0,
  side: THREE.DoubleSide,
});

let mesh: THREE.Mesh | null = null;
let tree: TreeModel | null = null;
let season: Season = 'summer';
let rebuildTimer = 0;

function initUi(): void {
  for (const id of SPECIES_IDS) {
    const spec = getSpecies(id);
    const option = document.createElement('option');
    option.value = id;
    option.textContent = `${spec.commonNames.zh} · ${spec.commonNames.en}`;
    speciesSelect.append(option);
  }
  speciesSelect.value = 'ginkgo-biloba';
  syncAgeRange();
  ageInput.value = '80';
  ageLabel.textContent = '80 年';
}

function syncAgeRange(): void {
  const spec = getSpecies(speciesSelect.value);
  ageInput.max = String(spec.maxAgeYears);
  const current = Number(ageInput.value || 1);
  if (current > spec.maxAgeYears) ageInput.value = String(spec.maxAgeYears);
  ageLabel.textContent = `${Number(ageInput.value)} 年`;
}

function scheduleRebuild(delay = 40): void {
  window.clearTimeout(rebuildTimer);
  rebuildTimer = window.setTimeout(rebuild, delay);
}

function rebuild(): void {
  const spec = getSpecies(speciesSelect.value);
  const age = Math.max(1, Math.min(spec.maxAgeYears, Number(ageInput.value) || 1));
  const seed = Math.max(0, Math.min(0xffffffff, Math.floor(Number(seedInput.value) || 0)));
  seedInput.value = String(seed);
  ageInput.value = String(age);
  ageLabel.textContent = `${age} 年`;

  const generated = generate(spec, seed, age);
  const built = buildTreeGeometry(generated, spec, season, { showLeaves: leavesInput.checked });

  if (mesh) {
    scene.remove(mesh);
    mesh.geometry.dispose();
  }
  mesh = new THREE.Mesh(built.geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  tree = generated;
  (window as unknown as { __mesh: THREE.Mesh }).__mesh = mesh;

  fitCamera(generated);
  updateStats(generated, built.stats);
  (window as unknown as { __tree: TreeModel }).__tree = generated;
}

function fitCamera(model: TreeModel): void {
  const min = new THREE.Vector3(...model.bounds.min);
  const max = new THREE.Vector3(...model.bounds.max);
  const center = min.clone().add(max).multiplyScalar(0.5);
  const size = max.clone().sub(min);
  const maxDim = Math.max(size.x, size.y, size.z, 1);
  const radius = maxDim * 0.5;
  const halfFov = (camera.fov * Math.PI) / 360;
  const distance = (radius / Math.max(0.2, Math.sin(halfFov))) * 1.12 + 2;

  controls.target.copy(center);
  camera.position.set(center.x + distance * 0.55, center.y + distance * 0.25, center.z + distance * 0.78);
  camera.near = Math.max(0.05, distance / 300);
  camera.far = distance * 20;
  camera.updateProjectionMatrix();
  controls.update();
}

function updateStats(model: TreeModel, stats: { triangles: number; leafFaces: number; organInstances: number }): void {
  const s = model.stats;
  statsEl.textContent =
    `${getSpecies(model.species).commonNames.zh} · ${model.sex}\n` +
    `age ${model.age} y   seed ${model.seed}\n` +
    `height ${s.heightM.toFixed(2)} m   dbh ${(s.dbhM * 100).toFixed(1)} cm\n` +
    `crown ${s.crownWidthM.toFixed(2)} m   base ${s.crownBaseM.toFixed(2)} m\n` +
    `segments ${s.segmentCount}   leaves ${s.renderedLeafCount}\n` +
    `flowers ${s.flowerCount}   fruits ${s.fruitCount}\n` +
    `tris ${Math.round(stats.triangles).toLocaleString()}   leaf faces ${stats.leafFaces}\n` +
    `hash ${model.hash}\n` +
    (model.warnings.length ? `warnings: ${model.warnings.join('; ')}` : '');
}

function seasonFromButton(el: HTMLElement): Season {
  return (el.dataset.season as Season) ?? 'summer';
}

speciesSelect.addEventListener('change', () => {
  syncAgeRange();
  scheduleRebuild(0);
});
seedInput.addEventListener('change', () => scheduleRebuild(0));
seedInput.addEventListener('input', () => scheduleRebuild(120));
ageInput.addEventListener('input', () => {
  ageLabel.textContent = `${Number(ageInput.value)} 年`;
  scheduleRebuild(80);
});
randomButton.addEventListener('click', () => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  seedInput.value = String(buf[0]);
  scheduleRebuild(0);
});
seasonsEl.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest('button[data-season]') as HTMLElement | null;
  if (!target) return;
  season = seasonFromButton(target);
  for (const btn of Array.from(seasonsEl.querySelectorAll('button'))) {
    btn.classList.toggle('active', btn === target);
  }
  scheduleRebuild(0);
});
leavesInput.addEventListener('change', () => scheduleRebuild(0));

function resize(): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / Math.max(1, height);
  camera.updateProjectionMatrix();
}

window.addEventListener('resize', resize);

initUi();
resize();
rebuild();

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});
