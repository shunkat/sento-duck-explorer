// Extra tile runs in the rear aisle, the outdoor veranda and the Duck tunnel.
// Coordinates outside each strip translate rigidly (doors and people keep their width).
const ramp = (n: number) => Math.max(0, Math.min(1, n));
export const hallX = (x: number) => x - 2 * ramp((-1.5 - x) / .9);
export const hallZ = (z: number) => z + 2 * ramp((z - 8.81) / .06) + 2.4 * ramp((z - 11.64) / .19);
