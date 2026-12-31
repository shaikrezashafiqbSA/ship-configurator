// The hull as one smooth surface. t runs from 0 at the stern to 1 at the bow; y is height above the waterline in metres.
// Length, beam and draft come from hulls.csv. The shape between them is for looks and feeds no calculation.
import * as THREE from 'three';

export interface Dims { length: number; beam: number; draft: number }
export type Bow = 'enclosed' | 'open';
type P = [number, number, number];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t);
const smooth = (t: number) => { const c = clamp(t); return c * c * (3 - 2 * c); };

export const MAIN_DECK = 1.5;
/** Where the low aft deck meets the raised forecastle. */
export const STEP = 0.385;
export const foreDeck = (t: number) => 3.9 + 0.75 * clamp((t - 0.45) / 0.55) ** 2;
/** The hull stops short of full draft: the thrusters reach the rest. */
export const keelDepth = (d: Dims) => d.draft * 0.8;
const keelY = (t: number, d: Dims) => -keelDepth(d) * lerp(0.2, 1, smooth(t / 0.38));
export const deckHalf = (t: number, d: Dims) => (d.beam / 2) * (t < 0.1 ? lerp(0.88, 1, Math.sin((t / 0.1) * (Math.PI / 2))) : t < 0.56 ? 1 : Math.max(0, 1 - ((t - 0.56) / 0.44) ** 2.4) ** 0.62);
const waterHalf = (t: number, d: Dims) => (d.beam / 2) * 0.97 * (t < 0.12 ? lerp(0.84, 1, t / 0.12) : t < 0.48 ? 1 : 1 - clamp((t - 0.48) / 0.52) ** 2.1);
export const sheer = (t: number, bow: Bow) => lerp(MAIN_DECK + 0.95, foreDeck(t), (t - 0.29) / 0.09) + (bow === 'open' ? smooth((t - 0.62) / 0.08) : 0);

const stemX = (y: number, d: Dims) => d.length * (y >= 0 ? 0.5 - 0.085 * Math.max(0, 1 - y / foreDeck(1)) ** 1.25 : 0.415 - 0.07 * (-y / keelDepth(d)) ** 2);
const sternX = (y: number, d: Dims) => d.length * -0.5 + 0.22 * Math.max(0, MAIN_DECK - y);
export const xAt = (t: number, y: number, d: Dims) => sternX(y, d) + (stemX(y, d) - sternX(y, d)) * t;

function half(t: number, y: number, d: Dims): number {
  const w = waterHalf(t, d);
  if (y >= 0) return lerp(w, deckHalf(t, d), (y / foreDeck(t)) ** 1.15);
  const q = clamp(1 - y / keelY(t, d)), n = t > 0.55 ? lerp(3.6, 1.5, (t - 0.55) / 0.45) : lerp(2.4, 3.6, t / 0.4);
  return w * (1 - (1 - q) ** n) ** (1 / n);
}

/** A point on the hull side, moved out by `off`, with the direction it faces. */
export function onHull(t: number, y: number, d: Dims, side = 1, off = 0): { p: THREE.Vector3; n: THREE.Vector3; q: THREE.Quaternion } {
  const at = (a: number, b: number) => new THREE.Vector3(xAt(a, b, d), b, half(a, b, d)), e = 1e-3, t0 = Math.min(t, 1 - 2 * e);
  const n = at(t0 + e, y).sub(at(t0 - e, y)).cross(at(t0, y + e).sub(at(t0, y - e))).normalize(), p = at(t, y).addScaledVector(n, off);
  if (t === 1) p.z = 0;
  p.z *= side; n.z *= side;
  return { p, n, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(n, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))) };
}

/** A smooth run along the hull side. With `both`, it goes round the bow and back down the other side. */
export function sideCurve(d: Dims, from: [number, number], to: [number, number], off: number, side = 1, both = false) {
  const pts: THREE.Vector3[] = [], N = 28, at = (k: number, s: number) => onHull(lerp(from[0], to[0], k), lerp(from[1], to[1], k), d, s, off).p;
  for (let i = 0; i <= N; i++) pts.push(at(Math.sin((i / N) * (Math.PI / 2)), side));
  if (both) for (let i = N - 1; i >= 0; i--) pts.push(at(Math.sin((i / N) * (Math.PI / 2)), -side));
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
}

function grid(cols: number, rows: number, at: (i: number, j: number) => P, uv?: (i: number, j: number) => [number, number], flip = false): THREE.BufferGeometry {
  const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let i = 0; i <= cols; i++) for (let j = 0; j <= rows; j++) { pos.push(...at(i, j)); uvs.push(...(uv ? uv(i, j) : [i / cols, j / rows])); }
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; idx.push(...(flip ? [a, b + 1, b, a, a + 1, b + 1] : [a, b, b + 1, a, b + 1, a + 1])); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Stations bunch up towards the bow, where the plan turns sharply. */
const N = 72, LOW = 16, HIGH = 14;
const station = (i: number, from = 0) => { const k = i / N; return from + (1 - from) * (k < 0.5 ? k * 1.2 : 0.6 + 0.4 * Math.sin((k - 0.5) * Math.PI)); };
/** Paint texture height: the lower half is below the waterline, the upper half is the next 6.5 m. */
export const paintV = (y: number, d: Dims) => (y < 0 ? 0.5 * (1 + y / keelDepth(d)) : 0.5 + y / 13);

export function hullGeometry(d: Dims, bow: Bow) {
  const y = (t: number, j: number) => (j < LOW ? keelY(t, d) * (1 - (j / LOW) ** 2) : sheer(t, bow) * ((j - LOW) / HIGH)), rows = LOW + HIGH;
  const at = (t: number, j: number, s: number): P => { const h = y(t, j); return [xAt(t, h, d), h, half(t, h, d) * s]; };
  const sides = [1, -1].map((s) => grid(N, rows, (i, j) => at(station(i), j, s), (i, j) => [station(i), paintV(y(station(i), j), d)], s < 0));
  const transom = grid(1, rows, (i, j) => at(0, j, i ? 1 : -1), (i, j) => [i * 0.3, paintV(y(0, j), d)]);
  const deck = (from: number, to: number, h: (t: number) => number) => grid(40, 1, (i, j) => { const t = from + (to - from) * Math.sin((i / 40) * (Math.PI / 2)), e = h(t); return [xAt(t, e, d), e, half(t, e, d) * (j ? -0.985 : 0.985)]; }, (i, j) => [i / 3, j * 4]);
  const z = half(STEP, 3, d) * 0.985, bx = xAt(STEP, 3, d);
  const step = grid(1, 1, (i, j) => [bx, j ? foreDeck(STEP) : MAIN_DECK, i ? z : -z]);
  return { sides, transom, main: deck(0.004, STEP, () => MAIN_DECK), fore: deck(STEP, 1, (t) => foreDeck(t) - 0.02), step };
}

const COVER = 0.56;
/** Height of the enclosed forecastle top above the forecastle deck, on the centreline. */
export const coverTop = (t: number) => foreDeck(t) + lerp(2.15, 0.85, (t - COVER) / (1 - COVER));
export function coverGeometry(d: Dims) {
  const W = 36, at = (t: number, j: number): P => { const w = Math.sin((j / W - 0.5) * Math.PI), e = foreDeck(t); return [xAt(t, e, d), e + (coverTop(t) - e) * (1 - Math.abs(w) ** 5) ** 0.8, -w * half(t, e, d)]; };
  return { top: grid(N, W, (i, j) => at(station(i, COVER), j)), back: grid(1, W, (i, j) => (i ? at(COVER, j) : [at(COVER, j)[0], foreDeck(COVER), at(COVER, j)[2]])) };
}
