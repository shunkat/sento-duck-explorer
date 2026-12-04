import * as THREE from "three";
import type { Vec2 } from "../core/types";
import { Footsteps, shoePitch } from "./footsteps";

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
const SOLE_X = .093, SOLE_Z = -.0135;

/** The standing bather is a static mesh. Bind its two legs once so that turns
 * and stops bend the knee to the actual footprint, including between steps. */
function bindGuardianWalk(source: THREE.Mesh) {
  const geometry = source.geometry;
  const skin = new THREE.SkinnedMesh(geometry, source.material);
  const bones: THREE.Bone[] = [];
  function joint(name: string, x: number, y: number, z: number) {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x,y,z);
    bones.push(b);
    skin.add(b);
    return b;
  }
  const hips = joint("hips",0,.78,0), spine = joint("spine",0,.91,0);
  const legs = [-1,1].map(sign => {
    const x = sign*SOLE_X;
    const side = sign < 0 ? "r" : "l";
    return {thigh:joint(`thigh_${side}`,x,.78,SOLE_Z), shin:joint(`shin_${side}`,x,.425,SOLE_Z),
      foot:joint(`foot_${side}`,x,.085,SOLE_Z), arm:joint(`upper_arm_${side}`,sign*.18,1.28,0), sole:[] as THREE.Vector3[]};
  });
  const positions = geometry.getAttribute("position");
  const indices: number[] = [], weights: number[] = [];
  for (let i=0;i<positions.count;i++) {
    const p = new THREE.Vector3().fromBufferAttribute(positions,i);
    const leg = legs[p.x < 0 ? 0 : 1]!;
    if (p.y < .055) leg.sole.push(p.clone().sub(leg.foot.position));
    const sleeve = smooth(Math.abs(p.x),.14,.18)*smooth(p.y,.65,.76)*(1-smooth(p.y,1.24,1.32));
    const pelvis = smooth(p.y,.69,.825);
    const chest = smooth(p.y,.80,1.04);
    const knee = smooth(p.y,.365,.485);
    const ankle = smooth(p.y,.10,.175);
    const parts: [THREE.Bone,number][] = [
      [leg.foot,(1-ankle)*(1-pelvis)], [leg.shin,ankle*(1-knee)*(1-pelvis)],
      [leg.thigh,knee*(1-pelvis)], [hips,pelvis*(1-chest)],[spine,pelvis*chest],
    ];
    for (const part of parts) part[1] *= 1-sleeve;
    parts.push([leg.arm,sleeve]);
    const influence = parts.filter(([,weight])=>weight>0);
    for (let k=0;k<4;k++) {
      indices.push(influence[k] ? bones.indexOf(influence[k]![0]) : 0);
      weights.push(influence[k]?.[1] ?? 0);
    }
  }
  geometry.setAttribute("skinIndex",new THREE.Uint16BufferAttribute(indices,4));
  geometry.setAttribute("skinWeight",new THREE.Float32BufferAttribute(weights,4));
  skin.bind(new THREE.Skeleton(bones));
  skin.name = source.name;
  skin.position.copy(source.position); skin.quaternion.copy(source.quaternion); skin.scale.copy(source.scale);
  skin.castShadow = source.castShadow; skin.receiveShadow = source.receiveShadow;
  skin.frustumCulled = false;
  source.parent!.add(skin);
  source.removeFromParent();
  const down = v(0,-1,0), axis = v(0,0,0), bend = v(0,0,0);
  const solePoint = v(0,0,0), restFoot = v(0,0,0);
  const upper = .78-.425, lower = .425-.085;
  return { skin, pose(step: ReturnType<Footsteps["update"]>, weight: number) {
    let sink = -(.012+.009*Math.cos(4*Math.PI*step.phase))*weight;
    for (const [i,leg] of legs.entries()) {
      const goal = step.feet[i]!, sign = i===0 ? -1 : 1;
      const pitch = shoePitch((step.phase+i*.5)%1)*weight;
      const yaw = new THREE.Quaternion().setFromAxisAngle(yAxis,goal.yaw);
      leg.foot.quaternion.copy(yaw).multiply(new THREE.Quaternion().setFromAxisAngle(xAxis,pitch));
      let bottom = Infinity, pivot = leg.sole[0]!;
      for (const sample of leg.sole) {
        const y = solePoint.copy(sample).applyQuaternion(leg.foot.quaternion).y;
        if (y < bottom) { bottom=y; pivot=sample; }
      }
      const shift = restFoot.copy(pivot).applyQuaternion(yaw).sub(solePoint.copy(pivot).applyQuaternion(leg.foot.quaternion));
      leg.foot.position.set(goal.x+shift.x,-bottom+(i===step.swing ? .053*step.lift*weight : 0),goal.z+shift.z);
      const horizontal = (leg.foot.position.x-sign*SOLE_X)**2 + (leg.foot.position.z-SOLE_Z)**2;
      sink = Math.min(sink,leg.foot.position.y-.78+Math.sqrt(Math.max(.0001,(upper+lower)**2-horizontal)));
    }
    hips.position.y = .78+sink; spine.position.y = .91+sink;
    const twist = THREE.MathUtils.clamp((step.feet[1]!.z-step.feet[0]!.z)/WALK_STRIDE,-.5,.5)*.13*weight;
    spine.quaternion.setFromAxisAngle(yAxis,twist);
    for (const [i,leg] of legs.entries()) {
      leg.thigh.position.y = hips.position.y;
      axis.copy(leg.foot.position).sub(leg.thigh.position);
      const reach = THREE.MathUtils.clamp(axis.length(),Math.abs(upper-lower)+1e-6,upper+lower-1e-6);
      axis.normalize();
      bend.set(0,0,1).addScaledVector(axis,-axis.z).normalize();
      const along = (upper*upper+reach*reach-lower*lower)/(2*reach);
      leg.shin.position.copy(leg.thigh.position).addScaledVector(axis,along)
        .addScaledVector(bend,Math.sqrt(Math.max(0,upper*upper-along*along)));
      leg.thigh.quaternion.setFromUnitVectors(down,bend.subVectors(leg.shin.position,leg.thigh.position).normalize());
      leg.shin.quaternion.setFromUnitVectors(down,bend.subVectors(leg.foot.position,leg.shin.position).normalize());
      leg.arm.position.set(i===0 ? -.18 : .18,1.28-.91,0).applyQuaternion(spine.quaternion).add(spine.position);
      leg.arm.quaternion.copy(spine.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(xAxis,(step.feet[i]!.z-SOLE_Z)*.76*weight));
    }
    skin.parent!.updateWorldMatrix(true,false);
    skin.updateMatrixWorld(true);
  }};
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
  const guardian = id === "guardian" && meshes.length ? bindGuardianWalk(meshes[0]!) : undefined;
  if (guardian) meshes[0] = guardian.skin;
  const steps = id === "guardian" ? new Footsteps(SOLE_X,SOLE_Z) : undefined;
  let walking = 0;
  return (seconds: number, at?: Vec2, yaw = 0, dt = 0) => {
    const phase = (seconds/activity.cycle + activity.phase) * 2*Math.PI;
    const k = .5 - .5*Math.cos(phase + .23*Math.sin(phase));
    const step = at && steps?.update(at,yaw,seconds,dt,WALK_STRIDE);
    if (step) walking = dt > 0 && dt <= .25
      ? walking + ((step.active ? 1 : 0)-walking)*(1-Math.exp(-12*dt)) : 0;
    if (step && guardian) guardian.pose(step,walking);
    const clothStroke = activity.prop === "cloth";
    const segment = clothStroke && k >= .5 ? 1 : 0;
    const progress = clothStroke ? 2*k-segment : k;
    for (const mesh of meshes) {
      const w = mesh.morphTargetInfluences!;
      if (clothStroke) w[0]=w[2]=0;
      w[segment]=(1-progress)*(1-walking);
      w[segment+1]=progress*(1-walking);
    }
    if (prop && propPath) prop.position.lerpVectors(propPath[segment]!,propPath[segment+1]!,progress);
  };
}
