import { Html, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import type { Catalogue, Design, Part, SlotId } from '../engine/types';
import { money } from '../engine/evaluate';
import { deckY, edgeCurve, halfBeam, hullGeometry, type Dims } from './hull';

const BUILD_ORDER: SlotId[] = ['hull', 'thrusters', 'propulsion', 'battery', 'switchboard', 'charging', 'generator', 'deckgear', 'winch', 'firefighting', 'wheelhouse', 'control'];
const BELOW_DECK = new Set<SlotId>(['propulsion', 'battery', 'switchboard', 'generator']);
const EXPLODE: Record<SlotId, [number, number, number]> = {
  hull: [0, 0, 0], thrusters: [-5, -0.5, 0], propulsion: [-3, 7, 0], battery: [0, 9.5, 0], switchboard: [4.5, 8.5, 0], charging: [0, 3, 6], generator: [5, 8, 5],
  deckgear: [4, 0.5, 0], winch: [-6, 5, 0], firefighting: [0, 11, 0], wheelhouse: [0, 9, 0], control: [0, 12, 0],
};
const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const Hot = createContext(false);
function Mat({ c, o = 1, rough = 0.75, metal = 0.1, side = THREE.FrontSide as THREE.Side }: { c: string; o?: number; rough?: number; metal?: number; side?: THREE.Side }) {
  const hot = useContext(Hot);
  return <meshStandardMaterial key={o < 1 ? 'clear' : 'solid'} color={c} roughness={rough} metalness={metal} flatShading side={side} transparent={o < 1} opacity={o} depthWrite={o === 1} emissive="#f0a030" emissiveIntensity={hot ? 0.38 : 0} />;
}
type V3 = [number, number, number];
const Box = ({ p, s, c, r, o }: { p: V3; s: V3; c: string; r?: V3; o?: number }) => <mesh position={p} rotation={r} castShadow receiveShadow><boxGeometry args={s} /><Mat c={c} o={o} /></mesh>;
const Cyl = ({ p, r1, r2 = r1, h, c, r, n = 16, open }: { p: V3; r1: number; r2?: number; h: number; c: string; r?: V3; n?: number; open?: boolean }) => <mesh position={p} rotation={r} castShadow receiveShadow><cylinderGeometry args={[r1, r2, h, n, 1, open]} /><Mat c={c} side={open ? THREE.DoubleSide : THREE.FrontSide} /></mesh>;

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

function Tug({ cat, design, explode, xray, buildKey, hover, selected, onHover, onSelect }: BayProps & { hover: SlotId | null; onHover: (s: SlotId | null) => void }) {
  const part = (s: SlotId) => (design[s] ? cat.byId.get(design[s]!) : undefined);
  const hull = part('hull');
  const d: Dims = hull?.hull ?? { length: 26, beam: 11.6, draft: 4.6 };
  const geo = useMemo(() => hullGeometry(d), [d.length, d.beam, d.draft]);
  const bow = useMemo(() => new THREE.TubeGeometry(edgeCurve(d, 0.72, 1, 0.2, true), 60, 0.42, 7), [d.length, d.beam, d.draft]);
  const rails = useMemo(() => [1, -1].map((s) => { const g = new THREE.TubeGeometry(edgeCurve(d, 0.03, 0.72, 0.35, false), 40, 0.2, 5); if (s < 0) { g.scale(1, 1, -1); g.index!.array.reverse(); g.computeVertexNormals(); } return g; }), [d.length, d.beam, d.draft]);
  const started = useMemo(() => performance.now(), [buildKey]);
  const L = d.length, x = (t: number) => (t - 0.5) * L;
  const clear = xray || (selected && BELOW_DECK.has(selected)) || explode ? 0.2 : 1;

  const point = (slot: SlotId, tip: V3, children: (p: Part) => ReactNode) => {
    const p = part(slot); if (!p) return null;
    return <Hardpoint key={`${slot}-${p.id}-${buildKey}`} part={p} explode={explode} tip={tip} hovered={hover === slot} selected={selected === slot} onHover={onHover} onSelect={onSelect}
      stagger={() => (performance.now() - started < 400 ? BUILD_ORDER.indexOf(slot) * 0.17 : 0)}>{children(p)}</Hardpoint>;
  };
  const houseX = x(0.6), houseY = deckY(0.55);

  return (
    <group position={[0, d.draft + 1.6, 0]}>
      {point('hull', [0, 5, 0], () => <>
        <mesh geometry={geo.bottom} castShadow receiveShadow><Mat c="#8e3226" o={clear} side={THREE.DoubleSide} /></mesh>
        <mesh geometry={geo.boot}><Mat c="#e6e2d6" o={clear} side={THREE.DoubleSide} /></mesh>
        <mesh geometry={geo.side} castShadow receiveShadow><Mat c="#1d4a5c" o={clear} side={THREE.DoubleSide} /></mesh>
        <mesh geometry={geo.bulwark} castShadow><Mat c="#1d4a5c" o={clear} side={THREE.DoubleSide} /></mesh>
        <mesh geometry={geo.deck} receiveShadow><Mat c="#56635f" o={clear} side={THREE.DoubleSide} /></mesh>
        <Box p={[x(0.31), -d.draft * 0.62, 0]} s={[L * 0.2, d.draft * 0.42, 0.35]} c="#8e3226" o={clear} />
      </>)}

      {point('thrusters', [x(0.1), -1, 0], (p) => { const r = 0.75 + p.powerKw / 3800; return [1, -1].map((s) => (
        <group key={s} position={[x(0.11), -d.draft * 0.62, s * d.beam * 0.24]}>
          <Cyl p={[0, 1, 0]} r1={0.42} h={2.2} c="#5b666c" />
          <Cyl p={[0, -0.35, 0]} r1={0.36} r2={0.24} h={1.9} c="#5b666c" r={[0, 0, Math.PI / 2]} />
          <Cyl p={[-0.6, -0.35, 0]} r1={r} r2={r * 1.12} h={0.85} c="#c98a2c" r={[0, 0, Math.PI / 2]} n={24} open />
          {[0, 1, 2, 3].map((i) => <group key={i} position={[-0.6, -0.35, 0]} rotation={[(i * Math.PI) / 2, 0, 0]}><Box p={[0, r * 0.5, 0]} s={[0.12, r * 0.85, 0.42]} r={[0, 0.6, 0]} c="#d9b25c" /></group>)}
        </group>)); })}

      {point('propulsion', [x(0.16), 1.5, 0], (p) => { const r = 0.45 + p.powerKw / 5200; return [1, -1].map((s) => (
        <group key={s} position={[x(0.2), -0.35, s * d.beam * 0.24]}>
          <Cyl p={[0, 0, 0]} r1={r} h={2} c="#3f7f8c" r={[0, 0, Math.PI / 2]} n={12} />
          <Cyl p={[-1.5, 0, 0]} r1={0.16} h={1.1} c="#aeb8bc" r={[0, 0, Math.PI / 2]} />
          <Box p={[0, -r - 0.1, 0]} s={[1.8, 0.25, r * 1.8]} c="#39444a" />
        </group>)); })}

      {point('battery', [x(0.45), 1.8, 0], (p) => { const n = Math.round(p.capacityKwh / 400), cols = 6; return Array.from({ length: n }, (_, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        return <group key={i} position={[x(0.34) + col * L * 0.052, -d.draft * 0.3 + (row % 2) * 1.35, (Math.floor(row / 2) - (Math.ceil(n / cols / 2) - 1) / 2) * 2.2]}><Box p={[0, 0, 0]} s={[L * 0.044, 1.2, 1.7]} c={p.name.startsWith('NMC') ? '#4d5f86' : '#37745a'} /><Box p={[0, 0.62, 0]} s={[L * 0.03, 0.06, 1.3]} c="#cfe3c8" /></group>; }); })}

      {point('switchboard', [x(0.72), 2, 0], (p) => [0, 1, 2].map((i) => <group key={i}><Box p={[x(0.7), -0.7, (i - 1) * 1.15]} s={[0.8, 1.9, 1.05]} c="#8b979b" /><Box p={[x(0.7) - 0.42, -0.4, (i - 1) * 1.15]} s={[0.05, 0.5, 0.6]} c={p.voltage === 1000 ? '#e09a2f' : '#4fa3b5'} /></group>))}

      {point('generator', [x(0.77), 1.6, 0], (p) => <><Box p={[x(0.78), -0.8, 0]} s={[1.1 + p.powerKw / 700, 1.2, 1.3]} c="#a8862c" /><Cyl p={[x(0.78), 0.2, 0]} r1={0.15} h={0.9} c="#444c50" /></>)}

      {point('charging', [x(0.4), 4, d.beam * 0.36], (p) => <group position={[x(0.38), deckY(0.38), d.beam * 0.36]}>
        <Box p={[0, 0.7, 0]} s={[1, 1.4, 0.9]} c="#dfe3dd" /><Box p={[0, 0.9, 0.48]} s={[0.6, 0.6, 0.08]} c="#3fae7a" />
        {p.voltage === 1000 && <><Cyl p={[0, 2, 0]} r1={0.12} h={1.5} c="#8b979b" /><Box p={[0, 2.7, 0.35]} s={[0.35, 0.3, 1]} c="#3fae7a" /></>}</group>)}

      {point('deckgear', [x(0.95), 4.6, 0], (p) => <>
        <mesh geometry={bow} castShadow><Mat c="#1b1f21" side={THREE.DoubleSide} /></mesh>
        {rails.map((g, i) => <mesh key={i} geometry={g}><Mat c="#1b1f21" side={THREE.DoubleSide} /></mesh>)}
        {p.features.includes('bow_staple') && <group position={[x(0.9), deckY(0.9), 0]}>{[1, -1].map((s) => <Cyl key={s} p={[0, 0.8, s * 0.55]} r1={0.16} h={1.6} c="#d8d4c8" />)}<Cyl p={[0, 1.6, 0]} r1={0.16} h={1.3} c="#d8d4c8" r={[Math.PI / 2, 0, 0]} /></group>}
        {[0.08, 0.3].flatMap((t) => [1, -1].map((s) => <group key={`${t}${s}`} position={[x(t), deckY(t), s * (halfBeam(t, d) - 0.9)]}><Cyl p={[-0.3, 0.35, 0]} r1={0.17} h={0.7} c="#c9a437" /><Cyl p={[0.3, 0.35, 0]} r1={0.17} h={0.7} c="#c9a437" /></group>))}
      </>)}

      {point('winch', [x(0.24), 4.2, 0], (p) => { const fwd = p.features.includes('fwd_winch'), two = p.name.includes('double'), r = 0.5 + p.brakeT / 420; return <group position={[x(fwd ? 0.82 : 0.24), deckY(fwd ? 0.82 : 0.24), 0]}>
        <Box p={[0, 0.15, 0]} s={[2, 0.3, two ? 4.4 : 3]} c="#39444a" />
        {(two ? [-1, 1] : [0]).map((z) => <group key={z} position={[0, 1, z]}><Cyl p={[0, 0, 0]} r1={r} h={1.4} c="#d9d0ae" r={[Math.PI / 2, 0, 0]} />{[-0.78, 0.78].map((w) => <Cyl key={w} p={[0, 0, w]} r1={r * 1.45} h={0.14} c="#c4542c" r={[Math.PI / 2, 0, 0]} n={20} />)}</group>)}
        <Box p={[0, 0.8, two ? 2.4 : 1.5]} s={[1, 1, 0.8]} c="#4f7682" /></group>; })}

      {point('wheelhouse', [houseX, houseY + 7.6, 0], (p) => { const all = p.features.includes('view_360'), w = d.beam * 0.52, alu = p.name.includes('aluminium'), len = p.features.includes('crew_6') ? 8.4 : p.features.includes('crew_2') ? 5.4 : 7; return <group position={[houseX, houseY, 0]}>
        <Box p={[0, 1.35, 0]} s={[len, 2.7, w]} c={alu ? '#c3ccd0' : '#e4dfd0'} />
        <Box p={[0, 2.85, 0]} s={[len + 0.5, 0.25, w + 0.5]} c="#c4542c" />
        {[-0.3, 0, 0.3].flatMap((t) => [1, -1].map((s) => <Cyl key={`${t}${s}`} p={[t * len, 1.7, (s * w) / 2]} r1={0.28} h={0.08} c="#16232b" r={[Math.PI / 2, 0, 0]} />))}
        <group position={[0.4, 3, 0]} rotation={[0, Math.PI / 8, 0]}>
          <Cyl p={[0, 0.4, 0]} r1={2.15} r2={2.05} h={0.85} c={alu ? '#c3ccd0' : '#e4dfd0'} n={8} />
          <Cyl p={[0, 1.4, 0]} r1={2.45} r2={2.15} h={1.2} c={all ? '#173542' : '#8d8a80'} n={8} />
          <Cyl p={[0, 2.12, 0]} r1={2.6} r2={2.5} h={0.26} c={alu ? '#c3ccd0' : '#e4dfd0'} n={8} />
        </group></group>; })}

      {point('firefighting', [houseX + 1, houseY + 8.4, 0], (p) => (p.features.includes('fifi1') ? [1, -1] : [0]).map((s) => <group key={s} position={[houseX + 0.6, houseY + 5.25, s * 1.7]}>
        <Cyl p={[0, 0.4, 0]} r1={0.16} h={0.8} c="#d2452a" /><Cyl p={[0.45, 0.95, 0]} r1={0.12} r2={0.2} h={1.4} c="#d2452a" r={[0, 0, -1]} /></group>))}

      {point('control', [houseX - 0.6, houseY + 9.4, 0], (p) => <group position={[houseX - 0.9, houseY + 5.2, 0]}>
        <Cyl p={[0, 1.5, 0]} r1={0.1} r2={0.18} h={3} c="#d8d4c8" /><Box p={[0, 1.9, 0]} s={[0.14, 0.12, 2]} c="#d8d4c8" /><Box p={[0.1, 2.55, 0]} s={[0.25, 0.18, 1.5]} c="#f4f1e6" />
        {p.features.includes('power_management') && <mesh position={[0, 2.25, 0.8]}><sphereGeometry args={[0.32, 10, 8]} /><Mat c="#f4f1e6" /></mesh>}
        {p.features.includes('position_keeping') && <mesh position={[0, 2.25, -0.8]}><sphereGeometry args={[0.32, 10, 8]} /><Mat c="#f4f1e6" /></mesh>}</group>)}
    </group>
  );
}

/** Widens the lens in narrow panes so the whole ship stays in view. */
function FitLens({ wide: far }: { wide: boolean }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const c = camera as THREE.PerspectiveCamera, wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(18)) * Math.max(1, 1.35 / (size.width / size.height)) * (far ? 1.55 : 1));
    c.fov = THREE.MathUtils.radToDeg(wide); c.updateProjectionMatrix();
  }, [camera, size, far]);
  return null;
}

function Dock() {
  // Hide whichever wall stands between the camera and the ship.
  const walls = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ camera }) => walls.current.forEach((g, i) => { if (g) g.visible = camera.position.z * (i ? -1 : 1) < 8; }));
  return <>
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[140, 140]} /><meshStandardMaterial color="#29343a" roughness={0.95} /></mesh>
    <gridHelper args={[140, 56, '#3d4d55', '#313e45']} position={[0, 0.01, 0]} />
    {[-8, -4, 0, 4, 8].map((x) => <group key={x}><mesh position={[x, 0.75, 0]} castShadow receiveShadow><boxGeometry args={[0.9, 1.5, 3.4]} /><meshStandardMaterial color="#6b5a42" roughness={1} /></mesh></group>)}
    {[1, -1].map((s, i) => <group key={s} ref={(g) => { walls.current[i] = g; }}>
      <mesh position={[0, 3, s * 17]} receiveShadow><boxGeometry args={[80, 6, 1.5]} /><meshStandardMaterial color="#334148" roughness={1} /></mesh>
      <mesh position={[0, 6.1, s * 17]}><boxGeometry args={[80, 0.2, 1.9]} /><meshStandardMaterial color="#c9a437" roughness={0.8} /></mesh>
      {[-24, -12, 0, 12, 24].map((x) => <mesh key={x} position={[x, 4.6, s * 16.2]}><boxGeometry args={[3, 0.16, 0.1]} /><meshBasicMaterial color="#ffe2ae" /></mesh>)}
    </group>)}
  </>;
}

export interface BayProps { cat: Catalogue; design: Design; explode: boolean; xray: boolean; buildKey: number; selected: SlotId | null; onSelect: (s: SlotId) => void }
export default function Bay3D(props: BayProps) {
  const [hover, setHover] = useState<SlotId | null>(null);
  return (
    <Canvas shadows dpr={[1, 1.75]} camera={{ position: [25, 17, 29], fov: 36 }} style={{ cursor: hover ? 'pointer' : 'grab' }}>
      <color attach="background" args={['#172127']} /><fog attach="fog" args={['#172127', 48, 105]} />
      <hemisphereLight args={['#c4dbe6', '#3a3228', 1.25]} />
      <directionalLight position={[14, 28, 16]} intensity={2.6} color="#ffeed3" castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-24} shadow-camera-right={24} shadow-camera-top={24} shadow-camera-bottom={-24} shadow-bias={-0.0006} />
      <directionalLight position={[-20, 12, -18]} intensity={1.3} color="#7fb6d0" />
      <FitLens wide={props.explode} /><Dock />
      <Tug {...props} hover={hover} onHover={setHover} />
      <OrbitControls target={[0, props.explode ? 12 : 6.6, 0]} minDistance={16} maxDistance={62} maxPolarAngle={1.52} enablePan={false} enableDamping />
    </Canvas>
  );
}
