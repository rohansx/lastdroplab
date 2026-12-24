"""Both engines against the known answers, over the whole input range. Needs the built engine and MuJoCo; about a minute."""
import unittest

import run
from run import templates


class Engines(unittest.TestCase):
    def test_every_allowed_input_matches_the_known_answer_in_both_engines(self):
        for template, t in templates.TEMPLATES.items():
            if "engines" not in t:
                continue
            (key, spec), unit = next(iter(t["inputs"].items())), run.MODELS[template][2]
            for value in range(spec["min"], spec["max"] + 1, spec["step"]):
                p = {key: value}
                with self.subTest(template=template, **p):
                    known, a, b = t["formula"](p), run.first(template, p)["values"], run.second(template, p)
                    run.compare(a, known, unit), run.compare(b, known, unit), run.compare(a, b, unit)

    def test_an_answer_names_both_engines(self):
        out = run.run("square-wheel/1", dict(corner_mm=5))
        self.assertEqual([len(p) for p in out["pairs"]], [2, 2, 2])
        for word in ("Rapier", "MuJoCo", "Largest gap"):
            self.assertIn(word, out["detail"])
        self.assertEqual(out["replay"]["case"], "50 mm wheel")
        self.assertEqual({len(f) for track in out["replay"]["frames"] for f in track}, {3})

    def test_disagreement_is_never_a_result(self):
        for bad in ([5.3], [float("nan")]):
            with self.assertRaises(ValueError):
                run.compare([5.0], bad, "mm")
        self.assertRaises(ValueError, run.run, "cup-tilt/1", dict(radius_mm=50))


if __name__ == "__main__":
    unittest.main()
