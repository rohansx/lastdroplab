# Technical specification

What the software does today. It replaces the proposal dated 23 December 2026; the last section lists where the build differs from that proposal and why. Planned work is in [phases.md](phases.md), and the file layout is in [architecture.md](architecture.md).

## Pages

| Route | Behaviour |
|---|---|
| `/` | Hero experiment, confirmed findings, results waiting for a repeat, latest results, and the board. Search, category, sort and view live in the URL. |
| `/c/{id}/{station}` | `brief`, `test`, `results` or `discuss`. Unknown stations open the brief. `?run=`, `?comment=` and `?repeat=` point at one item. |
| `/submit` | Create or edit a draft, with duplicate suggestions, fair tests to start from, eight optional plan fields and an optional drawing. |
| `/me`, `/u/{handle}` | The private notebook, and a public profile showing published work only. |
| `/research` | Outside studies, their doubts and reuse terms, each linked to a challenge. |
| `/makers`, `/how` | Makers ranked by credit, and an explanation of the rules. |
| `/review` | Reviewers and admins: briefs, runs, reports, users, audit log, weekly numbers. |
| `/login`, `/verify`, `/reset`, `/unsubscribe` | Account pages. With an identity provider, `/login` only forwards to its sign-in page, or says why a sign-in failed. |

## Lifecycle and roles

Draft → submitted → open → testing → replicated → archived. A reviewer can return a submission with a note. The first accepted run starts testing. Replicated needs an accepted repeat by a different maker that agrees. If the supporting runs are withdrawn, the status falls back. A model run never changes the status.

- **Guests** read published work. **Members** post, vote, comment and manage their own drafts.
- **Reviewers** publish briefs, set methods, and decide runs and reports. They cannot verify their own run.
- **Admins** also assign roles and disclose sponsors.

Access is checked on the server for each object. A private or missing item gives the same 404.

## Protocols and scoring

A protocol fixes the metric, unit, direction, scale, method, constraints, minimum pairs, tolerance, evidence rule and statistic (mean or median). Any change creates a new version. Old results keep their own ranking.

- Improvement = baseline − design when lower is better, reversed when higher is better.
- A percentage needs a ratio scale and a baseline above zero. Decibels and Celsius show the difference only.
- Failed attempts and test conditions are stored with the run and shown beside the score, never mixed into it.
- Nothing is discarded or rounded before display. Wins, ties and losses are counted for every run.
- Non-finite, missing and (on ratio scales) negative readings are rejected.
- Rankings group by protocol version and evidence class. A physical run needs acceptance, enough pairs and approved evidence. Illustrations are never ranked.
- A repeat needs a different maker, the same revision and protocol, new evidence and enough pairs. It agrees when its improvement is within the protocol's tolerance, or within 25% of the original when none is set.

Fixtures the tests hold to:

| Case | Result |
|---|---|
| Spoon: 12, 10, 11 against 7, 8, 6 (mean, lower) | 4 less, 36.4% |
| Flight: 4.8, 5.0, 5.2, 4.9, 5.1 against 5.3, 5.4, 4.7, 5.6, 5.1 (median, higher) | 5.0 to 5.3, 6%, 3 wins, 1 tie, 1 loss |
| Cup model: 30 mm against 42 mm base | 20.96° to 25.03° |

## Models

`apps/api/lab/templates.py` is the registry: formula, input bounds, baseline and a note on what the model does not cover. A challenge offers a run only when its current protocol names a registered template. The browser sends inputs, never a score. Model runs rank as simulations, earn no maker credit, and cannot be "independently repeated" because they always give the same answer.

| Template | Runs | What it computes |
|---|---|---|
| `cup-tilt/1` | At once, by formula | First motion at `atan(min(friction, radius / 75 mm))`, over friction 0.35, 0.50 and 0.65 |
| `splash-bowl/1` | At once, by formula | Angle at which level streams of 0.6, 1.0 and 1.3 m/s land in a bowl 300 mm long and up to 200 mm deep, sloped 0 to 70° at the front and back |
| `bottle-roll/1` | At once, by formula | Furthest an empty 300 g bottle rolls in 2 s on slopes of 2, 4 and 6°, with 0 to 100 g of coins on its base 22 mm off centre |
| `chai-walk/1` | At once, by formula | Climb of 150 to 300 ml of tea at the wall of a round cup 50 to 90 mm wide, swayed 5 mm each way at 1.5, 1.9 and 2.3 steps a second for 5 s. Small-wave theory, 2% damping assumed |
| `pizza-flop/1` | At once, by formula | Droop of the tip of an 18 cm slice held by its crust, curled 0 to 120°, as a beam with large bending. Three slices, defined by how far they droop when flat |
| `bottle-row/1` | At once, from a table | How many of eight bottles fall when the first is tapped, gaps 10 to 210 mm, depths 30 to 70 mm. Worked out ahead in Rapier; MuJoCo agrees in 52 of 55 settings |
| `door-slam/1` | At once, by formula | Speed of the free edge of an 80 cm door falling shut from 30 to 90° open, hinges leaning 1, 2 and 3° |
| `square-wheel/1` | On a server, simulated | Axle travel of slowly rolled 40, 50 and 60 mm wheels with 0 to 14 mm corner rounding |
| `speed-bump/1` | On a server, simulated | Peak rise of a light 15 mm wheel over a 10 mm bump 120 to 300 mm long, at 1, 1.5 and 2 m/s |
| `tanker/1` | On a server, simulated | Climb of the water at the front wall of a 300 mm tank, 100 mm deep, with 0 to 4 dividers, stopped from 0.2, 0.3 and 0.4 m/s in half a second |

A simulated model is worked out in two ways that share only the inputs. For solid things the reading comes from Rapier, and if MuJoCo differs by more than 0.2 mm or 2%, whichever is larger, there is no result. For water the reading comes from Salva, and the check is small-wave theory, within 2 mm or 15%. The engines, versions, time steps, both sets of numbers and the largest gap are saved with the run. Without an engine installed, the job fails; it never falls back to a formula. See [../engine/README.md](../engine/README.md).

### Water in the browser

`features/lab3d/water.ts` is our own flat FLIP water engine (Zhu and Bridson, 2005). It runs in the visitor's browser and never produces a score.

- **Challenge 10, the toilet drop.** The picture is one live drop. The answer comes from 900 drops made by `engine/drop-sweep.mjs`: 5 widths, 6 depths, 2 ball sizes, 5 landing spots, 3 grid sizes. Wider bowls splash less on all three grids, so the page gives the range between them. The grids disagree about splash height in millimetres and about water depth, so the page claims neither. It is a slice, so water cannot escape around the ball. That may overstate the effect.
- **Challenge 5, the urinal.** A close-up of the stream at the angle it lands. The percentage shown is the textbook one, `(1 - cos angle) / 2`. Measured at every whole angle from 5° to 90°, the engine is within 5 points of it from 60° up, and below that reads low by up to 10 points (worst at 37°).
- **Challenge 57, the tanker.** The open tank and yours, live. A difference under 1.5 mm is called no difference, because that is how closely the engine is checked. The board's result still comes only from the server.
- **Checks.** `e2e/water.spec.ts` compares the engine with small-wave theory on five braking tanks (within 1.5 mm) and with momentum balance at six angles, the two worst included.

A challenge listed in `WATCH` (`apps/api/lab/challenges.py`) counts as playable without having a scored model.

## Planner

`POST /proposals` turns one question into a draft brief, a plan and a list of guesses. It saves nothing. The built-in planner matches words to `catalog/starters.json`.

- An AI planner is used only when `LDL_PLANNER` and a monthly budget are both set. Each call reserves its highest possible cost first. A failed call keeps its reservation, because its real cost is unknown.
- Every answer must fit a fixed shape: a reviewed starting point, known fields, length limits, and no links, markup or code. It gets one correction, then the built-in planner answers instead.
- The refusal to predict is decided by the lab's code, never by the AI.
- The spending record holds the member, month, model and cost, not the question. The form says when a question will be sent to an AI service.

### What a visitor sees

A test page opens on the question, with the usual design and yours already moving side by side in 3D. The speed bump (14), square wheel (74), cup (68) and chair (71) run in Rapier in the visitor's own browser (`features/lab3d/physics.ts`), in a worker so the page stays smooth. Each is checked against an answer worked out by hand, within 0.2 mm or 2%, or 0.5° for the cup. This motion is a preview: a saved score is still worked out by the server.

"Tell Claude what you want" turns a sentence into settings: `POST /api/v1/challenges/{id}/tune`. Claude picks from settings the model has already scored, and the server refuses any value a slider could not show. It needs an account and allows 40 wishes a day. The idea buttons beside it need neither.

Challenges with no model say so, and show the home test in three steps with a made-up example that is never put into the form.

### The first screen

The homepage opens on one question: can a cold mug steal your chai's heat? It has the cup, one slider and the score, all above the fold at 360 × 740 and 1280 × 720. The score, the Test page and a shared dare all use `features/workbench/score.ts`, so the same settings always show the same rounded number: the average over every case, named beside it. `?set=` carries settings to the Test page. `?try=` is a dare.

### Dares

A dare shows the friend's settings with units, "Use their settings" and "Start over", and starts from the usual design. Copying a design is a tie. If the friend already has the model's best score, it asks for a match instead. "Find the best settings" waits behind a hint. The score is always worked out from the settings, so a link cannot claim one its design does not get. The link preview shows it too, marked as an estimate (`/c/{id}/card`). If the browser will not copy, the link is shown to select.

### What is counted

`EVENTS` in `apps/api/lab/profiles.py`, once per visitor, challenge and day, against a scrambled ID. The browser decides whether the slider worked within three seconds, whether the first change came within ten seconds of opening the page, and whether a second setting was tried, so no times or sessions are stored. Settings are never sent. A tap on Share is an intent, not proof that anything was sent. Reviewers see the week's numbers. The first gate is a proposal: four of five fresh visitors change the score within ten seconds without help.

## Server runs

For models too heavy for the API. Off unless both budget settings are above zero, and offered only for templates that name the modes they are qualified for. Both simulations use Quick; nothing needs Standard yet.

| Mode | Size | Longest run | Most it can cost |
|---|---|---|---|
| Quick | 2 vCPU, 2 GiB | 2 minutes | $0.00444 |
| Standard | 4 vCPU, 4 GiB | 10 minutes | $0.0444 |

Each member gets five server runs and $0.25 of compute per UTC day, with at most two active at once. `POST /challenges/{id}/quotes` returns a price ceiling, or an existing result for the same inputs, which is free. `POST /quotes/{id}/start` reserves it. `GET /jobs/{id}` and `POST /jobs/{id}/cancel` follow it.

- A refusal says why: 429 for a member's own limit, 503 when server runs are off, busy or out of budget.
- A run cancelled before it starts, or lost to a platform fault, does not use up a daily run. One that starts and is then cancelled, times out or fails in the model does.
- The server scores the returned readings. A failed, late or partial run is never published.

## Drawings

A drawing is a small saved record: template and version, style version, seed, parameters, mode. It cannot hold markup, scripts or links. The browser and the API both check it against a registry (`features/sketch/scene.ts` and `SCENES` in `templates.py`), and the two lists must be changed together. The same record draws the card and the brief, and forks inherit it.

Outlines and hatching pass through a seeded wobble filter. Angle marks and labels do not, so they show the exact number. Each figure has its own pattern IDs. The palette is paper `#F8F6EF`, ink `#222723` and pen blue `#214AC3`, with Georgia titles, Arial text, DM Mono for units and Caveat for diagram notes.

The spoon challenge also has a 3D view, loaded on request, with a flat fallback. It shows geometry only.

## API

Everything is under `/api/v1`; the running API lists every route at `/docs`. Lists of challenges return `items`, `total` and `next_cursor`, 20 per page and at most 50.

Status codes: 401 sign in, 403 not allowed, 404 missing or private, 409 out of date, 410 expired link, 422 invalid input, 429 too fast (with `Retry-After`).

`PUT` and `DELETE` on votes, follows and saves set a state, so a retry never toggles. Posting the same run twice returns the first one.

| Action | Limit per account |
|---|---|
| Vote changes | 30 a minute |
| Comments | 5 a minute |
| New briefs and forks | 5 a day |
| Runs, designs, reports | 10 an hour |
| Design revisions, uploads | 20 an hour |
| Model runs, quotes | 30 an hour |
| Planner questions | 20 a day |

## Evidence files

JPEG and PNG up to 8 MB, self-contained GLB up to 5 MB, MP4 up to 50 MB. The type is read from the bytes. Images are re-encoded and videos re-wrapped, which removes location data. Models that reference outside files are refused. Files stay private until a reviewer accepts the run.

## Accounts

Passwords are hashed with scrypt; sessions are stored as hashes and sent in an HTTP-only cookie. State-changing requests must come from an allowed origin. Email confirmation, password reset and unsubscribe use single-purpose expiring links.

## Where the build differs from the original proposal

| Proposed | Built | Reason |
|---|---|---|
| Cloudflare Worker, D1 and R2 | FastAPI, Postgres, local disk or any S3-compatible bucket | Follows the later architecture document; runs on one ordinary host |
| Cream and orange design, rounded cards | Field Notes: paper, ink and pen blue | Replaced by the Studio blueprint |
| Existing prototype data migrated | Started clean from the 79 briefs | No access to the old site's data |
| `/challenges` page | The board is a section of `/` | One place to browse |
| Upload reserved, then finished | One upload request | Files are small enough to check in one step |
| `Idempotency-Key` header | Duplicate runs recognised by their evidence and readings | Covers the lost-response case without a new contract |
| Background job queue | A daily digest command, and checks done in the request | Nothing slow enough to need a queue yet |

**Duplicates.** A reviewer can merge a submitted or published challenge into a public one. Followers move across; votes and results stay with the closed challenge, which links to the one that continues. Reopening undoes the merge, though followers keep following both.

**Design licences.** A maker can choose CC0, CC BY, CC BY-SA or all rights reserved. Until they choose, the design says its licence is not stated. Someone else's design can't be built on when all rights are reserved, and a share-alike design passes its licence on.

**Appeals.** When a report takes someone's work down, they are told why and can appeal once from their notebook. They are never told who reported it. An admin decides, and sees who made the first decision. A restored run goes back to the review queue so its evidence is checked again.

**3D comparison.** The spoon viewer can show the baseline and the design side by side with one shared camera and scale. A phone shows one at a time with an A/B switch. The design is labelled as a drawing, not a result.

**CAD export.** The cup model exports a solid test block, as STL to print or OpenSCAD to edit. It is a 150 mm cylinder because its centre of mass is then at the 75 mm the formula assumes, so a print can test the model. Other challenges have no export, because they have no reviewed shape.

**Video case studies.** When the original test or an agreeing repeat was filmed, its approved video plays inside the case study.
