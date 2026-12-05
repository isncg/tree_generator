import { Box3, Mesh, Ray, Vector3 } from 'three';
import type { Vec3 } from '../core/types';

export type OrganKind = 'flower' | 'fruit';
export interface GardenSite {
  key: string; kind: OrganKind; geometryId: string; anchor: Vec3; normal: Vec3; firstTriangle: number; triangleCount: number;
  detailed?: boolean;
}
type Face = [Vector3, Vector3, Vector3];
const up = new Vector3(0,1,0), sun = new Vector3(18,30,12).normalize();

/** Compare the projected organ silhouette with the same rays through the surrounding wood and foliage. */
function viewCoverage(own: Face[], nearby: Face[], target: Vector3, dir: Vector3, distance: number, size: number) {
  const right = new Vector3().crossVectors(dir, Math.abs(dir.y)<0.97 ? up : new Vector3(1,0,0)).normalize();
  const vertical = new Vector3().crossVectors(right,dir);
  let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
  for (const f of own) for (const p of f) {
    const u=p.dot(right),v=p.dot(vertical);u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v);
  }
  u0-=target.dot(right);u1-=target.dot(right);v0-=target.dot(vertical);v1-=target.dot(vertical);
  const eye=target.clone().addScaledVector(dir,distance), ray=new Ray(eye), aim=new Vector3(), hit=new Vector3();
  let silhouette=0,visible=0;
  for(let y=0;y<7;y++) for(let x=0;x<7;x++) {
    aim.copy(target).addScaledVector(right,u0+(u1-u0)*(x+0.5)/7).addScaledVector(vertical,v0+(v1-v0)*(y+0.5)/7);
    ray.direction.copy(aim).sub(eye).normalize();
    let nearest=Infinity;
    for(const [a,b,c] of own) if(ray.intersectTriangle(a,b,c,false,hit)) nearest=Math.min(nearest,eye.distanceToSquared(hit));
    if(!Number.isFinite(nearest)) continue;
    silhouette++;
    if(!nearby.some(([a,b,c])=>ray.intersectTriangle(a,b,c,false,hit)!==null && eye.distanceToSquared(hit)<nearest*(1-1e-6))) visible++;
  }
  return {visibility:visible/Math.max(1,silhouette), area:silhouette/49*(u1-u0)*(v1-v0)/(size*size)};
}

/** Bounds and sight lines come from the triangles that were actually drawn.
 * Small corollas stay at their real size, and the rest of the tree stays in the mesh. */
export function pickGardenDetail(mesh: Mesh, sites: readonly GardenSite[], kind: OrganKind, eyeDirection: Vector3) {
  mesh.updateWorldMatrix(true,false);
  const towards = eyeDirection.clone().transformDirection(mesh.matrixWorld.clone().invert()), pos = mesh.geometry.getAttribute('position').array;
  const candidates = sites.filter(s => s.kind === kind && s.detailed !== false).map(site => ({site, score: new Vector3(...site.anchor).dot(towards)+0.15*new Vector3(...site.normal).dot(sun)}))
    .sort((a,b) => b.score - a.score);
  const face=(i:number):Face=>[new Vector3().fromArray(pos,i),new Vector3().fromArray(pos,i+3),new Vector3().fromArray(pos,i+6)];
  type Frame = { site: GardenSite; target: Vector3; direction: Vector3; distance: number; visibility: number };
  let best: Frame | undefined, bestScore=-Infinity;
  for (const {site} of candidates.slice(0, 16)) {
    const box=new Box3(), own:Face[]=[], nearby:Face[]=[];
    const start=site.firstTriangle*9,end=(site.firstTriangle+site.triangleCount)*9;
    for(let i=start;i<end;i+=9) {const f=face(i);own.push(f);for(const p of f) box.expandByPoint(p);}
    if(!own.length) continue;
    const target=box.getCenter(new Vector3()), extent=box.getSize(new Vector3()), size=Math.max(extent.x,extent.y,extent.z);
    const distance=Math.max(0.013,size*3.75), radius=distance*1.05;
    // Reject triangles by all three vertices, not their centres: a large leaf can cover the fruit from another twig.
    for(let i=0;i<pos.length;i+=9) {
      if(i>=start && i<end) continue;
      if(Math.min(pos[i],pos[i+3],pos[i+6])>target.x+radius || Math.max(pos[i],pos[i+3],pos[i+6])<target.x-radius ||
         Math.min(pos[i+1],pos[i+4],pos[i+7])>target.y+radius || Math.max(pos[i+1],pos[i+4],pos[i+7])<target.y-radius ||
         Math.min(pos[i+2],pos[i+5],pos[i+8])>target.z+radius || Math.max(pos[i+2],pos[i+5],pos[i+8])<target.z-radius) continue;
      nearby.push(face(i));
    }
    const lateral=site.geometryId==='peach-blossom'||site.geometryId==='osmanthus-flower';
    const normal=new Vector3(...site.normal).normalize(), side=new Vector3(normal.x,0,normal.z);
    if(side.lengthSq()<0.0001) side.set(towards.x,0,towards.z);
    if(side.lengthSq()<0.0001) side.set(0,0,1);
    side.normalize();
    // Look into a lateral corolla, across paired wings, or side-on to an upright cone.
    const hangingFlower=site.geometryId==='maple-flower'||site.geometryId==='maple-corymb';
    const view=lateral?normal.clone():side.clone().addScaledVector(up,hangingFlower?-0.28:0.18).normalize();
    const directions=[view,view.clone().lerp(sun,0.32).normalize(),...[-0.70,0.70].map(a=>view.clone().applyAxisAngle(up,a)),
      ...(lateral?[]:[side.clone().negate().addScaledVector(up,0.18).normalize()]),towards];
    for(const dir of directions) {
      const {visibility,area}=viewCoverage(own,nearby,target,dir,distance,size);
      if(visibility<0.65 || area<0.055) continue;
      const light=Math.max(0,dir.dot(sun)), score=visibility+0.16*Math.min(1,area/0.55)+0.14*light+0.065*Math.max(0,dir.dot(view));
      if(score>bestScore) {
        bestScore=score;
        const worldTarget=target.clone().applyMatrix4(mesh.matrixWorld), eye=target.clone().addScaledVector(dir,distance).applyMatrix4(mesh.matrixWorld);
        best={site,target:worldTarget,direction:eye.clone().sub(worldTarget).normalize(),distance:eye.distanceTo(worldTarget),visibility};
      }
      if(visibility>=0.97 && light>0.45 && area>0.27 && (!lateral || dir.dot(normal)>0.7)) return best;
    }
  }
  return best;
}
