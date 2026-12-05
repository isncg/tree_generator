import { Mesh, PerspectiveCamera } from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { pickGardenDetail, type GardenSite, type OrganKind } from './garden-detail';
import { bookmarkOrbit, clearOrbitMomentum, restoreOrbit, type OrbitBookmark } from './orbit-bookmark';

/** Independent of the willow month/organ observer. Only registered garden organ
 * meshes advertise detail sites. Opening a close-up moves the camera, not the model. */
export function gardenDetailPanel(camera: PerspectiveCamera, controls: OrbitControls) {
  const root = document.querySelector<HTMLElement>('#garden-detail')!;
  const flower = root.querySelector<HTMLButtonElement>('[data-garden="flower"]')!;
  const fruit = root.querySelector<HTMLButtonElement>('[data-garden="fruit"]')!;
  const back = root.querySelector<HTMLButtonElement>('[data-garden="back"]')!;
  const note = root.querySelector<HTMLElement>('[role="status"]')!;
  let saved: OrbitBookmark | undefined, current: GardenSite | undefined, mesh: Mesh | undefined;
  let sites: readonly GardenSite[] = [];
  const leave = () => {
    if (saved) {
      const frame=saved; saved=undefined; current=undefined;
      restoreOrbit(camera,controls,frame);
    }
    note.textContent=''; delete note.dataset.site; back.hidden=true;
  };
  const clip = () => {
    if (!saved) return;
    const d=controls.getDistance();
    camera.near=Math.max(0.00015,d/300); camera.far=Math.max(d+0.05,d*2.25);
    camera.updateProjectionMatrix();
  };
  const inspect = (kind: OrganKind) => {
    if (!mesh) return;
    const direction = camera.position.clone().sub(controls.target);
    const shot = pickGardenDetail(mesh,sites,kind,direction);
    if (!shot) { leave(); note.textContent='此视角的枝位被遮挡；可旋转后再试。'; return; }
    if (!saved) saved=bookmarkOrbit(camera,controls); else clearOrbitMomentum(controls);
    current=shot.site; controls.maxPolarAngle=Math.PI;
    controls.target.copy(shot.target); camera.position.copy(shot.target).addScaledVector(shot.direction,shot.distance);
    controls.update(); clip();
    note.dataset.site=current.key;
    note.textContent=`枝上近景 · ${(kind==='flower'?flower:fruit).textContent!.slice(1)}`;
    back.hidden=false;
  };
  back.addEventListener('click',leave);
  flower.addEventListener('click',()=>inspect('flower'));
  fruit.addEventListener('click',()=>inspect('fruit'));
  controls.addEventListener('change',clip);
  return { leave, update(nextMesh: Mesh, next: GardenSite[] | undefined, cones: boolean) {
    mesh=nextMesh; sites=next??[];
    if (current && !sites.some(s=>s.key===current!.key && s.kind===current!.kind)) leave();
    if (!saved) note.textContent='';
    root.hidden=sites.length===0;
    flower.hidden=!sites.some(s=>s.kind==='flower'); fruit.hidden=!sites.some(s=>s.kind==='fruit');
    flower.textContent=cones?'看花粉球花':'看花'; fruit.textContent=cones?'看球果':'看果';
  } };
}
