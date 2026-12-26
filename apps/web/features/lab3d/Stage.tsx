"use client";
import { Edges, Line, OrbitControls, RoundedBox } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { BUMP, CUP_HIGH, FEET, LEG, TYRE, WHEELS, ground, road, type Frame, type Inputs, type Track } from "./physics";
import { TURNS } from "../workbench/chair";
import { BOTTLE, DOOR, ROW } from "../workbench/home";
import { SLICE } from "../workbench/pizza";
import { ROOTS, deepOf } from "../workbench/walk";
import { PLAIN } from "./plain";
import { run } from "./engine";

const INK = "#222723", BLUE = "#214ac3", PAPER = "#fffdf9", SOFT = "#c9d5fa", GREY = "#dedcd0", ORANGE = "#e8743b";
const TALLER = 8;           // the chair's floor is uneven by millimetres; drawn as is, nobody could see it
const FPS = 60, REST = 45;  // frames held at the end before it starts again

/** Where to stand for each scene, in cm: camera, target, and how far apart the two lanes are. */
const VIEW: Record<string, { from: [number, number, number]; at: [number, number, number]; apart: number; fov: number; wide?: number }> = {
  "speed-bump/1": { from: [12, 15, 44], at: [18, 1.5, 0], apart: 8, fov: 30, wide: 2.5 },
  "square-wheel/1": { from: [6, 11, 33], at: [10, 2, 0], apart: 6, fov: 30 },
  "cup-tilt/1": { from: [0, 17, 58], at: [0, 5.5, 0], apart: 0, fov: 30 },
  "wobbly-chair/1": { from: [18, 78, 235], at: [0, 30, 0], apart: 0, fov: 30 },
  "bottle-roll/1": { from: [38, 62, 165], at: [52, -3, 0], apart: 30, fov: 30, wide: 1.8 },
  "pizza-flop/1": { from: [24, 15, 52], at: [8, -5, 0], apart: 17, fov: 30, wide: 1.5 },
  "door-slam/1": { from: [30, 230, 620], at: [0, 95, 0], apart: 0, fov: 30 },
};
const SIDE: Record<string, number> = { "cup-tilt/1": 13, "wobbly-chair/1": 46, "door-slam/1": 75, "chai-walk/1": 6.5 };   // these stand side by side instead

const ROWS = 120, ACROSS = 64, HOLES = [[0.19, -0.5], [0.24, 0.42], [0.42, -0.1], [0.64, 0.1]];   // pepperoni: how far along, how far across
/** A slice of pizza, bent along its length as worked out and curled across. */
function Pizza({ curl, bends, clock, mine }: { curl: number; bends: number[][]; clock: RefObject<number>; mine: boolean }) {
  const long = SLICE.long * 100, wide = SLICE.wide * 100, half = (curl * Math.PI) / 360;
  const { sheet, rim } = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1, ACROSS, ROWS), colours = new Float32Array(g.attributes.position.count * 3), c = new THREE.Color();
    for (let i = 0, n = 0; i <= ROWS; i++) for (let j = 0; j <= ACROSS; j++, n++) {
      const s = i / ROWS, across = (j / ACROSS) * 2 - 1, z = (across * wide * (1 - s)) / 2;
      const meat = HOLES.some(([a, b]) => Math.hypot((s - a) * long, z - (b * wide * (1 - a)) / 2) < 1.25);
      c.set(s < 0.07 ? "#c98b46" : meat ? "#b8432f" : "#f2c14e").toArray(colours, n * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    return { sheet: g, rim: new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array((2 * ROWS + ACROSS + 2) * 3), 3)) };
  }, [long, wide]);
  const drawn = useRef<number[]>(null);
  useEffect(() => () => { sheet.dispose(); rim.dispose(); }, [sheet, rim]);
  useFrame(() => {
    const slopes = bends[Math.min(Math.floor(clock.current), bends.length - 1)], at = sheet.attributes.position, edge = rim.attributes.position;
    if (drawn.current === slopes) return;        // settled or paused: nothing to redraw
    drawn.current = slopes;
    let x = 0, y = 0;
    for (let i = 0, n = 0; i <= ROWS; i++) {
      if (i) {
        const mid = (slopes[i - 1] + slopes[i]) / 2;
        x += (Math.cos(mid) * long) / ROWS;
        y -= (Math.sin(mid) * long) / ROWS;
      }
      const w = wide * (1 - i / ROWS), r = half ? wide / (2 * half) : 0;
      for (let j = 0; j <= ACROSS; j++, n++) {
        const u = (j / ACROSS - 0.5) * w, up = r ? r * (1 - Math.cos(u / r)) : 0, z = r ? r * Math.sin(u / r) : u;
        at.setXYZ(n, x + Math.sin(slopes[i]) * up, y + Math.cos(slopes[i]) * up, z);
      }
    }
    at.needsUpdate = true;
    sheet.computeVertexNormals();
    const put = (to: number, from: number) => edge.setXYZ(to, at.getX(from), at.getY(from), at.getZ(from));
    for (let i = 0; i <= ROWS; i++) put(i, (ROWS - i) * (ACROSS + 1));                      // tip to crust, across, and back to the tip
    for (let j = 1; j <= ACROSS; j++) put(ROWS + j, j);
    for (let i = 1; i <= ROWS; i++) put(ROWS + ACROSS + i, i * (ACROSS + 1) + ACROSS);
    put(2 * ROWS + ACROSS + 1, ROWS * (ACROSS + 1));
    edge.needsUpdate = true;
  });
  return (
    <group>
      <mesh geometry={sheet} frustumCulled={false}><meshStandardMaterial vertexColors side={THREE.DoubleSide} /></mesh>
      <lineLoop geometry={rim} frustumCulled={false}><lineBasicMaterial color={mine ? BLUE : INK} /></lineLoop>
    </group>
  );
}

/** J1, the shape of a wave across a round cup. A few terms are plenty below 9. */
function j1(x: number): number {
  let term = x / 2, sum = term;
  for (let k = 1; k < 20; k++) sum += term *= -(x * x) / 4 / (k * (k + 1));
  return sum;
}
const RINGS = 14, ROUND = 56;
/** Tea sloshing in a clear cup. */
function Tea({ params, bends, sways, clock, mine }: { params: Inputs; bends: number[][]; sways: Frame[]; clock: RefObject<number>; mine: boolean }) {
  const r = params.mouth_mm / 20, deep = deepOf(params) * 100, line = mine ? BLUE : INK, cup = useRef<THREE.Group>(null);
  const { tea, shape, glass } = useMemo(() => {
    const g = new THREE.BufferGeometry(), faces: number[] = [], at = (i: number, j: number) => i * ROUND + (j % ROUND);
    for (let i = 0; i <= RINGS; i++) for (let j = 0; j < ROUND; j++) faces.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j));
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((RINGS + 2) * ROUND * 3), 3)).setIndex(faces);   // rings from the middle out, then the foot of the wall
    return {
      tea: g, shape: Array.from({ length: RINGS + 1 }, (_, i) => ROOTS.map((e) => j1((e * i) / RINGS) / j1(e))),
      glass: [[0, 0], [r, 0], [r, deep + ROOM]].map(([x, y]) => new THREE.Vector2(x, y)),
    };
  }, [r, deep]);
  useEffect(() => () => tea.dispose(), [tea]);
  useFrame(() => {
    const n = Math.min(Math.floor(clock.current), bends.length - 1), at = tea.attributes.position;
    cup.current?.position.setX(sways[n][0]);
    for (let i = 0, k = 0; i <= RINGS + 1; i++) {
      const out = (Math.min(i, RINGS) / RINGS) * r * 0.985, high = i > RINGS ? 0 : bends[n].reduce((sum, q, m) => sum - q * shape[i][m], 0);
      for (let j = 0; j < ROUND; j++, k++) {
        const a = (2 * Math.PI * j) / ROUND;
        at.setXYZ(k, out * Math.cos(a), i > RINGS ? 0.05 : Math.max(0.05, deep + high * Math.cos(a)), out * Math.sin(a));
      }
    }
    at.needsUpdate = true;
    tea.computeVertexNormals();
  });
  return (
    <group ref={cup}>
      <mesh geometry={tea} frustumCulled={false}><meshStandardMaterial color="#b9814f" side={THREE.DoubleSide} /></mesh>
      <mesh><latheGeometry key={`${r} ${deep}`} args={[glass, 56]} /><meshStandardMaterial color={mine ? SOFT : PAPER} transparent opacity={0.28} depthWrite={false} side={THREE.DoubleSide} /></mesh>
      {[0, deep + ROOM].map((y) => <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[r, 0.05, 8, 64]} /><meshBasicMaterial color={line} /></mesh>)}
    </group>
  );
}

/** How long a row of bottles is, and where to stand to see all of it, with room for the last one to fall. */
const long = (p: Inputs) => ((ROW.many - 1) * (p.gap_mm + p.depth_mm)) / 10;
function rowView(length: number): (typeof VIEW)[string] {
  const far = (length + 45) * 1.25;
  return { from: [length * 0.3, far * 0.5, far], at: [length / 2 + 6, 6, 0], apart: 46, fov: 30 };
}

const ROOM = 1.5;   // cm of cup drawn above the still tea
const tall = (p: Inputs) => deepOf(p) * 100 + ROOM;
function cupView(height: number): (typeof VIEW)[string] {
  const far = Math.max(36, (height + 5) * 2.1);
  return { from: [0, height * 0.42 + far * 0.27, far], at: [0, height * 0.42, 0], apart: 0, fov: 30 };
}

function outline(points: [number, number][]): THREE.Shape {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  return shape;
}

function Road({ wide }: { wide: number }) {
  const shape = useMemo(() => outline([[-9, -1.2], ...Array.from({ length: 221 }, (_, i): [number, number] => [-9 + i * 0.25, road(-9 + i * 0.25, wide)]), [46, -1.2]]), [wide]);
  return (
    <mesh position={[0, 0, -2.5]}>
      <extrudeGeometry args={[shape, { depth: 5, bevelEnabled: false }]} />
      <meshStandardMaterial color={GREY} />
      <Edges color={INK} threshold={25} />
    </mesh>
  );
}

function ChairFloor({ which }: { which: number }) {
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(76, 76, 24, 24).rotateX(-Math.PI / 2);
    const at = g.attributes.position;
    for (let i = 0; i < at.count; i++) at.setY(i, ground(which, at.getX(i), at.getZ(i)) * TALLER);
    g.computeVertexNormals();
    return g;
  }, [which]);
  return (
    <group>
      <mesh geometry={geometry}><meshStandardMaterial color={GREY} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={geometry} position={[0, 0.1, 0]}><meshBasicMaterial color={INK} wireframe transparent opacity={0.14} /></mesh>
    </group>
  );
}

const Skin = ({ mine }: { mine: boolean }) => <meshStandardMaterial color={mine ? SOFT : PAPER} side={THREE.DoubleSide} />;

function Thing({ template, params, which, mine }: { template: string; params: Inputs; which: number; mine: boolean }) {
  const line = mine ? BLUE : INK;
  if (template === "speed-bump/1") {
    return (
      <group>
        <mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[TYRE, TYRE, 1.2, 40]} /><Skin mine={mine} /><Edges color={line} threshold={30} /></mesh>
        <RoundedBox args={[5, 1.5, 2.6]} radius={0.35} position={[0.3, 2.1, 0]}><Skin mine={mine} /><Edges color={line} threshold={30} /></RoundedBox>
        <RoundedBox args={[2.6, 1.3, 2.2]} radius={0.35} position={[0, 3.3, 0]}><Skin mine={mine} /><Edges color={line} threshold={30} /></RoundedBox>
      </group>
    );
  }
  if (template === "square-wheel/1") return <SquareWheel side={WHEELS[which]} corner={params.corner_mm / 10} mine={mine} line={line} />;
  if (template === "cup-tilt/1") {
    const r = params.radius_mm / 10, h = CUP_HIGH / 2;
    const wall = [[0, -h], [r, -h], [r, h], [r - 0.35, h], [r - 0.35, -h + 0.5], [0, -h + 0.5]].map(([x, y]) => new THREE.Vector2(x, y));
    return <mesh><latheGeometry key={r} args={[wall, 48]} /><Skin mine={mine} /><Edges color={line} threshold={30} /></mesh>;
  }
  if (template === "bottle-roll/1") {
    const r = BOTTLE.r * 100, stack = params.weight_g * 0.025;       // cm; about 2 mm for an 8 g coin
    const glass = [[0, -9], [r, -9], [r, 3], [1.4, 7], [1.4, 10], [0, 10]].map(([x, y]) => new THREE.Vector2(x, y));
    return (
      <group>
        <mesh rotation={[-Math.PI / 2, 0, 0]}><latheGeometry args={[glass, 40]} /><Skin mine={mine} /><Edges color={line} threshold={30} /></mesh>
        <mesh position={[0, 0, 9.05]}><ringGeometry args={[r - 0.35, r, 40]} /><meshBasicMaterial color={line} /></mesh>
        {stack > 0 && <mesh position={[0, -BOTTLE.d * 100, 9 + stack / 2]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[1.25, 1.25, stack, 24]} /><meshStandardMaterial color={ORANGE} /><Edges color={line} threshold={30} /></mesh>}
      </group>
    );
  }
  if (template === "bottle-row/1") {
    const deep = params.depth_mm / 10, cap = 2.6, body = ROW.high - cap;
    return (
      <group>
        <mesh position={[0, -cap / 2, 0]}><boxGeometry args={[deep, body, ROW.wide]} /><Skin mine={mine} /><Edges color={line} /></mesh>
        <mesh position={[0, body / 2, 0]}><cylinderGeometry args={[1.1, 1.1, cap, 24]} /><meshStandardMaterial color={ORANGE} /><Edges color={line} threshold={30} /></mesh>
      </group>
    );
  }
  if (template === "door-slam/1") {
    const wide = DOOR.wide * 100;
    return (
      <group>
        <mesh position={[wide / 2, 100, 0]}><boxGeometry args={[wide, 200, 4]} /><Skin mine={mine} /><Edges color={line} /></mesh>
        <mesh position={[wide - 8, 100, 4]}><sphereGeometry args={[3, 20, 14]} /><meshStandardMaterial color={line} /></mesh>
      </group>
    );
  }
  const turn = (params[TURNS[which]] * Math.PI) / 180;
  return (
    <group rotation={[0, -turn, 0]}>
      {[0, 1, 2, 3].map((n) => {
        const a = (n * Math.PI) / 2;
        return (
          <mesh key={n} position={[FEET * Math.cos(a), LEG / 2, FEET * Math.sin(a)]}>
            <cylinderGeometry args={[1.5, 1.2, LEG, 12]} /><Skin mine={mine} /><Edges color={line} threshold={30} />
          </mesh>
        );
      })}
      <group rotation={[0, Math.PI / 4, 0]}>
        <mesh position={[0, LEG, 0]}><boxGeometry args={[40, 3, 40]} /><Skin mine={mine} /><Edges color={line} /></mesh>
        <mesh position={[0, LEG + 15, -18.5]}><boxGeometry args={[40, 30, 3]} /><Skin mine={mine} /><Edges color={line} /></mesh>
      </group>
    </group>
  );
}

function SquareWheel({ side, corner, mine, line }: { side: number; corner: number; mine: boolean; line: string }) {
  const shape = useMemo(() => {
    const h = side / 2, c = h - corner, s = new THREE.Shape().moveTo(-c, -h);
    if (!corner) return s.lineTo(h, -h).lineTo(h, h).lineTo(-h, h).closePath();
    s.lineTo(c, -h).absarc(c, -c, corner, -Math.PI / 2, 0, false).lineTo(h, c).absarc(c, c, corner, 0, Math.PI / 2, false)
      .lineTo(-c, h).absarc(-c, c, corner, Math.PI / 2, Math.PI, false).lineTo(-h, -c).absarc(-c, -c, corner, Math.PI, 1.5 * Math.PI, false);
    return s;
  }, [side, corner]);
  return (
    <group>
      <mesh position={[0, 0, -1]}><extrudeGeometry args={[shape, { depth: 2, bevelEnabled: false }]} /><Skin mine={mine} /><Edges color={line} threshold={30} /></mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.35, 0.35, 3, 20]} /><meshStandardMaterial color={line} /></mesh>
    </group>
  );
}

function Lane({ template, params, which, track, mine, clock }: {
  template: string; params: Inputs; which: number; track: Track; mine: boolean; clock: RefObject<number>;
}) {
  const thing = useRef<THREE.Group>(null), table = useRef<THREE.Group>(null);
  const chair = template === "wobbly-chair/1", rolls = template === "square-wheel/1";
  const rest = useRef<THREE.Group>(null);
  const from = rolls ? track.frames[0][0] : 0;
  useFrame(() => {
    const f: Frame = track.frames[Math.min(Math.floor(clock.current), track.frames.length - 1)], k = chair ? TALLER : 1;
    thing.current?.position.set(f[0] - from, chair ? (f[1] - 0.4) * k : f[1], f[2]);   // 0.4 cm: the round end of a foot
    thing.current?.quaternion.set(f[3] * k, f[4] * k, f[5] * k, f[6]).normalize();
    rest.current?.children.forEach((one, i) => {
      const o = track.others?.[i], g = o?.[Math.min(Math.floor(clock.current), o.length - 1)];
      if (g) { one.position.set(g[0], g[1], g[2]); one.quaternion.set(g[3], g[4], g[5], g[6]); }
    });
    if (table.current) table.current.rotation.z = (-f[7] * Math.PI) / 180;
  });
  const path = useMemo(() => track.frames.map((f): [number, number, number] => [f[0] - from, f[1], 1.6]), [track, from]);
  const side = SIDE[template] ?? 0, apart = template === "bottle-row/1" ? rowView(0).apart : VIEW[template]?.apart ?? 0;
  return (
    <group position={side ? [(mine ? side : -side) - (template === "door-slam/1" ? 40 : 0), 0, 0] : [0, 0, mine ? apart / 2 : -apart / 2]}>
      <group ref={table}>
        {template === "speed-bump/1" && <Road wide={params.width_mm / 10} />}
        {rolls && <mesh position={[10, -0.6, 0]}><boxGeometry args={[36, 1.2, 4]} /><meshStandardMaterial color={GREY} /><Edges color={INK} /></mesh>}
        {template === "cup-tilt/1" && <mesh position={[0, -0.6, 0]}><boxGeometry args={[23, 1.2, 14]} /><meshStandardMaterial color={GREY} /><Edges color={INK} /></mesh>}
        {template === "bottle-roll/1" && <mesh position={[52, -0.6, 0]}><boxGeometry args={[124, 1.2, 24]} /><meshStandardMaterial color={GREY} /><Edges color={INK} /></mesh>}
        {template === "door-slam/1" && <>
          <mesh position={[40, -1, 35]}><boxGeometry args={[110, 2, 100]} /><meshStandardMaterial color={GREY} /><Edges color={INK} /></mesh>
          {([[-5, 101, 6, 206], [85, 101, 6, 206], [40, 207, 96, 6]] as const).map(([x, y, w, h]) => (
            <mesh key={x + y} position={[x, y, -2]}><boxGeometry args={[w, h, 8]} /><meshStandardMaterial color={GREY} /><Edges color={INK} /></mesh>))}
        </>}
        {template === "bottle-row/1" && <mesh position={[long(params) / 2 + 6, -0.6, 0]}><boxGeometry args={[long(params) + 42, 1.2, 16]} /><meshStandardMaterial color={GREY} /><Edges color={INK} /></mesh>}
        {track.others && <group ref={rest}>{track.others.map((_, i) => <group key={i}><Thing template={template} params={params} which={which} mine={mine} /></group>)}</group>}
        {chair && <ChairFloor which={which} />}
        {track.bends && template === "chai-walk/1" ? <Tea params={params} bends={track.bends} sways={track.frames} clock={clock} mine={mine} />
          : track.bends ? <Pizza curl={params.curl_deg} bends={track.bends} clock={clock} mine={mine} />
          : <group ref={thing}><Thing template={template} params={params} which={which} mine={mine} /></group>}
        {(rolls || template === "speed-bump/1") && <Line points={path} color={mine ? BLUE : INK} lineWidth={1.6} />}
      </group>
    </group>
  );
}

/** Step back on a narrow screen, so the whole scene fits whatever its shape. */
function Fit({ view }: { view: (typeof VIEW)[string] }) {
  const { camera, size } = useThree();
  const far = Math.max(1, (view.wide ?? 1.75) / (size.width / size.height));
  useEffect(() => {
    camera.position.set(...view.from.map((v, i) => view.at[i] + (v - view.at[i]) * far) as [number, number, number]);
    camera.lookAt(...view.at);
  }, [camera, view, far]);
  return null;
}

function Clock({ clock, length, playing }: { clock: RefObject<number>; length: number; playing: boolean }) {
  useFrame((_, seconds) => {
    if (playing) clock.current = clock.current > length + REST ? 0 : clock.current + Math.min(seconds, 0.1) * FPS;
  });
  return null;
}

/** The usual design beside yours, both worked out by the engine in this browser, with the answer in one sentence. */
export default function Stage({ template, params, baseline, unit, higher }: {
  template: string; params: Inputs; baseline: Inputs; unit: string; higher: boolean;
}) {
  const plain = PLAIN[template];
  const [which, setWhich] = useState(plain.start ?? 0);
  const [pair, setPair] = useState<{ tracks: [Track, Track]; params: Inputs; which: number } | null>(null);
  const size = template === "bottle-row/1" ? long : template === "chai-walk/1" ? tall : () => 0;      // some scenes change size with the settings
  const span = Math.max(size(baseline), size(pair?.params ?? params));
  const view = useMemo(() => VIEW[template] ?? (template === "chai-walk/1" ? cupView : rowView)(span), [template, span]);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(true);
  const [playing, setPlaying] = useState(true);
  const clock = useRef(0);
  const key = JSON.stringify(params);

  useEffect(() => setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  useEffect(() => {
    let stale = false;
    setBusy(true);
    const timer = setTimeout(() => {          // wait for the slider to stop
      const mine: Inputs = JSON.parse(key);
      Promise.all([run({ template, params: baseline, which }), run({ template, params: mine, which })])
        .then((tracks) => { if (!stale) { clock.current = 0; setPair({ tracks: tracks as [Track, Track], params: mine, which }); setProblem(""); } })
        .catch(() => { if (!stale) setProblem("The 3D engine did not start on this device. The numbers below still work."); })
        .finally(() => { if (!stale) setBusy(false); });
    }, 200);
    return () => { stale = true; clearTimeout(timer); };
  }, [template, baseline, key, which]);

  const [usual, yours] = pair?.tracks.map((t) => t.value) ?? [0, 0];
  const change = yours - usual, same = Math.abs(change) < (unit === "°" ? 0.3 : 0.2);
  const bottles = unit === "bottles";
  const say = (v: number, more = "") => bottles ? `${Math.abs(v)}${more} bottle${Math.abs(v) === 1 ? "" : "s"}` : `${Math.abs(v).toFixed(1).replace(/\.0$/, "")}${unit === "°" ? "°" : ` ${unit}`}`;
  const word = change < 0 ? plain.less : plain.more, good = change > 0 === higher;
  const length = pair ? Math.max(...pair.tracks.map((t) => t.frames.length)) : 0;
  return (
    <div className="stage" aria-busy={busy}>
      <div className="viewer">
        {pair && !problem && (
          <Canvas dpr={[1, 1.75]} camera={{ position: view.from, fov: view.fov, near: 1, far: 900 }}
            aria-label={`3D simulation. The usual design on the ${SIDE[template] ? "left" : "far side"}, yours in blue.`}>
            <ambientLight intensity={1.5} />
            <directionalLight position={[30, 60, 40]} intensity={1.9} />
            <OrbitControls target={view.at} enablePan={false} enableZoom={false} maxPolarAngle={1.5} />
            <Fit view={view} />
            <Clock clock={clock} length={length} playing={playing} />
            <Lane template={template} params={baseline} which={pair.which} track={pair.tracks[0]} mine={false} clock={clock} />
            <Lane template={template} params={pair.params} which={pair.which} track={pair.tracks[1]} mine clock={clock} />
          </Canvas>
        )}
        <div className="key"><span>Usual</span><span className="mine">Yours</span></div>
        {!pair && !problem && <p className="wait">Starting the physics engine…</p>}
        {problem && <p className="wait" role="status">{problem}</p>}
      </div>
      <div className="row" role="group" aria-label="What to show">
        {plain.cases?.map((name, i) => <button key={name} type="button" className="pill" aria-pressed={i === which} onClick={() => setWhich(i)}>{name}</button>)}
        <span style={{ flex: 1 }} />
        <button type="button" className="mini" onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
        <button type="button" className="mini" onClick={() => { clock.current = 0; setPlaying(true); }}>↻ Again</button>
      </div>
      {pair && (
        <p className="answer" role="status" data-reading={yours.toFixed(2)}>
          <b className={same ? "" : good ? "good" : "bad"}>{same ? "No real difference." : bottles ? `${word}: ${say(change, change < 0 ? " fewer" : " more")} ${plain.reading}.` : `${word}: ${say(change)} ${change < 0 ? "less" : "more"} ${plain.reading}.`}</b>
          {" "}Usual {say(usual)}, yours {say(yours)}.
        </p>
      )}
      <p className="muted">{plain.by ?? "Worked out live in your browser by Rapier, a real physics engine."} {plain.note} Drag to look around.</p>
    </div>
  );
}
