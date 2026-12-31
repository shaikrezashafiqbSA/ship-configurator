export type SlotId = 'hull' | 'propulsion' | 'thrusters' | 'battery' | 'switchboard' | 'charging' | 'generator' | 'winch' | 'firefighting' | 'deckgear' | 'wheelhouse' | 'control';

export interface Slot { id: SlotId; name: string; qty: number; required: boolean }
export interface Purchase { po: string; partId: string; supplierId: string; price: number; date: string; leadWeeks: number }
export interface Supplier { id: string; name: string; categories: string[]; email: string; quality: number; typicalLead: number; active: boolean }
export interface Stock { qty: number; location: string; readyWeeks: number }

/** A catalogue part joined with its hull data, purchase history and availability. Prices and masses are per unit. */
export interface Part {
  id: string; slot: SlotId; name: string; qty: number;
  powerKw: number; capacityKwh: number; voltage: number; dod: number; eff: number; bpPerKw: number; brakeT: number;
  mass: number; features: string[]; quality: number; warranty: number; co2: number; cataloguePrice: number;
  hull?: { length: number; beam: number; draft: number; displacement: number; maxKw: number; admiraltyC: number; maxBatteryT: number };
  cost: { low: number; median: number; high: number; fromCatalogue: boolean; purchases: number };
  lead: number;
  source: 'stock' | 'supplier' | 'none';
  stock?: Stock;
  suppliers: Supplier[];
  supplierQuality: number;
}

export interface Catalogue {
  slots: Slot[]; parts: Part[]; byId: Map<string, Part>; bySlot: Record<SlotId, Part[]>;
  suppliers: Supplier[]; purchases: Purchase[];
  denied: Map<string, { rule: string; reason: string }>;
  counts: Record<string, number>;
}

export type Design = Partial<Record<SlotId, string>>;

export type WeightKey = 'cost' | 'lead' | 'performance' | 'quality' | 'emissions';
export type Weights = Record<WeightKey, number>;

export type EquipmentId = 'aft_winch' | 'bow_staple' | 'fenders' | 'fifi1' | 'view_360' | 'generator' | 'render_recovery' | 'tow_hook' | 'position_keeping';

export interface Field<T> {
  value: T | null;
  /** The sentence in the client document this came from. */
  source: string | null;
  level: 'hard' | 'target';
  /** Filled when the document gives readings that disagree or cannot be trusted; the PM picks one. */
  candidates?: { value: T; source: string }[];
  note?: string;
  edited?: boolean;
}

export interface Requirements {
  title: string;
  vesselType: Field<string>;
  propulsion: Field<string>;
  bollardPull: Field<number>;
  speed: Field<number>;
  endurance: Field<number>;
  loadPct: Field<number>;
  chargeTime: Field<number>;
  lengthMin: Field<number>;
  lengthMax: Field<number>;
  crew: Field<number>;
  winchBrake: Field<number>;
  budget: Field<number>;
  deliveryBy: Field<string>;
  equipment: Field<EquipmentId[]>;
  weights: Field<Weights>;
  /** Client statements that look like requirements but that no field covers. Shown to the PM, never dropped. */
  unchecked: string[];
}

export interface Totals {
  costLow: number; cost: number; costHigh: number; lead: number; bollardPull: number; speed: number; endurance: number; charge: number;
  quality: number; warranty: number; co2: number; installedKw: number; displacement: number; usableKwh: number; loadKw: number;
}

export interface Check {
  id: string; label: string; ok: boolean; level: 'hard' | 'target';
  value: string; required: string; reason?: string;
  /** Relative size of the miss, 0 when met. */
  miss: number;
}
export interface TestResult { id: string; label: string; value: string; required: string; pass: boolean | null; formula: string; inputs: string }

export interface Evaluation { totals: Totals; checks: Check[]; tests: TestResult[]; feasible: boolean; missing: SlotId[] }

export type PresetName = 'Budget' | 'Balanced' | 'Performance';
export interface Preset { name: PresetName; design: Design; score: number; evaluation: Evaluation }
export interface Relaxation { label: string; message: string }
export interface BuildResult { presets: Preset[]; relaxations: Relaxation[]; searched: number; ms: number }
