import type { Vec2 } from "../core/types";

interface Footprint extends Vec2 { yaw: number }
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (t: number) => t*t*(3-2*t);

/** Pitch about the shoe's X axis (+Z forward). The first half-cycle is
 * stance: heel contact, flat support, then roll off the toes. */
export function shoePitch(cycle: number, longShoe = false): number {
  // A longer shoe carries its heel farther around the planted toe. Let it
  // reach full pitch a third of the way into swing as the sole lifts.
  const toePeak = longShoe ? 2 / 3 : .54;
  if (cycle < .12) return -.15 * (1-ease(cycle/.12));
  if (cycle < .30) return 0;
  if (cycle < toePeak) return .28 * ease((cycle-.30)/(toePeak-.30));
  if (cycle < .85) return .28 - .43 * ease((cycle-toePeak)/(.85-toePeak));
  return -.15;
}

/** Alternate a planted foot and a swinging foot in world space. The body can
 * turn or reverse independently. Only a lifting foot can change its footprint. */
export class Footsteps {
  private feet: Footprint[] = [];
  private previous?: Footprint;
  private swing = 1;
  private progress = 0;
  private first = true;
  private lastTravel = -Infinity;

  constructor(private readonly halfWidth: number, readonly restZ: number, private readonly surfaceStride = false) {}

  private swingTravel(progress: number, liftFraction: number, incline: number): number {
    const t = Math.max(0,Math.min(1,(progress-liftFraction)/(1-2*liftFraction)));
    const flat = ease(t);
    // A climbing shoe rises as it advances. Spread that rise over the swing.
    return flat + (t-flat)*incline;
  }

  reset(): void { this.previous = undefined; }

  update(at: Vec2, yaw: number, time: number, dt: number, stride: number, grade = 0, liftFraction = 0,
    fitFootprint?: (goal: Vec2) => Vec2, supportReach = Infinity) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const previous = this.previous;
    this.previous = { x: at.x, z: at.z, yaw };
    const dx = at.x - (previous?.x ?? at.x), dz = at.z - (previous?.z ?? at.z);
    const home = (side: number, lead = 0) => {
      const x = (side === 0 ? -1 : 1)*this.halfWidth;
      const goal = { x: at.x + c*x + s*this.restZ + dx*lead, z: at.z - s*x + c*this.restZ + dz*lead };
      return { ...(fitFootprint ? fitFootprint(goal) : goal), yaw };
    };
    const distance = Math.hypot(dx,dz);
    const strideGrade = this.surfaceStride ? grade : 0;
    const incline = Math.min(1,strideGrade);
    const turn = Math.abs(angle(yaw - (previous?.yaw ?? yaw)));
    if (!previous || dt < 0 || dt > .25 || distance > Math.max(.2,dt*6.5)) {
      this.feet = [home(0),home(1)];
      this.first = true;
      this.progress = 0;
      this.swing = 1;
      this.lastTravel = -Infinity;
    } else {
      if (distance > 1e-6) this.lastTravel = time;
      const moving = time-this.lastTravel < .06;
      const arc = turn*(this.halfWidth+.09);
      // Give the first uphill footfall time to lift before travelling.
      const length = stride*(this.first ? .25*(1+incline) : .5);
      const atHome = (p: Footprint,i: number) => {
        const h = home(i);
        return Math.hypot(p.x-h.x,p.z-h.z) < .0001 && Math.abs(angle(p.yaw-yaw)) < .001;
      };
      // Finish the last two footfalls at the stationary hips, then stand still.
      const settling = !moving && (!this.feet.every(atHome) || this.progress > 0);
      // Ease into the last landing when the body stops midway through a
      // swing. Switching straight to full settling speed kicks the shoe back.
      const settleSpeed = settling ? 4*Math.min(1,(time-this.lastTravel-.06)*12) : 0;
      let advance = (distance+arc)/length + dt*settleSpeed;
      if (distance > 0 && Number.isFinite(supportReach)) {
        // Finish the incoming step before the hips outrun the planted leg.
        // Intersect the line of travel with the planted ankle's reach circle.
        const side = 1-this.swing, support = this.feet[side]!;
        const offset = (side === 0 ? -1 : 1)*this.halfWidth;
        const hx = at.x-dx+c*offset-support.x, hz = at.z-dz-s*offset-support.z;
        const along = (hx*dx+hz*dz)/distance, across = (hx*dz-hz*dx)/distance;
        const room = Math.sqrt(Math.max(0,supportReach**2-across**2))-along;
        advance = Math.max(advance,(1-this.progress)*distance/Math.max(distance,room));
      }
      let remaining = advance;
      while (remaining > 1e-9) {
        const part = Math.min(remaining, 1-this.progress);
        const next = Math.min(1,this.progress+part);
        const foot = this.feet[this.swing]!;
        // Anticipate the rest of this swing and half the coming stance. At a
        // tight turn the next step is shorter. The planted foot stays put.
        const lead = moving && distance>0 ? ((1-next)*length + stride*.25)/(distance+arc) : 0;
        const goal = home(this.swing,lead);
        const swingIncline = this.first ? 0 : incline;
        const previousTravel = this.swingTravel(this.progress,liftFraction,swingIncline);
        const blend = (this.swingTravel(next,liftFraction,swingIncline)-previousTravel)/Math.max(1e-12,1-previousTravel);
        // A late reversal changes the landing, but cannot teleport the raised foot.
        const heading = angle(goal.yaw-foot.yaw);
        const travel = Math.hypot(goal.x-foot.x,goal.z-foot.z);
        const longSole = liftFraction > 0;
        let budget = 2.8*dt + 3.5*(distance+arc);
        if (longSole) {
          // Reserve time for lift and landing. The horizontal component of
          // a stride along a sloping tile is shorter than its surface length.
          const slopeTravel = (2.8*dt + 3*Math.max(distance,arc)) / (1+grade);
          const horizontalTravel = 2*distance/((1-2*liftFraction)*Math.hypot(1,strideGrade));
          budget = Math.max(slopeTravel,horizontalTravel);
        }
        const share = part/advance;
        const cap = budget*share;
        // A late stop can leave the new landing beyond this swing. Land
        // within reach and let the next step bring that foot under the hips.
        const returningHome = longSole && settling && turn < 1e-6;
        const k = travel > 0 ? Math.min(blend,cap/travel) : blend;
        foot.x += (goal.x-foot.x)*k;
        foot.z += (goal.z-foot.z)*k;
        const turnLimit = longSole ? (returningHome ? 16 : 10)*dt*share : Math.PI;
        foot.yaw += Math.max(-turnLimit,Math.min(turnLimit,heading*blend));
        this.progress = next;
        remaining -= part;
        if (next >= 1-1e-9) {
          this.swing = 1-this.swing;
          this.progress = 0;
          this.first = !moving;
          if (!moving && this.feet.every(atHome)) remaining = 0;
        }
      }
    }
    // The rig uses local coordinates. Keep the yaw of a grounded sole as
    // well as its center, so the toe and heel do not rotate across the tile.
    const feet = this.feet.map(p => ({
      x: c*(p.x-at.x)-s*(p.z-at.z), z: s*(p.x-at.x)+c*(p.z-at.z), yaw: angle(p.yaw-yaw),
    }));
    const phase = (this.swing === 0 ? .5 : 0) + this.progress*.5;
    const arcHeight = Math.sin(Math.PI*this.progress)**2;
    // Lift a long shoe earlier over a tiled incline so its toe clears the
    // non-slip bands before travelling. Flat ground keeps its usual footfall.
    const lift = liftFraction ? 1-(1-arcHeight)**(3+3*Math.min(1,grade)) : arcHeight;
    return { feet, phase, swing: this.swing, lift, hasWalked: this.lastTravel !== -Infinity,
      active: !this.first || this.progress > 0 || time-this.lastTravel < .06 };
  }
}
