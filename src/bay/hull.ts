import * as THREE from 'three';

export interface Dims { length: number; beam: number; draft: number }
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

/** Half-breadth at deck level; t runs from 0 at the stern to 1 at the bow. */
export const halfBeam = (t: number, d: Dims) => (d.beam / 2) * (t < 0.12 ? lerp(0.8, 1, t / 0.12) : t < 0.6 ? 1 : Math.max(0.05, (1 - ((t - 0.6) / 0.4) ** 2.6) ** 0.55));
/** Deck height above the waterline, rising towards the bow. */
export const deckY = (t: number) => 1.5 + 1.5 * Math.max(0, (t - 0.35) / 0.65) ** 2;
/** The keel rises aft to leave room for the thrusters, and at the bow. */
const keelY = (t: number, d: Dims) => -d.draft * 0.72 * (t < 0.34 ? lerp(0.3, 1, t / 0.34) : t > 0.82 ? lerp(1, 0.42, (t - 0.82) / 0.18) : 1);

const N = 30;
/** Lofts a strip between two section curves, on both sides of the ship. */
function loft(d: Dims, rows: ((t: number) => [number, number])[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const pt = (i: number, r: number, side: number) => { const t = i / N, [z, y] = rows[r](t); return [(t - 0.5) * d.length, y, z * side]; };
  for (const side of [1, -1]) for (let i = 0; i < N; i++) for (let r = 0; r < rows.length - 1; r++) {
    const a = pt(i, r, side), b = pt(i + 1, r, side), c = pt(i + 1, r + 1, side), e = pt(i, r + 1, side);
    pos.push(...(side > 0 ? [a, b, c, a, c, e] : [a, c, b, a, e, c]).flat());
  }
  // Close the transom and the stem.
  for (const [i, flip] of [[0, false], [N, true]] as [number, boolean][]) for (let r = 0; r < rows.length - 1; r++) {
    const a = pt(i, r, 1), b = pt(i, r, -1), c = pt(i, r + 1, -1), e = pt(i, r + 1, 1);
    pos.push(...(flip ? [a, b, c, a, c, e] : [a, c, b, a, e, c]).flat());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export function hullGeometry(d: Dims) {
  const b = (t: number) => halfBeam(t, d), k = (t: number) => keelY(t, d);
  return {
    bottom: loft(d, [(t) => [0, k(t)], (t) => [b(t) * 0.62, k(t) * 0.93], (t) => [b(t) * 0.92, k(t) * 0.5], (t) => [b(t) * 0.97, 0.1]]),
    boot: loft(d, [(t) => [b(t) * 0.972, 0.1], (t) => [b(t) * 0.98, 0.38]]),
    side: loft(d, [(t) => [b(t) * 0.978, 0.38], (t) => [b(t), deckY(t)]]),
    bulwark: loft(d, [(t) => [b(t), deckY(t)], (t) => [b(t) * 0.99, deckY(t) + (t < 0.05 ? 0.25 : 0.85)]]),
    deck: loft(d, [(t) => [0, deckY(t) + 0.02], (t) => [b(t) * 0.99, deckY(t) + 0.02]]),
  };
}

/** A line along the deck edge, for fenders. */
export function edgeCurve(d: Dims, from: number, to: number, drop: number, both: boolean) {
  const pts: THREE.Vector3[] = [];
  const at = (t: number, s: number) => new THREE.Vector3((t - 0.5) * d.length, deckY(t) - drop, (halfBeam(t, d) + 0.15) * s);
  for (let i = 0; i <= 24; i++) pts.push(at(lerp(from, to, i / 24), 1));
  if (both) for (let i = 24; i >= 0; i--) pts.push(at(lerp(from, to, i / 24), -1));
  return new THREE.CatmullRomCurve3(pts);
}
