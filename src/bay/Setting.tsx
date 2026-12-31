// Where the ship stands: a dry dock in daylight, or open water. Both are backdrops and simulate nothing.
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { keelDepth, type Dims } from './hull';
import { bars, concrete, ripples, sky, type V3 } from './make';

export const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const BLOCK = 1.5;
/** Height of the waterline above the dock floor when the keel rests on its blocks. */
export const floatY = (d: Dims) => BLOCK + keelDepth(d);

export function Sky() {
  const scene = useThree((s) => s.scene), tex = useMemo(sky, []);
  useEffect(() => { scene.background = tex; scene.environment = tex; scene.environmentIntensity = 1.15; return () => { scene.background = scene.environment = null; tex.dispose(); }; }, [scene, tex]);
  return null;
}

const Solid = ({ p, s, c }: { p: V3; s: V3; c: string }) => <mesh position={p} castShadow receiveShadow><boxGeometry args={s} /><meshStandardMaterial color={c} roughness={0.9} /></mesh>;

function Crane({ x, z, h = 13 }: { x: number; z: number; h?: number }) {
  const frame = useMemo(() => { const out: [V3, V3][] = []; for (let i = 0; i < 9; i++) { const a = -8 + i * 1.8; out.push([[a, h, -0.7], [a + 0.9, h + 1.5, 0]], [[a + 0.9, h + 1.5, 0], [a + 1.8, h, -0.7]], [[a, h, 0.7], [a + 0.9, h + 1.5, 0]], [[a + 0.9, h + 1.5, 0], [a + 1.8, h, 0.7]]); } return bars(out, 0.11); }, [h]);
  const c = '#e3a81c';
  return <group position={[x, 7, z]}>
    <mesh geometry={frame}><meshStandardMaterial color={c} roughness={0.7} /></mesh>
    {[-0.7, 0.7].map((k) => <Solid key={k} p={[0.2, h, k]} s={[16.6, 0.45, 0.35]} c={c} />)}
    {[-6.5, 6.5].flatMap((a) => [-1.6, 1.6].map((b) => <mesh key={`${a}${b}`} position={[a, h / 2, b]} rotation={[b * 0.05, 0, 0]}><boxGeometry args={[0.55, h, 0.55]} /><meshStandardMaterial color={c} roughness={0.7} /></mesh>))}
    <Solid p={[2.5, h - 1, 0]} s={[2, 1.5, 1.6]} c="#e9e6dc" />
  </group>;
}

export function Dock({ dims }: { dims: Dims }) {
  const [floor, wall] = useMemo(() => { const f = concrete('#a3917e', 16, 5), w = concrete('#b3a692', 0, 9); f.repeat.set(12, 12); w.repeat.set(32, 1); return [f, w]; }, []);
  useEffect(() => () => { floor.dispose(); wall.dispose(); }, [floor, wall]);
  // Hide whichever wall stands between the camera and the ship.
  const walls = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ camera }) => walls.current.forEach((g, i) => { if (g) g.visible = camera.position.z * (i ? -1 : 1) < 8; }));
  const L = dims.length, B = dims.beam;
  return <>
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[600, 600]} /><meshStandardMaterial map={floor} roughness={0.82} /></mesh>
    {Array.from({ length: 9 }, (_, i) => (i / 8 - 0.5) * L * 0.6).map((x, i) => <group key={i} position={[x, 0, 0]}>
      <Solid p={[0, 0.5, 0]} s={[1, 1, 1.7]} c="#b9ab97" /><Solid p={[0, 1.24, 0]} s={[0.9, 0.5, 1.5]} c="#6f5236" />
      {i > 1 && i < 7 && [1, -1].map((s) => <group key={s} position={[0, 0, s * B * 0.27]}><Solid p={[0, 0.5, 0]} s={[0.9, 1, 1]} c="#b9ab97" /><Solid p={[0, 1.27, 0]} s={[0.8, 0.55, 0.9]} c="#6f5236" /></group>)}
    </group>)}
    {[1, -1].map((s, i) => <group key={s} ref={(g) => { walls.current[i] = g; }}>
      {[[17, 2.4], [18.6, 4.8], [20.2, 7]].map(([z, h]) => <mesh key={z} position={[0, h / 2, s * (z + 0.8)]} receiveShadow castShadow><boxGeometry args={[600, h, 1.6]} /><meshStandardMaterial map={wall} roughness={0.95} /></mesh>)}
      <mesh position={[0, 7, s * 61]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[600, 80]} /><meshStandardMaterial color="#a3988a" roughness={1} /></mesh>
      <Crane x={-26} z={s * 30} /><Crane x={12} z={s * 36} h={15} /><Crane x={48} z={s * 32} />
      {[[-52, 30, 9], [-12, 36, 7], [30, 34, 10], [70, 26, 8]].map(([x, w, h]) => <group key={x} position={[x, 7 + h / 2, s * 50]}><Solid p={[0, 0, 0]} s={[w, h, 12]} c="#b9b2a4" /><Solid p={[0, h / 2 + 0.3, 0]} s={[w + 1, 0.6, 13]} c="#7d6a52" />{Array.from({ length: Math.floor(w / 4) }, (_, k) => <Solid key={k} p={[-w / 2 + 2.5 + k * 4, 0.6, -s * 6.05]} s={[2.4, 1.7, 0.1]} c="#4d5a61" />)}</group>)}
    </group>)}
  </>;
}

/** Wave heights as [height, direction x, direction z, speed]. The water and the ship's motion share them. */
const WAVES = [[0.42, 0.21, 0.05, 1.35], [0.2, 0.36, -0.22, 1.9], [0.11, 0.62, 0.48, 2.6]] as const;
export const waveAt = (x: number, z: number, t: number) => WAVES.reduce((h, [a, kx, kz, w]) => h + a * Math.sin(kx * x + kz * z + w * t), 0);

export function Sea({ dims, clear }: { dims: Dims; clear: boolean }) {
  const geo = useMemo(() => new THREE.PlaneGeometry(420, 420, 260, 260).rotateX(-Math.PI / 2), []);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uShip: { value: new THREE.Vector2() }, uRipple: { value: ripples() } }), []);
  uniforms.uShip.value.set(dims.length, dims.beam);
  useEffect(() => () => { geo.dispose(); uniforms.uRipple.value.dispose(); }, [geo, uniforms]);
  useFrame(({ clock }) => { uniforms.uTime.value = still ? 0 : clock.elapsedTime; });
  const compile = (s: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, uniforms);
    const f = (n: number) => n.toFixed(4), arg = ([, kx, kz, w]: (typeof WAVES)[number]) => `${f(kx)}*position.x+${f(kz)}*position.z+${f(w)}*uTime`;
    s.vertexShader = `uniform float uTime; varying vec2 vSea;\n${s.vertexShader}`
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normalize(vec3(${WAVES.map((w) => `-${f(w[0] * w[1])}*cos(${arg(w)})`).join('')}, 1.0, ${WAVES.map((w) => `-(${f(w[0] * w[2])})*cos(${arg(w)})`).join('')}));`)
      .replace('#include <begin_vertex>', `vec3 transformed = position; vSea = position.xz; transformed.y += ${WAVES.map((w) => `${f(w[0])}*sin(${arg(w)})`).join('+')};`);
    s.fragmentShader = `uniform float uTime; uniform vec2 uShip; uniform sampler2D uRipple; varying vec2 vSea;
      float foam() {
        float t = vSea.x / uShip.x + 0.5, half_ = uShip.y * 0.485 * (t < 0.5 ? 1.0 : 1.0 - pow(clamp((t - 0.5) / 0.44, 0.0, 1.0), 2.1));
        float side = abs(vSea.y) - half_, ahead = max(0.0, (t - 0.94) * uShip.x), behind = max(0.0, -t * uShip.x);
        float near = exp(-max(length(vec2(max(side, 0.0), ahead)), 0.0) * mix(1.5, 0.75, smoothstep(0.45, 0.9, t))) * step(-0.02, t);
        float wake = step(t, 0.02) * exp(-behind * 0.05) * smoothstep(1.4, 0.2, abs(vSea.y) / (uShip.y * 0.5 + behind * 0.12));
        float n = texture2D(uRipple, vSea * 0.09 + vec2(uTime * 0.12, 0.0)).a * 0.6 + texture2D(uRipple, vSea * 0.23 + vec2(uTime * 0.3, 0.02 * uTime)).a * 0.4;
        return smoothstep(0.55, 0.95, max(near, wake * 0.8) + (n - 0.5) * 0.7);
      }\n${s.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat fo = foam(); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.97, 0.98), fo);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.9, fo);')
      .replace('#include <normal_fragment_maps>', `vec2 rp = texture2D(uRipple, vSea * 0.07 + vec2(uTime * 0.035, uTime * 0.01)).rg + texture2D(uRipple, vSea * 0.19 + vec2(uTime * 0.07, -uTime * 0.03)).rg - 1.0;
        normal = normalize(normal + (viewMatrix * vec4(rp.x * 0.32, 0.0, rp.y * 0.32, 0.0)).xyz);`);
  };
  return <mesh geometry={geo} position={[0, floatY(dims), 0]} receiveShadow>
    <meshStandardMaterial key={String(clear)} color="#0d4a5e" roughness={0.16} metalness={0.05} transparent={clear} opacity={clear ? 0.35 : 1} depthWrite={!clear} onBeforeCompile={compile} />
  </mesh>;
}
