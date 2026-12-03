import { Vector3 } from "three";

/** A plane separating the two full sets of vertices separates their edges and
 * every triangle interior too. A corner-only or nearest-vertex test cannot
 * certify this. Return a signed lower bound for the gap, in world metres. */
export function separatingGap(head: Vector3[], cloth: Vector3[], axes: Vector3[]): number {
  let best = -Infinity;
  const p = new Vector3(), direction = new Vector3(), difference = new Vector3();
  const support = (axis: Vector3) => {
    let front = head[0]!, back = cloth[0]!;
    let hi = -Infinity, lo = Infinity;
    for (const v of head) { const d = axis.dot(v); if (d > hi) { hi = d; front = v; } }
    for (const v of cloth) { const d = axis.dot(v); if (d < lo) { lo = d; back = v; } }
    difference.subVectors(back,front);
    best = Math.max(best,lo-hi);
  };
  for (const axis of axes) {
    if (axis.lengthSq() === 0) continue;
    support(direction.copy(axis).normalize());
    if (best >= 0) return best;
  }
  // Find a separating direction for a hem passing diagonally around the head.
  // Each direction is checked against *all* vertices, including the far edges.
  p.subVectors(cloth[0]!,head[0]!);
  for (let i=0;i<100 && p.lengthSq()>1e-15;i++) {
    support(direction.copy(p).normalize());
    if (best >= 0) break;
    difference.sub(p);
    const t = -p.dot(difference)/difference.lengthSq();
    if (!(t>0)) break;
    p.addScaledVector(difference,Math.min(1,t));
  }
  return best;
}
