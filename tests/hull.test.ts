import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { coverGeometry, hullGeometry, onHull } from '../src/bay/hull';
import { buildCatalogue, SAMPLE } from '../src/data/catalogue';

const hulls = buildCatalogue(SAMPLE).bySlot.hull.map((p) => [p.name, p.hull!] as const);
describe('ship drawing', () => {
  it.each(hulls)('%s is drawn at its catalogue length and beam', (_, d) => {
    for (const bow of ['enclosed', 'open'] as const) {
      const g = hullGeometry(d, bow), box = new THREE.Box3();
      for (const part of [...g.sides, g.transom, g.main, g.fore, g.step, ...Object.values(coverGeometry(d))]) { expect([...part.getAttribute('position').array, ...part.getAttribute('normal').array].every(Number.isFinite)).toBe(true); part.computeBoundingBox(); box.union(part.boundingBox!); }
      const size = box.getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(d.length, 1); expect(size.z).toBeCloseTo(d.beam, 1); expect(-box.min.y).toBeLessThanOrEqual(d.draft);
    }
    for (const side of [1, -1]) expect(Math.sign(onHull(0.5, 2, d, side).n.z)).toBe(side);
  });
});
