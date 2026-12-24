"""Reviewed model templates. The registry owns the formula, the input bounds and the baseline; a browser only sends numbers.

A challenge offers "Run model" only when its current protocol names a template here. A template too heavy to run
inside the API lists the compute modes it is qualified for as `modes=("quick",)`; see compute.py. None does yet.
"""
from math import atan, degrees, isfinite


class Invalid(ValueError):
    pass


def _cup(p):
    """Angle at which an empty cup first slides or tips on a slowly tilted surface, at three assumed frictions.

    It slides at atan(mu) and tips at atan(radius / centre height); whichever comes first is the first motion.
    """
    return [degrees(atan(min(mu, p["radius_mm"] / 75))) for mu in (0.35, 0.50, 0.65)]


TEMPLATES = {
    "cup-tilt/1": dict(
        title="Slip or tip", formula=_cup,
        inputs=dict(radius_mm=dict(label="Base radius", unit="mm", min=20, max=50, step=1)),
        baseline=dict(radius_mm=30),
        note="Empty cup, 75 mm centre height, friction 0.35, 0.50 and 0.65. Analytical model only: "
             "it says nothing about a tapped or filled cup."),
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
    return t and dict(template=name, **{k: t[k] for k in ("title", "inputs", "baseline", "note")})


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
            raise Invalid(f"{spec['label']} must be between {spec['min']} and {spec['max']} {spec['unit']}.")
    return t


def run(name, params):
    """Validate params against the template and return [[baseline, variant], ...], one pair per case."""
    t = check(name, params)
    return [list(pair) for pair in zip(t["formula"](t["baseline"]), t["formula"](params))]
