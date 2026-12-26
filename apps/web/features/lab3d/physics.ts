/**
 * Real rigid-body physics in the visitor's browser: Rapier in 3D, the same engine and the same set-ups as engine/src/main.rs.
 * A run is computed whole, then played back, so what you see is what was measured. No React here, so tests can call it.
 * Lengths are centimetres inside the engine; readings are in the challenge's own unit.
 */
import { FLOORS, TURNS, height } from "../workbench/chair";
import { DOUGHS, droop, sag } from "../workbench/pizza";
import { SECONDS, STEPS, climb, sway, waves } from "../workbench/walk";
import { BOTTLE, DOOR, LEANS, ROW, SLOPES, TAPS } from "../workbench/home";

type Rapier = typeof import("@dimforge/rapier3d-compat").default;
type World = InstanceType<Rapier["World"]>;
type Body = ReturnType<World["createRigidBody"]>;
export type Inputs = Record<string, number>;
/** x, y, z and a quaternion for the moving thing, then how far the whole table is tilted, in degrees. */
export type Frame = [number, number, number, number, number, number, number, number];
/** `others` holds the same for any further moving things, such as the rest of a row. `bends` holds, for each frame, the slope along something soft, or the size of each wave in a cup. */
export type Track = { value: number; frames: Frame[]; others?: Frame[][]; bends?: number[][] };

const G = 981;
export const WHEELS = [4, 5, 6], SPEEDS = [100, 150, 200], FRICTIONS = [0.35, 0.5, 0.65];
export const BUMP = 1, TYRE = 1.5, CUP_HIGH = 15, FEET = 25, LEG = 40;   // cm; FEET is the circle the chair stands on

let loading: Promise<Rapier> | null = null;
export function load(): Promise<Rapier> {
  loading ??= import("@dimforge/rapier3d-compat").then(async (m) => {
    const engine = (m.default ?? m) as Rapier;
    await engine.init();
    return engine;
  }).catch((e) => { loading = null; throw e; });   // a dropped connection must not break the next try
  return loading;
}

function world(R: Rapier, step: number): World {
  const w = new R.World({ x: 0, y: -G, z: 0 });
  w.timestep = step;
  w.integrationParameters.normalizedAllowedLinearError = 0.0005;
  return w;
}
const frame = (b: Body, tilt = 0): Frame => {
  const p = b.translation(), r = b.rotation();
  return [p.x, p.y, p.z, r.x, r.y, r.z, r.w, tilt];
};
const floor = (R: Rapier, w: World, friction: number) =>
  w.createCollider(R.ColliderDesc.cuboid(500, 5, 50).setTranslation(0, -5, 0).setFriction(friction));

/** Height of the road, cm. */
export const road = (x: number, wide: number) => (x > 0 && x < wide ? (BUMP / 2) * (1 - Math.cos((2 * Math.PI * x) / wide)) : 0);

function bump(R: Rapier, w: World, p: Inputs, which: number): Track {
  const step = 0.0002, speed = SPEEDS[which], wide = p.width_mm / 10;
  w.timestep = step;
  const from = -10, cell = 0.05, count = Math.floor((wide + 110) / cell);
  const points: number[] = [], faces: number[] = [];
  for (let i = 0; i <= count; i++) {
    const x = from + i * cell, y = road(x, wide);
    points.push(x, y, -5, x, y, 5);
    if (i < count) faces.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  w.createCollider(R.ColliderDesc.trimesh(new Float32Array(points), new Uint32Array(faces), R.TriMeshFlags.FIX_INTERNAL_EDGES)
    .setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min));
  const wheel = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(-5, TYRE, 0).setLinvel(speed, 0, 0)
    .setCanSleep(false).enabledTranslations(true, true, false).lockRotations());
  w.createCollider(R.ColliderDesc.ball(TYRE).setFriction(0), wheel);
  let high = 0;
  const frames: Frame[] = [];
  for (let n = 0; n < Math.floor((wide + 60) / speed / step); n++) {
    w.step();
    const { x, y } = wheel.translation();
    high = Math.max(high, y - TYRE);
    if (n % Math.round(100 / speed / 0.1) === 0 && x < 45) frames.push(frame(wheel));   // even spacing along the road at any speed
  }
  return { value: high * 10, frames };
}

function square(R: Rapier, w: World, p: Inputs, which: number): Track {
  const step = 0.0005, turn = 2, side = WHEELS[which], corner = p.corner_mm / 10, half = side / 2;
  w.timestep = step;
  floor(R, w, 1);
  const start = () => R.RigidBodyDesc.dynamic().setTranslation(0, half, 0).setCanSleep(false).enabledTranslations(true, true, false);
  const wheel = w.createRigidBody(start());
  w.createCollider((corner > 0 ? R.ColliderDesc.roundCuboid(half - corner, half - corner, 1, corner) : R.ColliderDesc.cuboid(half, half, 1))
    .setFriction(1), wheel);
  const axle = w.createRigidBody(start().setAdditionalMass(1).lockRotations());
  const joint = w.createImpulseJoint(R.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), axle, wheel, true);
  (joint as InstanceType<Rapier["RevoluteImpulseJoint"]>).configureMotorVelocity(-turn, 1e6);
  const once = Math.floor((2 * Math.PI) / turn / step);
  let low = Infinity, high = -Infinity;
  const frames: Frame[] = [];
  for (let n = 0; n < 2 * once; n++) {
    w.step();
    if (n < once) continue;
    const { y } = wheel.translation();
    low = Math.min(low, y);
    high = Math.max(high, y);
    if ((n - once) % 33 === 0) frames.push(frame(wheel));
  }
  return { value: (high - low) * 10, frames };
}

function cup(R: Rapier, w: World, p: Inputs, which: number): Track {
  const step = 0.001, friction = FRICTIONS[which];
  w.timestep = step;
  floor(R, w, friction);
  const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, CUP_HIGH / 2, 0).setCanSleep(false));
  w.createCollider(R.ColliderDesc.cylinder(CUP_HIGH / 2, p.radius_mm / 10).setFriction(friction), body);
  const frames: Frame[] = [];
  let slope = 0, value = 0, after = 0;
  for (let n = 0; slope < 60 && after < 700; n++) {
    slope += value ? step * 12 : step;                       // one degree a second until it moves, then faster, so you can see how it goes
    const a = (slope * Math.PI) / 180;
    w.gravity = { x: G * Math.sin(a), y: -G * Math.cos(a), z: 0 };
    w.step();
    const v = body.linvel(), s = body.angvel();
    if (!value && slope > 1 && (Math.hypot(v.x, v.y, v.z) > 0.5 || Math.hypot(s.x, s.y, s.z) > 0.05)) value = slope;
    if (value) after++;
    if (n % (value ? 8 : 120) === 0) frames.push(frame(body, slope));
  }
  return { value: value || 45, frames };
}

/** Height of the chair's floor, cm, at a point given in cm. */
export function ground(which: number, x: number, z: number): number {
  return height(FLOORS[which], (Math.atan2(z, x) * 180) / Math.PI, Math.hypot(x, z) / FEET) / 10;
}

function chair(R: Rapier, w: World, p: Inputs, which: number): Track {
  const step = 0.001, turn = (p[TURNS[which]] * Math.PI) / 180, tip = 0.4, cells = 64, wide = 80;
  w.timestep = step;
  const points: number[] = [], faces: number[] = [];
  for (let i = 0; i <= cells; i++) for (let j = 0; j <= cells; j++) {
    const x = (i / cells - 0.5) * wide, z = (j / cells - 0.5) * wide, a = i * (cells + 1) + j;
    points.push(x, ground(which, x, z), z);
    if (i < cells && j < cells) faces.push(a, a + 1, a + cells + 1, a + 1, a + cells + 2, a + cells + 1);
  }
  w.createCollider(R.ColliderDesc.trimesh(new Float32Array(points), new Uint32Array(faces), R.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(1));
  const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 0, 0).setCanSleep(false).setAngularDamping(4));
  const feet = [0, 1, 2, 3].map((n) => [FEET * Math.cos(turn + (n * Math.PI) / 2), FEET * Math.sin(turn + (n * Math.PI) / 2)]);
  body.setTranslation({ x: 0, y: Math.max(...feet.map(([x, z]) => ground(which, x, z))) + tip, z: 0 }, true);
  for (const [x, z] of feet) w.createCollider(R.ColliderDesc.ball(tip).setTranslation(x, 0, z).setFriction(1).setDensity(1), body);
  w.createCollider(R.ColliderDesc.cuboid(12, 1, 12).setTranslation(0, LEG, 0).setDensity(0.02), body);
  const lift = (n: number) => {      // how far this foot is above the floor under it, mm
    const q = body.rotation(), c = body.translation(), [x, z] = feet[n];
    const tx = 2 * (q.y * z), ty = 2 * (q.z * x - q.x * z), tz = 2 * (-q.y * x);   // rotate (x, 0, z) by q
    const at = [x + q.w * tx + q.y * tz - q.z * ty, q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx];
    return (c.y + at[1] - tip - ground(which, c.x + at[0], c.z + at[2])) * 10;
  };
  const frames: Frame[] = [];
  let value = 0;
  for (let n = 0; n < 4400; n++) {
    // Someone leans on one corner, then another. Between leans it is given time to settle.
    const corner = Math.floor(n / 1100), [x, z] = feet[corner];
    body.resetForces(true);
    body.resetTorques(true);      // a force away from the middle also twists, and that is kept separately
    body.addForceAtPoint({ x: 0, y: n < 300 ? 0 : -body.mass() * G * 0.15, z: 0 }, { x: body.translation().x + x, y: LEG, z: body.translation().z + z }, true);
    w.step();
    if (n % 1100 === 1099) {
      const up = [0, 1, 2, 3].map(lift), free = up.indexOf(Math.max(...up));
      // The engine's ground gives by about 0.2 mm under a foot, which real tiles do not. Take that off, and only that.
      const give = up[(free + 2) % 4] - up[(free + 1) % 4] - up[(free + 3) % 4];
      value = Math.max(value, up[free] + (Math.abs(give) < 0.5 ? give : 0));
    }
    if (n % 16 === 0) frames.push(frame(body));
  }
  return { value, frames };
}

/** Gravity as felt by something standing on a surface that drops towards +x. */
const leaning = (deg: number) => ({ x: G * Math.sin((deg * Math.PI) / 180), y: -G * Math.cos((deg * Math.PI) / 180), z: 0 });
const NONE = { x: 0, y: 0, z: 0 }, UNTURNED = { x: 0, y: 0, z: 0, w: 1 };

function roll(R: Rapier, w: World, p: Inputs, which: number): Track {
  const step = 0.0005, r = BOTTLE.r * 100, d = BOTTLE.d * 100, wall = BOTTLE.mass * 1000, m = p.weight_g, all = wall + m, low = (m * d) / all;
  w.timestep = step;
  w.gravity = leaning(SLOPES[which]);
  floor(R, w, 1);
  // Rolling needs only the round outline, so a ball that can turn one way stands in for the bottle, with the bottle's own mass and balance.
  const spin = wall * (r * r + low * low) + m * (d - low) ** 2;
  const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, r, 0).setCanSleep(false)
    .enabledTranslations(true, true, false));      // locking the turning as well would stop it turning at all
  w.createCollider(R.ColliderDesc.ball(r).setMassProperties(all, { x: 0, y: -low, z: 0 }, { x: spin, y: spin, z: spin }, UNTURNED).setFriction(1), body);
  const frames: Frame[] = [frame(body, SLOPES[which])];
  let value = 0;
  for (let n = 1; n <= 2 / step; n++) {
    w.step();
    value = Math.max(value, body.translation().x);
    if (n % 33 === 0) frames.push(frame(body, SLOPES[which]));
  }
  return { value, frames };
}

function slam(R: Rapier, w: World, p: Inputs, which: number): Track {
  const wide = DOOR.wide * 100, open = (p.open_deg * Math.PI) / 180;
  w.gravity = leaning(LEANS[which]);
  const half = open / 2, post = w.createRigidBody(R.RigidBodyDesc.fixed());
  const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setRotation({ x: 0, y: -Math.sin(half), z: 0, w: Math.cos(half) }).setCanSleep(false));
  // Mass in kg and lengths in cm. The door is a slab as thin as makes no difference.
  const slab = (DOOR.mass * wide ** 2) / 12;
  w.createCollider(R.ColliderDesc.cuboid(wide / 2, 100, 0.1).setTranslation(wide / 2, 100, 0).setSensor(true)
    .setMassProperties(DOOR.mass, NONE, { x: slab, y: slab, z: slab }, UNTURNED), body);
  w.createImpulseJoint(R.JointData.revolute(NONE, NONE, { x: 0, y: 1, z: 0 }), post, body, true);
  const frames: Frame[] = [frame(body, LEANS[which])];
  let value = 0;
  for (let n = 1; n < 20000; n++) {
    w.step();
    const q = body.rotation();
    value = Math.abs(body.angvel().y) * wide;
    if (q.y * q.w >= 0) break;                 // shut
    if (n % 16 === 0) frames.push(frame(body, LEANS[which]));
  }
  frames.push([0, 0, 0, 0, 0, 0, 1, LEANS[which]]);
  return { value, frames };
}

function row(R: Rapier, w: World, p: Inputs, which: number): Track {
  const { high, wide, many, grip } = ROW, deep = p.depth_mm / 10, apart = deep + p.gap_mm / 10, step = 0.0005;
  w.timestep = step;
  floor(R, w, grip);
  const bodies = Array.from({ length: many }, (_, i) => {
    const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(i * apart, high / 2, 0).setCanSleep(false).enabledTranslations(true, true, false));
    w.createCollider(R.ColliderDesc.cuboid(deep / 2, high / 2, wide / 2).setFriction(grip).setRestitution(0), body);
    return body;
  });
  const turn = TAPS[which] / high;             // the tap leaves the first bottle turning about its far bottom edge
  bodies[0].setAngvel({ x: 0, y: 0, z: -turn }, true);
  bodies[0].setLinvel({ x: (turn * high) / 2, y: (turn * deep) / 2, z: 0 }, true);
  const tracks: Frame[][] = bodies.map((b) => [frame(b)]);
  for (let n = 1; n <= 3.5 / step; n++) {
    w.step();
    if (n % 33 === 0) bodies.forEach((b, i) => tracks[i].push(frame(b)));
  }
  const value = bodies.filter((b) => { const q = b.rotation(); return 1 - 2 * (q.x * q.x + q.z * q.z) < Math.cos((3 * Math.PI) / 180); }).length;
  return { value, frames: tracks[0], others: tracks.slice(1) };
}

const RUNS: Record<string, (R: Rapier, w: World, p: Inputs, which: number) => Track> = {
  "speed-bump/1": bump, "square-wheel/1": square, "cup-tilt/1": cup, "wobbly-chair/1": chair,
  "bottle-roll/1": roll, "door-slam/1": slam, "bottle-row/1": row,
};
/** Not rigid, so not Rapier: the slice as a bending beam, with its weight let on bit by bit. Only the last shape is the answer. */
function slice(p: Inputs, which: number): Track {
  const bends = Array.from({ length: 70 }, (_, i) => {
    const on = Math.min(1, i / 55);
    return droop(p.curl_deg, DOUGHS[which] * on * on * (3 - 2 * on), 120);
  });
  return { value: sag(droop(p.curl_deg, DOUGHS[which])), frames: bends.map((): Frame => [0, 0, 0, 0, 0, 0, 1, 0]), bends };
}

/** Also not Rapier: tea in a cup as small waves, solved exactly. Lengths in cm, as everywhere in a picture. */
function walking(p: Inputs, which: number): Track {
  const steps = STEPS[which], each = waves(p, steps), times = Array.from({ length: 60 * SECONDS }, (_, i) => i / 60);
  return { value: climb(p, steps), frames: times.map((t): Frame => [100 * sway(steps, t), 0, 0, 0, 0, 0, 1, 0]), bends: times.map((t) => each.map((f) => 100 * f(t))) };
}

const SOLVED: Record<string, (p: Inputs, which: number) => Track> = { "pizza-flop/1": slice, "chai-walk/1": walking };
export const playable = (template: string) => template in RUNS || template in SOLVED;

export async function simulate(template: string, params: Inputs, which: number): Promise<Track> {
  if (template in SOLVED) return SOLVED[template](params, which);
  const R = await load();
  const w = world(R, 0.001);
  try {
    return RUNS[template](R, w, params, which);
  } finally {
    w.free();
  }
}
