# Phases

Each phase ends with something a person can use, and with tests. The reasoning is in [plan.md](plan.md).

| Phase | Status on 24 December 2026 |
|---|---|
| 0. Community platform | Built |
| 1. Field Notes look, logo, Sketch Engine | Built, except the Research link (phase 4) |
| 2. Studio, manual path | Partly built |
| 3. Cup model, the first adapter | Built |
| 4. Research shelf | Not started |
| 5. Compute rules, offline | Not started |
| 6. Paid compute pilot | Not started |
| 7. AI planner | Not started |
| 8. First cohort | Not started |

## Phase 0: Community platform

Accounts, review, votes, comments, paired trials, evidence, independent repeats, rankings, case studies, email digest, and a one-host production stack.

## Phase 1: Field Notes look, logo and Sketch Engine

Built: the design across every page, self-hosted fonts, the approved logo and icons, the paper-plane hero with a pitch slider marked "sketch only", six illustrated challenges, and drawings from validated scenes with seven templates (two adjustable: paper dart and pendulum).

## Phase 2: Studio, manual path

Built: private drafts, forks that remember their parent, protocol versions, mean or median scoring with wins, ties and losses, the flight protocol, and an adjustable drawing on a brief.

Still to do:

- The eight plan fields: engine, model, adjustable parameters, constraints, baseline, scoring, simulation method, physical verification. Only the first-time fields are required.
- Starting from a template instead of a blank form.
- Failed attempts and launch method recorded as fields rather than in the notes.

**Done when:** a person with no help drafts a fair test from a template, and a second account can fork it.

## Phase 3: Cup model

Built: a template registry, a live preview in the browser, and the stored score computed on the server. A 42 mm base gives 20.96° to 25.03°, and a second account gets the same score from a fresh run.

## Phase 4: Research shelf

A `/research` page with a summary of each study, how it was tested, what could fail, its licence, and links to related challenges. Starts with slip or tip, Poseidon's Kiss (linked and credited only) and paper gliders.

**Done when:** each entry opens its challenge, and outside links are marked.

## Phase 5: Compute rules, offline

Everything except a real provider.

- Quotes bound to member, revision, mode, template build and rate version. They expire after five minutes, and any edit cancels them.
- One transaction checks the daily count, allowance and active runs, then reserves. Money is held in whole nanodollars.
- A separate worker with a database-backed queue: heartbeat, hard timeout, cancel, settle once.
- A provider interface with a fake provider in this repository. The paid provider lives in the private one; see [open-source.md](open-source.md).

**Done when:** killing the worker mid-run leaves no ranked partial result, a duplicate callback does not double-charge, and two simultaneous requests cannot both take the last slot.

## Phase 6: Paid compute pilot

One pinned template in an isolated sandbox with no outside network and no platform secrets, run under hard caps. **Done when:** no sandbox is left running, and recorded usage matches the provider's bill.

## Phase 7: AI planner

A question in, a structured plan out, assembled from reviewed templates only. A fixed validator checks it, assumptions are shown separately, and a person confirms. **Done when:** an unsupported request ("predict my fold's range") gets an honest refusal and a physical test instead.

## Phase 8: First cohort

A small group each attempts one repeat and one fork. **Done when:** one result has been forked by a second member and reproduced by a third.
