// Small geometry and texture builders. Everything is generated here, so the page downloads no models or images.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = [number, number, number];
export type Plan = [number, number][];
const v = (p: V3) => new THREE.Vector3(...p);

/** Thin round bars between pairs of points, merged into one mesh: rails, ladders and masts. */
export function bars(pairs: [V3, V3][], r = 0.03): THREE.BufferGeometry {
  const up = new THREE.Vector3(0, 1, 0);
  return mergeGeometries(pairs.map(([a, b]) => {
    const p = v(a), q = v(b), dir = q.clone().sub(p), g = new THREE.CylinderGeometry(r, r, dir.length(), 6);
    return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  }));
}

export function rail(points: V3[], h = 1): [V3, V3][] {
  const out: [V3, V3][] = [], lift = ([x, y, z]: V3, k: number): V3 => [x, y + h * k, z];
  points.forEach((a, i) => {
    out.push([a, lift(a, 1)]);
    const b = points[i + 1]; if (!b) return;
    for (const k of [0.4, 0.7, 1]) out.push([lift(a, k), lift(b, k)]);
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.1));
    for (let j = 1; j < n; j++) { const m = a.map((c, k) => c + ((b[k] - c) * j) / n) as V3; out.push([m, lift(m, 1)]); }
  });
  return out;
}

export const scalePlan = (p: Plan, kx: number, kz = kx): Plan => p.map(([x, z]) => [x * kx, z * kz]);
/** A straight-sided block whose top outline may differ from its bottom one. Outlines run anticlockwise seen from below. */
export function block(bottom: Plan, top: Plan, y0: number, y1: number): THREE.BufferGeometry {
  const pos: number[] = [], n = bottom.length;
  const push = (...ps: V3[]) => ps.forEach((p) => pos.push(...p));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a: V3 = [bottom[i][0], y0, bottom[i][1]], b: V3 = [bottom[j][0], y0, bottom[j][1]], c: V3 = [top[j][0], y1, top[j][1]], e: V3 = [top[i][0], y1, top[i][1]];
    push(a, c, b, a, e, c);
    if (i > 0 && i < n - 1) push([top[0][0], y1, top[0][1]], c, e, [bottom[0][0], y0, bottom[0][1]], a, b);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

/** Window panes set just proud of the walls of a block, leaving frames between them. */
export function panes(bottom: Plan, top: Plan, y0: number, y1: number, width: number, skip: (i: number) => boolean = () => false): THREE.BufferGeometry {
  const pos: number[] = [], n = bottom.length;
  for (let i = 0; i < n; i++) {
    if (skip(i)) continue;
    const j = (i + 1) % n, at = (k: number, h: number) => { const m = (a: number, b: number) => a + (b - a) * k; return new THREE.Vector3(m(bottom[i][0], bottom[j][0]), y0, m(bottom[i][1], bottom[j][1])).lerp(new THREE.Vector3(m(top[i][0], top[j][0]), y1, m(top[i][1], top[j][1])), h); };
    const len = Math.hypot(bottom[j][0] - bottom[i][0], bottom[j][1] - bottom[i][1]), count = Math.max(1, Math.round(len / width)), gap = 0.055 / (len / count);
    const out = at(0, 1).sub(at(0, 0)).cross(at(1, 0).sub(at(0, 0))).normalize().multiplyScalar(0.025);
    for (let c = 0; c < count; c++) {
      const [a, b, q, e] = [at((c + gap) / count, 0.06), at((c + 1 - gap) / count, 0.06), at((c + 1 - gap) / count, 0.94), at((c + gap) / count, 0.94)].map((p) => p.add(out).toArray());
      pos.push(...a, ...q, ...b, ...a, ...e, ...q);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

/** Repeatable random numbers, so the scene looks the same on every load. */
export function random(seed: number) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D, r: () => number) => void, seed = 7) {
  const el = document.createElement('canvas'); el.width = w; el.height = h; draw(el.getContext('2d')!, random(seed));
  const t = new THREE.CanvasTexture(el); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function blot(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rgb: string, a: number) {
  c.save(); c.translate(x, y); c.scale(1, ry / rx); const g = c.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(-rx, -rx, rx * 2, rx * 2); c.restore();
}

export const PAINT = { red: '#d3170f', under: '#7c322b', white: '#f1f2f0', black: '#17191b' };

/** Hull paint: red topsides, a white line at the water, dark red below, with light wear. */
export const hullPaint = () => canvas(2048, 1024, (c, r) => {
  const y = (m: number) => 512 - (m / 13) * 1024;
  c.fillStyle = PAINT.red; c.fillRect(0, 0, 2048, 512); c.fillStyle = PAINT.under; c.fillRect(0, y(0.3), 2048, 1024); c.fillStyle = '#eeeae2'; c.fillRect(0, y(0.44), 2048, y(0.3) - y(0.44));
  for (let i = 0; i < 260; i++) blot(c, r() * 2048, 520 + r() * 504, 20 + r() * 120, 8 + r() * 34, r() < 0.5 ? '60,22,18' : '168,92,78', 0.16);
  for (let i = 0; i < 90; i++) { const x = r() * 2048, a = y(0.5), h = 10 + r() * 60; const g = c.createLinearGradient(0, a - h, 0, a); g.addColorStop(0, 'rgba(90,10,5,0)'); g.addColorStop(1, `rgba(90,14,8,${0.1 + r() * 0.16})`); c.fillStyle = g; c.fillRect(x, a - h, 2 + r() * 7, h); }
  c.fillStyle = 'rgba(40,0,0,0.13)'; for (let x = 90; x < 2048; x += 128) c.fillRect(x, 0, 1.5, 1024);
  for (const h of [1.5, 2.9, -20]) c.fillRect(0, y(h), 2048, 1.5);
});

export const concrete = (base: string, wet: number, seed: number, joints = true) => { const t = canvas(1024, 1024, (c, r) => {
  c.fillStyle = base; c.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 420; i++) blot(c, r() * 1024, r() * 1024, 10 + r() * 90, 8 + r() * 60, r() < 0.55 ? '70,58,46' : '226,214,196', 0.09);
  for (let i = 0; i < wet; i++) blot(c, 80 + r() * 860, 80 + r() * 860, 20 + r() * 70, 8 + r() * 20, '58,48,42', 0.38);
  for (let i = 0; i < 5000; i++) { c.fillStyle = r() < 0.5 ? 'rgba(40,34,28,.13)' : 'rgba(255,248,236,.12)'; c.fillRect(r() * 1024, r() * 1024, 2, 2); }
  if (joints) { c.fillStyle = 'rgba(50,40,32,.5)'; for (let k = 0; k < 1024; k += 256) { c.fillRect(0, k, 1024, 2.5); c.fillRect(k, 0, 2.5, 1024); } }
}, seed); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };

/** A clear sky, used as the backdrop and as the light that paint and glass reflect. */
export const sky = () => { const t = canvas(2048, 1024, (c, r) => {
  const g = c.createLinearGradient(0, 0, 0, 1024); g.addColorStop(0, '#3f7fbd'); g.addColorStop(0.3, '#77abd8'); g.addColorStop(0.49, '#d3e2ec'); g.addColorStop(0.56, '#c6d5df'); g.addColorStop(0.68, '#9c9a94'); g.addColorStop(1, '#6d6459');
  c.fillStyle = g; c.fillRect(0, 0, 2048, 1024);
  for (let i = 0; i < 26; i++) { const x = 100 + r() * 1850, y = 210 + r() * 210, s = 40 + r() * 80; for (let k = 0; k < 14; k++) blot(c, x + (r() - 0.5) * s * 4, y + (r() - 0.5) * s * 0.4, s * (0.4 + r() * 0.7), s * (0.1 + r() * 0.16), '255,255,255', 0.24); }
}, 11); t.mapping = THREE.EquirectangularReflectionMapping; return t; };

/** A tiling ripple pattern: slopes in red and green for the water's normals, height in alpha for foam. */
export function ripples(size = 256): THREE.DataTexture {
  const r = random(3), waves = Array.from({ length: 46 }, () => { const a = r() * Math.PI * 2, f = 2 + r() * 20; return { x: Math.round(Math.cos(a) * f), y: Math.round(Math.sin(a) * f), p: r() * 7, s: 1 / (3 + f) }; });
  const data = new Uint8Array(size * size * 4), b = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let h = 0, dx = 0, dy = 0;
    for (const w of waves) { const a = ((w.x * i + w.y * j) / size) * Math.PI * 2 + w.p, c = Math.cos(a) * w.s; h += Math.sin(a) * w.s; dx += c * w.x; dy += c * w.y; }
    data.set([b(128 + dx * 26), b(128 + dy * 26), 255, b(128 + h * 150)], (j * size + i) * 4);
  }
  const t = new THREE.DataTexture(data, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
