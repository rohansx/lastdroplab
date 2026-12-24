# What is open and what is private

## The rule

**Anything a stranger needs in order to check a result is open. Anything that spends money, holds secrets or defends against abuse is private.**

A lab that asks people to trust its rankings has to show how they are computed. A lab that pays for compute cannot publish the controls that stop that budget being drained.

## Open: the `lastdroplab` repository

- The website and the community API: accounts, challenges, votes, comments, review, repeats.
- **Scoring** (`apps/api/lab/scoring.py`) and the **template registry** (`apps/api/lab/templates.py`): the formulas, input bounds and baselines behind every model result.
- The **Sketch Engine** (`apps/web/features/sketch/`).
- The catalogue, protocol revisions and scenes (`catalog/`).
- The **physics engine** (`engine/`): the Rust program, the MuJoCo cross-check and the known answers, so anyone can re-run a simulation on their own machine.
- The compute **interface and policy rules**: what a quote is, the rates it uses, the daily fair-use limits. People should be able to see why a run was refused.
- A local runner that executes a template on the visitor's own computer, free.
- Self-hosting files: the compose stack, Dockerfiles and migrations.

## Private: a separate `lastdroplab-cloud` repository

- The **worker** that talks to E2B: sandbox lifecycle, template builds, artifact collection, settlement.
- **Budgets and ledgers**: grant pools, reservations, reconciliation with provider bills, alert thresholds.
- **Abuse controls**: the tuned limits, signals and blocklists beyond the published fair-use rule.
- **The AI planner's prompts and evaluation sets**, and its spend tracking. The validator that checks a proposal stays open.
- **Paid plans and billing**, when they exist.
- **Production configuration**: real environment files, deploy scripts for the hosted site, monitoring.
- Moderation notes and anything containing member data.

The private repository depends on the open one, never the reverse. The open API ships with a provider that runs nothing paid; the hosted site swaps in the private one through a setting.

## Never in either repository

API keys, passwords, member emails. Keys live in `infra/local.env` on a developer machine and in the host's secret store in production.

## Decisions, 24 December 2026

- **Licence:** AGPL-3.0 for the code, CC BY 4.0 for the catalogue and written methods. The bundled fonts keep their own Open Font License.
- **Reference files:** the Studio blueprint, the studio kit and every budget figure live in the private repository.
- **Publishing:** both repositories are published on GitHub, this one public and the other private.
