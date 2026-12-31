import { Html, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import type { Catalogue, Design, Part, SlotId } from '../engine/types';
import { money } from '../engine/evaluate';
import { coverGeometry, coverTop, deckHalf, foreDeck, hullGeometry, keelDepth, MAIN_DECK, onHull, sheer, sideCurve, STEP, xAt, type Bow, type Dims } from './hull';
import { bars, block, hullPaint, PAINT, panes, rail, scalePlan, type Plan, type V3 } from './make';
import { Dock, floatY, Sea, Sky, still, waveAt } from './Setting';

const BUILD_ORDER: SlotId[] = ['hull', 'thrusters', 'propulsion', 'battery', 'switchboard', 'charging', 'generator', 'deckgear', 'winch', 'wheelhouse', 'firefighting', 'control'];
const BELOW_DECK = new Set<SlotId>(['propulsion', 'battery', 'switchboard']);
const EXPLODE: Record<SlotId, V3> = {
  hull: [0, 0, 0], thrusters: [-5, -0.3, 0], propulsion: [-3, 8, 0], battery: [0, 8.5, 0], switchboard: [6.5, 8.5, 0], charging: [0, 3, 6], generator: [7, 7.5, 5],
  deckgear: [3, 0.5, 0], winch: [-6, 5, 0], firefighting: [0, 12, 0], wheelhouse: [0, 9.5, 0], control: [0, 13, 0],
};

const Hot = createContext(false);
interface MatProps { c?: string; map?: THREE.Texture; o?: number; rough?: number; metal?: number; flat?: boolean; side?: THREE.Side }
function Mat({ c = '#ffffff', map, o = 1, rough = 0.6, metal = 0.05, flat = false, side = THREE.FrontSide }: MatProps) {
  const hot = useContext(Hot);
  return <meshStandardMaterial key={o < 1 ? 'clear' : 'solid'} color={c} map={map ?? null} roughness={rough} metalness={metal} flatShading={flat} side={side} transparent={o < 1} opacity={o} depthWrite={o === 1} emissive="#f0a030" emissiveIntensity={hot ? 0.45 : 0} />;
}
const Shape = ({ g, p, r, shadow = true, ...m }: { g: THREE.BufferGeometry; p?: V3; r?: V3; shadow?: boolean } & MatProps) => <mesh geometry={g} position={p} rotation={r} castShadow={shadow && (m.o ?? 1) === 1} receiveShadow><Mat {...m} /></mesh>;
const Box = ({ p, s, r, ...m }: { p: V3; s: V3; r?: V3 } & MatProps) => <mesh position={p} rotation={r} castShadow receiveShadow><boxGeometry args={s} /><Mat {...m} /></mesh>;
const Cyl = ({ p, r1, r2 = r1, h, r, n = 24, open, ...m }: { p: V3; r1: number; r2?: number; h: number; r?: V3; n?: number; open?: boolean } & MatProps) => <mesh position={p} rotation={r} castShadow receiveShadow><cylinderGeometry args={[r1, r2, h, n, 1, open]} /><Mat {...m} side={open ? THREE.DoubleSide : THREE.FrontSide} /></mesh>;
const Ball = ({ p, r, s, ...m }: { p: V3; r: number; s?: V3 } & MatProps) => <mesh position={p} scale={s} castShadow receiveShadow><sphereGeometry args={[r, 28, 20]} /><Mat {...m} /></mesh>;
const WHITE = PAINT.white, GLASS = { c: '#0c1a22', rough: 0.06, metal: 0.35 }, STEEL = '#c9ced1', DARK = '#2b3236';

interface SlotProps { part: Part; explode: boolean; stagger: () => number; hovered: boolean; selected: boolean; onHover: (s: SlotId | null) => void; onSelect: (s: SlotId) => void; children: ReactNode; tip: V3 }
/** One hardpoint: drops its part into place, moves it out in the exploded view, and handles hover and click. */
function Hardpoint({ part, explode, stagger, hovered, selected, onHover, onSelect, children, tip }: SlotProps) {
  const ref = useRef<THREE.Group>(null);
  const [delay] = useState(stagger);
  const age = useRef(still ? 99 : 0), spread = useRef(explode ? 1 : 0);
  useFrame((_, dt) => {
    const g = ref.current; if (!g) return;
    age.current += Math.min(dt, 0.05);
    const t = Math.min(1, Math.max(0, (age.current - delay) / 0.55)), ease = 1 - (1 - t) ** 3;
    spread.current = still ? Number(explode) : THREE.MathUtils.damp(spread.current, explode ? 1 : 0, 6, dt);
    const e = EXPLODE[part.slot];
    g.visible = t > 0;
    g.position.set(e[0] * spread.current, e[1] * spread.current + (1 - ease) * (part.slot === 'thrusters' ? -4 : 9), e[2] * spread.current);
  });
  const stop = (f: () => void) => (e: ThreeEvent<PointerEvent | MouseEvent>) => { e.stopPropagation(); f(); };
  return (
    <group ref={ref} visible={false} onPointerOver={stop(() => onHover(part.slot))} onPointerOut={() => onHover(null)} onClick={(e) => { if (e.delta < 5) stop(() => onSelect(part.slot))(e); }}>
      <Hot.Provider value={part.slot !== 'hull' && (hovered || selected)}>{children}</Hot.Provider>
      {hovered && <Html position={tip} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}><div className="tip"><b>{part.name}</b><span>{money(part.cost.median * part.qty)} · {part.lead} wk · {part.source === 'stock' ? 'in yard' : 'to order'}</span></div></Html>}
    </group>
  );
}

/** Where the upperworks sit. Shared, so funnel, exhausts, monitors and mast line up in either bridge style. */
function upperworks(d: Dims, bridge: Bridge, berths: Part | undefined) {
  const L = d.length, B = d.beam, f = berths?.features ?? [];
  const len = L * 0.29 + (f.includes('crew_6') ? 1.1 : f.includes('crew_2') ? -0.8 : 0), x0 = xAt(0.665, 4, d) - len, base = foreDeck(0.5) - 0.05, y1 = base + 2.55, tower = bridge === 'tower';
  const wx = x0 + len - (tower ? 2.5 : 2.35), y2 = y1 + (tower ? 1.25 : 0.12), sill = y2 + 0.95, head = sill + (tower ? 1.35 : 1.15), roof = head + 0.24;
  const funnels: V3[] = tower ? [[x0 + 0.85, y1, 0]] : [[x0 + 0.75, y1, B * 0.25], [x0 + 0.75, y1, -B * 0.25]];
  return { len, x0, base, y1, wx, y2, sill, head, roof, funnels, funnelH: tower ? 3.7 : 3, w: B * 0.36, tower };
}

/** Hull, forecastle, anchor and portholes. */
function Hull({ d, bow, o }: { d: Dims; bow: Bow; o: number }) {
  const paint = useMemo(hullPaint, []), L = d.length, K = keelDepth(d);
  useEffect(() => () => paint.dispose(), [paint]);
  const g = useMemo(() => hullGeometry(d, bow), [d, bow]), cover = useMemo(() => coverGeometry(d), [d]);
  const cap = useMemo(() => [1, -1].map((s) => {
    const to = bow === 'open' ? 1 : 0.42, pts = Array.from({ length: 70 }, (_, i) => { const t = Math.sin((i / 69) * (Math.PI / 2)) * to; return onHull(t, sheer(t, bow) - 0.02, d, s).p; });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 140, 0.075, 8);
  }), [d, bow]);
  const rails = useMemo(() => {
    const run = (from: number, to: number, s: number) => rail(Array.from({ length: 5 }, (_, i): V3 => { const t = from + ((to - from) * i) / 4; return [xAt(t, foreDeck(t), d), foreDeck(t), s * (deckHalf(t, d) - 0.15)]; }));
    return bars([1, -1].flatMap((s) => run(STEP + 0.01, bow === 'open' ? 0.63 : 0.555, s)));
  }, [d, bow]);
  const skeg = useMemo(() => { const a = -0.36 * L, b = -0.06 * L; return [block([[b, -0.22], [b, 0.22], [a, 0.1], [a, -0.1]], [[b, -0.3], [b, 0.3], [a, 0.2], [a, -0.2]], -K, -K * 0.45)]; }, [L, K]);
  const bulb = { y: -K * 0.56, r: K * 0.36 };
  return <>
    {g.sides.map((s, i) => <Shape key={i} g={s} map={paint} o={o} rough={0.36} side={THREE.DoubleSide} />)}
    <Shape g={g.transom} map={paint} o={o} rough={0.36} side={THREE.DoubleSide} />
    <Shape g={g.main} c="#7b6f66" o={o} rough={0.95} side={THREE.DoubleSide} /><Shape g={g.fore} c="#6f7672" o={o} rough={0.95} side={THREE.DoubleSide} />
    <Shape g={g.step} c={WHITE} o={o} side={THREE.DoubleSide} /><Shape g={skeg[0]} c={PAINT.under} o={o} flat />
    {cap.map((c, i) => <Shape key={i} g={c} c={PAINT.red} o={o} />)}
    <Shape g={rails} c={WHITE} o={o} />
    {/* Bulbous bow: ends level with the deck edge above it, so it adds nothing to the overall length. */}
    {bow === 'enclosed' && <Ball p={[L * 0.345, bulb.y, 0]} r={1} s={[L * 0.15, bulb.r, bulb.r * 0.92]} c={PAINT.under} o={o} rough={0.4} />}
    {bow === 'enclosed' ? <><Shape g={cover.top} c={WHITE} o={o} rough={0.35} side={THREE.DoubleSide} /><Shape g={cover.back} c={WHITE} o={o} side={THREE.DoubleSide} /></>
      : <group position={[xAt(0.8, 4, d), foreDeck(0.8), 0]}><Box p={[0, 0.2, 0]} s={[1.2, 0.4, 2.6]} c="#2f7d58" o={o} />{[-0.7, 0.7].map((z) => <Cyl key={z} p={[0, 0.75, z]} r1={0.42} h={0.55} r={[Math.PI / 2, 0, 0]} c="#2f7d58" o={o} />)}<Cyl p={[0, 0.75, 0]} r1={0.12} h={2.5} r={[Math.PI / 2, 0, 0]} c={STEEL} o={o} /></group>}
    {[1, -1].map((s) => { const a = onHull(0.885, 2.55, d, s, 0.02); return <group key={s} position={a.p} quaternion={a.q}>
      <Box p={[0, 0, -0.1]} s={[1.25, 1.25, 0.3]} c="#120f0e" o={o} />{[[0, 0.62, 1.45, 0.14], [0, -0.62, 1.45, 0.14], [0.65, 0, 0.14, 1.3], [-0.65, 0, 0.14, 1.3]].map(([x, y, w, h], i) => <Box key={i} p={[x, y, 0.02]} s={[w, h, 0.22]} c="#8f1a12" o={o} />)}
      <Box p={[0, 0.1, 0.1]} s={[0.13, 0.8, 0.13]} c="#5d4a40" o={o} /><Box p={[0.2, -0.24, 0.1]} s={[0.5, 0.15, 0.15]} r={[0, 0, 0.6]} c="#5d4a40" o={o} /><Box p={[-0.2, -0.24, 0.1]} s={[0.5, 0.15, 0.15]} r={[0, 0, -0.6]} c="#5d4a40" o={o} />
    </group>; })}
    {[0.45, 0.53, 0.61, 0.69, 0.77].flatMap((t) => [1, -1].map((s) => { const a = onHull(t, 2.5, d, s, 0.01); return <group key={`${t}${s}`} position={a.p} quaternion={a.q}><Cyl p={[0, 0, 0]} r1={0.3} h={0.09} r={[Math.PI / 2, 0, 0]} c="#a3130c" o={o} /><Cyl p={[0, 0, 0.02]} r1={0.22} h={0.1} r={[Math.PI / 2, 0, 0]} {...GLASS} o={o} /></group>; }))}
  </>;
}

/** Bow fender plus either rubber strakes with diagonals, or tyres, as the fitted part describes. */
function Fenders({ d, part, bow }: { d: Dims; part: Part; bow: Bow }) {
  const tyres = part.name.startsWith('Tyre'), foam = part.name.startsWith('Foam');
  const g = useMemo(() => {
    const tube = (c: THREE.Curve<THREE.Vector3>, r: number, n = 90) => new THREE.TubeGeometry(c, n, r, 10), drop = 0.32, y = (t: number) => foreDeck(t) - drop;
    const nose = sideCurve(d, [0.72, y(0.72)], [1, y(1)], 0.1, 1, true), ribs: [V3, V3][] = [];
    for (let i = 1; i < 90; i++) { const p = nose.getPointAt(i / 90), k = nose.getTangentAt(i / 90), out = new THREE.Vector3(-k.z, 0, k.x).multiplyScalar(0.3); const q = p.clone().add(out); ribs.push([[q.x, q.y - 0.27, q.z], [q.x, q.y + 0.27, q.z]]); }
    const strakes = [1, -1].flatMap((s) => [
      tube(sideCurve(d, [0.02, 1.35], [0.74, 1.35], 0.08, s), 0.15), tube(sideCurve(d, [0.4, 3.45], [0.72, 3.45], 0.08, s), 0.15),
      ...[0.3, 0.38, 0.46, 0.54, 0.62].map((t) => tube(sideCurve(d, [t, 1.35], [t + 0.085, Math.min(3.45, sheer(t + 0.085, bow) - 0.1)], 0.08, s), 0.12, 24)),
    ]);
    return { nose: tube(nose, 0.34, 160), ribs: bars(ribs, 0.075), strakes };
  }, [d, bow]);
  const c = foam ? '#33383b' : PAINT.black;
  return <>
    <Shape g={g.nose} c={c} rough={0.9} /><Shape g={g.ribs} c={c} rough={0.9} shadow={false} />
    {g.strakes.filter((_, i) => !tyres || i % 7 < 2).map((s, i) => <Shape key={i} g={s} c={c} rough={0.9} />)}
    {tyres && [0.12, 0.24, 0.36, 0.48, 0.6, 0.72].flatMap((t) => [1, -1].map((s) => { const a = onHull(t, 1.15, d, s, 0.32); return <mesh key={`${t}${s}`} position={a.p} quaternion={a.q} castShadow><torusGeometry args={[0.5, 0.2, 12, 24]} /><Mat c={c} rough={0.95} /></mesh>; }))}
  </>;
}

const ring = (a: number, w: number, cut: number, side: number): Plan => [[a, -side], [a, side], [a - cut, w], [-a, w], [-a, -w], [a - cut, -w]];
function House({ d, part, u }: { d: Dims; part: Part; u: ReturnType<typeof upperworks> }) {
  const all = part.features.includes('view_360'), white = part.name.includes('aluminium') ? '#d5dbde' : WHITE;
  const g = useMemo(() => {
    const { len, w, y1, y2, sill, head, roof, base, tower } = u, hx = len / 2;
    const lower: Plan = [[hx, -w * 0.72], [hx, w * 0.72], [hx - 0.9, w], [-hx, w], [-hx, -w], [hx - 0.9, -w]];
    const deck: Plan = scalePlan(lower, 1.03, 1.1);
    const plan = tower ? ring(2.15, d.beam * 0.225, 1.25, 1.15) : ring(2.1, d.beam * 0.33, 1.5, d.beam * 0.17), lean = tower ? 1.13 : 1.07, out = scalePlan(plan, lean);
    const blind = (i: number) => !all && i === 3;
    const edge = (p: Plan, y: number, k = 0.96): V3[] => [...p, p[0]].map(([x, z]) => [x * k, y, z * k]);
    const steps: [V3, V3][] = [], z = w + 0.35, sx = -hx + 0.5, n = 9;
    for (const s of [1, -1]) { for (const o of [0, 0.7]) { steps.push([[sx, base, s * (z + o)], [sx + 2.3, y1, s * (z + o)]], [[sx, base + 0.9, s * (z + o)], [sx + 2.3, y1 + 0.9, s * (z + o)]]); } for (let i = 1; i <= n; i++) { const k = i / n; steps.push([[sx + 2.3 * k, base + (y1 - base) * k, s * z], [sx + 2.3 * k, base + (y1 - base) * k, s * (z + 0.7)]]); } }
    return {
      lower: block(lower, scalePlan(lower, 1, 0.97), base, y1), deck: block(deck, deck, y1, y1 + 0.12), rails: bars([...rail(edge(deck, y1 + 0.12)), ...steps]),
      trunk: tower ? block(scalePlan(plan, 0.93), scalePlan(plan, 0.93), y1 + 0.12, y2) : null, wing: tower ? block(scalePlan(plan, 1.2), scalePlan(plan, 1.2), y2 - 0.1, y2) : null, wingRail: tower ? bars(rail(edge(scalePlan(plan, 1.2), y2), 0.9)) : null,
      wall: block(scalePlan(plan, 0.97), plan, y2, sill), band: block(plan, out, sill, head), glass: panes(plan, out, sill, head, tower ? 0.95 : 0.85, blind),
      roof: block(scalePlan(out, 1.07), scalePlan(out, 1.03), head, roof), roofRail: bars(rail(edge(out, roof, 0.93), 0.75), 0.025),
    };
  }, [u, d, all]);
  const cx = u.x0 + u.len / 2;
  return <>
    <group position={[cx, 0, 0]}>
      <Shape g={g.lower} c={white} flat rough={0.4} /><Shape g={g.deck} c={white} flat /><Shape g={g.rails} c={WHITE} />
      {[-0.34, -0.12, 0.1].flatMap((k) => [1, -1].map((s) => <Cyl key={`${k}${s}`} p={[k * u.len, u.base + 1.55, s * u.w * 0.985]} r1={0.2} h={0.1} r={[Math.PI / 2, 0, 0]} {...GLASS} />))}
      {[1, -1].map((s) => <Box key={s} p={[u.len * 0.24, u.base + 1.05, s * u.w * 0.99]} s={[0.8, 1.9, 0.09]} c="#dfe2e1" />)}
      {[1, -1].map((s) => <group key={s} position={[-u.len / 2 - 0.5, u.base + 0.55, s * u.w * 0.62]}><Cyl p={[0, 0, 0]} r1={0.34} h={1.3} r={[Math.PI / 2, 0, 0]} c="#fbfbf8" /><Box p={[0, -0.4, 0]} s={[0.6, 0.15, 1]} c={DARK} /></group>)}
    </group>
    <group position={[u.wx, 0, 0]}>
      {g.trunk && <><Shape g={g.trunk} c={white} flat /><Shape g={g.wing!} c={white} flat /><Shape g={g.wingRail!} c={WHITE} /></>}
      <Shape g={g.wall} c={white} flat rough={0.4} /><Shape g={g.band} c={white} flat rough={0.4} /><Shape g={g.glass} {...GLASS} flat shadow={false} /><Shape g={g.roof} c={white} flat rough={0.4} /><Shape g={g.roofRail} c={WHITE} />
    </group>
    {u.funnels.map((p, i) => <Funnel key={i} p={p} h={u.funnelH} k={u.tower ? 1.25 : 1} c={white} />)}
  </>;
}

/** On a battery tug the casings carry battery-room and machinery ventilation. Exhaust pipes appear only with a generator. */
function Funnel({ p, h, k, c }: { p: V3; h: number; k: number; c: string }) {
  const g = useMemo(() => { const a = 0.72 * k, w = 0.52 * k, base: Plan = [[a, -w], [a, w], [-a, w], [-a, -w]], top: Plan = [[a * 0.45, -w * 0.85], [a * 0.45, w * 0.85], [-a, w * 0.85], [-a, -w * 0.85]]; return [block(base, top, 0, h), block(scalePlan(top, 1.03), scalePlan(top, 1.03), h, h + 0.16)]; }, [h, k]);
  return <group position={p}><Shape g={g[0]} c={c} flat rough={0.4} /><Shape g={g[1]} c={PAINT.black} flat />{[1, -1].map((s) => [0.55, 0.75, 0.95].map((y) => <Box key={`${s}${y}`} p={[-0.1, y, s * 0.5 * k]} s={[0.7, 0.09, 0.06]} c="#5a666c" />))}</group>;
}

function Mast({ part, x, y }: { part: Part; x: number; y: number }) {
  const g = useMemo(() => {
    const H = 4.6, out: [V3, V3][] = [], w = (k: number) => 0.55 - 0.38 * k, c = (k: number, a: number): V3 => [w(k) * [1, 1, -1, -1][a % 4], H * k, w(k) * [1, -1, -1, 1][a % 4]], N = 6;
    for (let a = 0; a < 4; a++) { out.push([c(0, a), c(1, a)]); for (let i = 0; i < N; i++) { out.push([c(i / N, a), c((i + 1) / N, a + 1)], [c((i + 1) / N, a), c((i + 1) / N, a + 1)]); } }
    const thin: [V3, V3][] = [[[0, H, 0], [0, H + 1.9, 0]], [[0, H + 0.7, -0.9], [0, H + 0.7, 0.9]], [[0, H * 0.72, -1.5], [0, H * 0.72, 1.5]], [[0, H * 0.72, 1.3], [0, H * 0.72 + 1.5, 1.3]], [[0, H * 0.72, -1.3], [0, H * 0.72 + 1.1, -1.3]], [[-0.2, H + 0.7, 0.8], [-0.2, H + 1.7, 0.8]], ...rail([[0.75, H * 0.45, -0.75], [0.75, H * 0.45, 0.75], [-0.75, H * 0.45, 0.75], [-0.75, H * 0.45, -0.75], [0.75, H * 0.45, -0.75]], 0.6)];
    return { legs: bars(out, 0.05), thin: bars(thin, 0.03), H };
  }, []), H = g.H, f = part.features;
  return <group position={[x, y, 0]}>
    <Shape g={g.legs} c={WHITE} /><Shape g={g.thin} c={WHITE} /><Box p={[0, H * 0.45, 0]} s={[1.6, 0.06, 1.6]} c={WHITE} />
    <Cyl p={[0.75, H * 0.45 + 0.75, 0]} r1={0.16} h={0.3} c={WHITE} /><Box p={[0.75, H * 0.45 + 0.98, 0]} s={[0.16, 0.13, 2]} c="#fbfbf8" />
    <Cyl p={[0.35, H * 0.8, 0]} r1={0.12} h={0.25} c={WHITE} /><Box p={[0.35, H * 0.8 + 0.18, 0]} s={[0.13, 0.11, 1.3]} c="#fbfbf8" />
    {[0.28, 0.6, 0.92].map((k) => <Box key={k} p={[0.6 - 0.36 * k, H * k, 0]} s={[0.14, 0.18, 0.14]} c="#22282b" />)}
    {f.includes('power_management') && <Ball p={[-1.1, 0.55, 1.05]} r={0.42} c="#fbfbf8" />}{f.includes('remote_diagnostics') && <Ball p={[-1.1, 0.5, -1.05]} r={0.36} c="#fbfbf8" />}{f.includes('position_keeping') && <Cyl p={[-1.1, 0.55, -1.05]} r1={0.34} h={0.9} c="#2f63a8" />}
  </group>;
}

function Tug({ cat, design, explode, xray, bow, bridge, sea, buildKey, hover, selected, onHover, onSelect }: BayProps & { hover: SlotId | null; onHover: (s: SlotId | null) => void }) {
  const part = (s: SlotId) => (design[s] ? cat.byId.get(design[s]!) : undefined);
  const d = useDims(cat, design), started = useMemo(() => performance.now(), [buildKey]);
  const L = d.length, B = d.beam, x = (t: number, y = 0) => xAt(t, y, d), u = useMemo(() => upperworks(d, bridge, part('wheelhouse')), [d, bridge, design.wheelhouse]);
  const clear = xray || (selected && BELOW_DECK.has(selected)) || explode ? 0.22 : 1;
  const ship = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = ship.current; if (!g) return;
    const t = still ? 0 : clock.elapsedTime, k = L * 0.4, [a, b, p, s] = sea ? [waveAt(k, 0, t), waveAt(-k, 0, t), waveAt(0, B, t), waveAt(0, -B, t)] : [0, 0, 0, 0];
    g.position.y = floatY(d) + (a + b) * 0.3; g.rotation.set(((s - p) / (2 * B)) * 0.5, 0, ((a - b) / (2 * k)) * 0.8);
  });

  const point = (slot: SlotId, tip: V3, children: (p: Part) => ReactNode) => {
    const p = part(slot); if (!p) return null;
    return <Hardpoint key={`${slot}-${p.id}-${buildKey}`} part={p} explode={explode} tip={tip} hovered={hover === slot} selected={selected === slot} onHover={onHover} onSelect={onSelect}
      stagger={() => (performance.now() - started < 400 ? BUILD_ORDER.indexOf(slot) * 0.17 : 0)}>{children(p)}</Hardpoint>;
  };

  return (
    <group ref={ship} position={[0, floatY(d), 0]}>
      {point('hull', [0, 5, 0], () => <Hull d={d} bow={bow} o={clear} />)}

      {point('thrusters', [x(0.1), -1, 0], (p) => { const r = 0.72 + p.powerKw / 4200, y = -d.draft + r * 1.12 + 0.15; return [1, -1].map((s) => (
        <group key={s} position={[x(0.12), y, s * B * 0.25]}>
          <Cyl p={[0.25, (r + 0.4) / 2 + 0.3, 0]} r1={0.4} r2={0.3} h={r + 0.7} c={PAINT.under} /><Ball p={[0.1, 0, 0]} r={1} s={[1.05, 0.36, 0.36]} c={PAINT.under} />
          <Cyl p={[-0.7, 0, 0]} r1={r * 1.02} r2={r * 1.12} h={0.85} r={[0, 0, Math.PI / 2]} n={40} open c={PAINT.under} rough={0.4} /><Ball p={[-0.8, 0, 0]} r={0.24} c="#a8803a" metal={0.7} rough={0.3} />
          {[0, 1, 2, 3].map((i) => <group key={i} position={[-0.75, 0, 0]} rotation={[(i * Math.PI) / 2 + 0.4, 0, 0]}><mesh position={[0, r * 0.5, 0]} rotation={[0, 0.65, 0]} scale={[0.05, r * 0.46, r * 0.3]} castShadow><sphereGeometry args={[1, 18, 12]} /><Mat c="#a8803a" metal={0.7} rough={0.3} /></mesh></group>)}
        </group>)); })}

      {point('propulsion', [x(0.2), 1.5, 0], (p) => { const r = 0.42 + p.powerKw / 6000; return [1, -1].map((s) => (
        <group key={s} position={[x(0.23), -0.1, s * B * 0.24]}>
          <Cyl p={[0, 0, 0]} r1={r} h={1.9} c="#3f7f8c" r={[0, 0, Math.PI / 2]} />{[-0.6, -0.2, 0.2, 0.6].map((k) => <Cyl key={k} p={[k, 0, 0]} r1={r + 0.05} h={0.07} c="#2f6470" r={[0, 0, Math.PI / 2]} />)}
          <Cyl p={[-1.5, 0, 0]} r1={0.14} h={1.2} c="#b9c2c6" metal={0.8} rough={0.3} r={[0, 0, Math.PI / 2]} /><Box p={[0, -r - 0.06, 0]} s={[1.7, 0.2, r * 1.8]} c={DARK} />
        </group>)); })}

      {point('battery', [x(0.45), 1.8, 0], (p) => { const n = Math.round(p.capacityKwh / 400), cols = 6; return Array.from({ length: n }, (_, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        return <group key={i} position={[x(0.36) + col * L * 0.052, -d.draft * 0.36 + (row % 2) * 1.35, (Math.floor(row / 2) - (Math.ceil(n / cols / 2) - 1) / 2) * 2.2]}><Box p={[0, 0, 0]} s={[L * 0.044, 1.2, 1.7]} c={p.name.startsWith('NMC') ? '#4d5f86' : '#37745a'} /><Box p={[0, 0.62, 0]} s={[L * 0.03, 0.06, 1.3]} c="#cfe3c8" /></group>; }); })}

      {point('switchboard', [x(0.72), 2.6, 0], (p) => [0, 1, 2].map((i) => <group key={i}><Box p={[x(0.72), 0.5, (i - 1) * 1.1]} s={[0.8, 1.9, 1.02]} c="#a7b1b5" /><Box p={[x(0.72) - 0.42, 0.8, (i - 1) * 1.1]} s={[0.05, 0.5, 0.6]} c={p.voltage === 1000 ? '#e09a2f' : '#4fa3b5'} /></group>))}

      {point('generator', [u.funnels[0][0], u.y1 + u.funnelH + 1.6, 0], (p) => <>
        <Box p={[x(0.79), 0.2, 0]} s={[1.1 + p.powerKw / 700, 1.1, 1.2]} c="#c79a2c" />
        {u.funnels.flatMap(([fx, fy, fz]) => [-0.17, 0.17].map((z) => <group key={`${fz}${z}`} position={[fx - 0.35, fy + u.funnelH, fz + z]}><Cyl p={[0, 0.45, 0]} r1={0.12} h={0.9} c={PAINT.black} /><Cyl p={[-0.25, 1.05, 0]} r1={0.12} h={0.75} r={[0, 0, 0.8]} c={PAINT.black} /></group>))}</>)}

      {point('charging', [x(0.33), 4, B * 0.33], (p) => <group position={[x(0.335), MAIN_DECK, B * 0.35]}>
        <Box p={[0, 0.75, 0]} s={[1, 1.5, 0.9]} c={WHITE} /><Box p={[0, 1, 0.47]} s={[0.6, 0.6, 0.06]} c="#2f9a6a" /><Box p={[-0.51, 1, 0]} s={[0.06, 0.6, 0.55]} c="#2f9a6a" />
        {p.voltage === 1000 && <><Cyl p={[0, 2.1, 0]} r1={0.11} h={1.3} c={STEEL} metal={0.6} rough={0.35} /><Box p={[0, 2.75, 0.35]} s={[0.35, 0.3, 1]} c="#2f9a6a" /></>}</group>)}

      {point('deckgear', [x(0.95), 5.6, 0], (p) => <>
        <Fenders d={d} part={p} bow={bow} />
        {p.features.includes('bow_staple') && <group position={[x(0.93, 4), bow === 'enclosed' ? coverTop(0.93) - 0.15 : foreDeck(0.93), 0]}>{[1, -1].map((s) => <Cyl key={s} p={[0, bow === 'open' ? 0.75 : 0.4, s * 0.5]} r1={0.13} h={bow === 'open' ? 1.5 : 0.8} c={STEEL} metal={0.7} rough={0.3} />)}<Cyl p={[0, bow === 'open' ? 1.5 : 0.8, 0]} r1={0.13} h={1.26} c={STEEL} metal={0.7} rough={0.3} r={[Math.PI / 2, 0, 0]} /></group>}
        {p.features.includes('tow_hook') && <group position={[x(STEP) - 0.9, MAIN_DECK, 0]}><Box p={[0, 0.4, 0]} s={[0.7, 0.8, 0.7]} c="#d9a21b" /><mesh position={[-0.6, 0.7, 0]}><torusGeometry args={[0.26, 0.08, 10, 20, 4.6]} /><Mat c="#d9a21b" /></mesh></group>}
        {[0.05, 0.17].flatMap((t) => [1, -1].map((s) => <group key={`${t}${s}`} position={[x(t, 1.5), MAIN_DECK, s * (deckHalf(t, d) - 0.9)]}>{[-0.32, 0.32].map((k) => <Cyl key={k} p={[k, 0.36, 0]} r1={0.17} h={0.72} c={PAINT.black} />)}<Box p={[0, 0.04, 0]} s={[1.2, 0.08, 0.5]} c={PAINT.black} /></group>))}
      </>)}

      {point('winch', [x(0.24), 4.4, 0], (p) => { const fwd = p.features.includes('fwd_winch'), two = p.name.includes('double'), r = 0.46 + p.brakeT / 480; return <group position={[x(fwd ? 0.72 : 0.26, 2), fwd ? foreDeck(0.72) : MAIN_DECK, 0]}>
        <Box p={[0, 0.12, 0]} s={[2, 0.24, two ? 4.4 : 3]} c={DARK} />
        {(two ? [-1, 1] : [0]).map((z) => <group key={z} position={[0, 1.05, z]}><Cyl p={[0, 0, 0]} r1={r} h={1.4} c="#d9cda4" rough={0.95} r={[Math.PI / 2, 0, 0]} />{[-0.78, 0.78].map((w) => <Cyl key={w} p={[0, 0, w]} r1={r * 1.45} h={0.12} c="#2f7d58" r={[Math.PI / 2, 0, 0]} n={36} />)}{[-0.95, 0.95].map((w) => <Box key={w} p={[0, -0.45, w]} s={[0.7, 1.1, 0.16]} c="#2f7d58" />)}</group>)}
        <Box p={[0, 0.75, two ? 2.4 : 1.5]} s={[1, 1, 0.8]} c={p.name.startsWith('Electric') ? '#4f7682' : '#5b666c'} /></group>; })}

      {point('wheelhouse', [u.wx, u.roof + 0.6, 0], (p) => <House d={d} part={p} u={u} />)}

      {point('firefighting', [u.wx, u.roof + 2, 0], (p) => (p.features.includes('fifi1') ? [1, -1] : [0]).map((s) => <group key={s} position={[u.wx + 1, u.roof, s * B * (u.tower ? 0.15 : 0.23)]}>
        <Cyl p={[0, 0.35, 0]} r1={0.13} h={0.7} c="#c41f16" /><Ball p={[0, 0.78, 0]} r={0.2} c="#c41f16" /><Cyl p={[0.55, 1.05, 0]} r1={0.1} r2={0.15} h={1.3} c="#c41f16" r={[0, 0, -1.1]} /><Cyl p={[1.12, 1.33, 0]} r1={0.17} r2={0.11} h={0.25} c={DARK} r={[0, 0, -1.1]} /></group>))}

      {point('control', [u.wx - 0.7, u.roof + 5, 0], (p) => <Mast part={p} x={u.wx - 0.8} y={u.roof} />)}
    </group>
  );
}

function useDims(cat: Catalogue, design: Design): Dims {
  const h = design.hull ? cat.byId.get(design.hull)?.hull : undefined;
  return useMemo(() => ({ length: h?.length ?? 26, beam: h?.beam ?? 11.6, draft: h?.draft ?? 4.6 }), [h?.length, h?.beam, h?.draft]);
}

/** Widens the lens in narrow panes so the whole ship stays in view. */
function FitLens({ wide: far }: { wide: boolean }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const c = camera as THREE.PerspectiveCamera, wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(17)) * Math.max(1, 1.45 / (size.width / size.height)) * (far ? 1.65 : 1));
    c.fov = THREE.MathUtils.radToDeg(wide); c.updateProjectionMatrix();
  }, [camera, size, far]);
  return null;
}

export type Bridge = 'wide' | 'tower';
export interface Look { bow: Bow; bridge: Bridge; sea: boolean }
export interface BayProps extends Look { cat: Catalogue; design: Design; explode: boolean; xray: boolean; buildKey: number; selected: SlotId | null; onSelect: (s: SlotId) => void }
export default function Bay3D(props: BayProps) {
  const [hover, setHover] = useState<SlotId | null>(null), dims = useDims(props.cat, props.design), sun: V3 = [22, 34, 26];
  const clear = props.explode || props.xray || (!!props.selected && BELOW_DECK.has(props.selected));
  return (
    <Canvas shadows dpr={[1, 1.75]} gl={{ toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 0.95 }} camera={{ position: [25, 13, 37], fov: 32, near: 1, far: 600 }} style={{ cursor: hover ? 'pointer' : 'grab' }}>
      <Sky /><fog attach="fog" args={['#cddde8', 80, 260]} />
      <directionalLight position={sun} intensity={2.6} color="#fff1da" castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-26} shadow-camera-right={26} shadow-camera-top={26} shadow-camera-bottom={-26} shadow-camera-far={110} shadow-bias={-0.0004} shadow-normalBias={0.04} />
      <FitLens wide={props.explode} />{props.sea ? <Sea dims={dims} clear={clear} /> : <Dock dims={dims} />}
      <Tug {...props} hover={hover} onHover={setHover} />
      <OrbitControls target={[0, props.explode ? 12.5 : 9.4, 0]} minDistance={16} maxDistance={70} maxPolarAngle={1.5} enablePan={false} enableDamping />
    </Canvas>
  );
}
