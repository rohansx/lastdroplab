# Plan: Experiment Studio and Last Drop Engine

Updated 24 December 2026. The product as built is described in [product.md](product.md) and [spec.md](spec.md); this page covers what comes next. The breakdown is in [phases.md](phases.md).

## Direction

Two products share one experiment record. **Last Drop Lab** is the community: people propose challenges, compare attempts and publish evidence. **Last Drop Engine** is the software underneath: it validates the method, picks approved compute, records conditions and returns a result others can reproduce.

1. **Field Notes look.** An engineer's sketchbook in paper, ink and pen blue. Built.
2. **Sketch Engine.** Every drawing comes from a small validated record, so the card, brief and result match. First version built.
3. **Experiment Studio.** Describe a problem once and get a plan you can challenge. The manual path, a free planner and an AI planner with a monthly budget all work.
4. **Engine.** Quotes, quota, reservations and a worker that runs reviewed templates in isolated sandboxes. Four formulas run in the API. Three simulations run on a server. The square wheel and the speed bump run in two independent engines, Rapier (Rust) and MuJoCo. The braking tank runs as particles of water in Salva (Rust) and is checked against wave theory. Each gives a result only when both ways agree.
5. **Research shelf.** Studies linked to challenges, with what could fail and what may be reused. Built, with six entries.

## Rules carried into every phase

- **Only show Run when the method has a working, tested adapter.** Anything else is a physical test or an open question.
- **Label the evidence beside the number.** Measured, simulated, illustrative or proposed.
- **A changed objective is a new protocol** with its own leaderboard.
- **A cache hit is never a repeat.** A repeat runs fresh and may disagree.
- **The browser never picks the image, the command or the official score.**
- **No invented numbers.** No published flight data can check a prediction for a folded plane, so there is no flight prediction.
- **Paid compute is off by default** and has hard caps. People can see why a run was refused.

## Challenges that changed

- **70**, once "Human vs AI paper planes" (distance short of a five-metre line), is now "One sheet, longest flight": median distance over five pairs. The accuracy contest stays readable as protocol v1.
- **74** and **14**, the square wheel and the speed bump, now fix the sizes and speeds so that a real test and a simulation answer the same question. Their first versions stay as protocol v1.
- **5**, once a spray aimed at a tile, is now the splash-free bowl: shape it so that three streams land gently.
- **57**, once a tank pulled through a bend, is now a tank that brakes, so that a real test and a simulation answer the same question.
- **68**, once a tap test counting topples, now measures the angle of first motion and has a model. The tap test is protocol v1.

## Not building

- A flight range predictor, until measured throws and calibrated coefficients exist.
- GPU compute, prepaid balances or bring-your-own compute.
- Heavier solvers (SU2, OpenFOAM, SPlisHSPlasH, Chrono, CalculiX, FEniCSx). Each waits for an experiment that needs it.
- Physics in the browser (WASM), until a preview needs it.
- Redistributing the Poseidon's Kiss solver or media. No reuse licence was found; the study is linked and credited only.
