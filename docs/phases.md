# Phases

Each phase ends with something a person can use, and with tests. The reasoning is in [plan.md](plan.md).

| Phase | Status on 24 December 2026 |
|---|---|
| 0. Community platform | Built |
| 1. Field Notes look, logo, Sketch Engine | Built |
| 2. Studio, manual path | Built, not yet tried by a newcomer |
| 3. Cup model, the first adapter | Built |
| 4. Research shelf | Built |
| 5. Compute rules, offline | Built |
| 6. Paid compute pilot | Working, with two simulations |
| 7. Planner | Working, with a free version and an AI version |
| 8. First cohort | Not started |

## Phase 0: Community platform

Accounts, review, votes, comments, paired trials, evidence, independent repeats, rankings, case studies, email digest, and a one-host production stack.

## Phase 1: Field Notes look, logo and Sketch Engine

Built: the design across every page, self-hosted fonts, the approved logo and icons, the paper-plane hero with a pitch slider marked "sketch only", six illustrated challenges, and drawings from validated scenes with seven templates (two adjustable: paper dart and pendulum).

## Phase 2: Studio, manual path

Built: private drafts, forks that remember their parent, protocol versions, mean or median scoring with wins, ties and losses, the flight protocol, and an adjustable drawing on a brief. The create form offers three fair tests to start from and eight optional plan fields. A reviewer sees the plan and sets the direction, statistic and number of pairs when publishing. Failed attempts and test conditions are recorded with each run and shown beside the score.

Still to check: watching a real newcomer do it without help.

## Phase 3: Cup model

Built: a template registry, a live preview in the browser, and the stored score computed on the server. A 42 mm base gives 20.96° to 25.03°, and a second account gets the same score from a fresh run.

## Phase 4: Research shelf

Built: `/research` with a summary of each study, how it was tested, what could be wrong with it, whether it may be reused, and a challenge to try. Three entries: slip or tip, Poseidon's Kiss (linked and credited only) and paper gliders.

## Phase 5: Compute rules, offline

Built. Off unless both budgets are set.

- Quotes state the most a run can cost. They belong to one member, method, set of inputs, mode and rate version, last five minutes, and start one job however often they are sent.
- One locked transaction checks the daily count, allowance, active runs and project budget, then reserves the full cap.
- A separate worker with a heartbeat, a hard timeout, cancel, a sweeper for lost workers, and settlement that happens once.
- A provider interface with a free local provider. The paid one belongs in the private repository; see [open-source.md](open-source.md).

Tests cover: a dead worker leaves no result, a late or repeated callback changes nothing, six simultaneous requests cannot share the last slot, and money stays held while a provider cannot confirm a stop.

## Phase 6: Paid compute pilot

Working. The provider in the private repository has run real jobs in both modes, and one went the whole way from a quote to a published result. Sandboxes had no internet access and held no keys, and none was left running.

Three simulations use it: the square wheel (74), the gentle speed bump (14) and the sloshing tanker (57). The first two run in Rapier, through our own Rust program in `engine/`, and again in MuJoCo. A result is published only if they agree within 0.2 mm or 2%. Every input the site allows was checked in both engines against an independent known answer. A real job took under 30 seconds and well under a cent.

The tanker is the first simulation of a liquid. It runs as particles of water in Salva and must agree with small-wave theory within 2 mm or 15%. A real job took under a minute and well under a cent.

The cup was simulated too, as a check on its formula. Rapier matches it within 0.25°. MuJoCo does not at one extreme (50 mm radius, friction 0.65), so the cup keeps its free formula and is not offered as a simulation.

**Still to do:** compare a day of recorded costs with the provider's own bill, and compare a simulation with a real measured test. A replay of each run is built: it plays the engine's own motion, to scale. Splashes, pouring and flight are not simulated. **Find the best settings** searches the free formula models in the browser (the cup, the wobbly chair and the cooling chai). It is not offered on server simulations.

## Phase 7: Planner

Working. One sentence on the create form becomes an editable test with its guesses listed. The built-in planner is free and picks from three reviewed starting points. When a question asks for a prediction and no tested model exists, the lab says so and offers a way to measure it instead.

An AI planner can be plugged in under a monthly budget. Its answer passes the same checks or is thrown away, and the free planner answers instead. The Claude version, in the private repository, was tried on ten varied questions, including an unsafe one and one in Hindi. All ten passed the checks first time.

**Still to do:** a larger graded set of questions, scored by a person, before opening it to everyone.

## Phase 8: First cohort

A small group each attempts one repeat and one fork. **Done when:** one result has been forked by a second member and reproduced by a third.
