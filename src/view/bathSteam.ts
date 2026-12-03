import * as THREE from "three";
import type { Level } from "../level/layout";

/** A few soft plumes rise from the hot water in addition to the room haze.
 * One depth-tested batch, with a clear zone around the player's camera. */
export function bathSteam(level: Level) {
  const tub = level.zones.find(z => z.id === "bathwater")!.box;
  const outdoor = level.fixtures.find(f => f.kind === "outdoorBath")!;
  const positions: number[] = [], corners: number[] = [], seeds: number[] = [];
  const index: number[] = [];
  for (const [basin, surface, count] of [[tub,.032,9],[outdoor.box,outdoor.height,6]] as const) {
    for (let i=0;i<count;i++) {
      const x=basin.minX+(basin.maxX-basin.minX)*(.14+.72*((i*.618+.18)%1));
      const z=basin.minZ+(basin.maxZ-basin.minZ)*(.15+.7*((i*.381+.31)%1));
      const first=positions.length/3;
      for (const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]] as const) {
        positions.push(x,surface,z); corners.push(u,v); seeds.push((first*.1618)%1);
      }
      index.push(first,first+1,first+2,first,first+2,first+3);
    }
  }
  const geometry=new THREE.BufferGeometry().setIndex(index);
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("corner",new THREE.Float32BufferAttribute(corners,2));
  geometry.setAttribute("seed",new THREE.Float32BufferAttribute(seeds,1));
  geometry.computeBoundingSphere(); geometry.boundingSphere!.radius+=2;
  const material=new THREE.ShaderMaterial({
    transparent:true, depthTest:true, depthWrite:false,
    uniforms:{seconds:{value:0}},
    vertexShader:`
      uniform float seconds;
      attribute vec2 corner;
      attribute float seed;
      varying vec2 plume;
      varying float density;
      void main() {
        float age = fract(seconds * (0.11 + 0.045 * seed) + seed);
        vec3 at = position;
        at.y += 0.20 + age * 1.25;
        at.x += 0.25 * sin(5.0 * age + seed * 12.0);
        at.z += age * 0.24;
        vec4 eye = modelViewMatrix * vec4(at, 1.0);
        float distanceToEye = length(eye.xyz);
        density = sin(3.14159 * age) * smoothstep(0.9, 2.0, distanceToEye)
          * (1.0 - smoothstep(7.0, 13.0, distanceToEye));
        plume = corner;
        eye.xy += corner * vec2(0.24 + age * 0.32, 0.21 + age * 0.30);
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader:`
      varying vec2 plume;
      varying float density;
      void main() {
        vec2 p = plume;
        p.x += 0.13 * sin(p.y * 5.5);
        float alpha = (1.0 - smoothstep(0.06, 1.0, dot(p,p))) * density * 0.13;
        gl_FragColor = vec4(0.83, 0.88, 0.86, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name="rising_steam";
  mesh.visible=false;
  return mesh;
}
