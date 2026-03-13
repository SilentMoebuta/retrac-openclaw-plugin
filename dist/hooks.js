import { sanitizeForStorage } from './sanitize.js';
import { ensureTrajectoryContext, loadPreviousRoundState, loadRoundTrajectories, } from './state-access.js';
import { maybeRunRoundSummarizer } from './llm-summarizer.js';
import { resolvePreferredSummarizerModel } from './summarizer-model.js';
import { trajectoryStateManager } from './trajectory-state-manager.js';
async function persistTrajectoryBundle(services, trajectory) {
    await services.storage.saveTrajectory(trajectory);
    const group = trajectoryStateManager.getGroup(trajectory.explorationGroupKey);
    if (group) {
        await services.storage.saveGroup(group);
    }
    const round = trajectoryStateManager.getRound(trajectory.explorationGroupKey, trajectory.roundIndex);
    if (round) {
        await services.storage.saveRound(round);
    }
}
export function registerHooks(api, config, services) {
    api.on('session_start', async (_event, ctx) => {
        try {
            const typedCtx = ctx;
            if (!typedCtx.sessionId) {
                return;
            }
            const { trajectory } = await ensureTrajectoryContext({
                sessionId: typedCtx.sessionId,
                sessionKey: typedCtx.sessionKey,
                explorationGroupKey: typedCtx.explorationGroupKey,
                roundIndex: typedCtx.roundIndex,
                agentId: typedCtx.agentId,
                storage: services.storage,
            });
            await persistTrajectoryBundle(services, trajectory);
        }
        catch (error) {
            services.logger.error(`[Re-TRAC] session_start failed: ${String(error)}`);
        }
    });
    api.on('after_tool_call', async (event, ctx) => {
        try {
            const typedEvent = event;
            const typedCtx = ctx;
            if (!typedCtx.sessionId) {
                return;
            }
            const { trajectory } = await ensureTrajectoryContext({
                sessionId: typedCtx.sessionId,
                sessionKey: typedCtx.sessionKey,
                explorationGroupKey: typedCtx.explorationGroupKey,
                roundIndex: typedCtx.roundIndex,
                agentId: typedCtx.agentId,
                storage: services.storage,
            });
            trajectoryStateManager.recordToolCall(typedCtx.sessionId, {
                toolName: typedEvent.toolName,
                params: typedEvent.params,
                result: typedEvent.result,
                error: typedEvent.error,
                durationMs: typedEvent.durationMs,
                runId: typedCtx.runId,
            });
            await persistTrajectoryBundle(services, trajectoryStateManager.getTrajectory(typedCtx.sessionId));
        }
        catch (error) {
            services.logger.error(`[Re-TRAC] after_tool_call failed: ${String(error)}`);
        }
    });
    if (config.enableRedundancyCheck) {
        api.on('before_tool_call', async (event, ctx) => {
            try {
                const typedEvent = event;
                const typedCtx = ctx;
                if (!typedCtx.sessionId) {
                    return;
                }
                const context = await ensureTrajectoryContext({
                    sessionId: typedCtx.sessionId,
                    sessionKey: typedCtx.sessionKey,
                    explorationGroupKey: typedCtx.explorationGroupKey,
                    roundIndex: typedCtx.roundIndex,
                    agentId: typedCtx.agentId,
                    storage: services.storage,
                });
                const siblingTrajectories = (await loadRoundTrajectories({
                    storage: services.storage,
                    groupKey: context.groupKey,
                    roundIndex: context.roundIndex,
                })).filter((trajectory) => trajectory.sessionId !== typedCtx.sessionId);
                const previousState = await loadPreviousRoundState({
                    storage: services.storage,
                    groupKey: context.groupKey,
                    roundIndex: context.roundIndex,
                });
                const match = trajectoryStateManager.detectRedundantToolCall({
                    toolName: typedEvent.toolName,
                    sanitizedParams: sanitizeForStorage(typedEvent.params),
                    siblingTrajectories,
                    previousState,
                });
                if (!match) {
                    return;
                }
                return {
                    params: {
                        ...typedEvent.params,
                        _retracRedundancyHint: match.note,
                    },
                };
            }
            catch (error) {
                services.logger.error(`[Re-TRAC] before_tool_call failed: ${String(error)}`);
                return;
            }
        });
    }
    api.on('before_prompt_build', async (event, ctx) => {
        try {
            const typedEvent = event;
            const typedCtx = ctx;
            if (!typedCtx.sessionId) {
                return;
            }
            const context = await ensureTrajectoryContext({
                sessionId: typedCtx.sessionId,
                sessionKey: typedCtx.sessionKey,
                explorationGroupKey: typedCtx.explorationGroupKey,
                roundIndex: typedCtx.roundIndex,
                agentId: typedCtx.agentId,
                query: typedEvent.prompt,
                storage: services.storage,
            });
            const previousState = await loadPreviousRoundState({
                storage: services.storage,
                groupKey: context.groupKey,
                roundIndex: context.roundIndex,
            });
            if (!previousState) {
                return;
            }
            return {
                prependContext: `\n${trajectoryStateManager.formatContinuationPrompt(previousState)}\n`,
            };
        }
        catch (error) {
            services.logger.error(`[Re-TRAC] before_prompt_build failed: ${String(error)}`);
            return;
        }
    });
    api.on('agent_end', async (_event, ctx) => {
        try {
            const typedCtx = ctx;
            if (!typedCtx.sessionId) {
                return;
            }
            const context = await ensureTrajectoryContext({
                sessionId: typedCtx.sessionId,
                sessionKey: typedCtx.sessionKey,
                explorationGroupKey: typedCtx.explorationGroupKey,
                roundIndex: typedCtx.roundIndex,
                agentId: typedCtx.agentId,
                storage: services.storage,
            });
            const finalized = trajectoryStateManager.finalizeTrajectory(typedCtx.sessionId);
            if (!finalized) {
                return;
            }
            await services.storage.saveTrajectory(finalized);
            const persistedTrajectories = await loadRoundTrajectories({
                storage: services.storage,
                groupKey: context.groupKey,
                roundIndex: context.roundIndex,
            });
            const allTrajectories = [...persistedTrajectories.filter((item) => item.sessionId !== finalized.sessionId), finalized];
            const previousState = await loadPreviousRoundState({
                storage: services.storage,
                groupKey: context.groupKey,
                roundIndex: context.roundIndex,
            });
            const preferredSummarizerModel = await resolvePreferredSummarizerModel({
                config: services.hostConfig,
                agentId: typedCtx.agentId,
                modelSource: services.pluginConfig?.summarizerModelSource,
            });
            const compressed = trajectoryStateManager.compressRound({
                groupKey: context.groupKey,
                roundIndex: context.roundIndex,
                trajectories: allTrajectories,
                previousState,
                compressionStrategy: services.pluginConfig?.compressionStrategy,
                preferredSummarizerModel,
            });
            const finalState = await maybeRunRoundSummarizer({
                state: compressed,
                trajectories: allTrajectories,
                services,
                agentId: typedCtx.agentId,
            });
            await services.storage.saveRoundState(finalState);
            await persistTrajectoryBundle(services, finalized);
            if (config.maxStoredTrajectories > 0) {
                await services.storage.cleanup(config.maxStoredTrajectories, context.groupKey);
            }
        }
        catch (error) {
            services.logger.error(`[Re-TRAC] agent_end failed: ${String(error)}`);
        }
    });
    api.on('session_end', async (_event, ctx) => {
        try {
            const typedCtx = ctx;
            if (!typedCtx.sessionId) {
                return;
            }
            trajectoryStateManager.clearState(typedCtx.sessionId);
        }
        catch (error) {
            services.logger.error(`[Re-TRAC] session_end failed: ${String(error)}`);
        }
    });
    services.logger.info('[Re-TRAC] Hooks registered successfully');
}
//# sourceMappingURL=hooks.js.map