// Over-the-shoulder camera math (pure). See .kiro/specs/shoulder-view.
// Yaw 0 looks toward −Z: forward = (sin y, −cos y), right = (cos y, sin y).
import type { Object3D } from "three";
import type { CharacterId, CheckpointId, CoreState, Vec2 } from "../core/types";
import { CHARACTER_RADIUS, DOOR_WIDTH, type Decor, type Level } from "../level/layout";
import { SAUNA_ROOM, SAUNA_CEILING_Y, SAUNA_NPC_ANCHORS } from "../level/sauna";
import { BATH_VISITORS, seatedFronts, VISITOR_BODIES } from "../level/visitors";
import { bathFooting, plungeAccess } from "../sim/bathing";
import { wallsFor } from "../sim/movement";
import { closestPoint, distance, type AABB } from "../sim/geometry";
import type { Pose } from "./camera";
import { BODY_HEIGHT, type Vec3, type View } from "./deriveView";

export interface CameraProfile {
  /** Distance behind the shoulder point (m). */
  dist: number;
  /** Eye height above the floor (m). */
  eye: number;
  /** Shoulder offset to the right (m). */
  side: number;
  /** Height of the look-at point (m). */
  look: number;
}

export const CAMERA_PROFILE: Record<CharacterId, CameraProfile> = {
  duck: { dist: 1.1, eye: 0.42, side: 0.22, look: 0.22 },
  child: { dist: 2.3, eye: 1.5, side: 0.42, look: 0.6 },
  adult: { dist: 2.6, eye: 2.0, side: 0.5, look: 0.9 },
};

/** Visual heights shared with the scene (m). */
export const WALL_HEIGHT = 2.6;
export const CEILING_Y = 2.7;
export const HOLE_LID_Y = 0.55;
/** Free space the camera keeps from any obstacle (m). */
export const CAMERA_MARGIN = 0.12;
const SLIDE_MARGIN = CAMERA_MARGIN + .002; // Keep a slid lens outside the final hard clip.
/** How far ahead of the shoulder the camera looks (m). */
const LOOK_AHEAD = 4;
/** Orbit rates. */
export const ORBIT_KEY_RATE = 2.2; // rad/s while J / L is held
export const ORBIT_DRAG_RATE = 0.005; // rad per CSS px of drag (horizontal and vertical)
/** Vertical look bounds (rad): the eye never moves with the pitch, only the look-at point. */
export const PITCH_MIN = -0.45;
export const PITCH_MAX = 0.6;
export const clampPitch = (p: number): number => Math.min(PITCH_MAX, Math.max(PITCH_MIN, Number.isFinite(p) ? p : 0));

export const forwardOf = (yaw: number): Vec2 => ({ x: Math.sin(yaw), z: -Math.cos(yaw) });
export const rightOf = (yaw: number): Vec2 => ({ x: Math.cos(yaw), z: Math.sin(yaw) });

function smoothstep(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

/** The basin contribution fades on dry tile. A near wall can still shorten the camera there,
 * and just past the reception doorway (frameBathEye eases that out). */
export function bathFramingWeight(level: Level, focus: Vec2): number | undefined {
  const main = level.zones.find(zone => zone.id === "bathwater")!.box;
  const cold = plungeAccess(level).basin;
  const gap = Math.min(distance(focus, closestPoint(main, focus)), distance(focus, closestPoint(cold, focus)));
  if (gap >= .8 && !level.zones.some(zone => (zone.id === "bath" || zone.id === "changing" || zone.id === "reception")
    && inBox(zone.box, focus))) {
    return undefined;
  }
  const blend = Math.max(0, 1 - gap / .8);
  return smoothstep(blend);
}

/** Yaw whose forward points along `d` (d must be non-zero). */
export const yawFromDirection = (d: Vec2): number => Math.atan2(d.x, -d.z);

/**
 * Rotate a screen-style move input (x = right, z = down, so W is z −1) into a
 * world move for the camera's yaw. Length is preserved.
 */
export function cameraRelativeMove(move: Vec2, yaw: number): Vec2 {
  if (move.x === 0 && move.z === 0) return move;
  const f = forwardOf(yaw);
  const r = rightOf(yaw);
  return { x: r.x * move.x - f.x * move.z, z: r.z * move.x - f.z * move.z };
}

/** three.js rotation.y that turns a model's +Z front toward `yaw`. */
export const modelRotationY = (yaw: number): number => Math.PI - yaw;

/**
 * Put `obj` (a child of the scene root) exactly on `socket`: world position
 * AND rotation, so an attached hat turns with the model's head (shoulder-view
 * Req 6.5). Scale is left as is.
 */
export function placeAtSocket(obj: Object3D, socket: Object3D): void {
  socket.updateWorldMatrix(true, false);
  socket.getWorldPosition(obj.position);
  socket.getWorldQuaternion(obj.quaternion);
}

/** Character groups sit at body center, while their GLB root is at the feet. */
export function placeCharacterAtSocket(obj: Object3D, socket: Object3D, centerToBottom: number): void {
  placeAtSocket(obj, socket);
  obj.translateY(centerToBottom);
}


/**
 * Walk from `from` toward `to` and stop before the first box (grown by
 * `margin`). Boxes that already contain `from` are ignored, so a start point
 * close to a wall never collapses the camera.
 */
export function clipSegment(from: Vec2, to: Vec2, boxes: readonly AABB[], margin = CAMERA_MARGIN): Vec2 {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  let tHit = 1;
  for (const b of boxes) tHit = Math.min(tHit, boxEntry(from, dx, dz, b, margin));
  const t = Math.max(0, tHit - (tHit < 1 ? 1e-3 : 0));
  return { x: from.x + dx * t, z: from.z + dz * t };
}

/** First fraction inside the padded box, or 1 for a clear segment. */
function boxEntry(from: Vec2, dx: number, dz: number, b: AABB, margin: number): number {
  const minX = b.minX - margin, maxX = b.maxX + margin;
  const minZ = b.minZ - margin, maxZ = b.maxZ + margin;
  if (Math.max(from.x, from.x + dx) <= minX || Math.min(from.x, from.x + dx) >= maxX
    || Math.max(from.z, from.z + dz) <= minZ || Math.min(from.z, from.z + dz) >= maxZ) return 1;
  if (from.x > minX && from.x < maxX && from.z > minZ && from.z < maxZ) return 1;
  let start = 0, end = 1;
  for (const [p, d, lo, hi] of [[from.x, dx, minX, maxX], [from.z, dz, minZ, maxZ]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p <= lo || p >= hi) return 1;
    } else {
      const near = (lo - p) / d, far = (hi - p) / d;
      start = Math.max(start, Math.min(near, far));
      end = Math.min(end, Math.max(near, far));
      if (start >= end) return 1;
    }
  }
  return start;
}

export interface Obstacles {
  /** Full-height blockers (walls, seated rows, a locked door, tall fixtures). */
  boxes: readonly AABB[];
  /** Low fixtures (stools, rims, hedge, pond edge, rocks): they block only an eye below their top. */
  low: readonly { box: AABB; top: number }[];
  /** The NarrowHole corridor; inside it the eye stays under the lid. */
  hole: AABB;
  /** Clear opening below the header between the bath and the changing room. */
  bathDoor?: AABB;
  /** The changing room's opening to the reception, below the same header. */
  receptionDoor?: AABB;
  receptionCurtain?: Decor;
  receptionSideJambs?: readonly AABB[];
  /** Local raised rooms; other rooms keep the original ceiling. */
  ceilings?: readonly { box: AABB; y: number }[];
}

export const obstaclesFor = (level: Level, doors: CoreState["doors"]): Obstacles => {
  const lowFixtures = level.fixtures.filter((f) => f.height <
    (inBox(SAUNA_ROOM, { x: (f.box.minX + f.box.maxX) / 2, z: (f.box.minZ + f.box.maxZ) / 2 }) ? SAUNA_CEILING_Y : WALL_HEIGHT) - .4);
  const rims = plungeAccess(level).rims;
  const feet = seatedFronts(level.npcs);
  const lowSet = new Set<AABB>([...lowFixtures.map(f => f.box), ...rims, ...feet, ...VISITOR_BODIES, ...level.npcs]);
  const boxes = wallsFor(level, doors).filter(b => !lowSet.has(b));
  const sideDoors = level.doors.filter(d => d.id === "reception_genkan" || d.id === "reception_common");
  return {
    boxes,
    low: [...lowFixtures.flatMap(f => (f.kind === "plunge" ? rims : [f.box]).map(box => ({ box, top: f.height }))),
      ...feet.map(box => ({box, top: .88 + bathFooting(level, { x: box.minX, z: box.minZ }).ground})),
      ...level.npcs.map((box, i) => ({ box, top: (SAUNA_NPC_ANCHORS[i]?.standing ? 1.7 : 1.25) + bathFooting(level, { x: box.minX, z: box.minZ }).ground })),
      ...VISITOR_BODIES.map((box,i) => ({ box, top: 1.65 + bathFooting(level,BATH_VISITORS[i]!.pos).ground }))],
    hole: level.narrowHole.box,
    bathDoor: level.doors.find(door => door.id === "bath_changing")?.box,
    receptionDoor: level.doors.find(door => door.id === "changing_reception")?.box,
    receptionCurtain: level.decor.find(d => d.kind === "norenMen"),
    receptionSideJambs: boxes.filter(wall => sideDoors.some(d => endsAt(wall, d.box))),
    ceilings: [{ box: SAUNA_ROOM, y: SAUNA_CEILING_Y }],
  };
};

/** Boxes that block a camera eye at height `eyeY`. */
export const blockingAt = (obs: Obstacles, eyeY: number): readonly AABB[] => [
  ...obs.boxes,
  ...obs.low.filter((l) => l.top > eyeY - CAMERA_MARGIN).map((l) => l.box),
];

const inBox = (b: AABB, p: Vec2) => p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ;

/** Slide the lens along the near face. The feet and lens stay on the same side of the solid.
 * With `retract`, move it back along the boom to the same plane instead, without swinging sideways. */
function slidePastBox(eye: Vec3, base: Vec2, ground: number, box: AABB, top: number, clearance: number, retract = false): void {
  const pad = SLIDE_MARGIN;
  const x0 = box.minX - pad, x1 = box.maxX + pad;
  const z0 = box.minZ - pad, z1 = box.maxZ + pad;
  const nx = base.x - Math.max(x0, Math.min(x1, base.x));
  const nz = base.z - Math.max(z0, Math.min(z1, base.z));
  const normalSq = nx * nx + nz * nz;
  if (normalSq === 0 || ground >= top + pad) return;
  // Above a low fixture the sightline may pass over it. Only protect the
  // part of the feet-to-lens segment at or below its top.
  const below = Math.min(1, (top + pad - ground) / Math.max(.001, eye.y - ground));
  const dx = (eye.x - base.x) * below, dz = (eye.z - base.z) * below;
  const penetration = -(normalSq + nx * dx + nz * dz);
  if (penetration <= 0) return;

  // The segment and rectangle can separate on X, Z or the segment normal.
  // Their largest gap lets the push fade continuously past a finite corner.
  const cx = (x0 + x1) / 2 - base.x, cz = (z0 + z1) / 2 - base.z;
  const hx = (x1 - x0) / 2, hz = (z1 - z0) / 2;
  const ax = Math.abs(dx), az = Math.abs(dz);
  const gap = Math.max(0, Math.abs(cx - dx / 2) - hx - ax / 2, Math.abs(cz - dz / 2) - hz - az / 2,
    (Math.abs(dx * cz - dz * cx) - ax * hz - az * hx) / (ax + az));
  const amount = Math.max(0, 1 - gap / clearance);
  if (retract) {
    const back = penetration * smoothstep(amount) / (penetration + normalSq);
    eye.x -= (eye.x - base.x) * back;
    eye.z -= (eye.z - base.z) * back;
    return;
  }
  const push = penetration * smoothstep(amount) / (below * normalSq);
  eye.x += nx * push;
  eye.z += nz * push;
}

/** A partition box that ends at a side of the opening `door`. */
function endsAt(wall: AABB, door: AABB): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  return door.maxX - door.minX >= door.maxZ - door.minZ
    ? wall.minZ <= door.minZ && wall.maxZ >= door.maxZ && (near(wall.maxX, door.minX) || near(wall.minX, door.maxX))
    : wall.minX <= door.minX && wall.maxX >= door.maxX && (near(wall.maxZ, door.minZ) || near(wall.minZ, door.maxZ));
}

function clearBathEye(base: Vec2, eye: Vec3, ground: number, obs: Obstacles, clearance: number): Vec3 {
  // A lens looking along the reception partition passes the end of a jamb:
  // within the lens margin the push would swap a short boom in the opening for
  // the full boom along the wall, and sliding off the corner swings it sideways.
  // Retract along the boom over the opening width instead. A boom across the
  // opening keeps the lens margin.
  const door = obs.receptionDoor;
  let jamb = clearance;
  if (door) {
    const wide = door.maxX - door.minX >= door.maxZ - door.minZ;
    const dx = eye.x - base.x, dz = eye.z - base.z, length = Math.hypot(dx, dz);
    const along = length > 0 ? Math.abs(wide ? dx : dz) / length : 0;
    const span = Math.max(door.maxX - door.minX, door.maxZ - door.minZ);
    jamb = clearance + Math.max(0, span - clearance) * along * along;
  }
  for (const wall of obs.boxes) {
    const atJamb = !!door && endsAt(wall, door);
    const sideJamb = obs.receptionSideJambs?.includes(wall) === true;
    slidePastBox(eye, base, ground, wall, Infinity, sideJamb ? DOOR_WIDTH : atJamb ? jamb : clearance, atJamb || sideJamb);
  }
  for (const { box, top } of obs.low) slidePastBox(eye, base, ground, box, top, clearance);
  return safeEye(base, eye, obs);
}

/** Keep the boom between the jambs while any part of it still crosses the
 * doorway. Once the entire segment clears the partition, its span grows again. */
function fitDoorway(base: Vec2, eye: Vec3, door: AABB | undefined, through: number, radius: number): Vec3 {
  if (!door) return eye;
  const along = Math.max(0, door.minZ - Math.max(base.z, eye.z), Math.min(base.z, eye.z) - door.maxZ);
  const across = Math.max(0, door.minX + CAMERA_MARGIN - base.x, base.x - door.maxX + CAMERA_MARGIN);
  // A lens looking along the passage shares the player's clear walking lane.
  // Letting the shoulder graze the locker beyond a jamb makes the whole boom swing.
  const margin = SLIDE_MARGIN + (Math.max(radius, SLIDE_MARGIN) - SLIDE_MARGIN) * through;
  const spread = (across + Math.max(0, along - CAMERA_MARGIN)) * (1 - through);
  const west = Math.min(base.x, door.minX + margin) - spread;
  const east = Math.max(base.x, door.maxX - margin) + spread;
  eye.x = Math.max(west, Math.min(east, eye.x));
  return eye;
}

/** Camera pose behind and right of the character at `focus`, clipped by obstacles. */
export function shoulderPose(id: CharacterId, focus: Vec3, yaw: number, obs: Obstacles, pitch = 0,
  p = CAMERA_PROFILE[id]): Pose {
  const f = forwardOf(yaw);
  const r = rightOf(yaw);
  const base = { x: focus.x, z: focus.z };
  const footHeight = focus.y - BODY_HEIGHT[id] / 2;
  const blocks = blockingAt(obs, p.eye + footHeight);
  const shoulder = clipSegment(base, { x: base.x + r.x * p.side, z: base.z + r.z * p.side }, blocks);
  const desired = { x: shoulder.x - f.x * p.dist, y: p.eye + footHeight, z: shoulder.z - f.z * p.dist };
  // A boom grazing the lobby or entrance jamb regains its length gradually.
  for (const wall of obs.receptionSideJambs ?? []) slidePastBox(desired, base, footHeight, wall, Infinity, DOOR_WIDTH, true);
  const back = clipSegment(shoulder, desired, blocks);
  const eye = safeEye(base, { x: back.x, y: p.eye + footHeight, z: back.z }, obs);
  // The level view never looks above the eye; pitch then tilts the look-at point
  // only. The eye (already wall/ceiling/hole safe) is not moved by pitch.
  const lookY = Math.min(p.look + footHeight, eye.y);
  return {
    eye,
    target: { x: shoulder.x + f.x * LOOK_AHEAD, y: lookY + Math.tan(clampPitch(pitch)) * LOOK_AHEAD, z: shoulder.z + f.z * LOOK_AHEAD },
  };
}

/** On the dry side of the bath, keep framing the feet as a wall shortens the boom. */
export function frameBathEye(pose: Pose, focus: Vec3, id: CharacterId, yaw: number, obs: Obstacles,
  profile: CameraProfile, basinWeight: number, aspect: number): number {
  const f = forwardOf(yaw), r = rightOf(yaw);
  const ground = focus.y - BODY_HEIGHT[id] / 2;
  const radius = CHARACTER_RADIUS[id];
  // A fixture can shorten the ordinary boom away from the doorway too (the
  // lockers). Only a free boom eases back into the ordinary room camera.
  const ordinaryRear = (focus.x - pose.eye.x) * f.x + (focus.z - pose.eye.z) * f.z;
  const shortened = smoothstep(Math.max(0, 1 - ordinaryRear / profile.dist) / .32);
  // In a basin the sightline also needs room for the submerged feet. On
  // open, dry tile only the lens margin should affect the free shoulder view.
  const clearance = CAMERA_MARGIN + basinWeight * radius;
  // As the player walks through the opening, retract the boom before a
  // jamb can switch its contact from one side of the partition to the other.
  const door = obs.bathDoor;
  let roomWeight = 1;
  let throughDoor = 0;
  if (door) {
    const width = door.maxX - door.minX;
    const gap = distance(focus, closestPoint(door, focus));
    throughDoor = smoothstep(1 - Math.max(0, gap - width / 2) / profile.dist) * Math.abs(f.z);
    // Inside the changing room, once the boom can no longer reach this
    // doorway, ease back into the ordinary camera over one opening width.
    if (focus.z < door.minZ) roomWeight = smoothstep((profile.dist + width - gap) / width);
    // The same walls shorten the boom on both sides of the reception doorway.
    // Keep this framing through the opening, then ease back within one opening
    // width, short of the lobby and genkan doors.
    const exit = obs.receptionDoor;
    const past = exit && focus.z < exit.minZ ? distance(focus, closestPoint(exit, focus)) / (exit.maxX - exit.minX) : 0;
    // The clipped room boom swaps between a jamb and the far wall while its
    // shoulder line can still meet a jamb (shoulder offset plus lens margin).
    // Hold the framing there, whether the boom looks shortened or not.
    const hold = exit ? Math.min(.9, (profile.side + CAMERA_MARGIN) / (exit.maxX - exit.minX)) : 0;
    const lane = exit ? smoothstep(Math.min(focus.x - exit.minX, exit.maxX - focus.x) / radius) : 0;
    roomWeight += (1 - roomWeight) * (past ? Math.max(shortened * lane, smoothstep((1 - past) / (1 - hold))) : shortened);
    if (roomWeight === 0) return 0;
  }
  // With the shoulder between the jambs the body can hide its next step.
  // Raise the lens over the footprint and keep the rear reach within its
  // height above the floor, including on the longer touch boom.
  // The ordinary boom may already have passed above the curtain. Refit the
  // new boom from its nominal height before applying its own headroom.
  const cloth = obs.receptionCurtain;
  const nearCloth = cloth ? smoothstep((profile.dist - distance(focus, closestPoint(cloth.box, focus))) /
    (cloth.box.maxX - cloth.box.minX)) : 0;
  const nominal = pose.eye.y + (ground + profile.eye - pose.eye.y) * nearCloth;
  const eyeY = nominal + Math.min(radius, CEILING_Y - .15 - nominal) * throughDoor;
  const doorwayReach = Math.min(profile.dist, Math.max(radius, eyeY - ground));
  const reach = profile.dist + (doorwayReach - profile.dist) * throughDoor;
  const usual = { x: focus.x + r.x * profile.side - f.x * reach, y: eyeY,
    z: focus.z + r.z * profile.side - f.z * reach };
  const entry = fitDoorway(focus, { ...usual }, door, throughDoor, radius);
  const doorReach = Math.max(0, Math.min(1, ((focus.x - entry.x) * f.x + (focus.z - entry.z) * f.z) / reach));
  const clear = clearBathEye(focus, entry, ground, obs, clearance);
  const rear = (focus.x - clear.x) * f.x + (focus.z - clear.z) * f.z;
  const loss = Math.max(0, Math.min(1, 1 - rear / reach));
  const compression = smoothstep(loss / .32);
  // Keep a side view when there is little room behind the body. A narrow
  // canvas has less room for shoulder separation at the same vertical FOV.
  const shoulderRoom = CAMERA_PROFILE[id].side * Math.min(3, 2 * aspect);
  // A retracted boom in the opening needs a proportionally smaller shoulder
  // offset too, particularly while the lens passes below the header.
  const relief = (profile.side + (shoulderRoom - profile.side) * loss) * doorReach - profile.side;
  usual.x += r.x * relief;
  usual.z += r.z * relief;
  usual.y = Math.min(CEILING_Y - .15, usual.y + profile.eye * .5 * loss);
  fitDoorway(focus, usual, door, throughDoor, radius);
  const ordinary = pose.eye;
  pose.eye = loss > 0 ? clearBathEye(focus, { ...usual }, ground, obs, clearance) : clear;
  // Sliding along a wall can create a much larger sideways offset than the
  // selected shoulder. In a narrow view bring the lens back towards the boom.
  if (aspect < 1 && loss > 0) {
    const back = (focus.x - usual.x) * f.x + (focus.z - usual.z) * f.z;
    // Centring the already-fitted shoulder can put the lens across a jamb again.
    // Fit the centred boom to the same opening before clipping its length.
    const centered = fitDoorway(focus, { x: focus.x - f.x * back, z: focus.z - f.z * back, y: usual.y },
      door, throughDoor, radius);
    const axial = safeEye(focus, centered, obs);
    // Directly above the body its head would cover its shoes. Keep the
    // side view when the lens cannot fit behind the character's footprint.
    const space = distance(focus, axial) - CHARACTER_RADIUS[id];
    const center = Math.min(1, 2 * (1 - aspect)) * compression * smoothstep(space / CAMERA_MARGIN);
    pose.eye = clearBathEye(focus, { x: pose.eye.x + (axial.x - pose.eye.x) * center,
      y: pose.eye.y + (axial.y - pose.eye.y) * center,
      z: pose.eye.z + (axial.z - pose.eye.z) * center }, ground, obs, clearance);
  }
  if (roomWeight < 1) {
    pose.eye = safeEye(focus, { x: ordinary.x + (pose.eye.x - ordinary.x) * roomWeight,
      y: ordinary.y + (pose.eye.y - ordinary.y) * roomWeight, z: ordinary.z + (pose.eye.z - ordinary.z) * roomWeight }, obs);
  }
  return Math.max(basinWeight, compression, throughDoor) * roomWeight;
}

/** Look along the partition with the lens on its reception side. The nearest
 * walking tiles are then seen beneath the fabric, in either travel direction. */
export function frameReceptionEye(pose: Pose, focus: Vec3, id: CharacterId, yaw: number, obs: Obstacles): void {
  const door = obs.receptionDoor, curtain = obs.receptionCurtain;
  if (id === "duck" || !door || !curtain) return;
  const width = door.maxX - door.minX, forwardX = Math.sin(yaw);
  const room = Math.min(focus.x - door.minX, door.maxX - focus.x);
  const gap = distance(focus, closestPoint(curtain.box, focus));
  const weight = smoothstep(room / CHARACTER_RADIUS[id]) * smoothstep(2 - gap / width) * forwardX ** 2;
  if (weight < 1e-10) return;

  const centerZ = (curtain.box.minZ + curtain.box.maxZ) / 2;
  const crossing = smoothstep((centerZ + width / 2 - focus.z) / (width - 2 * CAMERA_MARGIN));
  const setback = crossing * (width / 2 + CHARACTER_RADIUS[id]);
  const z = Math.min(focus.z, curtain.box.minZ - CAMERA_MARGIN - setback);
  // While the boom crosses the partition, its line must fit between the jambs.
  // Similar triangles bound the rear reach. Blend into the full reach without
  // a jump in speed as the whole boom clears the far face.
  const edge = door.minZ - SLIDE_MARGIN;
  const toEdge = Math.max(0, focus.z - edge);
  const sidestep = Math.max(0, (forwardX > 0 ? focus.x - door.minX : door.maxX - focus.x) - SLIDE_MARGIN);
  const span = Math.max(.001, sidestep * (focus.z - z - toEdge));
  const extra = width - sidestep;
  const rear = sidestep + extra * span / (span + extra * toEdge);
  const height = Math.min(CEILING_Y - .15, Math.max(curtain.y0 + curtain.height + CAMERA_MARGIN, focus.y + BODY_HEIGHT[id]));
  const { eye } = pose;
  pose.eye = safeEye(focus, {
    x: eye.x + (focus.x - forwardX * rear - eye.x) * weight,
    y: eye.y + (height - eye.y) * weight,
    z: eye.z + (z - eye.z) * weight,
  }, obs);
  pose.floorFraming = weight;
}

/** Compose from the final eye, including touch recovery. Bound the optical tilt
 * by the head and the floor while retaining the manual yaw and drag direction. */
export function frameBathTarget(pose: Pose, focus: Vec3, id: CharacterId, yaw: number, pitch: number, weight: number, aspect: number): void {
  const { eye, target } = pose;
  const dx = target.x - eye.x, dz = target.z - eye.z;
  const reach = Math.hypot(dx, dz) || LOOK_AHEAD;
  const forward = forwardOf(yaw);
  const rear = Math.max(0, (focus.x - eye.x) * forward.x + (focus.z - eye.z) * forward.z);
  const height = BODY_HEIGHT[id], footY = focus.y - height / 2;
  const halfFov = (pose.fov ?? 55) * Math.PI / 360;
  const headAngle = Math.atan2(footY + height - eye.y, rear);
  // The tile on the lens side of the feet must fit as well as the body center.
  const footAngle = Math.atan2(footY - eye.y, rear - CHARACTER_RADIUS[id]);
  const floorFraming = pose.floorFraming ?? 0;
  // Beside the curtain, the head sits nearer the lens than the shoes. On a
  // narrow display aim higher while leaving enough field below for the floor.
  const verticalCenter = (headAngle + footAngle) / 2;
  const higher = Math.min(headAngle, footAngle + halfFov * .8);
  const mid = verticalCenter + (higher - verticalCenter) * floorFraming * Math.min(1, Math.max(0, 2 * (1 - aspect)));
  // Reserve a fifth of the field for the near tiles and the moving silhouette.
  // Retain some drag travel even when a tight wall fills the nominal envelope.
  const travel = Math.max(.04, halfFov * .8 - (headAngle - footAngle) / 2);
  const down = Math.max(-Math.PI / 2 + .02, mid - travel);
  const up = mid + travel;
  const t = (clampPitch(pitch) - PITCH_MIN) / (PITCH_MAX - PITCH_MIN);
  const bounded = down + (up - down) * t;
  const original = Math.atan2(target.y - eye.y, reach);
  const angle = original + (bounded - original) * weight;
  const x = dx + (forward.x * reach - dx) * weight;
  const z = dz + (forward.z * reach - dz) * weight;
  pose.target = { x: eye.x + x, y: eye.y + Math.hypot(x, z) * Math.tan(angle), z: eye.z + z };

  // A shoulder offset projects farther sideways at the head than at the feet.
  // Fit both in the actual horizontal field without steering the player's yaw.
  const right = rightOf(yaw);
  const lateral = (focus.x - eye.x) * right.x + (focus.z - eye.z) * right.z;
  const depth = (y: number) => Math.max(.05, rear * Math.cos(angle) + (y - eye.y) * Math.sin(angle));
  const head = depth(footY + height), foot = depth(footY), radius = CHARACTER_RADIUS[id];
  const left = Math.min((lateral - radius) / head, (lateral - radius) / foot);
  const rightEdge = Math.max((lateral + radius) / head, (lateral + radius) / foot);
  const center = (left + rightEdge) / 2;
  const room = Math.max(0, Math.tan(halfFov) * aspect * .95 - (rightEdge - left) / 2);
  pose.horizontalShift = (center - Math.max(-room, Math.min(room, center))) * weight;
  if (floorFraming > 0) {
    const floorCenter = lateral / foot;
    // Leave a short step of floor (32 cm) visible on either side of the feet.
    const spare = Math.max(0, Math.tan(halfFov) * aspect - .32 / foot);
    pose.walkingField = [floorCenter - spare, floorCenter + spare];
    const fit = Math.max(floorCenter - spare, Math.min(floorCenter + spare, pose.horizontalShift));
    pose.horizontalShift += (fit - pose.horizontalShift) * floorFraming;
  }
  if (aspect < 1) pose.outfitFit = weight * Math.min(1, 2 * (1 - aspect));
}

/**
 * Make an eye position safe for the character standing at `base`: a clear
 * line from the character to the eye (so no wall in between), below the
 * ceiling, and under the NarrowHole lid when inside it. Used for every pose
 * the camera returns, including blended ones.
 */
export function safeEye(base: Vec2, eye: Vec3, obs: Obstacles): Vec3 {
  // Clip with the blockers for the height the eye will finally have: low
  // fixtures (e.g. the hole's sides) block an eye that the lid pushes down.
  const ceilingAt = (p: Vec2) => obs.ceilings?.find(c => inBox(c.box, p))?.y ?? CEILING_Y;
  let y = Math.min(eye.y, ceilingAt(base) - 0.15);
  if (inBox(obs.hole, base)) y = Math.min(y, HOLE_LID_Y - 0.1);
  let e2 = clipSegment(base, { x: eye.x, z: eye.z }, blockingAt(obs, y));
  // A lens over a neighbouring low roof cannot use the tall room's ceiling.
  if (y > ceilingAt(e2) - .15) {
    y = ceilingAt(e2) - .15;
    e2 = clipSegment(base, e2, blockingAt(obs, y));
  }
  const underHeader = 2.25 - CAMERA_MARGIN; // Underside of the rendered cedar header, with lens clearance.
  for (const door of [obs.bathDoor, obs.receptionDoor]) {
    if (!door || y <= underHeader) continue;
    const gap = distance(e2, closestPoint(door, e2));
    const width = door === obs.receptionDoor ? CAMERA_MARGIN / 2 : door.maxX - door.minX;
    const headroom = underHeader + (ceilingAt(e2) - .15 - underHeader) * smoothstep((gap - CAMERA_MARGIN) / width);
    if (y > headroom) {
      y = headroom;
      e2 = clipSegment(base, e2, blockingAt(obs, y));
    }
  }
  const curtain = obs.receptionCurtain;
  if (curtain) {
    const gap = distance(e2, closestPoint(curtain.box, e2));
    const width = curtain.box.maxX - curtain.box.minX;
    const approach = smoothstep(1 - Math.max(0, gap - CAMERA_MARGIN) / width);
    const top = curtain.y0 + curtain.height;
    const passY = (curtain.y0 + top) / 2 < eye.y ? Math.max(y, top + CAMERA_MARGIN) : Math.min(y, curtain.y0 - CAMERA_MARGIN);
    const adjusted = y + (passY - y) * approach;
    if (adjusted < y) e2 = clipSegment(base, e2, blockingAt(obs, adjusted));
    y = adjusted;
  }
  if (inBox(obs.hole, e2) && y > HOLE_LID_Y - 0.1) {
    y = HOLE_LID_Y - 0.1;
    e2 = clipSegment(base, { x: eye.x, z: eye.z }, blockingAt(obs, y));
  }
  return { x: e2.x, y, z: e2.z };
}

/**
 * View-only facing of the one player, from its movement between frames. The
 * yaw is shared by every stage, so a growth keeps the facing (2026-11-21).
 */
export class FacingTracker {
  private yawNow = 0;
  private last: Vec2 | null = null;
  private lastStage: CharacterId | null = null;
  private movedNow = false;

  update(view: View): void {
    const c = view.characters[view.active];
    const prev = this.last;
    const grew = this.lastStage !== null && this.lastStage !== view.active;
    this.last = { x: c.pos.x, z: c.pos.z };
    this.lastStage = view.active;
    this.movedNow = false;
    // A growth tick keeps the facing, even when the player was moved to its safe spot (review L-1).
    if (!prev || grew) return;
    const d = { x: c.pos.x - prev.x, z: c.pos.z - prev.z };
    const len = Math.hypot(d.x, d.z);
    // A growth that moved the player to a safe spot is not read as movement (len ≥ 0.5).
    if (len > 1e-4 && len < 0.5) {
      this.yawNow = yawFromDirection(d);
      this.movedNow = true;
    }
  }

  /** The player's facing; the same for every stage id. */
  yaw(_id?: CharacterId): number {
    return this.yawNow;
  }

  /** After a checkpoint load or a new game: face `yaw`; the position jump is not read as movement. */
  lookAlong(yaw: number): void {
    this.yawNow = yaw;
    this.last = null;
    this.lastStage = null;
    this.movedNow = false;
  }

  /** True if the player moved in the last update. */
  moving(_id?: CharacterId): boolean {
    return this.movedNow;
  }
}

/**
 * View yaw after a checkpoint load, per checkpoint (view only). Start looks
 * west along the tub toward the trough (−X); after each growth the view looks
 * north (yaw 0), toward the child passage and then the gate.
 */
export const CHECKPOINT_VIEW_YAW: Record<CheckpointId, number> = {
  start: -Math.PI / 2,
  duckMilkFound: Math.PI / 2,
  childGrown: 0,
  escortJoined: Math.PI / 2,
  childMilkFound: Math.PI / 2, // face the reversible upper gallery toward its stair
  adultGrown: 0,
  shoeKeyFound: -Math.PI / 2,
  shoesWorn: Math.PI / 2,
};

/**
 * Opacity for a non-active character this far (m, horizontal) from the
 * camera eye: a body right next to the lens fades so it does not fill the
 * view (review D-1).
 */
export function nearCameraOpacity(dist: number): number {
  const near = 0.6;
  const far = 1.3;
  if (dist <= near) return 0.15;
  if (dist >= far) return 1;
  return 0.15 + ((dist - near) / (far - near)) * 0.85;
}

/** Opacity of a body that stands between the camera and the controlled character (review N-6). */
export const OCCLUDER_OPACITY = 0.3;

/**
 * Opacity for a non-active character at `other` (radius `r`): faded when it
 * is next to the lens, or when it stands on the line from the eye to the
 * controlled character at `active` and would hide it.
 */
export function bodyOpacity(eye: Vec2, active: Vec2, other: Vec2, r: number): number {
  const near = nearCameraOpacity(Math.hypot(other.x - eye.x, other.z - eye.z));
  const dx = active.x - eye.x;
  const dz = active.z - eye.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-9) return near;
  const t = ((other.x - eye.x) * dx + (other.z - eye.z) * dz) / len2;
  if (t <= 0 || t >= 1) return near;
  const px = eye.x + dx * t - other.x;
  const pz = eye.z + dz * t - other.z;
  const blocks = Math.hypot(px, pz) < r + 0.15;
  return blocks ? Math.min(near, OCCLUDER_OPACITY) : near;
}

/** Signed smallest angle from `a` to `b`, in (−π, π]. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}
