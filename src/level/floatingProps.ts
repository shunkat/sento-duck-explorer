// Fixed waterline anchors in the bath hall (metres, XZ on the floor plan).
export const FLOATING_PROP_SITES = [
  // Northwest pocket of the main tub, off the swim from the start to the trough.
  { kind: "woodenTop", x: 5.4, z: 6.15, surfaceY: 0.032 },
  // West side of the shallow play pool, clear of the narrow trough and the milk stand.
  { kind: "sailboat", x: 0.78, z: 7.76, surfaceY: 0.034 },
] as const;
