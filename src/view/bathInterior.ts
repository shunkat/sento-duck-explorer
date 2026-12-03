import * as THREE from "three";
import type { Level } from "../level/layout";
import { containsPoint, type AABB } from "../sim/geometry";
import { bathFooting, BATH_SLOPE, MAIN_BATH_DEPTH, PLUNGE_BOTTOM, PLUNGE_RIM, plungeAccess } from "../sim/bathing";

// The coloured border sits just above the dry tile; the sloped lining starts at 2 mm.
export const DRY_BORDER_TOP = .001;

/** Tile pieces outside a basin. The fallback shares the authored floor opening. */
export function dryTiles(area: AABB, water: readonly AABB[]): AABB[] {
  let tiles = [area];
  for (const basin of water) {
    tiles = tiles.flatMap(t => {
      const x0 = Math.max(t.minX,basin.minX), x1 = Math.min(t.maxX,basin.maxX);
      const z0 = Math.max(t.minZ,basin.minZ), z1 = Math.min(t.maxZ,basin.maxZ);
      if (x0 >= x1 || z0 >= z1) return [t];
      return [{...t,maxX:x0},{...t,minX:x1},
        {minX:x0,maxX:x1,minZ:t.minZ,maxZ:z0},{minX:x0,maxX:x1,minZ:z1,maxZ:t.maxZ}]
        .filter(b => b.minX<b.maxX && b.minZ<b.maxZ);
    });
  }
  return tiles;
}

/** Sloped tile entry around the sunken bath and a two-sided tiled ramp over the plunge rim. */
export function bathEntries(level: Level): THREE.Group {
  const group = new THREE.Group();
  group.name = "bath_entries";
  const vertices: number[] = [];
  type Corner = [number, number, number];
  const quad = (a: Corner,b: Corner,c: Corner,d: Corner) => vertices.push(...a,...b,...c,...a,...c,...d);
  const water = level.duckWater;
  const runs = (axis: "X" | "Z") => {
    const edges = new Set<number>();
    for (const b of water) {
      const lo = b[`min${axis}`], hi = b[`max${axis}`];
      const slope = Math.min(BATH_SLOPE,(hi-lo)/2);
      for (const t of [lo,lo+slope,hi-slope,hi]) edges.add(t);
    }
    return [...edges].sort((a,b)=>a-b);
  };
  const xs = runs("X"), zs = runs("Z");
  const tile = (x: number,z: number): Corner => [x,bathFooting(level,{x,z}).ground+.002,z];
  // Refine only a bank edge whose midpoint departs from the physical slope.
  // This follows the curved channel joints without tessellating the flat floor.
  const tileTolerance = .003;
  function tileTriangle(a: Corner, b: Corner, c: Corner, remaining = 8) {
    if (remaining > 0) {
      const corners = [a,b,c] as const;
      let error = tileTolerance, split = -1;
      let midpoint: Corner | undefined;
      for (let i=0; i<3; i++) {
        const p = corners[i]!, q = corners[(i+1)%3]!;
        const m = tile((p[0]+q[0])/2,(p[2]+q[2])/2);
        const difference = Math.abs(m[1] - (p[1]+q[1])/2);
        if (difference > error) { error = difference; split = i; midpoint = m; }
      }
      if (midpoint) {
        const p = corners[split]!, q = corners[(split+1)%3]!, r = corners[(split+2)%3]!;
        tileTriangle(p,midpoint,r,remaining-1);
        tileTriangle(midpoint,q,r,remaining-1);
        return;
      }
      const center = tile((a[0]+b[0]+c[0])/3,(a[2]+b[2]+c[2])/3);
      if (Math.abs(center[1] - (a[1]+b[1]+c[1])/3) > tileTolerance) {
        tileTriangle(a,b,center,remaining-1);
        tileTriangle(b,c,center,remaining-1);
        tileTriangle(c,a,center,remaining-1);
        return;
      }
    }
    vertices.push(...a,...b,...c);
  }
  for (let i=1;i<xs.length;i++) for (let j=1;j<zs.length;j++) {
    const x0=xs[i-1]!, x1=xs[i]!, z0=zs[j-1]!, z1=zs[j]!;
    const x = (x0+x1)/2, z = (z0+z1)/2;
    if (!water.some(b => containsPoint(b,{x,z}))) continue;
    const a = tile(x0,z0), b = tile(x0,z1), c = tile(x1,z1), d = tile(x1,z0);
    const center = tile(x,z)[1];
    if (Math.abs((b[1]+d[1])/2-center) < Math.abs((a[1]+c[1])/2-center)) {
      tileTriangle(b,c,d); tileTriangle(b,d,a);
    } else {
      tileTriangle(a,b,c); tileTriangle(a,c,d);
    }
  }
  // Each water bottle has a small removable stand below the swimming Duck.
  const tileMaterial = new THREE.MeshStandardMaterial({color:0x87abac,roughness:.75,side:THREE.DoubleSide});
  for (const id of ["milk1", "milk2"] as const) {
    const p = level.nodes[id];
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(.13,MAIN_BATH_DEPTH,.13),tileMaterial);
    plinth.name = id + "_stand";
    plinth.position.set(p.x,-MAIN_BATH_DEPTH/2,p.z); group.add(plinth);
  }
  const {left,right,inside,innerLip,outerLip,outside} = plungeAccess(level);
  // Slim tiled cheeks close the sides of the raised flight. A player enters
  // from either low end instead of stepping sideways up a tall vertical face.
  for (const [x,outerX] of [[left,left-.04],[right,right+.04]] as const) {
    quad([x,PLUNGE_RIM+.06,innerLip],[x,PLUNGE_RIM+.06,outerLip],
      [outerX,PLUNGE_RIM+.06,outerLip],[outerX,PLUNGE_RIM+.06,innerLip]);
    for (const [z,y,crest] of [[inside,PLUNGE_BOTTOM,innerLip],[outside,0,outerLip]] as const) {
      quad([x,y,z],[x,PLUNGE_RIM+.06,crest],[outerX,PLUNGE_RIM+.06,crest],[outerX,y,z]);
      quad([x,y,z],[x,PLUNGE_RIM+.06,crest],[x,0,crest],[x,0,z]);
      quad([outerX,y,z],[outerX,PLUNGE_RIM+.06,crest],[outerX,0,crest],[outerX,0,z]);
    }
  }
  // The slope and its inset non-slip bands share the simulation's foot height.
  // No leading tread can hide the player's toes or leave them hanging in midair.
  const bands: number[] = [];
  const top = PLUNGE_RIM + .002;
  quad([left,top,innerLip], [left,top,outerLip], [right,top,outerLip], [right,top,innerLip]);
  for (const [from, to, low] of [[inside, innerLip, PLUNGE_BOTTOM], [outside, outerLip, 0]] as const) {
    const at = (x: number, f: number, lift = .002): Corner =>
      [x, low + (PLUNGE_RIM - low) * f + lift, from + (to - from) * f];
    quad(at(left, 0), at(left, 1), at(right, 1), at(right, 0));
    for (let i = 1; i <= 7; i++) {
      const end = i / 8, start = end - .018;
      const a = at(left + .04, start, .004), b = at(left + .04, end, .004);
      const c = at(right - .04, end, .004), d = at(right - .04, start, .004);
      bands.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  const nosings = new THREE.BufferGeometry();
  nosings.setAttribute("position", new THREE.Float32BufferAttribute(bands, 3));
  nosings.computeVertexNormals();
  group.add(new THREE.Mesh(nosings, new THREE.MeshStandardMaterial({
    color: 0x64888a, roughness: .91, side: THREE.DoubleSide,
  })));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  geometry.computeVertexNormals();
  group.add(new THREE.Mesh(geometry,tileMaterial));
  return group;
}
