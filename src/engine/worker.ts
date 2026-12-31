// Runs the parts search off the main thread so the 3D bay never freezes.
import { buildCatalogue, type Tables } from '../data/catalogue';
import { buildPresets } from './select';
import type { Catalogue, Requirements } from './types';

let cat: Catalogue | null = null;
self.onmessage = (e: MessageEvent<{ id: number; tables?: Tables; req: Requirements }>) => {
  const { id, tables, req } = e.data;
  try {
    if (tables) cat = buildCatalogue(tables);
    self.postMessage({ id, result: buildPresets(cat!, req) });
  } catch (err) { self.postMessage({ id, error: String(err) }); }
};
