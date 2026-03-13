# Re-TRAC

Use Re-TRAC for long, branching tasks where multiple exploration trajectories should be compressed into a reusable round state.

## Mental model

Treat the task as:

- one `explorationGroupKey`
- many sibling trajectories in the same `roundIndex`
- one compressed `StructuredRoundState` produced from that round

Do not assume `sessionId` or `sessionKey` alone is the sharing boundary.

## Tools

### `plan_next_round`

Use near the start of a complex task or before opening a new round.

Good times:

- the task has multiple plausible branches
- prior round state already exists
- you need next-step branches instead of ad-hoc continuation

### `reflect_round`

Use after meaningful progress, dead ends, or strategy changes.

Include concrete entries for:

- `evidence_gathered`
- `analysis_conclusions`
- `failures_encountered`
- `remaining_uncertainties`
- `failed_attempts`
- `uncompleted_proposals`
- `discarded_possibilities`
- `proposed_next_steps`

### `get_retrac_state`

Use when you need to inspect:

- the current trajectory
- the current round
- the full exploration group
- the previous compressed round state

Legacy aliases remain supported: `plan`, `reflect`, `get_trajectory_state`.

## Recommended workflow

1. Call `plan_next_round` to enumerate branches.
2. Explore with normal tools.
3. If the task can branch, use `sessions_spawn` so siblings stay independent.
4. Call `reflect_round` before changing strategy or ending a branch.
5. Use `get_retrac_state` when resuming or comparing branches.

## Behavior guidance

- Treat prior round state as guidance, not unquestionable truth.
- Avoid repeating a failed branch unless you have a new hypothesis.
- Prefer verified sources and explicit failure notes over vague summaries.
- When a sibling already explored a path, build on it instead of cloning the same tool sequence.
---
name: retrac
description: Re-TRAC round-based cross-trajectory runtime
tools:
  - reflect_round
  - plan_next_round
  - get_retrac_state
  - reflect
  - plan
  - get_trajectory_state
  - sessions_spawn
