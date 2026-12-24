# Last Drop Engine

Small experiments, each worked out twice. Solid things run in [Rapier](https://rapier.rs) (Rust, `src/main.rs`) and in [MuJoCo](https://mujoco.org) (`run.py`). Water runs as particles in [Salva](https://github.com/dimforge/salva) (Rust, `src/water.rs`) and is checked against small-wave theory. `run.py` answers only if the two agree.

```sh
cd engine && cargo test && cargo build --release
pip install mujoco==4.2.0
echo '{"template": "square-wheel/1", "params": {"corner_mm": 5}}' | python run.py
python -m unittest test_engine      # every simulation against its known answer, over the whole input range
```

To run simulations from a site of your own, start the worker with `LDL_ENGINE="python /path/to/engine/run.py"` and give the two compute budgets a value.

| Model | What it computes | Known answer it is tested against |
|---|---|---|
| `square-wheel/1` | Axle travel of 40, 50 and 60 mm wheels with rounded corners | Geometry: (half the side − rounding) × (√2 − 1) |
| `speed-bump/1` | Peak rise of a light wheel over a 10 mm bump at 1, 1.5 and 2 m/s | Energy conservation, then free flight |
| `tanker/1` | Climb of the water at the front wall of a braking tank with 0 to 4 dividers | Small-wave theory: the first 30 sideways waves of a compartment |
| `cup-tilt/1` | Slope at which a cylinder first slides or tips | atan(min(friction, radius ÷ 75 mm)) |

Limits, set before either engine was first run: 0.2 mm or 2%, whichever is larger, and 0.5° for angles. For water: 2 mm or 15%.

An answer also carries a replay: the motion of the 50 mm wheel, or of the bump at 2 m/s, from the same Rapier run as the reading. The site plays it back to scale.

The wheel is turned by a motor on an axle. Limiting the wheel's own rotation to one axis made Rapier lose its grip on the track: it spun on the spot, and the bounce alone did not show it. A test now checks that one turn covers one perimeter.

**The water.** Before it was used, Salva was timed on eight tanks from 80 to 500 mm long: its slosh time was within 2 to 6% of theory. Three settings came out of testing, not theory. A particle is given its whole cell of water, because Salva's default loses a fifth of the volume. The particles are 3 mm apart with light smoothing: without smoothing, two of fifteen cases missed the limit. The water is calmed before the brakes go on, because it never settles fully by itself. At 2 mm spacing that left-over movement was worth 3 mm on its own; at the 3 mm used here a test holds it under 1 mm. The replay is the hardest stop, along one compartment, because every compartment moves alike.

**Known gaps.** The water has no surface tension, does not splash and does not cling to the walls, so it says nothing about drips or spills. It is also a slice: nothing varies across the tank. The cup is a check only and the site does not offer it as a simulation: its formula is free, and at a 50 mm radius with friction 0.65 MuJoCo moves about 2.5° early, so that case returns no answer. Rapier also loses the flats of a rounded wheel when they are under about 8 mm, which the allowed inputs never reach.
