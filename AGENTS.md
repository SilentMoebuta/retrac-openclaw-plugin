# AGENTS.md - Re-TRAC Plugin

## Project model

This plugin follows the Re-TRAC paper's runtime model:

- `ExplorationGroup`: one research task
- `ExplorationRound`: one rollout/compression iteration
- `TrajectoryRecord`: one session/subagent branch
- `StructuredRoundState`: compressed state passed into the next round

Do not re-introduce "inject all old session history" behavior. The intended behavior is:

1. record raw trajectory events
2. compress at round boundary
3. continue with previous round state only

## Commands

```bash
npm install
npm run build
npm test
```

## Important files

```text
src/index.ts
src/types.ts
src/storage.ts
src/state-access.ts
src/trajectory-state-manager.ts
src/hooks.ts
src/tools/reflect-tool.ts
src/tools/plan-tool.ts
src/tools/get-state-tool.ts
tests/retrac.test.js
```

## Coding rules

- Keep imports ESM-style with `.js` suffix for local files
- Use `TypeBox` for tool schemas
- Hooks should log errors and continue instead of throwing
- Tool responses should return structured error payloads instead of throwing
- Keep persistence sanitized before writing to disk
- Prefer adding behavior to the group/round model rather than reviving legacy `sessionId/sessionKey` aggregation
- Prefer paper-style tool names: `reflect_round`, `plan_next_round`, `get_retrac_state`
- Keep legacy aliases (`reflect`, `plan`, `get_trajectory_state`) working unless explicitly removing compatibility
- Prefer resolving any future LLM summarizer model from OpenClaw host defaults instead of hardcoding a plugin-only model policy

## Testing focus

When changing behavior, prefer tests that prove:

- sibling trajectories merge into one round state
- continuation prompt reads only previous round state
- failed attempts / gaps / discarded possibilities are preserved
- cleanup happens per exploration group
