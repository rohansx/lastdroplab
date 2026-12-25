"""The same row of bottles in MuJoCo, to compare with the browser's Rapier: python row-check.py < rapier.json

The input comes from: SWEEP=rapier.json npx playwright test physics -g "every row" (in apps/web)

Reads and prints {"gap,depth": [fallen for each tap]}. See apps/web/features/lab3d/physics.ts, row()."""
import json
import sys
from math import cos, radians

import mujoco

HIGH, WIDE, MANY, GRIP, TAPS = 0.20, 0.08, 8, 0.4, (0.4, 0.6, 0.8)


def fallen(gap: float, deep: float, tap: float) -> int:
    bodies = "".join(f'<body pos="{i * (deep + gap)} 0 {HIGH / 2}"><freejoint/><geom type="box" size="{deep / 2} {WIDE / 2} {HIGH / 2}" density="1000"/></body>'
                     for i in range(MANY))
    model = mujoco.MjModel.from_xml_string(f'''<mujoco><option timestep="0.0005" integrator="implicitfast" cone="elliptic" impratio="10"/>
      <default><geom friction="{GRIP} 0 0" condim="3" solref="0.002 1"/></default>
      <worldbody><geom type="plane" size="9 9 1"/>{bodies}</worldbody></mujoco>''')
    data, turn = mujoco.MjData(model), tap / HIGH
    data.qvel[:6] = turn * HIGH / 2, 0, turn * deep / 2, 0, turn, 0
    mujoco.mj_step(model, data, 7000)
    return sum(data.xmat[i + 1][8] < cos(radians(3)) for i in range(MANY))


if __name__ == "__main__":
    out = {}
    for key in json.load(sys.stdin):
        gap, deep = (float(v) / 1000 for v in key.split(","))
        out[key] = [int(fallen(gap, deep, tap)) for tap in TAPS]
    print(json.dumps(out))
