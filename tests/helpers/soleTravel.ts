import type { Vector3 } from "three";

/** Track every sampled sole vertex from the first frame of the same contact. */
export class SoleTravel {
  private side = -1;
  private first: Vector3[] = [];
  private previous: Vector3[] = [];
  frames = 0;
  frameMax = 0;
  stanceMax = 0;

  record(side: number, vertices: Vector3[]): void {
    if (side >= 0 && side === this.side) {
      this.frames++;
      vertices.forEach((p,i) => {
        const a = this.first[i]!, b = this.previous[i]!;
        this.frameMax = Math.max(this.frameMax,Math.hypot(p.x-b.x,p.z-b.z));
        this.stanceMax = Math.max(this.stanceMax,Math.hypot(p.x-a.x,p.z-a.z));
      });
    } else this.first = vertices;
    this.previous = vertices;
    this.side = side;
  }
}
