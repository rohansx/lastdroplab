"""Pure score calculation. No database, no rounding: round only when displaying."""
from math import isfinite
from statistics import mean


class Invalid(ValueError):
    pass


def compare(pairs, direction="lower", scale="ratio"):
    """Compare paired baseline/variant readings.

    pairs: [[baseline, variant], ...]. Nothing is discarded; outliers stay in.
    """
    if not pairs:
        raise Invalid("Add at least one baseline and variant pair.")
    for pair in pairs:
        if len(pair) != 2 or any(not isinstance(v, (int, float)) or isinstance(v, bool) for v in pair):
            raise Invalid("Every trial needs both a baseline and a variant reading.")
        if not all(isfinite(v) for v in pair):
            raise Invalid("Readings must be finite numbers.")
        if scale == "ratio" and min(pair) < 0:
            raise Invalid("Readings for this metric cannot be negative.")
    base, new = [p[0] for p in pairs], [p[1] for p in pairs]
    baseline, variant = mean(base), mean(new)
    improvement = baseline - variant if direction == "lower" else variant - baseline
    # A percentage needs a true zero and something to divide by.
    percent = 100 * improvement / baseline if scale == "ratio" and baseline > 0 else None
    return dict(baseline=baseline, variant=variant, improvement=improvement, percent=percent,
                n=len(pairs), spread=[max(base) - min(base), max(new) - min(new)])


def agrees(original, repeat, tolerance=None):
    """Does a repeat's improvement match the original within the protocol's tolerance?"""
    limit = tolerance if tolerance is not None else 0.25 * abs(original)
    return abs(original - repeat) <= limit


def demo():
    r = compare([[12, 7], [10, 8], [11, 6]])
    assert (r["baseline"], r["variant"], r["improvement"]) == (11, 7, 4)
    assert round(r["percent"], 1) == 36.4
    assert compare([[0, 0]])["percent"] is None                     # zero baseline: no division
    assert compare([[60, 54]], scale="interval")["percent"] is None  # decibels: absolute only
    assert compare([[2, 5]], direction="higher")["improvement"] == 3
    for bad in ([], [[1]], [[1, float("nan")]], [[-1, 2]], [[1, "2"]]):
        try:
            compare(bad)
            raise AssertionError(bad)
        except Invalid:
            pass
    assert agrees(4, 3.2) and not agrees(4, 1) and agrees(4, 1, tolerance=3)


if __name__ == "__main__":
    demo()
    print("scoring ok")
