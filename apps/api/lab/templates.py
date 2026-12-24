"""Reviewed model templates. The registry owns the formula, the input bounds and the baseline; a browser only sends numbers.

A challenge offers "Run model" only when its current protocol names a template here.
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


def describe(name):
    t = TEMPLATES.get(name)
    return t and dict(template=name, **{k: t[k] for k in ("title", "inputs", "baseline", "note")})


def run(name, params):
    """Validate params against the template and return [[baseline, variant], ...], one pair per case."""
    t = TEMPLATES[name]
    if set(params) != set(t["inputs"]):
        raise Invalid("This model takes exactly: " + ", ".join(t["inputs"]) + ".")
    for key, spec in t["inputs"].items():
        v = params[key]
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not isfinite(v):
            raise Invalid(f"{spec['label']} must be a number.")
        if not spec["min"] <= v <= spec["max"]:
            raise Invalid(f"{spec['label']} must be between {spec['min']} and {spec['max']} {spec['unit']}.")
    return [list(pair) for pair in zip(t["formula"](t["baseline"]), t["formula"](params))]
