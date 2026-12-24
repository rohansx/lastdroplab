"use client";
import { Edges, OrbitControls, OrthographicCamera } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import TapFigure from "../../components/TapFigure";

// All geometry is in metres with Y up. The origin is the spoon pivot at the centre of the bowl.
const DIM = { nozzle: 0.09, bowlLength: 0.05, bowlWidth: 0.036, handle: 0.13, basin: 0.24, stream: 0.008 };
const INK = "#152d42";   // the outline colour of the flat illustrations, so both views read as one drawing
const mm = (m: number) => Math.round(m * 1000) + " mm";
const VIEWS: Record<string, [number, number, number]> = {
  Iso: [0.6, 0.5, 0.6], Top: [0, 1, 0.0001], Side: [1, 0, 0], Front: [0, 0, 1],
};
const metal = { color: "#dbe7ef", metalness: 0.35, roughness: 0.35 };

function Spoon({ tilt, ghost = false }: { tilt: number; ghost?: boolean }) {
  const material = ghost
    ? <meshBasicMaterial color="#152d42" wireframe transparent opacity={0.25} />
    : <meshStandardMaterial {...metal} side={THREE.DoubleSide} />;
  return (
    <group rotation={[0, 0, THREE.MathUtils.degToRad(tilt)]}>
      {/* Bowl: the lower half of a sphere, squashed into a spoon shape */}
      <mesh scale={[DIM.bowlLength / 2, 0.009, DIM.bowlWidth / 2]}>
        <sphereGeometry args={[1, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        {material}
      </mesh>
      <mesh position={[DIM.bowlLength / 2 + DIM.handle / 2 - 0.004, 0.002, 0]}>
        <boxGeometry args={[DIM.handle, 0.003, 0.009]} />
        {material}
        {!ghost && <Edges color={INK} threshold={30} />}
      </mesh>
    </group>
  );
}

function Scene({ tilt, compare }: { tilt: number; compare: boolean }) {
  return (
    <>
      <ambientLight intensity={1.1} />
      <directionalLight position={[0.4, 0.8, 0.5]} intensity={2.2} />
      {/* Fixed tap: spout, nozzle and the falling stream */}
      <mesh position={[-0.06, DIM.nozzle + 0.03, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.014, 0.014, 0.12, 24]} />
        <meshStandardMaterial {...metal} />
        <Edges color={INK} threshold={30} />
      </mesh>
      <mesh position={[0, DIM.nozzle + 0.012, 0]}>
        <cylinderGeometry args={[0.017, 0.015, 0.04, 24]} />
        <meshStandardMaterial {...metal} />
        <Edges color={INK} threshold={30} />
      </mesh>
      <mesh position={[0, DIM.nozzle / 2 - 0.006, 0]}>
        <cylinderGeometry args={[DIM.stream / 2, DIM.stream / 2 + 0.001, DIM.nozzle, 16]} />
        <meshStandardMaterial color="#47bcff" transparent opacity={0.8} />
      </mesh>
      <Spoon tilt={tilt} />
      {compare && tilt !== 0 && <Spoon tilt={0} ghost />}
      {/* Basin, and a height guide beside the stream */}
      <mesh position={[0.03, -0.035, 0]}>
        <cylinderGeometry args={[DIM.basin / 2, DIM.basin / 2 - 0.025, 0.035, 48, 1, true]} />
        <meshStandardMaterial color="#ffffff" side={THREE.DoubleSide} />
        <Edges color={INK} threshold={30} />
      </mesh>
      <mesh position={[0.03, -0.052, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[DIM.basin / 2 - 0.025, 48]} />
        <meshStandardMaterial color="#f1f7fb" />
      </mesh>
      {[0, DIM.nozzle].map((y) => (
        <mesh key={y} position={[-0.035, y, 0]}>
          <boxGeometry args={[0.012, 0.0012, 0.0012]} />
          <meshBasicMaterial color={INK} />
        </mesh>
      ))}
      <mesh position={[-0.035, DIM.nozzle / 2, 0]}>
        <boxGeometry args={[0.0012, DIM.nozzle, 0.0012]} />
        <meshBasicMaterial color={INK} />
      </mesh>
      <axesHelper args={[0.03]} />
    </>
  );
}

function webglWorks() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

export default function Viewer({ angle, onAngle, onClose }: {
  angle: number; onAngle: (angle: number) => void; onClose: () => void;
}) {
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const [problem, setProblem] = useState("");
  const [compare, setCompare] = useState(true);
  const [split, setSplit] = useState(false);
  const [pose, setPose] = useState({ position: VIEWS.Iso, zoom: 1500 });   // where the second view starts: wherever the first one is
  const [front, setFront] = useState<"a" | "b">("b");   // on a phone, one of the two shows at a time
  const second = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (!webglWorks()) setProblem("This device cannot show 3D here.");
    else if (saver && attempt === 0) setProblem("Data saver is on, so the 3D model was not loaded.");
    else setProblem("");
  }, [attempt]);

  // Both views always share one camera position and zoom, so any difference on screen is a real difference in shape.
  function follow(from: typeof controls, to: typeof controls) {
    const [a, b] = [from.current?.object as THREE.OrthographicCamera | undefined, to.current?.object as THREE.OrthographicCamera | undefined];
    if (!a || !b || (a.position.distanceToSquared(b.position) < 1e-12 && a.zoom === b.zoom)) return;
    b.position.copy(a.position);
    b.zoom = a.zoom;
    b.updateProjectionMatrix();
    to.current?.update();
  }

  function toggleSplit() {
    const camera = controls.current?.object as THREE.OrthographicCamera | undefined;
    if (camera) setPose({ position: camera.position.toArray(), zoom: camera.zoom });
    setSplit(!split);
  }

  // Moves the camera around the fixed target, so the model keeps its scale and position.
  function orbit(view?: [number, number, number], turn = 0, zoom = 1) {
    const c = controls.current;
    if (!c) return;
    const camera = c.object as THREE.OrthographicCamera;
    if (view) camera.position.set(...view);
    camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * zoom, 700, 6000);
    camera.updateProjectionMatrix();
    c.update();
  }

  const dimensions = (
    <dl className="kv">
      <dt>Spoon tilt</dt><dd>{angle}° about the bowl centre (the origin)</dd>
      <dt>Nozzle height</dt><dd>{mm(DIM.nozzle)} above the bowl</dd>
      <dt>Bowl</dt><dd>{mm(DIM.bowlLength)} × {mm(DIM.bowlWidth)}, handle {mm(DIM.handle)}</dd>
      <dt>Stream</dt><dd>{mm(DIM.stream)} wide · basin {mm(DIM.basin)} across</dd>
    </dl>
  );

  const canvas = (tilt: number, ref: typeof controls, onChange: () => void, start = { position: VIEWS.Iso, zoom: 1500 }) => (
    <div className="viewer">
      <Canvas key={attempt} frameloop="demand" dpr={[1, 1.5]}
        aria-label={`3D model of a tap and a spoon tilted ${tilt} degrees. Dimensions are listed below.`}
        onCreated={({ gl }) => gl.domElement.addEventListener("webglcontextlost", () => setProblem("The 3D view stopped working."))}>
        <OrthographicCamera makeDefault position={start.position} zoom={start.zoom} near={-5} far={5} />
        <OrbitControls ref={ref} target={[0.03, 0.035, 0]} enablePan={false} minZoom={700} maxZoom={6000} onChange={onChange} />
        <Scene tilt={tilt} compare={compare && !split} />
      </Canvas>
    </div>
  );

  if (problem) {
    return (
      <>
        <TapFigure angle={angle} onAngle={onAngle} caption="Flat view · illustration only" />
        <p role="status">{problem} Everything you entered is still here.</p>
        <div className="row">
          <button type="button" onClick={() => setAttempt(attempt + 1)}>Retry 3D</button>
          <button type="button" className="plain" onClick={onClose}>Close</button>
        </div>
        {dimensions}
      </>
    );
  }
  return (
    <>
      {split && (
        <div className="row ab" role="group" aria-label="Which design to show">
          <button type="button" className="mini" aria-pressed={front === "a"} onClick={() => setFront("a")}>A: baseline</button>
          <button type="button" className="mini" aria-pressed={front === "b"} onClick={() => setFront("b")}>B: your design</button>
        </div>
      )}
      <div className={split ? `views show-${front}` : undefined}>
        {split && (
          <figure className="a">
            {canvas(0, second, () => follow(second, controls), pose)}
            <figcaption className="muted">A: baseline, 0°</figcaption>
          </figure>
        )}
        <figure className="b" style={{ margin: 0 }}>
          {canvas(angle, controls, () => follow(controls, second))}
          {split && <figcaption className="muted">B: your design, {angle}°. A drawing, not a measured result</figcaption>}
        </figure>
      </div>
      <div className="row" style={{ margin: "10px 0" }} role="group" aria-label="3D view controls">
        {Object.entries(VIEWS).map(([name, position]) => (
          <button key={name} type="button" className="mini" onClick={() => orbit(position)}>{name === "Iso" ? "Reset" : name}</button>
        ))}
        <button type="button" className="mini" aria-label="Rotate left" onClick={() => orbit(undefined, -0.3)}>⟲</button>
        <button type="button" className="mini" aria-label="Rotate right" onClick={() => orbit(undefined, 0.3)}>⟳</button>
        <button type="button" className="mini" aria-label="Zoom in" onClick={() => orbit(undefined, 0, 1.25)}>＋</button>
        <button type="button" className="mini" aria-label="Zoom out" onClick={() => orbit(undefined, 0, 0.8)}>－</button>
        <button type="button" className="mini" aria-pressed={split} onClick={toggleSplit}>Side by side</button>
        {!split && <button type="button" className="mini" aria-pressed={compare} onClick={() => setCompare(!compare)}>Baseline ghost</button>}
        <button type="button" className="mini plain" onClick={onClose}>Flat view</button>
      </div>
      <p className="muted">
        Drag to orbit, pinch or scroll to zoom. The model shows geometry only: changing the tilt redraws the spoon,
        it does not predict the splash.
      </p>
      {dimensions}
    </>
  );
}
