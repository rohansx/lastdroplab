"""Reviewed model templates. The registry owns the formula, the input bounds and the baseline; a browser only sends numbers.

A challenge offers "Run model" only when its current protocol names a template here. A template too heavy to run
inside the API lists the compute modes it is qualified for as `modes=("quick",)`; see compute.py. One with `engines`
is worked out both ways (see engine/), and its `formula` is the known answer they are tested against.
"""
from math import atan, cos, degrees, exp, isfinite, pi, radians, sin, sqrt, tan, tanh


class Invalid(ValueError):
    pass


def _cup(p):
    """Angle at which an empty cup first slides or tips on a slowly tilted surface, at three assumed frictions.

    It slides at atan(mu) and tips at atan(radius / centre height); whichever comes first is the first motion.
    """
    return [degrees(atan(min(mu, p["radius_mm"] / 75))) for mu in (0.35, 0.50, 0.65)]


def _square_wheel(p):
    """Axle travel, in mm, of 40, 50 and 60 mm square wheels: a flat's height against a rounded corner's."""
    return [(side / 2 - p["corner_mm"]) * (sqrt(2) - 1) for side in (40, 50, 60)]


def _speed_bump(p):
    """Peak rise, in mm, of a light 15 mm wheel meeting a smooth 10 mm bump at 1, 1.5 and 2 m/s.

    The axle follows a curve one wheel radius above the bump and slows by energy conservation. Where the curve falls away
    faster than gravity can follow, it flies on freely."""
    tyre, high, wide, g = 0.015, 0.010, p["width_mm"] / 1000, 9.81
    k, peaks = 2 * pi / wide, []
    for speed in (1, 1.5, 2):
        peak = high
        for i in range(5001):   # up to the crest; past it the wheel is already going down
            x = wide / 2 * i / 5000
            slope, bend = high / 2 * k * sin(k * x), high / 2 * k * k * cos(k * x)
            c = 1 / sqrt(1 + slope * slope)                  # cosine of the slope
            rise = high / 2 * (1 - cos(k * x)) + tyre * (c - 1)
            v2 = speed * speed - 2 * g * rise
            radius = -1 / (bend * c ** 3) + tyre if bend < 0 else 0      # of the axle's path, where it curves down
            if radius and v2 / radius > g * c:
                peak = max(peak, rise + v2 * (slope * c) ** 2 / (2 * g))
                break
        peaks.append(peak * 1000)
    return peaks


# Three made-up smooth floors: waves around the circle the feet stand on, as (waves per turn, height in mm, phase in degrees).
FLOORS = (((1, 3, 20), (2, 1.2, 33)), ((1, 2, 200), (2, 0.9, 315), (3, 0.8, 0)), ((1, 1, 90), (2, 0.7, 160), (6, 0.5, 200)))


def _wobbly_chair(p):
    """How far, in mm, the free foot of a square chair lifts on each floor. Level enough floors only (slopes near 1%).

    Four equal legs fit a plane when the two diagonals average the same height, so the gap is the difference of their sums."""
    def height(floor, deg):
        return sum(mm * cos(radians(k * deg - phase)) for k, mm, phase in floor)
    return [abs(sum((-1) ** foot * height(floor, p[key] + 90 * foot) for foot in range(4)))
            for floor, key in zip(FLOORS, ("turn_a_deg", "turn_b_deg", "turn_c_deg"))]


def _cooling(mouth, wall, warm, room, step=5, ml=200, pour=90, until=60):
    """Minutes for 200 ml of tea poured at 90 °C to reach 60 °C in an open ceramic cup standing on a table.

    Tea and cup share one temperature from the start, so a cold, heavy cup takes its heat out of the tea at once. After
    that it loses heat from the side (convection, radiation) and the top (both of those, and evaporation). SI units."""
    r, w, k = mouth / 2000, wall / 1000, 273.15
    top = pi * r * r
    deep = ml / 1e6 / top
    side = 2 * pi * (r + w) * deep
    clay = pi * ((r + w) ** 2 - r * r) * deep + pi * (r + w) ** 2 * w
    tea_heat, cup_heat = ml / 1e6 * 970 * 4190, clay * 2300 * 850                         # J/K
    vapour = lambda t: 610.94 * exp(17.625 * t / (t + 243.04)) * 0.018015 / (8.314 * (t + k))    # saturated, kg/m3
    t, seconds = (pour * tea_heat + (room + warm) * cup_heat) / (tea_heat + cup_heat), 0
    while t > until:
        gap = t - room
        glow = 0.9 * 5.67e-8 * ((t + k) ** 4 - (room + k) ** 4)
        off_side, off_top = 1.42 * (gap / deep) ** 0.25, 1.32 * (gap / (2 * r)) ** 0.25   # W/m2K, still air
        steam = off_top / (1.1 * 1007 * 0.85 ** (2 / 3)) * (vapour(t) - 0.5 * vapour(room)) * 2.36e6      # half-humid room
        drop = (side * (off_side * gap + glow) + top * (off_top * gap + glow + steam)) * step / (tea_heat + cup_heat)
        seconds += step * min(1, (t - until) / drop)
        t -= drop
    return seconds / 60


def _chai(p):
    return [_cooling(p["mouth_mm"], p["wall_mm"], p["warm_c"], room) for room in (15, 25, 35)]


def _tanker(p):
    """Climb, in mm, at the front wall of a 300 mm tank of water 100 mm deep braked at 0.4, 0.6 and 0.8 m/s2 for 0.5 s.

    Small-wave theory: braking tilts the resting surface, and each sideways wave of the compartment swings about that tilt.
    The climb is averaged over the 25 mm nearest the wall, weighted towards the wall, just as the simulation reads it."""
    long, deep, near, stop, g, modes = 0.3 / (p["dividers"] + 1), 0.1, 0.025, 0.5, 9.81, []
    for n in range(1, 60, 2):
        k = n * pi / long
        read = 2 * (1 - cos(k * near)) / (k * near) ** 2
        modes.append((sqrt(g * k * tanh(k * deep)), 4 * long / (n * pi) ** 2 * read / g))
    def climb(t):
        return sum(tilt * ((cos(w * (t - stop)) if t > stop else 1) - cos(w * t)) for w, tilt in modes)
    highest = max(climb(i / 500) for i in range(751))
    return [1000 * brake * highest for brake in (0.4, 0.6, 0.8)]



def _bowl(p, high=250, long=300, deepest=200, speeds=(0.6, 1.0, 1.3)):
    """Angle, in degrees, between each stream and the surface it hits: 0 grazes, 90 is head-on.

    A stream leaves level, 250 mm above the near edge, and falls freely. The bowl slopes down from there, its slope changing
    evenly towards an upright back wall 300 mm away. Where it would pass 200 mm deep, it has a flat floor."""
    hits = []
    for speed in speeds:
        k, depth, half = 9810 / (2 * (speed * 1000) ** 2), 0, 0.5          # the stream drops k x² mm; half-millimetre steps
        for i in range(int(long / half)):
            lean = radians(p["near_deg"] + (p["far_deg"] - p["near_deg"]) * (i + 0.5) * half / long)
            lower, x = min(deepest, depth + tan(lean) * half), (i + 1) * half
            if k * x * x >= high + lower:
                hits.append(degrees(abs(atan(2 * k * x) - (lean if depth < deepest else 0))))
                break
            depth = lower
        else:
            hits.append(90 - degrees(atan(2 * k * long)))
    return hits


def _bottle(p, bottle=0.3, r=0.035, d=0.022, g=9.81, step=0.002):
    """Furthest an empty bottle rolls, in cm, in two seconds on a 2, 4 and 6 degree slope, with coins taped to its base.

    The wall carries the bottle's mass, r from its axis; the coins are a point d from the axis and start at the bottom.
    One angle describes it all, so this integrates its energy equation. With enough coins, the bottle only rocks."""
    m, out = p["weight_g"] / 1000, []
    for slope in (2, 4, 6):
        s, c = sin(radians(slope)), cos(radians(slope))
        def gain(a, w):
            push = (bottle + m) * g * r * s - m * g * d * sin(a + radians(slope))
            return (push - m * r * d * sin(a) * w * w) / (2 * bottle * r * r + m * (r * r + d * d - 2 * r * d * cos(a)))
        a = w = far = 0
        for _ in range(round(2 / step)):      # midpoint rule
            am, wm = a + w * step / 2, w + gain(a, w) * step / 2
            a, w = a + wm * step, w + gain(am, wm) * step
            far = max(far, a)
        out.append(100 * r * far)
    return out


def _door(p, wide=0.8, g=9.81):
    """Speed of the free edge, in cm/s, as a door shuts by itself from rest, its hinge line 1, 2 and 3 degrees out of upright.

    Energy conservation for an even slab. Its mass cancels out: a heavy door shuts as fast as a light one."""
    return [100 * sqrt(3 * g * wide * sin(radians(lean)) * (1 - cos(radians(p["open_deg"])))) for lean in (1, 2, 3)]


SLOSH = tuple((e, 2 / (e * e - 1)) for e in (1.8412, 5.3314, 8.5363))   # roots of J1', and each wave's share of the climb at the wall


def _walk(p, sway=0.005, damp=0.02, g=9.81):
    """Highest climb of the tea at the wall, in mm, over five seconds of walking at 1.5, 1.9 and 2.3 steps a second.

    Small-wave theory for a round, straight-sided cup that sways 5 mm each way with every step. Each wave across the cup is a
    spring that the steps push; near its own rhythm it builds up. Solved exactly, starting from still tea."""
    r, out = p["mouth_mm"] / 2000, []
    deep = p["tea_ml"] / 1e6 / (pi * r * r)
    for steps in (1.5, 1.9, 2.3):
        w, waves = 2 * pi * steps, []
        for e, part in SLOSH:
            own = sqrt(g * e / r * tanh(e * deep / r))
            push, lag, slow = part * r * own * own * sway * w * w / g, own * own - w * w, damp * own
            size, swing = lag * lag + (2 * slow * w) ** 2, own * sqrt(1 - damp * damp)
            a, b = push * lag / size, -2 * push * slow * w / size
            waves.append((a, b, slow, swing, (-slow * b - a * w) / swing))
        out.append(1000 * max(abs(sum(a * sin(w * t) + b * cos(w * t) + exp(-slow * t) * (c * sin(q * t) - b * cos(q * t))
                                      for a, b, slow, q, c in waves)) for t in (i / 120 for i in range(601))))
    return out


# Weight over stiffness, per cubic metre. Chosen, not measured: held flat, an 18 cm slice of each droops by 7.6, 11.6 and 14.6 cm.
DOUGHS = (2000, 4000, 8000)


def _droop(curl_deg, dough, long=0.18, wide=0.12, thick=0.005, n=180):
    """Slope, in radians, every 1/n of the way from the crust to the tip of a slice held level by its crust.

    A beam that bends as far as it likes, under its own weight. Its width shrinks to nothing at the tip. Curling the crust into
    an arc bends the slice into a cylinder, which stiffens it by the spread of its height: 1 + 12 var / thick^2. The slope at the tip
    is found by halving, until the crust comes out level."""
    half, step = radians(curl_deg) / 2, long / n
    def stiff(z):                                   # z runs from 0 at the tip to 1 at the crust
        a = half * z
        if a < 1e-3:
            return 1
        var = (wide * z / (2 * a)) ** 2 * (0.5 + sin(2 * a) / (4 * a) - (sin(a) / a) ** 2)
        return 1 + 12 * var / thick ** 2
    def bend(moment, z):                            # moment is per unit width of the crust
        return dough * moment / (z * stiff(z))
    low, high, slopes = 0, pi / 2, []
    for _ in range(40):
        slope, moment, slopes = (low + high) / 2, 0, [(low + high) / 2]
        for i in range(n):                          # midpoint rule, from the tip back to the crust
            z, zm = i / n, (i + 0.5) / n
            ms = slope - (bend(moment, z) * step / 2 if i else 0)
            mm = moment + long * z * z / 2 * cos(slope) * step / 2
            slope -= bend(mm, zm) * step
            moment += long * zm * zm / 2 * cos(ms) * step
            slopes.append(slope)
        if slope > 0:
            high = slopes[0]
        else:
            low = slopes[0]
    return slopes[::-1]


def _pizza(p):
    """How far, in mm, the tip hangs below the crust, for a firm, a normal and a floppy slice."""
    out = []
    for dough in DOUGHS:
        s = _droop(p["curl_deg"], dough)
        out.append(180 * sum(sin((a + b) / 2) for a, b in zip(s, s[1:])) / (len(s) - 1))
    return out


# Bottles left lying or leaning in a row of eight, worked out ahead in Rapier: one line per depth, then for each gap of 10, 30 ... 210 mm
# one digit per tap. Remade by e2e/physics.spec.ts. MuJoCo (engine/row-check.py) gives the same in 52 of the 55 settings.
ROW = {
    30: "011888888888888888888888888888111",
    40: "000028188888888888888888888888111",
    50: "000001008088088088088088088011011",
    60: "000000000008088088088088088011011",
    70: "000000000000012028088088012011011",
}


def _row(p):
    at = 3 * round((p["gap_mm"] - 10) / 20)
    return [int(n) for n in ROW[p["depth_mm"]][at:at + 3]]


TEMPLATES = {
    "cup-tilt/1": dict(
        title="Slip or tip", formula=_cup,
        inputs=dict(radius_mm=dict(label="Base radius", unit="mm", min=20, max=50, step=1)),
        baseline=dict(radius_mm=30),
        note="Empty cup, 75 mm centre height, friction 0.35, 0.50 and 0.65. Analytical model only: "
             "it says nothing about a tapped or filled cup."),
    "wobbly-chair/1": dict(
        title="Turn the chair", formula=_wobbly_chair,
        inputs={f"turn_{f}_deg": dict(label=f"Turn on floor {f.upper()}", unit="°", min=0, max=90, step=1) for f in "abc"},
        baseline=dict(turn_a_deg=0, turn_b_deg=0, turn_c_deg=0),
        note="A rigid square chair with four equal legs, on three made-up floors that are uneven but smooth. "
             "It says nothing about steps, tile edges, soft ground or a chair with one short leg."),
    "chai-cooling/1": dict(
        title="Cooling chai", formula=_chai,
        inputs=dict(mouth_mm=dict(label="Width inside", unit="mm", min=50, max=100, step=2),
                    wall_mm=dict(label="Wall thickness", unit="mm", min=1, max=8, step=1),
                    warm_c=dict(label="Warm the cup first, above room temperature", unit="°C", min=0, max=50, step=5)),
        baseline=dict(mouth_mm=80, wall_mm=4, warm_c=0),
        note="200 ml of tea poured at 90 °C into an open, straight-sided ceramic cup, in still rooms at 15, 25 and 35 °C. "
             "It leaves out lids, handles, double walls, draughts, milk skin and sipping."),
    "splash-bowl/1": dict(
        title="Shape the bowl", formula=_bowl,
        inputs=dict(near_deg=dict(label="Slope at the front", unit="°", min=0, max=70, step=5),
                    far_deg=dict(label="Slope at the back", unit="°", min=0, max=70, step=5)),
        baseline=dict(near_deg=0, far_deg=0),
        note="Three water streams leaving level at 0.6, 1.0 and 1.3 m/s, 250 mm above a bowl 300 mm long and at most 200 mm deep. "
             "It works out only the angle at which each one first lands. It does not compute the splash, and it leaves out "
             "standing water, drips, side walls and anything solid."),
    "bottle-roll/1": dict(
        title="Rolling bottle", formula=_bottle,
        inputs=dict(weight_g=dict(label="Coins taped to its base", unit="g", min=0, max=100, step=5)),
        baseline=dict(weight_g=0),
        note="An empty 300 g bottle 70 mm across, all its mass in the wall, let go from rest with the coins at the bottom, "
             "their middle 22 mm from the centre of the base. It rolls without slipping on a flat slope. It leaves out liquid inside, labels, dents and draughts."),
    "door-slam/1": dict(
        title="Self-closing door", formula=_door,
        inputs=dict(open_deg=dict(label="How far open you leave it", unit="°", min=30, max=90, step=5)),
        baseline=dict(open_deg=90),
        note="A door 80 cm wide that swings shut because its hinges lean by 1, 2 or 3 degrees. It leaves out wind, hinge friction, "
             "the cushion of air and the latch."),
    "chai-walk/1": dict(
        title="Chai on the move", formula=_walk,
        inputs=dict(mouth_mm=dict(label="Width inside", unit="mm", min=50, max=90, step=5),
                    tea_ml=dict(label="Tea in it", unit="ml", min=150, max=300, step=10)),
        baseline=dict(mouth_mm=80, tea_ml=200),
        note="A round, straight-sided cup that sways 5 mm forwards and back with every step, for five seconds at 1.5, 1.9 and 2.3 steps a second. "
             "The sway and the drag on the waves (2% of critical) are assumed, not measured. It spills if the climb is more than the room "
             "left above the tea. This is a small-wave theory, so it is rough for wide cups with little tea, where real tea swirls and breaks. "
             "It leaves out side-to-side sway, your wrist steadying the cup, bumps, lids and thick or frothy drinks."),
    "pizza-flop/1": dict(
        title="Drooping slice", formula=_pizza,
        inputs=dict(curl_deg=dict(label="How much you curl the crust", unit="°", min=0, max=120, step=10)),
        baseline=dict(curl_deg=0),
        note="A plain slice 18 cm long, 12 cm wide at the crust and 5 mm thick, held level by its crust and curled into an even arc. "
             "The firm, normal and floppy slices are defined by how far they droop when flat: 7.6, 11.6 and 14.6 cm. It leaves out "
             "sliding cheese, heavy toppings, a crease, and the curl opening up under the weight."),
    "bottle-row/1": dict(
        title="Row of bottles", formula=_row,
        inputs=dict(gap_mm=dict(label="Gap between bottles", unit="mm", min=10, max=210, step=20),
                    depth_mm=dict(label="Bottle depth, along the row", unit="mm", min=30, max=70, step=10)),
        baseline=dict(gap_mm=70, depth_mm=40),
        note="Eight full, stiff, box-shaped bottles 200 mm tall that do not bounce, on a shelf with friction 0.4. A tap sets the top of the first one moving "
             "at 40, 60 or 80 cm/s. Worked out ahead in Rapier. A second engine, MuJoCo, gives the same count in 52 of the 55 settings. "
             "The other 3 have wide gaps of 170 or 190 mm, so take those as rough. Thin and deep bottles start at the same speed here, though a real tap would move a heavier one less. "
             "It leaves out half-empty bottles, round ones and wet shelves."),
    "square-wheel/1": dict(
        title="Rolling square", formula=_square_wheel, modes=("quick",), engines="Rapier and MuJoCo",
        inputs=dict(corner_mm=dict(label="Corner rounding", unit="mm", min=0, max=14, step=1)),
        baseline=dict(corner_mm=0),
        note="Rigid 40, 50 and 60 mm wheels turned slowly on a flat, grippy track. It leaves out speed, bouncing, "
             "soft tyres and slipping."),
    "speed-bump/1": dict(
        title="Car over a bump", formula=_speed_bump, modes=("quick",), engines="Rapier and MuJoCo",
        inputs=dict(width_mm=dict(label="Bump length along the road", unit="mm", min=120, max=300, step=10)),
        baseline=dict(width_mm=120),
        note="One light, rigid 15 mm radius wheel under a toy car, crossing a smooth 10 mm high bump at 1, 1.5 and 2 m/s. "
             "It leaves out suspension, a second axle and friction, and says nothing about real roads."),
    "tanker/1": dict(
        title="Braking tank", formula=_tanker, modes=("quick",), engines="Salva and wave theory",
        inputs=dict(dividers=dict(label="Dividers across the tank", unit="", min=0, max=4, step=1)),
        baseline=dict(dividers=0),
        note="A 300 mm long tank of water 100 mm deep, stopping from 0.2, 0.3 and 0.4 m/s in half a second. Dividers are thin, "
             "full height and watertight. It leaves out bends, holes in dividers, splashes and the pull of the walls on the water."),
}


# Drawing templates the Sketch Engine can render, with each parameter's allowed range.
# Mirrors TEMPLATES in apps/web/features/sketch/scene.ts. A scene is data only: it can never carry markup or a URL.
SCENES = {
    "paper-dart": (1, dict(launchDeg=(0, 35))), "pendulum": (1, dict(angleDeg=(0, 60))),
    "spoon-splash": (1, {}), "chai-biscuit": (1, {}), "cup-tilt": (1, {}), "fan-blades": (1, {}), "square-wheel": (1, {}),
}
_SCENE_KEYS = {"schemaVersion", "template", "templateVersion", "styleVersion", "seed", "params", "mode"}


def _number(v):
    return not isinstance(v, bool) and isinstance(v, (int, float)) and isfinite(v)


def check_scene(scene):
    """Return the scene if it names a registered template with every value in range. Raise Invalid otherwise."""
    if not isinstance(scene, dict) or set(scene) != _SCENE_KEYS:
        raise Invalid("A drawing must have exactly: " + ", ".join(sorted(_SCENE_KEYS)) + ".")
    known = SCENES.get(scene["template"]) if isinstance(scene["template"], str) else None
    if not known:
        raise Invalid("That drawing template is not registered.")
    version, ranges = known
    if (scene["schemaVersion"], scene["styleVersion"], scene["templateVersion"], scene["mode"]) != (1, 1, version, "preview"):
        raise Invalid("That drawing version is not supported.")
    if type(scene["seed"]) is not int or not 1 <= scene["seed"] <= 9999:
        raise Invalid("A drawing seed is a whole number from 1 to 9999.")
    params = scene["params"]
    if not isinstance(params, dict) or set(params) != set(ranges):
        raise Invalid("This drawing takes exactly: " + (", ".join(ranges) or "no values") + ".")
    for key, (low, high) in ranges.items():
        if not _number(params[key]) or not low <= params[key] <= high:
            raise Invalid(f"{key} must be a number from {low} to {high}.")
    return scene


def describe(name):
    t = TEMPLATES.get(name)
    return t and dict(template=name, engines=t.get("engines", ""), modes=t.get("modes", ()),
                      **{k: t[k] for k in ("title", "inputs", "baseline", "note")})


def check(name, params):
    """Return the template if params fit it. Raise Invalid otherwise."""
    t = TEMPLATES[name]
    if set(params) != set(t["inputs"]):
        raise Invalid("This model takes exactly: " + ", ".join(t["inputs"]) + ".")
    for key, spec in t["inputs"].items():
        v = params[key]
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not isfinite(v):
            raise Invalid(f"{spec['label']} must be a number.")
        if not spec["min"] <= v <= spec["max"]:
            raise Invalid(f"{spec['label']} must be between {spec['min']} and {spec['max']} {spec['unit']}.".replace(" .", "."))
        if (v - spec["min"]) % spec["step"]:
            raise Invalid(f"{spec['label']} goes up in steps of {spec['step']}.")
    return t


def run(name, params):
    """Validate params against the template and return [[baseline, variant], ...], one pair per case."""
    t = check(name, params)
    return [list(pair) for pair in zip(t["formula"](t["baseline"]), t["formula"](params))]
