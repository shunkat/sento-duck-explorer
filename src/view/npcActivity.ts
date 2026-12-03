import * as THREE from "three";
import type { Vec2 } from "../core/types";
import { Footsteps } from "./footsteps";

// Articulate the shipped static bodies in their own meter-scale frame. The two
// poses are prepared once; both detail levels use the same clock and hand path.
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Point = [number, number, number];
interface Activity {
  cycle: number;
  phase: number;
  from: Point;
  to: Point;
  lean: number;
  seated?: boolean;
  prop?: "cloth" | "ticket";
}

export const ACTIVITIES = {
  staff:   { cycle: 5.9, phase: .08, from: [-.13,.95,.22], to: [-.09,1.01,.33], lean: .06, prop: "ticket" },
  seat0:   { cycle: 7.3, phase: .25, from: [-.17,.64,.40], to: [-.15,.69,.36], lean: .06, seated: true },
  seat1:   { cycle: 9.1, phase: .61, from: [-.17,.65,.40], to: [-.18,.73,.32], lean: -.04, seated: true },
  stretch: { cycle: 8.4, phase: .87, from: [-.17,.80,.02], to: [-.10,1.08,.13], lean: -.045 },
  seat3:   { cycle: 6.7, phase: .44, from: [-.15,.67,.41], to: [-.09,.78,.32], lean: .05, seated: true },
  seat4:   { cycle: 7.9, phase: .71, from: [-.15,.65,.41], to: [-.11,.75,.38], lean: .065, seated: true },
  seat5:   { cycle: 9.8, phase: .14, from: [-.16,.64,.39], to: [-.14,.68,.40], lean: -.055, seated: true },
  pool:    { cycle: 6.3, phase: .36, from: [-.18,.78,.00], to: [-.20,.98,.18], lean: .045 },
  tub:     { cycle: 5.2, phase: .79, from: [-.19,.76,-.01], to: [-.18,.80,.035], lean: -.023 },
  washing: { cycle: 2.7, phase: .19, from: [-.095,1.02,.114], to: [-.022,1.15,.121], lean: .085, prop: "cloth" },
  bench:   { cycle: 3.8, phase: .53, from: [-.12,1.16,.113], to: [-.050,.98,.119], lean: .048, prop: "cloth" },
  guardian:{ cycle: 6.2, phase: .96, from: [-.18,.76,-.025], to: [-.17,.81,.03], lean: .035 },
} satisfies Record<string, Activity>;
export type ActivityId = keyof typeof ACTIVITIES;
const smooth = THREE.MathUtils.smoothstep;
const xAxis = v(1,0,0);
const yAxis = v(0,1,0);
const fabric = new THREE.MeshStandardMaterial({ color: 0xe9e3d0, roughness: 1, vertexColors: true });
const paper = new THREE.MeshStandardMaterial({color: 0xe3bf85, roughness: .9});
// A folded washcloth narrows between the fingers and has a woven hem.
const cloth = new THREE.BoxGeometry(.105, .115, .019, 4, 4, 1);
const clothVertices = cloth.getAttribute("position");
const thread: number[] = [];
for (let i = 0; i < clothVertices.count; i++) {
  const x = clothVertices.getX(i), y = clothVertices.getY(i);
  const hang = .5 - y / .115;
  clothVertices.setXYZ(i, x * (.72 + .28*hang), y - .045 + .002*hang*Math.cos(x*85),
    clothVertices.getZ(i) + .003*hang*Math.cos(x*70));
  thread.push(...(Math.abs(hang-.75) < .01 ? [.44,.69,.71] : [1,1,1]));
}
cloth.setAttribute("color", new THREE.Float32BufferAttribute(thread,3));
cloth.computeVertexNormals();
const ticket = new THREE.BoxGeometry(.105,.007,.073).translate(0,0,.02);

/** Follow the hand's connected skin up to the shoulder. A nearby hip or knee
 * is a separate surface. UV seams at the wrist must move as one vertex. */
function armVertices(geometry: THREE.BufferGeometry, seated: boolean, tattooed: boolean) {
  const pos = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
  const nodes = new Map<string,number>();
  const links: Set<number>[] = [];
  const ids: number[] = [];
  const hand = new Set<number>();
  const tile = tattooed ? .1875 : .375;
  for (let i=0;i<pos.count;i++) {
    const key = [pos.getX(i),pos.getY(i),pos.getZ(i)].map(n=>n.toFixed(5)).join(",");
    const id = nodes.get(key) ?? i;
    nodes.set(key,id); ids.push(id);
    links[id] ??= new Set();
    if (pos.getX(i)<0 && pos.getY(i)<.87 && Math.abs(uv.getX(i)-tile)<.002) hand.add(id);
  }
  const index = geometry.index;
  for (let i=0;index && i<index.count;i+=3) {
    const [a,b,c] = [0,1,2].map(k=>ids[index.getX(i+k)]!) as [number,number,number];
    links[a]!.add(b).add(c); links[b]!.add(a).add(c); links[c]!.add(a).add(b);
  }
  const arm = new Set(hand), pending = [...hand];
  for (let i=0;i<pending.length;i++) {
    const k = pending[i]!;
    for (const j of links[k]!) {
      const y = pos.getY(j);
      if (arm.has(j) || pos.getX(j)>-.085 || y>(seated?1.09:1.35) || y<pos.getY(k)-.018) continue;
      arm.add(j); pending.push(j);
    }
  }
  return ids.map(id=>hand.has(id) ? 2 : arm.has(id) ? 1 : 0);
}

/** Aim the two segments at the end of the chain while keeping their rest lengths. */
function bendArm(shoulder: THREE.Vector3, elbow: THREE.Vector3, end: THREE.Vector3,
  shoulderAt: THREE.Vector3, endAt: THREE.Vector3) {
  const axis = endAt.clone().sub(shoulderAt);
  const distance = axis.length();
  axis.normalize();
  const a = shoulder.distanceTo(elbow), b = elbow.distanceTo(end);
  const along = (a*a + distance*distance - b*b)/(2*distance);
  const outward = v(-1,-.55,-.1);
  outward.addScaledVector(axis,-outward.dot(axis)).normalize();
  const elbowAt = shoulderAt.clone().addScaledVector(axis,along)
    .addScaledVector(outward,Math.sqrt(Math.max(0,a*a-along*along)));
  const turn = (u: THREE.Vector3,w: THREE.Vector3) =>
    new THREE.Quaternion().setFromUnitVectors(u.normalize(),w.normalize());
  return {
    upper: turn(elbow.clone().sub(shoulder), elbowAt.clone().sub(shoulderAt)),
    lower: turn(end.clone().sub(elbow), endAt.clone().sub(elbowAt)),
    elbowAt,
  };
}

function wipingPose(grip: THREE.Vector3, torso: (p: THREE.Vector3, out: THREE.Vector3) => THREE.Vector3) {
  // Joint centers in the authored standing visitor. Place the palm across the
  // folded cloth first, then solve to its wrist so the forearm meets the hand.
  const shoulder = v(-.15,1.235,-.070), elbow = v(-.163,1.025,-.073);
  const wrist = v(-.196,.820,-.069), palm = v(-.187,.755,-.040);
  const hand = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    0, THREE.MathUtils.degToRad(67), THREE.MathUtils.degToRad(66), "ZYX"));
  const wristAt = wrist.clone().sub(palm).applyQuaternion(hand).add(grip).add(v(0,-.015,.030));
  const {upper, lower, elbowAt} = bendArm(shoulder, elbow, wrist, torso(shoulder, v(0,0,0)), wristAt);
  const rotation = new THREE.Quaternion(), moved = new THREE.Vector3();
  return (p: THREE.Vector3, part: number, out: THREE.Vector3) => {
    torso(p, out);
    if (!part) return out;
    // The inside and outside of the forearm rotate together. Only fade
    // toward the torso where the connected arm actually joins the shoulder.
    const atShoulder = smooth(p.y, elbow.y+.065, shoulder.y-.075);
    const weight = THREE.MathUtils.lerp(1, smooth(-p.x,.143,.179), atShoulder)
      * (1-smooth(p.y,shoulder.y-.055,shoulder.y+.04));
    if (p.y < wrist.y+.045) {
      rotation.copy(hand).slerp(lower, smooth(p.y,wrist.y-.030,wrist.y+.045));
      moved.copy(p).sub(wrist).applyQuaternion(rotation).add(wristAt);
    } else {
      rotation.copy(lower).slerp(upper, smooth(p.y,elbow.y-.115,elbow.y+.105));
      moved.copy(p).sub(elbow).applyQuaternion(rotation).add(elbowAt);
    }
    return out.lerp(moved, weight);
  };
}

function posePoints(activity: Activity, progress: number, geometry: THREE.BufferGeometry, arm: number[]) {
  const seated = activity.seated;
  const shoulder = seated ? v(-.16,1.025,.22) : v(-.16,1.285,-.014);
  const elbow = seated ? v(-.209,.788,.265) : v(-.198,1.025,-.045);
  const palm = seated ? v(-.183,.633,.416) : v(-.187,.755,-.040);
  const grip = v(...activity.from).lerp(v(...activity.to),progress);
  const side = progress*2-1;
  const hipY = seated ? .53 : .79;
  const spine = v(0,hipY,seated ? .20 : 0);
  const torso = (p: THREE.Vector3, out: THREE.Vector3) => out.copy(p).sub(spine)
    .applyAxisAngle(xAxis,side*activity.lean*smooth(p.y,hipY,hipY+.43))
    .applyAxisAngle(yAxis,side*.055*smooth(p.y,shoulder.y,shoulder.y+.19)).add(spine);
  const wiping = activity.prop === "cloth";
  if (wiping && geometry.index) {
    const pos = geometry.getAttribute("position");
    const skin = Array.from({length:pos.count},(_,i) => torso(new THREE.Vector3().fromBufferAttribute(pos,i),new THREE.Vector3()));
    const ray = new THREE.Ray(new THREE.Vector3(),v(0,0,-1));
    const hit = new THREE.Vector3();
    let front = -Infinity;
    for (let i=0;i<geometry.index.count;i+=3) {
      const ids = [0,1,2].map(offset=>geometry.index!.getX(i+offset));
      if (ids.some(j=>(arm[j] && pos.getX(j)<-.155) || pos.getY(j)<.73 || pos.getY(j)>1.4)) continue;
      for (const x of [-.049,0,.049]) for (const y of [-.097,-.045,.009]) {
        ray.origin.set(grip.x+x,grip.y+y,1);
        if (ray.intersectTriangle(skin[ids[0]!]!,skin[ids[1]!]!,skin[ids[2]!]!,false,hit))
          front = Math.max(front,hit.z);
      }
    }
    if (Number.isFinite(front)) grip.z=front+.011;
  }
  if (wiping) return {pose: wipingPose(grip, torso), grip};
  const {upper, lower, elbowAt} = bendArm(shoulder, elbow, palm, shoulder, grip);
  const upperPoint = new THREE.Vector3(), lowerPoint = new THREE.Vector3();
  const pose = (p: THREE.Vector3, part: number, out: THREE.Vector3) => {
    const isHand = part === 2;
    torso(p,out);
    // Rest the feet below the knees so the toes leave the aisle clear.
    if (seated && p.y < .44) out.z -= .12 * (1 - smooth(p.y,.18,.44));
    // Keep the seat, soles and central body out of the shoulder envelope.
    const weight = isHand ? 1 : part * smooth(-p.x,.143,.179) * (1-smooth(p.y,shoulder.y-.06,shoulder.y+.065));
    if (!weight) return out;
    upperPoint.copy(p).sub(shoulder).applyQuaternion(upper).add(shoulder);
    lowerPoint.copy(p).sub(elbow).applyQuaternion(lower).add(elbowAt);
    upperPoint.lerp(lowerPoint,isHand ? 1 : 1-smooth(p.y,elbow.y-.07,elbow.y+.07));
    return out.lerp(upperPoint,weight);
  };
  return {pose,grip};
}

const WALK_STRIDE = 1.34;
const WALK_FRAMES = 8;
// Centers of the sole patches on the authored standing bather, in metres.
const SOLE_X = .093, SOLE_Z = -.0135;

function ankleTravel(cycle: number): number {
  const swing = Math.max(0,(cycle-.5)*2);
  return WALK_STRIDE*(cycle <= .5 ? .25-cycle : .5*swing*swing*(3-2*swing)-.25);
}

/** A stance covers half a distance cycle at constant world speed. The other
 * ankle returns on a raised arc. Solve hip and knee together at each key. */
function walkingPose(phase: number) {
  const sink = -.057 - .021*Math.cos(phase*4*Math.PI);
  const hipY=.78, kneeY=.425, ankleY=.085;
  const values = [-1,1].map(side => {
    const cycle=(phase + (side===1 ? .5 : 0))%1;
    const swing=Math.max(0,(cycle-.5)*2);
    const dz=ankleTravel(cycle);
    const lift=.105*Math.sin(Math.PI*swing)**2;
    const down=hipY+sink-(ankleY+lift);
    const a=hipY-kneeY,b=kneeY-ankleY;
    const d=Math.min(a+b,Math.hypot(down,dz));
    const theta=Math.atan2(dz,down)+Math.acos(THREE.MathUtils.clamp((a*a+d*d-b*b)/(2*a*d),-1,1));
    const ky=hipY+sink-a*Math.cos(theta), kz=a*Math.sin(theta);
    const upper=new THREE.Quaternion().setFromAxisAngle(xAxis,-theta);
    const lower=new THREE.Quaternion().setFromAxisAngle(xAxis,-Math.atan2(dz-kz,ky-ankleY-lift));
    return {upper,lower,dz,lift,ky,kz};
  });
  const thigh = new THREE.Vector3(), shin = new THREE.Vector3();
  return (p:THREE.Vector3, out:THREE.Vector3) => {
    const leg=values[p.x<0?0:1]!;
    out.copy(p); out.y+=sink;
    if (p.y<hipY+.045) {
      thigh.copy(p); thigh.y-=hipY; thigh.applyQuaternion(leg.upper); thigh.y+=hipY+sink;
      shin.copy(p); shin.y-=kneeY; shin.applyQuaternion(leg.lower); shin.y+=leg.ky; shin.z+=leg.kz;
      thigh.lerp(shin,1-smooth(p.y,kneeY-.06,kneeY+.06));
      shin.copy(p); shin.y+=leg.lift; shin.z+=leg.dz;
      thigh.lerp(shin,1-smooth(p.y,ankleY+.015,ankleY+.09));
      out.lerp(thigh,1-smooth(p.y,hipY-.09,hipY+.045));
    }
    // Hands swing opposite the foot on the same side, around the shoulder.
    const sleeve=smooth(Math.abs(p.x),.14,.18)*smooth(p.y,.65,.76)*(1-smooth(p.y,1.24,1.32));
    if (sleeve) {
      shin.copy(p); shin.y-=1.28; shin.applyAxisAngle(xAxis,leg.dz*.95); shin.y+=1.28+sink;
      out.lerp(shin,sleeve);
    }
    return out;
  };
}

/** Morph weights are per actor. Source geometry, indices and textures stay immutable. */
export function bindActivity(root: THREE.Object3D, id: ActivityId) {
  const activity: Activity = ACTIVITIES[id];
  let propPath: THREE.Vector3[] | undefined;
  const meshes: THREE.Mesh[] = [];
  let prop: THREE.Mesh | undefined;
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const source = node.geometry;
    const pos = source.getAttribute("position"), uv = source.getAttribute("uv");
    if (!uv || pos.count < 64) return; // The primitive fallback has no anatomical atlas.
    const local = new THREE.Vector3(), out = new THREE.Vector3();
    const geometry = source.clone();
    const arm = armVertices(source,!!activity.seated,id === "stretch");
    const fractions = activity.prop === "cloth" ? [0,.5,1] : [0,1];
    const poses = fractions.map(t => posePoints(activity,t,source,arm));
    const targets = poses.map(({pose}) => {
      const coords = new Float32Array(pos.count*3);
      for (let i=0;i<pos.count;i++) {
        local.fromBufferAttribute(pos,i);
        pose(local,arm[i]!,out).toArray(coords,3*i);
      }
      return new THREE.BufferAttribute(coords,3);
    });
    if (id === "guardian") {
      for (let frame=0;frame<WALK_FRAMES;frame++) {
        const pose = walkingPose(frame/WALK_FRAMES);
        const coords = new Float32Array(pos.count*3);
        for (let i=0;i<pos.count;i++) {
          local.fromBufferAttribute(pos,i);
          pose(local,out).toArray(coords,3*i);
        }
        targets.push(new THREE.BufferAttribute(coords,3));
      }
      // Four linear shape offsets per leg translate and turn the existing
      // gait into the planted footprint. Hips and working hands stay independent.
      for (const sign of [-1,1]) {
        const offsets = Array.from({length:4}, () => new Float32Array(pos.count*3));
        for (let i=0;i<pos.count;i++) {
          local.fromBufferAttribute(pos,i);
          const weight = sign*local.x > 0 && !arm[i] ? 1-smooth(local.y,.14,.75) : 0;
          const x = local.x-sign*SOLE_X, z = local.z-SOLE_Z;
          for (const [k,delta] of [[.3,0],[0,.3],[x,z],[z,-x]].entries()) {
            out.copy(local);
            out.x += weight*delta[0]!;
            out.z += weight*delta[1]!;
            out.toArray(offsets[k]!,3*i);
          }
        }
        for (const data of offsets) targets.push(new THREE.BufferAttribute(data,3));
      }
    }
    geometry.morphAttributes.position = targets;
    geometry.morphAttributes.normal = targets.map(position => {
      const posed = new THREE.BufferGeometry().setAttribute("position",position);
      posed.setIndex(geometry.index); posed.computeVertexNormals();
      return posed.getAttribute("normal") as THREE.BufferAttribute;
    });
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    node.geometry = geometry;
    node.updateMorphTargets();
    meshes.push(node);
    if (activity.prop && !prop) {
      prop = new THREE.Mesh(activity.prop === "cloth" ? cloth : ticket,activity.prop === "cloth" ? fabric : paper);
      propPath = poses.map(p=>p.grip);
      prop.name = activity.prop === "cloth" ? "hand_cloth" : "hand_ticket";
      // Add after traversal so the prop is not treated as another body mesh.
    }
  });
  if (prop) meshes[0]!.add(prop);
  const steps = id === "guardian" ? new Footsteps(SOLE_X,SOLE_Z) : undefined;
  let walking = 0;
  return (seconds: number, at?: Vec2, yaw = 0, dt = 0) => {
    const phase = (seconds/activity.cycle + activity.phase) * 2*Math.PI;
    const k = .5 - .5*Math.cos(phase + .23*Math.sin(phase));
    const step = at && steps?.update(at,yaw,seconds,dt,WALK_STRIDE);
    if (step) walking = dt > 0 && dt <= .25
      ? walking + ((step.active ? 1 : 0)-walking)*(1-Math.exp(-12*dt)) : 0;
    const key = (step?.phase ?? 0)*WALK_FRAMES;
    const gaitFrame = Math.floor(key), subframe = key-gaitFrame;
    const clothStroke = activity.prop === "cloth";
    const segment = clothStroke && k >= .5 ? 1 : 0;
    const progress = clothStroke ? 2*k-segment : k;
    for (const mesh of meshes) {
      const w = mesh.morphTargetInfluences!;
      if (clothStroke) w[0]=w[2]=0;
      w[segment]=(1-progress)*(1-walking);
      w[segment+1]=progress*(1-walking);
      if (step) {
        w.fill(0,2);
        w[2+gaitFrame]=walking*(1-subframe);
        w[2+(gaitFrame+1)%WALK_FRAMES]=walking*subframe;
        for (const [i,foot] of step.feet.entries()) {
          const cycle = (gaitFrame/WALK_FRAMES + i*.5)%1;
          const dz = THREE.MathUtils.lerp(ankleTravel(cycle),ankleTravel((cycle+1/WALK_FRAMES)%1),subframe);
          const offset = 2+WALK_FRAMES+i*4;
          w[offset] = (foot.x-(i === 0 ? -SOLE_X : SOLE_X))/.3;
          w[offset+1] = (foot.z-SOLE_Z-walking*dz)/.3;
          w[offset+2] = Math.cos(foot.yaw)-1;
          w[offset+3] = Math.sin(foot.yaw);
        }
      }
    }
    if (prop && propPath) prop.position.lerpVectors(propPath[segment]!,propPath[segment+1]!,progress);
  };
}
