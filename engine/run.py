#!/usr/bin/env python3
"""Run one engine model two independent ways and answer only if they agree: Rapier against MuJoCo for solid things,
Salva against small-wave theory for water.

    echo '{"template": "square-wheel/1", "params": {"corner_mm": 5}}' | python3 engine/run.py

Needs the built engine beside this file (`cargo build --release` in engine/) and `pip install mujoco==4.2.0`.
The two ways share the inputs and nothing else. The limits below were set before either was first run.
"""
import json
import subprocess
import sys
from math import cos, pi, radians, sin
from pathlib import Path

import mujoco
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "apps" / "api" / "lab")]   # beside this file in an image, or in the repo
import templates  # noqa: E402

BINARY = next((p for p in (HERE / "lab-engine", HERE / "target" / "release" / "lab-engine") if p.exists()), None)
SHOWN = {"square-wheel/1": "50 mm wheel", "speed-bump/1": "2 m/s", "tanker/1": "The stop from 0.4 m/s"}   # the case whose motion main.rs keeps
LIMIT = {"mm": (0.2, 0.02), "°": (0.5, 0), "tanker/1": (2, 0.15)}   # largest gap allowed: this much, or this share of the value
STEP = {"square-wheel/1": 0.0002, "speed-bump/1": 0.0001, "cup-tilt/1": 0.001}
# Lengths are in decimetres, so gravity is 98.1. Stiff, critically damped contacts: objects sink in by microns.
SCENE = """<mujoco><option timestep="{step}" gravity="0 0 -98.1" integrator="implicitfast" cone="elliptic"
  impratio="{impratio}" noslip_iterations="{noslip}"/><default><geom solref="{soft} 1" solimp="0.99 0.999 0.0001"
  condim="{condim}" friction="{friction} 0 0"/></default>{asset}<worldbody>{world}</worldbody>{extra}</mujoco>"""


def scene(template, friction, world, asset="", extra="", condim=3, impratio=10, noslip=0):
    step = STEP[template]
    model = mujoco.MjModel.from_xml_string(SCENE.format(
        step=step, soft=2 * step + 1e-9, friction=friction, world=world, asset=asset, extra=extra, condim=condim,
        impratio=impratio, noslip=noslip))
    return model, mujoco.MjData(model)


def square_wheel(side, p):
    half, corner, turn = side / 200, p["corner_mm"] / 100, 2.0
    flat = half - corner
    parts = f'<geom type="box" size="{half} .1 {flat}" mass=".5"/><geom type="box" size="{flat} .1 {half}" mass=".5"/>'
    if corner:
        parts += "".join(f'<geom type="cylinder" size="{corner} .1" pos="{x} 0 {z}" euler="90 0 0" mass=".1"/>'
                         for x in (-flat, flat) for z in (-flat, flat))
    model, data = scene("square-wheel/1", 1, f'''<geom type="plane" size="20 20 1"/><body pos="0 0 {half}">
      <joint type="slide" axis="1 0 0"/><joint type="slide" axis="0 0 1"/><joint name="axle" axis="0 1 0"/>{parts}</body>''',
      extra='<actuator><velocity joint="axle" kv="1000"/></actuator>')
    data.ctrl[0], once = turn, int(2 * pi / turn / model.opt.timestep)
    mujoco.mj_step(model, data, once)
    heights = []
    for _ in range(once):
        mujoco.mj_step(model, data)
        heights.append(data.qpos[1])
    return (max(heights) - min(heights)) * 100


def speed_bump(speed, p):
    width, tyre, high, cell = p["width_mm"] / 100, .15, .1, .005
    count = round((width + 12) / cell) // 2 * 2 + 1          # the road is centred on x = 0, with the bump in the middle
    half = (count - 1) * cell / 2
    x = np.linspace(-half, half, count)
    road = np.where(abs(x) < width / 2, (1 + np.cos(2 * pi * x / width)) / 2, 0)
    model, data = scene("speed-bump/1", 0, f'''<geom type="hfield" hfield="road"/>
      <body pos="{-width / 2 - .5} 0 {tyre}"><joint type="slide" axis="1 0 0"/><joint type="slide" axis="0 0 1"/>
      <geom type="sphere" size="{tyre}" mass="1"/></body>''',
      asset=f'<asset><hfield name="road" nrow="2" ncol="{count}" size="{half} 1 {high} 1"/></asset>', condim=1)
    model.hfield_data[:] = np.tile(road, 2)
    data.qvel[0] = speed * 10
    peak = 0
    for _ in range(int((width + 5.5) / (speed * 10) / model.opt.timestep)):
        mujoco.mj_step(model, data)
        peak = max(peak, data.qpos[1])
    return peak * 100


def cup_tilt(friction, p):
    model, data = scene("cup-tilt/1", friction, f'''<geom type="plane" size="20 20 1"/><body pos="0 0 .75"><freejoint/>
      <geom type="cylinder" size="{p["radius_mm"] / 100} .75" mass="1"/></body>''', noslip=20)
    for n in range(int(45 / model.opt.timestep)):
        slope = n * model.opt.timestep
        model.opt.gravity[:] = 98.1 * sin(radians(slope)), 0, -98.1 * cos(radians(slope))
        mujoco.mj_step(model, data)
        if slope > 1 and (np.linalg.norm(data.qvel[:3]) > .05 or np.linalg.norm(data.qvel[3:]) > .05):
            return slope
    return 45


MODELS = {"square-wheel/1": (square_wheel, (40, 50, 60), "mm"), "speed-bump/1": (speed_bump, (1, 1.5, 2), "mm"),
          "cup-tilt/1": (cup_tilt, (.35, .5, .65), "°")}


def second(template, params):
    if template not in MODELS:
        return templates.TEMPLATES[template]["formula"](params)
    model, cases, _ = MODELS[template]
    return [float(model(case, params)) for case in cases]


def first(template, params):
    done = subprocess.run([BINARY], input=json.dumps(dict(template=template, params=params)), capture_output=True, text=True,
                          timeout=100)
    if done.returncode:
        raise ValueError(done.stderr.strip()[:200] or "The engine stopped without an answer.")
    return json.loads(done.stdout)


def compare(a, b, unit, limit=None):
    """Largest gap between two lists of readings. Raise if any reading is further apart than its limit."""
    floor, share = limit or LIMIT[unit]
    for x, y in zip(a, b, strict=True):
        if not abs(x - y) <= max(floor, share * abs(y)):   # written so that a NaN fails too
            raise ValueError(f"The two methods disagree ({x:.2f} and {y:.2f} {unit}), so there is no result.")
    return max(abs(x - y) for x, y in zip(a, b))


def run(template, params):
    t, solid = templates.check(template, params), template in MODELS
    unit = MODELS[template][2] if solid else "mm"
    floor, share = limit = LIMIT[unit if solid else template]
    base, new = first(template, t["baseline"]), first(template, params)
    checks = [second(template, t["baseline"]), second(template, params)]
    gap = max(compare(base["values"], checks[0], unit, limit), compare(new["values"], checks[1], unit, limit))
    pairs = [[round(b, 3), round(v, 3)] for b, v in zip(base["values"], new["values"])]
    other = ", ".join(f"{b:.2f} → {v:.2f}" for b, v in zip(*checks))
    check = f"MuJoCo {mujoco.__version__} ({STEP[template] * 1000:g} ms steps)" if solid else "Small-wave theory"
    detail = (f"Readings from {base['engine']} ({base['step_ms']:g} ms steps). {check} got {other} {unit}. Largest gap {gap:.2f} {unit}, "
              f"limit {floor:g} {unit}{f' or {share:.0%}' if share else ''}.")
    out = dict(pairs=pairs, detail=detail)
    if template in SHOWN:
        out["replay"] = dict(case=SHOWN[template], frame_ms=new["frame_ms"], frames=[base["frames"], new["frames"]])
    return out


if __name__ == "__main__":
    try:
        job = json.load(sys.stdin)
        out = run(job["template"], job["params"])
    except Exception as problem:
        out = {"error": str(problem)[:300] or type(problem).__name__}
    print(json.dumps(out))
