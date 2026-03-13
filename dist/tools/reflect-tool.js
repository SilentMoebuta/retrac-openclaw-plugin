import { Type } from '@sinclair/typebox';
import { maybeRunRoundSummarizer } from '../llm-summarizer.js';
import { ensureTrajectoryContext, loadPreviousRoundState, loadRoundTrajectories } from '../state-access.js';
import { resolvePreferredSummarizerModel } from '../summarizer-model.js';
import { trajectoryStateManager } from '../trajectory-state-manager.js';
export const reflectToolName = 'reflect_round';
export const legacyReflectToolName = 'reflect';
export const reflectToolSchema = Type.Object({
    summary: Type.String({
        description: '对当前 trajectory 与本轮整体进展的结构化反思摘要',
    }),
    current_answer: Type.Optional(Type.String()),
    evidence_gathered: Type.Array(Type.String()),
    analysis_conclusions: Type.Optional(Type.Array(Type.String())),
    failures_encountered: Type.Array(Type.String()),
    remaining_uncertainties: Type.Array(Type.String()),
    proposed_next_steps: Type.Array(Type.String()),
    failed_attempts: Type.Optional(Type.Array(Type.String())),
    uncompleted_proposals: Type.Optional(Type.Array(Type.String())),
    discarded_possibilities: Type.Optional(Type.Array(Type.String())),
});
export function createReflectTool(ctx, services) {
    return createNamedReflectTool(ctx, services, reflectToolName);
}
export function createLegacyReflectTool(ctx, services) {
    return createNamedReflectTool(ctx, services, legacyReflectToolName);
}
function createNamedReflectTool(ctx, services, toolName) {
    return {
        name: toolName,
        label: 'Reflect round state',
        description: '补充当前 trajectory 的反思结果，并把 failed attempts / gaps / next branches 纳入本轮可压缩状态。',
        parameters: reflectToolSchema,
        async execute(_toolCallId, params) {
            if (!ctx.sessionId) {
                return {
                    content: [{ type: 'text', text: 'Error: No session ID available for reflection.' }],
                    details: { error: 'No session ID available for reflection.' },
                };
            }
            try {
                const context = await ensureTrajectoryContext({
                    sessionId: ctx.sessionId,
                    sessionKey: ctx.sessionKey,
                    explorationGroupKey: ctx.explorationGroupKey,
                    roundIndex: ctx.roundIndex,
                    agentId: ctx.agentId,
                    storage: services.storage,
                });
                const reflection = trajectoryStateManager.recordReflection(ctx.sessionId, {
                    summary: params.summary,
                    currentAnswer: params.current_answer,
                    evidenceGathered: params.evidence_gathered,
                    analysisConclusions: params.analysis_conclusions,
                    failuresEncountered: params.failures_encountered,
                    remainingUncertainties: params.remaining_uncertainties,
                    proposedNextSteps: params.proposed_next_steps,
                    failedAttempts: params.failed_attempts,
                    uncompletedProposals: params.uncompleted_proposals,
                    discardedPossibilities: params.discarded_possibilities,
                });
                const trajectory = trajectoryStateManager.getTrajectory(ctx.sessionId);
                await services.storage.saveTrajectory(trajectory);
                const roundTrajectories = await loadRoundTrajectories({
                    storage: services.storage,
                    groupKey: context.groupKey,
                    roundIndex: context.roundIndex,
                });
                const previousState = await loadPreviousRoundState({
                    storage: services.storage,
                    groupKey: context.groupKey,
                    roundIndex: context.roundIndex,
                });
                const preferredSummarizerModel = await resolvePreferredSummarizerModel({
                    config: ctx.config ?? services.hostConfig,
                    agentId: ctx.agentId,
                    modelSource: services.pluginConfig?.summarizerModelSource,
                });
                const compressed = trajectoryStateManager.compressRound({
                    groupKey: context.groupKey,
                    roundIndex: context.roundIndex,
                    trajectories: [
                        ...roundTrajectories.filter((item) => item.sessionId !== ctx.sessionId),
                        trajectory,
                    ],
                    previousState,
                    compressionStrategy: services.pluginConfig?.compressionStrategy,
                    preferredSummarizerModel,
                });
                const finalState = await maybeRunRoundSummarizer({
                    state: compressed,
                    trajectories: [
                        ...roundTrajectories.filter((item) => item.sessionId !== ctx.sessionId),
                        trajectory,
                    ],
                    services,
                    agentId: ctx.agentId,
                });
                await services.storage.saveRoundState(finalState);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Reflection recorded for group ${context.groupKey}, round ${context.roundIndex}.\n` +
                                `Current answer: ${finalState.currentAnswer}\n` +
                                `Facts: ${finalState.factsAndEvidenceCollected.length}\n` +
                                `Gaps: ${finalState.uncertaintiesLimitationsGaps.length}\n` +
                                `Next branches: ${finalState.recommendedNextBranches.length}`,
                        },
                    ],
                    details: {
                        reflectionId: reflection?.id,
                        groupKey: context.groupKey,
                        roundIndex: context.roundIndex,
                        currentAnswer: finalState.currentAnswer,
                        compressionStrategy: finalState.compressionMetadata?.strategy,
                        llmRunStatus: finalState.compressionMetadata?.llmRun?.status,
                    },
                };
            }
            catch (error) {
                services.logger.error(`[Re-TRAC] reflect tool failed: ${String(error)}`);
                return {
                    content: [{ type: 'text', text: `Error recording reflection: ${String(error)}` }],
                    details: { error: String(error) },
                };
            }
        },
    };
}
//# sourceMappingURL=reflect-tool.js.map