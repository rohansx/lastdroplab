# Last Drop Engine

Small rigid-body experiments, simulated twice: in [Rapier](https://rapier.rs) (Rust, `src/main.rs`) and in [MuJoCo](https://mujoco.org) (`run.py`). `run.py` answers only if the two agree.

```sh
cd engine && cargo test && cargo build --release
pip install mujoco==4.2.0
echo '{"template": "square-wheel/1", "params": {"corner_mm": 5}}' | python run.py
python -m unittest test_engine      # both engines against the known answers, over the whole input range
```

To run simulations from a site of your own, start the worker with `LDL_ENGINE="python /path/to/engine/run.py"` and give the two compute budgets a value.

| Model | What it computes | Known answer it is tested against |
|---|---|---|
| `square-wheel/1` | Axle travel of 40, 50 and 60 mm wheels with rounded corners | Geometry: (half the side − rounding) × (√2 − 1) |
| `speed-bump/1` | Peak rise of a light wheel over a 10 mm bump at 1, 1.5 and 2 m/s | Energy conservation, then free flight |
| `cup-tilt/1` | Slope at which a cylinder first slides or tips | atan(min(friction, radius ÷ 75 mm)) |

Limits, set before either engine was first run: 0.2 mm or 2%, whichever is larger, and 0.5° for angles.

An answer also carries a replay: the motion of the 50 mm wheel, or of the bump at 2 m/s, from the same Rapier run as the reading. The site plays it back to scale.

The wheel is turned by a motor on an axle. Limiting the wheel's own rotation to one axis made Rapier lose its grip on the track: it spun on the spot, and the bounce alone did not show it. A test now checks that one turn covers one perimeter.

**Known gaps.** The cup is a check only and the site does not offer it as a simulation: its formula is free, and at a 50 mm radius with friction 0.65 MuJoCo moves about 2.5° early, so that case returns no answer. Rapier also loses the flats of a rounded wheel when they are under about 8 mm, which the allowed inputs never reach.
