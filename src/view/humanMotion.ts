// View-only gait on the shared human rig. Distance comes from the resolved
// character positions, so a blocked input never makes someone walk in place.
import { Bone, MathUtils, Quaternion, Ray, SkinnedMesh, Triangle, Vector3, type Object3D } from "three";
import { TOWEL_DEPTH, TOWEL_WIDTH } from "./humanModel";
import type { Vec2 } from "../core/types";
import { Footsteps, shoePitch } from "./footsteps";
import { WALK_SPEED, RUN_SPEED, CHILD_RUN_SPEED } from "../core/tuning";
import { moveCircle } from "../sim/collision";
import type { AABB } from "../sim/geometry";

export const HUMAN_WALK_BONES = [
  "thigh_r", "shin_r", "foot_r", "thigh_l", "shin_l", "foot_l",
  "upper_arm_r", "forearm_r", "upper_arm_l", "forearm_l",
] as const;
type WalkBone = (typeof HUMAN_WALK_BONES)[number];
interface Joint { bone: Bone; rest: Quaternion; axis: Vector3 }

export interface HumanMotionFrame {
  position: Vec2;
  time: number;
  yaw?: number;
  /** Keep an occupied right hand (for example a held towel) at its rest pose. */
  holdRight?: boolean;
  depth?: number;
  grade?: number;
  groundAt?: (x: number, z: number) => number;
  footWalls?: readonly AABB[];
  wipe?: number;
  clothing?: "clothed" | "unclothed";
  /** Optional occupied left hand; the growth route does not use this. */
  holdLeft?: boolean;
}

/** Missing rigs remain compatible with the static model/primitive fallback. */
export function bindHumanMotion(root: Object3D, height: number): HumanMotion | undefined {
  if (!HUMAN_WALK_BONES.every(name => root.getObjectByName(name) instanceof Bone)) return undefined;
  return new HumanMotion(root, height);
}

export class HumanMotion {
  private joints = {} as Record<WalkBone, Joint>;
  private delta = new Quaternion();
  private previous?: { x: number; z: number; time: number };
  private lastMoved = -Infinity;
  private phase = 0;
  private weight = 0;
  private speed = 0;
  private water = 0;
  private incline = 0;
  private legLengths: [number, number];
  private restLegAngles: [number, number];
  private hand: Object3D | undefined;
  private chestFront: Record<string, number[]> = {};
  private upperBody?: Joint;
  private spineYaw = new Vector3();
  private head?: {bone: Bone; rest: Quaternion};
  private shoulderRest: Vector3;
  private rootY: number;
  private contactSkin: Record<string, { mesh: SkinnedMesh; indices: number[] }> = {};
  private soles: Record<string, { r: Vector3[]; l: Vector3[] }> = {};
  private footY: Record<"r" | "l", number>;
  private steps: Footsteps;
  private shoeRadius = 0;
  private legRest: { hip: Vector3; foot: Quaternion; upper: number; lower: number }[];
  private point = new Vector3();

  constructor(private readonly root: Object3D, private readonly height: number) {
    root.updateWorldMatrix(true, false);
    root.updateMatrixWorld(true);
    const rootInverse = root.getWorldQuaternion(new Quaternion()).invert();
    for (const name of HUMAN_WALK_BONES) {
      const bone = root.getObjectByName(name) as Bone;
      // Blender bones do not all have the same local axes. Express the
      // model's X axis in each rest parent's coordinates, then pre-multiply
      // that rotation onto the authored rest quaternion (never overwrite it).
      const parent = bone.parent!.getWorldQuaternion(new Quaternion()).premultiply(rootInverse);
      this.joints[name] = { bone, rest: bone.quaternion.clone(),
        axis: new Vector3(1, 0, 0).applyQuaternion(parent.invert()) };
    }
    this.shoulderRest = this.joints.upper_arm_r.bone.position.clone();
    const head = root.getObjectByName("head");
    if (head instanceof Bone) this.head = {bone:head,rest:head.quaternion.clone()};
    const spine = root.getObjectByName("spine");
    if (spine instanceof Bone) {
      const parent = spine.parent!.getWorldQuaternion(new Quaternion()).premultiply(rootInverse);
      parent.invert();
      this.upperBody = {bone:spine,rest:spine.quaternion.clone(),axis:new Vector3(1,0,0).applyQuaternion(parent)};
      this.spineYaw.set(0,1,0).applyQuaternion(parent);
    }
    const relative = (name: WalkBone) => root.worldToLocal(this.joints[name].bone.getWorldPosition(new Vector3()));
    const thigh = relative("thigh_r"), knee = relative("shin_r"), ankle = relative("foot_r");
    this.steps = new Footsteps(Math.abs(ankle.x),ankle.z,height >= 1.4);
    this.legRest = (["r","l"] as const).map(side => {
      const hip = relative(`thigh_${side}`), knee = relative(`shin_${side}`), end = relative(`foot_${side}`);
      return { hip, upper: hip.distanceTo(knee), lower: knee.distanceTo(end),
        foot: this.joints[`foot_${side}`].bone.getWorldQuaternion(new Quaternion()).premultiply(rootInverse) };
    });
    const upper = knee.clone().sub(thigh), lower = ankle.clone().sub(knee);
    this.legLengths = [Math.hypot(upper.y, upper.z), Math.hypot(lower.y, lower.z)];
    this.restLegAngles = [Math.atan2(upper.z, -upper.y), Math.atan2(lower.z, -lower.y)];
    this.hand = root.getObjectByName("socket_hand_r");
    // Measure the front of each actual outfit at the shoulder/chest band once.
    for (const [clothing, name] of [["clothed","outfit_clothed"],["unclothed","outfit_bath"]]) {
      const skin = root.getObjectByName(name!);
      if (!(skin instanceof SkinnedMesh)) continue;
      const index = skin.geometry.index;
      if (!index) continue;
      const bones = skin.geometry.getAttribute("skinIndex");
      const positions = Array.from({ length: bones.count }, (_, i) =>
        root.worldToLocal(skin.localToWorld(skin.getVertexPosition(i, new Vector3()))));
      // A narrow tile crest can support the middle of either shoe.
      const patches = {r: [] as Vector3[], l: [] as Vector3[]};
      for (const side of ["r", "l"] as const) {
        const ankle = this.joints[`foot_${side}`].bone;
        const joint = relative(`foot_${side}`);
        const sign = Math.sign(joint.x);
        for (const p of positions) {
          if (p.x*sign > .015 && p.y < .14) this.shoeRadius = Math.max(this.shoeRadius,joint.distanceTo(p));
        }
        const sole = positions.filter(p => p.x * sign > .015 && p.y < .028);
        if (!sole.length) continue;
        const samples = new Map(sole.map(p => [p.toArray().join(","),p])).values();
        patches[side] = Array.from(samples,p => ankle.worldToLocal(root.localToWorld(p.clone())));
      }
      this.soles[clothing!] = patches;
      this.contactSkin[clothing!] = { mesh: skin, indices: positions.flatMap((p,i) => p.y < .13 ? [i] : []) };
      const triangles: Triangle[] = [];
      for (let i = 0; i < index.count; i += 3) {
        const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        if (ids.every(k => ["spine", "hips"].includes(skin.skeleton.bones[bones.getX(k)]!.name)))
          triangles.push(new Triangle(positions[ids[0]!]!, positions[ids[1]!]!, positions[ids[2]!]!));
      }
      const shoulder = relative("upper_arm_r");
      const ray = new Ray(new Vector3(), new Vector3(0,0,-1));
      // Precompute the cotton's foremost contact at successive points of the
      // stroke. A single depth would bridge the curve of a small or bare chest.
      this.chestFront[clothing!] = Array.from({length:17}, (_, i) => {
        const p = this.stroke(shoulder, i / 8 - 1);
        let front = -Infinity;
        for (const dy of [.01,.06,.12,.175]) for (const dx of [-.07,-.035,0,.035,.07]) {
          ray.origin.set(p.x+dx, p.y-dy, height);
          for (const tri of triangles) {
            if (ray.intersectTriangle(tri.a,tri.b,tri.c,false,this.point)) front = Math.max(front,this.point.z);
          }
        }
        return Number.isFinite(front) ? front : height * .08;
      });
    }
    this.rootY = root.position.y;
    this.footY = { r: this.footHeight("r"), l: this.footHeight("l") };
    root.traverse(node => {
      // A cached rest-pose sphere cannot cover swinging feet/hands. There are
      // only one visible human body; its full cost is already in the scene
      // budget, so keep them visible instead of reskinning bounds every frame.
      if (node instanceof SkinnedMesh) node.frustumCulled = false;
    });
  }

  private rotate(name: WalkBone, angle: number): void {
    const { bone, rest, axis } = this.joints[name];
    bone.quaternion.copy(this.delta.setFromAxisAngle(axis, angle)).multiply(rest);
  }

  private rest(): void {
    this.phase = this.weight = this.speed = 0;
    this.lastMoved = -Infinity;
    for (const joint of Object.values(this.joints)) joint.bone.quaternion.copy(joint.rest);
    if (this.upperBody) this.upperBody.bone.quaternion.copy(this.upperBody.rest);
    this.releaseTowelPose();
    this.root.position.y = this.rootY;
  }

  /** A hidden growth stage starts at rest when it becomes the player body. */
  reset(): void {
    this.previous = undefined;
    this.steps.reset();
    this.water = this.incline = 0;
    this.rest();
  }

  private footHeight(side: "r" | "l"): number {
    return this.root.worldToLocal(this.joints[`foot_${side}`].bone.getWorldPosition(this.point)).y;
  }

  /** Linear stance in world distance; the swing foot returns on a smooth arc. */
  private plantedLeg(phase: number, stride: number, run: number) {
    const stance = .5;
    const span = stride * stance;
    const swing = Math.max(0, (phase - stance) / (1 - stance));
    const restTravel = phase < stance ? span * .5 - phase * stride
      : span * (swing * swing * (3 - 2 * swing) - .5)
        - stride * (1 - stance) * swing * (1 - swing) * (1 - 2 * swing);
    const [a, b] = this.legLengths;
    if (a < .001 || b < .001) return {thigh: 0, shin: 0, swing: 0};
    const z = Math.max(-.94 * (a + b), Math.min(.94 * (a + b), restTravel));
    const drop = Math.sqrt(Math.max(.001, (a + b) ** 2 - (span * .54) ** 2));
    const lift = (.045 + run * .035 + this.water * .03) * (1 - .55*this.incline);
    const down = drop - lift * Math.sin(Math.PI * swing) ** 2;
    return {...this.legAngles(down,z), swing:z / Math.max(.01, span*.5)};
  }

  private legAngles(down: number, z: number) {
    const [a,b] = this.legLengths;
    const d = Math.max(.0001, Math.min(a + b, Math.hypot(down, z)));
    const acos = (n: number) => Math.acos(Math.max(-1, Math.min(1, n)));
    const thigh = -Math.atan2(z, down) - acos((a*a + d*d - b*b) / (2*a*d)) + this.restLegAngles[0];
    const shin = acos((d*d - a*a - b*b) / (2*a*b)) + this.restLegAngles[1] - this.restLegAngles[0];
    return {thigh, shin};
  }

  /** Fit each ankle to the local slope, preserving its swing height and stride.
   * Lower the pelvis toward the downhill support so neither leg has to stretch. */
  private slopeSupport(at: Vec2, ground: (x: number,z: number) => number, outfit: string): void {
    const soles = this.soles[outfit];
    if (!soles?.r.length || !soles.l.length) return;
    const base = ground(at.x,at.z);
    const radius = .45 * this.height;
    if ([[radius,0],[-radius,0],[0,radius],[0,-radius]].every(([x,z]) =>
        Math.abs(ground(at.x+x!,at.z+z!)-base)<.001)) return;
    const up = new Vector3(0,1,0);
    const supports = (["r","l"] as const).map(side => {
      const foot = this.joints[`foot_${side}`].bone;
      const hip = this.joints[`thigh_${side}`].bone;
      const ankle = foot.getWorldPosition(new Vector3());
      const points = soles[side].map(p => foot.localToWorld(p.clone()));
      const bottom = Math.min(...points.map(p => p.y));
      const center = points.reduce((sum,p) => sum.add(p), new Vector3()).multiplyScalar(1/points.length);
      const h = .065;
      const dx = (ground(center.x+h,center.z)-ground(center.x-h,center.z))/(2*h);
      const dz = (ground(center.x,center.z+h)-ground(center.x,center.z-h))/(2*h);
      const normal = new Vector3(-MathUtils.clamp(dx,-1,1),1,-MathUtils.clamp(dz,-1,1)).normalize();
      const tilt = new Quaternion().setFromUnitVectors(up,normal);
      const worldQ = foot.getWorldQuaternion(new Quaternion()).premultiply(tilt);
      const rise = Math.max(...points.map(p => {
        p.sub(ankle).applyQuaternion(tilt).add(ankle);
        return ground(p.x,p.z)-p.y+bottom-base;
      }));
      const delta = this.root.worldToLocal(ankle).sub(this.root.worldToLocal(hip.getWorldPosition(new Vector3())));
      return {side, foot, worldQ, rise, delta};
    });
    const reach = this.legLengths[0] + this.legLengths[1];
    const pelvis = Math.min(0, ...supports.map(s =>
      Math.sqrt(Math.max(.0001, reach*reach-s.delta.z*s.delta.z)) + s.delta.y + s.rise));
    this.root.position.y += pelvis;
    for (const {side, foot, worldQ, rise, delta} of supports) {
      const angles = this.legAngles(-delta.y-rise+pelvis,delta.z);
      this.rotate(`thigh_${side}`,angles.thigh);
      this.rotate(`shin_${side}`,angles.shin);
      foot.quaternion.copy(foot.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(worldQ));
    }
    // A toe spanning the lip can meet a different face from its heel. Fit
    // the actual skinned contact patch to that edge after bending the knees.
    this.settleOnGround(ground,outfit);
  }

  private settleOnGround(ground: (x: number,z: number) => number, outfit: string): void {
    const contact = this.contactSkin[outfit];
    if (!contact) return;
    this.root.updateMatrixWorld(true);
    let clearance = Infinity;
    for (const i of contact.indices) {
      const p = contact.mesh.getVertexPosition(i,this.point).applyMatrix4(contact.mesh.matrixWorld);
      clearance = Math.min(clearance, p.y-ground(p.x,p.z));
    }
    if (Number.isFinite(clearance)) this.root.position.y -= clearance;
  }

  private stroke(shoulder: Vector3, wave: number): Vector3 {
    return new Vector3(shoulder.x * (.47 + .18 * wave),
      shoulder.y - this.height * (.055 + .032 * wave), 0);
  }

  /** Bend both legs to their world footprints, including heel and toe direction. */
  private placeFeet(step: ReturnType<Footsteps["update"]>, at: Vec2, yaw: number, height: number,
    ground: HumanMotionFrame["groundAt"], outfit: string, childRun: number, terrain: number, stride: number,
    previousHeight: number | undefined, verticalTravel: number): void {
    const up = new Vector3(0,1,0);
    const body = new Quaternion().setFromAxisAngle(up,yaw);
    const base = ground?.(at.x,at.z) ?? 0;
    const sides = ["r","l"] as const;
    const goals = sides.map((side,i) => {
      const p = step.feet[i]!, rest = this.legRest[i]!;
      const heading = new Quaternion().setFromAxisAngle(up,p.yaw);
      const rotation = heading.clone().multiply(rest.foot);
      const ankle = new Vector3(p.x, this.footY[side], p.z);
      const lift = step.swing === i ? height*step.lift : 0;
      const bend = new Vector3(0,0,1);
      const patch = this.soles[outfit]?.[side];
      if (ground && patch?.length) {
        const center = ankle.clone().applyQuaternion(body);
        // Measure the bank at the footprint. Both its normal and its roll
        // stay stable while the hips move past a planted shoe.
        const h = .11*this.height + lift;
        const fx = at.x+center.x, fz = at.z+center.z;
        const dx = (ground(fx-h,fz)-ground(fx+h,fz))/(2*h);
        const dz = (ground(fx,fz-h)-ground(fx,fz+h))/(2*h);
        const normal = new Vector3(dx,1,dz).normalize().applyQuaternion(body.clone().invert());
        const tilt = new Quaternion().setFromUnitVectors(up,normal);
        const cycle = (step.phase+i*.5)%1;
        const roll = 1-MathUtils.smoothstep(Math.max(this.water,Math.hypot(dx,dz)),0,.3);
        const pitch = shoePitch(cycle, this.height >= 1.4)*this.weight*roll;
        if (Math.abs(pitch) > 1e-6) {
          const rolled = heading.multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),pitch)).multiply(rest.foot);
          // Rotate about the lowest point on the rolled shoe. Its heel or
          // toe stays at the same footprint while the opposite end lifts.
          let low = Infinity, pivot = patch[0]!;
          for (const sample of patch) {
            const y = this.point.copy(sample).applyQuaternion(rolled).y;
            if (y < low) { low = y; pivot = sample; }
          }
          const shift = pivot.clone().applyQuaternion(rotation).sub(this.point.copy(pivot).applyQuaternion(rolled));
          shift.applyQuaternion(tilt);
          ankle.x += shift.x;
          ankle.z += shift.z;
          rotation.copy(rolled);
        }
        center.copy(ankle).applyQuaternion(body);
        const x = at.x+center.x, z = at.z+center.z;
        // A short shin also needs clearance where the bank rises toward the knee.
        if (this.height < 1.4 && normal.z < 0) bend.addScaledVector(normal,-normal.z);
        rotation.premultiply(tilt);
        ankle.y = -Infinity;
        const worldRotation = body.clone().multiply(rotation);
        for (const sole of patch) {
          const v = this.point.copy(sole).applyQuaternion(worldRotation);
          ankle.y = Math.max(ankle.y, ground(x+v.x,z+v.z)-base-v.y);
        }
      }
      ankle.y += lift;
      return { ankle, rotation, bend };
    });
    // Approach the height needed at heel contact throughout the preceding
    // swing, before the new support leg has to carry the hips.
    const length = this.legRest[0]!.upper+this.legRest[0]!.lower;
    const contactDrop = length-Math.sqrt(Math.max(.0001,length**2-(stride*.25)**2));
    const compression = this.height*.004 + contactDrop*Math.cos(2*Math.PI*step.phase)**2;
    let pelvis = -MathUtils.lerp(compression,.075,terrain)*this.weight*(1-.9*this.incline);
    const incline = previousHeight === undefined ? 0 : this.incline;
    let balancedHeight = 0, reachLimit = Infinity;
    for (const [i,{ankle}] of goals.entries()) {
      const {hip,upper,lower} = this.legRest[i]!;
      const span = (ankle.x-hip.x)**2+(ankle.z-hip.z)**2;
      // A raised leg may reach toward its landing without pulling the hips
      // down onto the supporting knee. Its full extension returns at contact.
      const swingRelief = Math.max(.4*(1-terrain), childRun, this.height < 1.4 ? .6*this.incline : 0);
      const swingAllowance = i === step.swing ? upper*step.lift*swingRelief : 0;
      const leg = upper+lower;
      const reach = leg*(1-.02*incline);
      reachLimit = Math.min(reachLimit,ankle.y-hip.y+Math.sqrt(Math.max(.0001,reach**2-span))+swingAllowance);
      if (incline > 0) {
        // On a bank share the height change between two bent knees. A longer
        // working leg at rest lets the person stand back up after landing.
        const working = leg*(1-(.06+.18*this.weight)*incline);
        balancedHeight += (ankle.y-hip.y+Math.sqrt(Math.max(.0001,working**2-span)))/2;
      }
    }
    if (previousHeight !== undefined) {
      const target = Math.min(pelvis,balancedHeight,reachLimit);
      // Carry the hips forward from their last world height while one shoe
      // crosses the crest. Both contacts must still be within leg reach.
      const old = previousHeight-base;
      const limited = MathUtils.clamp(target,old-verticalTravel,old+verticalTravel);
      pelvis = MathUtils.lerp(target,limited,incline);
    }
    pelvis = Math.min(pelvis,reachLimit);
    this.root.position.y = this.rootY+pelvis;
    for (const [i,{ankle,rotation,bend}] of goals.entries()) {
      const side = sides[i]!, {hip,upper,lower} = this.legRest[i]!;
      const thigh = this.joints[`thigh_${side}`], shin = this.joints[`shin_${side}`], foot = this.joints[`foot_${side}`].bone;
      thigh.bone.quaternion.copy(thigh.rest); shin.bone.quaternion.copy(shin.rest);
      ankle.y -= pelvis;
      const axis = ankle.clone().sub(hip);
      const distance = MathUtils.clamp(axis.length(),Math.abs(upper-lower)+1e-6,upper+lower-1e-6);
      axis.normalize();
      const along = (upper*upper+distance*distance-lower*lower)/(2*distance);
      bend.addScaledVector(axis,-bend.dot(axis)).normalize();
      const knee = hip.clone().addScaledVector(axis,along).addScaledVector(bend,Math.sqrt(Math.max(0,upper*upper-along*along)));
      this.aim(thigh.bone,shin.bone,knee);
      this.aim(shin.bone,foot,ankle);
      foot.quaternion.copy(foot.parent!.getWorldQuaternion(new Quaternion()).invert())
        .multiply(this.root.getWorldQuaternion(new Quaternion())).multiply(rotation);
    }
    const radius = .45*this.height;
    if (ground && [[radius,0],[-radius,0],[0,radius],[0,-radius]].some(([x,z]) =>
      Math.abs(ground(at.x+x!,at.z+z!)-base) > .001)) this.settleOnGround(ground,outfit);
  }

  /** Aim the two real arm segments at the cloth contact, retaining their lengths. */
  private wipeBody(t: number, clothing: string): void {
    if (!this.hand || t <= 0 || t >= 1) return;
    const shoulder = this.root.worldToLocal(this.joints.upper_arm_r.bone.getWorldPosition(new Vector3()));
    const h = this.root.worldToLocal(this.hand.getWorldPosition(new Vector3()));
    const blend = Math.min(1, t / .2, (1 - t) / .18);
    const wave = Math.sin((t - .2) * Math.PI * 7);
    const contour = this.chestFront[clothing];
    const tIndex = (wave+1)*8, i = Math.floor(tIndex);
    const a = contour?.[i] ?? this.height*.08, b = contour?.[i+1] ?? a;
    const goal = this.stroke(shoulder,wave);
    goal.z = a + (b-a)*(tIndex-i) + .021;
    this.reachFor(h.lerp(goal, blend * blend * (3 - 2 * blend)));
  }

  private releaseTowelPose(): void {
    this.joints.upper_arm_r.bone.position.copy(this.shoulderRest);
    if (this.head) this.head.bone.quaternion.copy(this.head.rest);
  }

  /** The hand first meets a supported corner on the tipped head, then carries
   * that corner. The reverse motion lays the cotton back before letting go. */
  transferTowel(cloth: Object3D, top: Vector3, mix: number): boolean {
    if (!this.head || !this.hand || !cloth.parent) return false;
    const parent = cloth.parent;
    const crown = this.root.worldToLocal(parent.localToWorld(top));
    const home = this.root.worldToLocal(this.hand.getWorldPosition(new Vector3()));
    const pivot = this.root.worldToLocal(this.head.bone.getWorldPosition(new Vector3()));
    const reach = MathUtils.smoothstep(mix,0,.36);
    const pinch = MathUtils.smoothstep(mix,.36,1);
    const peel = MathUtils.smoothstep(mix,.36,.61);
    const lower = MathUtils.smoothstep(mix,.39,.77);
    const toChest = MathUtils.smoothstep(mix,.68,1);
    const bend = reach*(1-MathUtils.smoothstep(mix,.37,.72));
    // The smaller model brings its head farther down to meet its shorter arm.
    const tilt = this.height < 1.4 ? .98 : .58;
    const z = new Vector3(0,0,1);
    const rotation = new Quaternion().setFromAxisAngle(z,tilt*reach);
    const head = this.head.bone, shoulder = this.joints.upper_arm_r.bone;
    const basis = head.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(this.root.getWorldQuaternion(new Quaternion()));
    head.quaternion.copy(new Quaternion().setFromAxisAngle(z.clone().applyQuaternion(basis),tilt*bend)).multiply(this.head.rest);
    const raised = this.root.worldToLocal(shoulder.getWorldPosition(new Vector3()));
    raised.y += .052*bend;
    shoulder.position.copy(shoulder.parent!.worldToLocal(this.root.localToWorld(raised.clone())));

    const corner = new Vector3(-TOWEL_WIDTH*.44,0,-TOWEL_DEPTH/2);
    // Peel the free edge upwards round the gripped corner. Lower it outside
    // the ear while the head straightens; only then carry it to the chest.
    const outside = new Vector3(raised.x-.17,raised.y+.065,raised.z+.065);
    const grip = crown.add(corner).sub(pivot).applyQuaternion(rotation).add(pivot)
      .lerp(outside,lower).lerp(home,toChest);
    this.reachFor(home.clone().lerp(grip,reach));
    if (mix >= .36) grip.copy(this.root.worldToLocal(this.hand.getWorldPosition(new Vector3())));
    const standing = new Quaternion().setFromAxisAngle(z,1.92);
    const hanging = new Quaternion().setFromAxisAngle(new Vector3(1,0,0),Math.PI/2);
    cloth.quaternion.copy(rotation).slerp(standing,peel).slerp(hanging,MathUtils.smoothstep(mix,.56,.88));
    corner.x *= 1-pinch;
    grip.sub(corner.applyQuaternion(cloth.quaternion));
    cloth.position.copy(parent.worldToLocal(this.root.localToWorld(grip)));
    return true;
  }

  /** Guide the hand to the moving hem without extending either arm segment. */
  private reachFor(goal: Vector3): void {
    if (!this.hand) return;
    const arm = this.joints.upper_arm_r.bone, elbow = this.joints.forearm_r.bone;
    const local = (node: Object3D) => this.root.worldToLocal(node.getWorldPosition(new Vector3()));
    const shoulder = local(arm), e = local(elbow), h = local(this.hand);
    const axis = goal.clone().sub(shoulder);
    const a = e.distanceTo(shoulder), b = h.distanceTo(e);
    const d = Math.max(Math.abs(a-b) + .0001, Math.min(a+b - .0001, axis.length()));
    axis.normalize();
    const along = (a*a + d*d - b*b) / (2*d);
    const bend = new Vector3(-1, -.65, .05);
    bend.addScaledVector(axis, -bend.dot(axis)).normalize();
    const wantedElbow = shoulder.clone().addScaledVector(axis, along)
      .addScaledVector(bend, Math.sqrt(Math.max(0, a*a - along*along)));
    this.aim(arm, elbow, wantedElbow);
    this.aim(elbow, this.hand, shoulder.addScaledVector(axis,d));
  }

  private aim(bone: Bone, end: Object3D, target: Vector3): void {
    const origin = bone.getWorldPosition(new Vector3());
    const from = end.getWorldPosition(new Vector3()).sub(origin).normalize();
    const to = this.root.localToWorld(target.clone()).sub(origin).normalize();
    const rotation = new Quaternion().setFromUnitVectors(from, to).multiply(bone.getWorldQuaternion(new Quaternion()));
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(rotation));
  }

  update({ position, time, yaw = 0, holdRight = false, holdLeft = false, depth = 0, grade = 0, groundAt, footWalls, wipe = 0, clothing = "unclothed" }: HumanMotionFrame): void {
    if (!Number.isFinite(position.x + position.z + time)) {
      this.previous = undefined;
      this.rest();
      return;
    }
    this.releaseTowelPose();
    const previous = this.previous;
    this.previous = { x: position.x, z: position.z, time };
    if (!previous) {
      this.rest();
      this.steps.reset();
      this.steps.update(position,yaw,time,0,1);
      if (groundAt) this.slopeSupport(position,groundAt,clothing);
      return;
    }
    const dt = time - previous.time;
    const distance = Math.hypot(position.x - previous.x, position.z - previous.z);
    // Restores/door relocation and tab suspension are not travelled steps.
    // 6.5 m/s allows fixed-tick sampling around the game's 4.5 m/s run speed.
    if (dt < 0 || dt > .25 || distance > Math.max(.2, dt * 6.5) || (dt === 0 && distance > 0)) {
      this.rest();
      this.steps.reset();
      this.steps.update(position,yaw,time,0,1);
      if (groundAt) this.slopeSupport(position,groundAt,clothing);
      return;
    }
    if (dt === 0) return;
    const smoothing = 1 - Math.exp(-12 * dt);
    this.speed += (Math.min(6.5, distance / dt) - this.speed) * smoothing;
    this.water += (Math.min(1, depth / (.2 * this.height)) - this.water) * smoothing;
    if (groundAt) {
      // The two feet can straddle the crest while the center reads flat.
      // Shorten the approaching step before the shin reaches the raised lip.
      const reach = .24, far = .32*this.height;
      const y = groundAt(position.x,position.z);
      for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]] as const) {
        const near = groundAt(position.x+dx*reach,position.z+dz*reach);
        grade = Math.max(grade,Math.abs(near-y)/reach);
        // An adult's leading toe reaches the next tile before the hip does.
        if (this.height >= 1.4) {
          const ahead = groundAt(position.x+dx*far,position.z+dz*far);
          grade = Math.max(grade,Math.abs(ahead-near)/(far-reach));
        }
      }
    }
    this.incline += (Math.min(1, grade) - this.incline) * smoothing;
    const child = this.height < 1.4;
    const walkSpeed = child ? WALK_SPEED.child : WALK_SPEED.adult;
    const runSpeed = child ? CHILD_RUN_SPEED : RUN_SPEED;
    const run = MathUtils.smoothstep(this.speed,walkSpeed,runSpeed);
    const legLength = this.legRest[0]!.upper + this.legRest[0]!.lower;
    // As a bank steepens from a 2:3 rise to a 1:1 rise, the long-legged
    // walker also takes short footfalls before its feet straddle the crest.
    const shortening = child ? .74 : .52 + .22*MathUtils.smoothstep(this.incline,2/3,1);
    const terrain = MathUtils.smoothstep(Math.max(this.water,this.incline,grade),0,.15);
    const bankStride = child ? .98+.19*run : this.height*.9;
    const dryStride = child ? legLength*(2.28+.38*run) : this.height*(.81+.15*run);
    const levelStride = groundAt ? MathUtils.lerp(dryStride,bankStride,terrain) : bankStride;
    const stride = levelStride * (1 - (child ? .27 : .38) * this.water)
      * (1 - shortening*this.incline);
    // With a floor to walk on, keep the same stance, swing and sole direction
    // all the way across the bank. Depth and slope only alter upcoming steps.
    // Shorten the planned step against the current movement walls. A
    // circle enclosing the shoe also protects the toes while it changes yaw.
    const nearby = footWalls?.filter(b => position.x+this.height > b.minX && position.x-this.height < b.maxX
      && position.z+this.height > b.minZ && position.z-this.height < b.maxZ);
    const fit = nearby?.length && this.shoeRadius > 0 ? (goal: Vec2) =>
      moveCircle(position,{x:goal.x-position.x,z:goal.z-position.z},this.shoeRadius,nearby) : undefined;
    // Reserve the start and end of a terrain step for lifting and landing.
    const liftFraction = groundAt || !child ? .08 : 0;
    const childRun = child && groundAt ? run : 0;
    // Leave room for the adult's hips above the planted foot during a reversal.
    // A running child's bent knees shorten the stance as speed increases.
    let reach = Infinity;
    if (!child) reach = .65*legLength;
    else if (groundAt) {
      const extension = MathUtils.lerp(1/(.64+.08*run),childRun/.8,terrain);
      if (extension > 0) reach = legLength/extension;
    }
    const footprints = this.steps.update(position,yaw,time,dt,stride,Math.max(grade,this.incline),liftFraction,fit,reach);
    const steps = child || groundAt || this.water > .001 || this.incline > .001 ? footprints : undefined;
    // Once the player has placed a foot on the terrain, keep using its last
    // footprint and sole angle even after the final swing comes to rest.
    const planted = steps && (steps.active || (groundAt && steps.hasWalked)) ? steps : undefined;
    if (distance > 1e-5) {
      this.lastMoved = time;
      if (!steps) this.phase = (this.phase + distance / stride * Math.PI * 2) % (Math.PI * 2);
    }
    if (steps) this.phase = steps.phase * 2*Math.PI;
    // A 60 Hz simulation may give a 120 Hz render the same position twice.
    // This brief grace avoids alternating walk/rest without advancing a step.
    const target = time - this.lastMoved < .06 ? Math.min(1, this.speed / .5) : 0;
    this.weight += (target - this.weight) * smoothing;
    const previousHeight = !child && groundAt && this.incline > .001
      ? this.root.position.y-this.rootY + groundAt(previous.x,previous.z) : undefined;
    if (this.weight < 1e-4 && target === 0) this.rest();
    const pace = Math.min(1.2, .8 + this.speed * .08);
    const swing = Math.sin(this.phase);
    for (const side of ["r", "l"] as const) {
      const step = side === "r" ? swing : -swing;
      let armStep = step;
      if (planted) {
        // A free arm swings opposite its actual foot, including during a turn.
        const foot = planted.feet[side === "r" ? 0 : 1]!;
        armStep = MathUtils.clamp((foot.z-this.steps.restZ)/(stride*.25),-1,1);
      } else {
        // +Z is forward. A positive knee rotation folds the trailing shin.
        let thigh = -(.36 - .13 * this.water) * step * this.weight * pace;
        let shin = .58 * (Math.max(0, -step) ** 2 + .35 * this.water * Math.max(0, Math.cos(this.phase + (side === "r" ? 0 : Math.PI)))) * this.weight * pace;
        if (child || this.water > .001 || this.incline > .001) {
          const cycle = (this.phase/(2*Math.PI) + (side === "r" ? 0 : .5)) % 1;
          const planted = this.plantedLeg(cycle,stride,child ? run : 0);
          const mix = child ? 1 : Math.min(1,(this.water+this.incline)*1.35);
          thigh += (planted.thigh*this.weight-thigh)*mix;
          shin += (planted.shin*this.weight-shin)*mix;
          armStep += (planted.swing-armStep)*mix;
        }
        this.rotate(`thigh_${side}`,thigh);
        this.rotate(`shin_${side}`,shin);
        this.rotate(`foot_${side}`,-(thigh+shin));
      }
      const free = !(side === "r" ? holdRight : holdLeft);
      const drift = this.water * (.04 * Math.sin(time*1.55 + (side === "l" ? .7 : 0)));
      this.rotate(`upper_arm_${side}`,free ? .25*armStep*pace*this.weight - .40*this.water + drift : 0);
      this.rotate(`forearm_${side}`,free ? -(.08+.14*Math.max(0,-armStep))*this.weight - .40*this.water - drift : 0);
    }
    if (this.upperBody) {
      const {bone,axis,rest} = this.upperBody;
      const balance = this.water*(.035 + .022*Math.sin(time*1.55) + .025*this.weight*Math.cos(this.phase));
      bone.quaternion.copy(this.delta.setFromAxisAngle(axis,balance)).multiply(rest);
      if (planted && !holdRight && !holdLeft && !wipe) {
        const lead = (planted.feet[0]!.z-planted.feet[1]!.z)/stride;
        const yaw = -.14*MathUtils.clamp(lead,-.5,.5)*this.weight*(1-this.water);
        bone.quaternion.premultiply(this.delta.setFromAxisAngle(this.spineYaw,yaw));
      }
    }
    if (planted) {
      const verticalTravel = Math.max(1.5*legLength*dt,1.15*distance);
      // A long shoe needs clearance at the lip even at a walking pace.
      const bankLift = .045+.035*(child ? run : Math.min(1,this.speed/walkSpeed));
      const lift = MathUtils.lerp(legLength*(.075+.05*run),bankLift,terrain)+.03*this.water;
      this.placeFeet(planted,position,yaw,lift*(1-.55*this.incline),
        groundAt,clothing,childRun,terrain,stride,previousHeight,verticalTravel);
    } else {
      // The sagittal gait lowers the whole rig by the stance ankle's rise.
      this.root.updateWorldMatrix(true, true);
      const lift = Math.min(this.footHeight("r") - this.footY.r, this.footHeight("l") - this.footY.l);
      this.root.position.y = this.rootY - lift;
      if (groundAt) this.slopeSupport(position,groundAt,clothing);
    }
    if (holdRight && depth > 0 && this.hand) {
      // Raise the arm with its cotton hem when the water reaches the hand.
      const palm = this.root.worldToLocal(this.hand.getWorldPosition(new Vector3()));
      const clearance = depth + TOWEL_DEPTH + .025 - (this.root.position.y-this.rootY);
      if (palm.y < clearance) {
        palm.z += .16 * (clearance-palm.y);
        palm.y = clearance;
        this.reachFor(palm);
      }
    }
    this.wipeBody(wipe, clothing);
  }
}
