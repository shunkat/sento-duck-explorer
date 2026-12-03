import { Box3, Mesh, Ray, Raycaster, Triangle, Vector3 } from "three";
import { LEVEL } from "../../src/level/layout";
import { PLUNGE_BOTTOM, plungeAccess } from "../../src/sim/bathing";
import { bathEntries } from "../../src/view/bathInterior";
import { expandWorld } from "../../src/view/expandedWorld";
import { loadRigAsset } from "./rigAssets";

export async function loadBathTiles(region = new Box3(new Vector3(6,-.3,2),new Vector3(12,.7,8)), omitMesh?: string) {
  const tiles = new Map<string,Triangle[]>();
  const building = await loadRigAsset("sento_environment");
  expandWorld(building);
  for (const group of [building.getObjectByName("environment_static")!,bathEntries(LEVEL)]) {
    group.updateWorldMatrix(true,true);
    group.traverseVisible(node => {
      if (!(node instanceof Mesh) || node.name === omitMesh) return;
      const geometry = node.geometry;
      const count = geometry.index?.count ?? geometry.getAttribute("position").count;
      const vertex = (i: number) => node.localToWorld(node.getVertexPosition(geometry.index?.getX(i) ?? i,new Vector3()));
      for (let i=0;i<count;i+=3) {
        const tri = new Triangle(vertex(i),vertex(i+1),vertex(i+2));
        const bounds = new Box3().setFromPoints([tri.a,tri.b,tri.c]).intersect(region);
        if (bounds.isEmpty()) continue;
        for (let x=Math.floor(bounds.min.x);x<=bounds.max.x;x++) {
          for (let z=Math.floor(bounds.min.z);z<=bounds.max.z;z++) {
            const key = x+","+z;
            if (!tiles.has(key)) tiles.set(key,[]);
            tiles.get(key)!.push(tri);
          }
        }
      }
    });
  }

  const tub = plungeAccess(LEVEL).basin;
  const x = (tub.minX+tub.maxX)/2, z = (tub.minZ+tub.maxZ)/2;
  const wallRay = new Raycaster();
  function wallFace(origin: Vector3, direction: Vector3, name = "environment_static__ceramic_teal") {
    wallRay.set(origin,direction);
    const hit = wallRay.intersectObject(building.getObjectByName(name)!)[0];
    if (!hit) throw Error("No wall at "+origin.toArray()+" toward "+direction.toArray());
    return hit.point;
  }
  function innerFace(side: "north" | "west" | "east", point = new Vector3(x,PLUNGE_BOTTOM+.04,z)) {
    const north = side === "north";
    const hit = wallFace(new Vector3(north ? point.x : x,point.y,north ? z : point.z),
      new Vector3(north ? 0 : side==="west" ? -1 : 1,0,north ? -1 : 0));
    return north ? hit.z : hit.x;
  }

  // Each sole vertex is cast against the actual tile triangles and ramp bands.
  const ray = new Ray(new Vector3(),new Vector3(0,-1,0)), hit = new Vector3();
  function height(point: Vector3): number {
    ray.origin.set(point.x,.7,point.z);
    let y = -Infinity;
    for (const t of tiles.get(Math.floor(point.x)+","+Math.floor(point.z)) ?? []) {
      if (ray.intersectTriangle(t.a,t.b,t.c,false,hit)) y = Math.max(y,hit.y);
    }
    if (!Number.isFinite(y)) throw Error("No tile under sole at "+point.toArray());
    return y;
  }
  return {height,innerFace,wallFace};
}
