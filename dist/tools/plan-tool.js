import { Type } from '@sinclair/typebox';
import { ensureTrajectoryContext, loadPreviousRoundState } from '../state-access.js';
import { trajectoryStateManager } from '../trajectory-state-manager.js';
export const planToolName = 'plan_next_round';
export const legacyPlanToolName = 'plan';
export const planToolSchema = Type.Object({
    goal: Type.String(),
    constraints: Type.Optional(Type.Array(Type.String())),
});
export function createPlanTool(ctx, services) {
    return createNamedPlanTool(ctx, services, planToolName);
}
export function createLegacyPlanTool(ctx, services) {
    return createNamedPlanTool(ctx, services, legacyPlanToolName);
}
function createNamedPlanTool(ctx, services, toolName) {
    return {
        name: toolName,
        label: 'Plan next round',
        description: '基于当前 group/round 状态与上一轮压缩结果，给出下一步 branch 规划，而不是只看当前 session。',
        parameters: planToolSchema,
        async execute(_toolCallId, params) {
            if (!ctx.sessionId) {
                return {
                    content: [{ type: 'text', text: 'Error: No session ID available for planning.' }],
                    details: { error: 'No session ID available for planning.' },
                };
            }
            try {
                const context = await ensureTrajectoryContext({
                    sessionId: ctx.sessionId,
                    sessionKey: ctx.sessionKey,
                    explorationGroupKey: ctx.explorationGroupKey,
                    roundIndex: ctx.roundIndex,
                    agentId: ctx.agentId,
                    query: params.goal,
                    storage: services.storage,
                });
                const previousState = await loadPreviousRoundState({
                    storage: services.storage,
                    groupKey: context.groupKey,
                    roundIndex: context.roundIndex,
                });
                const trajectory = trajectoryStateManager.getTrajectory(ctx.sessionId);
                const recommended = previousState?.recommendedNextBranches ?? [];
                const gapDriven = (previousState?.uncertaintiesLimitationsGaps ?? [])
                    .slice(0, 4)
                    .map((item, index) => `${index + 1}. 优先解决 gap: ${item.question}`);
                const historicalBranches = recommended
                    .slice(0, 4)
                    .map((item, index) => `${index + 1}. ${item.description}`);
                const branchSeed = [
                    ...historicalBranches,
                    ...gapDriven,
                    `${historicalBranches.length + gapDriven.length + 1}. 围绕目标 "${params.goal}" 设计一个新的验证分支`,
                ];
                const constraintsLine = params.constraints && params.constraints.length > 0
                    ? `\nConstraints: ${params.constraints.join(' | ')}`
                    : '';
                trajectory.recommendedNextBranches.push(...branchSeed.map((description, index) => ({
                    id: `${Date.now()}-${index}`,
                    description,
                    priority: Math.max(1, 10 - index),
                    rationale: 'plan tool',
                    timestamp: Date.now(),
                })));
                await services.storage.saveTrajectory(trajectory);
                return {
                    content: [
                        {
                            type: 'text',
                            text: `Planning for group ${context.groupKey}, round ${context.roundIndex}.${constraintsLine}\n\n` +
                                `Suggested branches:\n${branchSeed.join('\n')}`,
                        },
                    ],
                    details: {
                        groupKey: context.groupKey,
                        roundIndex: context.roundIndex,
                        previousStateFound: Boolean(previousState),
                        suggestedBranches: branchSeed,
                    },
                };
            }
            catch (error) {
                services.logger.error(`[Re-TRAC] plan tool failed: ${String(error)}`);
                return {
                    content: [{ type: 'text', text: `Error generating plan: ${String(error)}` }],
                    details: { error: String(error) },
                };
            }
        },
    };
}
//# sourceMappingURL=plan-tool.js.map