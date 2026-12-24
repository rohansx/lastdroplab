# Phases

Each phase ends with something a person can use, and with tests. The reasoning is in [plan.md](plan.md).

| Phase | Status on 24 December 2026 |
|---|---|
| 0. Community platform | Built |
| 1. Field Notes look, logo, Sketch Engine | Built |
| 2. Studio, manual path | Built, not yet tried by a newcomer |
| 3. Cup model, the first adapter | Built |
| 4. Research shelf | Built |
| 5. Compute rules, offline | Built, switched off |
| 6. Paid compute pilot | Adapter written, never run for real |
| 7. Planner | Free version built; AI version written, switched off |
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

Built, and switched off. No template needs a server yet, so the site shows no button for it.

- Quotes state the most a run can cost. They belong to one member, method, set of inputs, mode and rate version, last five minutes, and start one job however often they are sent.
- One locked transaction checks the daily count, allowance, active runs and project budget, then reserves the full cap.
- A separate worker with a heartbeat, a hard timeout, cancel, a sweeper for lost workers, and settlement that happens once.
- A provider interface with a free local provider. The paid one belongs in the private repository; see [open-source.md](open-source.md).

Tests cover: a dead worker leaves no result, a late or repeated callback changes nothing, six simultaneous requests cannot share the last slot, and money stays held while a provider cannot confirm a stop.

## Phase 6: Paid compute pilot

The provider is written in the private repository and tested against a stand-in. It has never started a real sandbox. Sandboxes get no internet access and no secrets, and the provider kills them at the time limit even if the worker is gone.

**Done when:** the credit's terms are confirmed, one pinned image is built, no sandbox is left running, and recorded usage matches the provider's bill.

## Phase 7: Planner

Built: one sentence on the create form becomes an editable test with its guesses listed. The built-in planner is free and picks from three reviewed starting points. When a question asks for a prediction and no tested model exists, the lab says so and offers a way to measure it instead.

An AI planner can be plugged in under a monthly budget. Its answer passes the same checks or is thrown away. The Claude adapter is in the private repository, tested against a stand-in; it has never called the real service.

**Still to do:** choose a monthly limit, then judge real answers on a set of everyday questions before turning it on.

## Phase 8: First cohort

A small group each attempts one repeat and one fork. **Done when:** one result has been forked by a second member and reproduced by a third.
